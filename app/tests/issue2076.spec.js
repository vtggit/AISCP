// Proving spec for AIERP issue #2076 — the Transfer orders section
// on the Releases screen (#/releases): its failed reads.
//
// A failed read — whatever its status but 403 — or an answer that
// is not a list shows the "Couldn't load the transfer orders" line
// Shared.loadErrorText (app/js/shared.js) writes from the read's
// own message when there is one, in
// [data-testid="releases-transfers-error"] with role="alert" and a
// Retry button ([data-testid="releases-transfers-retry"]) right
// after the line that sends the read again; a 403 — the audit route
// is admin-only — shows "Only an admin can see transfer orders."
// with no Retry.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/aggregate/releases
// answers that nothing has been released yet, as of 2026-11-08 — no
// orders, every count 0 — and is counted; GET
// /api/supply-plan/transfers/release/audit, whatever its query,
// answers what the pass sets next for it, and is counted; it
// starts with a 503 {"detail": "The database is unavailable."};
// every other call answers 404 {"detail": "Not Found"}. Each Retry
// click waits for the new audit read, settles 400 ms, then proves
// the click read nothing else — the audit count grew by exactly
// one, the releases count did not change.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/releases at 1440x900, and records every
// page error: with the releases empty note showing, the section's
// button reads "Show transfer orders" and no audit read has gone
// out; the click sends one audit read, whose 503 shows the line
// with role="alert" and its Retry; the Retry steers the read to a
// plain-text 500 ("Request failed (500)."), to a 200 {"rows": []}
// (the line without a message) and to a 403 — the admin-only line,
// no Retry, the button still "Show transfer orders"; the button
// then sends a fifth audit read that a 200 [] answers with "No
// transfer orders released yet.", the line and its Retry gone; the
// 503 set again, the button — now "Refresh transfer orders" —
// sends a sixth audit read and the line and its Retry are back; and
// the page raises no error.
//
// It ends as a NON-ADMIN (role 'user') after a full reload with the
// session wiped: bootAs signs that user in, the screen still
// renders, and the admin-only audit read stays refused — its 403
// line has no Retry.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2076 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass steers the section's failed reads in one test,
// then boots a second time for the non-admin; give slow CI runners
// room without weakening the assertions.
test.setTimeout(90000);

// The first audit answer: a 503 whose detail carries its own full
// stop, which the API layer hands to the line as its message.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// The audit's admin refusal: the route is admin-only.
const AUDIT_FORBIDDEN = { status: 403, json: { detail: 'Admins only.' } };

// The releases answer: nothing has been released yet, as of
// 2026-11-08 — no orders, every count 0.
const RELEASES_EMPTY = {
  as_of: '2026-11-08',
  orders: [],
  counts: {
    awaiting_approval: 0,
    late: 0,
    partly_received: 0,
    received: 0,
  },
};

test('issue2076 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes, which answer the sign-in before it: the
  // releases read (counted) answers the empty answer, the audit
  // read (counted) answers what the pass sets next for it.
  // Everything else answers 404.
  const ctrl = {
    auditAnswer: { ...DB_DOWN },
    auditGets: 0,
    releasesGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/aggregate/releases') {
      ctrl.releasesGets += 1;
      return route.fulfill({ status: 200, json: RELEASES_EMPTY });
    }
    if (url.pathname === '/api/supply-plan/transfers/release/audit') {
      ctrl.auditGets += 1;
      return route.fulfill(ctrl.auditAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/releases', 'admin');

  const releasesEmpty = page.locator('[data-testid="releases-empty"]');
  const showButton = page.locator('[data-testid="releases-transfers-show"]');
  const errorLine = page.locator('[data-testid="releases-transfers-error"]');
  const retryButton = page.locator('[data-testid="releases-transfers-retry"]');
  const transfersEmpty = page.locator('[data-testid="releases-transfers-empty"]');

  // A Retry click: wait until the new audit read has arrived, then
  // settle 400 ms and prove the click read nothing else — the audit
  // count grew by exactly one, the releases count did not change.
  async function clickRetry() {
    const auditBefore = ctrl.auditGets;
    const releasesBefore = ctrl.releasesGets;
    await retryButton.click();
    await expect.poll(() => ctrl.auditGets).toBe(auditBefore + 1);
    await page.waitForTimeout(400);
    expect(ctrl.auditGets).toBe(auditBefore + 1);
    expect(ctrl.releasesGets).toBe(releasesBefore);
  }

  // --- the empty releases, the section, no audit read yet ----------
  await expect(releasesEmpty).toBeVisible();
  await expect(showButton).toHaveText('Show transfer orders');
  expect(ctrl.auditGets).toBe(0);

  // --- the click: one audit read, the 503 line and its Retry -------
  await showButton.click();
  await expect.poll(() => ctrl.auditGets).toBe(1);
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the transfer orders: The database is unavailable.',
  );
  await expect(errorLine).toHaveAttribute('role', 'alert');
  await expect(retryButton).toHaveText('Retry');
  await expect(retryButton).toHaveAttribute('type', 'button');
  await expect(retryButton).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the line with the status ------------------
  ctrl.auditAnswer = { ...PLAIN_500 };
  await clickRetry();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the transfer orders: Request failed (500).',
  );

  // --- a 200 that is not a list: the line without a message --------
  ctrl.auditAnswer = { status: 200, json: { rows: [] } };
  await clickRetry();
  await expect(errorLine).toHaveText('Couldn\u2019t load the transfer orders.');

  // --- a 403: the admin-only line, no Retry ------------------------
  ctrl.auditAnswer = { ...AUDIT_FORBIDDEN };
  await clickRetry();
  await expect(errorLine).toHaveText('Only an admin can see transfer orders.');
  await expect(retryButton).toHaveCount(0);
  await expect(showButton).toHaveText('Show transfer orders');

  // --- a 200 []: the empty note, the line and its Retry gone -------
  ctrl.auditAnswer = { status: 200, json: [] };
  await showButton.click();
  await expect.poll(() => ctrl.auditGets).toBe(5); // the fifth audit read
  await expect(transfersEmpty).toHaveText('No transfer orders released yet.');
  await expect(errorLine).toHaveCount(0);
  await expect(retryButton).toHaveCount(0);

  // --- the 503 again: Refresh re-reads; the line and its Retry back
  ctrl.auditAnswer = { ...DB_DOWN };
  await expect(showButton).toHaveText('Refresh transfer orders');
  await showButton.click();
  await expect.poll(() => ctrl.auditGets).toBe(6); // the sixth audit read
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the transfer orders: The database is unavailable.',
  );
  await expect(retryButton).toHaveCount(1);
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role -------------
  // The session is wiped, so the reload starts signed out: bootAs
  // signs the non-admin in, the screen still renders, and the
  // admin-only audit read stays refused — its 403 line has no
  // Retry.
  ctrl.auditAnswer = { ...AUDIT_FORBIDDEN };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/releases', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('#view-releases')).toBeVisible();
  await expect(releasesEmpty).toBeVisible();
  await expect(showButton).toHaveText('Show transfer orders');
  await expect(page.locator('#releases-root [data-admin-only]')).toHaveCount(0);
  const auditBeforeViewer = ctrl.auditGets;
  await showButton.click();
  await expect.poll(() => ctrl.auditGets).toBe(auditBeforeViewer + 1);
  await expect(errorLine).toHaveText('Only an admin can see transfer orders.');
  await expect(retryButton).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
