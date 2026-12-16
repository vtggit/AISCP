// Proving spec for AIERP issue #2065 — the failed-fetch line the
// Releases view (#/releases) and the Overview's Released orders card
// show: the shared line Shared.loadErrorText writes from the thing
// that failed to load — "the released orders" for the view, "the
// Released orders card" for the card — with the failure's message
// when it carries one, in the role="alert" block beside its Retry.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/aggregate/releases answers what the pass sets
// next and is counted (a 503 with detail "Acumatica is unreachable"
// at first); every other call answers 404 {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/overview at 1440x900, and records every
// page error: it reads the card's failed line from the first read,
// then steers the card read — clicking the card's Retry, and waiting
// for the new read, at each stop — to a 500 whose body is the plain
// text "Internal Server Error". It crosses to the Releases view and
// steers the list read the same way: the 502's line, a 500 with
// detail "The database is unavailable.", the plain-text 500, a 200
// answering {"orders": "none"}, and the empty answer, which shows
// the empty state "Nothing has been released to the ERP yet" with
// the line gone. It
// ends as a NON-ADMIN (role 'user') after a full reload with the
// session wiped: bootAs signs that user in, the view still renders
// the empty note, and the admin-only controls — the role probe and
// the Standing grants' create form — are absent while it does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2065 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first read: a 503 whose detail the API layer hands to the line
// as its message.
const FIRST_503 = {
  status: 503,
  json: { detail: 'Acumatica is unreachable' },
};

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// The read's empty answer: nothing released to the ERP yet.
const EMPTY_ANSWER = {
  as_of: '2026-11-11',
  orders: [],
  counts: {
    awaiting_approval: 0,
    late: 0,
    partly_received: 0,
    received: 0,
  },
};

test('issue2065 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const answers = {
    releases: { ...FIRST_503 },
  };
  const reads = { releases: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/aggregate/releases') {
      reads.releases += 1;
      return route.fulfill(answers.releases);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/overview', 'admin');
  await expect(page.locator('#view-overview')).toBeVisible();

  const card = page.locator('#ov-region-releases');
  const cardLine = card.locator('.ov-releases-error-msg');
  const cardAlert = card.locator('.ov-releases-error');
  const cardRetry = card.locator('.ov-retry');
  const listLine = page.locator('[data-testid="releases-error-msg"]');
  const listAlert = page.locator('[data-testid="releases-error"]');
  const listRetry = page.locator('[data-testid="releases-retry"]');
  const listEmpty = page.locator('[data-testid="releases-empty"]');

  /* --------- the card's first read failed: the 503 ----------------- */
  await expect.poll(() => reads.releases).toBe(1);
  await expect(cardLine).toHaveText(
    'Couldn\u2019t load the Released orders card: Acumatica is unreachable.',
  );
  // The line sits in the role="alert" error block, which also holds
  // the Retry button.
  await expect(cardAlert).toHaveAttribute('role', 'alert');
  await expect(cardAlert.locator('.ov-releases-error-msg')).toHaveText(
    'Couldn\u2019t load the Released orders card: Acumatica is unreachable.',
  );
  await expect(cardAlert.locator('.ov-retry')).toHaveText('Retry');

  /* ------------- the card's Retry: the plain-text 500 -------------- */
  answers.releases = { ...PLAIN_500 };
  let before = reads.releases;
  await cardRetry.click();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(cardLine).toHaveText(
    'Couldn\u2019t load the Released orders card: Request failed (500).',
  );

  /* ---------- the Releases view's first read: the 502 -------------- */
  answers.releases = { status: 502, json: { detail: 'Acumatica is unreachable' } };
  before = reads.releases;
  await page.click('.nav-btn[data-view="releases"]');
  await expect(page.locator('#view-releases')).toBeVisible();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(listLine).toHaveText(
    'Couldn\u2019t load the released orders: Acumatica is unreachable.',
  );
  await expect(listAlert).toHaveAttribute('role', 'alert');
  await expect(listAlert.locator('[data-testid="releases-error-msg"]')).toHaveText(
    'Couldn\u2019t load the released orders: Acumatica is unreachable.',
  );
  await expect(listAlert.locator('[data-testid="releases-retry"]')).toHaveText('Retry');

  /* ------------ the view's Retry: the 500 and its detail ----------- */
  answers.releases = { status: 500, json: { detail: 'The database is unavailable.' } };
  before = reads.releases;
  await listRetry.click();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(listLine).toHaveText(
    'Couldn\u2019t load the released orders: The database is unavailable.',
  );

  /* ------------- the view's Retry: the plain-text 500 -------------- */
  answers.releases = { ...PLAIN_500 };
  before = reads.releases;
  await listRetry.click();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(listLine).toHaveText(
    'Couldn\u2019t load the released orders: Request failed (500).',
  );

  /* ------------ the view's Retry: the 200 that is refused ---------- */
  answers.releases = { status: 200, json: { orders: 'none' } };
  before = reads.releases;
  await listRetry.click();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(listLine).toHaveText('Couldn\u2019t load the released orders.');

  /* ------------- the view's Retry: the empty answer ---------------- */
  answers.releases = { status: 200, json: EMPTY_ANSWER };
  before = reads.releases;
  await listRetry.click();
  await expect.poll(() => reads.releases).toBe(before + 1);
  await expect(listEmpty.locator('.empty-state-title')).toHaveText(
    'Nothing has been released to the ERP yet',
  );
  await expect(listLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' --------- */
  // The read answers the empty answer — nothing released. The session
  // is wiped so the full reload starts signed out: bootAs signs the
  // non-admin in, the view still renders the empty note, and the
  // admin-only controls are absent while it does.
  const getsBeforeViewer = reads.releases;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/releases', 'user');
  await expect.poll(() => reads.releases).toBe(getsBeforeViewer + 1);
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(listEmpty.locator('.empty-state-title')).toHaveText(
    'Nothing has been released to the ERP yet',
  );
  await expect(page.locator('#releases-root [data-admin-only]')).toHaveCount(0);
  await expect(page.locator('[data-testid="releases-grant-form"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
