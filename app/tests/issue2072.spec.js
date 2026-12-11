// Proving spec for AIERP issue #2072 — the Suppliers screen's
// (#/suppliers) three sections that each show their own failed-read
// line: the supplier risk section, the second-sources section and
// the supplier terms section, all through app/js/api.js.
//
// A failed read, whatever its status, shows the "Couldn't load ..."
// line Shared.loadErrorText (app/js/shared.js) writes from the
// read's own message; a malformed answer — for the risk anything but
// an object carrying a suppliers array, for the second sources
// anything but an object carrying an items array, for the terms
// anything but a list — shows the same line without a message. The
// risk failure shows the line in [data-testid="suppliers-risk-error"]
// beside a Retry ([data-testid="suppliers-risk-retry"]) that re-reads
// the risk; the second-sources failure shows the line in
// [data-testid="suppliers-second-error"] beside a Retry
// ([data-testid="suppliers-second-retry"]) that re-reads the second
// sources; the terms failure shows the line in
// [data-testid="suppliers-terms-error"] beside a Retry
// ([data-testid="suppliers-terms-retry"]) that re-reads the terms of
// the supplier whose read failed, even when the select has moved on.
// Each Retry reads its own section again, and nothing else.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/suppliers/performance
// answers its fixed two-supplier answer; GET /api/supplier-risk, GET
// /api/second-sources and GET /api/supplier-terms each answer what
// the test sets next for them and are counted — the terms read also
// records each read's supplier_code — and all three start with a 503
// "The database is unavailable."; everything else answers 404. Each
// Retry click waits for the new read of that Retry's section, then
// settles 400 ms and proves the clicked section's count grew by
// exactly one and the other two counts did not change.
//
// The sign-in goes through bootAs in app/tests/session.js, as an
// admin on #/suppliers at 1440x900, and every page error is
// recorded. After the admin pass, the same page — a full reload and
// the 'user' role through bootAs — shows the screen without its
// admin-only controls (the order-minimums save form and the rows'
// Remove buttons) while it still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2072 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The three sections' first answers: the database is unavailable.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };

// A failed read whose body is plain text, not JSON: the read's own
// message is its status.
const PLAIN_500 = {
  status: 500,
  body: 'Internal Server Error',
  headers: { 'content-type': 'text/plain' },
};

// The promised-date history each of the two suppliers carries in the
// window: 12 receipts, all promised, none defaulted, 11 on time and
// 1 late.
const WINDOW_STATS = {
  receipts: 12,
  with_promise: 12,
  default_promise: 0,
  on_time: 11,
  late: 1,
  on_time_rate: 0.9167,
  avg_days_late: 2.0,
  max_days_late: 2,
  avg_lead_time_days: 7.5,
  p90_lead_time_days: 9,
  last_received_on: '2026-11-30',
};

// The performance answer the screen settles on: the two suppliers the
// terms section's select offers, in the answer's order.
const PERFORMANCE = {
  as_of: '2026-12-01',
  window_days: 90,
  suppliers: [
    { supplier_code: 'S-1', supplier_name: 'Acme Supply', vendor_code: 'V-1', ...WINDOW_STATS },
    { supplier_code: 'S-2', supplier_name: 'Bolt Works', vendor_code: 'V-2', ...WINDOW_STATS },
  ],
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The
// performance GET answers its fixed two-supplier answer; the risk,
// second-sources and terms GETs answer what the test set next for
// them (a one-shot answer) or their standing answer, and are counted
// — the terms read records each read's supplier_code; everything
// else answers 404.
async function mockApi(page) {
  const ctrl = {
    riskNext: null,
    riskAnswer: DB_DOWN,
    secondNext: null,
    secondAnswer: DB_DOWN,
    termsNext: null,
    termsAnswer: DB_DOWN,
    riskGets: 0,
    secondGets: 0,
    termsGets: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const url = new URL(request.url());
    if (url.pathname === '/api/suppliers/performance') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(PERFORMANCE)) });
    }
    if (url.pathname === '/api/supplier-risk') {
      ctrl.riskGets += 1;
      const next = ctrl.riskNext;
      ctrl.riskNext = null;
      return route.fulfill(next || ctrl.riskAnswer);
    }
    if (url.pathname === '/api/second-sources') {
      ctrl.secondGets += 1;
      const next = ctrl.secondNext;
      ctrl.secondNext = null;
      return route.fulfill(next || ctrl.secondAnswer);
    }
    if (url.pathname === '/api/supplier-terms') {
      ctrl.termsGets.push(url.searchParams.get('supplier_code'));
      const next = ctrl.termsNext;
      ctrl.termsNext = null;
      return route.fulfill(next || ctrl.termsAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

test('issue2072 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const ctrl = await mockApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  const riskLine = page.locator('[data-testid="suppliers-risk-error"]');
  const riskRetry = page.locator('[data-testid="suppliers-risk-retry"]');
  const riskEmpty = page.locator('[data-testid="suppliers-risk-empty"]');
  const secondLine = page.locator('[data-testid="suppliers-second-error"]');
  const secondRetry = page.locator('[data-testid="suppliers-second-retry"]');
  const secondEmpty = page.locator('[data-testid="suppliers-second-empty"]');
  const termsSelect = page.locator('[data-testid="suppliers-terms-supplier"]');
  const termsShow = page.locator('[data-testid="suppliers-terms-show"]');
  const termsLine = page.locator('[data-testid="suppliers-terms-error"]');
  const termsRetry = page.locator('[data-testid="suppliers-terms-retry"]');
  const termsEmpty = page.locator('[data-testid="suppliers-terms-empty"]');

  // The three sections' read counts — the terms reads' length, the
  // risk and second reads' counters.
  function counts() {
    return {
      risk: ctrl.riskGets,
      second: ctrl.secondGets,
      terms: ctrl.termsGets.length,
    };
  }

  // A Retry click: wait until the new read of that Retry's section
  // has arrived, then settle 400 ms and prove the click read nothing
  // else — the clicked section's count grew by exactly one, the
  // other two counts did not change.
  async function clickRetry(retryLocator, section) {
    const before = counts();
    await retryLocator.click();
    await expect.poll(() => counts()[section]).toBe(before[section] + 1);
    await page.waitForTimeout(400);
    expect(counts().risk).toBe(section === 'risk' ? before.risk + 1 : before.risk);
    expect(counts().second).toBe(section === 'second' ? before.second + 1 : before.second);
    expect(counts().terms).toBe(section === 'terms' ? before.terms + 1 : before.terms);
  }

  // --- the risk: the 503 line, role="alert", the Retry ----------------
  await expect(riskLine).toHaveText(
    'Couldn\u2019t load supplier risk: The database is unavailable.',
  );
  await expect(riskLine).toHaveAttribute('role', 'alert');
  await expect(riskRetry).toHaveText('Retry');
  await expect(riskRetry).toHaveAttribute('type', 'button');
  await expect(riskRetry).toHaveClass(/btn-secondary/);
  expect(pageErrors).toEqual([]);

  // --- a plain-text 500: the line with the status, nothing else read --
  ctrl.riskNext = PLAIN_500;
  await clickRetry(riskRetry, 'risk');
  await expect(riskLine).toHaveText(
    'Couldn\u2019t load supplier risk: Request failed (500).',
  );
  expect(pageErrors).toEqual([]);

  // --- a 200 that is not a risk answer: the line without one ----------
  ctrl.riskNext = { status: 200, json: { suppliers: 'none' } };
  await clickRetry(riskRetry, 'risk');
  await expect(riskLine).toHaveText('Couldn\u2019t load supplier risk.');
  expect(pageErrors).toEqual([]);

  // --- an empty list: the empty note, the line and its Retry gone ----
  ctrl.riskNext = { status: 200, json: { as_of: '2026-12-01', suppliers: [] } };
  await clickRetry(riskRetry, 'risk');
  await expect(riskEmpty).toHaveText('No supplier has receipts to rate yet.');
  await expect(riskLine).toHaveCount(0);
  await expect(riskRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the second sources: the 503 line, the Retry --------------------
  await expect(secondLine).toHaveText(
    'Couldn\u2019t load the second sources: The database is unavailable.',
  );
  await expect(secondRetry).toHaveText('Retry');
  await expect(secondRetry).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the line with the status, nothing else read --
  ctrl.secondNext = PLAIN_500;
  await clickRetry(secondRetry, 'second');
  await expect(secondLine).toHaveText(
    'Couldn\u2019t load the second sources: Request failed (500).',
  );
  expect(pageErrors).toEqual([]);

  // --- a 200 that is not a second-sources answer: the line without one
  ctrl.secondNext = { status: 200, json: { items: 'none' } };
  await clickRetry(secondRetry, 'second');
  await expect(secondLine).toHaveText('Couldn\u2019t load the second sources.');
  expect(pageErrors).toEqual([]);

  // --- an empty items array: the empty note, the line and Retry gone --
  ctrl.secondNext = { status: 200, json: { as_of: '2026-12-01', items: [] } };
  await clickRetry(secondRetry, 'second');
  await expect(secondEmpty).toHaveText('No item relies on a single supplier.');
  await expect(secondLine).toHaveCount(0);
  await expect(secondRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the terms: S-1's Show terms read, the 503 line, the Retry -----
  await termsSelect.selectOption('S-1');
  await termsShow.click();
  await expect.poll(() => ctrl.termsGets.length).toBe(1);
  expect(ctrl.termsGets).toEqual(['S-1']);
  await expect(termsLine).toHaveText(
    'Couldn\u2019t load the supplier terms: The database is unavailable.',
  );
  await expect(termsRetry).toHaveText('Retry');
  await expect(termsRetry).toHaveClass(/btn-secondary/);
  expect(pageErrors).toEqual([]);

  // --- the select moves on to S-2: no read goes out -------------------
  await termsSelect.selectOption('S-2');
  expect(ctrl.termsGets).toEqual(['S-1']);
  await expect(termsLine).toBeVisible();

  // --- a plain-text 500: the Retry re-reads the failed supplier, S-1 --
  ctrl.termsNext = PLAIN_500;
  await clickRetry(termsRetry, 'terms');
  expect(ctrl.termsGets).toEqual(['S-1', 'S-1']);
  await expect(termsLine).toHaveText(
    'Couldn\u2019t load the supplier terms: Request failed (500).',
  );
  await expect(termsSelect).toHaveValue('S-1');
  expect(pageErrors).toEqual([]);

  // --- a 200 that is not a list: the line without one -----------------
  ctrl.termsNext = { status: 200, json: {} };
  await clickRetry(termsRetry, 'terms');
  await expect(termsLine).toHaveText('Couldn\u2019t load the supplier terms.');
  expect(pageErrors).toEqual([]);

  // --- an empty list: every read was for S-1, the empty note ----------
  ctrl.termsNext = { status: 200, json: [] };
  await clickRetry(termsRetry, 'terms');
  expect(ctrl.termsGets).toEqual(['S-1', 'S-1', 'S-1', 'S-1']);
  await expect(termsEmpty).toHaveText('No ordering terms are stored for this supplier.');
  await expect(termsLine).toHaveCount(0);
  await expect(termsRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role ----------------
  // The screen's admin-only controls — the order-minimums save form
  // and the rows' Remove buttons — are absent while the screen still
  // renders.
  ctrl.riskAnswer = { status: 200, json: { as_of: '2026-12-01', suppliers: [] } };
  ctrl.secondAnswer = { status: 200, json: { as_of: '2026-12-01', items: [] } };
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/suppliers', 'user');

  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('[data-testid="suppliers-table"]')).toBeVisible();
  await expect(page.locator('tr.sp-row')).toHaveCount(2);
  await expect(riskEmpty).toHaveText('No supplier has receipts to rate yet.');
  await expect(secondEmpty).toHaveText('No item relies on a single supplier.');
  await expect(termsSelect).toHaveCount(1);
  await expect(page.locator('[data-testid="suppliers-minimum-form"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="suppliers-minimum-remove"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
