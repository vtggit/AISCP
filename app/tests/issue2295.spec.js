// Proving spec for AIERP issue #2295 — the "Demand pattern"
// column name, on the Demand list and on the Settings
// "Intermittent and lumpy items" table.
//
// Every /api/* call is mocked with one catch-all page.route
// handler registered before bootAs (in app/tests/session.js),
// whose auth routes answer first: the four forecast rows and the
// first row's by-key detail of app/tests/issue2182.spec.js, no
// stored overrides and the accuracy reads, one boolean setting,
// empty ERP mappings and purchase budgets, and an
// intermittent-impact answer of two item-sites, one intermittent
// and one lumpy; every other call answers 404. An admin lands on
// #/demand. Proves, at 1366x768, 1440x900 and 1920x950, the
// Demand header texts with the third cell kept as .d-h-class,
// shown, uncut and inside the header row, and the chips group's
// aria-label; at 390x844 the .d-h-class header hidden; and at
// 1440x900 on #/settings the impact table's header texts.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2295 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

const AS_OF = '2026-12-18';

// The four list rows of app/tests/issue2182.spec.js.
const ROWS = [
  {
    item: 'ITM012345678901234',
    site: 'SITE012345678901',
    demand_class: 'smooth',
    method: 'ses',
    total: 123456789,
    wape: 0.12,
  },
  {
    item: 'ITM98765432109876',
    site: 'S2',
    demand_class: 'intermittent',
    method: 'cro',
    total: 987654321,
    wape: 0.456,
  },
  {
    item: 'ITM11223344556677',
    site: 'S01234567890123456',
    demand_class: 'lumpy',
    method: 'wma',
    total: 456789123,
    wape: 0.301,
  },
  {
    item: 'ITM55667788990011',
    site: 'S4',
    demand_class: 'erratic',
    method: 'naive',
    total: 111222333,
    wape: null,
  },
];

const PERIODS = [
  { start: '2026-12-18', end: '2027-01-16' },
  { start: '2027-01-17', end: '2027-02-15' },
];

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day buckets ending on AS_OF, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.parse(AS_OF + 'T00:00:00Z');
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

// The by-key detail of the first row, as in issue2182.
const DETAIL = {
  item_code: ROWS[0].item,
  site_code: ROWS[0].site,
  as_of: AS_OF,
  demand_class: ROWS[0].demand_class,
  method: ROWS[0].method,
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: ROWS[0].total,
  total_effective_forecast: ROWS[0].total,
  overridden_buckets: 0,
  forecast: PERIODS.map((period, index) => ({
    bucket_start: period.start,
    bucket_end: period.end,
    quantity: 617284 + index,
    override_days: 0,
  })),
  correction: {
    reason: 'The level lags the seasonal spike of December 2026.',
    periods: PERIODS.map((period, index) => ({
      period_start: period.start,
      period_end: period.end,
      quantity: 617284 + index,
      proposed_quantity: 618000 - index,
    })),
  },
  backtest: { mae: 2.25, baseline_mae: 3.0, wape: ROWS[0].wape, bias: -0.05 },
  arithmetic:
    'ses: forecast = final level 617284.5, repeated for each of the 2 buckets (1234569.0 units)',
  history: historyBuckets(12, [100, 80, 90, 110]),
};

const LIST = ROWS.map((row) => ({
  item_code: row.item,
  site_code: row.site,
  demand_class: row.demand_class,
  method: row.method,
  total_forecast: row.total,
  overridden_buckets: 0,
  backtest:
    row.wape === null
      ? null
      : { mae: 1.5, baseline_mae: 2.0, wape: row.wape, bias: 0.02 },
}));

const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 12,
  overall: { forecast_total: 100, actual_total: 90, wape: 0.1, bias: -0.05 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 96,
  overall: { forecast_total: 800, actual_total: 720, wape: 0.12, bias: 0.01 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_OVERALL_NONE = {
  compared_buckets: 0,
  before_wape: null,
  after_wape: null,
  value_added: null,
};

// The one boolean setting for GET /api/settings.
const BOOLEAN_SETTING = {
  key: 'decisions.require_action_choice',
  scope: 'system',
  type: 'boolean',
  allowed: null,
  default: true,
  description:
    'Accept on an excess or stockout row stays disabled until an action is chosen.',
  value: true,
  source: 'default',
  editable: true,
  updated_by: null,
  updated_by_name: null,
  updated_at: null,
};

// Two item-sites for the intermittent-impact read: one
// intermittent and one lumpy, carrying no adoption information,
// so the table has exactly its six columns.
const IMPACT_BODY = {
  summary: {
    item_sites: 2,
    current_value: 50,
    empirical_value: 44,
    dollar_delta: -6,
    item_sites_without_unit_cost: 0,
    switch_on: false,
  },
  item_sites: [
    {
      item_code: 'ITM-INT',
      site_code: 'S1',
      demand_class: 'intermittent',
      unit_cost: 10,
      current_reorder_point: 5,
      empirical_reorder_point_units: 2,
      reorder_point_units_delta: -3,
      dollar_delta: -30,
    },
    {
      item_code: 'ITM-LUMPY',
      site_code: 'S2',
      demand_class: 'lumpy',
      unit_cost: 4,
      current_reorder_point: 0,
      empirical_reorder_point_units: 6,
      reorder_point_units_delta: 6,
      dollar_delta: 24,
    },
  ],
};

const DEMAND_HEADERS = [
  'Item',
  'Site',
  'Demand pattern',
  'Method',
  '12-bucket total',
  'Backtest error',
  'Realised error',
];

const IMPACT_HEADERS = [
  'Item',
  'Site',
  'Demand pattern',
  'ERP reorder point',
  'Empirical reorder point',
  'Change ($)',
];

// Mock every /api/* call with one catch-all handler, registered
// before bootAs's auth routes, which answer first.
async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const isGet = request.method() === 'GET';
    if (isGet && url.pathname === '/api/forecast') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(LIST)) });
    }
    if (isGet && url.pathname === '/api/forecast/by-key') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      if (item !== ROWS[0].item || site !== ROWS[0].site) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DETAIL)) });
    }
    if (isGet && url.pathname === '/api/forecast/overrides') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (isGet && url.pathname === '/api/forecast/accuracy') {
      const ahead = url.searchParams.get('bucket_index') === '1';
      return route.fulfill({ status: 200, json: ahead ? ACCURACY_AHEAD : ACCURACY_ALL });
    }
    if (
      isGet &&
      (url.pathname === '/api/forecast/accuracy/signals' ||
        url.pathname === '/api/forecast/accuracy/corrections')
    ) {
      return route.fulfill({ status: 200, json: ACCURACY_OVERALL_NONE });
    }
    if (isGet && url.pathname === '/api/settings') {
      return route.fulfill({ status: 200, json: [BOOLEAN_SETTING] });
    }
    if (isGet && url.pathname === '/api/erp-mappings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (isGet && url.pathname === '/api/purchase-budgets') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (isGet && url.pathname === '/api/recommendations/intermittent-impact') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(IMPACT_BODY)) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The Demand header probe, run in one page.evaluate: the header
// texts, the third cell's class, visibility, cut and containment
// in the header row, and the chips group's aria-label.
function demandProbe(expected) {
  const problems = [];
  const head = document.querySelector('.d-row-head');
  if (!head) {
    return ['the header row is absent'];
  }
  const cells = Array.from(head.children);
  const texts = cells.map((cell) => cell.textContent.trim());
  if (JSON.stringify(texts) !== JSON.stringify(expected)) {
    problems.push('header texts ' + JSON.stringify(texts));
  }
  const third = document.querySelector('.d-h-class');
  if (!third) {
    problems.push('the .d-h-class header is absent');
  } else {
    if (cells[2] !== third) {
      problems.push('the .d-h-class header is not the third header cell');
    }
    const style = getComputedStyle(third);
    const rect = third.getBoundingClientRect();
    if (style.display === 'none' || rect.width <= 0 || rect.height <= 0) {
      problems.push('the .d-h-class header is not shown');
    }
    if (third.scrollWidth > third.clientWidth + 0.5) {
      problems.push('the .d-h-class header is cut');
    }
    const headRect = head.getBoundingClientRect();
    if (
      rect.left < headRect.left - 0.5 ||
      rect.right > headRect.right + 0.5 ||
      rect.top < headRect.top - 0.5 ||
      rect.bottom > headRect.bottom + 0.5
    ) {
      problems.push('the .d-h-class header stands outside the header row');
    }
  }
  const chips = document.querySelector('.d-chips');
  if (!chips) {
    problems.push('the .d-chips group is absent');
  } else if (chips.getAttribute('aria-label') !== 'Demand pattern filter') {
    problems.push(
      'the .d-chips aria-label is ' + JSON.stringify(chips.getAttribute('aria-label')),
    );
  }
  return problems;
}

test('issue2295 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1366, height: 768 });
  await mockApi(page);
  await bootAs(page, '/#/demand', 'admin');

  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 950 },
  ]) {
    page.setViewportSize(viewport);
    await expect
      .poll(() => page.evaluate(demandProbe, DEMAND_HEADERS), { timeout: 10000 })
      .toEqual([]);
  }

  // At 390x844 the .d-h-class header is not displayed.
  page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.d-h-class')).toBeHidden();

  // The Settings card's table, at 1440x900.
  page.setViewportSize({ width: 1440, height: 900 });
  await page.click('.nav-btn[data-view="settings"]');
  await expect(page.locator('#view-settings')).toHaveClass(/is-active/);
  await expect(page.locator('[data-testid="intermittent-impact"]')).toBeVisible();
  await expect
    .poll(
      async () =>
        page
          .locator('[data-testid="intermittent-impact-table"] thead th')
          .evaluateAll((cells) => cells.map((cell) => cell.textContent.trim())),
      { timeout: 10000 },
    )
    .toEqual(IMPACT_HEADERS);

  expect(pageErrors).toEqual([]);
});
