// Proving spec for AIERP issue #2071 — the Suppliers screen's
// (#/suppliers) three failed reads: the supplier performance read,
// the order-minimums list read and the suppliers list read the Order
// minimums panel sends, all through app/js/api.js.
//
// A failed read, whatever its status, shows the "Couldn't load ..."
// line Shared.loadErrorText (app/js/shared.js) writes from the
// read's own message; a malformed answer — for the performance read
// anything but an object carrying a suppliers array, for the
// minimums anything but a list of well-formed rows, for the
// suppliers anything but a list — shows the same line without a
// message. The performance failure shows the line in
// [data-testid="suppliers-error-msg"] beside a Retry
// ([data-testid="suppliers-retry"]) that re-reads the performance
// answer; the minimums failure shows the line in
// [data-testid="suppliers-minimums-error"] beside a Retry
// ([data-testid="suppliers-minimums-retry"]) that re-reads the list;
// the suppliers failure shows the line in the admin form's message
// ([data-testid="suppliers-minimum-message"]) beside a Retry
// ([data-testid="suppliers-minimum-suppliers-retry"]) that re-reads
// the suppliers. Each Retry reads its own list again, and nothing
// else.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/suppliers/performance
// (whatever its query), GET /api/supplier-order-minimums and GET
// /api/suppliers each answer what the test sets next for them and
// are counted, and all three start with a 503
// "The database is unavailable."; everything else answers 404. Each
// Retry click waits for the new read of that Retry's list, then
// settles 400 ms and proves the clicked list's count grew by
// exactly one and the other two counts did not change.
//
// The sign-in goes through bootAs in app/tests/session.js, as an
// admin on #/suppliers at 1440x900, and every page error is
// recorded. After the admin pass, the same page — a full reload and
// the 'user' role through bootAs — shows the screen without its
// admin-only controls (the save form and the rows' Remove buttons)
// while it still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2071 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The three lists' first answers: the database is unavailable.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };

// The performance answer that settles the screen: no receipts in the
// window.
const PERF_EMPTY = {
  status: 200,
  json: { as_of: '2026-12-01', window_days: 90, suppliers: [] },
};

// The one supplier the settled steps use.
const SUPPLIER_ONE = {
  id: 1,
  supplier_code: 'S-1',
  vendor_code: 'V-1',
  name: 'Acme Supply',
  status: 'active',
  source_system: 'odoo',
  synced_at: '2026-12-01T06:00:00Z',
};

// One stored minimum, for the viewer pass's table: it labels its
// supplier from the suppliers answer.
const MIN_ROW = {
  id: 1,
  source_system: 'odoo',
  supplier_code: 'S-1',
  amount: 2500,
  updated_at: '2026-12-01T06:00:00Z',
  updated_by: 'admin1',
};

// The performance answer the viewer pass's table renders: one
// supplier with a promised-date history.
const PERF_ONE = {
  status: 200,
  json: {
    as_of: '2026-12-01',
    window_days: 365,
    suppliers: [
      {
        supplier_code: 'S-1',
        supplier_name: 'Acme Supply',
        vendor_code: 'V-1',
        receipts: 12,
        with_promise: 10,
        on_time: 9,
        late: 1,
        on_time_rate: 0.9,
        avg_days_late: 2.0,
        max_days_late: 4,
        avg_lead_time_days: 6.5,
        p90_lead_time_days: 9,
        last_received_on: '2026-11-20',
      },
    ],
  },
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The three
// lists' GETs answer what the test set next for them (a one-shot
// answer) or their standing answer, and are counted; everything else
// answers 404.
async function mockApi(page) {
  const ctrl = {
    perfNext: null,
    perfAnswer: DB_DOWN,
    minNext: null,
    minAnswer: DB_DOWN,
    suppliersNext: null,
    suppliersAnswer: DB_DOWN,
    perfGets: 0,
    minGets: 0,
    suppliersGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const url = new URL(request.url());
    if (url.pathname === '/api/suppliers/performance') {
      ctrl.perfGets += 1;
      const next = ctrl.perfNext;
      ctrl.perfNext = null;
      return route.fulfill(next || ctrl.perfAnswer);
    }
    if (url.pathname === '/api/supplier-order-minimums') {
      ctrl.minGets += 1;
      const next = ctrl.minNext;
      ctrl.minNext = null;
      return route.fulfill(next || ctrl.minAnswer);
    }
    if (url.pathname === '/api/suppliers') {
      ctrl.suppliersGets += 1;
      const next = ctrl.suppliersNext;
      ctrl.suppliersNext = null;
      return route.fulfill(next || ctrl.suppliersAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

test('issue2071 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const ctrl = await mockApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  const perfBox = page.locator('[data-testid="suppliers-error"][role="alert"]');
  const perfLine = page.locator('[data-testid="suppliers-error-msg"]');
  const perfRetry = page.locator('[data-testid="suppliers-retry"]');
  const minLine = page.locator('[data-testid="suppliers-minimums-error"]');
  const minRetry = page.locator('[data-testid="suppliers-minimums-retry"]');
  const minEmpty = page.locator('[data-testid="suppliers-minimums-empty"]');
  const form = page.locator('[data-testid="suppliers-minimum-form"]');
  const formMessage = page.locator('[data-testid="suppliers-minimum-form"] [data-testid="suppliers-minimum-message"]');
  const suppliersRetry = page.locator('[data-testid="suppliers-minimum-suppliers-retry"]');
  const supplierSelect = page.locator('[data-testid="suppliers-minimum-supplier"]');

  // A Retry click: wait until the new read of that Retry's list has
  // arrived, then settle 400 ms and prove the click read nothing
  // else — the clicked list's count grew by exactly one, the other
  // two counts did not change.
  async function clickRetry(retryLocator, list) {
    const before = {
      perf: ctrl.perfGets,
      min: ctrl.minGets,
      suppliers: ctrl.suppliersGets,
    };
    await retryLocator.click();
    await expect.poll(() => ctrl[list + 'Gets']).toBe(before[list] + 1);
    await page.waitForTimeout(400);
    expect(ctrl.perfGets).toBe(list === 'perf' ? before.perf + 1 : before.perf);
    expect(ctrl.minGets).toBe(list === 'min' ? before.min + 1 : before.min);
    expect(ctrl.suppliersGets).toBe(
      list === 'suppliers' ? before.suppliers + 1 : before.suppliers,
    );
  }

  // --- the first load: the 503 line, with a Retry -------------------
  await expect(perfLine).toHaveText(
    'Couldn\u2019t load supplier performance: The database is unavailable.',
  );
  await expect(perfBox).toHaveCount(1);
  await expect(perfBox.locator('[data-testid="suppliers-retry"]')).toHaveText('Retry');
  expect(pageErrors).toEqual([]);

  // --- a plain-text 500: the load line with the status --------------
  ctrl.perfNext = {
    status: 500,
    body: 'Internal Server Error',
    headers: { 'content-type': 'text/plain' },
  };
  await clickRetry(perfRetry, 'perf');
  await expect(perfLine).toHaveText(
    'Couldn\u2019t load supplier performance: Request failed (500).',
  );
  expect(pageErrors).toEqual([]);

  // --- a 422: the load line with the server's detail ----------------
  ctrl.perfNext = { status: 422, json: { detail: 'window_days must be between 7 and 365.' } };
  await clickRetry(perfRetry, 'perf');
  await expect(perfLine).toHaveText(
    'Couldn\u2019t load supplier performance: window_days must be between 7 and 365.',
  );
  expect(pageErrors).toEqual([]);

  // --- a 200 that is not a performance answer: the line without one -
  ctrl.perfNext = { status: 200, json: { suppliers: 'none' } };
  await clickRetry(perfRetry, 'perf');
  await expect(perfLine).toHaveText('Couldn\u2019t load supplier performance.');
  expect(pageErrors).toEqual([]);

  // --- an empty answer: the empty note, the line gone ---------------
  ctrl.perfNext = PERF_EMPTY;
  await clickRetry(perfRetry, 'perf');
  await expect(page.locator('[data-testid="suppliers-empty"]')).toHaveText(
    'No receipts in this window.',
  );
  await expect(perfLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the minimums: the 503 line, role="alert", the Retry ----------
  await expect(minLine).toHaveText(
    'Couldn\u2019t load the order minimums: The database is unavailable.',
  );
  await expect(minLine).toHaveAttribute('role', 'alert');
  await expect(minRetry).toHaveText('Retry');
  await expect(minRetry).toHaveAttribute('type', 'button');
  await expect(minRetry).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the load line with the status --------------
  ctrl.minNext = {
    status: 500,
    body: 'Internal Server Error',
    headers: { 'content-type': 'text/plain' },
  };
  await clickRetry(minRetry, 'min');
  await expect(minLine).toHaveText('Couldn\u2019t load the order minimums: Request failed (500).');
  expect(pageErrors).toEqual([]);

  // --- a 200 that is not a list of rows: the line without one -------
  ctrl.minNext = { status: 200, json: { rows: [] } };
  await clickRetry(minRetry, 'min');
  await expect(minLine).toHaveText('Couldn\u2019t load the order minimums.');
  expect(pageErrors).toEqual([]);

  // --- an empty list: the empty note, the line and its Retry gone ---
  ctrl.minNext = { status: 200, json: [] };
  await clickRetry(minRetry, 'min');
  await expect(minEmpty).toHaveText('No order minimums are stored.');
  await expect(minLine).toHaveCount(0);
  await expect(minRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the suppliers: the 503 line in the form, with a Retry --------
  await expect(formMessage).toHaveText(
    'Couldn\u2019t load the suppliers: The database is unavailable.',
  );
  await expect(suppliersRetry).toHaveText('Retry');
  await expect(suppliersRetry).toHaveAttribute('type', 'button');

  // --- a 200 that is not a list: the line without one ---------------
  ctrl.suppliersNext = { status: 200, json: { suppliers: [] } };
  await clickRetry(suppliersRetry, 'suppliers');
  await expect(formMessage).toHaveText('Couldn\u2019t load the suppliers.');
  expect(pageErrors).toEqual([]);

  // --- one supplier: the form's select, the Retry gone --------------
  ctrl.suppliersNext = { status: 200, json: [SUPPLIER_ONE] };
  await clickRetry(suppliersRetry, 'suppliers');
  await expect(supplierSelect).toHaveCount(1);
  expect(await supplierSelect.locator('option').allTextContents()).toEqual([
    'Choose a supplier',
    'Acme Supply (odoo)',
  ]);
  await expect(suppliersRetry).toHaveCount(0);
  await expect(formMessage).toHaveText('');
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role --------------
  // The screen's admin-only controls — the save form and the rows'
  // Remove buttons — are absent while the screen still renders.
  ctrl.perfAnswer = PERF_ONE;
  ctrl.minAnswer = { status: 200, json: [MIN_ROW] };
  ctrl.suppliersAnswer = { status: 200, json: [SUPPLIER_ONE] };
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/suppliers', 'user');

  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('[data-testid="suppliers-table"]')).toBeVisible();
  await expect(page.locator('tr.sp-row')).toHaveCount(1);
  await expect(page.locator('[data-testid="suppliers-minimums-table"]')).toBeVisible();
  await expect(page.locator('[data-testid="suppliers-minimum-row"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="suppliers-minimum-form"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="suppliers-minimum-remove"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
