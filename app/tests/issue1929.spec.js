// Proving spec for AIERP issue #1929 — the Demand view's realised
// accuracy: the three accuracy lines above the list and the detail
// panes, the list's "Realised error" column and the "Realised, one
// period ahead" section of the detail pane, with their four accuracy
// reads, move out of the view (app/js/demand.js) into a module of
// their own, app/js/demand-realised.js, which registers itself on
// window.DemandRealised as an object with the six functions attach,
// load, summaryHtml, cellText, detailHtml and reset. At boot the
// view attaches the module with one host object — the view's state,
// EM_DASH, render, percent, figure2 and quantityText — and calls the
// module where it called the section: summaryHtml() between the
// filter chips and the split, cellText(item, site) for the "Realised
// error" cell's text, detailHtml(item, site) right after the
// backtest, load() with the list load and reset() from the sign-out
// reset; the view works without the module whose script did not
// load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires) and the test counts each of
// the four accuracy reads: the list — two forecast rows with their
// by-key details, each with two forecast periods and twelve history
// buckets, item A at S1 lumpy first and item B at S1 smooth, no
// stored overrides; the one-period-ahead accuracy read
// (bucket_index=1), one page — 976 periods compared overall, 27%
// error and -4% bias, A at S1 with forecast total 240, actual total
// 215.5, 12% error, +5% bias, 500 periods compared and no
// overridden period, B at S1 with forecast total 1560.125, actual
// total 1480.5, 18% error, +2% bias, 876 periods compared, an
// effective total of 1234.5, an effective error of 18%, two
// overridden periods and value_added 0.03; the all-horizons read —
// 6,051 periods compared, 42% error, +6% bias, three overridden
// periods and value_added 0.042, which the test can hold until it
// releases it; the signals read — 1,200 periods compared, 20% error
// before, 4% after, value_added 0.16; the corrections read — 1,200
// periods compared, 25% error as forecast, 10% if corrected,
// value_added 0.15; A's recommendation by-key, with an empirical
// block, so A's detail has the "Reorder point from past demand"
// section; a 404 for everything else. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, on #/demand at
// 1440x900, and every page error is recorded.
//
// Proves:
//   * with the module: window.DemandRealised is registered with the
//     six functions attach, load, summaryHtml, cellText, detailHtml
//     and reset; with A chosen, the summary line reads "Realised
//     accuracy. One period ahead: 27% error, -4% bias, 976 periods
//     compared. All horizons: 42% error, +6% bias, 6,051 periods
//     compared. Overrides: 3 periods overridden, 4.2 points better
//     than the statistical forecast.", the signals line reads
//     "Demand signals: 1,200 periods with a signal, 20.0% error
//     without them, 4.0% with them, 16.0 points better.", the
//     corrections line reads "Proposed corrections: 1,200 periods
//     with a proposal, 25.0% error as forecast, 10.0% if corrected,
//     15.0 points better." and the filter chips, the three lines and
//     the split stand in that order; A's "Realised error" cell reads
//     "12%" and B's "18%"; A's detail has "Realised, one period
//     ahead" with the facts "240", "215.5", "12%", "+5%" and "500",
//     after "Backtest" and before "Reorder point from past demand";
//     each of the four accuracy reads has gone out once; choosing B
//     shows B's facts — "1,560.13", "1,480.5", "18%", "+2%", "876",
//     "1,234.50", "18%" and "3.0 points better", the last in the
//     d-ovr-effect-better class — with the summary line unchanged
//     and no accuracy read going out again; with the all-horizons
//     read held, window.Demand.reset() then
//     window.Demand.activate() loads the view again, and A's detail
//     shows, then window.Demand.reset() empties #demand-root while
//     the read is still out, and once the read answers #demand-root
//     is still empty; the page raises no error;
//   * without the module: a second page aborts its request for
//     js/demand-realised.js — A's detail shows its "Forecast
//     periods" table with two periods, its "Backtest" section and
//     the "Reorder point from past demand" section, the three lines
//     and the "Realised, one period ahead" section are absent, A's
//     and B's "Realised error" cells read an em dash, there is no
//     window.DemandRealised and no accuracy read goes out; choosing
//     B shows B's detail with its two periods, still with no
//     accuracy read; the page raises no error;
//   * the view's source, read from disk, declares none of the 14
//     functions the module takes over and no longer names the
//     reads' paths, their formatters, the loading message or the
//     reads' state.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1929 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass boots two pages and holds a read mid-flight;
// give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

const EM_DASH = '\u2014';
const AS_OF = '2026-10-09';

// The summary line the two accuracy responses' overall measures and
// the all-horizons overrides clause build.
const SUMMARY_TEXT =
  'Realised accuracy. One period ahead: 27% error, -4% bias, 976 ' +
  'periods compared. All horizons: 42% error, +6% bias, 6,051 ' +
  'periods compared. Overrides: 3 periods overridden, 4.2 points ' +
  'better than the statistical forecast.';
// The demand signals line's text.
const SIGNALS_TEXT =
  'Demand signals: 1,200 periods with a signal, 20.0% error without ' +
  'them, 4.0% with them, 16.0 points better.';
// The proposed corrections line's text.
const CORRECTIONS_TEXT =
  'Proposed corrections: 1,200 periods with a proposal, 25.0% error ' +
  'as forecast, 10.0% if corrected, 15.0 points better.';

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day buckets ending on 2026-10-09, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.UTC(2026, 9, 9);
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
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

// The by-key detail for A at S1, lumpy: two forecast periods and
// twelve history buckets, no correction and no overridden bucket.
const DETAIL_A = {
  item_code: 'A',
  site_code: 'S1',
  as_of: AS_OF,
  demand_class: 'lumpy',
  method: 'mean',
  params: {},
  history_buckets: 12,
  total_forecast: 36,
  total_effective_forecast: 36,
  overridden_buckets: 0,
  forecast: [
    {
      bucket_start: '2026-10-10',
      bucket_end: '2026-11-08',
      quantity: 20,
      override_days: 0,
    },
    {
      bucket_start: '2026-11-09',
      bucket_end: '2026-12-08',
      quantity: 16,
      override_days: 0,
    },
  ],
  backtest: { mae: 2.0, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
  arithmetic: 'mean: forecast = 18.0, repeated for each of the 2 buckets (36.0 units)',
  history: historyBuckets(12, [3, 0, 4, 1]),
};

// The by-key detail for B at S1, smooth: two forecast periods and
// twelve history buckets, no correction and no overridden bucket.
const DETAIL_B = {
  item_code: 'B',
  site_code: 'S1',
  as_of: AS_OF,
  demand_class: 'smooth',
  method: 'ses',
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: 150,
  total_effective_forecast: 150,
  overridden_buckets: 0,
  forecast: [
    {
      bucket_start: '2026-10-10',
      bucket_end: '2026-11-08',
      quantity: 100,
      override_days: 0,
    },
    {
      bucket_start: '2026-11-09',
      bucket_end: '2026-12-08',
      quantity: 50,
      override_days: 0,
    },
  ],
  backtest: { mae: 2.25, baseline_mae: 3.0, wape: 0.2, bias: -0.05 },
  arithmetic:
    'ses: forecast = final level 75.0, repeated for each of the 2 buckets (150.0 units)',
  history: historyBuckets(12, [70, 80, 90, 110]),
};

// The two list rows, in API order (A first): the details without
// their history buckets.
const ROWS = [DETAIL_A, DETAIL_B].map(({ history, ...rest }) => rest);

const DETAILS = {
  'A|S1': DETAIL_A,
  'B|S1': DETAIL_B,
};

// The one-period-ahead accuracy read (bucket_index=1), one page:
// 976 periods compared overall, 27% error and -4% bias. A at S1
// covers no overridden period; B at S1 covers two, 3.0 points
// better.
const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 976,
  overall: { forecast_total: 5000, actual_total: 4600, wape: 0.27, bias: -0.04 },
  by_horizon: [
    {
      bucket_index: 1,
      compared_buckets: 976,
      forecast_total: 5000,
      actual_total: 4600,
      wape: 0.27,
      bias: -0.04,
    },
  ],
  item_sites: [
    {
      item_code: 'A',
      site_code: 'S1',
      method: 'mean',
      compared_buckets: 500,
      forecast_total: 240,
      actual_total: 215.5,
      wape: 0.12,
      bias: 0.05,
      overridden_buckets: 0,
      value_added: null,
    },
    {
      item_code: 'B',
      site_code: 'S1',
      method: 'ses',
      compared_buckets: 876,
      forecast_total: 1560.125,
      actual_total: 1480.5,
      wape: 0.18,
      bias: 0.02,
      effective_total: 1234.5,
      effective_wape: 0.18,
      overridden_buckets: 2,
      value_added: 0.03,
    },
  ],
};

// The all-horizons accuracy read: 6,051 periods compared, 42%
// error, +6% bias, three overridden periods, 4.2 points better than
// the statistical forecast.
const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 6051,
  overall: {
    forecast_total: 30000,
    actual_total: 28000,
    wape: 0.42,
    bias: 0.06,
    overridden_buckets: 3,
    value_added: 0.042,
  },
  by_horizon: [],
  item_sites: [],
};

// The demand signals read: 1,200 periods with a signal, 20% error
// without them, 4% with them, 16 points better.
const ACCURACY_SIGNALS = {
  as_of: AS_OF,
  compared_buckets: 1200,
  before_wape: 0.2,
  after_wape: 0.04,
  value_added: 0.16,
};

// The proposed corrections read: 1,200 periods with a proposal, 25%
// error as forecast, 10% if corrected, 15 points better.
const ACCURACY_CORRECTIONS = {
  as_of: AS_OF,
  compared_buckets: 1200,
  before_wape: 0.25,
  after_wape: 0.1,
  value_added: 0.15,
};

// A's GET /api/recommendations/by-key answer: an empirical block
// with 60 reorder point units, 52 safety stock units, a 0.95
// service level and 74 of 345 spans with demand, and a current
// reorder point of 0 — so A's detail carries the "Reorder point from
// past demand" section.
const A_RECOMMENDATION = {
  item_code: 'A',
  site_code: 'S1',
  as_of: AS_OF,
  status: 'ok',
  demand_class: 'lumpy',
  method: 'empirical_lead_time_demand',
  notes: [],
  current: { reorder_point: 0, safety_stock: null },
  empirical: {
    method: 'empirical_lead_time_demand',
    window_days: 14,
    spans: 345,
    spans_with_demand: 74,
    service_level: 0.95,
    reorder_point: 59.2,
    reorder_point_units: 60,
    mean_lead_time_demand: 7.2,
    safety_stock: 51.4,
    safety_stock_units: 52,
    arithmetic:
      'empirical: reorder point 59.2 -> 60 units, safety stock 51.4 -> 52 units',
  },
};

// The /api/** mocks for one page: the list, the by-key details, no
// stored overrides, the four accuracy reads — the all-horizons one
// held while api.holdAll is set, released by api.releaseAll — and
// A's recommendation by-key, a 404 for anything else. api counts
// each of the four accuracy reads and the other requests, so the
// spec can prove when they went out. The caller registers this
// before bootAs's auth routes.
async function mockDemandApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: [],
    overrideGets: 0,
    recommendationGets: [],
    aheadGets: 0,
    allGets: 0,
    signalsGets: 0,
    correctionsGets: 0,
    holdAll: false,
    heldAll: null,
  };
  api.releaseAll = () => {
    api.holdAll = false;
    if (api.heldAll) {
      const route = api.heldAll;
      api.heldAll = null;
      route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ACCURACY_ALL)),
      });
    }
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === '/api/forecast' && method === 'GET') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ROWS)) });
    }
    if (url.pathname === '/api/forecast/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.byKeyGets.push({ item, site });
      const detail = DETAILS[item + '|' + site];
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(detail)) });
    }
    if (url.pathname === '/api/forecast/overrides' && method === 'GET') {
      api.overrideGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/forecast/accuracy' && method === 'GET') {
      if (url.searchParams.get('bucket_index') === '1') {
        api.aheadGets += 1;
        return route.fulfill({
          status: 200,
          json: JSON.parse(JSON.stringify(ACCURACY_AHEAD)),
        });
      }
      api.allGets += 1;
      if (api.holdAll) {
        api.heldAll = route; // held until releaseAll
        return;
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_ALL)) });
    }
    if (url.pathname === '/api/forecast/accuracy/signals' && method === 'GET') {
      api.signalsGets += 1;
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ACCURACY_SIGNALS)),
      });
    }
    if (url.pathname === '/api/forecast/accuracy/corrections' && method === 'GET') {
      api.correctionsGets += 1;
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ACCURACY_CORRECTIONS)),
      });
    }
    if (url.pathname === '/api/recommendations/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.recommendationGets.push({ item, site });
      if (item === 'A' && site === 'S1') {
        return route.fulfill({
          status: 200,
          json: JSON.parse(JSON.stringify(A_RECOMMENDATION)),
        });
      }
      return route.fulfill({ status: 404, json: { detail: 'item site not found' } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The "Realised, one period ahead" section's facts, as [label,
// value] pairs in the section's order.
function realisedFacts(page) {
  return () =>
    page
      .locator('[data-testid="demand-realised-detail"]')
      .evaluate((section) =>
        Array.from(section.querySelectorAll('.d-fact')).map((fact) => [
          fact.querySelector('dt').textContent,
          fact.querySelector('dd').textContent,
        ]),
      );
}

test('issue1929 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the module ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // The module registered itself on window.DemandRealised with the
  // six functions the view calls through.
  const registered = await page.evaluate(() => {
    const mod = window.DemandRealised;
    if (!mod) {
      return null;
    }
    return ['attach', 'load', 'summaryHtml', 'cellText', 'detailHtml', 'reset'].map(
      (name) => typeof mod[name] === 'function',
    );
  });
  expect(registered).toEqual([true, true, true, true, true, true]);

  // A is the first row, so it is chosen when the view opens.
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // The three lines: the summary line reads the two overall measures
  // and the all-horizons overrides clause, the signals line and the
  // corrections line read their own overall measures.
  await expect(page.locator('[data-testid="demand-realised"]')).toHaveText(SUMMARY_TEXT);
  await expect(page.locator('[data-testid="demand-realised-signals"]')).toHaveText(SIGNALS_TEXT);
  await expect(page.locator('[data-testid="demand-realised-corrections"]')).toHaveText(
    CORRECTIONS_TEXT,
  );

  // The filter chips, the three lines and the split stand in that
  // order (other elements may sit between them).
  const topOrder = await page.evaluate(() => {
    const root = document.querySelector('#demand-root');
    if (!root) {
      return null;
    }
    const children = Array.from(root.children);
    const indexOf = (match) => children.findIndex(match);
    return {
      chips: indexOf((el) => el.classList.contains('d-chips')),
      summary: indexOf((el) => el.getAttribute('data-testid') === 'demand-realised'),
      signals: indexOf((el) => el.getAttribute('data-testid') === 'demand-realised-signals'),
      corrections: indexOf((el) => el.getAttribute('data-testid') === 'demand-realised-corrections'),
      split: indexOf((el) => el.classList.contains('d-split')),
    };
  });
  expect(topOrder).not.toBeNull();
  expect(topOrder.chips).toBeGreaterThanOrEqual(0);
  expect(topOrder.summary).toBeGreaterThan(topOrder.chips);
  expect(topOrder.signals).toBeGreaterThan(topOrder.summary);
  expect(topOrder.corrections).toBeGreaterThan(topOrder.signals);
  expect(topOrder.split).toBeGreaterThan(topOrder.corrections);

  // The "Realised error" column: A's cell reads "12%" and B's "18%".
  await expect(
    page.locator('[data-testid="demand-row"][data-item="A"] .d-realised'),
  ).toHaveText('12%');
  await expect(
    page.locator('[data-testid="demand-row"][data-item="B"] .d-realised'),
  ).toHaveText('18%');

  // The section: "Realised, one period ahead" with A's facts, after
  // "Backtest" and before "Reorder point from past demand".
  const realised = page.locator('[data-testid="demand-realised-detail"]');
  await expect(realised).toBeVisible();
  await expect(realised.locator('h3')).toHaveText('Realised, one period ahead');
  await expect.poll(realisedFacts(page)).toEqual([
    ['Forecast total', '240'],
    ['Actual total', '215.5'],
    ['Error', '12%'],
    ['Bias', '+5%'],
    ['Periods compared', '500'],
  ]);
  const sectionOrder = await page.evaluate(() => {
    const inner = document.querySelector('.d-detail-inner');
    if (!inner) {
      return null;
    }
    return Array.from(inner.querySelectorAll(':scope > section')).map((section) => {
      const heading = section.querySelector('h3');
      return heading ? heading.textContent : null;
    });
  });
  expect(sectionOrder).not.toBeNull();
  const backtestIndex = sectionOrder.indexOf('Backtest');
  const realisedIndex = sectionOrder.indexOf('Realised, one period ahead');
  const empiricalIndex = sectionOrder.indexOf('Reorder point from past demand');
  expect(backtestIndex).toBeGreaterThanOrEqual(0);
  expect(realisedIndex).toBeGreaterThan(backtestIndex);
  expect(empiricalIndex).toBeGreaterThan(realisedIndex);

  // Each of the four accuracy reads has gone out once.
  expect(api.aheadGets).toBe(1);
  expect(api.allGets).toBe(1);
  expect(api.signalsGets).toBe(1);
  expect(api.correctionsGets).toBe(1);

  // Choosing B shows B's facts, the last of them in the
  // d-ovr-effect-better class; the summary line is unchanged, and no
  // accuracy read goes out again.
  await page.click('[data-testid="demand-row"][data-item="B"]');
  await expect(page.locator('.d-detail-title')).toHaveText('B \u00b7 S1');
  await expect.poll(realisedFacts(page)).toEqual([
    ['Forecast total', '1,560.13'],
    ['Actual total', '1,480.5'],
    ['Error', '18%'],
    ['Bias', '+2%'],
    ['Periods compared', '876'],
    ['Effective forecast total', '1,234.50'],
    ['Effective error', '18%'],
    ['Overrides\u2019 effect', '3.0 points better'],
  ]);
  await expect(
    page.locator('[data-testid="demand-realised-detail"] .d-ovr-effect-better'),
  ).toHaveText('3.0 points better');
  await expect(page.locator('[data-testid="demand-realised"]')).toHaveText(SUMMARY_TEXT);
  expect(api.aheadGets).toBe(1);
  expect(api.allGets).toBe(1);
  expect(api.signalsGets).toBe(1);
  expect(api.correctionsGets).toBe(1);

  // Sign out with a read out: the all-horizons read is held;
  // window.Demand.reset() then window.Demand.activate() loads the
  // view again, and A's detail shows.
  api.holdAll = true;
  await page.evaluate(() => window.Demand.reset());
  await page.evaluate(() => window.Demand.activate());
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // While the read is still out, window.Demand.reset() empties
  // #demand-root.
  await page.evaluate(() => window.Demand.reset());
  expect(await page.evaluate(() => document.querySelector('#demand-root').innerHTML)).toBe('');

  // Once the read answers, #demand-root is still empty: the stale
  // answer is ignored, and the page raises no error.
  api.releaseAll();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => document.querySelector('#demand-root').innerHTML)).toBe('');
  expect(pageErrors).toEqual([]);

  // --- Without the module --------------------------------------------------

  // A second page aborts its request for js/demand-realised.js.
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = await mockDemandApi(bare);
  await bare.route('**/js/demand-realised.js', (route) => route.abort());
  await bootAs(bare, '/#/demand', 'admin');

  // A's detail shows its "Forecast periods" table with two periods,
  // its "Backtest" section and the "Reorder point from past demand"
  // section.
  await expect(bare.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  await expect(bare.locator('[data-testid="demand-periods"]')).toBeVisible();
  await expect(bare.locator('[data-testid="demand-period"]')).toHaveCount(2);
  await expect(bare.locator('section[aria-label="Backtest"] h3')).toHaveText('Backtest');
  await expect(bare.locator('[data-testid="demand-empirical"]')).toBeVisible();

  // The three lines and the "Realised, one period ahead" section are
  // absent, and A's and B's "Realised error" cells read an em dash.
  await expect(bare.locator('[data-testid="demand-realised"]')).toHaveCount(0);
  await expect(bare.locator('[data-testid="demand-realised-signals"]')).toHaveCount(0);
  await expect(bare.locator('[data-testid="demand-realised-corrections"]')).toHaveCount(0);
  await expect(bare.locator('[data-testid="demand-realised-detail"]')).toHaveCount(0);
  await expect(
    bare.locator('[data-testid="demand-row"][data-item="A"] .d-realised'),
  ).toHaveText(EM_DASH);
  await expect(
    bare.locator('[data-testid="demand-row"][data-item="B"] .d-realised'),
  ).toHaveText(EM_DASH);

  // There is no window.DemandRealised, and no accuracy read went out.
  const bareRegistered = await bare.evaluate(() => typeof window.DemandRealised);
  expect(bareRegistered).toBe('undefined');
  expect(bareApi.aheadGets).toBe(0);
  expect(bareApi.allGets).toBe(0);
  expect(bareApi.signalsGets).toBe(0);
  expect(bareApi.correctionsGets).toBe(0);

  // Choosing B shows B's detail with its two periods, still with no
  // accuracy read; the page raises no error.
  await bare.click('[data-testid="demand-row"][data-item="B"]');
  await expect(bare.locator('.d-detail-title')).toHaveText('B \u00b7 S1');
  await expect(bare.locator('[data-testid="demand-period"]')).toHaveCount(2);
  expect(bareApi.aheadGets).toBe(0);
  expect(bareApi.allGets).toBe(0);
  expect(bareApi.signalsGets).toBe(0);
  expect(bareApi.correctionsGets).toBe(0);
  expect(pageErrors).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source ----------------------------------------------------

  // The view on disk declares none of the 14 functions the module
  // takes over ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'demand.js'), 'utf8');
  const movedFunctions = [
    'isScaledNumber',
    'percent1',
    'signedPercent',
    'pointsText',
    'aheadKey',
    'aheadMapFor',
    'aheadEntry',
    'renderRealisedSummary',
    'summaryOverrideClause',
    'renderRealisedSignalsLine',
    'renderRealisedCorrectionsLine',
    'renderRealisedDetail',
    'overrideEffectFacts',
    'startAccuracyLoad',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(false);
  }
  // ... and it no longer names the reads' paths, their formatters,
  // the loading message or the reads' state.
  for (const name of [
    'accuracySeq',
    'aheadPageSites',
    'aheadMap',
    'aheadMapSource',
    'aheadMapPages',
    'ACCURACY_AHEAD_PATH',
    'ACCURACY_ALL_PATH',
    'ACCURACY_SIGNALS_PATH',
    'ACCURACY_CORRECTIONS_PATH',
    'REALISED_LOADING',
    'PERCENT1_FORMATTER',
    'POINTS_FORMATTER',
  ]) {
    expect(viewSource.includes(name), name).toBe(false);
  }
});
