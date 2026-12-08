// Proving spec for AIERP issue #1924 — the Order plan view's risk
// panel: the supplier risk badge of each supplier block's head
// lives in a module of its own, app/js/orders-risk.js, which
// registers itself on window.OrdersPanels under the name "risk".
// The view lists its panels by name — PANEL_NAMES, with 'risk'
// before 'transfers' — and looks each up, so it never pairs a place
// in the list with a place among the panels that registered; it
// calls each attached panel's load() beside the plan read, joins
// each attached panel's groupBadge(group) into the block's head
// after the vendor code, and the panel's reset() clears the
// panel's fields on the view's state through the view's reset().
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the plan, three Acumatica
// supplier blocks whose lines are all at site 159 and none short of
// need — "Acme Fasteners" (SUP-ACME, vendor V-100) with the lines
// A (100 units, $100) and B (50 units, $50), "Bolt Supply"
// (SUP-BOLT, vendor V-200) with the line C (30 units, $60) and
// "Core Parts" (SUP-CORE, vendor V-300) with the line D (20 units,
// $40); the supplier risk answer, SUP-ACME high (late deliveries,
// the only supplier of 1 item), SUP-BOLT medium (variable lead
// times) and SUP-CORE low; the transfers answer, one Acumatica
// suggestion, 120 units of A from site 154 to site 159; and a 404
// for everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, and every page error is
// recorded.
//
// Proves, at 1440x900:
//   * with both panels: window.OrdersPanels.risk is registered with
//     the six functions attach, render, reset, click, load and
//     groupBadge; once the three blocks show, one plan read and one
//     risk read have gone out; Acme's badge reads "High risk" with
//     the class is-high and the title "Late deliveries, Only
//     supplier of 1 item", its head holding, in order, the title,
//     the vendor code and the badge; Bolt's badge reads "Medium
//     risk" with the class is-medium and the title "Variable lead
//     times"; Core shows no badge; "Show transfer suggestions"
//     still marks line A, with the note "transfer of 120 from site
//     154 could cover this"; with the risk read failing, Refresh
//     reads the plan and the risk again, the three blocks show and
//     no badge does; window.Orders.reset() and then
//     window.Orders.activate(), with the risk read answering again,
//     read both once more, and the two badges are back; the page
//     raises no error;
//   * without the risk panel: a second page aborts its request for
//     js/orders-risk.js — the three blocks show with no badge,
//     there is no window.OrdersPanels.risk, "Show transfer
//     suggestions" still marks line A with its note, no risk read
//     goes out, and the page raises no error;
//   * without the transfers panel: a third page aborts its request
//     for js/orders-transfers.js — Acme's and Bolt's badges show
//     after one risk read, there is no transfers section, and the
//     page raises no error;
//   * the view's source: app/js/orders.js declares none of the five
//     functions the panel carries — riskAnswerValid, loadRisk,
//     riskSoleSourceItems, riskSigns and supplierRiskBadgeHtml — no
//     longer names RISK_PATH, riskSeq or riskLoading, no longer
//     reads state.risk, and its PANEL_NAMES names 'risk' before
//     'transfers' (other names around them are allowed, for later
//     panels).
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1924 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass boots three pages; give slow CI runners room
// without weakening the assertions.
test.setTimeout(120000);

const AS_OF = '2026-12-04';

// A plan line at site 159, not short of need: its block carries
// neither a minimum nor a shortfall, so no top-ups read goes out
// for it.
function planLine(supplierCode, itemCode, quantity, value) {
  return {
    item_code: itemCode,
    site_code: '159',
    position_units: 10,
    reorder_point_units: 20,
    daily_demand: 2,
    due_in_days: 3,
    order_by: '2026-12-12',
    lead_time_days: 6,
    arrives_on: '2026-12-18',
    raw_quantity: quantity,
    quantity,
    adjustments: [],
    short_of_need: false,
    terms: { min_order_qty: null, lot_size: null, max_order_qty: null },
    unit_cost: value / quantity,
    value,
    arithmetic: 'raw ' + quantity + ', no terms to fit',
    supplier_code: supplierCode,
    source_system: 'acumatica',
  };
}

// The mocked supply-plan answer: three Acumatica supplier blocks, in
// the answer's order, all at site 159, none short of need. A fresh
// copy per call.
function planBase() {
  return {
    as_of: AS_OF,
    horizon_days: 7,
    line_count: 4,
    total_value: 250,
    suppliers: [
      {
        supplier_code: 'SUP-ACME',
        source_system: 'acumatica',
        vendor_code: 'V-100',
        name: 'Acme Fasteners',
        line_count: 2,
        total_value: 150,
        lines: [planLine('SUP-ACME', 'A', 100, 100), planLine('SUP-ACME', 'B', 50, 50)],
      },
      {
        supplier_code: 'SUP-BOLT',
        source_system: 'acumatica',
        vendor_code: 'V-200',
        name: 'Bolt Supply',
        line_count: 1,
        total_value: 60,
        lines: [planLine('SUP-BOLT', 'C', 30, 60)],
      },
      {
        supplier_code: 'SUP-CORE',
        source_system: 'acumatica',
        vendor_code: 'V-300',
        name: 'Core Parts',
        line_count: 1,
        total_value: 40,
        lines: [planLine('SUP-CORE', 'D', 20, 40)],
      },
    ],
  };
}

// A supplier risk entry: the rating plus its three signs.
function riskEntry(
  supplierCode,
  supplierName,
  vendorCode,
  risk,
  late,
  variable,
  soleSource,
  soleSourceItems,
) {
  return {
    supplier_code: supplierCode,
    supplier_name: supplierName,
    vendor_code: vendorCode,
    receipts: 30,
    lead_time_mean_days: 10,
    lead_time_std_days: 2,
    lead_time_cv: 0.2,
    on_time_rate: 0.9,
    sole_source_items: soleSourceItems,
    late,
    variable,
    sole_source: soleSource,
    risk,
  };
}

// The mocked supplier-risk answer: Acme is high (late deliveries,
// the only supplier of 1 item), Bolt is medium (variable lead times)
// and Core is low. A fresh copy per call.
function riskBase() {
  return {
    as_of: AS_OF,
    suppliers: [
      riskEntry('SUP-ACME', 'Acme Fasteners', 'V-100', 'high', true, false, true, 1),
      riskEntry('SUP-BOLT', 'Bolt Supply', 'V-200', 'medium', false, true, false, 0),
      riskEntry('SUP-CORE', 'Core Parts', 'V-300', 'low', false, false, false, 0),
    ],
  };
}

// The mocked transfers answer: one Acumatica suggestion, 120 units
// of A from site 154 to site 159, worth "120.00". A fresh copy per
// call.
function transfersBase() {
  return {
    as_of: AS_OF,
    suggestion_count: 1,
    total_value: '120.00',
    suggestions: [
      {
        item_code: 'A',
        source_system: 'acumatica',
        from_site: '154',
        to_site: '159',
        quantity: 120,
        unit_cost: 1,
        value: '120.00',
        arithmetic: "site 154 holds a surplus of 120 against site 159's need of 100",
      },
    ],
  };
}

// Mock every /api/* call the app makes: the plan, the supplier risk
// answer (the test can swap it for a failure on api.riskAnswer), the
// transfers answer and a 404 for everything else. The plan, risk
// and transfers reads are counted, so the test can prove their
// counts. The caller registers this before bootAs's auth routes.
async function mockOrdersApi(page) {
  const api = { planGets: 0, riskGets: 0, transfersGets: 0, riskAnswer: null };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const pathname = url.pathname;
    if (pathname === '/api/supply-plan' && method === 'GET') {
      api.planGets += 1;
      return route.fulfill({ status: 200, json: planBase() });
    }
    if (pathname === '/api/supplier-risk' && method === 'GET') {
      api.riskGets += 1;
      if (api.riskAnswer !== null) {
        return route.fulfill(api.riskAnswer);
      }
      return route.fulfill({ status: 200, json: riskBase() });
    }
    if (pathname === '/api/supply-plan/transfers' && method === 'GET') {
      api.transfersGets += 1;
      return route.fulfill({ status: 200, json: transfersBase() });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

test('issue1924 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With both panels -----------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockOrdersApi(page);
  await bootAs(page, '/#/orders', 'admin');

  // The risk panel registered itself on window.OrdersPanels with the
  // six functions the view attaches and its helpers call.
  const riskRegistered = await page.evaluate(() => {
    const panel = window.OrdersPanels && window.OrdersPanels.risk;
    if (!panel) return false;
    return ['attach', 'render', 'reset', 'click', 'load', 'groupBadge'].every(
      (name) => typeof panel[name] === 'function',
    );
  });
  expect(riskRegistered).toBe(true);

  // The three blocks show, and one plan read and one risk read have
  // gone out beside each other.
  const groups = page.locator('[data-testid="orders-supplier"]');
  await expect(groups).toHaveCount(3);
  await expect(page.locator('[data-testid="orders-summary"]')).toHaveText(
    '4 lines \u00b7 $250 across 3 suppliers',
  );
  await expect.poll(() => api.planGets).toBe(1);
  await expect.poll(() => api.riskGets).toBe(1);

  // Acme's badge: "High risk" with is-high, its title the two signs;
  // the head holds, in order, the title, the vendor code and the
  // badge.
  const acmeBadge = groups.nth(0).locator('[data-testid="orders-supplier-risk"]');
  await expect(acmeBadge).toHaveCount(1);
  await expect(acmeBadge).toHaveText('High risk');
  await expect(acmeBadge).toHaveClass(/is-high/);
  await expect(acmeBadge).toHaveAttribute('title', 'Late deliveries, Only supplier of 1 item');
  const acmeHead = await page.evaluate(() => {
    const block = document.querySelector('[data-testid="orders-supplier"]');
    const head = block ? block.querySelector('.op-supplier-head') : null;
    if (!head) return null;
    return Array.from(head.children).map((child) =>
      child.tagName.toLowerCase() +
      '.' +
      String(child.className).trim().split(/\s+/).join('.'),
    );
  });
  expect(acmeHead).toEqual([
    'h2.op-supplier-title',
    'span.op-supplier-vendor',
    'span.op-supplier-risk.is-high',
  ]);

  // Bolt's badge: "Medium risk" with is-medium, its title the one
  // sign.
  const boltBadge = groups.nth(1).locator('[data-testid="orders-supplier-risk"]');
  await expect(boltBadge).toHaveCount(1);
  await expect(boltBadge).toHaveText('Medium risk');
  await expect(boltBadge).toHaveClass(/is-medium/);
  await expect(boltBadge).toHaveAttribute('title', 'Variable lead times');

  // Core is rated low: no badge.
  await expect(groups.nth(2).locator('[data-testid="orders-supplier-risk"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- Transfers: line A still carries the mark -------------------------
  await page.click('[data-testid="orders-transfers-show"]');
  await expect.poll(() => api.transfersGets).toBe(1);
  const rows = page.locator('[data-testid="orders-lines"] tbody tr');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toHaveAttribute('data-transfer', 'true');
  const note = page.locator('[data-testid="orders-line-transfer"]');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText('transfer of 120 from site 154 could cover this');
  expect(pageErrors).toEqual([]);

  // --- A failed risk read -----------------------------------------------
  // With the risk read failing, Refresh reads the plan and the risk
  // again; the three blocks show, and no badge does.
  api.riskAnswer = { status: 500, json: { detail: 'risk boom' } };
  await page.click('[data-testid="orders-refresh"]');
  await expect.poll(() => api.planGets).toBe(2);
  await expect.poll(() => api.riskGets).toBe(2);
  await expect(groups).toHaveCount(3);
  await expect(page.locator('[data-testid="orders-supplier-risk"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- Reset: the badges come back --------------------------------------
  // With the risk read answering again, reset() and activate() read
  // the plan and the risk once more, and the two badges return.
  api.riskAnswer = null;
  await page.evaluate(() => {
    window.Orders.reset();
    window.Orders.activate();
  });
  await expect.poll(() => api.planGets).toBe(3);
  await expect.poll(() => api.riskGets).toBe(3);
  await expect(acmeBadge).toHaveText('High risk');
  await expect(boltBadge).toHaveText('Medium risk');
  expect(pageErrors).toEqual([]);

  // --- Without the risk panel --------------------------------------------
  const noRisk = await page.context().newPage();
  const noRiskErrors = [];
  noRisk.on('pageerror', (error) => noRiskErrors.push(String(error)));
  await noRisk.route('**/js/orders-risk.js', (route) => route.abort());
  const noRiskApi = await mockOrdersApi(noRisk);
  await bootAs(noRisk, '/#/orders', 'admin');

  // The three blocks show with no badge, and there is no
  // window.OrdersPanels.risk.
  const noRiskGroups = noRisk.locator('[data-testid="orders-supplier"]');
  await expect(noRiskGroups).toHaveCount(3);
  await expect(noRisk.locator('[data-testid="orders-supplier-risk"]')).toHaveCount(0);
  const noRiskRegistered = await noRisk.evaluate(
    () => Boolean(window.OrdersPanels && window.OrdersPanels.risk),
  );
  expect(noRiskRegistered).toBe(false);

  // "Show transfer suggestions" still marks line A, with its note,
  // and no risk read went out.
  await noRisk.click('[data-testid="orders-transfers-show"]');
  await expect.poll(() => noRiskApi.transfersGets).toBe(1);
  const noRiskRows = noRisk.locator('[data-testid="orders-lines"] tbody tr');
  await expect(noRiskRows.nth(0)).toHaveAttribute('data-transfer', 'true');
  const noRiskNote = noRisk.locator('[data-testid="orders-line-transfer"]');
  await expect(noRiskNote).toHaveCount(1);
  await expect(noRiskNote).toHaveText('transfer of 120 from site 154 could cover this');
  expect(noRiskApi.riskGets).toBe(0);
  expect(noRiskErrors).toEqual([]);

  // --- Without the transfers panel ------------------------------------------
  const noTransfers = await page.context().newPage();
  const noTransfersErrors = [];
  noTransfers.on('pageerror', (error) => noTransfersErrors.push(String(error)));
  await noTransfers.route('**/js/orders-transfers.js', (route) => route.abort());
  const noTransfersApi = await mockOrdersApi(noTransfers);
  await bootAs(noTransfers, '/#/orders', 'admin');

  // Acme's and Bolt's badges show after one risk read, and there is
  // no transfers section.
  await expect.poll(() => noTransfersApi.riskGets).toBe(1);
  const noTransfersGroups = noTransfers.locator('[data-testid="orders-supplier"]');
  await expect(noTransfersGroups).toHaveCount(3);
  await expect(
    noTransfersGroups.nth(0).locator('[data-testid="orders-supplier-risk"]'),
  ).toHaveText('High risk');
  await expect(
    noTransfersGroups.nth(1).locator('[data-testid="orders-supplier-risk"]'),
  ).toHaveText('Medium risk');
  await expect(noTransfersGroups.nth(2).locator('[data-testid="orders-supplier-risk"]')).toHaveCount(0);
  await expect(noTransfers.locator('[data-testid="orders-transfers"]')).toHaveCount(0);
  expect(noTransfersApi.transfersGets).toBe(0);
  expect(noTransfersErrors).toEqual([]);

  // --- The view's source ---------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'orders.js'), 'utf8');
  for (const movedName of [
    'riskAnswerValid',
    'loadRisk',
    'riskSoleSourceItems',
    'riskSigns',
    'supplierRiskBadgeHtml',
  ]) {
    expect(viewSource).not.toContain('function ' + movedName + '(');
  }
  for (const movedVar of ['RISK_PATH', 'riskSeq', 'riskLoading']) {
    expect(viewSource).not.toContain(movedVar);
  }
  expect(viewSource).not.toContain('state.risk');
  // The panel list names 'risk' before 'transfers'; other names may
  // sit around them, for later panels.
  const panelNames = /var PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(panelNames).not.toBeNull();
  const riskAt = panelNames[1].indexOf("'risk'");
  const transfersAt = panelNames[1].indexOf("'transfers'");
  expect(riskAt).toBeGreaterThanOrEqual(0);
  expect(transfersAt).toBeGreaterThanOrEqual(0);
  expect(riskAt).toBeLessThan(transfersAt);
});
