// Proving spec for AIERP issue #1874 — the Overview view's work
// panel: the "Work scorecard" card moves out of app/js/overview.js
// into a module of its own, app/js/overview-work.js, which registers
// itself on window.OverviewPanels under the name "work". The view
// gains PANEL_NAMES, panelsByRegion and attachPanels at boot, and
// the region dispatch calls the attached panel in place of the work
// card's branches — a name with no registered panel is left out, and
// the rest of the view works without the card.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the decisions summary with
// zero totals, the reorder point, excess and stockout lists empty,
// no released orders, and the work scorecard — four entries in the
// answer's order: the reorder points (1500 decisions, 1500 with a
// proposal, 1200 at the proposal, 0 without one), the excess (5, 4,
// 3 and 1, with an automatic of 2), the stockout (whose decisions is
// the string "3") and the exceptions (7, 5, null and 2) — or a 500
// while the test asks for one; a 404 for anything else. The sign-in
// goes through bootAs in app/tests/session.js, as an admin, on
// #/overview, and every page error is recorded.
//
// Proves, at 1440x900:
//   * with the panel: window.OverviewPanels.work is registered, with
//     the region id ov-region-work; the card's title reads "Work
//     scorecard", its rows are the reorder points, excess and
//     exceptions entries, in that order, with the counts the
//     criterion names; the Standing grants card is gone after its
//     404 and the work card stands directly before the attention
//     region; exactly one scorecard read went out; with the
//     scorecard failing, window.Overview.invalidate() and then
//     window.Overview.activate() remove the card, and with the
//     scorecard answering again the same calls bring it back before
//     the attention region with the same rows;
//     window.Overview.reset() removes the card and the next
//     window.Overview.activate() brings it back; the page raises no
//     error;
//   * without it: a second page aborts its request for
//     js/overview-work.js — the three value tiles render, the
//     attention list reads "Nothing needs a decision right now.",
//     there is no work card and no window.OverviewPanels.work, and
//     window.Overview.reset() and then window.Overview.activate()
//     read the summary again with the attention list still
//     rendering, no scorecard read goes out and the page raises no
//     error;
//   * the view's source: app/js/overview.js declares none of the
//     moved functions ensureWorkSection, removeWorkSection,
//     workEntryValid, workCountsText and renderWork, and no
//     variable named WORK_REGION_ID or WORK_SCORECARD_PATH.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1874 freeform"): the merge gate builds its junit nodeids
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
const RELEASES_EMPTY = {
  as_of: '2026-12-06',
  orders: [],
  counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
};

// The work scorecard answer: four entries, in the answer's order.
// The stockout entry's decisions is the string "3", so the entry is
// unusable and the card's rows are the other three, in order.
const SCORECARD = {
  processes: [
    {
      key: 'reorder_points',
      step: 'Reorder points',
      decisions: 1500,
      with_proposal: 1500,
      at_proposal: 1200,
      without_proposal: 0,
    },
    {
      key: 'excess',
      step: 'Excess and dead stock',
      decisions: 5,
      with_proposal: 4,
      at_proposal: 3,
      without_proposal: 1,
      automatic: 2,
    },
    {
      key: 'stockout',
      step: 'Stockout risk',
      decisions: '3',
      with_proposal: 0,
      at_proposal: null,
      without_proposal: 0,
    },
    {
      key: 'exceptions',
      step: 'Exceptions today',
      decisions: 7,
      with_proposal: 5,
      at_proposal: null,
      without_proposal: 2,
    },
  ],
};

// The card's rows read the criterion's strings, in row order.
const EXPECTED_ROWS = [
  'reorder_points',
  'excess',
  'exceptions',
];
const EXPECTED_COUNTS = [
  'Decisions: 1,500; with a proposal: 1,500; proposal taken: 1,200 (80%)',
  'Decisions: 5; by a standing grant: 2; by a person: 3; ' +
    'unchanged in the ERP: 3 of 4 read back (75%)',
  'Decisions: 7; with a proposal: 5',
];

// Mock every /api/* call: the decisions summary, the three decision
// lists, the released orders, the scorecard (a 500 while
// ctrl.scorecardFailing) and a 404 for anything else. Records the
// summary and scorecard reads so the spec can count them. The caller
// registers this before bootAs's auth routes.
async function mockOverviewApi(page) {
  const ctrl = { scorecardFailing: false };
  const api = { summaryGets: 0, scorecardGets: 0 };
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
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(RELEASES_EMPTY)) });
    }
    if (url.pathname === '/api/work/scorecard' && method === 'GET') {
      api.scorecardGets += 1;
      if (ctrl.scorecardFailing) {
        return route.fulfill({ status: 500, json: { detail: 'scorecard down' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SCORECARD)) });
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } });
  });
  return { api, ctrl };
}

test('issue1874 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panel ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const { api, ctrl } = await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // The panel registered itself on window.OverviewPanels under the
  // name "work", with the region id ov-region-work.
  const workRegionId = await page.evaluate(() => {
    const panel = window.OverviewPanels && window.OverviewPanels.work;
    return panel && typeof panel.regionId === 'string' ? panel.regionId : null;
  });
  expect(workRegionId).toBe('ov-region-work');

  // The card's title reads "Work scorecard", its rows are the
  // reorder points, excess and exceptions entries, in that order.
  await expect(page.locator('#ov-region-work .ov-work-title')).toHaveText('Work scorecard');
  await expect(page.locator('#ov-region-work .ov-work-row')).toHaveCount(EXPECTED_ROWS.length);
  const rowKeys = await page
    .locator('#ov-region-work .ov-work-row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-key')));
  expect(rowKeys).toEqual(EXPECTED_ROWS);

  // Their counts read the criterion's strings, in row order.
  const counts = await page
    .locator('#ov-region-work .ov-work-counts')
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(counts).toEqual(EXPECTED_COUNTS);

  // The Standing grants card is gone after its 404, and the work
  // card stands directly before the attention region.
  await expect(page.locator('#ov-region-grants')).toHaveCount(0);
  await expect(page.locator('#ov-region-work + .ov-attention')).toHaveCount(1);

  // Exactly one scorecard read went out.
  await expect.poll(() => api.scorecardGets).toBe(1);
  expect(api.scorecardGets).toBe(1);

  // With the scorecard failing, invalidate and then activate remove
  // the card.
  ctrl.scorecardFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-work')).toHaveCount(0);

  // With the scorecard answering again, the same calls bring it back
  // before the attention region with the same rows.
  ctrl.scorecardFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-work .ov-work-title')).toHaveText('Work scorecard');
  await expect(page.locator('#ov-region-work .ov-work-row')).toHaveCount(EXPECTED_ROWS.length);
  const rowKeysAgain = await page
    .locator('#ov-region-work .ov-work-row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-key')));
  expect(rowKeysAgain).toEqual(EXPECTED_ROWS);
  const countsAgain = await page
    .locator('#ov-region-work .ov-work-counts')
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(countsAgain).toEqual(EXPECTED_COUNTS);
  await expect(page.locator('#ov-region-work + .ov-attention')).toHaveCount(1);

  // window.Overview.reset() removes the card, and the next
  // window.Overview.activate() brings it back.
  await page.evaluate(() => {
    window.Overview.reset();
  });
  await expect(page.locator('#ov-region-work')).toHaveCount(0);
  await page.evaluate(() => {
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-work .ov-work-title')).toHaveText('Work scorecard');
  await expect(page.locator('#ov-region-work + .ov-attention')).toHaveCount(1);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-work.js', (route) => route.abort());
  const bareMock = await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  // The three value tiles render, and the attention list reads the
  // empty note.
  await expect(bare.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );

  // There is no work card and no window.OverviewPanels.work.
  await expect(bare.locator('#ov-region-work')).toHaveCount(0);
  const bareWorkPanel = await bare.evaluate(
    () => Boolean(window.OverviewPanels && window.OverviewPanels.work),
  );
  expect(bareWorkPanel).toBe(false);

  // reset and then activate read the summary again, and the
  // attention list still renders.
  const summaryGetsBefore = bareMock.api.summaryGets;
  await bare.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => bareMock.api.summaryGets).toBeGreaterThan(summaryGetsBefore);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );

  // No scorecard read went out, and the page raised no error.
  expect(bareMock.api.scorecardGets).toBe(0);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'overview.js'), 'utf8');
  for (const movedFunction of [
    'ensureWorkSection',
    'removeWorkSection',
    'workEntryValid',
    'workCountsText',
    'renderWork',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedFunction).toBe(false);
  }
  for (const movedVariable of ['WORK_REGION_ID', 'WORK_SCORECARD_PATH']) {
    const declared = new RegExp('\\b(?:var|let|const)\\s+' + movedVariable + '\\b').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedVariable).toBe(false);
  }
});
