// AIERP issue #2062 — the Exceptions view's load error says what
// failed, with the server's message and a Retry.
//
// A failed list read shows "Couldn't load the exceptions: <the
// server's message>." in a role="alert" block with a Retry button
// that reads the list again; the toolbar's Refresh still reads who
// is signed in as well. A non-200 answer with a non-JSON body reads
// through the API client's "Request failed (500).", and an answer
// that is not a list of rows reads the bare line. The proof walks:
//   1. 503 {"detail": "The database is unavailable."} → the line, the
//      alert, the Retry button, and no table;
//   2. Retry click → the table with its one row, no line, no alert;
//   3. a plain-text 500 via the toolbar Refresh →
//      "Couldn't load the exceptions: Request failed (500).";
//   4. a 200 answering {"rows": "none"} via Retry →
//      "Couldn't load the exceptions." with Retry still there;
//   5. Retry click → the row again, no alert.
// The page raises no error throughout.
//
// One top-level test titled "issue2062 freeform" (see issue800.spec.js
// for why: the merge gate builds junit nodeids from the test title).

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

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
      acknowledged_by_name: null,
      acknowledged_at: null,
      snooze_until: null,
    },
  ],
  sources_failed: [],
};

test('issue2062 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.setViewportSize({ width: 1440, height: 900 });

  // The Exceptions list answer is steerable per step and counted;
  // every other /api/* call answers 404 (the boot handler owns the
  // two auth paths, registered by bootAs after this one).
  const ctrl = {
    exceptionsAnswer: { status: 503, json: { detail: 'The database is unavailable.' } },
    exceptionsGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/exceptions') {
      ctrl.exceptionsGets += 1;
      const answer = ctrl.exceptionsAnswer;
      if (answer && typeof answer === 'object' && 'status' in answer) {
        return route.fulfill({
          status: answer.status,
          contentType: answer.contentType || 'application/json',
          body: answer.body !== undefined ? answer.body : JSON.stringify(answer.json),
        });
      }
      return route.fulfill({ status: 200, json: answer });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '#/exceptions', 'admin');

  await expect(page.locator('#view-exceptions')).toBeVisible();

  const loadError = page.locator('[data-testid="exceptions-load-error"]');
  const retry = page.locator('[data-testid="exceptions-retry"]');
  const table = page.locator('[data-testid="exceptions-table"]');
  const rows = page.locator('[data-testid="exceptions-row"]');

  // Step 1: the 503 line, the alert, the Retry button, no table.
  await expect(loadError).toHaveText(
    "Couldn't load the exceptions: The database is unavailable.",
  );
  await expect(page.locator('#exceptions-root [role="alert"]')).toHaveCount(1);
  await expect(page.locator('[role="alert"] [data-testid="exceptions-load-error"]')).toHaveCount(1);
  await expect(page.locator('[role="alert"] [data-testid="exceptions-retry"]')).toHaveText('Retry');
  await expect(table).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Step 2: the rows answer, Retry clicked — the table is back.
  const getsBeforeRetry = ctrl.exceptionsGets;
  ctrl.exceptionsAnswer = ROWS_ANSWER;
  await retry.click();
  await expect.poll(() => ctrl.exceptionsGets).toBe(getsBeforeRetry + 1);
  await expect(rows).toHaveCount(1);
  await expect(loadError).toHaveCount(0);
  await expect(page.locator('#exceptions-root [role="alert"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Step 3: a plain-text 500 via the toolbar Refresh — the API
  // client's own message, in the same line.
  ctrl.exceptionsAnswer = {
    status: 500,
    contentType: 'text/plain',
    body: 'Internal Server Error',
  };
  await page.locator('[data-testid="exceptions-refresh"]').click();
  await expect(loadError).toHaveText(
    "Couldn't load the exceptions: Request failed (500).",
  );
  await expect(page.locator('#exceptions-root [role="alert"]')).toHaveCount(1);
  await expect(table).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Step 4: a 200 that is not a list of rows — the bare line, Retry
  // still there.
  const getsBeforeBadRows = ctrl.exceptionsGets;
  ctrl.exceptionsAnswer = { rows: 'none' };
  await retry.click();
  await expect.poll(() => ctrl.exceptionsGets).toBe(getsBeforeBadRows + 1);
  await expect(loadError).toHaveText("Couldn't load the exceptions.");
  await expect(retry).toHaveText('Retry');
  await expect(table).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Step 5: the rows answer again — the table, and no alert.
  const getsBeforeFinal = ctrl.exceptionsGets;
  ctrl.exceptionsAnswer = ROWS_ANSWER;
  await retry.click();
  await expect.poll(() => ctrl.exceptionsGets).toBe(getsBeforeFinal + 1);
  await expect(rows).toHaveCount(1);
  await expect(loadError).toHaveCount(0);
  await expect(page.locator('#exceptions-root [role="alert"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
