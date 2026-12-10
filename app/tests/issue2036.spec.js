// Proving spec for AIERP issue #2036 — after a save or a withdrawal
// in the Demand view, the list row's "Has overrides" marker follows
// the reloaded detail, also once another row is chosen: each detail
// answer writes its count of overridden forecast buckets back into
// its row, and the list is never read again.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before the
// sign-in's auth routes the way bootAs requires. The handler keeps
// the stored override rows per item-site, as the server does — A at
// S1 starts with one override, id 11, of its first period, 2026-10-10
// to 2026-11-08, with quantity 120 — and counts its list reads. The
// answers:
//   * GET /api/forecast: three rows, item A at sites S1 and S2, both
//     of the intermittent class, and item B at S1, of the smooth
//     class; A at S1 carries overridden_buckets 1, the other two 0;
//   * GET /api/forecast/by-key: the item-site's detail with twelve
//     30-day forecast periods from 2026-10-10, each period its
//     quantity as its effective_quantity and 0 override_days except a
//     period whose newest stored row is an override, which carries
//     that row's quantity as its effective_quantity and 30
//     override_days; the detail's overridden_buckets counts those
//     periods;
//   * GET /api/forecast/overrides: the item-site's stored rows,
//     newest first, each with applies true only when it is an
//     override and the newest row of its period;
//   * POST /api/forecast/overrides and POST
//     /api/forecast/overrides/withdrawals: each adds one stored row
//     with the next id and answers 201;
//   * GET /api/recommendations/by-key: an empirical recommendation,
//     and GET /api/demand-signals: an empty list;
//   * a 404 for every other path.
// The sign-in goes through bootAs in app/tests/session.js, on
// #/demand at 1440x900, and every page error is recorded.
//
// Proves:
//   * the first row, A · S1, is chosen when the view opens: its
//     marker shows, the other two rows have none;
//   * A · S2 chosen: A · S1 keeps its marker, A · S2 has none;
//   * the override of A · S2's period 2026-11-09 saved with quantity
//     90 and reason "Promo week" — the POST's body is exactly
//     {item_code: 'A', site_code: 'S2', period_start: '2026-11-09',
//     quantity: 90, reason: 'Promo week'} — one override row shows
//     and A · S2's marker appears;
//   * B · S1 chosen: A · S2 and A · S1 each have a marker, B · S1 has
//     none;
//   * A · S1 chosen: B · S1 has no marker, both A rows have one;
//   * A · S1's first-period override withdrawn with reason "No longer
//     needed" — the POST's body is exactly {item_code: 'A',
//     site_code: 'S1', period_start: '2026-10-10', reason: 'No longer
//     needed'} — no override row shows and A · S1's marker is gone;
//   * A · S2 chosen: A · S1 has no marker, A · S2 has one, B · S1 has
//     none;
//   * the list was read exactly once, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2036 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

const AS_OF = '2026-10-09';

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// The twelve 30-day forecast periods from 2026-10-10, oldest first.
function forecastPeriods() {
  const buckets = [];
  let start = Date.UTC(2026, 9, 10);
  for (let i = 0; i < 12; i += 1) {
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(start + 29 * 86400000),
    });
    start += 30 * 86400000;
  }
  return buckets;
}

const PERIODS = forecastPeriods();

// The periods' statistical quantities: item A's intermittent series
// and item B's smooth one.
const A_QUANTITIES = [30, 0, 40, 0, 25, 0, 35, 0, 20, 0, 45, 0];
const B_QUANTITIES = new Array(12).fill(24);

// The three list rows, in the order the list answers them: item A at
// sites S1 and S2, both intermittent, and item B at S1, smooth; A at
// S1 carries one overridden bucket, the other two none.
const LIST_ROWS = [
  {
    item_code: 'A',
    site_code: 'S1',
    as_of: AS_OF,
    demand_class: 'intermittent',
    method: 'croston',
    total_forecast: A_QUANTITIES.reduce((sum, quantity) => sum + quantity, 0),
    overridden_buckets: 1,
    backtest: { mae: 4.2, baseline_mae: 5.1, wape: 0.31, bias: 0.02 },
  },
  {
    item_code: 'A',
    site_code: 'S2',
    as_of: AS_OF,
    demand_class: 'intermittent',
    method: 'croston',
    total_forecast: A_QUANTITIES.reduce((sum, quantity) => sum + quantity, 0),
    overridden_buckets: 0,
    backtest: { mae: 3.6, baseline_mae: 4.4, wape: 0.27, bias: -0.01 },
  },
  {
    item_code: 'B',
    site_code: 'S1',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    total_forecast: B_QUANTITIES.reduce((sum, quantity) => sum + quantity, 0),
    overridden_buckets: 0,
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
  },
];

// count 30-day history buckets ending on 2026-10-09, oldest first;
// the quantities repeat.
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

// The item-site's by-key detail: twelve 30-day forecast periods from
// 2026-10-10, each period its quantity as its effective_quantity and
// 0 override_days except a period whose newest stored row is an
// override, which carries that row's quantity as its
// effective_quantity and 30 override_days; the detail's
// overridden_buckets counts those periods.
function detailFor(api, item, site) {
  const quantities = item === 'B' ? B_QUANTITIES : A_QUANTITIES;
  const latest = {};
  (api.stored[item + '|' + site] || []).forEach((row) => {
    if (!latest[row.period_start] || row.id > latest[row.period_start].id) {
      latest[row.period_start] = row;
    }
  });
  let overriddenBuckets = 0;
  let totalEffective = 0;
  const forecast = PERIODS.map((period, index) => {
    const row = latest[period.bucket_start];
    if (row && row.kind === 'override') {
      overriddenBuckets += 1;
      totalEffective += row.quantity;
      return {
        bucket_start: period.bucket_start,
        bucket_end: period.bucket_end,
        quantity: quantities[index],
        effective_quantity: row.quantity,
        override_days: 30,
      };
    }
    totalEffective += quantities[index];
    return {
      bucket_start: period.bucket_start,
      bucket_end: period.bucket_end,
      quantity: quantities[index],
      effective_quantity: quantities[index],
      override_days: 0,
    };
  });
  return {
    item_code: item,
    site_code: site,
    as_of: AS_OF,
    demand_class: item === 'B' ? 'smooth' : 'intermittent',
    method: item === 'B' ? 'ses' : 'croston',
    params: item === 'B' ? { alpha: 0.3 } : { alpha: 0.2, beta: 0.05 },
    history_buckets: 24,
    total_forecast: quantities.reduce((sum, quantity) => sum + quantity, 0),
    total_effective_forecast: totalEffective,
    overridden_buckets: overriddenBuckets,
    correction: null,
    forecast,
    backtest:
      item === 'B'
        ? { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 }
        : { mae: 4.2, baseline_mae: 5.1, wape: 0.31, bias: 0.02 },
    arithmetic:
      item === 'B'
        ? 'ses: forecast = final level 24.0, repeated for each of the 12 buckets (288.0 units)'
        : 'croston: forecast = 37.5 units per bucket on average (195.0 units)',
    history: historyBuckets(24, [0, 3, 0, 7, 0, 2, 0, 9]),
  };
}

// The empirical read's answer: reorder point 44, safety stock 12,
// service level 0.95, 9 of 24 spans with demand.
const EMPIRICAL_ANSWER = {
  empirical: {
    reorder_point_units: 44,
    safety_stock_units: 12,
    service_level: 0.95,
    arithmetic: 'reorder point = demand during lead time (32) + safety stock (12)',
    spans_with_demand: 9,
    spans: 24,
  },
};

// The /api/** mocks for one page: the single handler keeps the
// stored override rows per item-site, as the server does, and counts
// the list reads. The two POST routes each add one stored row with
// the next id and answer 201, the by-key detail and the overrides
// list answer from the stored rows, and every other path answers
// 404. The caller registers this before bootAs's auth routes.
async function mockDemandApi(page) {
  const api = {
    listReads: 0,
    savePosts: [],
    withdrawPosts: [],
    stored: {
      'A|S1': [
        {
          id: 11,
          kind: 'override',
          item_code: 'A',
          site_code: 'S1',
          period_start: '2026-10-10',
          period_end: '2026-11-08',
          quantity: 120,
          reason: 'Trade show',
          created_by_name: 'Pat Admin',
          created_at: '2026-10-01T09:30:00Z',
        },
      ],
      'A|S2': [],
      'B|S1': [],
    },
  };
  let nextId = 12;
  const periodEnd = (periodStart) =>
    isoDay(Date.parse(periodStart + 'T00:00:00Z') + 29 * 86400000);
  const addStored = (item, site, row) => {
    const key = item + '|' + site;
    if (!api.stored[key]) {
      api.stored[key] = [];
    }
    api.stored[key].push(row);
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (pathname === '/api/forecast' && method === 'GET') {
      api.listReads += 1;
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(LIST_ROWS)),
      });
    }
    if (pathname === '/api/forecast/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      return route.fulfill({ status: 200, json: detailFor(api, item, site) });
    }
    if (pathname === '/api/forecast/overrides' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      const stored = (api.stored[item + '|' + site] || [])
        .slice()
        .sort((left, right) => right.id - left.id);
      const newest = {};
      stored.forEach((row) => {
        if (!newest[row.period_start] || row.id > newest[row.period_start]) {
          newest[row.period_start] = row.id;
        }
      });
      return route.fulfill({
        status: 200,
        json: stored.map((row) => ({
          ...row,
          applies: row.kind === 'override' && newest[row.period_start] === row.id,
        })),
      });
    }
    if (pathname === '/api/forecast/overrides' && method === 'POST') {
      const body = JSON.parse(request.postData());
      api.savePosts.push(body);
      const row = {
        id: nextId,
        kind: 'override',
        item_code: body.item_code,
        site_code: body.site_code,
        period_start: body.period_start,
        period_end: periodEnd(body.period_start),
        quantity: body.quantity,
        reason: body.reason,
        created_by_name: 'ca-admin',
        created_at: new Date().toISOString(),
      };
      nextId += 1;
      addStored(body.item_code, body.site_code, row);
      return route.fulfill({ status: 201, json: row });
    }
    if (pathname === '/api/forecast/overrides/withdrawals' && method === 'POST') {
      const body = JSON.parse(request.postData());
      api.withdrawPosts.push(body);
      const row = {
        id: nextId,
        kind: 'withdrawal',
        item_code: body.item_code,
        site_code: body.site_code,
        period_start: body.period_start,
        period_end: periodEnd(body.period_start),
        quantity: null,
        reason: body.reason,
        created_by_name: 'ca-admin',
        created_at: new Date().toISOString(),
      };
      nextId += 1;
      addStored(body.item_code, body.site_code, row);
      return route.fulfill({ status: 201, json: row });
    }
    if (pathname === '/api/recommendations/by-key' && method === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(EMPIRICAL_ANSWER)) });
    }
    if (pathname === '/api/demand-signals' && method === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

test('issue2036 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // A row is the .d-row with its item and site; its marker is the
  // badge inside it.
  const marker = (item, site) =>
    page.locator(
      '.d-row[data-item="' + item + '"][data-site="' + site + '"] [data-testid="demand-row-overridden"]',
    );
  // Choosing a row waits for its detail: the title reading its item,
  // " · " and its site, and the twelve period "Override" buttons.
  async function choose(item, site) {
    await page
      .locator('.d-row[data-item="' + item + '"][data-site="' + site + '"]')
      .click();
    await expect(page.locator('.d-detail-title')).toHaveText(item + ' \u00b7 ' + site);
    await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  }

  // A · S1 is the first row, so it is chosen when the view opens.
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(marker('A', 'S1')).toHaveCount(1);
  await expect(marker('A', 'S2')).toHaveCount(0);
  await expect(marker('B', 'S1')).toHaveCount(0);

  // A · S2 chosen: A · S1 keeps its marker, A · S2 has none.
  await choose('A', 'S2');
  await expect(marker('A', 'S1')).toHaveCount(1);
  await expect(marker('A', 'S2')).toHaveCount(0);

  // The override of A · S2's period 2026-11-09: quantity 90, reason
  // "Promo week", saved.
  await page
    .locator('[data-testid="override-open"][data-period-start="2026-11-09"]')
    .click();
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(1);
  await page.fill('[data-testid="override-quantity"]', '90');
  await page.fill('[data-testid="override-reason"]', 'Promo week');
  await page.click('[data-testid="override-save"]');
  await expect.poll(() => api.savePosts.length).toBe(1);
  expect(api.savePosts[0]).toEqual({
    item_code: 'A',
    site_code: 'S2',
    period_start: '2026-11-09',
    quantity: 90,
    reason: 'Promo week',
  });
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(1);
  await expect(marker('A', 'S2')).toHaveCount(1);

  // B · S1 chosen: A · S2 and A · S1 each have a marker, B · S1 has
  // none.
  await choose('B', 'S1');
  await expect(marker('A', 'S2')).toHaveCount(1);
  await expect(marker('A', 'S1')).toHaveCount(1);
  await expect(marker('B', 'S1')).toHaveCount(0);

  // A · S1 chosen: B · S1 has no marker, both A rows have one.
  await choose('A', 'S1');
  await expect(marker('B', 'S1')).toHaveCount(0);
  await expect(marker('A', 'S1')).toHaveCount(1);
  await expect(marker('A', 'S2')).toHaveCount(1);

  // A · S1's first-period override withdrawn: reason "No longer
  // needed".
  await page
    .locator(
      '[data-testid="override-row"][data-period-start="2026-10-10"] [data-testid="override-withdraw"]',
    )
    .click();
  await expect(page.locator('[data-testid="withdraw-form"]')).toHaveCount(1);
  await page.fill('[data-testid="withdraw-reason"]', 'No longer needed');
  await page.click('[data-testid="withdraw-save"]');
  await expect.poll(() => api.withdrawPosts.length).toBe(1);
  expect(api.withdrawPosts[0]).toEqual({
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-10-10',
    reason: 'No longer needed',
  });
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(0);
  await expect(marker('A', 'S1')).toHaveCount(0);

  // A · S2 chosen: A · S1 has no marker, A · S2 has one, B · S1 has
  // none.
  await choose('A', 'S2');
  await expect(marker('A', 'S1')).toHaveCount(0);
  await expect(marker('A', 'S2')).toHaveCount(1);
  await expect(marker('B', 'S1')).toHaveCount(0);

  // The list was read exactly once, and the page raises no error.
  expect(api.listReads).toBe(1);
  expect(pageErrors).toEqual([]);
});
