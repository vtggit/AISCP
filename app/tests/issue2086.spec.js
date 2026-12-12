// Proving spec for AIERP issue #2086 — the Demand view's "Current
// overrides" section (app/js/demand-overrides.js) failed-read state:
// its line and its Retry.
//
// A failed read — a refused request, or an answer that is not a list
// of rows — leaves only the "Current overrides" section unavailable:
// its .d-overrides-note carries role="alert" and holds the line
// Shared.loadErrorText writes from the failure in its .d-overrides-msg
// — "Couldn't load the overrides", with the read's own message when
// there is one — beside a Retry button
// ([data-testid="demand-overrides-retry"], type="button", class
// btn-secondary) that sends the chosen item-site's overrides read
// again and no other read: the list, the detail and the periods table
// keep working, and a failed answer that arrives after another
// item-site has been chosen changes nothing.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with one page.route handler registered before bootAs:
// GET /api/forecast answers the two smooth ses forecasts — BIG-0001 at
// WH-2 and BIG-0002 at WH-3 — and is counted; GET
// /api/forecast/by-key answers the asked row with 12 history buckets,
// 12 forecast buckets of 30 days from 2026-10-10 and an arithmetic
// line, and is counted too; GET /api/forecast/overrides answers what
// the pass sets for its item-site, counted per item-site with its
// limit kept — BIG-0001 at WH-2 starts with a 503 whose detail is
// "The override service is unavailable." and BIG-0002 at WH-3 starts
// with an empty list. Every other call answers 404
// {"detail": "Not Found"}.
//
// The pass signs in as an admin through bootAs from
// app/tests/session.js on #/demand at 1440x900 and records every page
// error. Once the two rows show and the detail reads "BIG-0001 · WH-2",
// the section is a failed section reading the 503's line, the periods
// table still shows its 12 rows and the one overrides read so far
// asked for limit=200. Each Retry click waits for the item-site's
// read to have gone out once more, then settles 400 ms and proves that
// exactly that read — with limit=200 — went out, no other overrides,
// list or detail read. Clicking the Retry steers BIG-0001's read to a
// 500 whose body is the plain text "Internal Server Error", to a 200
// answering {"overrides": []} — an answer that is not a list is a
// failed read — and to the stored override: one row, applies, on the
// third forecast period, "Holiday push". BIG-0002's read is set to the
// 503 and its row is chosen — the detail reads "BIG-0002 · WH-3" and
// the section is a failed section with the same line — and its Retry,
// with the read set to an empty list, asks for BIG-0002 at WH-3 and
// the section reads "No overrides for this item-site." with no alert.
// A late failure: BIG-0001's row is chosen again and its stored
// override shows; BIG-0002's read is set to the 503 and its row is
// chosen; its read is then set to a 503 answering 600 ms late and the
// Retry is clicked; once that read has gone out, BIG-0001's row is
// chosen, and 900 ms later its section still lists the override,
// holds no alert, and no Retry is in the page. It ends as a NON-ADMIN
// (role 'user') after a full reload with the session wiped: bootAs
// signs that user in, the page still renders — the two rows, the
// periods table and the section's stored override — and the admin-only
// Override and Withdraw controls are absent. The page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2086 freeform"): the merge gate builds its junit nodeids from
// the Playwright test title, and a describe() block would join the
// titles with a "›" the contract nodeid does not carry, so the proof
// would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass steers one read through five answers and a late
// failure; give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

const AS_OF = '2026-10-09';
const KEY1 = 'BIG-0001|WH-2';
const KEY2 = 'BIG-0002|WH-3';

const FIRST_503 = { status: 503, json: { detail: 'The override service is unavailable.' } };
// A 500 whose body is plain text: no JSON detail to read, so the API
// layer's message is "Request failed (500)."
const PLAIN_500 = { status: 500, contentType: 'text/plain', body: 'Internal Server Error' };

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// 12 history buckets of 30 days ending on the day before the forecast,
// oldest first.
function historyBuckets(quantities) {
  const starts = [];
  const ends = [];
  let end = Date.UTC(2026, 9, 9);
  for (let i = 0; i < quantities.length; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
  }
  const buckets = [];
  for (let i = 0; i < quantities.length; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// 12 forecast buckets of 30 days from 2026-10-10.
function forecastBuckets(quantity) {
  const buckets = [];
  let start = Date.UTC(2026, 9, 10);
  for (let i = 0; i < 12; i += 1) {
    const end = start + 29 * 86400000;
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity,
      effective_quantity: quantity,
      override_days: 0,
    });
    start = end + 86400000;
  }
  return buckets;
}

// The two smooth ses forecasts, in the order the API returns them.
const ROWS = [
  {
    item_code: 'BIG-0001',
    site_code: 'WH-2',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 144,
    total_effective_forecast: 144,
    overridden_buckets: 0,
    forecast: forecastBuckets(12),
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
    arithmetic: 'ses: forecast = final level 12.0, repeated for each of the 12 buckets (144.0 units)',
  },
  {
    item_code: 'BIG-0002',
    site_code: 'WH-3',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 300,
    total_effective_forecast: 300,
    overridden_buckets: 0,
    forecast: forecastBuckets(25),
    backtest: { mae: 2.25, baseline_mae: 3.0, wape: 0.12, bias: 0.05 },
    arithmetic: 'ses: forecast = final level 25.0, repeated for each of the 12 buckets (300.0 units)',
  },
];

// The by-key detail: the list row with its history added back.
const DETAILS = {};
ROWS.forEach((row) => {
  DETAILS[row.item_code + '|' + row.site_code] = Object.assign({}, row, {
    history: historyBuckets([11, 13, 12, 12]),
  });
});

// The stored override for BIG-0001 at WH-2: one row, applies, on the
// third forecast period.
const STORED_OVERRIDE = {
  id: 41,
  item_code: 'BIG-0001',
  site_code: 'WH-2',
  period_start: ROWS[0].forecast[2].bucket_start,
  period_end: ROWS[0].forecast[2].bucket_end,
  kind: 'override',
  quantity: 14,
  reason: 'Holiday push',
  created_by: 'ca-admin',
  created_by_name: 'planner1',
  created_at: '2026-10-08T09:30:00Z',
  applies: true,
};

test('issue2086 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  // Every call the pass does not list answers 404.
  const overrideAnswers = {
    [KEY1]: { ...FIRST_503 },
    [KEY2]: { status: 200, json: [] },
  };
  const overrideReads = { [KEY1]: 0, [KEY2]: 0 };
  const overrideLimits = { [KEY1]: [], [KEY2]: [] };
  const overrideOrder = [];
  let listGets = 0;
  const byKeyGets = [];

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'GET' && path === '/api/forecast') {
      listGets += 1;
      return route.fulfill({ status: 200, json: ROWS });
    }
    if (request.method() === 'GET' && path === '/api/forecast/by-key') {
      const key = url.searchParams.get('item_code') + '|' + url.searchParams.get('site_code');
      byKeyGets.push(key);
      const detail = DETAILS[key];
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      return route.fulfill({ status: 200, json: detail });
    }
    if (request.method() === 'GET' && path === '/api/forecast/overrides') {
      const key = url.searchParams.get('item_code') + '|' + url.searchParams.get('site_code');
      overrideReads[key] = (overrideReads[key] || 0) + 1;
      (overrideLimits[key] || (overrideLimits[key] = [])).push(url.searchParams.get('limit'));
      overrideOrder.push(key);
      const answer = overrideAnswers[key];
      if (!answer) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      if (answer.delayMs) {
        return new Promise((resolve) => setTimeout(resolve, answer.delayMs)).then(() =>
          route.fulfill(answer),
        );
      }
      return route.fulfill(answer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/demand', 'admin');

  // One Retry click: wait for the item-site's overrides read to have
  // gone out once more, settle 400 ms, then prove that exactly that
  // read — with limit=200 — went out, no other overrides read, list
  // read or detail read.
  async function clickRetry(key) {
    const ovrBefore = Object.assign({}, overrideReads);
    const listBefore = listGets;
    const byKeyBefore = byKeyGets.length;
    const limitsBefore = overrideLimits[key].length;
    await page.click('[data-testid="demand-overrides-retry"]');
    await expect.poll(() => overrideReads[key]).toBe(ovrBefore[key] + 1);
    await page.waitForTimeout(400);
    expect(overrideReads[key]).toBe(ovrBefore[key] + 1);
    for (const other of Object.keys(overrideReads)) {
      if (other !== key) {
        expect(overrideReads[other]).toBe(ovrBefore[other]);
      }
    }
    expect(overrideLimits[key].slice(limitsBefore)).toEqual(['200']);
    expect(listGets).toBe(listBefore);
    expect(byKeyGets.length).toBe(byKeyBefore);
  }

  const note = page.locator('[data-testid="demand-overrides"] .d-overrides-note');
  const msg = page.locator('[data-testid="demand-overrides"] .d-overrides-msg');
  const retry = page.locator('[data-testid="demand-overrides-retry"]');
  const storedRow = page.locator('[data-testid="override-row"]');

  /* ------------------- the failed section on first load ----------------- */
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  // The section is a failed section: the note carries role="alert",
  // its line reads the 503's detail, and the Retry is a button.
  await expect(note).toHaveAttribute('role', 'alert');
  await expect(msg).toHaveText(
    'Couldn\u2019t load the overrides: The override service is unavailable.',
  );
  await expect(retry).toHaveCount(1);
  await expect(retry).toHaveText('Retry');
  await expect(retry).toHaveAttribute('type', 'button');
  await expect(retry).toHaveClass('btn btn-secondary');
  // The rest of the detail works: the periods table still shows its
  // 12 rows.
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(12);
  // The one overrides read so far asked for limit=200, and no other
  // read went out.
  await expect.poll(() => overrideReads[KEY1]).toBe(1);
  expect(overrideLimits[KEY1]).toEqual(['200']);
  expect(overrideReads[KEY2]).toBe(0);
  expect(listGets).toBe(1);
  expect(byKeyGets).toEqual([KEY1]);

  /* ---------------- the 500 whose body is plain text --------------------- */
  overrideAnswers[KEY1] = { ...PLAIN_500 };
  await clickRetry(KEY1);
  await expect(msg).toHaveText('Couldn\u2019t load the overrides: Request failed (500).');

  /* ------------- the 200 whose body is not a list of rows ---------------- */
  overrideAnswers[KEY1] = { status: 200, json: { overrides: [] } };
  await clickRetry(KEY1);
  await expect(msg).toHaveText('Couldn\u2019t load the overrides.');

  /* ---------------------- the stored override shows ---------------------- */
  overrideAnswers[KEY1] = { status: 200, json: [STORED_OVERRIDE] };
  await clickRetry(KEY1);
  await expect(storedRow).toHaveCount(1);
  await expect(storedRow).toHaveAttribute('data-period-start', ROWS[0].forecast[2].bucket_start);
  expect(await storedRow.locator('.d-ovr-reason').textContent()).toBe('Holiday push');
  // The section holds no alert, and no Retry is left.
  await expect(page.locator('[data-testid="demand-overrides"] [role="alert"]')).toHaveCount(0);
  await expect(retry).toHaveCount(0);

  /* --------------------- BIG-0002's failed section ----------------------- */
  overrideAnswers[KEY2] = { ...FIRST_503 };
  await page.click('[data-testid="demand-row"][data-item="BIG-0002"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0002 \u00b7 WH-3');
  await expect(note).toHaveAttribute('role', 'alert');
  await expect(msg).toHaveText(
    'Couldn\u2019t load the overrides: The override service is unavailable.',
  );

  /* ----------------- BIG-0002's Retry, with no rows ---------------------- */
  overrideAnswers[KEY2] = { status: 200, json: [] };
  await clickRetry(KEY2);
  // The Retry's read asked for BIG-0002 at WH-3.
  expect(overrideOrder[overrideOrder.length - 1]).toBe(KEY2);
  await expect(note).toHaveText('No overrides for this item-site.');
  await expect(page.locator('[data-testid="demand-overrides"] [role="alert"]')).toHaveCount(0);
  await expect(retry).toHaveCount(0);

  /* --------------------- a late failure changes nothing ------------------ */
  // BIG-0001's row is chosen again, and its stored override shows.
  await page.click('[data-testid="demand-row"][data-item="BIG-0001"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  await expect(storedRow).toHaveCount(1);
  await expect(storedRow).toHaveAttribute('data-period-start', ROWS[0].forecast[2].bucket_start);

  // BIG-0002's read is set to the 503, and its row is chosen.
  overrideAnswers[KEY2] = { ...FIRST_503 };
  await page.click('[data-testid="demand-row"][data-item="BIG-0002"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0002 \u00b7 WH-3');
  await expect(note).toHaveAttribute('role', 'alert');
  await expect(msg).toHaveText(
    'Couldn\u2019t load the overrides: The override service is unavailable.',
  );

  // BIG-0002's read answers 600 ms late, and the Retry is clicked.
  overrideAnswers[KEY2] = { status: 503, json: { detail: 'A late failure.' }, delayMs: 600 };
  await clickRetry(KEY2);
  // Once that read has gone out, BIG-0001's row is chosen.
  await page.click('[data-testid="demand-row"][data-item="BIG-0001"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  await expect(storedRow).toHaveCount(1);
  await expect(storedRow).toHaveAttribute('data-period-start', ROWS[0].forecast[2].bucket_start);

  // 900 ms later the late 503 has long been due: it is stale, the
  // section still lists the override, holds no alert, and no Retry is
  // in the page.
  await page.waitForTimeout(900);
  await expect(storedRow).toHaveCount(1);
  await expect(page.locator('[data-testid="demand-overrides"] [role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-overrides-retry"]')).toHaveCount(0);

  /* ------------ non-admin pass: reload, sign in as role 'user' ----------- */
  // Both item-sites' reads answer with rows, and the session is wiped
  // so the full reload starts signed out: bootAs signs the non-admin
  // in, the page still renders, and the admin-only override controls
  // are absent.
  overrideAnswers[KEY1] = { status: 200, json: [STORED_OVERRIDE] };
  overrideAnswers[KEY2] = { status: 200, json: [] };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/demand', 'user');

  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(12);
  // The section still lists the stored override.
  await expect(storedRow).toHaveCount(1);
  await expect(storedRow).toHaveAttribute('data-period-start', ROWS[0].forecast[2].bucket_start);
  // The admin-only controls are absent: no Override button in the
  // periods table and no Withdraw button on the listed row.
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="override-withdraw"]')).toHaveCount(0);

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
