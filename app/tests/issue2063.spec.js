// Proving spec for AIERP issue #2063 — the failed-fetch state of
// the S&OP review screen (#/sop) and the Across ERPs screen
// (#/across). A failed review read — or an answer that is not an
// object — replaces the figures with the load-error block: the
// .sop-error div with role="alert" holding the shared line that
// Shared.loadErrorText writes, [data-testid="sop-error"] —
// "Couldn't load the S&OP review", with the read's own message
// when there is one — and a Retry button
// ([data-testid="sop-retry"]) that re-reads the review on its own;
// the toolbar's Refresh ([data-testid="sop-refresh"]) still re-reads
// it. A failed comparison read — or an answer that is not a rows
// object — shows the same for the comparison: the .across-error div
// with role="alert" holding [data-testid="across-error"] —
// "Couldn't load the comparison", with the read's own message when
// there is one — and its "Retry" button ([data-testid="across-retry"],
// class btn-secondary), which re-reads the list on its own.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/sop/review, whatever its query, and
// GET /api/cross-erp/items each answer what the pass sets next and
// are counted (a 503 with detail "The database is unavailable." at
// first); every other call answers 404 {"detail": "Not Found"}.
// The review answer is review_month 2026-11, as_of 2026-11-02, no
// sign-off and one month (2026-11); the empty comparison is
// {"as_of": "2026-11-02", "rows": []}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/sop at 1440x900, and records every
// page error: it reads the failed review line from the first read,
// then steers the review read — clicking, and waiting for the new
// read, at each stop — to a 500 whose body is the plain text
// "Internal Server Error" (Retry), to a 200 answering [] (Retry)
// and back to the review answer (Retry); the toolbar's Refresh then
// re-reads the 503. It crosses to the Across ERPs screen and
// steers the comparison read the same way: the 503 line, the
// plain-text 500 (Retry) and the empty comparison (Retry), which
// shows "No items are matched across ERPs yet." with the line
// gone. It ends as a NON-ADMIN (role 'user') after a full reload
// with the session wiped: bootAs signs that user in, the screen
// still renders, and the admin-only sign-off control is absent.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2063 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first read of each list: a 503 whose detail carries its own
// full stop, which the API layer hands to the line as its message.
const FIRST_503 = {
  status: 503,
  json: { detail: 'The database is unavailable.' },
};

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// The review read's answer: one month, 2026-11, no sign-off.
const REVIEW_ANSWER = {
  review_month: '2026-11',
  as_of: '2026-11-02',
  latest_signoff: null,
  months: [
    {
      month: '2026-11',
      demand_units: 214900,
      demand_value: 3036650,
      supply_units: 176000,
      supply_value: 2522000,
      planned_receipts_units: 39500,
      planned_receipts_value: 571150,
      projected_on_hand_units: 8900,
      planned_on_hand_units: 48400,
      sites_short_as_is: [],
      sites_short_planned: [],
      committed_spend: 3980000,
      planned_spend: 701500,
      total_spend: 4681500,
      budget: null,
      remaining: null,
      over_budget: false,
    },
  ],
};

// The comparison read's empty answer: no rows at all.
const EMPTY_COMPARISON = { as_of: '2026-11-02', rows: [] };

const LINES = {
  review503: 'Couldn\u2019t load the S&OP review: The database is unavailable.',
  reviewPlain500: 'Couldn\u2019t load the S&OP review: Request failed (500).',
  reviewNotObject: 'Couldn\u2019t load the S&OP review.',
  across503: 'Couldn\u2019t load the comparison: The database is unavailable.',
  acrossPlain500: 'Couldn\u2019t load the comparison: Request failed (500).',
};

test('issue2063 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const answers = {
    review: { ...FIRST_503 },
    items: { ...FIRST_503 },
  };
  const reads = { review: 0, items: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/sop/review') {
      reads.review += 1;
      return route.fulfill(answers.review);
    }
    if (request.method() === 'GET' && url.pathname === '/api/cross-erp/items') {
      reads.items += 1;
      return route.fulfill(answers.items);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/sop', 'admin');
  await expect(page.locator('#view-sop')).toBeVisible();

  const sopLine = page.locator('[data-testid="sop-error"]');
  const sopAlert = page.locator('#sop-root .sop-error[role="alert"]');
  const sopRetry = page.locator('[data-testid="sop-retry"]');
  const sopRefresh = page.locator('[data-testid="sop-refresh"]');
  const sopMonths = page.locator('[data-testid="sop-months"]');
  const acrossLine = page.locator('[data-testid="across-error"]');
  const acrossAlert = page.locator('#across-root .across-error[role="alert"]');
  const acrossRetry = page.locator('[data-testid="across-retry"]');
  const acrossEmpty = page.locator('[data-testid="across-empty"]');

  /* ------------- the first review read failed: the 503 block --------- */
  await expect.poll(() => reads.review).toBe(1);
  await expect(sopLine).toHaveText(LINES.review503);
  // The line sits in the .sop-error alert block, which also holds
  // the Retry button.
  await expect(sopAlert).toHaveCount(1);
  await expect(sopAlert.locator('[data-testid="sop-error"]')).toHaveText(
    LINES.review503,
  );
  await expect(sopAlert.locator('[data-testid="sop-retry"]')).toHaveText(
    'Retry',
  );

  /* ------------------- Retry: the plain-text 500 --------------------- */
  answers.review = { ...PLAIN_500 };
  let readsBefore = reads.review;
  await sopRetry.click();
  await expect.poll(() => reads.review).toBe(readsBefore + 1);
  await expect(sopLine).toHaveText(LINES.reviewPlain500);
  await expect(sopAlert).toHaveCount(1);
  await expect(sopRetry).toHaveCount(1);

  /* ---------------- Retry: the 200 that is not an object ------------- */
  answers.review = { status: 200, json: [] };
  readsBefore = reads.review;
  await sopRetry.click();
  await expect.poll(() => reads.review).toBe(readsBefore + 1);
  await expect(sopLine).toHaveText(LINES.reviewNotObject);
  await expect(sopRetry).toHaveCount(1);

  /* ----------------- Retry: the review answer loads ------------------ */
  answers.review = { status: 200, json: REVIEW_ANSWER };
  readsBefore = reads.review;
  await sopRetry.click();
  await expect.poll(() => reads.review).toBe(readsBefore + 1);
  await expect(sopMonths).toBeVisible();
  await expect(sopLine).toHaveCount(0);
  await expect(sopRetry).toHaveCount(0);

  /* ------------------- Refresh: the 503 again ------------------------ */
  answers.review = { ...FIRST_503 };
  readsBefore = reads.review;
  await sopRefresh.click();
  await expect.poll(() => reads.review).toBe(readsBefore + 1);
  await expect(sopLine).toHaveText(LINES.review503);
  expect(pageErrors).toEqual([]);

  /* --------------- the Across ERPs screen: the 503 ------------------- */
  await page.click('.nav-btn[data-view="across"]');
  await expect.poll(() => reads.items).toBe(1);
  await expect(acrossLine).toHaveText(LINES.across503);
  // The line sits in the .across-error alert block.
  await expect(acrossAlert).toHaveCount(1);
  await expect(acrossAlert.locator('[data-testid="across-error"]')).toHaveText(
    LINES.across503,
  );
  // The Retry button reads "Retry", with the btn-secondary class.
  await expect(acrossRetry).toHaveText('Retry');
  await expect(acrossRetry).toHaveClass(/btn-secondary/);

  /* ------------------- Retry: the plain-text 500 --------------------- */
  answers.items = { ...PLAIN_500 };
  let itemsBefore = reads.items;
  await acrossRetry.click();
  await expect.poll(() => reads.items).toBe(itemsBefore + 1);
  await expect(acrossLine).toHaveText(LINES.acrossPlain500);
  await expect(acrossAlert).toHaveCount(1);
  await expect(acrossRetry).toHaveCount(1);

  /* ------------------ Retry: the empty comparison -------------------- */
  answers.items = { status: 200, json: EMPTY_COMPARISON };
  itemsBefore = reads.items;
  await acrossRetry.click();
  await expect.poll(() => reads.items).toBe(itemsBefore + 1);
  await expect(acrossEmpty.locator('.across-empty-text')).toHaveText(
    'No items are matched across ERPs yet.',
  );
  await expect(acrossLine).toHaveCount(0);
  await expect(acrossRetry).toHaveCount(0);

  /* ------------- non-admin pass: reload, sign in as 'user' ----------- */
  // The review read answers the review again, and the session is
  // wiped so the full reload starts signed out: bootAs signs the
  // non-admin in, the screen still renders, and the admin-only
  // sign-off control is absent while it does.
  answers.review = { status: 200, json: REVIEW_ANSWER };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/sop', 'user');
  await expect.poll(() => reads.review).toBe(6);
  await expect(page.locator('[data-testid="sop-status"]')).toBeVisible();
  await expect(sopMonths).toBeVisible();
  await expect(page.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
