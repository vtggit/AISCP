// Proving spec for AIERP issue #2046 — the "Demand signals" panel's
// (app/js/demand-signals.js) click on the section's button: from the
// click until the answer lands, the section reads "Loading signals…"
// in place of the list, a note or an earlier failure.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): GET
// /api/forecast answers one row (item A at site S1, of the smooth
// class, overridden_buckets 0), GET /api/forecast/by-key answers its
// detail with twelve 30-day forecast periods from 2026-10-10, none
// of them overridden, GET /api/forecast/overrides answers [], and
// GET /api/demand-signals answers, in turn, [], a 500 and [] — the
// handler counts those reads and holds each answer until the test
// releases it. Everything else answers 404. The sign-in goes through
// bootAs in app/tests/session.js, as an admin on #/demand at 1440x900,
// and every page error is recorded.
//
// Proves:
//   * the detail: .d-detail-title reads "A · S1", twelve
//     [data-testid="override-open"] buttons show and
//     .d-overrides-note reads "No overrides for this item-site.";
//   * on demand: the button reads "Show signals", no loading note
//     shows and no signals read was sent;
//   * the first click: once the read is out, the loading note shows
//     and no empty note; released, the empty note reads "No demand
//     signals for this item-site.", the loading note is gone and the
//     button reads "Refresh signals";
//   * the second click: once the read is out, the loading note shows
//     and the empty note is gone; released, the failure note reads
//     "Signals could not be loaded." and the loading note is gone;
//   * the third click: once the read is out, the loading note shows
//     and the failure is gone; released, the empty note shows and
//     neither the loading note nor the failure shows;
//   * exactly three signals reads were sent, and the page raises no
//     error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2046 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// The detail's twelve 30-day forecast periods from 2026-10-10, none
// of them overridden.
const FORECAST_PERIODS = (() => {
  const periods = [];
  let start = Date.parse('2026-10-10T00:00:00Z');
  for (let i = 0; i < 12; i += 1) {
    periods.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(start + 29 * DAY),
      quantity: 100,
      override_days: 0,
    });
    start += 30 * DAY;
  }
  return periods;
})();

// Twelve 30-day history buckets ending the day before the first
// forecast period.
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

// The one forecast: item A at site S1, of the smooth class, no
// overridden buckets.
const A_DETAIL = {
  item_code: 'A',
  site_code: 'S1',
  as_of: '2026-10-09',
  demand_class: 'smooth',
  method: 'ses',
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: 1200,
  total_effective_forecast: 1200,
  overridden_buckets: 0,
  forecast: FORECAST_PERIODS,
  backtest: { mae: 2.25, baseline_mae: 3.0, wape: 0.2, bias: -0.05 },
  arithmetic:
    'ses: forecast = final level 100.0, repeated for each of the 12 buckets (1200.0 units)',
  history: historyBuckets(12, [100, 90, 110]),
};

// The one row GET /api/forecast answers with: the detail minus its
// history, the way the list carries it.
const A_ROW = (() => {
  const { history, ...rest } = A_DETAIL;
  return rest;
})();

// The signals answers, in turn: empty, a 500, empty.
const SIGNAL_ANSWERS = [
  { status: 200, body: [] },
  { status: 500, body: { detail: 'signals upstream unavailable' } },
  { status: 200, body: [] },
];

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The four
// reads the Demand view's pass needs answer as the criteria name
// them; GET /api/demand-signals counts its reads and holds each
// answer until release() lets it go. Everything else answers 404.
async function mockApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: 0,
    overrideGets: 0,
    signalsGets: 0,
    held: [],
  };
  const deepCopy = (value) => JSON.parse(JSON.stringify(value));
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: deepCopy([A_ROW]) });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/by-key') {
      api.byKeyGets += 1;
      return route.fulfill({ status: 200, json: deepCopy(A_DETAIL) });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/overrides') {
      api.overrideGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && url.pathname === '/api/demand-signals') {
      api.signalsGets += 1;
      const answer =
        SIGNAL_ANSWERS[api.signalsGets - 1] || { status: 404, body: { detail: 'Not Found' } };
      // Hold the answer until the test releases this read.
      return new Promise((done) => {
        api.held.push(() => {
          route.fulfill({ status: answer.status, json: deepCopy(answer.body) });
          done();
        });
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  // Let the next held signals answer go.
  const release = () => {
    const next = api.held.shift();
    if (next) {
      next();
    }
  };
  return { api, release };
}

test('issue2046 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const { api, release } = await mockApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // --- The detail ----------------------------------------------------
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('.d-overrides-note')).toHaveText('No overrides for this item-site.');

  // --- On demand: no signals read until the click --------------------
  const showButton = page.locator('[data-testid="demand-signals-show"]');
  await expect(showButton).toHaveText('Show signals');
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveCount(0);
  expect(api.signalsGets).toBe(0);

  // --- First click: the loading note, then the empty note ------------
  await showButton.click();
  await expect.poll(() => api.signalsGets).toBe(1);
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveText(
    'Loading signals\u2026',
  );
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveCount(0);
  release();
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveText(
    'No demand signals for this item-site.',
  );
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveCount(0);
  await expect(showButton).toHaveText('Refresh signals');

  // --- Second click: the loading note, then the failure --------------
  await showButton.click();
  await expect.poll(() => api.signalsGets).toBe(2);
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveText(
    'Loading signals\u2026',
  );
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveCount(0);
  release();
  await expect(page.locator('[data-testid="demand-signals-error"] .d-signals-msg')).toHaveText(
    'Couldn\u2019t load the demand signals: signals upstream unavailable.',
  );
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveCount(0);

  // --- Third click: the loading note, then the empty note again ------
  await showButton.click();
  await expect.poll(() => api.signalsGets).toBe(3);
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveText(
    'Loading signals\u2026',
  );
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  release();
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveText(
    'No demand signals for this item-site.',
  );
  await expect(page.locator('[data-testid="demand-signals-loading"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);

  expect(api.signalsGets).toBe(3);
  expect(pageErrors).toEqual([]);
});
