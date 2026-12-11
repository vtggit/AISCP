// Proving spec for AIERP issue #1928 — the Suppliers view's
// "Supplier risk" section moves out of the view into a module of
// its own, app/js/suppliers-risk.js, which registers itself on
// window.SuppliersPanels under the name "risk". The view lists its
// panels by name — PANEL_NAMES, with 'risk' before 'second' — and
// hands each panel one host holding its rootEl, render,
// performanceRows and supplierCodeText; shellHtml puts the panels'
// sections right after the performance body, and activate calls
// loadPanels() right after the performance read, so the panel's
// load() closes the open item lists and sends the read, and its
// reset() moves the read's sequence on and blanks the state; the
// view works without the panel whose script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the performance list —
// three suppliers, S-HIGH named Highland Fasteners, S-LOW named
// Lowland Metals and S-ERR with no name, for whatever window is
// asked; the supplier risk with two suppliers — S-HIGH (Highland
// Fasteners) at high risk, late, variable and the only supplier of
// two items (ITEM-A and ITEM-B), on-time rate 0.62, lead-time
// variation 0.35, and S-LOW (Lowland Metals) at low risk with no
// sign, on-time rate 0.95, lead-time variation 0.13 — which the
// test can swap for a 500; the second sources with no items; the
// minimums panel's reads — the suppliers list with two suppliers
// and the stored order minimums with one row for each; and a 404
// for everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/suppliers, and every
// page error is recorded.
//
// Proves:
//   * with the panel: window.SuppliersPanels.risk is registered
//     with the four functions attach, render, load and reset; once
//     the performance table and the section's two rows show, the
//     supplier risk section comes before the second sources, and
//     one risk read has gone out; S-HIGH's row reads "Highland
//     Fasteners", "High" with the class is-high, "Late deliveries,
//     Variable lead times, Only supplier of 2 items Show items",
//     "62%" and "0.35", its toggle reading "Show items" with
//     aria-expanded "false"; S-LOW's row reads "Lowland Metals",
//     "Low", an em dash with no toggle, "95%" and "0.13"; Show
//     items opens one row, right below S-HIGH's, reading "ITEM-A,
//     ITEM-B", and no read goes out; choosing "Last 90 days" reads
//     the performance for 90 days, the list stays open and no risk
//     read goes out; Hide items closes the list and the toggle
//     reads "Show items" again; with the list open again,
//     window.Suppliers.activate() reads the risk again, and the
//     two rows show with the list closed; with the risk read
//     failing, activating again shows "Supplier risk could not be
//     loaded." in the section, and the performance table and the
//     second sources still show; window.Suppliers.reset() takes the
//     section away with the screen's other sections, and activating
//     then, with the read answering again, shows the two rows; the
//     page raises no error;
//   * without the panel: a second page aborts its request for
//     js/suppliers-risk.js — the performance table, the second
//     sources, the supplier terms and the order minimums show, and
//     the supplier terms section comes right after the second
//     sources; there is no supplier risk section and no
//     window.SuppliersPanels.risk; choosing "Last 90 days" reads
//     the performance again, no risk read goes out, and the page
//     raises no error;
//   * the view's source, read from disk, declares none of the 13
//     functions the panel module takes over, no longer names the
//     section's three constants, its state or its sequence, and its
//     PANEL_NAMES names 'risk' before 'second'.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1928 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The performance answer's three suppliers, in the answer's order,
// for whatever window is asked: S-HIGH named Highland Fasteners,
// S-LOW named Lowland Metals and S-ERR with no name.
const PERFORMANCE_SUPPLIERS = [
  {
    supplier_code: 'S-HIGH',
    supplier_name: 'Highland Fasteners',
    vendor_code: null,
    receipts: 60,
    with_promise: 60,
    on_time: 58,
    late: 2,
    on_time_rate: 0.9666666666666667,
    avg_days_late: 1.0,
    max_days_late: 3,
    avg_lead_time_days: 11.2,
    p90_lead_time_days: 16,
    last_received_on: '2026-11-20',
  },
  {
    supplier_code: 'S-LOW',
    supplier_name: 'Lowland Metals',
    vendor_code: 'V-901',
    receipts: 40,
    with_promise: 40,
    on_time: 38,
    late: 2,
    on_time_rate: 0.95,
    avg_days_late: 1.2,
    max_days_late: 3,
    avg_lead_time_days: 9.8,
    p90_lead_time_days: 14,
    last_received_on: '2026-11-18',
  },
  {
    supplier_code: 'S-ERR',
    supplier_name: null,
    vendor_code: null,
    receipts: 20,
    with_promise: 18,
    on_time: 12,
    late: 6,
    on_time_rate: 0.6666666666666666,
    avg_days_late: 4.5,
    max_days_late: 9,
    avg_lead_time_days: 15.5,
    p90_lead_time_days: 22,
    last_received_on: '2026-11-15',
  },
];

// The supplier-risk answer: two suppliers, in the answer's order —
// S-HIGH (Highland Fasteners) at high risk, late, variable and the
// only supplier of two items (ITEM-A and ITEM-B), on-time rate
// 0.62, lead-time variation 0.35; and S-LOW (Lowland Metals) at
// low risk with no sign, on-time rate 0.95, lead-time variation
// 0.13.
const RISK = {
  as_of: '2026-11-30',
  suppliers: [
    {
      supplier_code: 'S-HIGH',
      supplier_name: 'Highland Fasteners',
      vendor_code: null,
      receipts: 60,
      lead_time_mean_days: 12.4,
      lead_time_std_days: 4.34,
      lead_time_cv: 0.35,
      on_time_rate: 0.62,
      sole_source_items: 2,
      sole_source_item_codes: ['ITEM-A', 'ITEM-B'],
      late: true,
      variable: true,
      sole_source: true,
      risk: 'high',
    },
    {
      supplier_code: 'S-LOW',
      supplier_name: 'Lowland Metals',
      vendor_code: 'V-901',
      receipts: 40,
      lead_time_mean_days: 9.8,
      lead_time_std_days: 1.27,
      lead_time_cv: 0.13,
      on_time_rate: 0.95,
      sole_source_items: 0,
      sole_source_item_codes: [],
      late: false,
      variable: false,
      sole_source: false,
      risk: 'low',
    },
  ],
};

// The second-sources answer: no items.
const SECOND_SOURCES = {
  as_of: '2026-11-30',
  items: [],
};

// The suppliers list GET /api/suppliers answers, in the answer's
// order.
const SUPPLIERS = [
  {
    name: 'AA Services',
    vendor_code: null,
    supplier_code: '7117',
    source_system: 'acumatica',
  },
  {
    name: 'Odoo Parts',
    vendor_code: null,
    supplier_code: '42',
    source_system: 'odoo',
  },
];

// The stored order minimums: one row for each supplier.
const MINIMUMS = [
  {
    id: 1,
    source_system: 'acumatica',
    supplier_code: '7117',
    amount: 2500,
    updated_at: '2026-11-12T09:00:00+00:00',
    updated_by: 'admin1',
  },
  {
    id: 2,
    source_system: 'odoo',
    supplier_code: '42',
    amount: 300.5,
    updated_at: '2026-11-12T10:00:00+00:00',
    updated_by: 'admin1',
  },
];

// The /api/** mocks for one page: the performance for whatever
// window is asked, the supplier risk (which api.riskFail can swap
// for a 500), the second sources with no items, the suppliers list
// and the stored order minimums, a 404 for anything else. api
// records the windows the performance reads asked for and the
// counts of the risk, second-sources, suppliers and minimums reads.
async function mockSuppliersApi(page) {
  const api = {
    perfGets: [],
    riskGets: 0,
    secondGets: 0,
    suppliersGets: 0,
    minimumsGets: 0,
    riskFail: false,
  };
  const handler = async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (pathName === '/api/suppliers/performance' && method === 'GET') {
      const windowParam = url.searchParams.get('window_days');
      const windowDays =
        windowParam === null ? 365 : parseInt(windowParam, 10);
      api.perfGets.push(windowDays);
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-11-30',
          window_days: windowDays,
          suppliers: PERFORMANCE_SUPPLIERS.map((supplier) => ({ ...supplier })),
        },
      });
    }
    if (pathName === '/api/supplier-risk' && method === 'GET') {
      api.riskGets += 1;
      if (api.riskFail) {
        return route.fulfill({
          status: 500,
          json: { detail: 'Internal Server Error' },
        });
      }
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(RISK)),
      });
    }
    if (pathName === '/api/second-sources' && method === 'GET') {
      api.secondGets += 1;
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(SECOND_SOURCES)),
      });
    }
    if (pathName === '/api/suppliers' && method === 'GET') {
      api.suppliersGets += 1;
      return route.fulfill({
        status: 200,
        json: SUPPLIERS.map((entry) => ({ ...entry })),
      });
    }
    if (pathName === '/api/supplier-order-minimums' && method === 'GET') {
      api.minimumsGets += 1;
      return route.fulfill({
        status: 200,
        json: MINIMUMS.map((row) => ({ ...row })),
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return api;
}

test('issue1928 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockSuppliersApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  // --- With the panel ---------------------------------------------------

  // The panel registered itself as window.SuppliersPanels.risk,
  // with the four functions the view attaches through.
  const registered = await page.evaluate(() => {
    const panel = window.SuppliersPanels && window.SuppliersPanels.risk;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset'].map(
      (name) => typeof panel[name] === 'function',
    );
  });
  expect(registered).toEqual([true, true, true, true]);

  const perfTable = page.locator('[data-testid="suppliers-table"]');
  const riskRows = page.locator('[data-testid="suppliers-risk-row"]');
  const itemsRows = page.locator('[data-testid="suppliers-risk-items"]');
  const riskError = page.locator('[data-testid="suppliers-risk-error"]');

  // Once the performance table and the section's two rows show, the
  // supplier risk section comes right before the second sources.
  await expect(perfTable).toBeVisible();
  await expect(riskRows).toHaveCount(2);
  const sections = await page.evaluate(() => {
    const root = document.querySelector('#suppliers-root .sp');
    if (!root) {
      return null;
    }
    return Array.from(root.children)
      .filter((el) => el.tagName === 'SECTION')
      .map((el) => el.getAttribute('data-testid'));
  });
  expect(sections).not.toBeNull();
  const riskIndex = sections.indexOf('suppliers-risk');
  expect(riskIndex).toBeGreaterThanOrEqual(0);
  expect(sections.indexOf('suppliers-second')).toBeGreaterThan(riskIndex);

  // One risk read has gone out.
  expect(api.riskGets).toBe(1);

  // S-HIGH's row reads "Highland Fasteners", the level "High" with
  // the class is-high, "Late deliveries, Variable lead times, Only
  // supplier of 2 items Show items", "62%" and "0.35"; its toggle
  // reads "Show items" with aria-expanded "false".
  const highRow = page.locator(
    '[data-testid="suppliers-risk-row"][data-supplier-code="S-HIGH"]',
  );
  const highToggle = highRow.locator('[data-testid="suppliers-risk-items-toggle"]');
  expect(await highRow.locator('td').allTextContents()).toEqual([
    'Highland Fasteners',
    'High',
    'Late deliveries, Variable lead times, Only supplier of 2 items Show items',
    '62%',
    '0.35',
  ]);
  const highLevel = highRow.locator('[data-testid="suppliers-risk-level"]');
  await expect(highLevel).toHaveText('High');
  await expect(highLevel).toHaveClass(/is-high/);
  await expect(highToggle).toHaveCount(1);
  await expect(highToggle).toHaveText('Show items');
  await expect(highToggle).toHaveAttribute('aria-expanded', 'false');

  // S-LOW's row reads "Lowland Metals", "Low", an em dash with no
  // toggle, "95%" and "0.13".
  const lowRow = page.locator(
    '[data-testid="suppliers-risk-row"][data-supplier-code="S-LOW"]',
  );
  expect(await lowRow.locator('td').allTextContents()).toEqual([
    'Lowland Metals',
    'Low',
    '\u2014',
    '95%',
    '0.13',
  ]);
  await expect(lowRow.locator('[data-testid="suppliers-risk-level"]')).toHaveClass(/is-low/);
  await expect(lowRow.locator('[data-testid="suppliers-risk-items-toggle"]')).toHaveCount(0);

  // The toggle: Show items opens one row, right below S-HIGH's, that
  // reads "ITEM-A, ITEM-B". The toggle then reads "Hide items" with
  // aria-expanded "true", and no read goes out.
  await highToggle.click();
  await expect(itemsRows).toHaveCount(1);
  await expect(itemsRows.first()).toHaveText('ITEM-A, ITEM-B');
  const afterHigh = await highRow.evaluate((row) => {
    const next = row.nextElementSibling;
    return next ? next.getAttribute('data-testid') : null;
  });
  expect(afterHigh).toBe('suppliers-risk-items');
  await expect(highToggle).toHaveText('Hide items');
  await expect(highToggle).toHaveAttribute('aria-expanded', 'true');
  expect(api.riskGets).toBe(1);

  // A window change: choosing "Last 90 days" reads the performance
  // for 90 days. The list stays open, and no risk read goes out.
  await page.selectOption('[data-testid="suppliers-window"]', '90');
  await expect(perfTable).toBeVisible();
  await expect(perfTable.locator('tr.sp-row')).toHaveCount(3);
  expect(api.perfGets).toEqual([365, 90]);
  await expect(itemsRows).toHaveCount(1);
  await expect(highToggle).toHaveText('Hide items');
  expect(api.riskGets).toBe(1);

  // Hide: Hide items closes the list, and the toggle reads "Show
  // items" again.
  await highToggle.click();
  await expect(itemsRows).toHaveCount(0);
  await expect(highToggle).toHaveText('Show items');
  await expect(highToggle).toHaveAttribute('aria-expanded', 'false');

  // Re-activation: with the list open again,
  // window.Suppliers.activate() reads the risk again, and the two
  // rows show with the list closed.
  await highToggle.click();
  await expect(itemsRows).toHaveCount(1);
  await page.evaluate(() => window.Suppliers.activate());
  await expect(riskRows).toHaveCount(2);
  await expect(itemsRows).toHaveCount(0);
  await expect(highToggle).toHaveText('Show items');
  await expect(highToggle).toHaveAttribute('aria-expanded', 'false');
  expect(api.riskGets).toBe(2);

  // A failed read: with the risk read failing, activating again
  // shows "Couldn't load supplier risk: Internal Server Error." in
  // the section, and the performance table and the second sources
  // still show.
  api.riskFail = true;
  await page.evaluate(() => window.Suppliers.activate());
  await expect(riskError).toHaveText('Couldn\u2019t load supplier risk: Internal Server Error.');
  await expect(perfTable).toBeVisible();
  await expect(page.locator('[data-testid="suppliers-second"]')).toBeVisible();
  expect(api.riskGets).toBe(3);

  // Reset: window.Suppliers.reset() takes the section away with the
  // screen's other sections. Then activating, with the read
  // answering again, shows the two rows.
  await page.evaluate(() => window.Suppliers.reset());
  const sectionCount = await page.evaluate(() => {
    const root = document.querySelector('#suppliers-root .sp');
    if (!root) {
      return null;
    }
    return Array.from(root.children).filter((el) => el.tagName === 'SECTION').length;
  });
  expect(sectionCount).toBe(0);
  api.riskFail = false;
  await page.evaluate(() => window.Suppliers.activate());
  await expect(riskRows).toHaveCount(2);

  // The page raises no error.
  expect(pageErrors).toEqual([]);

  // --- Without the panel ---------------------------------------------

  // A second page aborts its request for js/suppliers-risk.js.
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = await mockSuppliersApi(bare);
  await bare.route('**/js/suppliers-risk.js', (route) => route.abort());
  await bootAs(bare, '/#/suppliers', 'admin');

  // The performance table, the second sources, the supplier terms
  // and the order minimums show, and the supplier terms section
  // comes right after the second sources.
  const barePerfTable = bare.locator('[data-testid="suppliers-table"]');
  await expect(barePerfTable).toBeVisible();
  await expect(barePerfTable.locator('tr.sp-row')).toHaveCount(3);
  await expect(bare.locator('[data-testid="suppliers-second"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-terms"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-minimums"]')).toBeVisible();
  const bareSections = await bare.evaluate(() => {
    const root = document.querySelector('#suppliers-root .sp');
    if (!root) {
      return null;
    }
    return Array.from(root.children)
      .filter((el) => el.tagName === 'SECTION')
      .map((el) => el.getAttribute('data-testid'));
  });
  expect(bareSections).not.toBeNull();
  const bareSecondIndex = bareSections.indexOf('suppliers-second');
  expect(bareSecondIndex).toBeGreaterThanOrEqual(0);
  expect(bareSections.indexOf('suppliers-terms')).toBeGreaterThan(bareSecondIndex);
  // there is no supplier risk section and no
  // window.SuppliersPanels.risk
  expect(bareSections).not.toContain('suppliers-risk');
  await expect(bare.locator('[data-testid="suppliers-risk"]')).toHaveCount(0);
  const bareRiskRegistered = await bare.evaluate(
    () => Boolean(window.SuppliersPanels && window.SuppliersPanels.risk),
  );
  expect(bareRiskRegistered).toBe(false);

  // Choosing "Last 90 days" reads the performance again, no risk
  // read goes out, and the page raises no error.
  await bare.selectOption('[data-testid="suppliers-window"]', '90');
  await expect(barePerfTable).toBeVisible();
  expect(bareApi.perfGets).toEqual([365, 90]);
  expect(bareApi.riskGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- The view's source -----------------------------------------------

  // The view on disk declares none of the 13 functions the panel
  // module takes over ...
  const viewSource = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'suppliers.js'),
    'utf8',
  );
  const movedFunctions = [
    'riskAnswerValid',
    'riskLevel',
    'riskSigns',
    'soleSourceItems',
    'soleSourceItemCodes',
    'isRiskItemsExpanded',
    'riskRateFigure',
    'riskCvFigure',
    'loadRisk',
    'riskSectionHtml',
    'riskRowHtml',
    'riskItemsRowHtml',
    'toggleRiskItems',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(
      false,
    );
  }
  // ... it no longer names the three constants, the section's state
  // or its sequence ...
  for (const name of [
    'RISK_PATH',
    'RISK_GENERIC_ERROR',
    'RISK_EMPTY_NOTE',
    'riskState',
    'riskSeq',
  ]) {
    expect(viewSource.includes(name), name).toBe(false);
  }
  // ... and its PANEL_NAMES names 'risk' before 'second'.
  const panelNamesMatch = /PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(panelNamesMatch, 'PANEL_NAMES').not.toBeNull();
  const panelNames = (panelNamesMatch[1].match(/'[^']*'/g) || []).map((quoted) =>
    quoted.slice(1, -1),
  );
  expect(panelNames.indexOf('risk')).toBeGreaterThanOrEqual(0);
  expect(panelNames.indexOf('risk')).toBeLessThan(panelNames.indexOf('second'));
});
