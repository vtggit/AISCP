// Proving spec for AIERP issue #2035 — the Demand view's detail pane
// keeps its scroll position across every rebuild that shows the same
// item-site's detail before and after it — a form opening or closing,
// a panel's answer, a pressed chip, the reloaded detail after a
// withdrawal (the skeleton shown meanwhile does not count) — and a
// newly chosen item-site opens at its top.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires), and the mock records each
// by-key read and each withdrawal body: the list holds two forecast
// rows, item A at sites S1 and S2, both of the intermittent demand
// class; each by-key detail is of the intermittent class with no
// correction, 24 history buckets, twelve 30-day forecast periods from
// 2026-10-10 and an arithmetic of twelve lines, and S1's first period
// is overridden to 120 until the withdrawal. The first by-key read
// answers at once, every later one 400 ms late, so the panels'
// answers land while the reloaded detail is still loading. The stored
// overrides hold, for A at S1, the first period's row — id 11, 120,
// "Trade show" — applying until the withdrawal, and the completed
// period 2026-09-10 to 2026-10-09's row, id 12, 80, "Autumn", which
// applies; none for A at S2. The withdrawal answers 201 with its
// body, and from then on row 11 no longer applies and S1's first
// period is no longer overridden. The empirical read answers the
// empirical block — reorder point 44, safety stock 12, service level
// 0.95, 9 of 24 spans with demand — its first read held until the
// test releases it, later ones at once. The demand signals read
// answers an empty list, and everything else gets a 404. The sign-in
// goes through bootAs in app/tests/session.js, on #/demand at
// 1440x900, and every page error is recorded.
//
// Proves:
//   * A · S1's detail shows its two override rows with the first
//     empirical read still out — no "Reorder point from past demand"
//     section yet — and the pane's scroll room is over 400 px;
//   * scrolled so the first period's row's "Withdraw" button stands
//     120 px below the pane's top, the pane's position P is over 200
//     and at least 150 below the scroll room, and 300 ms later the
//     pane is still at P;
//   * released, the empirical read's section shows and the pane is at
//     P;
//   * the intermittent chip pressed — aria-pressed "true", A · S1
//     kept in the list — the pane is at P;
//   * the first period's row's "Withdraw" opens its form — the form's
//     box inside the pane's box — and the pane is at P; with "No
//     longer needed" typed and the withdrawal sent, one withdrawal and
//     a second by-key read go out; the reloaded detail then shows one
//     override row and no skeleton, the second empirical read's
//     section shows, and the pane is at P;
//   * A · S2's row chosen: its title and its empirical section show,
//     its pane has over 150 px of scroll room, and the pane is at 0;
//   * the page raises no error.
//
// Code inside page.evaluate uses only values written inside that
// callback or passed to it as plain data.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2035 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The withdrawal's reloaded detail answers 400 ms late and the pass
// polls through it; give slow CI runners room.
test.setTimeout(120000);

const AS_OF = '2026-10-09';

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day history buckets ending on 2026-10-09, oldest first;
// the quantities repeat — an intermittent series with zero buckets.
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

const S1_PERIOD_QUANTITIES = [90, 0, 40, 0, 60, 0, 30, 0, 50, 0, 20, 0];
const S2_PERIOD_QUANTITIES = [70, 0, 30, 0, 50, 0, 20, 0, 40, 0, 10, 0];
const HISTORY_QUANTITIES = [0, 3, 0, 7, 0, 2, 0, 9, 0, 4, 0, 6];

// The two forecast rows, item A at sites S1 and S2, both intermittent.
const ROWS = [
  {
    item_code: 'A',
    site_code: 'S1',
    as_of: AS_OF,
    demand_class: 'intermittent',
    method: 'croston',
    total_forecast: S1_PERIOD_QUANTITIES.reduce((sum, quantity) => sum + quantity, 0),
    overridden_buckets: 1,
    backtest: { mae: 4.2, baseline_mae: 5.1, wape: 0.31, bias: 0.02 },
  },
  {
    item_code: 'A',
    site_code: 'S2',
    as_of: AS_OF,
    demand_class: 'intermittent',
    method: 'croston',
    total_forecast: S2_PERIOD_QUANTITIES.reduce((sum, quantity) => sum + quantity, 0),
    overridden_buckets: 0,
    backtest: { mae: 3.6, baseline_mae: 4.4, wape: 0.27, bias: -0.01 },
  },
];

// The by-key detail for A at one site: the intermittent class, no
// correction, 24 history buckets, twelve 30-day forecast periods from
// 2026-10-10 and an arithmetic of twelve lines. S1's first period is
// overridden to 120 until the withdrawal; S2's periods never are.
function detailFor(site, api) {
  const quantities = site === 'S1' ? S1_PERIOD_QUANTITIES : S2_PERIOD_QUANTITIES;
  const overridden = site === 'S1' && !api.withdrawn;
  const forecast = forecastPeriods().map((bucket, index) => {
    const isOverridePeriod = overridden && index === 0;
    const bucketWithQuantity = {
      bucket_start: bucket.bucket_start,
      bucket_end: bucket.bucket_end,
      quantity: quantities[index],
      override_days: isOverridePeriod ? 30 : 0,
    };
    if (isOverridePeriod) {
      bucketWithQuantity.effective_quantity = 120;
    }
    return bucketWithQuantity;
  });
  return {
    item_code: 'A',
    site_code: site,
    as_of: AS_OF,
    demand_class: 'intermittent',
    method: 'croston',
    params: { alpha: 0.2, beta: 0.05 },
    history_buckets: 24,
    total_forecast: quantities.reduce((sum, quantity) => sum + quantity, 0),
    total_effective_forecast: quantities.reduce(
      (sum, quantity, index) => sum + (overridden && index === 0 ? 120 : quantity),
      0,
    ),
    overridden_buckets: overridden ? 1 : 0,
    correction: null,
    forecast,
    backtest: { mae: 4.2, baseline_mae: 5.1, wape: 0.31, bias: 0.02 },
    arithmetic: forecastPeriods().map(
      (bucket, index) => bucket.bucket_start + ': ' + quantities[index],
    ).join('\n'),
    history: historyBuckets(24, HISTORY_QUANTITIES),
  };
}

// The stored overrides for A at one site: for S1, the first period's
// row — id 11, 120, "Trade show" — applying until the withdrawal, and
// the completed period 2026-09-10 to 2026-10-09's row, id 12, 80,
// "Autumn", which applies; none for S2.
function storedOverrides(site, api) {
  if (site !== 'S1') {
    return [];
  }
  return [
    {
      id: 11,
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-10-10',
      period_end: '2026-11-08',
      quantity: 120,
      reason: 'Trade show',
      applies: !api.withdrawn,
      created_by_name: 'Pat Admin',
      created_at: '2026-10-01T09:30:00Z',
    },
    {
      id: 12,
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-09-10',
      period_end: '2026-10-09',
      quantity: 80,
      reason: 'Autumn',
      applies: true,
      created_by_name: 'Pat Admin',
      created_at: '2026-08-12T09:00:00Z',
    },
  ];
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

// The /api/** mocks for one page: the list, the by-key detail, the
// stored overrides, the withdrawal, the empirical read and the demand
// signals read, a 404 for anything else. api records each by-key read
// and each withdrawal body, and steers the stored state through its
// withdrawn flag. The first by-key read answers at once, every later
// one 400 ms late; the first empirical read is held until
// releaseEmpirical runs, later ones answer at once. The caller
// registers this before bootAs's auth routes.
async function mockDemandApi(page) {
  const api = {
    byKeyReads: [],
    overrideReads: [],
    empiricalReads: [],
    withdrawals: [],
    withdrawn: false,
  };
  let releaseEmpirical;
  api.empiricalRelease = new Promise((resolve) => {
    releaseEmpirical = resolve;
  });
  api.releaseEmpirical = () => releaseEmpirical();
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (pathname === '/api/forecast' && method === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ROWS)) });
    }
    if (pathname === '/api/forecast/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.byKeyReads.push({ item, site });
      if (item !== 'A' || (site !== 'S1' && site !== 'S2')) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      if (api.byKeyReads.length > 1) {
        await sleep(400);
      }
      return route.fulfill({ status: 200, json: detailFor(site, api) });
    }
    if (pathname === '/api/forecast/overrides' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.overrideReads.push({ item, site });
      return route.fulfill({ status: 200, json: storedOverrides(site, api) });
    }
    if (pathname === '/api/forecast/overrides/withdrawals' && method === 'POST') {
      const body = JSON.parse(request.postData());
      api.withdrawals.push(body);
      api.withdrawn = true;
      return route.fulfill({ status: 201, json: body });
    }
    if (pathname === '/api/recommendations/by-key' && method === 'GET') {
      api.empiricalReads.push({
        item: url.searchParams.get('item_code'),
        site: url.searchParams.get('site_code'),
      });
      if (api.empiricalReads.length === 1) {
        await api.empiricalRelease;
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(EMPIRICAL_ANSWER)) });
    }
    if (pathname === '/api/demand-signals' && method === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

test('issue2035 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  const pane = page.locator('.d-detail');
  const paneScrollTop = () => pane.evaluate((el) => el.scrollTop);
  const paneScrollRoom = () => pane.evaluate((el) => el.scrollHeight - el.clientHeight);

  // A is the first row, so it is chosen when the view opens.
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // The detail shows its two override rows, and the first empirical
  // read is still out: no "Reorder point from past demand" section
  // yet. The realised accuracy reads have failed to 404s and their
  // section has settled, so nothing else renders from here on.
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(2);
  await expect(page.locator('[data-testid="demand-empirical"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-realised-detail"]')).toContainText(
    'Couldn\u2019t load the realised accuracy: Not Found.',
  );

  // The pane's scroll room is over 400 px.
  expect(await paneScrollRoom()).toBeGreaterThan(400);

  // Scroll the pane so the first period's row's "Withdraw" button
  // stands 120 px below the pane's top, and read P.
  const P = await page.evaluate(() => {
    const el = document.querySelector('.d-detail');
    const button = document.querySelector('[data-testid="override-withdraw"]');
    const paneTop = el.getBoundingClientRect().top;
    const buttonTop = button.getBoundingClientRect().top;
    el.scrollTop += buttonTop - paneTop - 120;
    return el.scrollTop;
  });
  expect(P).toBeGreaterThan(200);
  expect(await paneScrollRoom()).toBeGreaterThanOrEqual(P + 150);

  // 300 ms later the pane is still at P.
  await page.waitForTimeout(300);
  expect(await paneScrollTop()).toBe(P);

  // The empirical read is released: its section shows, and the pane is
  // at P.
  api.releaseEmpirical();
  await expect(page.locator('[data-testid="demand-empirical"]')).toBeVisible();
  await expect(page.locator('[data-testid="demand-empirical-summary"]')).toHaveText(
    'Reorder point 44 \u00b7 safety stock 12 \u00b7 service level 95%',
  );
  expect(await paneScrollTop()).toBe(P);

  // The intermittent chip pressed: it keeps A · S1 in the list, reads
  // aria-pressed "true", and the pane is at P.
  await page.click('.d-chip[data-filter="intermittent"]');
  await expect(page.locator('.d-chip[data-filter="intermittent"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  expect(await paneScrollTop()).toBe(P);

  // The first period's row's "Withdraw" clicked: its form shows, the
  // pane is at P, and the form's box lies inside the pane's box.
  await page.locator('[data-testid="override-withdraw"]').click();
  const form = page.locator('[data-testid="withdraw-form"]');
  await expect(form).toBeVisible();
  expect(await paneScrollTop()).toBe(P);
  const paneBox = await pane.boundingBox();
  const formBox = await form.boundingBox();
  expect(formBox).not.toBeNull();
  expect(formBox.x).toBeGreaterThanOrEqual(paneBox.x);
  expect(formBox.y).toBeGreaterThanOrEqual(paneBox.y);
  expect(formBox.x + formBox.width).toBeLessThanOrEqual(paneBox.x + paneBox.width);
  expect(formBox.y + formBox.height).toBeLessThanOrEqual(paneBox.y + paneBox.height);

  // "No longer needed" typed and the withdrawal sent: one withdrawal
  // and a second by-key read go out.
  await page.fill('[data-testid="withdraw-reason"]', 'No longer needed');
  await page.click('[data-testid="withdraw-save"]');
  await expect
    .poll(() => api.withdrawals.length, { timeout: 5000 })
    .toBe(1);
  await expect
    .poll(() => api.byKeyReads.length, { timeout: 5000 })
    .toBe(2);
  expect(api.withdrawals[0]).toEqual({
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-10-10',
    reason: 'No longer needed',
  });
  expect(api.byKeyReads[1]).toEqual({ item: 'A', site: 'S1' });

  // The reloaded detail then shows one override row and no skeleton,
  // the second empirical read's section shows, and the pane is at P.
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="override-row"]')).toHaveAttribute(
    'data-override-id',
    '12',
  );
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  await expect(pane.locator('.skel')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-empirical"]')).toBeVisible();
  expect(await paneScrollTop()).toBe(P);

  // A · S2's row chosen: its title and its empirical section show, its
  // pane has over 150 px of scroll room, and the pane is at 0.
  await page.click('[data-testid="demand-row"][data-item="A"][data-site="S2"]');
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S2');
  await expect(page.locator('[data-testid="demand-empirical"]')).toBeVisible();
  expect(await paneScrollRoom()).toBeGreaterThan(150);
  expect(await paneScrollTop()).toBe(0);

  // The page raised no error.
  expect(pageErrors).toEqual([]);
});
