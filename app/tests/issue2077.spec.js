// Proving spec for AIERP issue #2077 — the Sign-offs section's
// failed reads (#/sop, app/js/sop-history.js): a failed sign-offs
// list read and a failed frozen-figures read show the "Couldn't
// load" line Shared.loadErrorText writes, with the server-provided
// error message after the colon (or none), and a Retry button right
// after the line that reads the list, or the row's figures, again;
// the server's error text is plain text in the line, never markup.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): GET
// /api/sop/review answers a review of three months, 2026-11 to
// 2027-01 (as of 2026-11-02, review month 2026-11, horizon 3), with
// every field its schema requires, no forecast comparison and no
// sign-off, and counts its reads; GET /api/sop/signoffs (whatever
// its query) answers what the test sets next for it and counts its
// reads; GET /api/sop/signoffs/{id}, for a numeric id only, does the
// same and records each read's id — the view's own GET
// /api/sop/signoffs/proposals is not one of these reads. Both start
// with 503 {"detail": "The database is unavailable."}, and every
// other call answers 404. The two sign-offs, newest first: id 7,
// month 2026-10, no note, actor "pat" ("Pat Admin"), created
// 2026-10-02T15:04:05Z; id 5, month 2026-09, note "Holiday build",
// actor "kim" ("Kim Planner"), created 2026-09-03T09:30:00Z. The
// sign-in goes through bootAs in app/tests/session.js, as an admin,
// on #/sop at 1440x900, and every page error is recorded.
//
// Proves:
//   * the review's month table shows, with the three months 2026-11
//     to 2027-01, and no sign-offs read has gone out;
//   * Show sign-offs sends one list read, and the failed read shows
//     "Couldn't load the sign-offs: The database is unavailable."
//     with role="alert" in [data-testid="sop-history-error"], with
//     the Retry button — "Retry", type="button", class
//     btn-secondary — right after it;
//   * a plain-text 500 for the list reads "Couldn't load the
//     sign-offs: Request failed (500).", a 200 {"rows": []} reads
//     "Couldn't load the sign-offs.", and each Retry reads nothing
//     but its own list read again;
//   * a 200 list of the two sign-offs shows the table's two rows,
//     and the line and its Retry are gone;
//   * View figures on the second row reads sign-off 5 once and
//     shows the block headed "Figures as signed on 2026-09-03 by
//     Kim Planner", whose failed read shows "Couldn't load these
//     figures: The database is unavailable." with role="alert" in
//     [data-testid="sop-history-figures-error"], with its own Retry
//     button right after it;
//   * the figures' Retry: a plain-text 500 reads "Couldn't load
//     these figures: Request failed (500)." for sign-off 5 again, a
//     200 sign-off 5 whose figures is null reads "Couldn't load
//     these figures.", and a 200 sign-off 5 whose figures are the
//     same review shows [data-testid="sop-history-figures-table"]
//     with the line and its Retry gone — all four figures reads for
//     sign-off 5, each Retry reading nothing else;
//   * the 503 set for the list again, Refresh sign-offs sends a
//     fifth list read, the line and its Retry are back, and the
//     server's error text in the line is plain text: a 503 whose
//     detail is markup reads the tags out as text, with no element
//     child in the line;
//   * the viewer pass: after the admin pass, a full reload signs
//     the page in through bootAs as a NON-ADMIN (role 'user'): the
//     screen renders for the viewer, the section shows in its first
//     state, no admin-only control of any kind is on it and no
//     sign-offs read has gone out since the reload.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2077 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(60000);

// One horizon month of the review answer: every field the schema
// requires, unflagged.
function sopMonth(month) {
  return {
    month: month,
    demand_units: 214900,
    demand_value: 3036650,
    signal_units: 42100,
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
    budget: 5000000,
    remaining: 318500,
    over_budget: false,
  };
}

// The review answer: three months, 2026-11 to 2027-01, as of
// 2026-11-02, no forecast comparison and no sign-off. A fresh copy
// per call.
function reviewAnswer() {
  return {
    as_of: '2026-11-02',
    review_month: '2026-11',
    horizon_months: 3,
    months: [sopMonth('2026-11'), sopMonth('2026-12'), sopMonth('2027-01')],
    forecast: null,
    item_sites_without_unit_cost: 0,
    latest_signoff: null,
    since_signoff: null,
    signoff_proposal: null,
  };
}

// The two sign-offs, newest first. A fresh copy per call.
function signoffRows() {
  return [
    {
      id: 7,
      month: '2026-10',
      note: null,
      actor: 'pat',
      actor_name: 'Pat Admin',
      created_at: '2026-10-02T15:04:05Z',
    },
    {
      id: 5,
      month: '2026-09',
      note: 'Holiday build',
      actor: 'kim',
      actor_name: 'Kim Planner',
      created_at: '2026-09-03T09:30:00Z',
    },
  ];
}

// Mock every /api/* call with one handler, registered before
// bootAs's auth routes so the two auth paths answer their own way:
// the review, the stored sign-offs list and one stored sign-off's
// figures, each counted (the figures' read recording its id), each
// answering what the test sets next for it; everything else — the
// view's own signoffs-proposals read among them — a 404.
async function mockSopApi(page) {
  const api = {
    reviewGets: [],
    listGets: [],
    figuresGets: [],
    listAnswer: { status: 503, json: { detail: 'The database is unavailable.' } },
    detailAnswer: { status: 503, json: { detail: 'The database is unavailable.' } },
  };
  const deepCopy = (value) => JSON.parse(JSON.stringify(value));
  const answer = (route, given) => {
    if (given.body !== undefined) {
      return route.fulfill({ status: given.status, contentType: 'text/plain', body: given.body });
    }
    return route.fulfill({ status: given.status, json: deepCopy(given.json) });
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname === '/api/sop/review') {
      api.reviewGets.push(url.searchParams.get('months'));
      return route.fulfill({ status: 200, json: deepCopy(reviewAnswer()) });
    }
    if (method === 'GET' && url.pathname === '/api/sop/signoffs') {
      api.listGets.push(url.searchParams.get('limit'));
      return answer(route, api.listAnswer);
    }
    const idMatch = /^\/api\/sop\/signoffs\/(\d+)$/.exec(url.pathname);
    if (method === 'GET' && idMatch) {
      api.figuresGets.push(Number(idMatch[1]));
      return answer(route, api.detailAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

test('issue2077 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockSopApi(page);
  await bootAs(page, '/#/sop', 'admin');

  const reviewTable = page.locator('[data-testid="sop-table"]');
  const section = page.locator('[data-testid="sop-history"]');
  const showButton = page.locator('[data-testid="sop-history-show"]');
  const listTable = page.locator('[data-testid="sop-history-table"]');
  const listError = page.locator('[data-testid="sop-history-error"]');
  const listRetry = page.locator('[data-testid="sop-history-retry"]');
  const figuresTitle = page.locator('.sop-history-figures-title');
  const figuresError = page.locator('[data-testid="sop-history-figures-error"]');
  const figuresRetry = page.locator('[data-testid="sop-history-figures-retry"]');
  const figuresTable = page.locator('[data-testid="sop-history-figures-table"]');

  // A Retry click: wait until the read of the click's own kind has
  // arrived, settle 400 ms, then check that read grew by exactly
  // one and the other read's and the review's counts did not move —
  // "it reads nothing else".
  async function retryAndSettle(button, kind) {
    const before = {
      list: api.listGets.length,
      figures: api.figuresGets.length,
      review: api.reviewGets.length,
    };
    await button.click();
    const grown = () => (kind === 'list' ? api.listGets.length : api.figuresGets.length);
    await expect.poll(grown).toBe(before[kind] + 1);
    await page.waitForTimeout(400);
    expect(grown()).toBe(before[kind] + 1);
    expect(kind === 'list' ? api.figuresGets.length : api.listGets.length).toBe(
      kind === 'list' ? before.figures : before.list,
    );
    expect(api.reviewGets.length).toBe(before.review);
  }

  // --- first state: the month table, no sign-offs read --------------
  await expect(reviewTable).toBeVisible();
  expect(await reviewTable.locator('thead th').allTextContents()).toEqual([
    '',
    '2026-11',
    '2026-12',
    '2027-01',
  ]);
  expect(api.listGets).toEqual([]);
  expect(api.figuresGets).toEqual([]);

  // --- the failed list read: the line, the role, its Retry ----------
  await showButton.click();
  await expect.poll(() => api.listGets.length).toBe(1);
  await expect(listError).toHaveText(
    'Couldn\u2019t load the sign-offs: The database is unavailable.',
  );
  await expect(listError).toHaveAttribute('role', 'alert');
  await expect(listRetry).toHaveText('Retry');
  await expect(listRetry).toHaveAttribute('type', 'button');
  await expect(listRetry).toHaveClass(/btn-secondary/);

  // A 500 whose body is the plain text "Internal Server Error": the
  // line carries the status, no detail to read.
  api.listAnswer = { status: 500, body: 'Internal Server Error' };
  await retryAndSettle(listRetry, 'list');
  await expect(listError).toHaveText('Couldn\u2019t load the sign-offs: Request failed (500).');

  // An answer that is not a list: the line without a message.
  api.listAnswer = { status: 200, json: { rows: [] } };
  await retryAndSettle(listRetry, 'list');
  await expect(listError).toHaveText('Couldn\u2019t load the sign-offs.');

  // The two sign-offs: the table's two rows show, and the line and
  // its Retry are gone.
  api.listAnswer = { status: 200, json: signoffRows() };
  await retryAndSettle(listRetry, 'list');
  await expect(listTable.locator('tbody tr')).toHaveCount(2);
  await expect(listError).toHaveCount(0);
  await expect(listRetry).toHaveCount(0);

  // --- the failed figures read: the block's line and its Retry -----
  await listTable.locator('[data-testid="sop-history-view"]').nth(1).click();
  await expect.poll(() => api.figuresGets.length).toBe(1);
  expect(api.figuresGets).toEqual([5]);
  await expect(figuresTitle).toHaveText('Figures as signed on 2026-09-03 by Kim Planner');
  await expect(figuresError).toHaveText(
    'Couldn\u2019t load these figures: The database is unavailable.',
  );
  await expect(figuresError).toHaveAttribute('role', 'alert');
  await expect(figuresRetry).toHaveText('Retry');
  await expect(figuresRetry).toHaveAttribute('type', 'button');
  await expect(figuresRetry).toHaveClass(/btn-secondary/);

  // A plain-text 500 for the figures: sign-off 5 again, the status
  // line.
  api.detailAnswer = { status: 500, body: 'Internal Server Error' };
  await retryAndSettle(figuresRetry, 'figures');
  expect(api.figuresGets).toEqual([5, 5]);
  await expect(figuresError).toHaveText('Couldn\u2019t load these figures: Request failed (500).');

  // Sign-off 5 without a figures object: the line without a message.
  api.detailAnswer = { status: 200, json: Object.assign({}, signoffRows()[1], { figures: null }) };
  await retryAndSettle(figuresRetry, 'figures');
  await expect(figuresError).toHaveText('Couldn\u2019t load these figures.');

  // Sign-off 5 whose figures are the same review: the block's table
  // shows, and the line and its Retry are gone.
  api.detailAnswer = {
    status: 200,
    json: Object.assign({}, signoffRows()[1], { figures: reviewAnswer() }),
  };
  await retryAndSettle(figuresRetry, 'figures');
  await expect(figuresTable).toBeVisible();
  await expect(figuresError).toHaveCount(0);
  await expect(figuresRetry).toHaveCount(0);
  expect(api.figuresGets).toEqual([5, 5, 5, 5]);

  // --- the list fails again: Refresh sends a fifth read ------------
  api.listAnswer = { status: 503, json: { detail: 'The database is unavailable.' } };
  await expect(showButton).toHaveText('Refresh sign-offs');
  await showButton.click();
  await expect.poll(() => api.listGets.length).toBe(5);
  await expect(listError).toHaveText(
    'Couldn\u2019t load the sign-offs: The database is unavailable.',
  );
  await expect(listRetry).toBeVisible();

  // The server's error text is plain text in the line, never markup:
  // a 503 whose detail is HTML reads the tags out as text, and the
  // line keeps no element child.
  api.listAnswer = { status: 503, json: { detail: '<b>The</b> database is unavailable.' } };
  await retryAndSettle(listRetry, 'list');
  await expect(listError).toHaveText(
    'Couldn\u2019t load the sign-offs: <b>The</b> database is unavailable.',
  );
  expect(await listError.evaluate((el) => el.children.length)).toBe(0);

  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, signed in as a NON-ADMIN ----
  const listGetsAfterAdmin = api.listGets.length;
  const figuresGetsAfterAdmin = api.figuresGets.length;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('/index.html'); // a full reload: the document boots unsigned in
  await bootAs(page, '/#/sop', 'user');

  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('#view-sop')).toBeVisible();
  await expect(reviewTable).toBeVisible();
  await expect.poll(() => api.reviewGets.length).toBe(2);
  // The section shows for the viewer in its first state, and no
  // sign-offs read has gone out since the reload.
  await expect(section).toBeVisible();
  await expect(section.locator('h2')).toHaveText('Sign-offs');
  await expect(showButton).toHaveText('Show sign-offs');
  expect(api.listGets.length).toBe(listGetsAfterAdmin);
  expect(api.figuresGets.length).toBe(figuresGetsAfterAdmin);
  // No admin-only control of any kind is on the screen while the
  // page renders on.
  await expect(page.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
