// Proving spec for AIERP issue #2067 — the failed-read lines the
// Decision log (#/log), the Settings (#/settings) and the Aggregate
// (#/aggregate) views show: each is the shared line
// Shared.loadErrorText writes from the thing that failed to load —
// "the decision log", "the settings" and "the projection" — with the
// read's own message when it carries one, in its role="alert" block
// beside its Retry; the projection's malformed (non-array) answer
// shows the line with no message, "Couldn't load the projection."
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/stockout/decisions, GET /api/settings and
// GET /api/aggregate/projection, whatever their query, each answer
// what the pass sets next and are counted (all three start with a
// 503 whose detail is "The database is unavailable.");
// GET /api/drift/decisions and GET /api/excess/decisions answer [];
// every other call answers 404 {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/log at 1440x900, and records every page
// error. Each step clicks its Retry (or a nav button) and waits for
// a new read of that list to arrive: the log's stockout read is
// steered to a 500 whose body is the plain text "Internal Server
// Error" and then to [], which shows the empty note with the line
// gone; the settings read is steered the same way to a 500 and then
// to [], which shows the System card with the line gone — the
// panels below read their own lists, which answer 404 here, and may
// show their own errors in the same classes; and the projection read
// is steered to a 500, a 200 answering the JSON string
// "not-an-object" and then to [], which shows the empty note with
// the line gone. It ends as a NON-ADMIN (role 'user') after a full
// reload with the session wiped: bootAs signs that user in, the log
// still renders the failed line, and the admin-only controls are
// absent while it does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2067 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give
// slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first read of each list: a 503 whose detail the API layer
// hands to the line as its message.
const FIRST_503 = { status: 503, json: { detail: 'The database is unavailable.' } };

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// An empty list: the load succeeds, the line goes.
const EMPTY = { status: 200, json: [] };

test('issue2067 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  // The three reads below answer what the pass sets next and are
  // counted; the drift and excess decision reads answer []; every
  // other call answers 404.
  const reads = { stockout: 0, settings: 0, projection: 0 };
  const answers = {
    stockout: { ...FIRST_503 },
    settings: { ...FIRST_503 },
    projection: { ...FIRST_503 },
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/stockout/decisions') {
      reads.stockout += 1;
      return route.fulfill(answers.stockout);
    }
    if (request.method() === 'GET' && url.pathname === '/api/settings') {
      reads.settings += 1;
      return route.fulfill(answers.settings);
    }
    if (request.method() === 'GET' && url.pathname === '/api/aggregate/projection') {
      reads.projection += 1;
      return route.fulfill(answers.projection);
    }
    if (
      request.method() === 'GET' &&
      (url.pathname === '/api/drift/decisions' || url.pathname === '/api/excess/decisions')
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/log', 'admin');

  const logLine = page.locator('.log-error-msg');
  const logAlert = page.locator('.log-error');
  const logRetry = page.locator('#log-retry');

  /* -------------- the log: the first read failed, a 503 ------------ */
  await expect.poll(() => reads.stockout).toBe(1);
  await expect(logLine).toHaveText(
    'Couldn\u2019t load the decision log: The database is unavailable.',
  );
  // The line sits in the role="alert" error block, which also holds
  // the Retry button.
  await expect(logAlert).toHaveAttribute('role', 'alert');
  await expect(logAlert.locator('.log-error-msg')).toHaveText(
    'Couldn\u2019t load the decision log: The database is unavailable.',
  );
  await expect(logAlert.locator('#log-retry')).toHaveText('Retry');

  /* ------------- the log's Retry: the plain-text 500 --------------- */
  answers.stockout = { ...PLAIN_500 };
  let before = reads.stockout;
  await logRetry.click();
  await expect.poll(() => reads.stockout).toBe(before + 1);
  await expect(logLine).toHaveText(
    'Couldn\u2019t load the decision log: Request failed (500).',
  );

  /* ------------- the log's Retry: the empty answer ----------------- */
  answers.stockout = { ...EMPTY };
  before = reads.stockout;
  await logRetry.click();
  await expect.poll(() => reads.stockout).toBe(before + 1);
  await expect(page.locator('.log-empty-title')).toHaveText('No decisions recorded yet');
  await expect(logLine).toHaveCount(0);

  /* ------------- the settings: the first read failed --------------- */
  await page.click('.nav-btn[data-view="settings"]');
  await expect.poll(() => reads.settings).toBe(1);
  // The panels below carry their own errors in the same classes, so
  // the view's own line is scoped to the one that names the
  // settings.
  const settingsLine = page.locator('#settings-root .settings-load-error-msg', {
    hasText: 'the settings',
  });
  const settingsAlert = page.locator('#settings-root .settings-load-error', {
    has: page.locator('.settings-load-error-msg', { hasText: 'the settings' }),
  });
  await expect(settingsLine).toHaveText(
    'Couldn\u2019t load the settings: The database is unavailable.',
  );
  await expect(settingsAlert).toHaveAttribute('role', 'alert');
  await expect(settingsAlert.locator('.settings-load-error-msg')).toHaveText(
    'Couldn\u2019t load the settings: The database is unavailable.',
  );
  await expect(settingsAlert.locator('.settings-retry')).toHaveText('Retry');

  /* ------------- the settings' Retry: the plain-text 500 ----------- */
  answers.settings = { ...PLAIN_500 };
  before = reads.settings;
  await settingsAlert.locator('.settings-retry').click();
  await expect.poll(() => reads.settings).toBe(before + 1);
  await expect(settingsLine).toHaveText(
    'Couldn\u2019t load the settings: Request failed (500).',
  );

  /* ------------- the settings' Retry: the empty answer ------------- */
  answers.settings = { ...EMPTY };
  before = reads.settings;
  await settingsAlert.locator('.settings-retry').click();
  await expect.poll(() => reads.settings).toBe(before + 1);
  // The list card shows instead of the skeleton ...
  await expect(page.locator('#settings-root .settings-row-skel')).toHaveCount(0);
  await expect(page.locator('#settings-root .settings-card-title', { hasText: 'System' })).toHaveCount(1);
  // ... and no error line names the settings. The panels below read
  // their own lists, which answer 404 here, and may show their own
  // errors in the same classes.
  await expect(page.locator('#settings-root .settings-load-error-msg', { hasText: 'the settings' })).toHaveCount(0);

  /* --------------- the projection: the first read failed ----------- */
  await page.click('.nav-btn[data-view="aggregate"]');
  await expect.poll(() => reads.projection).toBe(1);
  const projectionLine = page.locator('[data-testid="aggregate-error-msg"]');
  const projectionAlert = page.locator('[data-testid="aggregate-error"]');
  const projectionRetry = page.locator('[data-testid="aggregate-retry"]');
  await expect(projectionLine).toHaveText(
    'Couldn\u2019t load the projection: The database is unavailable.',
  );
  await expect(projectionAlert).toHaveAttribute('role', 'alert');
  await expect(projectionAlert.locator('[data-testid="aggregate-error-msg"]')).toHaveText(
    'Couldn\u2019t load the projection: The database is unavailable.',
  );
  await expect(projectionAlert.locator('[data-testid="aggregate-retry"]')).toHaveText('Retry');

  /* ------------- the projection's Retry: the plain-text 500 -------- */
  answers.projection = { ...PLAIN_500 };
  before = reads.projection;
  await projectionRetry.click();
  await expect.poll(() => reads.projection).toBe(before + 1);
  await expect(projectionLine).toHaveText(
    'Couldn\u2019t load the projection: Request failed (500).',
  );

  /* ------------ the projection's Retry: the non-array answer ------- */
  answers.projection = { status: 200, json: 'not-an-object' };
  before = reads.projection;
  await projectionRetry.click();
  await expect.poll(() => reads.projection).toBe(before + 1);
  // A malformed answer carries no message: the line ends with the
  // thing that failed to load.
  await expect(projectionLine).toHaveText('Couldn\u2019t load the projection.');

  /* ------------- the projection's Retry: the empty answer ---------- */
  answers.projection = { ...EMPTY };
  before = reads.projection;
  await projectionRetry.click();
  await expect.poll(() => reads.projection).toBe(before + 1);
  await expect(page.locator('[data-testid="aggregate-empty"]')).toBeVisible();
  await expect(projectionLine).toHaveCount(0);

  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' --------- */
  // The stockout read answers the 503 again. The session is wiped so
  // the full reload starts signed out: bootAs signs the non-admin in,
  // the log still renders the failed line, and the admin-only
  // controls are absent while it does.
  answers.stockout = { ...FIRST_503 };
  const stockoutBeforeViewer = reads.stockout;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/log', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect.poll(() => reads.stockout).toBe(stockoutBeforeViewer + 1);
  await expect(logLine).toHaveText(
    'Couldn\u2019t load the decision log: The database is unavailable.',
  );
  await expect(logAlert).toHaveAttribute('role', 'alert');
  await expect(page.locator('#view-log [data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
