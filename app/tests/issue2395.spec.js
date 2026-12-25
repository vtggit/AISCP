// Proving spec for AIERP issue #2395 — every planner table's head row
// takes the design's head style (12px, weight 600, ink-3, uppercase,
// 0.04em letter spacing), the style the Work queue, Decision log and
// Demand list already use. Row-label th elements inside a table keep
// their own look. Nothing else about the tables changes.
//
// Five tables keep the heads they had, because the design's do not fit
// them: Across ERPs, the periods in the Demand detail, the S&OP
// scenarios, Expedite, and the intermittent items in Settings. With
// the app's own font (IBM Plex) they would start to scroll sideways,
// or scroll further, in an ordinary desktop window. The container this
// spec runs in cannot load that font and draws a narrower one, so it
// cannot see most of that: the spec holds the heads themselves. For
// the same reason the Order plan, Suppliers, Push to ERP and Buffers
// keep their heads in a window up to 900px wide.
//
// Every /api/* call is mocked with page.route, registered before
// bootAs's auth routes, and sign-in goes through bootAs in
// app/tests/session.js. The test is TOP-LEVEL and its title is the
// full proof name ("issue2395 freeform").

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(120000);

// The canonical head style, as computed styles: 12px, weight 600,
// --color-ink-3 (#4A5865) and 0.04em letter spacing at 12px.
const CANONICAL = {
  fontSize: '12px',
  fontWeight: '600',
  color: 'rgb(74, 88, 101)',
  textTransform: 'uppercase',
  letterSpacing: '0.48px',
};

// The heads that stay, as computed styles.
const SMALL = {
  fontSize: '11px',
  fontWeight: '600',
  color: 'rgb(74, 88, 101)',
  textTransform: 'none',
  letterSpacing: 'normal',
};
const KEPT = {
  '.across-table th': Object.assign({}, SMALL, { fontSize: '12px' }),
  '.d-periods th': Object.assign({}, SMALL, { textTransform: 'uppercase' }),
  '.sop-scenarios-table thead th': SMALL,
  '#expedite-root .ex-table thead th': SMALL,
  '.intermittent-impact-table thead th': Object.assign({}, SMALL, { fontSize: '13px', color: 'rgb(51, 65, 78)' }),
};

const AS_OF = '2026-11-01';

// Ordinary site codes, quantities and states on the Across ERPs view.
function acrossSite(siteCode, onHand, reorder, suggested, category, excess) {
  return {
    site_code: siteCode, on_hand_units: onHand, daily_demand: 12.4,
    days_of_cover: 100.4, reorder_point_units: reorder,
    suggested_order_quantity: suggested, stockout_category: category,
    excess_units: excess,
  };
}
const ACROSS_SIDES = [
  { source_system: 'acumatica', item_code: 'AACOMPUT01', on_hand_units: 363, sites: [
    acrossSite('WHOLESALE', 245, 339, 0, null, 60),
    acrossSite('RETAIL', 118, 160, 250, 'at_risk', 0),
  ] },
  { source_system: 'odoo', item_code: 'DESK0005', on_hand_units: 652, sites: [
    acrossSite('MAIN', 65, 90, 120, 'likely', 0),
    acrossSite('EAST', 587, 339, 0, null, 70),
  ] },
];

function sopMonth(month) {
  return {
    month,
    demand_units: 100, demand_value: 1000, signal_units: 10,
    supply_units: 90, planned_receipts_units: 80,
    projected_on_hand_units: 50, planned_on_hand_units: 60,
    sites_short_as_is: [], sites_short_planned: [],
    committed_spend: 500, planned_spend: 600, total_spend: 1100,
    budget: 2000, remaining: 900, over_budget: false,
    demand_units_delta: 1, demand_value_delta: 10, signal_units_delta: 1,
    supply_units_delta: 1, planned_receipts_units_delta: 1,
    projected_on_hand_units_delta: 1, planned_on_hand_units_delta: 1,
    sites_short_as_is_delta: [], sites_short_planned_delta: [],
    committed_spend_delta: 1, planned_spend_delta: 1, total_spend_delta: 1,
    budget_delta: 0, remaining_delta: -1,
  };
}

function months(count) {
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(2026, 9 + i, 1));
    out.push(sopMonth(d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0')));
  }
  return out;
}

const DEMAND_ROW = {
  item_code: 'A', site_code: 'S1', as_of: AS_OF, demand_class: 'lumpy',
  method: 'mean', params: {}, history_buckets: 12, total_forecast: 36,
  total_effective_forecast: 36, overridden_buckets: 0,
  forecast: [
    { bucket_start: '2026-11-01', bucket_end: '2026-11-30', quantity: 20, override_days: 0 },
    { bucket_start: '2026-12-01', bucket_end: '2026-12-31', quantity: 16, override_days: 0 },
  ],
  backtest: { mae: 2, baseline_mae: 2, wape: 0.1, bias: 0 },
  arithmetic: 'mean', history: [], correction: null,
};

function mockApi(page) {
  return page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const ok = (json) => route.fulfill({ status: 200, json });
    if (path === '/api/decisions/summary') return ok({ total: { accepted: { money: 0, count: 0 }, applied: { money: 0, count: 0 }, outstanding: { money: 0, count: 0 } }, drift: {}, excess: {}, stockout: {} });
    if (path === '/api/abc') return ok({ total_annual_value: 1000, counts: { A: 1, B: 1, C: 1, unclassified: 0 }, rows: [{ abc_class: 'A', annual_value: 600 }, { abc_class: 'B', annual_value: 300 }, { abc_class: 'C', annual_value: 100 }] });
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') return ok([]);
    if (path === '/api/exceptions') return ok({ rows: [{ key: 'k1', severity: 'high', kind: 'stockout', item_code: 'A', site_code: 'S1', detail: 'Detail', detected_at: '2026-11-01T00:00:00Z', status: 'open', new: false, proposal: null }] });
    if (path === '/api/erp-sources') return ok([]);
    if (path === '/api/forecast') return ok([Object.assign({}, DEMAND_ROW, { history: undefined })]);
    if (path === '/api/forecast/by-key') return ok(DEMAND_ROW);
    if (path === '/api/forecast/accuracy' || path === '/api/forecast/accuracy/signals' || path === '/api/forecast/accuracy/corrections') return ok({ as_of: AS_OF, compared_buckets: 0, overall: { forecast_total: 0, actual_total: 0, wape: 0, bias: 0 }, by_horizon: [], item_sites: [], before_wape: 0, after_wape: 0, value_added: 0 });
    if (path === '/api/demand-signals') return ok([{ id: 1, kind: 'promotion', start_date: '2026-10-01', end_date: '2026-11-01', quantity: 10, reason: 'Reason', created_by_name: 'planner1', item_code: 'A', site_code: 'S1' }]);
    if (path === '/api/scenarios' && request.method() === 'GET') return ok([]);
    if (path === '/api/scenarios/simulate' && request.method() === 'POST') return ok({ summary: { reorder_point_up: 1, reorder_point_down: 0, reorder_point_unchanged: 1, item_sites_without_unit_cost: 0 }, item_sites: [{ item_code: 'A', site_code: 'S1', baseline: { reorder_point_units: 100 }, scenario: { reorder_point_units: 120 }, reorder_point_units_delta: 20 }] });
    if (path === '/api/aggregate/projection') return ok({ groups: [{ group: { code: 'S1' }, buckets: months(6).map((m) => ({ month: m.month, demand_units: 100, demand_value: 1000, supply_units: 90, planned_receipts_units: 80, projected_on_hand_units: 50, planned_on_hand_units: 60, committed_spend: 500, planned_spend: 600, total_spend: 1100, budget: 2000, remaining: 900, over_budget: false })), item_sites_without_unit_cost: 0 }] });
    if (path === '/api/aggregate/spend') return ok({ months: months(6).map((m, i) => Object.assign({}, m, { over_budget: i === 0, remaining: i === 0 ? -100 : 900 })) });
    if (path === '/api/aggregate/deferrals') return ok({ months: [{ month: '2026-10', candidates: [{ item_code: 'A', site_code: 'S1', quantity: 10, value: 100, cover_days_if_deferred: 30, suggested: true, would_stock_out: false }] }] });
    if (path === '/api/aggregate/release') return ok({ groups: [{ warehouse_code: 'WH1', vendor_code: 'V1', lines: [{}], value: '100.00', outcome: 'created', order_nbr: 'PO-1' }] });
    if (path === '/api/sop/review') return ok({ review_month: '2026-11', months: months(Number(url.searchParams.get('months')) || 3), since_signoff: { months: months(2) }, signoff_proposal: { proposed: true }, item_sites_without_unit_cost: 0 });
    if (path === '/api/sop/signoffs/proposals') return ok({});
    if (path === '/api/sop/signoffs') return ok([{ id: 1, month: '2026-10', signed_by: 'planner1', created_at: '2026-10-01T00:00:00Z', note: 'Note' }]);
    if (path === '/api/sop/scenarios') return ok({ scenarios: [{ name: 'Scenario', demand_value: 1000, demand_value_delta: 100, total_spend: 1100, total_spend_delta: -100, months_over_budget: 0, months_short_with_plan: 1, error: null }], baseline: { demand_value: 900, total_spend: 1200 } });
    if (path === '/api/cross-erp/items') return ok({ rows: [{ sides: ACROSS_SIDES }] });
    if (path === '/api/erp-currencies') return ok({ reporting_currency: 'USD', sources: [] });
    if (path === '/api/supply-plan') return ok({ suppliers: [{ supplier_code: 'V1', line_count: 1, total_value: 100, shortfall: 10, lines: [{ item_code: 'A', site_code: 'S1', due_in_days: 5, order_by: '2026-10-20', arrives_on: '2026-11-01', quantity: 10, value: 100, arithmetic: 'Reason' }] }] });
    if (path === '/api/supply-plan/transfers') return ok({ suggestions: [{ item_code: 'A', from_site: 'S1', to_site: 'S2', quantity: 10, value: 100, why: 'Reason' }] });
    if (path === '/api/supply-plan/top-ups') return ok({ suppliers: [{ supplier_code: 'V1', top_ups: [{ item_code: 'A', site_code: 'S1', due_in_days: 5, order_by: '2026-10-20', quantity: 10, value: 100, holding_cost: 1 }] }] });
    if (path === '/api/aggregate/releases') return ok({ orders: [{ id: 1, order_nbr: 'PO-1', state: 'released', vendor_code: 'V1', warehouse_code: 'WH1', released_at: '2026-11-01T00:00:00Z', actor: 'planner1', value: '100.00', promised_on: '2026-11-05', days_late: 0, days_waiting: 0, lines: [{ item_code: 'A', item_description: 'Item A', warehouse_code: 'WH1', order_qty: 10, received_qty: 5, promised_on: '2026-11-05', status: 'Partial' }] }], counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 } });
    if (path === '/api/supply-plan/transfers/release/audit') return ok([{ transfer_id: 'T-1', reference_nbr: 'T-1', from_site: 'S1', to_site: 'S2', lines: [{ item_code: 'A', quantity: 10 }], outcome: 'Released', erp_status: 'Released', created_at: '2026-11-01T00:00:00Z' }]);
    if (path === '/api/standing-grants') return ok([{ id: 1, process: 'release', per_order: 100, per_day: 10, data_age_days: 1, created_at: '2026-11-01T00:00:00Z', in_force: true, revoked_at: null }]);
    if (path === '/api/standing-grants/runs') return ok([{ id: 1, started_at: '2026-11-01T00:00:00Z', process: 'release', outcome: 'released', sent: 3, left_out: {}, reason: '' }]);
    if (path === '/api/suppliers/performance') return ok({ as_of: AS_OF, window_days: 365, suppliers: [{ supplier_code: '4834', supplier_name: 'Supplier', receipts: 5, with_promise: 5, on_time: 3, late: 2, on_time_rate: 0.6, avg_days_late: 4, max_days_late: 6, avg_lead_time_days: 12.4, p90_lead_time_days: 18, last_received_on: '2026-10-31' }] });
    if (path === '/api/supplier-terms') return ok([{ item_code: 'A', minimum: 10, lot_size: 5, maximum: 100, lead_time_days: 30, is_default: true }]);
    if (path === '/api/supplier-risk') return ok({ suppliers: [{ supplier_code: '4834', level: 'high', why: 'Reason', on_time_rate: 0.6, lead_time_variation: 1.2, items: [] }] });
    if (path === '/api/second-sources') return ok({ items: [{ item_code: 'A', only_supplier_code: 'V1', candidates: ['V2'], stock_to_hold: 100 }] });
    if (path === '/api/supplier-order-minimums') return ok([{ id: 1, supplier_code: '4834', source_system: 'ERP', amount: 100, updated_at: '2026-11-01T00:00:00Z', updated_by: 'planner1' }]);
    if (path === '/api/suppliers') return ok([]);
    if (path === '/api/expedite') return ok({ as_of: AS_OF, lines: [{ order_type: 'PO', order_nbr: 'PO003077', line_nbr: 1, item_code: 'AACOMPUT01', site_code: 'WHOLESALE', supplier_code: '4883', ordered_on: '2026-09-28', promised_on: '2026-10-22', expected_on: '2026-10-22', promise_is_default: false, open_units: 647, open_value: 1941, days_late: 2, on_hand_units: 12, d: 6, days_of_cover: 2, projected_stockout_on: '2026-10-25', reasons: ['late'], supplier_on_time_rate: 0.95 }], stale_excluded: 0 });
    if (path === '/api/parameter-writeback/preview') return ok({ rows: [{ item_code: 'A', site_code: 'S1', erp: 'ERP1', reorder_point: 100, max: 200, money_at_stake: 100, status: 'Ready', source: 'Plan', writable: true }] });
    if (path === '/api/parameter-writeback/history') return ok([{ written_at: '2026-11-01T00:00:00Z', item_code: 'A', site_code: 'S1', source_system: 'ERP1', reorder_point: 100, outcome: 'written', written_by: 'planner1', error: '' }]);
    if (path === '/api/parameter-writeback/record') return ok([]);
    if (path === '/api/ddmrp/plan') return ok({ rows: [{ item_code: 'A', site_code: 'S1', red: 10, yellow: 20, green: 30, top_of_green: 60, net_flow: 5, zone: 'Yellow', order: 10, on_hand: 20, priority: 'High', notes: [] }] });
    if (path === '/api/ddmrp/zones') return ok({ rows: [] });
    if (path === '/api/ddmrp/buffers') return ok([]);
    if (path === '/api/ddmrp/candidates') return ok({ rows: [{ item_code: 'A', site_code: 'S1', abc_class: 'A', annual_value: 1000, dlt_days: 30, reason: 'Reason' }] });
    if (path === '/api/ddmrp/performance') return ok({ rows: [{ item_code: 'A', site_code: 'S1', days_observed: 90, red_pct: 10, yellow_pct: 20, green_pct: 60, over_pct: 10, stocked_out_pct: 0 }] });
    if (path === '/api/ddmrp/adjustments') return ok([]);
    if (path === '/api/settings') return ok({ entries: [] });
    if (path === '/api/recommendations/intermittent-impact') return ok({ summary: { item_sites: 1, current_value: 100, empirical_value: 90, dollar_delta: -10, item_sites_without_unit_cost: 0, switch_on: false }, item_sites: [{ item_code: 'A', site_code: 'S1', demand_class: 'intermittent', unit_cost: 10, current_reorder_point: 10, empirical_reorder_point_units: 9, reorder_point_units_delta: -1, dollar_delta: -10 }] });
    if (path === '/api/service-levels/curve') return ok({ as_of: AS_OF, by_class: false, holding_rate: 0.25, classes: [{ abc_class: 'A', item_sites: 3, current_level: 0.95, points: [{ level: 0.95, safety_stock_units: 100, safety_stock_value: 1000, holding_cost: 250, holding_cost_delta: null, current: true, expected_fill_rate: 0.95 }] }] });
    if (path === '/api/service-levels/reached') return ok({ as_of: AS_OF, window_days: 30, snapshot_dates: 1, classes: [], unclassified: 0 });
    if (path === '/api/forecast/accuracy/basis') return ok({ as_of: AS_OF, compared_buckets: 100, history_wape: 0.25, forecast_wape: 0.1, value_added: 0.15, item_sites: [{ item_code: 'A', site_code: 'S1', compared_buckets: 100, history_wape: 0.25, forecast_wape: 0.1, value_added: 0.15 }] });
    if (path === '/api/decisions') return ok([]);
    if (path === '/api/drift/decisions' || path === '/api/excess/decisions' || path === '/api/stockout/decisions') return ok([{ id: 1, item_code: 'A', site_code: 'S1', decision: 'accepted', action: 'reorder', money_at_stake: 100, decided_by: 'planner1', decided_at: '2026-11-01T00:00:00Z' }]);
    if (path === '/api/erp-mappings') return ok([{ id: 1, kind: 'item', source_code: 'A', target_code: 'A-ODOO', updated_at: '2026-11-01T00:00:00Z' }]);
    if (path === '/api/purchase-budgets') return ok([{ month: '2026-11', amount: 2000, updated_at: '2026-11-01T00:00:00Z' }]);
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

async function go(page, view) {
  await page.click('.nav-btn[data-view="' + view + '"]');
  await expect(page.locator('#view-' + view + '.is-active')).toBeVisible();
}

async function headStyle(page, selector) {
  await expect(page.locator(selector).first()).toBeVisible();
  return page.evaluate((sel) => {
    const th = document.querySelector(sel);
    const cs = getComputedStyle(th);
    return { fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, textTransform: cs.textTransform, letterSpacing: cs.letterSpacing };
  }, selector);
}

async function expectCanonical(page, selector) {
  expect(await headStyle(page, selector)).toEqual(CANONICAL);
}

async function expectKept(page, selector) {
  expect(await headStyle(page, selector), selector).toEqual(KEPT[selector]);
}

async function expectSmallWhenNarrow(page, selectors) {
  await page.setViewportSize({ width: 900, height: 900 });
  for (const selector of selectors) {
    expect(await headStyle(page, selector), selector + ' at 900 px').toEqual(SMALL);
  }
  await page.setViewportSize({ width: 1024, height: 900 });
}

// The Across ERPs tables: one that scrolls sideways, or a state that
// breaks onto a second line.
function acrossProblems() {
  const problems = [];
  document.querySelectorAll('.across-site-region').forEach((region) => {
    if (region.scrollWidth > region.clientWidth + 0.5) problems.push('a table scrolls sideways');
  });
  document.querySelectorAll('.across-table .across-state').forEach((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    if (range.getClientRects().length > 1) problems.push(cell.textContent + ' breaks');
  });
  return problems;
}

async function expectNoDocumentScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
}

test('issue2395 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1024, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // Overview: the Value by class table.
  await expectCanonical(page, '.ov-abc-table thead th');

  // Exceptions.
  await go(page, 'exceptions');
  await expectCanonical(page, '#exceptions-root .ex-table thead th');

  // Demand: the list, the periods table in the detail pane and the
  // demand-signals table.
  await go(page, 'demand');
  await page.locator('.d-row').first().click();
  await expectKept(page, '.d-periods th');
  await page.locator('[data-testid="demand-signals-show"]').click();
  await expectCanonical(page, '.d-signals-table th');

  // Scenario: run the levers, then the item-site table.
  await go(page, 'scenario');
  await page.locator('[data-testid="scenario-levers"]').evaluate((form) => form.requestSubmit());
  await expectCanonical(page, '.sc-table thead th');

  // Aggregate: the grid, spend, deferrals and release tables.
  await go(page, 'aggregate');
  await expectCanonical(page, '.ag-table thead th');
  await expectCanonical(page, '.ag-deferral-table thead th');
  await page.locator('[data-testid="aggregate-plan-toggle"]').selectOption('planned');
  await page.locator('[data-testid="aggregate-release-preview"]').click();
  await expectCanonical(page, '.ag-release-table thead th');
  // Row labels inside the grid keep their own look.
  const agRowHead = await page.evaluate(() => {
    const th = document.querySelector('.ag-table tbody th.ag-rowhead');
    const cs = getComputedStyle(th);
    return { fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color, textTransform: cs.textTransform, letterSpacing: cs.letterSpacing };
  });
  expect(agRowHead.fontWeight).toBe('500');
  expect(agRowHead.color).toBe('rgb(51, 65, 78)');
  expect(agRowHead.textTransform).toBe('none');

  // S&OP: the scenarios, signals, history and month tables.
  await go(page, 'sop');
  await page.locator('[data-testid="sop-scenarios-show"]').click();
  await expectKept(page, '.sop-scenarios-table thead th');
  await page.locator('[data-testid="sop-signals-show"]').click();
  await expectCanonical(page, '.sop-signals-table thead th');
  await page.locator('[data-testid="sop-history-show"]').click();
  await expectCanonical(page, '.sop-history-table thead th');
  await expectCanonical(page, '.sop-table thead th');
  const sopRowLabel = await page.evaluate(() => {
    const th = document.querySelector('.sop-table tbody th.sop-row-label');
    const cs = getComputedStyle(th);
    return { fontWeight: cs.fontWeight, color: cs.color, textTransform: cs.textTransform };
  });
  expect(sopRowLabel.fontWeight).toBe('500');
  expect(sopRowLabel.color).toBe('rgb(51, 65, 78)');
  expect(sopRowLabel.textTransform).toBe('none');
  // Twelve months: still the canonical head style.
  await page.selectOption('[data-testid="sop-months"]', '12');
  await expect(page.locator('[data-testid="sop-table"] thead th')).toHaveCount(13);
  await expectCanonical(page, '.sop-table thead th');

  // Across ERPs, also where its two sides are tightest.
  await go(page, 'across');
  await expectKept(page, '.across-table th');
  await expect(page.locator('.across-table').nth(1)).toBeVisible();
  for (const width of [1042, 1280, 1366, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(acrossProblems), 'at ' + width + ' px').toEqual([]);
  }

  // Order plan: the lines, transfers and top-ups tables.
  await go(page, 'orders');
  await expectCanonical(page, '.op-table thead th');
  await page.locator('[data-testid="orders-transfers-show"]').click();
  await expectCanonical(page, '.op-transfers-table thead th');
  await expectCanonical(page, '.op-top-ups-table thead th');
  await expectSmallWhenNarrow(page, ['.op-table thead th', '.op-transfers-table thead th', '.op-top-ups-table thead th']);

  // Releases: the orders table, the expanded lines table, transfers
  // and the standing-grants tables.
  await go(page, 'releases');
  await expectCanonical(page, '.rl-table thead th');
  await page.locator('[data-testid="releases-row"]').first().click();
  await expectCanonical(page, '.rl-lines th');
  await page.locator('[data-testid="releases-transfers-show"]').click();
  await expectCanonical(page, '.rl-transfers-table thead th');
  await page.locator('[data-testid="releases-grants-show"]').click();
  await expectCanonical(page, '.rl-grants-table thead th');
  await expectCanonical(page, '.rl-grants-runs-table thead th');

  // Suppliers: performance, terms (after Show terms), risk, second
  // sources and order minimums.
  await go(page, 'suppliers');
  await expectCanonical(page, '.sp-table thead th');
  await page.locator('[data-testid="suppliers-terms-supplier"]').selectOption('4834');
  await page.locator('[data-testid="suppliers-terms-show"]').click();
  await expectCanonical(page, '.sp-terms-table thead th');
  await expectCanonical(page, '.sp-risk-table thead th');
  await expectCanonical(page, '.sp-second-table thead th');
  await expectCanonical(page, '.sp-minimums-table thead th');
  await expectSmallWhenNarrow(page, ['.sp-table thead th', '.sp-terms-table thead th', '.sp-risk-table thead th', '.sp-second-table thead th', '.sp-minimums-table thead th']);

  // Expedite.
  await go(page, 'expedite');
  await expectKept(page, '#expedite-root .ex-table thead th');

  // Push to ERP: the preview and the write history.
  await go(page, 'writeback');
  await expectCanonical(page, '[data-testid="writeback-table"] thead th');
  await expectCanonical(page, '[data-testid="writeback-history"] thead th');
  await expectSmallWhenNarrow(page, ['[data-testid="writeback-table"] thead th', '[data-testid="writeback-history"] thead th']);

  // Buffers: the plan, candidates and performance tables.
  await go(page, 'buffers');
  await expectCanonical(page, '.bf-table thead th');
  await expectCanonical(page, '.bf-cand-table thead th');
  await expectCanonical(page, '.bf-perf-table thead th');
  await expectSmallWhenNarrow(page, ['.bf-table thead th', '.bf-cand-table thead th', '.bf-perf-table thead th']);

  // Settings: the intermittent-impact, service-curve and demand-basis
  // tables, and the head rows of the mappings and of the budgets.
  await go(page, 'settings');
  await expectKept(page, '.intermittent-impact-table thead th');
  for (const cell of ['kind', 'code', 'updated']) {
    await expectCanonical(page, '.erp-mapping-head .erp-mapping-' + cell);
  }
  for (const cell of ['month', 'amount', 'updated']) {
    await expectCanonical(page, '.purchase-budget-head .purchase-budget-' + cell);
  }
  await expectCanonical(page, '.service-curve-table thead th');
  await expectCanonical(page, '.demand-basis-table thead th');

  // Decision log: already canonical, still canonical.
  await go(page, 'log');
  await expectCanonical(page, '.log-table thead th');

  await expectNoDocumentScroll(page);
  expect(pageErrors).toEqual([]);
});
