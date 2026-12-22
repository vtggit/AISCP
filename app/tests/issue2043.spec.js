// Proving spec for AIERP issue #2043 — the "Push to ERP" screen
// (#/writeback) keeps its selection honest as the preview's answers
// change: each preview answer keeps in the selection only the pairs
// whose row in that answer is writable, so a pair that was written,
// or is blocked now, leaves the selection; a 403 keeps the selection
// as it is, since nothing was written; and any other push failure
// reads the preview, the history and the record again, since the push
// may have written some pairs before it failed.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: GET /api/parameter-writeback/preview answers
// the preview the test set last — rows for ITEM-A, ITEM-B and
// ITEM-C at site WH1, each with a decision, an acumatica source,
// current and proposed figures, a decision basis and writable, a
// blocked row carrying the blocked_reason "No ERP mapping for this
// item", count and writable_count matching the rows; GET
// /api/parameter-writeback/history answers []; GET
// /api/parameter-writeback/record answers 404; POST
// /api/parameter-writeback/confirm records its body, answers the
// failure the test set, once, when one is set, otherwise every pair
// it was sent comes back written. Every other path answers 404. The
// reads the handler answers are counted. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, on #/writeback at
// 1440x900, and every page error is recorded.
//
// Proves:
//   * with all three rows writable the table shows three rows, and
//     once the record has been read the counts of the three reads are
//     noted;
//   * a push that fails — ITEM-A and ITEM-B ticked, the confirm set
//     to answer 500 and the preview set to list ITEM-B and ITEM-C
//     only, as after ITEM-A was written — opens the panel with
//     "Write the reorder point and max of 2 item-sites into the ERP?", confirms exactly the
//     two ticked pairs, then reads the preview, the history and the
//     record each exactly once more, and shows two rows, none for
//     ITEM-A, the message "The push could not be completed.",
//     ITEM-B ticked and ITEM-C not;
//   * a row blocked — ITEM-C ticked, the preview set to show ITEM-B
//     blocked, Refresh reading it once — ITEM-B's row shows "No ERP
//     mapping for this item" and has no checkbox, ITEM-C is ticked,
//     the panel reads "Write the reorder point and max of 1 item-site into the ERP?", and
//     Cancel closes it;
//   * writable again — the preview set to show ITEM-B writable,
//     Refresh reading it once — ITEM-B's row reads "Ready" with its
//     checkbox not ticked, ITEM-C is ticked, the panel reads "Write the
//     reorder point and max of 1 item-site into the ERP?", and Confirm
//     sends exactly
//     ITEM-C's pair; the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2043 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// A blocked row's status.
const BLOCKED_REASON = 'No ERP mapping for this item';

// One preview answer: the given items at site WH1, in the given
// order, each with a decision, an acumatica source, current and
// proposed figures, a decision basis and writable; a not-writable row
// carries the blocked_reason. count and writable_count match the rows.
function previewFor(entries) {
  const rows = entries.map((entry) => {
    const itemCode = entry[0];
    const writable = entry[1];
    return {
      item_code: itemCode,
      site_code: 'WH1',
      decision_id: 'dec-' + itemCode,
      decided_at: '2026-12-01T08:00:00Z',
      money_at_stake: 100,
      source_system: 'acumatica',
      current_reorder_point: 10,
      current_max_qty: 30,
      proposed_reorder_point: 14,
      proposed_max_qty: 34,
      basis: 'decision',
      writable,
      blocked_reason: writable ? null : BLOCKED_REASON,
    };
  });
  return {
    rows,
    count: rows.length,
    writable_count: rows.filter((row) => row.writable).length,
  };
}

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes: the preview answers the preview the test set last
// (ctrl.preview); the history answers []; the record answers 404; the
// confirm records its body, answers the failure the test set
// (ctrl.confirmFailure), once, when one is set, otherwise every pair
// it was sent comes back written; everything else answers 404. The
// reads the handler answers are counted.
async function mockWritebackApi(page) {
  const ctrl = {
    preview: null,
    previewGets: 0,
    historyGets: 0,
    recordGets: 0,
    confirmBodies: [],
    confirmFailure: null,
  };

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (pathname === '/api/parameter-writeback/preview') {
      ctrl.previewGets += 1;
      return route.fulfill({ status: 200, json: ctrl.preview });
    }
    if (pathname === '/api/parameter-writeback/history') {
      ctrl.historyGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (pathname === '/api/parameter-writeback/record') {
      ctrl.recordGets += 1;
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (
      pathname === '/api/parameter-writeback/confirm' &&
      request.method() === 'POST'
    ) {
      let body = null;
      try {
        body = request.postDataJSON();
      } catch (error) {
        // An unparsable body: the recorded null is the failure's proof.
      }
      ctrl.confirmBodies.push(body);
      if (ctrl.confirmFailure) {
        const failure = ctrl.confirmFailure;
        ctrl.confirmFailure = null;
        return route.fulfill(failure);
      }
      const items = body && Array.isArray(body.items) ? body.items : [];
      const results = items.map((item) => ({
        item_code: item && item.item_code,
        site_code: item && item.site_code,
        outcome: 'written',
        reason: null,
        before: null,
        after: null,
      }));
      return route.fulfill({
        status: 200,
        json: {
          results,
          written: results.length,
          unchanged: 0,
          failed: 0,
          skipped: 0,
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue2043 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const ctrl = await mockWritebackApi(page);
  // The screen opens with all three rows writable.
  ctrl.preview = previewFor([
    ['ITEM-A', true],
    ['ITEM-B', true],
    ['ITEM-C', true],
  ]);
  page.setViewportSize({ width: 1440, height: 900 });
  await bootAs(page, '/#/writeback', 'admin');

  const rows = page.locator('[data-testid="writeback-table"] tbody tr');
  const pushBtn = page.locator('[data-testid="writeback-push"]');
  const confirmPanel = page.locator('[data-testid="writeback-confirm-panel"]');
  const confirmMsg = page.locator(
    '[data-testid="writeback-confirm-panel"] .wb-confirm-msg',
  );
  const confirmBtn = page.locator('[data-testid="writeback-confirm"]');
  const cancelBtn = page.locator('[data-testid="writeback-cancel"]');
  const refresh = page.locator('[data-testid="writeback-refresh"]');
  const pushError = page.locator('[data-testid="writeback-push-error"]');
  const selectOf = (row) => row.locator('[data-testid="writeback-select"]');

  // --- the screen --------------------------------------------------------
  // With all three rows writable, the table shows three rows — and
  // once the admin's answer has landed, the three checkboxes are up.
  await expect(rows).toHaveCount(3);
  await expect(page.locator('[data-testid="writeback-select"]')).toHaveCount(3);
  // Once the record has been read, the counts of the three reads are
  // noted.
  await expect.poll(() => ctrl.recordGets).toBe(1);
  const previewGets0 = ctrl.previewGets;
  const historyGets0 = ctrl.historyGets;
  const recordGets0 = ctrl.recordGets;
  expect(previewGets0).toBe(1);
  expect(historyGets0).toBe(1);
  expect(recordGets0).toBe(1);
  expect(pageErrors).toEqual([]);

  // --- a push that fails ---------------------------------------------------
  // ITEM-A and ITEM-B are ticked; the confirm is set to answer 500,
  // and the preview to list ITEM-B and ITEM-C only, as after ITEM-A
  // was written.
  await selectOf(rows.nth(0)).check();
  await selectOf(rows.nth(1)).check();
  ctrl.confirmFailure = { status: 500, json: { detail: 'boom' } };
  ctrl.preview = previewFor([
    ['ITEM-B', true],
    ['ITEM-C', true],
  ]);
  // Push opens the panel ...
  await pushBtn.click();
  await expect(confirmPanel).toBeVisible();
  await expect(confirmMsg).toHaveText(
    "Write the reorder point and max of 2 item-sites into the ERP? This changes the ERP's planning parameters.",
  );
  // ... and Confirm sends exactly the two ticked pairs.
  await confirmBtn.click();
  await expect.poll(() => ctrl.confirmBodies.length).toBe(1);
  expect(ctrl.confirmBodies[0]).toEqual({
    items: [
      { item_code: 'ITEM-A', site_code: 'WH1' },
      { item_code: 'ITEM-B', site_code: 'WH1' },
    ],
  });

  // The lists again: the preview, the history and the record are each
  // read exactly once more.
  await expect.poll(() => ctrl.previewGets).toBe(previewGets0 + 1);
  await expect.poll(() => ctrl.historyGets).toBe(historyGets0 + 1);
  await expect.poll(() => ctrl.recordGets).toBe(recordGets0 + 1);
  // The table shows two rows, none for ITEM-A ...
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('td').nth(1)).toHaveText('ITEM-B / WH1');
  await expect(rows.nth(1).locator('td').nth(1)).toHaveText('ITEM-C / WH1');
  await expect(
    page.locator('[data-testid="writeback-table"]'),
  ).not.toContainText('ITEM-A');
  // ... the message reads the generic failure, ITEM-B is ticked and
  // ITEM-C is not.
  await expect(pushError).toHaveText('The push could not be completed.');
  await expect(selectOf(rows.nth(0))).toBeChecked();
  await expect(selectOf(rows.nth(1))).not.toBeChecked();
  expect(pageErrors).toEqual([]);

  // --- a row blocked ---------------------------------------------------------
  // ITEM-C is ticked, the preview is set to show ITEM-B blocked, and
  // Refresh reads it once.
  await selectOf(rows.nth(1)).check();
  ctrl.preview = previewFor([
    ['ITEM-B', false],
    ['ITEM-C', true],
  ]);
  const previewGetsBeforeBlocked = ctrl.previewGets;
  await refresh.click();
  await expect.poll(() => ctrl.previewGets).toBe(previewGetsBeforeBlocked + 1);
  // ITEM-B's row shows the blocked reason and has no checkbox, and
  // ITEM-C is ticked.
  await expect(rows.nth(0).locator('td').nth(1)).toHaveText('ITEM-B / WH1');
  await expect(rows.nth(0).locator('td').nth(6)).toHaveText(BLOCKED_REASON);
  await expect(rows.nth(0).locator('[data-testid="writeback-select"]')).toHaveCount(0);
  await expect(selectOf(rows.nth(1))).toBeChecked();
  // Push opens the panel with the one ticked row ...
  await pushBtn.click();
  await expect(confirmMsg).toHaveText(
    "Write the reorder point and max of 1 item-site into the ERP? This changes the ERP's planning parameters.",
  );
  // ... and Cancel closes it.
  await cancelBtn.click();
  await expect(confirmPanel).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- writable again ----------------------------------------------------------
  // The preview is set to show ITEM-B writable, and Refresh reads it
  // once.
  ctrl.preview = previewFor([
    ['ITEM-B', true],
    ['ITEM-C', true],
  ]);
  const previewGetsBeforeReady = ctrl.previewGets;
  await refresh.click();
  await expect.poll(() => ctrl.previewGets).toBe(previewGetsBeforeReady + 1);
  // ITEM-B's row reads "Ready" and has its checkbox, not ticked, and
  // ITEM-C is ticked.
  await expect(rows.nth(0).locator('td').nth(1)).toHaveText('ITEM-B / WH1');
  await expect(rows.nth(0).locator('td').nth(6)).toHaveText('Ready');
  await expect(rows.nth(0).locator('[data-testid="writeback-select"]')).toHaveCount(1);
  await expect(selectOf(rows.nth(0))).not.toBeChecked();
  await expect(selectOf(rows.nth(1))).toBeChecked();
  // Push opens the panel with the one ticked row ...
  await pushBtn.click();
  await expect(confirmMsg).toHaveText(
    "Write the reorder point and max of 1 item-site into the ERP? This changes the ERP's planning parameters.",
  );
  // ... and Confirm sends exactly the ticked pair.
  await confirmBtn.click();
  await expect.poll(() => ctrl.confirmBodies.length).toBe(2);
  expect(ctrl.confirmBodies[1]).toEqual({
    items: [{ item_code: 'ITEM-C', site_code: 'WH1' }],
  });
  expect(pageErrors).toEqual([]);
});
