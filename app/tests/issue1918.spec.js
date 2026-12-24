// Proving spec for AIERP issue #1918 — the Overview view's abc and
// exceptions panels: the "Value by class" card moves out of
// app/js/overview.js into a module of its own, app/js/overview-abc.js,
// and the "Exceptions today" card moves into
// app/js/overview-exceptions.js; each registers itself on
// window.OverviewPanels under its name, and the view's PANEL_NAMES
// lists the six panels — abc, exceptions, supply, overrides, work,
// grants — in the order their cards stand. The region dispatch calls
// the attached panels where it called the two cards, and boot calls
// attachPanels() where it called ensureAbcSection().
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the decisions summary with
// zero totals, the reorder point, excess and stockout lists empty,
// no released orders, the class answer (a total annual value of
// 1000000, class A's 2 item-sites worth 800000, B's 3 worth 150000
// and C's 5 worth 50000, and 4 unclassified), the exceptions answer
// (2 high, 5 medium, 1 acknowledged and 3 new, with four rows, of
// which the second is acknowledged and the third names no item and
// no site), and the exceptions' measure (6 proposed of 8
// acknowledged) — each of the three or a 500 while the test asks
// for one; a 404 for anything else, so the other four cards are
// removed. The sign-in goes through bootAs in app/tests/session.js,
// as an admin, on #/overview, and every page error is recorded.
//
// Proves, at 1440x900:
//   * with the panels: window.OverviewPanels.abc and
//     window.OverviewPanels.exceptions are registered, with the
//     region ids ov-region-abc and ov-region-exceptions; the ABC
//     card's title reads "Value by class", its three rows read
//     "A", "2", "$800,000" and "80%", "B", "3", "$150,000" and
//     "15%", and "C", "5", "$50,000" and "5%", and its note reads
//     "4 item-sites have no class (no demand, no cost or no
//     recommendation)."; the exceptions card's title reads
//     "Exceptions today", its counts line reads "2 high · 5 medium ·
//     1 acknowledged" and its next line "3 new today", its list
//     holds the three unacknowledged rows in the answer's order
//     (the one without codes as "<title>: <detail>"), its measure
//     line reads "AISCP had proposed the answer for 6 of 8
//     acknowledgements (75%)" and its link goes to #/exceptions;
//     the container holds, in order, the tiles, the list cards, the
//     attention region, the Released orders card, the ABC card and
//     the exceptions card; exactly one read of each of the three
//     went out; with the class read failing,
//     window.Overview.invalidate() and then window.Overview.activate()
//     remove the ABC card and keep the exceptions card, right after
//     the Released orders card; with the read answering again, the
//     same calls bring the ABC card back to its place; the same
//     holds the other way round for the exceptions read; with only
//     the measure read failing, the same calls keep the exceptions
//     card and leave its measure line out; window.Overview.reset()
//     removes both cards and the next window.Overview.activate()
//     brings them back in order; the page raises no error;
//   * without them: a second page aborts its requests for
//     js/overview-abc.js and js/overview-exceptions.js — the three
//     value tiles render and the attention list reads "Nothing needs
//     a decision right now."; there is neither card and neither
//     panel registered; window.Overview.reset() and then
//     window.Overview.activate() read the summary again, the
//     attention list still renders, and the container holds the
//     tiles, the list cards, the attention region and the
//     Released orders card; none of the three reads goes out, and the
//     page raises no error;
//   * the view's source: app/js/overview.js declares none of the
//     moved functions ensureAbcSection, removeAbcSection,
//     abcAnswerValid, abcClassSum, renderAbc,
//     ensureExceptionsSection, removeExceptionsSection,
//     exceptionsAnswerValid, exceptionsRowText,
//     exceptionsMeasureValid, exceptionsMeasureText and
//     renderExceptions, and no variable named ABC_PATH,
//     ABC_REGION_ID, ABC_CLASSES, EXCEPTIONS_PATH,
//     EXCEPTIONS_PROPOSALS_PATH, EXCEPTIONS_REGION_ID or
//     EXCEPTIONS_TOP_LIMIT.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1918 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass runs two full page boots; give slow CI runners
// room without weakening the assertions.
test.setTimeout(90000);

// The decisions summary with zero totals.
const SUMMARY = {
  total: {
    accepted: { money: 0, count: 0 },
    applied: { money: 0, count: 0 },
    outstanding: { money: 0, count: 0 },
  },
  drift: {},
  excess: {},
  stockout: {},
};

// The Released orders card answer: nothing released.
const RELEASES_NONE = {
  as_of: '2026-12-06',
  orders: [],
  counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
};

// The class answer: a total annual value of 1000000, class A's 2
// item-sites worth 800000, B's 3 worth 150000 and C's 5 worth 50000,
// and 4 unclassified item-sites.
const ABC = {
  total_annual_value: 1000000,
  counts: { A: 2, B: 3, C: 5, unclassified: 4 },
  rows: [
    { abc_class: 'A', annual_value: 500000 },
    { abc_class: 'A', annual_value: 300000 },
    { abc_class: 'B', annual_value: 100000 },
    { abc_class: 'B', annual_value: 30000 },
    { abc_class: 'B', annual_value: 20000 },
    { abc_class: 'C', annual_value: 20000 },
    { abc_class: 'C', annual_value: 10000 },
    { abc_class: 'C', annual_value: 10000 },
    { abc_class: 'C', annual_value: 5000 },
    { abc_class: 'C', annual_value: 5000 },
    { abc_class: null, annual_value: null },
    { abc_class: null, annual_value: null },
    { abc_class: null, annual_value: null },
    { abc_class: null, annual_value: null },
  ],
};

// The card's rows read the criterion's strings, in row order.
const EXPECTED_ABC_ROWS = [
  ['A', '2', '$800,000', '80%'],
  ['B', '3', '$150,000', '15%'],
  ['C', '5', '$50,000', '5%'],
];
const ABC_NOTE =
  '4 item-sites have no class (no demand, no cost or no recommendation).';

// The exceptions answer: 2 high, 5 medium, 1 acknowledged and 3 new,
// with four rows, of which the second is acknowledged and the third
// names no item and no site.
const EXCEPTIONS = {
  counts: { high: 2, medium: 5, acknowledged: 1, new: 3 },
  rows: [
    {
      title: 'Demand stopped',
      detail: 'No demand for 40 days',
      item_code: 'ITM-100',
      site_code: 'S1',
      acknowledged: false,
    },
    {
      title: 'Dead stock',
      detail: 'Never moved',
      item_code: 'ITM-200',
      site_code: 'S2',
      acknowledged: true,
    },
    {
      title: 'No cost recorded',
      detail: 'No cost, so no recommendation',
      item_code: null,
      site_code: null,
      acknowledged: false,
    },
    {
      title: 'Recommendation lapsed',
      detail: 'Older than 90 days',
      item_code: 'ITM-300',
      site_code: 'S3',
      acknowledged: false,
    },
  ],
  sources_failed: [],
};

// The exceptions' measure: 6 proposed of 8 acknowledged.
const MEASURE = { acknowledged: 8, proposed: 6 };

// The card's list holds the three unacknowledged rows, in the
// answer's order, the one without codes as "<title>: <detail>".
const EXPECTED_EXCEPTION_ROWS = [
  'Demand stopped \u2014 ITM-100 / S1: No demand for 40 days',
  'No cost recorded: No cost, so no recommendation',
  'Recommendation lapsed \u2014 ITM-300 / S3: Older than 90 days',
];
const EXCEPTIONS_COUNTS = '2 high \u00b7 5 medium \u00b7 1 acknowledged';
const MEASURE_LINE =
  'AISCP had proposed the answer for 6 of 8 acknowledgements (75%)';

// Mock every /api/* call: the decisions summary, the three decision
// lists, the released orders, the class answer (a 500 while
// ctrl.abcFailing), the exceptions answer (a 500 while
// ctrl.exceptionsFailing), the exceptions' measure (a 500 while
// ctrl.measureFailing) and a 404 for anything else. Records the
// summary and the three cards' reads so the spec can count them. The
// caller registers this before bootAs's auth routes.
async function mockOverviewApi(page) {
  const ctrl = { abcFailing: false, exceptionsFailing: false, measureFailing: false };
  const api = { summaryGets: 0, abcGets: 0, exceptionsGets: 0, measureGets: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === '/api/decisions/summary' && method === 'GET') {
      api.summaryGets += 1;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SUMMARY)) });
    }
    if (
      method === 'GET' &&
      (url.pathname === '/api/drift' ||
        url.pathname === '/api/excess' ||
        url.pathname === '/api/stockout')
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/aggregate/releases' && method === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(RELEASES_NONE)) });
    }
    if (url.pathname === '/api/abc' && method === 'GET') {
      api.abcGets += 1;
      if (ctrl.abcFailing) {
        return route.fulfill({ status: 500, json: { detail: 'abc down' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ABC)) });
    }
    if (url.pathname === '/api/exceptions' && method === 'GET') {
      api.exceptionsGets += 1;
      if (ctrl.exceptionsFailing) {
        return route.fulfill({ status: 500, json: { detail: 'exceptions down' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(EXCEPTIONS)) });
    }
    if (url.pathname === '/api/exceptions/proposals' && method === 'GET') {
      api.measureGets += 1;
      if (ctrl.measureFailing) {
        return route.fulfill({ status: 500, json: { detail: 'measure down' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(MEASURE)) });
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } });
  });
  return { api, ctrl };
}

// The container's direct children, in order, by their id (or class,
// for the two that have none). The spec polls it: each card whose read
// gets the catch-all 404 leaves the container only when that answer
// lands, and under load that can trail the checks before the order.
function containerOrder(page) {
  return page.evaluate(() => {
    const container = document.querySelector('#view-overview .ov');
    return Array.from(container.children).map((child) => {
      if (child.id) {
        return child.id;
      }
      if (child.classList.contains('ov-attention')) {
        return 'ov-attention';
      }
      return child.className;
    });
  });
}

test('issue1918 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panels ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const { api, ctrl } = await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // The panels registered themselves on window.OverviewPanels under
  // their names, with the region ids the criterion names.
  const panels = await page.evaluate(() => ({
    abc: Boolean(window.OverviewPanels && window.OverviewPanels.abc),
    exceptions: Boolean(window.OverviewPanels && window.OverviewPanels.exceptions),
  }));
  expect(panels).toEqual({ abc: true, exceptions: true });
  const regionIds = await page.evaluate(() => [
    window.OverviewPanels.abc.regionId,
    window.OverviewPanels.exceptions.regionId,
  ]);
  expect(regionIds).toEqual(['ov-region-abc', 'ov-region-exceptions']);

  // The ABC card's title, its three rows and its note read the
  // criterion's strings.
  await expect(page.locator('#ov-region-abc .ov-abc-title')).toHaveText('Value by class');
  const abcRows = await page
    .locator('#ov-region-abc .ov-abc-table tbody tr')
    .evaluateAll((rows) => rows.map((row) => Array.from(row.cells).map((cell) => cell.textContent)));
  expect(abcRows).toEqual(EXPECTED_ABC_ROWS);
  await expect(page.locator('#ov-region-abc .ov-abc-note')).toHaveText(ABC_NOTE);

  // The exceptions card's title, counts line, its next line, its
  // list and its measure line read the criterion's strings, and its
  // link goes to #/exceptions.
  await expect(page.locator('#ov-region-exceptions .ov-exceptions-title')).toHaveText(
    'Exceptions today',
  );
  await expect(page.locator('#ov-region-exceptions .ov-exceptions-counts')).toHaveText(
    EXCEPTIONS_COUNTS,
  );
  await expect(page.locator('#ov-region-exceptions .ov-exceptions-new')).toHaveText(
    '3 new today',
  );
  const exceptionRows = await page
    .locator('#ov-region-exceptions .ov-exceptions-top li')
    .evaluateAll((items) => items.map((item) => item.textContent));
  expect(exceptionRows).toEqual(EXPECTED_EXCEPTION_ROWS);
  await expect(
    page.locator('#ov-region-exceptions [data-testid="ov-exceptions-measure"]'),
  ).toHaveText(MEASURE_LINE);
  const openHref = await page
    .locator('#ov-region-exceptions .ov-exceptions-open')
    .getAttribute('href');
  expect(openHref).toBe('#/exceptions');

  // The container holds, in order, the tiles, the list cards, the
  // attention region, the Released orders card, the ABC card and
  // the exceptions card (the other four cards are gone after
  // their 404).
  await expect.poll(() => containerOrder(page)).toEqual([
    'ov-region-tiles',
    'ov-cards',
    'ov-attention',
    'ov-region-releases',
    'ov-region-abc',
    'ov-region-exceptions',
  ]);

  // Exactly one read of each of the three went out.
  await expect.poll(() => api.abcGets).toBe(1);
  await expect.poll(() => api.exceptionsGets).toBe(1);
  await expect.poll(() => api.measureGets).toBe(1);
  expect(api.abcGets).toBe(1);
  expect(api.exceptionsGets).toBe(1);
  expect(api.measureGets).toBe(1);

  // With the class read failing, invalidate and then activate remove
  // the ABC card and keep the exceptions card, right after the
  // Released orders card.
  ctrl.abcFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-abc')).toHaveCount(0);
  await expect(page.locator('#ov-region-releases + #ov-region-exceptions')).toHaveCount(1);

  // With the read answering again, the same calls bring the ABC card
  // back to its place, before the exceptions card.
  ctrl.abcFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-releases + #ov-region-abc')).toHaveCount(1);
  await expect(page.locator('#ov-region-abc .ov-abc-title')).toHaveText('Value by class');
  await expect(page.locator('#ov-region-abc + #ov-region-exceptions')).toHaveCount(1);

  // The same holds the other way round for the exceptions read: it
  // removes the exceptions card and keeps the ABC card, and with the
  // read answering again the same calls bring it back after the ABC
  // card.
  ctrl.exceptionsFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-exceptions')).toHaveCount(0);
  await expect(page.locator('#ov-region-releases + #ov-region-abc')).toHaveCount(1);
  ctrl.exceptionsFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-abc + #ov-region-exceptions')).toHaveCount(1);
  await expect(page.locator('#ov-region-exceptions .ov-exceptions-title')).toHaveText(
    'Exceptions today',
  );

  // With only the measure read failing, the same calls keep the
  // exceptions card and leave its measure line out.
  ctrl.measureFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-exceptions')).toHaveCount(1);
  await expect(
    page.locator('#ov-region-exceptions [data-testid="ov-exceptions-measure"]'),
  ).toHaveCount(0);
  ctrl.measureFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(
    page.locator('#ov-region-exceptions [data-testid="ov-exceptions-measure"]'),
  ).toHaveText(MEASURE_LINE);

  // window.Overview.reset() removes both cards, and the next
  // window.Overview.activate() brings them back in order.
  await page.evaluate(() => {
    window.Overview.reset();
  });
  await expect(page.locator('#ov-region-abc')).toHaveCount(0);
  await expect(page.locator('#ov-region-exceptions')).toHaveCount(0);
  await page.evaluate(() => {
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-releases + #ov-region-abc')).toHaveCount(1);
  await expect(page.locator('#ov-region-abc + #ov-region-exceptions')).toHaveCount(1);
  await expect.poll(() => containerOrder(page)).toEqual([
    'ov-region-tiles',
    'ov-cards',
    'ov-attention',
    'ov-region-releases',
    'ov-region-abc',
    'ov-region-exceptions',
  ]);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without them -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-abc.js', (route) => route.abort());
  await bare.route('**/js/overview-exceptions.js', (route) => route.abort());
  const bareMock = await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  // The three value tiles render, and the attention list reads the
  // empty note.
  await expect(bare.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );

  // There is neither card and neither panel registered.
  await expect(bare.locator('#ov-region-abc')).toHaveCount(0);
  await expect(bare.locator('#ov-region-exceptions')).toHaveCount(0);
  const barePanels = await bare.evaluate(() => ({
    abc: Boolean(window.OverviewPanels && window.OverviewPanels.abc),
    exceptions: Boolean(window.OverviewPanels && window.OverviewPanels.exceptions),
  }));
  expect(barePanels).toEqual({ abc: false, exceptions: false });

  // reset and then activate read the summary again, the attention
  // list still renders, and the container holds the tiles, the list
  // cards, the attention region and the Released orders card.
  const summaryGetsBefore = bareMock.api.summaryGets;
  await bare.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => bareMock.api.summaryGets).toBeGreaterThan(summaryGetsBefore);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );
  await expect.poll(() => containerOrder(bare)).toEqual([
    'ov-region-tiles',
    'ov-cards',
    'ov-attention',
    'ov-region-releases',
  ]);

  // None of the three reads went out, and the page raised no error.
  expect(bareMock.api.abcGets).toBe(0);
  expect(bareMock.api.exceptionsGets).toBe(0);
  expect(bareMock.api.measureGets).toBe(0);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'overview.js'), 'utf8');
  for (const movedFunction of [
    'ensureAbcSection',
    'removeAbcSection',
    'abcAnswerValid',
    'abcClassSum',
    'renderAbc',
    'ensureExceptionsSection',
    'removeExceptionsSection',
    'exceptionsAnswerValid',
    'exceptionsRowText',
    'exceptionsMeasureValid',
    'exceptionsMeasureText',
    'renderExceptions',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedFunction).toBe(false);
  }
  for (const movedVariable of [
    'ABC_PATH',
    'ABC_REGION_ID',
    'ABC_CLASSES',
    'EXCEPTIONS_PATH',
    'EXCEPTIONS_PROPOSALS_PATH',
    'EXCEPTIONS_REGION_ID',
    'EXCEPTIONS_TOP_LIMIT',
  ]) {
    const declared = new RegExp('\\b(?:var|let|const)\\s+' + movedVariable + '\\b').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedVariable).toBe(false);
  }
});
