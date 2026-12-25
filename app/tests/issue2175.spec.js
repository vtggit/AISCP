// Proving spec for AIERP issue #2175 — the Exceptions screen keeps
// its place across a redraw: the table region's scroll height and
// the keyboard focus come back through the Shared.placeKeeper
// helper, and a focus that falls back to a row never lands on one
// of its controls.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE page.route handler registered before
// bootAs: an admin signs in through bootAs from
// app/tests/session.js on #/exceptions at 1440x900, and every page
// error is recorded. The handler answers the list's reads of
// GET /api/exceptions with the forty rows the test set — the
// snoozed ones out of the answer while the "Show snoozed" checkbox
// is unticked — and can hold a list read open; it applies the
// writes of PUT /api/exceptions/ack to those rows and can hold a
// write open. Any other call answers 404.
//
// The rows: forty exceptions, the first twenty of one signal, the
// rest of another, each with its own key.
//
// Proves:
//   * acknowledge the thirtieth row with Enter: its button keeps
//     the focus while the write is out; after the list has been
//     read again, the row itself has the focus at the same scroll
//     height (within one pixel); one more Enter there sends
//     nothing; a later redraw of the list puts the row's focus
//     back, the rebuilt row its tabindex of -1;
//   * snooze it with Enter: the thirty-first row has the focus, at
//     the same height; snoozing the last row gives the focus to the
//     new last one; only the three presses sent a write;
//   * the focus put on Refresh while the list is being read is
//     still on Refresh after it;
//   * the Signal filter keeps the focus when it changes, and the
//     list starts at its top; "Show snoozed" keeps the focus
//     across its own list read;
//   * on a page part of its own: a text field keeps the focus and
//     its caret; a control that is disabled in one redraw gets the
//     focus back in the next one; and of two rows whose buttons
//     look the same, the second row's button keeps the focus it
//     has;
//   * at 390x844 the page does not scroll sideways, and the page
//     raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2175 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

const ROWS = 40;

// The key of the row at one-based index, by its signal.
const keyOf = (index) =>
  (index <= 20 ? 'stockout_likely' : 'forecast_bias') + `:ITEM-${index}/MAIN`;

// One row of the list answer: the first twenty of one signal, the
// rest of another, each with its own key.
function exRow(index) {
  return {
    kind: keyOf(index).split(':')[0],
    severity: index % 2 === 0 ? 'high' : 'medium',
    key: keyOf(index),
    item_code: `ITEM-${index}`,
    site_code: 'MAIN',
    title: null,
    detail: `row ${index}`,
    view: null,
    detected_on: '2026-12-18',
    first_seen_on: '2026-12-16',
    new: false,
    snooze_until: null,
    acknowledged: false,
    acknowledged_by_name: null,
    acknowledged_at: null,
  };
}

// Mock every /api/* call the screen (and the shell around it) makes
// with one handler, registered before bootAs: the two auth routes
// bootAs adds answer the sign-in before it. GET /api/exceptions
// answers the rows the test set — the snoozed ones out of the
// answer while "Show snoozed" is unticked — and can be held in
// flight; PUT /api/exceptions/ack applies its acknowledge or
// snooze to the rows and can be held in flight too; anything else
// answers 404.
async function mockExceptionsApi(page) {
  const rows = [];
  for (let index = 1; index <= ROWS; index += 1) {
    rows.push(exRow(index));
  }
  const ctrl = {
    writes: [],
    listGets: 0,
    holdWrite: false,
    holdList: false,
    heldWrites: [],
    heldLists: [],
    listAnswer(includeSnoozed) {
      const visible = rows.filter((row) => includeSnoozed || !row.snooze_until);
      return {
        as_of: '2026-12-18',
        counts: {
          high: visible.filter((row) => row.severity === 'high').length,
          medium: visible.filter((row) => row.severity === 'medium').length,
          acknowledged: visible.filter((row) => row.acknowledged === true).length,
          new: 0,
        },
        rows: visible,
        sources_failed: [],
      };
    },
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'GET' && path === '/api/exceptions') {
      ctrl.listGets += 1;
      const includeSnoozed = url.searchParams.get('include_snoozed') === 'true';
      if (ctrl.holdList) {
        ctrl.heldLists.push({ route, includeSnoozed });
        return; // held: the test answers it, when it answers it
      }
      return route.fulfill({ status: 200, json: ctrl.listAnswer(includeSnoozed) });
    }
    if (request.method() === 'GET' && path === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: { sources: [], item_sites: [] } });
    }
    if (request.method() === 'PUT' && path === '/api/exceptions/ack') {
      const body = JSON.parse(request.postData() || 'null');
      const key = body && typeof body.key === 'string' ? body.key : '';
      ctrl.writes.push(key);
      const row = rows.find((candidate) => candidate.key === key);
      if (row) {
        if (typeof body.snooze_until === 'string' && body.snooze_until !== '') {
          row.snooze_until = body.snooze_until;
        } else {
          row.acknowledged = true;
          row.acknowledged_by_name = 'Admin';
          row.acknowledged_at = '2026-12-18T10:00:00Z';
        }
      }
      if (ctrl.holdWrite) {
        ctrl.heldWrites.push(route);
        return; // held: the test answers it, when it answers it
      }
      return route.fulfill({ status: 200, json: { key: key || null, note: null } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

test('issue2175 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockExceptionsApi(page);
  await bootAs(page, '/#/exceptions', 'admin');

  const scroller = page.locator('#exceptions-root .ex-scroll');
  const table = page.locator('[data-testid="exceptions-table"]');
  const rows = page.locator('[data-testid="exceptions-row"]');
  const kindFilter = page.locator('[data-testid="exceptions-kind-filter"]');
  const showSnoozed = page.locator('[data-testid="exceptions-show-snoozed"]');
  const refresh = page.locator('[data-testid="exceptions-refresh"]');
  const row = (index) => page.locator(`[data-row="${keyOf(index)}"]`);
  const scrollTop = () => scroller.evaluate((el) => el.scrollTop);
  const near = async (height) => {
    expect(Math.abs((await scrollTop()) - height)).toBeLessThanOrEqual(1);
  };

  /* ------------------------- the list is in -------------------------- */
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(ROWS);
  // Every table row carries its exception's key in data-row.
  await expect(row(30)).toHaveCount(1);
  await expect(row(30)).toHaveAttribute('data-row', keyOf(30));
  // Scroll the list down: the height to keep through the redraws.
  await scroller.evaluate((el) => {
    el.scrollTop = 300;
  });
  const base = await scrollTop();
  expect(base).toBeGreaterThan(0);

  /* ------------- acknowledge the thirtieth row with Enter ------------ */
  const ack30 = row(30).locator('[data-testid="exceptions-ack"]');
  await ack30.evaluate((el) => el.focus({ preventScroll: true }));
  await expect(ack30).toBeFocused();
  expect(await scrollTop()).toBe(base); // the focus did not scroll
  ctrl.holdWrite = true;
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldWrites.length).toBe(1);
  // The write is out the door: the button keeps the focus.
  await expect(ack30).toBeFocused();
  expect(await scrollTop()).toBe(base);
  ctrl.heldWrites.shift().fulfill({ status: 200, json: { key: keyOf(30), note: null } });
  // The list is read again: the row is now acknowledged, the button
  // is gone, the row itself has the focus, at the same scroll height.
  await expect(row(30)).toBeFocused();
  await near(base);
  await expect(row(30).locator('[data-testid="exceptions-ack"]')).toHaveCount(0);
  await expect(row(30).locator('[data-testid="exceptions-snooze"]')).toHaveCount(1);

  // One more Enter there sends nothing: the focus is the row's,
  // never a control's.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(ctrl.writes.length).toBe(1);
  await expect(row(30)).toBeFocused();

  // A later redraw of the list puts the row's focus back: the
  // rebuilt row has no tabindex of its own, so the keeper gives it
  // one. Toggling "Show snoozed" reads the list again without the
  // user moving the focus.
  const toggleSnoozed = (checked) =>
    page.evaluate((value) => {
      const box = document.querySelector(
        '[data-testid="exceptions-show-snoozed"]',
      );
      box.checked = value;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    }, checked);
  await toggleSnoozed(true);
  await expect(rows).toHaveCount(ROWS);
  await expect(row(30)).toBeFocused();
  await toggleSnoozed(false);
  await expect(rows).toHaveCount(ROWS);
  await expect(row(30)).toBeFocused();
  // The next steps measure from the list's earlier place.
  await scroller.evaluate((el) => {
    el.scrollTop = 300;
  });

  /* ------------ snooze it with Enter: the thirty-first row ----------- */
  const snooze30 = row(30).locator('[data-testid="exceptions-snooze"]');
  await snooze30.evaluate((el) => el.focus({ preventScroll: true }));
  ctrl.holdWrite = true;
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldWrites.length).toBe(1);
  // The write is out the door: the button keeps the focus.
  await expect(snooze30).toBeFocused();
  expect(await scrollTop()).toBe(base);
  ctrl.heldWrites.shift().fulfill({ status: 200, json: { key: keyOf(30), note: null } });
  // The list is read again without the snoozed row: the row now in
  // its place — the thirty-first — takes the focus, at the same height.
  await expect(row(31)).toBeFocused();
  await near(base);
  await expect(row(30)).toHaveCount(0);
  await expect(rows).toHaveCount(ROWS - 1);

  /* ---------------- snooze the last row: the new last one ------------ */
  const snoozeLast = page
    .locator(`[data-row="${keyOf(ROWS)}"]`)
    .locator('[data-testid="exceptions-snooze"]');
  await snoozeLast.evaluate((el) => el.focus({ preventScroll: true }));
  ctrl.holdWrite = true;
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldWrites.length).toBe(1);
  await expect(snoozeLast).toBeFocused();
  ctrl.heldWrites.shift().fulfill({ status: 200, json: { key: keyOf(ROWS), note: null } });
  // The list got shorter: the focus goes to the new last row.
  await expect(rows.last()).toBeFocused();
  await expect(rows).toHaveCount(ROWS - 2);
  await near(base);
  // Only the three presses sent a write.
  expect(ctrl.writes).toEqual([keyOf(30), keyOf(30), keyOf(ROWS)]);

  /* ------------------------- the user moves on ------------------------ */
  // The focus put on Refresh while the list is being read is still
  // on Refresh after it.
  ctrl.holdList = true;
  await refresh.click();
  await expect.poll(() => ctrl.heldLists.length).toBe(1);
  const heldList = ctrl.heldLists.shift();
  ctrl.holdList = false;
  heldList.route.fulfill({ status: 200, json: ctrl.listAnswer(heldList.includeSnoozed) });
  await expect(rows).toHaveCount(ROWS - 2); // the answer is drawn
  await expect(refresh).toBeFocused();

  /* ------------------------------ the filters ------------------------- */
  // The Signal filter keeps the focus when it changes, and the list
  // starts at its top.
  await scroller.evaluate((el) => {
    el.scrollTop = 300;
  });
  const filterBase = await scrollTop();
  expect(filterBase).toBeGreaterThan(0);
  await kindFilter.evaluate((el) => el.focus({ preventScroll: true }));
  await kindFilter.selectOption('forecast_bias');
  await expect(kindFilter).toBeFocused();
  expect(await scrollTop()).toBe(0);
  // The twenty forecast-bias rows apart from the two snoozed.
  await expect(rows).toHaveCount(18);
  // Back to all signals.
  await kindFilter.selectOption('');
  await expect(rows).toHaveCount(ROWS - 2);
  await expect(kindFilter).toBeFocused();

  // "Show snoozed" keeps the focus across its own list read.
  await showSnoozed.check();
  await expect(showSnoozed).toBeFocused();
  await expect(rows).toHaveCount(ROWS);

  /* --------------------- on a page part of its own -------------------- */
  // A scratch part of the page of its own: its own root, its own
  // scroller, and Shared.placeKeeper bound to the two — the helper,
  // not the screen, is what this proves.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'keeper-fixture';
    root.style.cssText =
      'position:fixed;left:0;right:0;bottom:0;height:180px;z-index:9999;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '.k-scroll');
    const build = (disabled) => {
      root.textContent = '';
      const scrollerEl = document.createElement('div');
      scrollerEl.className = 'k-scroll';
      scrollerEl.style.cssText = 'height:90px;overflow:auto;';
      const appendRow = (name) => {
        const row = document.createElement('div');
        row.setAttribute('data-row', name);
        row.style.height = '120px';
        scrollerEl.appendChild(row);
        return row;
      };
      const textRow = appendRow('r1');
      const input = document.createElement('input');
      input.value = 'playwright';
      input.setAttribute('data-testid', 'k-text');
      textRow.appendChild(input);
      // Two rows whose buttons look the same: same tag, id, name
      // and data-* attributes, in rows apart.
      const twin = (row) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.id = 'k-twin';
        button.name = 'k-twin';
        button.setAttribute('data-action', 'k-twin');
        button.textContent = 'Twin';
        button.disabled = disabled;
        row.appendChild(button);
      };
      twin(appendRow('r2'));
      twin(appendRow('r3'));
      const solo = appendRow('r4');
      const soloButton = document.createElement('button');
      soloButton.type = 'button';
      soloButton.setAttribute('data-testid', 'k-solo');
      soloButton.textContent = 'Solo';
      soloButton.disabled = disabled;
      solo.appendChild(soloButton);
      root.appendChild(scrollerEl);
    };
    window.__keeperRedraw = (disabled) => redraw(() => build(disabled), 'fixture');
    window.__keeperRedraw(false);
  });

  const kxScroll = page.locator('#keeper-fixture .k-scroll');
  const kxInput = page.locator('#keeper-fixture [data-row="r1"] input');
  const kxTwinFirst = page.locator('#keeper-fixture [data-row="r2"] button');
  const kxTwinSecond = page.locator('#keeper-fixture [data-row="r3"] button');
  const kxSolo = page.locator('#keeper-fixture [data-row="r4"] button');

  // A text field keeps the focus and its caret.
  await kxScroll.evaluate((el) => {
    el.scrollTop = 100;
  });
  await kxInput.evaluate((el) => {
    el.focus({ preventScroll: true });
    el.setSelectionRange(4, 7);
  });
  await page.evaluate(() => window.__keeperRedraw(false));
  await expect(kxInput).toBeFocused();
  await expect(kxInput).toHaveJSProperty('selectionStart', 4);
  await expect(kxInput).toHaveJSProperty('selectionEnd', 7);
  await expect(kxScroll).toHaveJSProperty('scrollTop', 100);

  // A control that is disabled in one redraw gets the focus back in
  // the next one; the box keeps its place meanwhile.
  await kxSolo.evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => window.__keeperRedraw(true));
  await expect(kxSolo).toBeDisabled();
  await expect(kxSolo).not.toBeFocused();
  await expect(kxScroll).toHaveJSProperty('scrollTop', 100);
  await page.evaluate(() => window.__keeperRedraw(false));
  await expect(kxSolo).toBeFocused();
  await expect(kxScroll).toHaveJSProperty('scrollTop', 100);

  // Of two rows whose buttons look the same, the second row's button
  // keeps the focus it has.
  await kxTwinSecond.evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => window.__keeperRedraw(false));
  await expect(kxTwinSecond).toBeFocused();
  await expect(kxTwinFirst).not.toBeFocused();

  await page.evaluate(() => {
    document.getElementById('keeper-fixture').remove();
    delete window.__keeperRedraw;
  });

  /* ------------------------ narrow, and no error ---------------------- */
  page.setViewportSize({ width: 390, height: 844 });
  await expect(rows).toHaveCount(ROWS);
  const fit = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));
  expect(fit.docScrollWidth).toBeLessThanOrEqual(390);
  expect(fit.bodyScrollWidth).toBeLessThanOrEqual(390);
  expect(pageErrors).toEqual([]);
});
