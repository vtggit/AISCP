// Proving spec for AIERP issue #2030 — the "Order plan" screen
// (#/orders): the running line of a block's chosen top-ups, the
// total added in whole cents.
//
// While at least one row of a block's suggested-top-ups table is
// ticked, a line follows the outcome line reading "With the chosen
// top-ups: <total>", the block's total_value plus the ticked rows'
// value in dollars and cents — the total added in whole cents, so
// the sum never drifts in binary fractions — continuing " — meets
// the minimum." when the total stands at or above the block's
// minimum, else " — still short by <minimum minus total>." — and
// nothing with no row ticked.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**') handler,
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): a call that
// is not a GET answers 404, and so does every path but GET
// /api/supply-plan — a plan as of 2026-12-01, horizon 7, with two
// acumatica blocks of one line each at site 159: S-A "Alpha Supply"
// (vendor V-A), total 533.92, minimum 1000.00, shortfall 466.08,
// its line item X, 8 units at a unit cost of 66.74, value 533.92,
// and S-B "Beta Supply" (vendor V-B), total 900.00, minimum 500.00,
// shortfall 0.00, its line item Y, 90 units at 10, value 900.00 —,
// GET /api/supply-plan/top-ups — one entry, for S-A (acumatica):
// reaches_minimum true, the suggestion add_top_ups with its reason,
// and three top-ups at site 159 due in 10 days, one unit each,
// holding cost 1.00: T1 worth 70.80, T2 worth 395.28 and T3 worth
// 0.29 — and GET /api/supplier-risk — no suppliers.
//
// The pass signs in as an admin through bootAs on #/orders at
// 1440x900. In Alpha's block the three top-up checkboxes are T1, T2
// and T3, and — the top-ups answer settled, its rows rendered — no
// running line shows. The line then reads, with T1 ticked, "With
// the chosen top-ups: $604.72 — still short by $395.28."; with T1
// and T2 ticked, "With the chosen top-ups: $1,000.00 — meets the
// minimum." — the 533.92 + 70.80 + 395.28 total that drifts to
// 999.9999999999999 in dollars, standing exactly at the minimum in
// whole cents —; with T1 unticked and T3 ticked, "With the chosen
// top-ups: $929.49 — still short by $70.51."; and with T1 ticked
// again, all three, "With the chosen top-ups: $1,000.29 — meets
// the minimum." Beta's block — settled with the plan, not short,
// carrying no top-ups section — shows no running line, and the page
// raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2030 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// One plan line: the block's single line at site 159.
function planLine(itemCode, quantity, unitCost, value, supplierCode, arithmetic) {
  return {
    item_code: itemCode,
    site_code: '159',
    position_units: 10,
    reorder_point_units: 30,
    daily_demand: 2,
    due_in_days: 0,
    order_by: '2026-12-11',
    lead_time_days: 5,
    arrives_on: '2026-12-16',
    raw_quantity: quantity,
    quantity,
    adjustments: [],
    short_of_need: false,
    terms: null,
    unit_cost: unitCost,
    value,
    arithmetic,
    supplier_code: supplierCode,
    source_system: 'acumatica',
  };
}

// The mocked supply-plan answer: as of 2026-12-01, horizon 7, the
// two acumatica blocks of one line each at site 159 — S-A "Alpha
// Supply", short of its minimum, and S-B "Beta Supply", not.
const SUPPLY_ANSWER = {
  as_of: '2026-12-01',
  horizon_days: 7,
  line_count: 2,
  total_value: 1433.92,
  suppliers: [
    {
      supplier_code: 'S-A',
      source_system: 'acumatica',
      vendor_code: 'V-A',
      name: 'Alpha Supply',
      line_count: 1,
      total_value: 533.92,
      minimum: 1000.00,
      shortfall: 466.08,
      lines: [
        planLine('X', 8, 66.74, 533.92, 'S-A', 'raw 8, at the minimum of 5 and no lot to round'),
      ],
    },
    {
      supplier_code: 'S-B',
      source_system: 'acumatica',
      vendor_code: 'V-B',
      name: 'Beta Supply',
      line_count: 1,
      total_value: 900.00,
      minimum: 500.00,
      shortfall: 0.00,
      lines: [
        planLine('Y', 90, 10, 900.00, 'S-B', 'raw 90, above the minimum of 10 and no lot to round'),
      ],
    },
  ],
};

// One top-up of the entry: one unit at site 159, due in 10 days,
// holding cost 1.00.
function topUp(itemCode, value) {
  return {
    item_code: itemCode,
    site_code: '159',
    due_in_days: 10,
    order_by: '2026-12-21',
    quantity: 1,
    value,
    holding_cost: '1.00',
  };
}

// The mocked top-ups answer: the one entry, for S-A (acumatica) —
// it reaches the minimum, its suggestion is add_top_ups with its
// reason, and its three top-ups are T1 worth 70.80, T2 worth 395.28
// and T3 worth 0.29.
const TOP_UPS_ANSWER = {
  as_of: '2026-12-01',
  lookahead_days: 30,
  suppliers: [
    {
      supplier_code: 'S-A',
      source_system: 'acumatica',
      reaches_minimum: true,
      suggestion: 'add_top_ups',
      suggestion_reason: 'Three top-ups come due inside the order window; add them.',
      top_ups: [topUp('T1', '70.80'), topUp('T2', '395.28'), topUp('T3', '0.29')],
    },
  ],
};

// The mocked risk answer: no supplier rated.
const RISK_ANSWER = { as_of: '2026-12-01', suppliers: [] };

test('issue2030 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // Every page error the pass raises.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  // The one /api/** mock, registered before bootAs's own auth routes:
  // a call that is not a GET answers 404, and so does every path but
  // the three the screen reads.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/supply-plan') {
      return route.fulfill({ status: 200, json: SUPPLY_ANSWER });
    }
    if (url.pathname === '/api/supply-plan/top-ups') {
      return route.fulfill({ status: 200, json: TOP_UPS_ANSWER });
    }
    if (url.pathname === '/api/supplier-risk') {
      return route.fulfill({ status: 200, json: RISK_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/orders', 'admin');

  const alpha = page.locator('[data-testid="orders-supplier"]', {
    hasText: 'Alpha Supply',
  });
  const beta = page.locator('[data-testid="orders-supplier"]', {
    hasText: 'Beta Supply',
  });
  const alphaChosen = alpha.locator('[data-testid="orders-top-ups-chosen"]');
  const box = (item) =>
    alpha.locator('[data-testid="orders-top-up-choose"][data-item="' + item + '"]');

  // The top-ups answer settles: Alpha's three rows render, their
  // checkboxes unticked — T1, T2 and T3 in the answer's order — and
  // with nothing ticked no running line shows.
  await expect(alpha.locator('[data-testid="orders-top-up-choose"]')).toHaveCount(3);
  await expect(box('T1')).toHaveCount(1);
  await expect(box('T2')).toHaveCount(1);
  await expect(box('T3')).toHaveCount(1);
  await expect(box('T1')).not.toBeChecked();
  await expect(box('T2')).not.toBeChecked();
  await expect(box('T3')).not.toBeChecked();
  await expect(alphaChosen).toHaveCount(0);

  // T1 ticked: 533.92 + 70.80 stands at $604.72, short of the
  // 1000.00 minimum by $395.28.
  await box('T1').check();
  await expect(alphaChosen).toHaveText(
    'With the chosen top-ups: $604.72 \u2014 still short by $395.28.',
  );

  // T2 ticked as well: the 533.92 + 70.80 + 395.28 total adds in
  // whole cents to exactly 100000 — the dollar sum drifts to
  // 999.9999999999999 — so the total stands at the minimum.
  await box('T2').check();
  await expect(alphaChosen).toHaveText(
    'With the chosen top-ups: $1,000.00 \u2014 meets the minimum.',
  );

  // T1 unticked and T3 ticked: T2's and T3's values bring the total
  // to $929.49, short of the minimum by $70.51.
  await box('T1').uncheck();
  await box('T3').check();
  await expect(alphaChosen).toHaveText(
    'With the chosen top-ups: $929.49 \u2014 still short by $70.51.',
  );

  // T1 ticked again: all three top-ups bring the total to $1,000.29,
  // at or above the minimum.
  await box('T1').check();
  await expect(alphaChosen).toHaveText(
    'With the chosen top-ups: $1,000.29 \u2014 meets the minimum.',
  );

  // Beta's block settles with the plan — not short, so it carries no
  // top-ups section — and shows no running line; the page raises no
  // error.
  await expect(beta.locator('[data-testid="orders-supplier-totals"]')).toBeVisible();
  await expect(beta.locator('[data-testid="orders-top-ups-chosen"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
