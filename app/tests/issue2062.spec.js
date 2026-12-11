// Proving spec for AIERP issue #2062 — the "Exceptions" screen's
// (#/exceptions) failed-fetch state. A failed list read — or an
// answer that is not a list of rows — replaces the table with the
// load-error block: a div.ex-load-error with role="alert" holding
// the shared line that Shared.loadErrorText writes,
// [data-testid="exceptions-load-error"] — "Couldn't load the
// exceptions", with the read's own message when there is one — and
// a Retry button ([data-testid="exceptions-retry"]) that re-reads
// the list on its own; the toolbar's Refresh
// ([data-testid="exceptions-refresh"]) still re-reads the list and
// the /api/auth/me role read.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/exceptions, whatever its query, answers what the
// pass sets next and is counted (a 503 with detail "The database is
// unavailable." at first); every other call answers 404
// {"detail": "Not Found"}. The rows answer is as_of 2026-10-29,
// counts {"high": 1, "medium": 0, "acknowledged": 0} and one
// buffer_stocked_out row — ITEM-A at WHOLESALE, "on hand 0 (0% of
// top of red)", view #/buffers, detected 2026-10-29, unacknowledged
// and not snoozed.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/exceptions at 1440x900, and records
// every page error: it reads the failed line from the first read,
// then steers the list read — clicking, and waiting for the new
// read, at each stop — to the rows answer (Retry), to a 500 whose
// body is the plain text "Internal Server Error" (Refresh), to a
// 200 answering {"rows": "none"} (Retry) and back to the rows
// answer (Retry). It ends as a NON-ADMIN (role 'user') after a full
// reload with the session wiped: bootAs signs that user in, the
// screen still renders its row, and the admin-only controls — the
// Actions column and its buttons — are absent.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2062 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first list read: a 503 whose detail carries its own full stop,
// which the API layer hands to the line as its message.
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

// The list read's rows answer: one high buffer_stocked_out row.
const ROWS_ANSWER = {
  as_of: '2026-10-29',
  counts: { high: 1, medium: 0, acknowledged: 0 },
  rows: [
    {
      kind: 'buffer_stocked_out',
      severity: 'high',
      key: 'buffer_stocked_out:ITEM-A/WHOLESALE',
      item_code: 'ITEM-A',
      site_code: 'WHOLESALE',
      title: 'Buffer stocked out',
      detail: 'on hand 0 (0% of top of red)',
      view: '#/buffers',
      detected_on: '2026-10-29',
      acknowledged: false,
      snooze_until: null,
      new: false,
    },
  ],
  sources_failed: [],
};

const LINES = {
  first: 'Couldn\u2019t load the exceptions: The database is unavailable.',
  plain500: 'Couldn\u2019t load the exceptions: Request failed (500).',
  notRows: 'Couldn\u2019t load the exceptions.',
};

test('issue2062 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const answers = { exceptions: { ...FIRST_503 } };
  const reads = { exceptions: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      reads.exceptions += 1;
      return route.fulfill(answers.exceptions);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/exceptions', 'admin');
  await expect(page.locator('#view-exceptions')).toBeVisible();

  const line = page.locator('[data-testid="exceptions-load-error"]');
  const alert = page.locator('#exceptions-root [role="alert"]');
  const retry = page.locator('[data-testid="exceptions-retry"]');
  const refresh = page.locator('[data-testid="exceptions-refresh"]');
  const table = page.locator('[data-testid="exceptions-table"]');
  const rows = page.locator('[data-testid="exceptions-row"]');

  /* ----------------- the first read failed: the block ----------------- */
  await expect.poll(() => reads.exceptions).toBe(1);
  await expect(line).toHaveText(LINES.first);
  // One alert in the root, holding the line and the Retry button;
  // no table.
  await expect(alert).toHaveCount(1);
  await expect(alert.locator('[data-testid="exceptions-load-error"]')).toHaveText(
    LINES.first,
  );
  await expect(alert.locator('[data-testid="exceptions-retry"]')).toHaveText(
    'Retry',
  );
  await expect(table).toHaveCount(0);

  /* ------------------ Retry re-reads: the table ------------------------ */
  answers.exceptions = { status: 200, json: ROWS_ANSWER };
  let readsBefore = reads.exceptions;
  await retry.click();
  await expect.poll(() => reads.exceptions).toBe(readsBefore + 1);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(line).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  /* ------------------- Refresh: the plain-text 500 --------------------- */
  answers.exceptions = { ...PLAIN_500 };
  readsBefore = reads.exceptions;
  await refresh.click();
  await expect.poll(() => reads.exceptions).toBe(readsBefore + 1);
  await expect(line).toHaveText(LINES.plain500);
  await expect(alert).toHaveCount(1);
  await expect(retry).toHaveCount(1);
  await expect(table).toHaveCount(0);

  /* ---------------- Retry: the answer that is not rows ----------------- */
  answers.exceptions = { status: 200, json: { rows: 'none' } };
  readsBefore = reads.exceptions;
  await retry.click();
  await expect.poll(() => reads.exceptions).toBe(readsBefore + 1);
  await expect(line).toHaveText(LINES.notRows);
  await expect(retry).toHaveCount(1);
  await expect(table).toHaveCount(0);

  /* ------------------- Retry again: the rows answer -------------------- */
  answers.exceptions = { status: 200, json: ROWS_ANSWER };
  readsBefore = reads.exceptions;
  await retry.click();
  await expect.poll(() => reads.exceptions).toBe(readsBefore + 1);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(line).toHaveCount(0);
  await expect(alert).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' ------------- */
  // The list read answers rows again, and the session is wiped so
  // the full reload starts signed out: bootAs signs the non-admin
  // in, and the screen still renders with the admin-only controls
  // absent.
  answers.exceptions = { status: 200, json: ROWS_ANSWER };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/exceptions', 'user');
  await expect.poll(() => reads.exceptions).toBe(6);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(1);
  await expect(line).toHaveCount(0);
  // The admin-only controls are absent — no Actions column and none
  // of its buttons — while the note shows and the page renders on.
  await expect(page.locator('#exceptions-root th')).toHaveText([
    'Severity',
    'Signal',
    'Item and Site',
    'Detail',
    'Detected',
    'Status',
    'Open',
  ]);
  await expect(page.locator('[data-testid="exceptions-ack"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-snooze"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-clear"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-admin-note"]')).toHaveText(
    'Only an admin can acknowledge exceptions.',
  );
  expect(pageErrors).toEqual([]);
});
