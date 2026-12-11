// Proving spec for AIERP issue #1927 — the Suppliers view's
// "Second sources" section moves out of the view into a module of
// its own, app/js/suppliers-second.js, which registers itself on
// window.SuppliersPanels under the name "second". The view lists
// its panels by name — PANEL_NAMES, with 'second' before 'terms' —
// and hands each panel one host holding its rootEl, render,
// performanceRows and supplierCodeText; shellHtml puts the panels'
// sections right after the risk section, and activate calls
// loadPanels() right after the risk read, so the panel's load()
// unchecks the short-only filter and sends the read, and its
// reset() moves the read's sequence on and blanks the state; the
// view works without the panel whose script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the performance list —
// three suppliers, S-HIGH named Highland Fasteners, S-LOW named
// Lowland Metals and S-ERR with no name, for whatever window is
// asked; the supplier risk with an empty list; the second sources
// with two items — ITEM-A ("Hex bolt M8"), whose only supplier is
// Highland Fasteners (S-HIGH) at high risk, with two candidates
// (Lowland Metals (S-LOW) at low risk, on terms with a lead time of
// 14 days, and S-ERR, with no name and no risk, from 3 similar
// items) and a hold of 120, short by 40, with its arithmetic, and
// ITEM-B, with no description, whose only supplier is Lowland
// Metals (S-LOW) at low risk, with no candidate and a hold of 50,
// short by 0 and no arithmetic; the test can swap the read for a
// 500; the minimums panel's reads — the suppliers list with two
// suppliers and the stored order minimums with one row for each;
// and a 404 for everything else. The sign-in goes through bootAs
// in app/tests/session.js, as an admin, on #/suppliers, and every
// page error is recorded.
//
// Proves:
//   * with the panel: window.SuppliersPanels.second is registered
//     with the four functions attach, render, load and reset; once
//     the performance table and the section's two rows show, the
//     supplier risk, the second sources and the supplier terms
//     sections come one after another, in that order, and one
//     second-sources read has gone out; the summary reads "2 items
//     rely on one supplier; 1 is short of stock."; ITEM-A's row
//     reads "ITEM-A" with "Hex bolt M8", "Highland Fasteners, High
//     risk", the candidates "Lowland Metals (Low risk, terms, 14
//     days)" and "S-ERR (Unrated, 3 similar items)", and "Hold 120,
//     short 40", titled with its arithmetic; ITEM-B's row reads
//     "Lowland Metals, Low risk", "No other supplier found" and
//     "Hold 50, short 0" with no title; checking "Only items short
//     of stock" leaves ITEM-A's row alone and no read goes out;
//     choosing "Last 90 days" reads the performance for 90 days,
//     the filter stays checked with ITEM-A's row alone and no
//     second-sources read goes out; window.Suppliers.activate()
//     unchecks the filter and reads the second sources again, and
//     both rows show; with the second-sources read failing,
//     activating again shows "Couldn't load the second sources:
//     Internal Server Error." in the section and the performance
//     table still shows;
//     window.Suppliers.reset() takes the section away with the
//     screen's other sections, and activating then, with the read
//     answering again, shows the two rows; the page raises no
//     error;
//   * without the panel: a second page aborts its request for
//     js/suppliers-second.js — the performance table shows, and the
//     supplier terms section comes right after the supplier risk,
//     with no second-sources section and no
//     window.SuppliersPanels.second; choosing "Last 90 days" reads
//     the performance again, no second-sources read goes out, and
//     the page raises no error;
//   * the view's source, read from disk, declares none of the 14
//     functions the panel module takes over, no longer names the
//     section's five constants, its state or its sequence, and its
//     PANEL_NAMES names 'second' before 'terms'.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1927 freeform"): the merge gate builds its junit nodeids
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

// The second-sources answer: two items, in the answer's order —
// ITEM-A ("Hex bolt M8"), whose only supplier is Highland Fasteners
// (S-HIGH) at high risk, with two candidates and a hold of 120,
// short by 40, with its arithmetic; and ITEM-B, with no
// description, whose only supplier is Lowland Metals (S-LOW) at low
// risk, with no candidate and a hold of 50, short by 0, with no
// arithmetic.
const SECOND_SOURCES = {
  as_of: '2026-11-30',
  items: [
    {
      item_code: 'ITEM-A',
      description: 'Hex bolt M8',
      supplier_code: 'S-HIGH',
      supplier_name: 'Highland Fasteners',
      supplier_risk: 'high',
      candidates: [
        {
          supplier_code: 'S-LOW',
          supplier_name: 'Lowland Metals',
          risk: 'low',
          basis: 'terms',
          lead_time_days: 14,
          similar_items: null,
        },
        {
          supplier_code: 'S-ERR',
          supplier_name: null,
          risk: null,
          basis: 'similar',
          lead_time_days: null,
          similar_items: 3,
        },
      ],
      bridge_units: 120,
      bridge_short_units: 40,
      bridge_arithmetic: '14 days of demand at 8.6 a day = 120; 80 on hand',
    },
    {
      item_code: 'ITEM-B',
      description: null,
      supplier_code: 'S-LOW',
      supplier_name: 'Lowland Metals',
      supplier_risk: 'low',
      candidates: [],
      bridge_units: 50,
      bridge_short_units: 0,
      bridge_arithmetic: null,
    },
  ],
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
// window is asked, the empty risk list, the second sources (which
// api.secondFail can swap for a 500), the suppliers list and the
// stored order minimums, a 404 for anything else. api records the
// windows the performance reads asked for and the counts of the
// second-sources, suppliers and minimums reads.
async function mockSuppliersApi(page) {
  const api = {
    perfGets: [],
    riskGets: 0,
    secondGets: 0,
    suppliersGets: 0,
    minimumsGets: 0,
    secondFail: false,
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
      return route.fulfill({
        status: 200,
        json: { as_of: '2026-11-30', suppliers: [] },
      });
    }
    if (pathName === '/api/second-sources' && method === 'GET') {
      api.secondGets += 1;
      if (api.secondFail) {
        return route.fulfill({
          status: 500,
          json: { detail: 'Internal Server Error' },
        });
      }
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

test('issue1927 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockSuppliersApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  // --- With the panel ---------------------------------------------------

  // The panel registered itself as window.SuppliersPanels.second,
  // with the four functions the view attaches through.
  const registered = await page.evaluate(() => {
    const panel = window.SuppliersPanels && window.SuppliersPanels.second;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset'].map(
      (name) => typeof panel[name] === 'function',
    );
  });
  expect(registered).toEqual([true, true, true, true]);

  const perfTable = page.locator('[data-testid="suppliers-table"]');
  const secondRows = page.locator('[data-testid="suppliers-second-row"]');
  const summary = page.locator('[data-testid="suppliers-second-summary"]');
  const shortOnly = page.locator('[data-testid="suppliers-second-short-only"]');
  const secondError = page.locator('[data-testid="suppliers-second-error"]');

  // Once the performance table and the section's two rows show, the
  // supplier risk, the second sources and the supplier terms
  // sections come one after another, in that order.
  await expect(perfTable).toBeVisible();
  await expect(secondRows).toHaveCount(2);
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
  expect(sections.slice(riskIndex, riskIndex + 3)).toEqual([
    'suppliers-risk',
    'suppliers-second',
    'suppliers-terms',
  ]);

  // One second-sources read has gone out.
  expect(api.secondGets).toBe(1);

  // The summary reads "2 items rely on one supplier; 1 is short of
  // stock."
  await expect(summary).toHaveText(
    '2 items rely on one supplier; 1 is short of stock.',
  );

  // ITEM-A's row reads "ITEM-A" with "Hex bolt M8", "Highland
  // Fasteners, High risk", the candidates "Lowland Metals (Low risk,
  // terms, 14 days)" and "S-ERR (Unrated, 3 similar items)", and
  // "Hold 120, short 40", titled with its arithmetic.
  const rowA = secondRows.nth(0);
  await expect(rowA.locator('.sp-second-item-code')).toHaveText('ITEM-A');
  await expect(rowA.locator('.sp-second-item-desc')).toHaveText('Hex bolt M8');
  await expect(rowA.locator('.sp-second-supplier')).toHaveText(
    'Highland Fasteners, High risk',
  );
  const candidatesA = rowA.locator('.sp-second-candidate');
  await expect(candidatesA).toHaveCount(2);
  await expect(candidatesA.nth(0)).toHaveText(
    'Lowland Metals (Low risk, terms, 14 days)',
  );
  await expect(candidatesA.nth(1)).toHaveText('S-ERR (Unrated, 3 similar items)');
  const holdA = rowA.locator('.sp-second-hold');
  await expect(holdA).toHaveText('Hold 120, short 40');
  await expect(holdA).toHaveAttribute(
    'title',
    '14 days of demand at 8.6 a day = 120; 80 on hand',
  );

  // ITEM-B's row reads "Lowland Metals, Low risk", "No other
  // supplier found" and "Hold 50, short 0", with no title.
  const rowB = secondRows.nth(1);
  await expect(rowB.locator('.sp-second-item-code')).toHaveText('ITEM-B');
  await expect(rowB.locator('.sp-second-item-desc')).toHaveCount(0);
  await expect(rowB.locator('.sp-second-supplier')).toHaveText(
    'Lowland Metals, Low risk',
  );
  await expect(rowB.locator('.sp-second-none')).toHaveText('No other supplier found');
  const holdB = rowB.locator('.sp-second-hold');
  await expect(holdB).toHaveText('Hold 50, short 0');
  await expect(holdB).not.toHaveAttribute('title');

  // Checking "Only items short of stock" leaves ITEM-A's row alone,
  // and no read goes out.
  await shortOnly.check();
  await expect(secondRows).toHaveCount(1);
  await expect(secondRows.nth(0).locator('.sp-second-item-code')).toHaveText('ITEM-A');
  expect(api.secondGets).toBe(1);
  expect(api.perfGets).toEqual([365]);

  // Choosing "Last 90 days" reads the performance for 90 days. The
  // filter stays checked with ITEM-A's row alone, and no
  // second-sources read goes out.
  await page.selectOption('[data-testid="suppliers-window"]', '90');
  await expect(perfTable).toBeVisible();
  await expect(perfTable.locator('tr.sp-row')).toHaveCount(3);
  expect(api.perfGets).toEqual([365, 90]);
  await expect(shortOnly).toBeChecked();
  await expect(secondRows).toHaveCount(1);
  await expect(secondRows.nth(0).locator('.sp-second-item-code')).toHaveText('ITEM-A');
  expect(api.secondGets).toBe(1);

  // window.Suppliers.activate() unchecks the filter and reads the
  // second sources again, and both rows show.
  await page.evaluate(() => window.Suppliers.activate());
  await expect(secondRows).toHaveCount(2);
  await expect(shortOnly).not.toBeChecked();
  expect(api.secondGets).toBe(2);

  // With the second-sources read failing, activating again shows
  // "Couldn't load the second sources: Internal Server Error." in
  // the section, and the performance table still shows.
  api.secondFail = true;
  await page.evaluate(() => window.Suppliers.activate());
  await expect(secondError).toHaveText('Couldn\u2019t load the second sources: Internal Server Error.');
  await expect(perfTable).toBeVisible();

  // window.Suppliers.reset() takes the section away with the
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
  api.secondFail = false;
  await page.evaluate(() => window.Suppliers.activate());
  await expect(secondRows).toHaveCount(2);

  // The page raises no error.
  expect(pageErrors).toEqual([]);

  // --- Without the panel ---------------------------------------------

  // A second page aborts its request for js/suppliers-second.js.
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = await mockSuppliersApi(bare);
  await bare.route('**/js/suppliers-second.js', (route) => route.abort());
  await bootAs(bare, '/#/suppliers', 'admin');

  // The performance table shows, and the supplier terms section
  // comes right after the supplier risk; there is no second-sources
  // section and no window.SuppliersPanels.second.
  const barePerfTable = bare.locator('[data-testid="suppliers-table"]');
  await expect(barePerfTable).toBeVisible();
  await expect(barePerfTable.locator('tr.sp-row')).toHaveCount(3);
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
  const bareRiskIndex = bareSections.indexOf('suppliers-risk');
  expect(bareRiskIndex).toBeGreaterThanOrEqual(0);
  expect(bareSections[bareRiskIndex + 1]).toBe('suppliers-terms');
  expect(bareSections).not.toContain('suppliers-second');
  await expect(bare.locator('[data-testid="suppliers-second"]')).toHaveCount(0);
  const bareSecondRegistered = await bare.evaluate(
    () => Boolean(window.SuppliersPanels && window.SuppliersPanels.second),
  );
  expect(bareSecondRegistered).toBe(false);

  // Choosing "Last 90 days" reads the performance again, no
  // second-sources read goes out, and the page raises no error.
  await bare.selectOption('[data-testid="suppliers-window"]', '90');
  await expect(barePerfTable).toBeVisible();
  expect(bareApi.perfGets).toEqual([365, 90]);
  expect(bareApi.secondGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- The view's source -----------------------------------------------

  // The view on disk declares none of the 14 functions the panel
  // module takes over ...
  const viewSource = fs.readFileSync(
    path.join(__dirname, '..', 'js', 'suppliers.js'),
    'utf8',
  );
  const movedFunctions = [
    'secondAnswerValid',
    'secondRiskText',
    'secondBasisText',
    'secondIsShort',
    'secondShortCount',
    'secondSummaryText',
    'secondSummaryBarHtml',
    'loadSecondSources',
    'secondSectionHtml',
    'secondItemHtml',
    'secondSupplierHtml',
    'secondCandidatesHtml',
    'secondHoldHtml',
    'secondRowHtml',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(
      false,
    );
  }
  // ... it no longer names the five constants, the section's state
  // or its sequence ...
  for (const name of [
    'SECOND_PATH',
    'SECOND_GENERIC_ERROR',
    'SECOND_EMPTY_NOTE',
    'SECOND_NONE_NOTE',
    'SECOND_NONE_SHORT_NOTE',
    'secondState',
    'secondSeq',
  ]) {
    expect(viewSource.includes(name), name).toBe(false);
  }
  // ... and its PANEL_NAMES names 'second' before 'terms'.
  const panelNamesMatch = /PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(panelNamesMatch, 'PANEL_NAMES').not.toBeNull();
  const panelNames = (panelNamesMatch[1].match(/'[^']*'/g) || []).map((quoted) =>
    quoted.slice(1, -1),
  );
  expect(panelNames.indexOf('second')).toBeGreaterThanOrEqual(0);
  expect(panelNames.indexOf('second')).toBeLessThan(panelNames.indexOf('terms'));
});
