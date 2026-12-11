// Proving spec for AIERP issue #2074 — the S&OP review screen's
// (#/sop) Scenarios and Demand signals sections: their failed
// reads.
//
// A failed read — whatever its status — or a malformed answer (for
// the comparison anything but an object, for the signals anything
// but a list) shows the "Couldn't load ..." line Shared.loadErrorText
// (app/js/shared.js) writes from the read's own message when there
// is one — "Couldn't load the scenario comparison" for the
// comparison, "Couldn't load the demand signals" for the signals —
// in [data-testid="sop-scenarios-error"] or
// [data-testid="sop-signals-error"] with role="alert", and right
// after the line a Retry button
// ([data-testid="sop-scenarios-retry"] /
// [data-testid="sop-signals-retry"]) that sends that section's read
// again and nothing else.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/sop/review, whatever its
// query, answers a review of three months, 2026-11 to 2027-01, as of
// 2026-11-02, review month 2026-11, horizon 3 — every field its
// schema requires, no forecast comparison and no sign-off — and is
// counted; GET /api/sop/scenarios and GET /api/demand-signals,
// whatever their query, each answer what the pass sets next for
// them, and are counted; both start with a 503
// "The database is unavailable."; every other call answers 404
// {"detail": "Not Found"}. Each Retry click waits for the new read
// of that Retry's section, settles 400 ms, then proves the clicked
// section's count grew by exactly one and the other section's and
// the review's counts did not change.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/sop at 1440x900, and records every page
// error: with the month table showing, neither section has been
// read; Compare saved scenarios sends one comparison read, whose
// 503 shows the line with role="alert" and its Retry; the
// comparison's Retry steers it to a plain-text 500
// ("Request failed (500)."), to a 200 [] (the line without a
// message) and to the no-scenarios comparison — as of 2026-11-02,
// horizon 3, scenarios_total 0, an empty scenarios list and the
// plan's own figures (demand value 9,109,950, total spend
// 14,044,500, no month over budget or short) — which shows "No
// saved scenarios yet." with the line and its Retry gone; Show
// demand signals sends one signals read, whose 503 shows the line
// and its Retry; the signals' Retry steers it to the plain-text
// 500, to a 200 {"rows": []} (the line without a message) and to a
// 200 [] ("No demand signals.", the line and its Retry gone); the
// 503 set for the signals again, Refresh demand signals sends a
// fifth signals read, the line and its Retry are back and "No
// demand signals." still shows; the 503 set for the comparison
// again, Refresh the comparison sends a fifth comparison read, its
// line and its Retry are back and "No saved scenarios yet." still
// shows; and the page raises no error.
//
// It ends as a NON-ADMIN (role 'user') after a full reload with the
// session wiped: bootAs signs that user in, the screen still
// renders, and the admin-only sign-off control is absent while it
// does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2074 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass steers two sections' failed reads in one test;
// give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first answer of each section: a 503 whose detail carries its
// own full stop, which the API layer hands to the line as its
// message.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// One horizon month of the review answer: the unflagged default.
function sopMonth(month) {
  return {
    month: month,
    demand_units: 214900,
    demand_value: 3036650,
    signal_units: 214900,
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
  };
}

// The GET /api/sop/review answer: three months, 2026-11 to 2027-01,
// as of 2026-11-02, review month 2026-11, horizon 3 — every field
// the schema requires, no forecast comparison and no sign-off. A
// fresh copy per call.
function reviewAnswer() {
  return {
    as_of: '2026-11-02',
    review_month: '2026-11',
    horizon_months: 3,
    months: [sopMonth('2026-11'), sopMonth('2026-12'), sopMonth('2027-01')],
    forecast: {
      as_of: '2026-11-02',
      compared_buckets: 0,
      wape: null,
      bias: null,
      effective_wape: null,
      effective_bias: null,
      value_added: null,
      overridden_buckets: 0,
      next_month_wape: null,
      next_month_bias: null,
    },
    item_sites_without_unit_cost: 0,
    latest_signoff: null,
    since_signoff: null,
    signoff_proposal: null,
  };
}

// The no-scenarios comparison: as of 2026-11-02, horizon 3,
// scenarios_total 0, an empty scenarios list and the plan's own
// figures — the three months' demand value and total spend summed,
// no month over budget or short.
const COMPARISON_EMPTY = {
  status: 200,
  json: {
    as_of: '2026-11-02',
    horizon_months: 3,
    scenarios_total: 0,
    baseline: {
      demand_value: 9109950,
      total_spend: 14044500,
      months_over_budget: 0,
      months_short_planned: 0,
    },
    scenarios: [],
  },
};

test('issue2074 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes, which answer the sign-in before it: the
  // review (counted), and the two sections' reads, each answering
  // what the pass sets next for it (counted). Everything else
  // answers 404.
  const ctrl = {
    scenAnswer: { ...DB_DOWN },
    signalsAnswer: { ...DB_DOWN },
    scenGets: 0,
    signalsGets: 0,
    reviewGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/sop/review') {
      ctrl.reviewGets += 1;
      return route.fulfill({ status: 200, json: reviewAnswer() });
    }
    if (url.pathname === '/api/sop/scenarios') {
      ctrl.scenGets += 1;
      return route.fulfill(ctrl.scenAnswer);
    }
    if (url.pathname === '/api/demand-signals') {
      ctrl.signalsGets += 1;
      return route.fulfill(ctrl.signalsAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/sop', 'admin');

  const monthTable = page.locator('[data-testid="sop-table"]');
  const scenShow = page.locator('[data-testid="sop-scenarios-show"]');
  const scenError = page.locator('[data-testid="sop-scenarios-error"]');
  const scenRetry = page.locator('[data-testid="sop-scenarios-retry"]');
  const scenEmpty = page.locator('[data-testid="sop-scenarios-empty"]');
  const sigShow = page.locator('[data-testid="sop-signals-show"]');
  const sigError = page.locator('[data-testid="sop-signals-error"]');
  const sigRetry = page.locator('[data-testid="sop-signals-retry"]');
  const sigEmpty = page.locator('[data-testid="sop-signals-empty"]');
  const signoffOpen = page.locator('[data-testid="sop-signoff-open"]');

  // A Retry click: wait until the new read of that Retry's section
  // has arrived, then settle 400 ms and prove the click read nothing
  // else — the clicked section's count grew by exactly one, the
  // other section's and the review's counts did not change.
  async function clickRetry(retryLocator, section) {
    const before = {
      scen: ctrl.scenGets,
      signals: ctrl.signalsGets,
      review: ctrl.reviewGets,
    };
    await retryLocator.click();
    await expect.poll(() => ctrl[section + 'Gets']).toBe(before[section] + 1);
    await page.waitForTimeout(400);
    expect(ctrl.scenGets).toBe(section === 'scen' ? before.scen + 1 : before.scen);
    expect(ctrl.signalsGets).toBe(section === 'signals' ? before.signals + 1 : before.signals);
    expect(ctrl.reviewGets).toBe(before.review);
  }

  // --- the month table shows; neither section has been read --------
  await expect(monthTable).toBeVisible();
  expect(ctrl.reviewGets).toBe(1);
  expect(ctrl.scenGets).toBe(0);
  expect(ctrl.signalsGets).toBe(0);

  // --- the comparison: the 503 line, role="alert", the Retry -------
  await scenShow.click();
  await expect.poll(() => ctrl.scenGets).toBe(1);
  await expect(scenError).toHaveText(
    'Couldn\u2019t load the scenario comparison: The database is unavailable.',
  );
  await expect(scenError).toHaveAttribute('role', 'alert');
  await expect(scenRetry).toHaveText('Retry');
  await expect(scenRetry).toHaveAttribute('type', 'button');
  await expect(scenRetry).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the line with the status ------------------
  ctrl.scenAnswer = { ...PLAIN_500 };
  await clickRetry(scenRetry, 'scen');
  await expect(scenError).toHaveText(
    'Couldn\u2019t load the scenario comparison: Request failed (500).',
  );

  // --- a 200 that is not a comparison: the line without one --------
  ctrl.scenAnswer = { status: 200, json: [] };
  await clickRetry(scenRetry, 'scen');
  await expect(scenError).toHaveText('Couldn\u2019t load the scenario comparison.');

  // --- the no-scenarios comparison: the empty note, the line gone --
  ctrl.scenAnswer = { ...COMPARISON_EMPTY };
  await clickRetry(scenRetry, 'scen');
  await expect(scenEmpty).toContainText('No saved scenarios yet.');
  await expect(scenError).toHaveCount(0);
  await expect(scenRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the signals: the 503 line, role="alert", the Retry ----------
  await sigShow.click();
  await expect.poll(() => ctrl.signalsGets).toBe(1);
  await expect(sigError).toHaveText(
    'Couldn\u2019t load the demand signals: The database is unavailable.',
  );
  await expect(sigError).toHaveAttribute('role', 'alert');
  await expect(sigRetry).toHaveText('Retry');
  await expect(sigRetry).toHaveAttribute('type', 'button');
  await expect(sigRetry).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the line with the status ------------------
  ctrl.signalsAnswer = { ...PLAIN_500 };
  await clickRetry(sigRetry, 'signals');
  await expect(sigError).toHaveText(
    'Couldn\u2019t load the demand signals: Request failed (500).',
  );

  // --- a 200 that is not a list: the line without one --------------
  ctrl.signalsAnswer = { status: 200, json: { rows: [] } };
  await clickRetry(sigRetry, 'signals');
  await expect(sigError).toHaveText('Couldn\u2019t load the demand signals.');

  // --- an empty list: the empty note, the line and its Retry gone --
  ctrl.signalsAnswer = { status: 200, json: [] };
  await clickRetry(sigRetry, 'signals');
  await expect(sigEmpty).toHaveText('No demand signals.');
  await expect(sigError).toHaveCount(0);
  await expect(sigRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the 503 again: Refresh re-reads; the line and its Retry back
  ctrl.signalsAnswer = { ...DB_DOWN };
  await expect(sigShow).toHaveText('Refresh demand signals');
  await sigShow.click();
  await expect.poll(() => ctrl.signalsGets).toBe(5);
  await expect(sigError).toHaveText(
    'Couldn\u2019t load the demand signals: The database is unavailable.',
  );
  await expect(sigRetry).toHaveCount(1);
  await expect(sigEmpty).toHaveText('No demand signals.');

  // --- the 503 again: Refresh re-reads; the line and its Retry back
  ctrl.scenAnswer = { ...DB_DOWN };
  await expect(scenShow).toHaveText('Refresh the comparison');
  await scenShow.click();
  await expect.poll(() => ctrl.scenGets).toBe(5);
  await expect(scenError).toHaveText(
    'Couldn\u2019t load the scenario comparison: The database is unavailable.',
  );
  await expect(scenRetry).toHaveCount(1);
  await expect(scenEmpty).toContainText('No saved scenarios yet.');
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role --------------
  // The session is wiped, so the reload starts signed out: bootAs
  // signs the non-admin in, the screen still renders, and the
  // admin-only sign-off control is absent while it does.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/sop', 'user');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(monthTable).toBeVisible();
  await expect(signoffOpen).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
