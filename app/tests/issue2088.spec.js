// Proving spec for AIERP issue #2088 — the "Demand signals" panel's
// (app/js/demand-signals.js) failed section: a failed read — a
// rejected answer, or an answer that is not a list — shows the
// "Couldn't load the demand signals" line Shared.loadErrorText
// writes, with the read's own message when there is one, in the
// section's error paragraph, and a Retry that sends the read again,
// as the toolbar's button does.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): GET
// /api/forecast answers two smooth ses forecasts (BIG-0001 at WH-2,
// BIG-0002 at WH-3), GET /api/forecast/by-key answers the asked row
// with twelve history buckets, twelve 30-day forecast buckets from
// 2026-10-10 and its arithmetic line, and GET
// /api/forecast/overrides answers [] — each counted. GET
// /api/demand-signals answers what the test set for its item-site,
// counted per item-site; BIG-0001 at WH-2 starts with a 503
// {"detail": "The signal service is unavailable."}. Everything else
// answers 404. The sign-in goes through bootAs in app/tests/session.js,
// as an admin on #/demand at 1440x900, and every page error is
// recorded.
//
// Proves:
//   * on demand: the two rows show, the detail reads "BIG-0001 ·
//     WH-2", no signals read has gone out and the button reads "Show
//     signals";
//   * the failed section: a counted click on the button — the test
//     waits until the item-site's signals read has gone out once
//     more, and after a 400 ms settle that read has gone out exactly
//     once more, with no other signals read, list read, detail read
//     or overrides read gone out — shows the paragraph's
//     role="alert" and its .d-signals-msg reading "Couldn't load the
//     demand signals: The signal service is unavailable.", the Retry
//     inside it reading "Retry" as a type="button" with the class
//     btn-secondary, the button reading "Refresh signals" and the
//     periods table still showing its 12 rows;
//   * a 500 whose body is the plain text "Internal Server Error": a
//     counted click on the Retry reads "Couldn't load the demand
//     signals: Request failed (500).";
//   * an answer that is not a list: a counted Retry click on a 200
//     {"signals": []} reads "Couldn't load the demand signals." — an
//     answer that is not a list is a failed read;
//   * the empty list: a counted Retry click on a 200 [] shows
//     "No demand signals for this item-site.", with no alert and no
//     Retry left;
//   * the failure again: the 503 set and "Refresh signals" clicked,
//     the section is a failed section again;
//   * the one signal: set and the Retry clicked, the section shows
//     its table with "Holiday promotion", with no alert and no Retry
//     left;
//   * a late failure: the 503 set and "Refresh signals" clicked, the
//     section is a failed section; the read set to a 503 that answers
//     600 ms late and the Retry clicked, once that read has gone out
//     BIG-0002's row is chosen — the detail reads "BIG-0002 · WH-3",
//     the button reads "Show signals", and 900 ms later it still
//     reads "Show signals", with no error paragraph and no Retry in
//     the page;
//   * the page raises no error.
//
// The "(viewer)" pass signs in through the same mocks as a NON-ADMIN
// (role 'user'): the Demand view renders, the signals section shows
// its failed line and its Retry read-only, and the admin-only "Add
// signal" and per-row "Withdraw" controls are absent.
//
// The tests are TOP-LEVEL and each title is the full proof name
// ("issue2088 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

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

// Twelve 30-day history buckets ending the day before the first
// forecast bucket.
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

// The one signal, for BIG-0001 at WH-2.
const SIGNAL = {
  id: 7,
  kind: 'promotion',
  start_date: '2026-12-01',
  end_date: '2026-12-30',
  quantity: 300,
  reason: 'Holiday promotion',
  created_by: 'u1',
  created_by_name: 'Pat Admin',
};

// BIG-0001 at WH-2's starting answer: the signal service's 503.
const SERVICE_DOWN = {
  status: 503,
  json: { detail: 'The signal service is unavailable.' },
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The reads
// the Demand view's pass needs answer as the criteria name them, each
// counted; GET /api/demand-signals answers what the test set for its
// item-site (api.setSignals), counted per item-site, and an answer's
// delay, in ms, holds its response that long. Everything else answers
// 404.
async function mockApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: 0,
    overrideGets: 0,
    signalsGets: [],
    signals: {},
  };
  api.setSignals = (item, site, answer) => {
    api.signals[item + '|' + site] = answer;
  };
  api.signalsCountFor = (item, site) =>
    api.signalsGets.filter((entry) => entry.item === item && entry.site === site).length;
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: deepCopy(ROWS) });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/by-key') {
      api.byKeyGets += 1;
      return route.fulfill({
        status: 200,
        json: detailFor(url.searchParams.get('item_code'), url.searchParams.get('site_code')),
      });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/overrides') {
      api.overrideGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && url.pathname === '/api/demand-signals') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.signalsGets.push({ item, site });
      const answer = api.signals[item + '|' + site] || deepCopy(SERVICE_DOWN);
      const respond = () => {
        if (answer.json !== undefined) {
          return route.fulfill({ status: answer.status, json: deepCopy(answer.json) });
        }
        return route.fulfill({
          status: answer.status,
          body: answer.body,
          contentType: 'text/plain',
        });
      };
      // The answer holds its response for its delay, when it has one.
      if (answer.delay) {
        return new Promise((done) => {
          setTimeout(() => {
            respond();
            done();
          }, answer.delay);
        });
      }
      return respond();
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The section's failed state: the one paragraph, its role="alert"
// and the line in its .d-signals-msg, with its Retry inside it.
async function failedSection(page, line) {
  const error = page.locator('[data-testid="demand-signals-error"]');
  await expect(error).toHaveCount(1);
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(error.locator('.d-signals-msg')).toHaveText(line);
  await expect(error.locator('[data-testid="demand-signals-retry"]')).toHaveCount(1);
}

test('issue2088 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockApi(page);
  api.setSignals('BIG-0001', 'WH-2', SERVICE_DOWN);
  await bootAs(page, '/#/demand', 'admin');

  const showButton = page.locator('[data-testid="demand-signals-show"]');
  const retryButton = page.locator('[data-testid="demand-signals-retry"]');

  // A counted click on the Retry or on the toolbar's button: wait
  // until the item-site's signals read has gone out once more, settle
  // 400 ms, and check that read has gone out exactly once more, with
  // no other signals read, list read, detail read or overrides read
  // gone out.
  async function countedClick(locator, item, site) {
    const signalsBefore = api.signalsCountFor(item, site);
    const allBefore = api.signalsGets.length;
    const listBefore = api.listGets;
    const byKeyBefore = api.byKeyGets;
    const overridesBefore = api.overrideGets;
    await locator.click();
    await expect.poll(() => api.signalsCountFor(item, site)).toBe(signalsBefore + 1);
    await page.waitForTimeout(400);
    expect(api.signalsCountFor(item, site)).toBe(signalsBefore + 1);
    expect(api.signalsGets.length).toBe(allBefore + 1);
    expect(api.listGets).toBe(listBefore);
    expect(api.byKeyGets).toBe(byKeyBefore);
    expect(api.overrideGets).toBe(overridesBefore);
  }

  // --- On demand: two rows, no signals read, "Show signals" --------
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  expect(api.signalsGets).toEqual([]);
  await expect(showButton).toHaveText('Show signals');

  // --- The first click: the failed section -------------------------
  await countedClick(showButton, 'BIG-0001', 'WH-2');
  await failedSection(
    page,
    'Couldn\u2019t load the demand signals: The signal service is unavailable.',
  );
  // The Retry, inside the paragraph: it reads "Retry", as a
  // type="button" carrying the class btn-secondary.
  await expect(retryButton).toHaveCount(1);
  await expect(
    page.locator('[data-testid="demand-signals-error"] [data-testid="demand-signals-retry"]'),
  ).toHaveText('Retry');
  await expect(retryButton).toHaveAttribute('type', 'button');
  await expect(retryButton).toHaveClass('btn btn-secondary');
  // A failed read does not reset the button, and the rest of the
  // detail is untouched.
  await expect(showButton).toHaveText('Refresh signals');
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(12);

  // --- A 500 whose body is plain text ------------------------------
  api.setSignals('BIG-0001', 'WH-2', { status: 500, body: 'Internal Server Error' });
  await countedClick(retryButton, 'BIG-0001', 'WH-2');
  await failedSection(page, 'Couldn\u2019t load the demand signals: Request failed (500).');

  // --- An answer that is not a list is a failed read ---------------
  api.setSignals('BIG-0001', 'WH-2', { status: 200, json: { signals: [] } });
  await countedClick(retryButton, 'BIG-0001', 'WH-2');
  await failedSection(page, 'Couldn\u2019t load the demand signals.');

  // --- The empty list: the empty note, no alert, no Retry ----------
  api.setSignals('BIG-0001', 'WH-2', { status: 200, json: [] });
  await countedClick(retryButton, 'BIG-0001', 'WH-2');
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveText(
    'No demand signals for this item-site.',
  );
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  await expect(retryButton).toHaveCount(0);

  // --- The 503 again: the failed section again ---------------------
  api.setSignals('BIG-0001', 'WH-2', SERVICE_DOWN);
  await countedClick(showButton, 'BIG-0001', 'WH-2');
  await failedSection(
    page,
    'Couldn\u2019t load the demand signals: The signal service is unavailable.',
  );

  // --- The one signal: the table, no alert, no Retry ---------------
  api.setSignals('BIG-0001', 'WH-2', { status: 200, json: deepCopy([SIGNAL]) });
  await countedClick(retryButton, 'BIG-0001', 'WH-2');
  await expect(page.locator('[data-testid="demand-signals-table"]')).toContainText(
    'Holiday promotion',
  );
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  await expect(retryButton).toHaveCount(0);

  // --- A late failure: chosen away, the late answer is discarded ---
  api.setSignals('BIG-0001', 'WH-2', SERVICE_DOWN);
  await countedClick(showButton, 'BIG-0001', 'WH-2');
  await failedSection(
    page,
    'Couldn\u2019t load the demand signals: The signal service is unavailable.',
  );
  api.setSignals('BIG-0001', 'WH-2', {
    status: 503,
    json: { detail: 'A late failure.' },
    delay: 600,
  });
  await countedClick(retryButton, 'BIG-0001', 'WH-2');
  await page.click('[data-testid="demand-row"][data-item="BIG-0002"]');
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0002 \u00b7 WH-3');
  await expect(showButton).toHaveText('Show signals');
  // 900 ms later the 600 ms late 503 has landed and been discarded:
  // the section is the new item-site's, with no error paragraph and
  // no Retry anywhere in the page.
  await page.waitForTimeout(900);
  await expect(showButton).toHaveText('Show signals');
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signals-retry"]')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});

test('issue2088 freeform (viewer)', async ({ page }) => {
  // NON-ADMIN pass: the same mocks, signed in through bootAs with the
  // one role 'user'. The Demand view renders, and the signals section
  // shows its failed line and its Retry read-only, with no admin-only
  // control.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockApi(page);
  api.setSignals('BIG-0001', 'WH-2', SERVICE_DOWN);
  await bootAs(page, '/#/demand', 'user');

  const showButton = page.locator('[data-testid="demand-signals-show"]');
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  // No admin-only control in the section, before or after a read.
  await expect(page.locator('[data-testid="demand-signal-add"]')).toHaveCount(0);
  await showButton.click();
  await expect.poll(() => api.signalsCountFor('BIG-0001', 'WH-2')).toBe(1);
  await failedSection(
    page,
    'Couldn\u2019t load the demand signals: The signal service is unavailable.',
  );
  await expect(showButton).toHaveText('Refresh signals');

  api.setSignals('BIG-0001', 'WH-2', { status: 200, json: deepCopy([SIGNAL]) });
  await page.click('[data-testid="demand-signals-retry"]');
  await expect.poll(() => api.signalsCountFor('BIG-0001', 'WH-2')).toBe(2);
  await expect(page.locator('[data-testid="demand-signals-table"]')).toContainText(
    'Holiday promotion',
  );
  // Read-only: no per-row Withdraw either, no alert and no Retry.
  await expect(page.locator('[data-testid="demand-signal-withdraw"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signals-retry"]')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
