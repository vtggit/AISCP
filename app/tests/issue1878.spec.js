// Proving spec for AIERP issue #1878 — the Overview view's grants
// panel: the "Standing grants" card moves out of app/js/overview.js
// into a module of its own, app/js/overview-grants.js, which
// registers itself on window.OverviewPanels under the name
// "grants". The view's PANEL_NAMES gains "grants" after "work", so
// the grants card's section is created by attachPanels at boot and
// the region dispatch reaches the grants card only through the
// panel branches; a page without the panel module loses the card
// and its read, and the rest of the view works without them.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the decisions summary with
// zero totals, the reorder point, excess and stockout lists empty,
// no released orders, the work scorecard — one entry, the
// exceptions (7 decisions, 5 with a proposal, null at the proposal,
// 2 without one) — and the standing grants record, three entries in
// the answer's order: the purchase order release (1,200 runs, 900
// sent everything, 200 had nothing due, rate 0.9, the last run held
// back 3 worth 1,250.4), an entry whose process is "stockout" and
// the transfer release (4 runs, 1 sent everything, 4 had nothing
// due, no rate, no last run) — or a 500 while the test asks for
// one; a 404 for anything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/overview, and every page
// error is recorded.
//
// Proves, at 1440x900:
//   * with the panel: window.OverviewPanels.grants is registered,
//     with the region id ov-region-grants; the card's title reads
//     "Standing grants", its rows are the purchase order release
//     and the transfer release, in that order, with the steps and
//     counts the criterion names and the held-back line; the grants
//     card stands directly after the work card and directly before
//     the attention region; exactly one grants read went out, and
//     its answer came over the wire as application/json with the
//     record's three entries; with the grants read failing,
//     window.Overview.invalidate() and
//     then window.Overview.activate() remove the grants card and
//     the work card stands directly before the attention region
//     with its row, and with the read answering again the same
//     calls bring the grants card back after the work card;
//     window.Overview.reset() removes both cards and the next
//     window.Overview.activate() brings them back in that order;
//     the page raises no error;
//   * without it: a second page aborts its request for
//     js/overview-grants.js — the work card renders its row and
//     stands directly before the attention region, which reads
//     "Nothing needs a decision right now."; there is no grants
//     card and no window.OverviewPanels.grants;
//     window.Overview.reset() and then window.Overview.activate()
//     read the summary and the scorecard again, and the work card
//     still renders; no grants read goes out, and the page raises
//     no error;
//   * the view's source: app/js/overview.js declares none of the
//     moved functions ensureGrantsSection, removeGrantsSection,
//     grantsEntryValid, grantsCountsText and renderGrants, and no
//     variable named GRANTS_REGION_ID or STANDING_GRANTS_PATH.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1878 freeform"): the merge gate builds its junit nodeids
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

// The work scorecard answer: one entry — the exceptions.
const SCORECARD = {
  processes: [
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

// The standing grants record: three entries, in the answer's order.
// The middle entry's process is "stockout", so it is unusable and
// the card's rows are the other two, in order.
const GRANTS_RECORD = {
  processes: [
    {
      process: 'order_plan_release',
      runs: 1200,
      sent_everything: 900,
      nothing_due: 200,
      rate: 0.9,
      latest: { held_back: 3, held_back_value: 1250.4 },
    },
    {
      process: 'stockout',
      runs: 5,
      sent_everything: 5,
      nothing_due: 0,
      rate: null,
      latest: null,
    },
    {
      process: 'transfer_release',
      runs: 4,
      sent_everything: 1,
      nothing_due: 4,
      rate: null,
      latest: null,
    },
  ],
};

// The card's rows read the criterion's strings, in row order.
const EXPECTED_ROWS = ['order_plan_release', 'transfer_release'];
const EXPECTED_STEPS = [
  'Release purchase orders to the ERP',
  'Release transfers to the ERP',
];
const EXPECTED_COUNTS = [
  'Runs: 1,200; sent everything due: 900 of 1,000 (90%)',
  'Runs: 4; nothing was due',
];

// The route.fulfill options for a JSON answer: the body serialized
// with an explicit content type, so no fulfill call in the spec
// relies on the json shorthand.
function jsonFulfill(status, body) {
  return { status, contentType: 'application/json', body: JSON.stringify(body) };
}

// Mock every /api/* call the shell and the Overview make; count the
// reads the test asserts on.
async function mockOverviewApi(page) {
  const api = { summaryGets: 0, scorecardGets: 0, grantsGets: 0 };
  const ctrl = { grantsFailing: false };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === '/api/decisions/summary' && method === 'GET') {
      api.summaryGets += 1;
      return route.fulfill(jsonFulfill(200, SUMMARY));
    }
    if (
      method === 'GET' &&
      (url.pathname === '/api/drift' ||
        url.pathname === '/api/excess' ||
        url.pathname === '/api/stockout')
    ) {
      return route.fulfill(jsonFulfill(200, []));
    }
    if (url.pathname === '/api/aggregate/releases' && method === 'GET') {
      return route.fulfill(jsonFulfill(200, RELEASES_EMPTY));
    }
    if (url.pathname === '/api/work/scorecard' && method === 'GET') {
      api.scorecardGets += 1;
      return route.fulfill(jsonFulfill(200, SCORECARD));
    }
    if (url.pathname === '/api/standing-grants/record' && method === 'GET') {
      api.grantsGets += 1;
      if (ctrl.grantsFailing) {
        return route.fulfill(jsonFulfill(500, { detail: 'standing grants down' }));
      }
      return route.fulfill(jsonFulfill(200, GRANTS_RECORD));
    }
    return route.fulfill(jsonFulfill(404, { detail: 'not found' }));
  });
  return { api, ctrl };
}

test('issue1878 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panel ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  // The first grants answer the page receives, over the wire: the
  // content type and the parsed body, so the proof checks the
  // mock's answer, not the constant the mock holds.
  let grantsAnswer = null;
  page.on('response', (response) => {
    if (
      grantsAnswer !== null ||
      response.status() !== 200 ||
      new URL(response.url()).pathname !== '/api/standing-grants/record'
    ) {
      return;
    }
    grantsAnswer = {
      contentType: response.headers()['content-type'],
      body: response.json(),
    };
  });

  const { api, ctrl } = await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // The panel registered itself on window.OverviewPanels under the
  // name "grants", with the region id ov-region-grants.
  const grantsRegionId = await page.evaluate(() => {
    const panel = window.OverviewPanels && window.OverviewPanels.grants;
    return panel && typeof panel.regionId === 'string' ? panel.regionId : null;
  });
  expect(grantsRegionId).toBe('ov-region-grants');

  // The card's title reads "Standing grants"; its rows are the
  // purchase order release and the transfer release, in that order,
  // with the criterion's steps.
  await expect(page.locator('#ov-region-grants .ov-grants-title')).toHaveText('Standing grants');
  await expect(page.locator('#ov-region-grants .ov-grants-row')).toHaveCount(EXPECTED_ROWS.length);
  const rowProcesses = await page
    .locator('#ov-region-grants .ov-grants-row')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-process')));
  expect(rowProcesses).toEqual(EXPECTED_ROWS);
  const steps = await page
    .locator('#ov-region-grants .ov-grants-step')
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(steps).toEqual(EXPECTED_STEPS);

  // Their counts read the criterion's strings, in row order.
  const counts = await page
    .locator('#ov-region-grants .ov-grants-counts')
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(counts).toEqual(EXPECTED_COUNTS);

  // The one held-back line reads the criterion's string.
  const held = await page
    .locator('#ov-region-grants .ov-grants-held')
    .evaluateAll((rows) => rows.map((row) => row.textContent));
  expect(held).toEqual(['Last run held back 3 worth $1,250']);

  // The grants card stands directly after the work card and
  // directly before the attention region.
  await expect(page.locator('#ov-region-work + #ov-region-grants')).toHaveCount(1);
  await expect(page.locator('#ov-region-grants + .ov-attention')).toHaveCount(1);

  // Exactly one grants read went out.
  await expect.poll(() => api.grantsGets).toBe(1);
  expect(api.grantsGets).toBe(1);

  // The mock's grants answer, over the wire: application/json with
  // the record's three entries.
  await expect
    .poll(() => (grantsAnswer ? grantsAnswer.body : null))
    .toEqual(GRANTS_RECORD);
  expect(grantsAnswer.contentType).toMatch(/^application\/json/);

  // With the grants read failing, invalidate and then activate
  // remove the grants card, and the work card stands directly
  // before the attention region with its row.
  ctrl.grantsFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-grants')).toHaveCount(0);
  await expect(page.locator('#ov-region-work + .ov-attention')).toHaveCount(1);
  await expect(page.locator('#ov-region-work .ov-work-row')).toHaveCount(1);

  // With the read answering again, the same calls bring the grants
  // card back after the work card.
  ctrl.grantsFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-work + #ov-region-grants')).toHaveCount(1);
  await expect(page.locator('#ov-region-grants + .ov-attention')).toHaveCount(1);
  await expect(page.locator('#ov-region-grants .ov-grants-title')).toHaveText('Standing grants');

  // window.Overview.reset() removes both cards, and the next
  // window.Overview.activate() brings them back in that order.
  await page.evaluate(() => {
    window.Overview.reset();
  });
  await expect(page.locator('#ov-region-work')).toHaveCount(0);
  await expect(page.locator('#ov-region-grants')).toHaveCount(0);
  await page.evaluate(() => {
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-work + #ov-region-grants')).toHaveCount(1);
  await expect(page.locator('#ov-region-grants + .ov-attention')).toHaveCount(1);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-grants.js', (route) => route.abort());
  const bareMock = await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  // The work card renders its row and stands directly before the
  // attention region, which reads the empty note.
  await expect(bare.locator('#ov-region-work .ov-work-row')).toHaveCount(1);
  await expect(bare.locator('#ov-region-work + .ov-attention')).toHaveCount(1);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );

  // There is no grants card and no window.OverviewPanels.grants.
  await expect(bare.locator('#ov-region-grants')).toHaveCount(0);
  const bareGrantsPanel = await bare.evaluate(
    () => Boolean(window.OverviewPanels && window.OverviewPanels.grants),
  );
  expect(bareGrantsPanel).toBe(false);

  // reset and then activate read the summary and the scorecard
  // again, and the work card still renders.
  const summaryGetsBefore = bareMock.api.summaryGets;
  const scorecardGetsBefore = bareMock.api.scorecardGets;
  await bare.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => bareMock.api.summaryGets).toBeGreaterThan(summaryGetsBefore);
  await expect.poll(() => bareMock.api.scorecardGets).toBeGreaterThan(scorecardGetsBefore);
  await expect(bare.locator('#ov-region-work .ov-work-row')).toHaveCount(1);

  // No grants read went out, and the page raised no error.
  expect(bareMock.api.grantsGets).toBe(0);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'overview.js'), 'utf8');
  for (const movedFunction of [
    'ensureGrantsSection',
    'removeGrantsSection',
    'grantsEntryValid',
    'grantsCountsText',
    'renderGrants',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedFunction).toBe(false);
  }
  for (const movedVariable of ['GRANTS_REGION_ID', 'STANDING_GRANTS_PATH']) {
    const declared = new RegExp('\\b(?:var|let|const)\\s+' + movedVariable + '\\b').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedVariable).toBe(false);
  }
});
