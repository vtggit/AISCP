// Proving spec for AIERP issue #2066 — the failed-read line the
// Guidance view (#/guidance) shows: the shared line
// Shared.loadErrorText writes from the thing that failed to load —
// "the guidance" — with the read's own message when it carries one,
// in the role="alert" block beside its Retry.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/guidance answers what the pass sets next and is
// counted (a 503 with detail "The database is unavailable." at
// first); every other call answers 404 {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/guidance at 1440x900, and records every
// page error: it reads the failed line from the first read, then
// steers the read — clicking Retry, and waiting for the new read, at
// each stop — to a 500 whose body is the plain text "Internal Server
// Error", a 200 answering {"publication": null, "items": "none"},
// and a 200 answering {"publication": null, "items": []}, which
// shows the not-published note with the line gone. It steers the 503
// back with the toolbar's Refresh. It ends as a NON-ADMIN (role
// 'user') after a full reload with the session wiped: bootAs signs
// that user in, the view still renders the failed line, and the
// admin-only controls are absent while it does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2066 freeform"): the merge gate builds its junit nodeids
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
  json: { detail: 'The database is unavailable.' },
};

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

test('issue2066 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  // GET /api/guidance answers what the pass sets next and is counted;
  // every other call answers 404.
  const answers = {
    guidance: { ...FIRST_503 },
  };
  let reads = 0;
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/guidance') {
      reads += 1;
      return route.fulfill(answers.guidance);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/guidance', 'admin');
  await expect(page.locator('#view-guidance')).toBeVisible();

  const line = page.locator('[data-testid="guidance-error"]');
  const alert = page.locator('.g-error');
  const retry = page.locator('[data-testid="guidance-retry"]');
  const nopub = page.locator('[data-testid="guidance-nopub"]');

  /* ------------- the first read failed: the 503 -------------------- */
  await expect.poll(() => reads).toBe(1);
  await expect(line).toHaveText(
    'Couldn\u2019t load the guidance: The database is unavailable.',
  );
  // The line sits in the role="alert" error block, which also holds
  // the Retry button.
  await expect(alert).toHaveAttribute('role', 'alert');
  await expect(alert.locator('[data-testid="guidance-error"]')).toHaveText(
    'Couldn\u2019t load the guidance: The database is unavailable.',
  );
  await expect(alert.locator('[data-testid="guidance-retry"]')).toHaveText(
    'Retry',
  );
  // The button is secondary, not primary.
  await expect(retry).toHaveClass(/btn-secondary/);
  await expect(retry).not.toHaveClass(/btn-primary/);

  /* -------------- the Retry: the plain-text 500 -------------------- */
  answers.guidance = { ...PLAIN_500 };
  let before = reads;
  await retry.click();
  await expect.poll(() => reads).toBe(before + 1);
  await expect(line).toHaveText(
    'Couldn\u2019t load the guidance: Request failed (500).',
  );

  /* ------------- the Retry: the 200 that is refused ---------------- */
  answers.guidance = {
    status: 200,
    json: { publication: null, items: 'none' },
  };
  before = reads;
  await retry.click();
  await expect.poll(() => reads).toBe(before + 1);
  await expect(line).toHaveText('Couldn\u2019t load the guidance.');

  /* ------------- the Retry: the empty answer ----------------------- */
  answers.guidance = { status: 200, json: { publication: null, items: [] } };
  before = reads;
  await retry.click();
  await expect.poll(() => reads).toBe(before + 1);
  await expect(nopub).toBeVisible();
  await expect(line).toHaveCount(0);

  /* ------------- the Refresh: the 503 again ------------------------ */
  answers.guidance = { ...FIRST_503 };
  before = reads;
  await page.click('[data-testid="guidance-refresh"]');
  await expect.poll(() => reads).toBe(before + 1);
  await expect(line).toHaveText(
    'Couldn\u2019t load the guidance: The database is unavailable.',
  );
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' --------- */
  // The read answers the 503 still. The session is wiped so the full
  // reload starts signed out: bootAs signs the non-admin in, the view
  // still renders the failed line, and the admin-only controls are
  // absent while it does.
  const readsBeforeViewer = reads;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/guidance', 'user');
  await expect.poll(() => reads).toBe(readsBeforeViewer + 1);
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(line).toHaveText(
    'Couldn\u2019t load the guidance: The database is unavailable.',
  );
  await expect(page.locator('#guidance-root [data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
