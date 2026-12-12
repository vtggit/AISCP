// Proving spec for AIERP issue #2101 — the Demand view's "Current
// overrides" skeleton: while the chosen item-site's overrides read is
// in flight the section shows skeleton rows, no text, and is marked
// busy, and the settled states — a stored row, the empty note and the
// failed line with its Retry — are unchanged.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, one handler registered before
// bootAs (app/tests/session.js) signs the page in. Proves, signed in
// as an admin at 1440x900, for the two smooth ses forecasts —
// BIG-0001 at WH-2 and BIG-0002 at WH-3:
//   * a section being read: [data-testid="demand-overrides"] carries
//     aria-busy="true" and shows
//     [data-testid="demand-overrides-loading"], which is
//     aria-hidden="true" and holds at least three .skel bars, the
//     first visible, with no text, while the section holds no
//     override row, no note and no alert;
//   * the steps: a hold queued before the sign-in keeps the first
//     overrides read open — once the two rows show and the detail
//     reads "BIG-0001 · WH-2", that read has gone out once, the
//     periods table shows its 12 rows and the section is being read;
//     when the hold opens, the section shows its one row, with
//     "Holiday push", and is settled. A held read for the second row
//     settles into the failed section, whose .d-overrides-msg reads
//     "Couldn't load the overrides: The override service is
//     unavailable." with its "Retry" button, and the section is
//     settled. The read set to 200 [] and the Retry clicked settles
//     into the "No overrides for this item-site." note, and the
//     section is settled;
//   * at the end the list was read exactly once, and the page raises
//     no error.
//
// The delays live in the mocked route's holds (the spec opens them),
// never as fixed waits in the page.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2101 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected". The file holds this one
// top-level test — the non-admin pass is its second pass, after a
// full reload: the shell signs out, the page reloads, and bootAs
// signs it back in as a NON-ADMIN (role 'user'), where the Demand
// view renders — the list, the detail and the section settling on
// its one row — while the admin-only "Override" and "Withdraw"
// controls are absent.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass drives the section through being-read, a stored
// row, a failed read and the empty note; give slow CI runners room
// without weakening the assertions.
test.setTimeout(90000);

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const deepCopy = (value) => JSON.parse(JSON.stringify(value));

// The twelve 30-day forecast buckets from 2026-10-10, none of them
// overridden.
const FORECAST_BUCKETS = (() => {
  const buckets = [];
  let start = Date.parse('2026-10-10T00:00:00Z');
  for (let i = 0; i < 12; i += 1) {
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(start + 29 * DAY),
      quantity: 100,
      override_days: 0,
    });
    start += 30 * DAY;
  }
  return buckets;
})();

// count 30-day history buckets ending the day before the first
// forecast bucket, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.parse('2026-10-09T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * DAY;
    starts.unshift(isoDay(start));
    end = start - DAY;
  }
  const buckets = [];
  for (let i = 0; i < count; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// The asked row's by-key detail: twelve history buckets, the twelve
// forecast buckets and its arithmetic line.
function detailFor(item, site) {
  return {
    item_code: item,
    site_code: site,
    as_of: '2026-10-09',
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 1200,
    total_effective_forecast: 1200,
    overridden_buckets: 0,
    forecast: deepCopy(FORECAST_BUCKETS),
    backtest: { mae: 2.25, baseline_mae: 3.0, wape: 0.1, bias: -0.05 },
    arithmetic:
      'ses: forecast = final level 100.0, repeated for each of the 12 buckets (1200.0 units)',
    history: historyBuckets(12, [100, 90, 110]),
  };
}

// The two smooth ses forecasts GET /api/forecast answers: BIG-0001
// at WH-2 and BIG-0002 at WH-3 — the details minus their history,
// the way the list carries them.
const ROWS = ['BIG-0001|WH-2', 'BIG-0002|WH-3'].map((key) => {
  const [item, site] = key.split('|');
  const { history, ...rest } = detailFor(item, site);
  return rest;
});

// The one stored override for BIG-0001 at WH-2: it applies, on the
// third forecast period, with the reason "Holiday push".
const HOLIDAY_OVERRIDE = {
  id: 11,
  item_code: 'BIG-0001',
  site_code: 'WH-2',
  period_start: FORECAST_BUCKETS[2].bucket_start,
  period_end: FORECAST_BUCKETS[2].bucket_end,
  kind: 'override',
  quantity: 2000,
  reason: 'Holiday push',
  created_by: 'u1',
  created_by_name: 'planner1',
  created_at: '2026-10-08T09:30:00Z',
  applies: true,
};

// The override service's 503, BIG-0002 at WH-3's first answer.
const SERVICE_DOWN = {
  status: 503,
  json: { detail: 'The override service is unavailable.' },
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The reads
// the Demand view's pass needs answer as the criteria name them, each
// counted; GET /api/forecast/overrides is counted per item-site,
// waits at the next hold the test has queued — api.queueHold, opened
// by the hold's resolve — and then answers what the test set for its
// item-site (api.setOverrides): at first BIG-0001 at WH-2's one
// stored override and BIG-0002 at WH-3's 503. Every other call
// answers 404 {"detail": "Not Found"}.
async function mockApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: 0,
    overridesGets: [],
    holds: [],
    overrides: {
      'BIG-0001|WH-2': { status: 200, json: [deepCopy(HOLIDAY_OVERRIDE)] },
      'BIG-0002|WH-3': deepCopy(SERVICE_DOWN),
    },
  };
  api.setOverrides = (item, site, answer) => {
    api.overrides[item + '|' + site] = answer;
  };
  api.overridesCountFor = (item, site) =>
    api.overridesGets.filter((entry) => entry.item === item && entry.site === site).length;
  // The next hold the test has queued: the overrides route waits at
  // it, and the test opens it when it wants the read to answer.
  api.queueHold = () => {
    const hold = { promise: null, resolve: null };
    hold.promise = new Promise((resolve) => {
      hold.resolve = resolve;
    });
    api.holds.push(hold);
    return hold;
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: deepCopy(ROWS) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/by-key') {
      api.byKeyGets += 1;
      return route.fulfill({
        status: 200,
        json: detailFor(
          url.searchParams.get('item_code'),
          url.searchParams.get('site_code'),
        ),
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/overrides') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.overridesGets.push({ item, site });
      const hold = api.holds.shift();
      const respond = () => {
        const answer = api.overrides[item + '|' + site] || deepCopy(SERVICE_DOWN);
        return route.fulfill({ status: answer.status, json: deepCopy(answer.json) });
      };
      // The test's queued hold keeps this read open until it opens.
      if (hold) {
        return hold.promise.then(() => respond());
      }
      return respond();
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// A section being read: the section root carries aria-busy="true"
// and holds the skeleton — aria-hidden, with at least three .skel
// bars, the first visible, and no text — and nothing else: no
// override row, no note and no alert.
async function busySection(page) {
  const section = page.locator('[data-testid="demand-overrides"]');
  await expect(section).toHaveAttribute('aria-busy', 'true');
  const skeleton = section.locator('[data-testid="demand-overrides-loading"]');
  await expect(skeleton).toHaveCount(1);
  await expect(skeleton).toBeVisible();
  await expect(skeleton).toHaveAttribute('aria-hidden', 'true');
  const bars = skeleton.locator('.skel');
  expect(await bars.count()).toBeGreaterThanOrEqual(3);
  await expect(bars.first()).toBeVisible();
  await expect(skeleton).toHaveText('');
  await expect(section.locator('[data-testid="override-row"]')).toHaveCount(0);
  await expect(section.locator('.d-overrides-note')).toHaveCount(0);
  await expect(section.locator('[role="alert"]')).toHaveCount(0);
}

// A settled section: no skeleton, and no longer marked busy.
async function settledSection(page) {
  const section = page.locator('[data-testid="demand-overrides"]');
  await expect(page.locator('[data-testid="demand-overrides-loading"]')).toHaveCount(0);
  await expect(section).not.toHaveAttribute('aria-busy', 'true');
}

test('issue2101 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockApi(page);
  // The hold that keeps the first overrides read open until the spec
  // opens it, queued before the sign-in.
  const firstHold = api.queueHold();
  await bootAs(page, '/#/demand', 'admin');

  // --- A section being read: the first read held open ---------------
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  // Its overrides read has gone out once, the periods table shows
  // its 12 rows, and the section is being read.
  await expect.poll(() => api.overridesCountFor('BIG-0001', 'WH-2')).toBe(1);
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(12);
  await busySection(page);

  // --- The hold opens: one row, and the section is settled ----------
  firstHold.resolve();
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="override-row"]')).toContainText('Holiday push');
  await settledSection(page);

  // --- The second row: its read held open, then the failed section --
  const secondHold = api.queueHold();
  await page.click('[data-testid="demand-row"][data-item="BIG-0002"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0002 \u00b7 WH-3');
  await expect.poll(() => api.overridesCountFor('BIG-0002', 'WH-3')).toBe(1);
  await busySection(page);

  secondHold.resolve();
  await expect(
    page.locator('[data-testid="demand-overrides"] .d-overrides-msg'),
  ).toHaveText('Couldn\u2019t load the overrides: The override service is unavailable.');
  await expect(page.locator('[data-testid="demand-overrides-retry"]')).toHaveText('Retry');
  await settledSection(page);

  // --- The read set to 200 [] and the Retry clicked -----------------
  api.setOverrides('BIG-0002', 'WH-3', { status: 200, json: [] });
  const retryHold = api.queueHold();
  await page.click('[data-testid="demand-overrides-retry"]');
  await expect.poll(() => api.overridesCountFor('BIG-0002', 'WH-3')).toBe(2);
  await busySection(page);

  retryHold.resolve();
  await expect(
    page.locator('[data-testid="demand-overrides"] .d-overrides-note'),
  ).toHaveText('No overrides for this item-site.');
  await settledSection(page);

  // --- At the end ----------------------------------------------------
  // The list was read exactly once: the detail and the overrides
  // reads never re-fired it.
  expect(api.listGets).toBe(1);
  const listGetsAtAdminEnd = api.listGets;

  // --- Second pass: a full reload, signed in as a NON-ADMIN ---------
  // The admin pass's session would auto-boot the app on the reload,
  // so the shell signs out first; bootAs then signs the page back in
  // through the development token card with the one role 'user'.
  await page.click('#signout-button');
  await page.reload();
  await bootAs(page, '/#/demand', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  // The Demand view renders for the non-admin: the list, the detail
  // and the periods table.
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(12);
  // The section's read went out once in this pass (the admin pass
  // sent it once before the reload), and the section settles on its
  // one row, read-only.
  await expect.poll(() => api.overridesCountFor('BIG-0001', 'WH-2')).toBe(2);
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="override-row"]')).toContainText('Holiday push');
  await settledSection(page);
  // No admin-only control: no "Override" button in the periods table
  // and no "Withdraw" button on the stored row.
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="override-withdraw"]')).toHaveCount(0);
  // The second pass read the list exactly once for its own view
  // load, and the page raised no error in either pass.
  expect(api.listGets - listGetsAtAdminEnd).toBe(1);
  expect(pageErrors).toEqual([]);
});
