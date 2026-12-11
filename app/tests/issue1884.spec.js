// Proving spec for AIERP issue #1884 — the Suppliers view's
// "Supplier terms" section moves out of the view into a module of
// its own, app/js/suppliers-terms.js, which registers itself on
// window.SuppliersPanels under the name "terms". The view lists its
// panels by name — today ['terms', 'minimums'] — and hands each
// panel one host holding its rootEl, render and performanceRows() —
// the rows of the current performance answer, an empty list before
// the first answer — so the section's options come from the host.
// The terms read still goes out only on a "Show terms" click with a
// supplier chosen, and the view works without the panel whose
// script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the performance list, for
// whatever window is asked, which the answer repeats — four
// suppliers, S-HIGH (Highland Fasteners), S-LOW (Lowland Metals),
// S-ERR (no name, vendor code V-902) and one whose supplier code is
// empty; the risk list with no supplier; the second sources with no
// item; the terms — S-HIGH with two rows, S-LOW with none, S-ERR's
// read answering 500; the suppliers list with AA Services (acumatica,
// code 7117) and Odoo Parts (odoo, code 42); and the order minimums
// as a store of two rows, one for each. While the test holds them,
// the terms reads wait to be answered. A 404 answers anything else.
// The sign-in goes through bootAs in app/tests/session.js, as an
// admin, and every page error is recorded.
//
// Proves:
//   * with the panel: window.SuppliersPanels.terms is registered
//     with the four functions; the section's heading reads "Supplier
//     terms"; once the order minimums show their two rows, the
//     screen's last four sections are, in order, the risk, the second
//     sources, the terms and the order minimums; the select offers
//     "Choose a supplier", "Highland Fasteners", "Lowland Metals"
//     and "V-902"; Show terms with nothing chosen sends nothing and
//     shows no table; with Highland Fasteners chosen, Show terms
//     sends one read, for S-HIGH, the caption reads "2 items for
//     Highland Fasteners", the first row reads "ITEM-A", "10", "5",
//     "—", "12", "Yes" and the second "ITEM-B", "2.5", "—", "400",
//     "7" and an empty cell; choosing Lowland Metals without
//     pressing Show terms leaves the caption as it is; with
//     Highland Fasteners chosen again, choosing the window "Last 90
//     days" reads the performance for 90 days and the table shows
//     again, the terms table still shows its two rows, Highland
//     Fasteners is still chosen, and no terms read goes out;
//     Lowland Metals' terms read "No ordering terms are stored for
//     this supplier."; V-902's read "Supplier terms could not be
//     loaded." and the performance table still shows; with the terms
//     reads held, Show terms for Highland Fasteners shows the
//     pending note; window.Suppliers.reset() takes the section
//     away; window.Suppliers.activate() then reads the performance
//     for 365 days, after which the section shows with no supplier
//     chosen; once the held read is answered, the section shows no
//     table and no pending note, and still no supplier is chosen;
//     the terms reads went out for S-HIGH, S-LOW, S-ERR and S-HIGH,
//     in that order, and the page raises no error;
//   * without it: a second page aborts its request for
//     js/suppliers-terms.js — the performance table, the risk
//     section's empty note, the second sources' empty note and the
//     order minimums' two rows show, the order minimums right after
//     the second sources, with no terms section and no
//     window.SuppliersPanels.terms; choosing the window "Last 180
//     days" reads the performance for 180 days, and the table shows
//     again; no terms read goes out, and the page raises no error;
//   * the view's source, read from disk, declares none of the seven
//     functions the panel module takes over and no longer names the
//     section's state, its sequence or its three constants.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1884 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// CodeAgent terminal-state hook (frontend_recipe.build_terminal_state_hook)
// CodeAgent#751: once this proof's own assertions pass, nothing on the page may still
// show a loading placeholder. A render path that never reaches its terminal state
// (data, an empty note, an error) is a defect the proof did not ask about. Elements
// under [data-loading-ok] are exempt. Generated by the engine at write time -- edit
// the generator, not this block.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus || page.isClosed()) return;
  const stuck = await page.evaluate((markers) => Array.from(document.querySelectorAll('body *')).filter((el) => {
    if (el.children.length || el.closest('[data-loading-ok]')) return false;
    const t = (el.textContent || '').trim();
    if (!t || !markers.some((m) => t === m || t.startsWith(m))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).map((el) => {
    const p = el.closest('[data-panel]');
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    return (p && p.getAttribute('data-panel')) || (el.tagName.toLowerCase() + (cls ? '.' + cls : ''));
  }), ["Loading data\u2026", "Loading data...", "Loading\u2026", "Loading..."]).catch(() => []);
  test.expect(stuck, `element(s) still showing a loading placeholder after the proof: ${stuck.join(', ')} -- every render path must reach a terminal state (data, an empty note or an error), or declare data-loading-ok`).toEqual([]);
});

// The performance answer's four suppliers, in the answer's order,
// for whatever window is asked: S-HIGH named Highland Fasteners,
// S-LOW named Lowland Metals, S-ERR with no name and the vendor
// code V-902, and one whose supplier code is empty.
const PERFORMANCE_SUPPLIERS = [
  {
    supplier_code: 'S-HIGH',
    supplier_name: 'Highland Fasteners',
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
    vendor_code: 'V-902',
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
  {
    supplier_code: '',
    supplier_name: 'Blank Code Co.',
    receipts: 5,
    with_promise: 5,
    on_time: 4,
    late: 1,
    on_time_rate: 0.8,
    avg_days_late: 2.0,
    max_days_late: 4,
    avg_lead_time_days: 8.4,
    p90_lead_time_days: 12,
    last_received_on: '2026-11-10',
  },
];

// The terms answers: S-HIGH with two rows — ITEM-A with minimum 10,
// lot size 5, no maximum, lead time 12 and the default, and ITEM-B
// with minimum "2.50" as text, no lot size, maximum 400, lead time 7
// and not the default — and S-LOW with none. S-ERR's read answers
// 500; anything else 404s.
const TERMS_ANSWERS = {
  'S-HIGH': [
    {
      item_code: 'ITEM-A',
      min_order_qty: 10,
      lot_size: 5,
      max_order_qty: null,
      lead_time_days: 12,
      is_default: true,
    },
    {
      item_code: 'ITEM-B',
      min_order_qty: '2.50',
      lot_size: null,
      max_order_qty: 400,
      lead_time_days: 7,
      is_default: false,
    },
  ],
  'S-LOW': [],
};

// The terms answer for a supplier code: S-HIGH's two rows, S-LOW's
// empty list, 500 for S-ERR's failed read, a 404 for anything else.
function termsAnswerFor(supplierCode) {
  if (supplierCode === 'S-ERR') {
    return { status: 500, json: { detail: 'Internal Server Error' } };
  }
  if (Object.prototype.hasOwnProperty.call(TERMS_ANSWERS, supplierCode)) {
    return {
      status: 200,
      json: TERMS_ANSWERS[supplierCode].map((row) => ({ ...row })),
    };
  }
  return { status: 404, json: { detail: 'Not Found' } };
}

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

// The order minimums' store: two rows, one for each supplier.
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

// Mock every /api/* call with one route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// Records the performance windows and each terms read's supplier
// code; while api.holdTerms is true, a terms read waits in
// api.heldTerms to be answered by releaseHeldTerms().
async function mockSuppliersApi(page) {
  const api = {
    perfGets: [],
    riskGets: 0,
    secondGets: 0,
    termsGets: [],
    suppliersGets: 0,
    minGets: 0,
    holdTerms: false,
    heldTerms: [],
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (pathName === '/api/suppliers/performance' && method === 'GET') {
      const windowDays = Number(url.searchParams.get('window_days'));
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
      return route.fulfill({ status: 200, json: { as_of: '2026-11-30', suppliers: [] } });
    }
    if (pathName === '/api/second-sources' && method === 'GET') {
      api.secondGets += 1;
      return route.fulfill({ status: 200, json: { as_of: '2026-11-30', items: [] } });
    }
    if (pathName === '/api/supplier-terms' && method === 'GET') {
      const supplierCode = url.searchParams.get('supplier_code');
      api.termsGets.push(supplierCode);
      if (api.holdTerms) {
        api.heldTerms.push(route);
        return;
      }
      const answer = termsAnswerFor(supplierCode);
      return route.fulfill({ status: answer.status, json: answer.json });
    }
    if (pathName === '/api/suppliers' && method === 'GET') {
      api.suppliersGets += 1;
      return route.fulfill({ status: 200, json: SUPPLIERS.map((entry) => ({ ...entry })) });
    }
    if (pathName === '/api/supplier-order-minimums' && method === 'GET') {
      api.minGets += 1;
      return route.fulfill({ status: 200, json: MINIMUMS.map((row) => ({ ...row })) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

// Answer the held terms reads, in the order they were held.
function releaseHeldTerms(api) {
  const held = api.heldTerms.splice(0);
  for (const route of held) {
    const supplierCode = new URL(route.request().url()).searchParams.get('supplier_code');
    const answer = termsAnswerFor(supplierCode);
    route.fulfill({ status: answer.status, json: answer.json });
  }
}

test('issue1884 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockSuppliersApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  // --- With the panel ---------------------------------------------------

  // The panel registered itself as window.SuppliersPanels.terms,
  // with the four functions the view attaches through.
  const registered = await page.evaluate(() => {
    const panel = window.SuppliersPanels && window.SuppliersPanels.terms;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset'].map((name) => typeof panel[name] === 'function');
  });
  expect(registered).toEqual([true, true, true, true]);

  const section = page.locator('[data-testid="suppliers-terms"]');
  const heading = page.locator('[data-testid="suppliers-terms"] .sp-terms-heading');
  const termsSelect = page.locator('[data-testid="suppliers-terms-supplier"]');
  const termsShow = page.locator('[data-testid="suppliers-terms-show"]');
  const termsTable = page.locator('[data-testid="suppliers-terms-table"]');
  const termsRows = page.locator('[data-testid="suppliers-terms-table"] tbody tr');
  const termsCaption = page.locator('[data-testid="suppliers-terms-table"] caption');
  const termsEmpty = page.locator('[data-testid="suppliers-terms-empty"]');
  const termsError = page.locator('[data-testid="suppliers-terms-error"]');
  const termsPending = page.locator('[data-testid="suppliers-terms-pending"]');
  const perfRows = page.locator('[data-testid="suppliers-table"] tr.sp-row');
  const minRows = page.locator('[data-testid="suppliers-minimum-row"]');

  // The section's heading reads "Supplier terms".
  await expect(heading).toHaveText('Supplier terms');

  // Once the order minimums show their two rows, the screen's last
  // four sections are, in order, the risk, the second sources, the
  // terms and the order minimums.
  await expect(minRows).toHaveCount(2);
  const lastFourSections = await page.evaluate(() => {
    const root = document.querySelector('#suppliers-root .sp');
    if (!root) {
      return null;
    }
    const sections = Array.from(root.children).filter((el) => el.tagName === 'SECTION');
    if (sections.length < 4) {
      return null;
    }
    return sections.slice(-4).map((el) => el.getAttribute('data-testid'));
  });
  expect(lastFourSections).toEqual([
    'suppliers-risk',
    'suppliers-second',
    'suppliers-terms',
    'suppliers-minimums',
  ]);

  // The select offers the four options, in the table's order — the
  // row with an empty supplier code offers no option.
  const optionTexts = await termsSelect.locator('option').allTextContents();
  expect(optionTexts).toEqual([
    'Choose a supplier',
    'Highland Fasteners',
    'Lowland Metals',
    'V-902',
  ]);

  // Show terms with nothing chosen sends nothing and shows no
  // table.
  await termsShow.click();
  expect(api.termsGets).toEqual([]);
  await expect(termsTable).toHaveCount(0);
  await expect(termsPending).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // With Highland Fasteners chosen, Show terms sends one read, for
  // S-HIGH ...
  await termsSelect.selectOption({ label: 'Highland Fasteners' });
  await termsShow.click();
  await expect.poll(() => api.termsGets.length).toBe(1);
  expect(api.termsGets).toEqual(['S-HIGH']);
  // ... and the table's caption and rows read the answer.
  await expect(termsCaption).toHaveText('2 items for Highland Fasteners');
  await expect(termsRows).toHaveCount(2);
  const emDash = '\u2014';
  await expect(termsRows.nth(0).locator('td')).toHaveText([
    'ITEM-A',
    '10',
    '5',
    emDash,
    '12',
    'Yes',
  ]);
  await expect(termsRows.nth(1).locator('td')).toHaveText([
    'ITEM-B',
    '2.5',
    emDash,
    '400',
    '7',
    '',
  ]);
  expect(pageErrors).toEqual([]);

  // Choosing Lowland Metals without pressing Show terms leaves the
  // caption as it is ...
  await termsSelect.selectOption({ label: 'Lowland Metals' });
  await expect(termsCaption).toHaveText('2 items for Highland Fasteners');
  expect(api.termsGets).toEqual(['S-HIGH']);
  // ... and with Highland Fasteners chosen again, choosing the
  // window "Last 90 days" reads the performance for 90 days.
  await termsSelect.selectOption({ label: 'Highland Fasteners' });
  await page.selectOption('[data-testid="suppliers-window"]', '90');
  await expect(perfRows).toHaveCount(4);
  expect(api.perfGets).toEqual([365, 90]);
  // The terms table still shows its two rows, Highland Fasteners is
  // still chosen, and no terms read went out.
  await expect(termsRows).toHaveCount(2);
  await expect(termsCaption).toHaveText('2 items for Highland Fasteners');
  await expect(termsSelect).toHaveValue('S-HIGH');
  expect(api.termsGets).toEqual(['S-HIGH']);
  expect(pageErrors).toEqual([]);

  // Lowland Metals' terms read the empty note.
  await termsSelect.selectOption({ label: 'Lowland Metals' });
  await termsShow.click();
  await expect.poll(() => api.termsGets.length).toBe(2);
  expect(api.termsGets).toEqual(['S-HIGH', 'S-LOW']);
  await expect(termsEmpty).toHaveText('No ordering terms are stored for this supplier.');

  // V-902's read the error, and the performance table still shows.
  await termsSelect.selectOption({ label: 'V-902' });
  await termsShow.click();
  await expect.poll(() => api.termsGets.length).toBe(3);
  expect(api.termsGets).toEqual(['S-HIGH', 'S-LOW', 'S-ERR']);
  await expect(termsError).toHaveText('Couldn\u2019t load the supplier terms: Internal Server Error.');
  await expect(perfRows).toHaveCount(4);
  expect(pageErrors).toEqual([]);

  // With the terms reads held, Show terms for Highland Fasteners
  // shows the pending note.
  api.holdTerms = true;
  await termsSelect.selectOption({ label: 'Highland Fasteners' });
  await termsShow.click();
  await expect.poll(() => api.termsGets.length).toBe(4);
  expect(api.termsGets).toEqual(['S-HIGH', 'S-LOW', 'S-ERR', 'S-HIGH']);
  await expect(termsPending).toBeVisible();
  await expect(termsTable).toHaveCount(0);

  // window.Suppliers.reset() takes the section away.
  await page.evaluate(() => {
    window.Suppliers.reset();
  });
  await expect(section).toHaveCount(0);

  // window.Suppliers.activate() then reads the performance for 365
  // days, after which the section shows with no supplier chosen.
  await page.evaluate(() => {
    window.Suppliers.activate();
  });
  await expect(perfRows).toHaveCount(4);
  await expect.poll(() => api.perfGets.length).toBe(3);
  expect(api.perfGets).toEqual([365, 90, 365]);
  await expect(section).toHaveCount(1);
  await expect(termsSelect).toHaveValue('');
  await expect(termsTable).toHaveCount(0);
  await expect(termsPending).toHaveCount(0);

  // Once the held read is answered, the section shows no table and
  // no pending note, and still no supplier is chosen — the answer
  // arrived after the reset and is discarded.
  releaseHeldTerms(api);
  await expect(termsTable).toHaveCount(0);
  await expect(termsPending).toHaveCount(0);
  await expect(termsEmpty).toHaveCount(0);
  await expect(termsError).toHaveCount(0);
  await expect(termsSelect).toHaveValue('');
  expect(api.heldTerms).toEqual([]);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------

  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/suppliers-terms.js', (route) => route.abort());
  const bareApi = await mockSuppliersApi(bare);
  await bootAs(bare, '/#/suppliers', 'admin');

  // The performance table, the risk section's empty note, the second
  // sources' empty note and the order minimums' two rows show ...
  await expect(bare.locator('[data-testid="suppliers-table"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-table"] tr.sp-row')).toHaveCount(4);
  await expect(bare.locator('[data-testid="suppliers-risk-empty"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-second-empty"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-minimum-row"]')).toHaveCount(2);
  // ... the order minimums right after the second sources, with no
  // terms section ...
  const bareLastSections = await bare.evaluate(() => {
    const root = document.querySelector('#suppliers-root .sp');
    if (!root) {
      return null;
    }
    const sections = Array.from(root.children).filter((el) => el.tagName === 'SECTION');
    if (sections.length < 3) {
      return null;
    }
    return sections.slice(-3).map((el) => el.getAttribute('data-testid'));
  });
  expect(bareLastSections).toEqual([
    'suppliers-risk',
    'suppliers-second',
    'suppliers-minimums',
  ]);
  await expect(bare.locator('[data-testid="suppliers-terms"]')).toHaveCount(0);
  // ... and no window.SuppliersPanels.terms.
  const bareTermsRegistered = await bare.evaluate(
    () => Boolean(window.SuppliersPanels && window.SuppliersPanels.terms),
  );
  expect(bareTermsRegistered).toBe(false);

  // Choosing the window "Last 180 days" reads the performance for
  // 180 days, and the table shows again.
  await bare.selectOption('[data-testid="suppliers-window"]', '180');
  await expect(bare.locator('[data-testid="suppliers-table"]')).toBeVisible();
  await expect(bare.locator('[data-testid="suppliers-table"] tr.sp-row')).toHaveCount(4);
  expect(bareApi.perfGets).toEqual([365, 180]);

  // No terms read goes out, and the page raises no error.
  expect(bareApi.termsGets).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source ------------------------------------------------

  // The view on disk declares none of the seven functions the panel
  // module takes over ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'suppliers.js'), 'utf8');
  const movedFunctions = [
    'loadTerms',
    'termsSectionHtml',
    'termsOptions',
    'termsOptionText',
    'termsAnswerHtml',
    'termsRowHtml',
    'plainNumber',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(false);
  }
  // ... and it no longer names the section's state, its sequence or
  // its three constants.
  for (const name of ['termsState', 'termsSeq', 'TERMS_PATH', 'TERMS_GENERIC_ERROR', 'TERMS_EMPTY_NOTE']) {
    expect(viewSource.includes(name), name).toBe(false);
  }
});
