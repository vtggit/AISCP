// Proving spec for AIERP issue #2064 — the failed-fetch state of
// the Order plan screen (#/orders) and the Expedite screen
// (#/expedite). A failed plan read — or an answer the screen's
// answerValid refuses — replaces the plan with the load-error block:
// the div with role="alert" holding
// [data-testid="orders-error"], the "Couldn't load the order plan"
// line Shared.loadErrorText writes — with the read's own message
// when there is one — and a Retry button
// ([data-testid="orders-retry"]) that re-reads the plan on its own.
// The same for the expedite read: the div with role="alert" holding
// [data-testid="expedite-error"], the "Couldn't load the expedite
// list" line, with the read's own message when there is one, and its
// Retry button ([data-testid="expedite-retry"]).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/supply-plan, whatever its query, and
// GET /api/expedite each answer what the pass sets next and are
// counted (a 503 with detail "The database is unavailable." at
// first); every other call answers 404 {"detail": "Not Found"}. The
// empty plan is as_of 2026-10-30, horizon 7, no suppliers; the
// empty list is as_of 2026-10-24, no lines and nothing stale
// excluded.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/orders at 1440x900, and records every
// page error: it reads the failed plan line from the first read,
// then steers the plan read — clicking Retry, and waiting for the
// new read, at each stop — to a 500 whose body is the plain text
// "Internal Server Error", to a 200 answering
// {"suppliers": "none"} and to the empty plan, which shows
// "Nothing to order in the next 7 days." with the line gone. It
// crosses to the Expedite screen and steers the list read the same
// way: the 503 line, a 422 with detail "as_of must not be after
// today", the plain-text 500, a 200 answering {"lines": "none"} and
// the empty list, which shows the empty state "Nothing to chase
// today" with the line gone. It ends as a NON-ADMIN (role 'user')
// after a full reload with the session wiped: bootAs signs that
// user in, the screen still renders a one-line plan from the one
// Acumatica supplier, and the admin-only Release control is absent
// while it does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2064 freeform"): the merge gate builds its junit nodeids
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

// The plan read's empty answer: nothing to order in the horizon.
const EMPTY_PLAN = {
  as_of: '2026-10-30',
  horizon_days: 7,
  line_count: 0,
  total_value: 0,
  suppliers: [],
};

// The expedite read's empty answer: nothing to chase today.
const EMPTY_LIST = {
  as_of: '2026-10-24',
  lines: [],
  stale_excluded: 0,
};

// The viewer pass's plan: one line, one Acumatica supplier — the
// plan an admin would get the Release control for.
const VIEWER_PLAN = {
  as_of: '2026-10-30',
  horizon_days: 7,
  line_count: 1,
  total_value: 120,
  suppliers: [
    {
      supplier_code: 'SUP-A',
      source_system: 'acumatica',
      vendor_code: 'V-100',
      name: 'Acme Fasteners',
      line_count: 1,
      total_value: 120,
      lines: [
        {
          item_code: 'ITM-1',
          site_code: 'S1',
          due_in_days: 2,
          order_by: '2026-11-02',
          arrives_on: '2026-11-05',
          quantity: 12,
          adjustments: [],
          short_of_need: false,
          value: 120,
          arithmetic: 'need 12, on hand 0',
        },
      ],
    },
  ],
};

// The line the shared helper writes at each stop: the 503's detail
// and the 422's detail as they are, the plain-text 500's API layer
// message, and none at all where the 200's answer is refused.
const LINES = {
  plan503: 'Couldn\u2019t load the order plan: The database is unavailable.',
  planPlain500: 'Couldn\u2019t load the order plan: Request failed (500).',
  planRefused: 'Couldn\u2019t load the order plan.',
  list503: 'Couldn\u2019t load the expedite list: The database is unavailable.',
  list422: 'Couldn\u2019t load the expedite list: as_of must not be after today.',
  listPlain500: 'Couldn\u2019t load the expedite list: Request failed (500).',
  listRefused: 'Couldn\u2019t load the expedite list.',
};

test('issue2064 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const answers = {
    plan: { ...FIRST_503 },
    list: { ...FIRST_503 },
  };
  const reads = { plan: 0, list: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/supply-plan') {
      reads.plan += 1;
      return route.fulfill(answers.plan);
    }
    if (request.method() === 'GET' && url.pathname === '/api/expedite') {
      reads.list += 1;
      return route.fulfill(answers.list);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/orders', 'admin');
  await expect(page.locator('#view-orders')).toBeVisible();

  const planLine = page.locator('[data-testid="orders-error-msg"]');
  const planAlert = page.locator('[data-testid="orders-error"][role="alert"]');
  const planRetry = page.locator('[data-testid="orders-retry"]');
  const planEmpty = page.locator('[data-testid="orders-empty"]');
  const listLine = page.locator('[data-testid="expedite-error-msg"]');
  const listAlert = page.locator('[data-testid="expedite-error"][role="alert"]');
  const listRetry = page.locator('[data-testid="expedite-retry"]');
  const listEmpty = page.locator('[data-testid="expedite-empty"]');

  /* ------------- the first plan read failed: the 503 ---------------- */
  await expect.poll(() => reads.plan).toBe(1);
  await expect(planLine).toHaveText(LINES.plan503);
  // The line sits in the role="alert" error block, which also holds
  // the Retry button.
  await expect(planAlert).toHaveCount(1);
  await expect(planAlert.locator('[data-testid="orders-error-msg"]')).toHaveText(
    LINES.plan503,
  );
  await expect(planAlert.locator('[data-testid="orders-retry"]')).toHaveText(
    'Retry',
  );

  /* ------------------- Retry: the plain-text 500 --------------------- */
  answers.plan = { ...PLAIN_500 };
  let planBefore = reads.plan;
  await planRetry.click();
  await expect.poll(() => reads.plan).toBe(planBefore + 1);
  await expect(planLine).toHaveText(LINES.planPlain500);
  await expect(planAlert).toHaveCount(1);
  await expect(planRetry).toHaveCount(1);

  /* ------------------ Retry: the 200 that is refused ----------------- */
  answers.plan = { status: 200, json: { suppliers: 'none' } };
  planBefore = reads.plan;
  await planRetry.click();
  await expect.poll(() => reads.plan).toBe(planBefore + 1);
  await expect(planLine).toHaveText(LINES.planRefused);
  await expect(planRetry).toHaveCount(1);

  /* ------------------ Retry: the empty plan loads -------------------- */
  answers.plan = { status: 200, json: EMPTY_PLAN };
  planBefore = reads.plan;
  await planRetry.click();
  await expect.poll(() => reads.plan).toBe(planBefore + 1);
  await expect(planEmpty).toHaveText('Nothing to order in the next 7 days.');
  await expect(planLine).toHaveCount(0);
  await expect(planRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* --------------- the Expedite screen: the 503 ---------------------- */
  await page.click('.nav-btn[data-view="expedite"]');
  await expect.poll(() => reads.list).toBe(1);
  await expect(listLine).toHaveText(LINES.list503);
  // The line sits in the role="alert" error block, which also holds
  // the Retry button.
  await expect(listAlert).toHaveCount(1);
  await expect(listAlert.locator('[data-testid="expedite-error-msg"]')).toHaveText(
    LINES.list503,
  );
  await expect(listAlert.locator('[data-testid="expedite-retry"]')).toHaveText(
    'Retry',
  );

  /* ------------------ Retry: the 422 and its detail ------------------ */
  answers.list = { status: 422, json: { detail: 'as_of must not be after today' } };
  let listBefore = reads.list;
  await listRetry.click();
  await expect.poll(() => reads.list).toBe(listBefore + 1);
  await expect(listLine).toHaveText(LINES.list422);
  await expect(listAlert).toHaveCount(1);
  await expect(listRetry).toHaveCount(1);

  /* ------------------- Retry: the plain-text 500 --------------------- */
  answers.list = { ...PLAIN_500 };
  listBefore = reads.list;
  await listRetry.click();
  await expect.poll(() => reads.list).toBe(listBefore + 1);
  await expect(listLine).toHaveText(LINES.listPlain500);
  await expect(listRetry).toHaveCount(1);

  /* ------------------ Retry: the 200 that is refused ----------------- */
  answers.list = { status: 200, json: { lines: 'none' } };
  listBefore = reads.list;
  await listRetry.click();
  await expect.poll(() => reads.list).toBe(listBefore + 1);
  await expect(listLine).toHaveText(LINES.listRefused);
  await expect(listRetry).toHaveCount(1);

  /* ----------------- Retry: the empty list loads --------------------- */
  answers.list = { status: 200, json: EMPTY_LIST };
  listBefore = reads.list;
  await listRetry.click();
  await expect.poll(() => reads.list).toBe(listBefore + 1);
  await expect(listEmpty.locator('.empty-state-title')).toHaveText(
    'Nothing to chase today',
  );
  await expect(listLine).toHaveCount(0);
  await expect(listRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' ----------- */
  // The plan read answers the Acumatica plan — the plan an admin
  // would get the Release control for. The session is wiped so the
  // full reload starts signed out: bootAs signs the non-admin in,
  // the screen still renders, and the admin-only Release control is
  // absent while it does.
  answers.plan = { status: 200, json: VIEWER_PLAN };
  const planGetsBeforeViewer = reads.plan;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/orders', 'user');
  await expect.poll(() => reads.plan).toBe(planGetsBeforeViewer + 1);
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(
    page.locator('#orders-root [data-testid="orders-supplier"] h2'),
  ).toHaveText('Acme Fasteners');
  await expect(page.locator('[data-testid="orders-release"]')).toHaveCount(0);
  await expect(page.locator('#orders-root [data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
