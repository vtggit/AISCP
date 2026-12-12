// Proving spec for AIERP issue #2080 — the spend panel's
// (app/js/aggregate-spend.js) failed-read lines: a failed read
// shows the "Couldn't load the spend" / "Couldn't load the
// suggestions" line Shared.loadErrorText writes, with the read's
// own message when there is one, and a malformed answer shows the
// bare line; the two Retry controls stay as they are.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs from
// app/tests/session.js (the auth routes it registers answer
// first): GET /api/aggregate/projection answers one site, S1, with
// one month, 2026-10; GET /api/aggregate/spend and
// GET /api/aggregate/deferrals each answer what the test sets next
// for them (both starting on a 503, "The database is
// unavailable."); GET /api/scenarios answers []; every other call
// answers 404, "Not Found". The projection, spend and deferrals
// reads are counted. The plain 500 is a 500 whose body is the
// plain text "Internal Server Error"; the malformed answer is 200,
// {"months": "nope"}; the over-budget spend has two months —
// 2026-10 under its budget, and 2026-11 over its budget of 6,000
// by 200 (over_budget: true); the deferrals answer covers 2026-11
// with one suggested candidate, ITEM-A at S1.
//
// Proves, signed in through bootAs as an admin at #/aggregate at
// 1440x900:
//   * the view opens, and one spend read goes out;
//     [data-testid="aggregate-spend-error-msg"] reads "Couldn't
//     load the spend: The database is unavailable.",
//     [data-testid="aggregate-spend-error"] has role="alert" and
//     [data-testid="aggregate-spend-retry"] reads "Retry"; no
//     deferrals read has gone out, and there is no
//     [data-testid="aggregate-deferrals"];
//   * with the spend set to the plain 500, the spend Retry reads
//     only the spend again, and the line reads "Couldn't load the
//     spend: Request failed (500).";
//   * with the spend set to the malformed answer, the spend Retry
//     reads only the spend again, and the line reads "Couldn't
//     load the spend.";
//   * with the spend set to the over-budget spend and the
//     deferrals still on the 503, the spend Retry reads the spend
//     and the deferrals once each, and nothing else: the spend
//     block shows its table, there is no spend line, and one
//     [data-testid="aggregate-over-budget"] shows;
//     [data-testid="aggregate-deferrals-error-msg"] reads
//     "Couldn't load the suggestions: The database is
//     unavailable.", [data-testid="aggregate-deferrals-error"] has
//     role="alert", and [data-testid="aggregate-deferrals-retry"]
//     reads "Retry suggestions";
//   * with the deferrals set to the plain 500, "Retry suggestions"
//     reads only the deferrals again: the line reads "Couldn't
//     load the suggestions: Request failed (500).", and the spend
//     table still shows;
//   * with the deferrals set to the malformed answer, "Retry
//     suggestions" reads only the deferrals again, and the line
//     reads "Couldn't load the suggestions.";
//   * with the deferrals set to the deferrals answer, "Retry
//     suggestions" reads only the deferrals again: one
//     [data-testid="aggregate-deferral-month"] shows, and there is
//     no deferrals line;
//   * the projection was read exactly once, and the page raises no
//     error.
//
// Every Retry click below is followed by a wait until the reads it
// sent have arrived, and "it reads nothing else" is checked after a
// 400 ms settle: only the named counts have grown, each by exactly
// one.
//
// The pass ends as a NON-ADMIN (role 'user') after a full reload:
// bootAs signs the user in through the same mocks, and the page
// still renders — the aggregate view with its site grid and spend
// block — with no admin-only control on it.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2080 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The reads' answers the test sets as it goes. The plain 500's body
// is plain text, not JSON: the read's message falls back to the
// status.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };
const PLAIN_500 = { status: 500, body: 'Internal Server Error' };
const MALFORMED = { status: 200, json: { months: 'nope' } };

// The lines the panel's error <p>s show, in the order the pass
// walks them.
const SPEND_DOWN_LINE = 'Couldn\u2019t load the spend: The database is unavailable.';
const SPEND_500_LINE = 'Couldn\u2019t load the spend: Request failed (500).';
const SPEND_MALFORMED_LINE = 'Couldn\u2019t load the spend.';
const DEFERRALS_DOWN_LINE = 'Couldn\u2019t load the suggestions: The database is unavailable.';
const DEFERRALS_500_LINE = 'Couldn\u2019t load the suggestions: Request failed (500).';
const DEFERRALS_MALFORMED_LINE = 'Couldn\u2019t load the suggestions.';

// The projection answer: one site, S1, with one month, 2026-10.
const PROJECTION = [
  {
    group: { dimension: 'site', code: 'S1' },
    buckets: [
      {
        month: '2026-10',
        projected_demand_units: 100,
        projected_supply_units: 0,
        projected_on_hand_units: 400,
        projected_shortfall: false,
        projected_demand_value: 500,
        projected_supply_value: 0,
      },
    ],
    item_sites_without_unit_cost: 0,
  },
];

// The over-budget spend: 2026-10 under its budget of 5,000, and
// 2026-11 over its budget of 6,000 by 200.
const SPEND_OVER = {
  status: 200,
  json: {
    months: [
      {
        month: '2026-10',
        committed_spend: 1200,
        planned_spend: 2300,
        total_spend: 3500,
        budget: 5000,
        remaining: 1500,
        over_budget: false,
      },
      {
        month: '2026-11',
        committed_spend: 200,
        planned_spend: 6000,
        total_spend: 6200,
        budget: 6000,
        remaining: -200,
        over_budget: true,
      },
    ],
    item_sites_without_unit_cost: 0,
  },
};

// The deferrals answer: the one over-budget month, 2026-11, with one
// suggested candidate, ITEM-A at S1.
const DEFERRALS_OK = {
  status: 200,
  json: {
    months: [
      {
        month: '2026-11',
        overrun: 200,
        suggested_value: 1250,
        uncovered: 0,
        next_month_over_after: false,
        candidates: [
          {
            item_code: 'ITEM-A',
            site_code: 'S1',
            quantity: 1200,
            value: 1250,
            cover_days_if_deferred: 23.9,
            suggested: true,
            would_stock_out: false,
          },
        ],
      },
    ],
  },
};

// One route answer for a read's next answer: the plain text body as
// text, the JSON as JSON.
function fulfillAnswer(route, answer) {
  if (typeof answer.body === 'string') {
    return route.fulfill({
      status: answer.status,
      contentType: 'text/plain',
      body: answer.body,
    });
  }
  return route.fulfill({ status: answer.status, json: answer.json });
}

test('issue2080 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  // --- setup: one handler answers every /api/* call ----------------
  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = {
    projectionGets: [],
    spendGets: [],
    deferralGets: [],
    spendAnswer: DB_DOWN,
    deferralsAnswer: DB_DOWN,
  };
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/aggregate/projection') {
      ctrl.projectionGets.push(url.search);
      return route.fulfill({ status: 200, json: PROJECTION });
    }
    if (url.pathname === '/api/aggregate/spend') {
      ctrl.spendGets.push(url.search);
      return fulfillAnswer(route, ctrl.spendAnswer);
    }
    if (url.pathname === '/api/aggregate/deferrals') {
      ctrl.deferralGets.push(url.search);
      return fulfillAnswer(route, ctrl.deferralsAnswer);
    }
    if (url.pathname === '/api/scenarios') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  await bootAs(page, '/#/aggregate', 'admin');

  const grid = page.locator('[data-testid="aggregate-grid"]');
  const spendBlock = page.locator('[data-testid="aggregate-spend"]');
  const spendTable = spendBlock.locator('table');
  const spendErrorMsg = page.locator('[data-testid="aggregate-spend-error-msg"]');
  const spendError = page.locator('[data-testid="aggregate-spend-error"]');
  const spendRetry = page.locator('[data-testid="aggregate-spend-retry"]');
  const overBudget = page.locator('[data-testid="aggregate-over-budget"]');
  const deferralsBlock = page.locator('[data-testid="aggregate-deferrals"]');
  const deferralsErrorMsg = page.locator('[data-testid="aggregate-deferrals-error-msg"]');
  const deferralsError = page.locator('[data-testid="aggregate-deferrals-error"]');
  const deferralsRetry = page.locator('[data-testid="aggregate-deferrals-retry"]');
  const deferralMonth = page.locator('[data-testid="aggregate-deferral-month"]');

  // --- the view opens, and one spend read goes out -----------------
  await expect(grid).toBeVisible();
  await expect.poll(() => ctrl.projectionGets.length).toBe(1);
  await expect.poll(() => ctrl.spendGets.length).toBe(1);
  await expect(spendErrorMsg).toHaveText(SPEND_DOWN_LINE);
  await expect(spendError).toHaveAttribute('role', 'alert');
  await expect(spendRetry).toHaveText('Retry');
  // No deferrals read has gone out, and the block is absent.
  expect(ctrl.deferralGets.length).toBe(0);
  await expect(deferralsBlock).toHaveCount(0);

  // --- the plain 500: the status line ------------------------------
  ctrl.spendAnswer = PLAIN_500;
  const beforeSpend500 = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await spendRetry.click();
  await expect.poll(() => ctrl.spendGets.length).toBe(beforeSpend500.spend + 1);
  await page.waitForTimeout(400);
  // It reads only the spend again.
  expect(ctrl.spendGets.length).toBe(beforeSpend500.spend + 1);
  expect(ctrl.deferralGets.length).toBe(beforeSpend500.deferrals);
  expect(ctrl.projectionGets.length).toBe(beforeSpend500.projection);
  await expect(spendErrorMsg).toHaveText(SPEND_500_LINE);

  // --- the malformed answer: the bare line -------------------------
  ctrl.spendAnswer = MALFORMED;
  const beforeSpendMalformed = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await spendRetry.click();
  await expect.poll(() => ctrl.spendGets.length).toBe(beforeSpendMalformed.spend + 1);
  await page.waitForTimeout(400);
  // It reads only the spend again.
  expect(ctrl.spendGets.length).toBe(beforeSpendMalformed.spend + 1);
  expect(ctrl.deferralGets.length).toBe(beforeSpendMalformed.deferrals);
  expect(ctrl.projectionGets.length).toBe(beforeSpendMalformed.projection);
  await expect(spendErrorMsg).toHaveText(SPEND_MALFORMED_LINE);

  // --- the over-budget spend: the table, the deferrals on the 503 --
  // The deferrals answer stays on the 503.
  ctrl.spendAnswer = SPEND_OVER;
  const beforeOver = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await spendRetry.click();
  await expect.poll(() => ctrl.spendGets.length).toBe(beforeOver.spend + 1);
  await expect.poll(() => ctrl.deferralGets.length).toBe(beforeOver.deferrals + 1);
  await page.waitForTimeout(400);
  // It reads the spend and the deferrals once each, and nothing
  // else.
  expect(ctrl.spendGets.length).toBe(beforeOver.spend + 1);
  expect(ctrl.deferralGets.length).toBe(beforeOver.deferrals + 1);
  expect(ctrl.projectionGets.length).toBe(beforeOver.projection);
  // The spend block shows its table, there is no spend line, and
  // one over-budget mark shows.
  await expect(spendTable).toBeVisible();
  await expect(spendErrorMsg).toHaveCount(0);
  await expect(overBudget).toHaveCount(1);
  // The deferrals' failed line, the alert, and the Retry.
  await expect(deferralsErrorMsg).toHaveText(DEFERRALS_DOWN_LINE);
  await expect(deferralsError).toHaveAttribute('role', 'alert');
  await expect(deferralsRetry).toHaveText('Retry suggestions');

  // --- the deferrals' plain 500: the status line -------------------
  ctrl.deferralsAnswer = PLAIN_500;
  const beforeDeferrals500 = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await deferralsRetry.click();
  await expect.poll(() => ctrl.deferralGets.length).toBe(beforeDeferrals500.deferrals + 1);
  await page.waitForTimeout(400);
  // It reads only the deferrals again.
  expect(ctrl.deferralGets.length).toBe(beforeDeferrals500.deferrals + 1);
  expect(ctrl.spendGets.length).toBe(beforeDeferrals500.spend);
  expect(ctrl.projectionGets.length).toBe(beforeDeferrals500.projection);
  await expect(deferralsErrorMsg).toHaveText(DEFERRALS_500_LINE);
  // The spend table still shows.
  await expect(spendTable).toBeVisible();

  // --- the deferrals' malformed answer: the bare line --------------
  ctrl.deferralsAnswer = MALFORMED;
  const beforeDeferralsMalformed = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await deferralsRetry.click();
  await expect.poll(() => ctrl.deferralGets.length).toBe(
    beforeDeferralsMalformed.deferrals + 1,
  );
  await page.waitForTimeout(400);
  // It reads only the deferrals again.
  expect(ctrl.deferralGets.length).toBe(beforeDeferralsMalformed.deferrals + 1);
  expect(ctrl.spendGets.length).toBe(beforeDeferralsMalformed.spend);
  expect(ctrl.projectionGets.length).toBe(beforeDeferralsMalformed.projection);
  await expect(deferralsErrorMsg).toHaveText(DEFERRALS_MALFORMED_LINE);

  // --- the deferrals answer: the month section ---------------------
  ctrl.deferralsAnswer = DEFERRALS_OK;
  const beforeDeferralsOk = {
    projection: ctrl.projectionGets.length,
    spend: ctrl.spendGets.length,
    deferrals: ctrl.deferralGets.length,
  };
  await deferralsRetry.click();
  await expect.poll(() => ctrl.deferralGets.length).toBe(beforeDeferralsOk.deferrals + 1);
  await page.waitForTimeout(400);
  // It reads only the deferrals again.
  expect(ctrl.deferralGets.length).toBe(beforeDeferralsOk.deferrals + 1);
  expect(ctrl.spendGets.length).toBe(beforeDeferralsOk.spend);
  expect(ctrl.projectionGets.length).toBe(beforeDeferralsOk.projection);
  // One over-budget month section shows, and there is no deferrals
  // line.
  await expect(deferralMonth).toHaveCount(1);
  await expect(deferralsErrorMsg).toHaveCount(0);

  // The projection was read exactly once, and the page raises no
  // error.
  expect(ctrl.projectionGets.length).toBe(1);
  expect(pageErrors).toEqual([]);

  // --- viewer pass: NON-ADMIN, full reload -------------------------
  // The admin's dev token is dropped, so the reload really starts
  // from the sign-in card; bootAs signs the user-role user in
  // through the same mocks.
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  await page.reload();
  await bootAs(page, '/#/aggregate', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  // The page still renders: the shell, the aggregate view with its
  // site grid and its spend block ...
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#view-aggregate')).toBeVisible();
  await expect(grid).toBeVisible();
  await expect(spendBlock).toBeVisible();
  // ... and the admin-only controls are absent.
  await expect(page.locator('[data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
