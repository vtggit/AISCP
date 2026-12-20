// Proving spec for AIERP issue #2171 — the Expedite screen's
// (#/expedite) Promised cell: a line whose promise is the ERP
// default (promise_is_default exactly true) and whose expected_on
// is a non-empty string keeps its promised date (an em dash
// without one) and gets a span after it — class
// ex-promised-expected, [data-testid="expedite-expected"] — that
// reads "expected <expected_on>", the date days_late counts from,
// on its own line beneath the date in the secondary ink token, its
// tooltip the Releases screen's: "The promised date is the ERP
// default; expected from the supplier's average lead time". Every
// other line's cell stays as it is: a supplier's own promise, a
// promise_is_default that is not exactly true, and a line without
// an expected_on. The column's header, the other columns and the
// draft do not change.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE page.route handler registered before
// bootAs: a planner (role 'user') signs in through bootAs from
// app/tests/session.js on #/expedite at 1440x900, and every page
// error is recorded; the handler answers GET /api/expedite with
// the six lines below and every other call with 404
// {"detail": "Not Found"}.
//
// The lines, each with its expected Promised cell: a default
// promise of 2026-11-20 expected 2026-12-11 (both dates); a
// supplier's own promise (the date alone); a default promise
// without an expected_on (the date alone); a promise_is_default of
// the text "true" (the date alone); an expected_on of
// <img src=x onerror=window.__pwned=1> (shown as text); and a
// default promise without a promised date (an em dash and the
// note).
//
// Proves: the first note has the tooltip and starts beneath its
// date, the fifth column's header still reads "Promised", the
// first row still reads "5 d" late, at 390x844 the page does not
// scroll sideways, there is no img in the view, window.__pwned is
// undefined, and the page raises no error. It ends as a NON-ADMIN
// (role 'user') after a full reload: bootAs signs that user in
// again, the screen still renders its six lines while the view
// carries no admin-only control.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2171 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass walks several states in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The hostile expected_on of the fifth line: it must reach the page
// as text, never as markup.
const HOSTILE = '<img src=x onerror=window.__pwned=1>';

// The expected note's tooltip: the Releases screen's.
const NOTE_TITLE =
  "The promised date is the ERP default; expected from the supplier's average lead time";

// One line of the expedite answer, with the defaults the screen
// renders around the Promised cell.
function exLine(overrides) {
  return Object.assign(
    {
      order_type: 'PO',
      order_nbr: 'PO004101',
      line_nbr: 1,
      item_code: 'AACOMPUT01',
      item_description: null,
      site_code: 'WHOLESALE',
      supplier_code: '4883',
      supplier_name: null,
      vendor_code: null,
      ordered_on: '2026-10-01',
      promised_on: '2026-11-20',
      expected_on: '2026-12-11',
      promise_is_default: true,
      open_units: 100,
      open_value: 420,
      days_late: null,
      on_hand_units: 5,
      days_of_cover: 1,
      projected_stockout_on: null,
      reasons: [],
      supplier_on_time_rate: null,
    },
    overrides || {},
  );
}

// The six lines, in the answer's order, each named for what its
// Promised cell must show.
const LINES = [
  // The ERP default promise with an expected_on: both dates.
  exLine({
    order_nbr: 'PO004101',
    line_nbr: 1,
    days_late: 5,
    reasons: ['late'],
  }),
  // The supplier's own promise: the date alone.
  exLine({
    order_nbr: 'PO004102',
    line_nbr: 2,
    promised_on: '2026-11-25',
    expected_on: '2026-11-25',
    promise_is_default: false,
  }),
  // A default promise without an expected_on: the date alone.
  exLine({
    order_nbr: 'PO004103',
    line_nbr: 3,
    promised_on: '2026-12-01',
    expected_on: null,
  }),
  // A promise_is_default of the text "true": the date alone.
  exLine({
    order_nbr: 'PO004104',
    line_nbr: 4,
    promised_on: '2026-12-02',
    expected_on: '2026-12-15',
    promise_is_default: 'true',
  }),
  // A hostile expected_on: shown as text, never markup.
  exLine({
    order_nbr: 'PO004105',
    line_nbr: 5,
    promised_on: '2026-12-05',
    expected_on: HOSTILE,
  }),
  // A default promise without a promised date: an em dash and the
  // note.
  exLine({
    order_nbr: 'PO004106',
    line_nbr: 6,
    promised_on: null,
    expected_on: '2026-12-10',
  }),
];

test('issue2171 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The mock's state: the expedite read count.
  const ctrl = { expediteGets: 0 };

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes: GET /api/expedite answers the six lines
  // above (each read counted), every other call 404
  // {"detail": "Not Found"}, the supplier-risk read among them.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/expedite') {
      ctrl.expediteGets += 1;
      return route.fulfill({
        status: 200,
        json: { as_of: '2026-12-20', lines: LINES, stale_excluded: 0 },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/expedite', 'user');

  const table = page.locator('[data-testid="expedite-table"]');
  const rows = page.locator('tr.ex-row');
  const notes = page.locator('[data-testid="expedite-expected"]');

  // The planner's view renders its six lines.
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(6);
  expect(pageErrors).toEqual([]);

  // The fifth column's header still reads "Promised".
  const headers = await page
    .locator('[data-testid="expedite-table"] thead th')
    .allTextContents();
  expect(headers[4]).toBe('Promised');

  // The first row still reads "5 d" late.
  await expect(rows.nth(0).locator('.ex-cell-late')).toHaveText('5 d');

  // The six cells: the default promise with an expected_on shows
  // both dates, every other combination the date (or em dash)
  // alone, the hostile expected_on as text.
  const cells = await rows.locator('td.ex-cell-promised').allTextContents();
  expect(cells).toEqual([
    '2026-11-20expected 2026-12-11',
    '2026-11-25',
    '2026-12-01',
    '2026-12-02',
    '2026-12-05expected ' + HOSTILE,
    '\u2014expected 2026-12-10',
  ]);

  // The notes: the first line, the hostile one and the line
  // without a promised date — never the supplier's own promise,
  // the missing expected_on or the "true" text.
  await expect(notes).toHaveCount(3);
  await expect(notes).toHaveText([
    'expected 2026-12-11',
    'expected ' + HOSTILE,
    'expected 2026-12-10',
  ]);
  await expect(notes.first()).toHaveClass('ex-promised-expected');
  await expect(notes.first()).toHaveAttribute('title', NOTE_TITLE);

  // The first note starts beneath its date, in the secondary ink
  // token: the note's top is not above the date text's bottom, and
  // its colour is the one a probe set to --color-ink-2 resolves
  // to.
  const noteGeom = await page.evaluate(() => {
    const note = document.querySelector(
      'tr[data-row-id="0"] [data-testid="expedite-expected"]',
    );
    if (!note) {
      return null;
    }
    const cell = note.closest('td');
    const dateNode = cell && cell.firstChild;
    if (!dateNode || dateNode.nodeType !== Node.TEXT_NODE) {
      return null;
    }
    const range = document.createRange();
    range.selectNodeContents(dateNode);
    const date = range.getBoundingClientRect();
    const box = note.getBoundingClientRect();
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-ink-2)';
    probe.style.position = 'absolute';
    probe.style.left = '-9999px';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const tokenColor = getComputedStyle(probe).color;
    probe.remove();
    return {
      display: getComputedStyle(note).display,
      noteTop: box.top,
      dateBottom: date.bottom,
      noteColor: getComputedStyle(note).color,
      tokenColor,
    };
  });
  expect(noteGeom).not.toBeNull();
  expect(noteGeom.display).toBe('block');
  expect(noteGeom.noteTop).toBeGreaterThanOrEqual(noteGeom.dateBottom - 0.5);
  expect(noteGeom.noteColor).toBe(noteGeom.tokenColor);

  // The hostile expected_on reached the page as text: no img in the
  // view, and the onerror never ran.
  await expect(page.locator('#view-expedite img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  expect(pageErrors).toEqual([]);

  /* ------------- 390x844: no sideways page scroll --------------- */
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(table).toBeVisible();
  const narrowScrollWidth = await page.evaluate(
    () => document.documentElement.scrollWidth,
  );
  expect(narrowScrollWidth).toBeLessThanOrEqual(390);
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' ------- */
  // The planner pass's session would auto-boot the app on the
  // reload, so the shell signs out first; bootAs then signs the page
  // back in through the development token card with the one role
  // 'user'.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#signout-button');
  await page.reload();
  await bootAs(page, '/#/expedite', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');

  // The screen still renders for the non-admin: the six lines and
  // their notes ...
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(6);
  await expect(notes).toHaveCount(3);
  await expect(rows.nth(0).locator('.ex-cell-late')).toHaveText('5 d');
  // ... the Draft request button, which every signed-in user gets,
  // is still on every row ...
  await expect(rows.locator('[data-testid="expedite-draft-open"]')).toHaveCount(6);
  // ... and the view carries no admin-only control.
  await expect(page.locator('#view-expedite [data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
});
