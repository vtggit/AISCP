// Proving spec for AIERP issue #2188 — the Exceptions screen's
// Signal column and Signal filter read the words of the row's kind:
// a kind named in the kind map keeps its map name whatever the
// row's title is; any other kind answers the row's title, and the
// raw kind only when the title is missing, empty or holds no text
// (whitespace-only, a number or a list); a row without a kind
// shows the dash. The filter carries "All signals" and one entry
// per kind, in the words of the kind's first row, each entry's
// value the kind — a choice finds its rows and is kept when the
// list is read again. A title reaches the page as text, never as
// markup.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE catch-all page.route handler registered
// before bootAs: a plain user signs in through bootAs from
// app/tests/session.js on #/exceptions, the scenario runs, the
// session is cleared and the page loaded again, and the same
// scenario runs as an admin, and a reload after it reads a list of
// two rows of the kind "__proto__". Every page error is recorded.
// The handler answers the list's reads of GET /api/exceptions with
// the current answer — the twelve-row answer until that pass
// swaps it — recording each read's include_snoozed flag; any other
// call answers 404.
//
// The twelve rows, in order: two of the kind month_over_budget,
// both titled "Month over budget"; a known kind (stockout_likely)
// with another title; a known kind (forecast_bias) with no title;
// an unknown kind named constructor; an unknown kind whose title
// holds markup with an onerror handler; a row with no kind; and
// unknown kinds whose title is missing, null, whitespace-only, a
// number or a list.
//
// Proves, as the plain user and again as the admin:
//   * the Signal column reads the expected words, in the answer's
//     order — the map names for the known kinds, the titles for
//     the freeform ones, the raw kind where the title holds no
//     text, the dash for the no-kind row — and nothing of the
//     markup title runs, its cell carrying no element;
//   * the Signal filter offers "All signals" and one entry per
//     kind, in the words of the kind's first row, each entry's
//     value the kind;
//   * choosing "Month over budget" shows its two rows;
//   * after "Show snoozed" has made the screen read the list
//     again, with include_snoozed, the choice and the two rows
//     are still there;
//   * as the admin, a reload whose read answers two rows of the
//     kind "__proto__" leaves the Signal filter one entry for the
//     kind — the words of the kind's first row, its value the
//     kind — not one entry per row;
//   * the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2188 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry,
// so the proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass signs in twice and walks the scenario twice;
// give slow CI runners room without weakening the assertions.
test.setTimeout(60000);

// The markup a title holds: as markup it would load an image whose
// error handler sets window.__issue2188Ran; as text nothing runs.
const MARKUP_TITLE =
  '<img src="nope" onerror="window.__issue2188Ran = true">';

// The twelve rows of the answer, in order: each row's kind and
// title; a definition without its own title key leaves the row's
// title missing.
const ROW_DEFS = [
  { kind: 'month_over_budget', title: 'Month over budget' },
  { kind: 'month_over_budget', title: 'Month over budget' },
  { kind: 'stockout_likely', title: 'A different title' },
  { kind: 'forecast_bias' },
  { kind: 'constructor', title: 'Constructor' },
  { kind: 'markup_kind', title: MARKUP_TITLE },
  { kind: null },
  { kind: 'no_title' },
  { kind: 'null_title', title: null },
  { kind: 'blank_title', title: '   ' },
  { kind: 'number_title', title: 42 },
  { kind: 'list_title', title: ['a', 'b'] },
];

// What the Signal column reads for each row, in the answer's
// order.
const EXPECTED_SIGNALS = [
  'Month over budget',
  'Month over budget',
  'Stockout likely',
  'Forecast bias',
  'Constructor',
  MARKUP_TITLE,
  '\u2014',
  'no_title',
  'null_title',
  'blank_title',
  'number_title',
  'list_title',
];

// The Signal filter's entries: "All signals" first, then one per
// kind in the order the kinds first appear, each reading the words
// of that kind's first row, its value the kind.
const EXPECTED_OPTIONS = [
  ['All signals', ''],
  ['Month over budget', 'month_over_budget'],
  ['Stockout likely', 'stockout_likely'],
  ['Forecast bias', 'forecast_bias'],
  ['Constructor', 'constructor'],
  [MARKUP_TITLE, 'markup_kind'],
  ['no_title', 'no_title'],
  ['null_title', 'null_title'],
  ['blank_title', 'blank_title'],
  ['number_title', 'number_title'],
  ['list_title', 'list_title'],
];

// One row of the list answer: the shared fields, the kind of the
// definition, and its title only when the definition carries one.
function exRow(index) {
  const def = ROW_DEFS[index - 1];
  const row = {
    kind: def.kind,
    severity: index % 2 === 0 ? 'high' : 'medium',
    key: `exc-${index}`,
    item_code: `ITEM-${index}`,
    site_code: 'MAIN',
    detail: `row ${index}`,
    view: null,
    detected_on: '2026-12-20',
    first_seen_on: '2026-12-18',
    new: false,
    snooze_until: null,
    acknowledged: false,
    acknowledged_by_name: null,
    acknowledged_at: null,
  };
  if (Object.prototype.hasOwnProperty.call(def, 'title')) {
    row.title = def.title;
  }
  return row;
}

// The twelve rows of the answer.
const ROWS = ROW_DEFS.map((_, index) => exRow(index + 1));

// The list answer: the twelve rows, their counts.
function listAnswer() {
  return {
    as_of: '2026-12-20',
    counts: {
      high: ROWS.filter((row) => row.severity === 'high').length,
      medium: ROWS.filter((row) => row.severity === 'medium').length,
      acknowledged: 0,
      new: 0,
    },
    rows: ROWS.map((row) => Object.assign({}, row)),
    sources_failed: [],
  };
}

// The read the "__proto__" pass gets: two rows of the kind
// "__proto__", both titled "Prototype kind".
function protoAnswer() {
  const rows = [1, 2].map((index) =>
    Object.assign(exRow(index), {
      kind: '__proto__',
      title: 'Prototype kind',
    })
  );
  return {
    as_of: '2026-12-20',
    counts: {
      high: rows.filter((row) => row.severity === 'high').length,
      medium: rows.filter((row) => row.severity === 'medium').length,
      acknowledged: 0,
      new: 0,
    },
    rows: rows.map((row) => Object.assign({}, row)),
    sources_failed: [],
  };
}

// Mock every /api/* call the screen (and the shell around it) makes
// with one handler, registered before bootAs: the two auth routes
// bootAs adds answer the sign-in before it. GET /api/exceptions
// answers the current list — the twelve rows until ctrl.answer
// replaces them — recording each read's include_snoozed flag; GET
// /api/erp-sources answers no sources, so the screen shows no ERP
// tag or filter; anything else answers 404.
async function mockExceptionsApi(page) {
  const ctrl = { listGets: 0, lastIncludeSnoozed: null, answer: null };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      ctrl.listGets += 1;
      ctrl.lastIncludeSnoozed = url.searchParams.get('include_snoozed') === 'true';
      return route.fulfill({
        status: 200,
        json: ctrl.answer || listAnswer(),
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/erp-sources') {
      return route.fulfill({
        status: 200,
        json: { sources: [], item_sites: [] },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

// The scenario the criteria name: the twelve rows with their
// Signal words in order, the filter's entries, the choice of
// "Month over budget" and its two rows, kept through the list read
// "Show snoozed" makes.
async function runScenario(page, ctrl) {
  const kindFilter = page.locator('[data-testid="exceptions-kind-filter"]');
  const showSnoozed = page.locator('[data-testid="exceptions-show-snoozed"]');
  const rows = page.locator('[data-testid="exceptions-row"]');
  const signalCells = page.locator('[data-testid="exceptions-row"] td.ex-signal');

  // The twelve rows, and the Signal column's words, in order — the
  // no-kind row showing the dash.
  await expect(rows).toHaveCount(12);
  expect(await signalCells.allTextContents()).toEqual(EXPECTED_SIGNALS);

  // The markup title is text: nothing of it runs, and its cell
  // carries no element.
  expect(await page.evaluate(() => window.__issue2188Ran)).toBeUndefined();
  expect(await signalCells.nth(5).locator('img').count()).toBe(0);

  // The filter: "All signals" and one entry per kind, in the words
  // of the kind's first row, each entry's value the kind.
  const options = kindFilter.locator('option');
  expect(await options.allTextContents()).toEqual(
    EXPECTED_OPTIONS.map(([label]) => label),
  );
  expect(
    await options.evaluateAll((list) => list.map((option) => option.value)),
  ).toEqual(EXPECTED_OPTIONS.map(([, value]) => value));

  // Choosing "Month over budget" shows its two rows.
  await kindFilter.selectOption({ label: 'Month over budget' });
  await expect(rows).toHaveCount(2);
  expect(
    await rows.evaluateAll((list) =>
      list.map((tr) => tr.getAttribute('data-row')),
    ),
  ).toEqual(['exc-1', 'exc-2']);

  // "Show snoozed" makes the screen read the list again — with
  // include_snoozed — and the choice and the two rows survive the
  // read.
  const readsBefore = ctrl.listGets;
  await showSnoozed.check();
  await expect.poll(() => ctrl.listGets).toBe(readsBefore + 1);
  expect(ctrl.lastIncludeSnoozed).toBe(true);
  await expect(kindFilter).toHaveValue('month_over_budget');
  await expect(rows).toHaveCount(2);
  expect(
    await rows.evaluateAll((list) =>
      list.map((tr) => tr.getAttribute('data-row')),
    ),
  ).toEqual(['exc-1', 'exc-2']);
}

// The "__proto__" pass, after the admin's scenario: the read
// answers two rows of the kind "__proto__" — the Signal column
// reads the words of each, and the filter carries the kind once.
async function runProtoPass(page, ctrl) {
  ctrl.answer = protoAnswer();
  await page.reload();
  const rows = page.locator('[data-testid="exceptions-row"]');
  const signalCells = rows.locator('td.ex-signal');
  await expect(rows).toHaveCount(2);
  expect(await signalCells.allTextContents()).toEqual([
    'Prototype kind',
    'Prototype kind',
  ]);
  const options = page
    .locator('[data-testid="exceptions-kind-filter"]')
    .locator('option');
  expect(await options.allTextContents()).toEqual([
    'All signals',
    'Prototype kind',
  ]);
  expect(
    await options.evaluateAll((list) => list.map((option) => option.value)),
  ).toEqual(['', '__proto__']);
}

test('issue2188 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockExceptionsApi(page);

  // As the plain user.
  await bootAs(page, '/#/exceptions', 'user');
  await runScenario(page, ctrl);

  // Clear the session, load the page again, and run the same
  // scenario as the admin.
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.reload();
  await bootAs(page, '/#/exceptions', 'admin');
  await runScenario(page, ctrl);

  // A read answering two rows of the kind "__proto__": the filter
  // carries the kind once, not one entry per row.
  await runProtoPass(page, ctrl);

  expect(pageErrors).toEqual([]);
});
