// Proving spec for AIERP issue #1879 — the Overview view's supply
// and overrides panels: the "Supply this week" and "Forecast
// overrides" cards move out of app/js/overview.js into modules of
// their own, app/js/overview-supply.js and
// app/js/overview-overrides.js, which register themselves on
// window.OverviewPanels under the names "supply" and "overrides".
// The view's PANEL_NAMES gains "supply" and "overrides" before
// "work", so the two cards' sections are created by attachPanels at
// boot, right after the exceptions card's, and the region dispatch
// reaches the cards only through the panel branches; a page without
// the panel modules loses the cards and their reads, and the rest of
// the view works without them.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the decisions summary with
// zero totals, the reorder point, excess and stockout lists empty,
// no released orders, the supply plan's summary — 1,200 lines worth
// "344142.85" across 1 supplier, 2 transfers worth "5109.21", 1 of
// them in flight and 0 awaiting release — and the overrides'
// proposal record, 1,500 overrides, 8 proposed, 6 taken, 7 the same
// direction and 1,492 without a proposal, or a 500 while the test
// asks for one; a 404 for anything else, so the other four cards
// are removed. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/overview, and every page
// error is recorded.
//
// Proves:
//   * with the panels: window.OverviewPanels.supply and
//     window.OverviewPanels.overrides are registered, with the
//     region ids ov-region-supply and ov-region-overrides; the
//     supply card's title reads "Supply this week", its lines read
//     the criterion's three strings, and its link goes to
//     #/orders; the overrides card's title reads "Forecast
//     overrides", its lines read the criterion's three strings, and
//     its link goes to #/demand; the container holds, in order, the
//     tiles, the list cards, the Released orders card, the supply
//     card, the overrides card and the attention region; exactly one
//     read of each card went out; with the supply read failing,
//     window.Overview.invalidate() and then
//     window.Overview.activate() remove the supply card and keep the
//     overrides card, and with the read answering again the same
//     calls bring the supply card back to its place; the same holds
//     the other way round for the overrides read;
//     window.Overview.reset() removes both cards, and the next
//     window.Overview.activate() brings them back in order; the
//     page raises no error;
//   * without them: a second page aborts its requests for
//     js/overview-supply.js and js/overview-overrides.js — the
//     three value tiles render, and the attention list reads
//     "Nothing needs a decision right now."; there is neither card
//     and neither panel registered; window.Overview.reset() and
//     then window.Overview.activate() read the summary again, the
//     attention list still renders, and the container holds the
//     tiles, the list cards, the Released orders card and the
//     attention region; no read of either card goes out, and the
//     page raises no error;
//   * the view's source: app/js/overview.js declares none of the
//     moved functions ensureSupplySection, removeSupplySection,
//     supplyAnswerValid, supplyMoney, renderSupply,
//     ensureOverridesSection, removeOverridesSection,
//     overridesAnswerValid and renderOverrides, and no variable
//     named SUPPLY_REGION_ID, SUPPLY_PATH, OVERRIDES_REGION_ID or
//     OVERRIDES_PROPOSALS_PATH.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1879 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass boots two full pages; give slow CI runners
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

// The supply plan's summary: 1,200 lines worth "344142.85" across 1
// supplier, 2 transfers worth "5109.21", 1 of them in flight and 0
// awaiting release; the money travels as numeric strings.
const SUPPLY_SUMMARY = {
  line_count: 1200,
  total_value: '344142.85',
  supplier_count: 1,
  transfer_count: 2,
  transfer_value: '5109.21',
  transfers_in_flight: 1,
  transfers_awaiting_release: 0,
};

// The overrides' proposal record: 1,500 overrides, 8 proposed, 6
// taken, 7 the same direction and 1,492 without a proposal.
const OVERRIDES_PROPOSALS = {
  overrides: 1500,
  proposed: 8,
  taken: 6,
  same_direction: 7,
  without_proposal: 1492,
};

// The supply card's lines read the criterion's strings, in line
// order.
const SUPPLY_LINES = [
  '1,200 lines \u00b7 $344,143 across 1 supplier',
  '2 transfers could cover $5,109',
  '1 transfer in flight \u00b7 0 awaiting release',
];

// The overrides card's lines read the criterion's strings, in line
// order.
const OVERRIDES_LINES = [
  'Proposed quantity taken in 6 of 8 overrides (75%)',
  'Moved the same way as the proposal in 7 of 8',
  'Without a proposed correction: 1,492 of 1,500',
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
  const api = { summaryGets: 0, supplyGets: 0, overridesGets: 0 };
  const ctrl = { supplyFailing: false, overridesFailing: false };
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
    if (url.pathname === '/api/supply-plan/summary' && method === 'GET') {
      api.supplyGets += 1;
      if (ctrl.supplyFailing) {
        return route.fulfill(jsonFulfill(500, { detail: 'supply plan down' }));
      }
      return route.fulfill(jsonFulfill(200, SUPPLY_SUMMARY));
    }
    if (
      url.pathname === '/api/forecast/overrides/proposals' &&
      method === 'GET'
    ) {
      api.overridesGets += 1;
      if (ctrl.overridesFailing) {
        return route.fulfill(jsonFulfill(500, { detail: 'forecast overrides down' }));
      }
      return route.fulfill(jsonFulfill(200, OVERRIDES_PROPOSALS));
    }
    return route.fulfill(jsonFulfill(404, { detail: 'not found' }));
  });
  return { api, ctrl };
}

test('issue1879 freeform', async ({ page }) => {
  // --- With the panels ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const { api, ctrl } = await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // Both panels registered themselves on window.OverviewPanels,
  // with the region ids the view's REGION_IDS names.
  const panelRegionIds = await page.evaluate(() => {
    const panels = window.OverviewPanels || {};
    return {
      supply:
        panels.supply && typeof panels.supply.regionId === 'string'
          ? panels.supply.regionId
          : null,
      overrides:
        panels.overrides && typeof panels.overrides.regionId === 'string'
          ? panels.overrides.regionId
          : null,
    };
  });
  expect(panelRegionIds.supply).toBe('ov-region-supply');
  expect(panelRegionIds.overrides).toBe('ov-region-overrides');

  // The supply card's title, lines and link.
  await expect(page.locator('#ov-region-supply .ov-supply-title')).toHaveText(
    'Supply this week',
  );
  await expect(page.locator('#ov-region-supply .ov-supply-orders')).toHaveText(
    SUPPLY_LINES[0],
  );
  await expect(page.locator('#ov-region-supply .ov-supply-transfers')).toHaveText(
    SUPPLY_LINES[1],
  );
  await expect(page.locator('#ov-region-supply .ov-supply-inflight')).toHaveText(
    SUPPLY_LINES[2],
  );
  await expect(page.locator('#ov-region-supply .ov-supply-open')).toHaveAttribute(
    'href',
    '#/orders',
  );

  // The overrides card's title, lines and link.
  await expect(page.locator('#ov-region-overrides .ov-overrides-title')).toHaveText(
    'Forecast overrides',
  );
  await expect(page.locator('#ov-region-overrides .ov-overrides-line')).toHaveText(
    OVERRIDES_LINES[0],
  );
  await expect(page.locator('#ov-region-overrides .ov-overrides-direction')).toHaveText(
    OVERRIDES_LINES[1],
  );
  await expect(page.locator('#ov-region-overrides .ov-overrides-note')).toHaveText(
    OVERRIDES_LINES[2],
  );
  await expect(page.locator('#ov-region-overrides .ov-overrides-open')).toHaveAttribute(
    'href',
    '#/demand',
  );

  // The container holds, in order, the tiles, the list cards, the
  // Released orders card, the supply card, the overrides card and
  // the attention region: the other four cards — Value by class,
  // Exceptions today, Work scorecard and Standing grants — get the
  // 404 and are removed.
  await expect(page.locator('#ov-region-tiles + .ov-cards')).toHaveCount(1);
  await expect(page.locator('.ov-cards + .ov-attention + #ov-region-releases')).toHaveCount(1);
  await expect(page.locator('#ov-region-releases + #ov-region-supply')).toHaveCount(1);
  await expect(page.locator('#ov-region-supply + #ov-region-overrides')).toHaveCount(1);
  await expect(page.locator('#ov-region-overrides:last-child')).toHaveCount(1);

  // Exactly one read of each card went out.
  await expect.poll(() => api.supplyGets).toBe(1);
  await expect.poll(() => api.overridesGets).toBe(1);

  // With the supply read failing, invalidate and then activate
  // remove the supply card and keep the overrides card.
  ctrl.supplyFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-supply')).toHaveCount(0);
  await expect(page.locator('#ov-region-overrides')).toHaveCount(1);

  // With the read answering again, the same calls bring the supply
  // card back to its place.
  ctrl.supplyFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-releases + #ov-region-supply')).toHaveCount(1);
  await expect(page.locator('#ov-region-supply + #ov-region-overrides')).toHaveCount(1);

  // The same holds the other way round for the overrides read.
  ctrl.overridesFailing = true;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-overrides')).toHaveCount(0);
  await expect(page.locator('#ov-region-supply')).toHaveCount(1);

  // With the read answering again, the same calls bring the
  // overrides card back after the supply card.
  ctrl.overridesFailing = false;
  await page.evaluate(() => {
    window.Overview.invalidate();
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-releases + #ov-region-supply')).toHaveCount(1);
  await expect(page.locator('#ov-region-supply + #ov-region-overrides')).toHaveCount(1);

  // window.Overview.reset() removes both cards, and the next
  // window.Overview.activate() brings them back in order.
  await page.evaluate(() => {
    window.Overview.reset();
  });
  await expect(page.locator('#ov-region-supply')).toHaveCount(0);
  await expect(page.locator('#ov-region-overrides')).toHaveCount(0);
  await page.evaluate(() => {
    window.Overview.activate();
  });
  await expect(page.locator('#ov-region-releases + #ov-region-supply')).toHaveCount(1);
  await expect(page.locator('#ov-region-supply + #ov-region-overrides')).toHaveCount(1);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without them -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-supply.js', (route) => route.abort());
  await bare.route('**/js/overview-overrides.js', (route) => route.abort());
  const bareMock = await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  // The three value tiles render, and the attention list reads the
  // empty note.
  await expect(bare.locator('#ov-region-tiles .ov-tiles .card')).toHaveCount(3);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );

  // There is neither card and neither panel registered.
  await expect(bare.locator('#ov-region-supply')).toHaveCount(0);
  await expect(bare.locator('#ov-region-overrides')).toHaveCount(0);
  const barePanels = await bare.evaluate(() => {
    const panels = window.OverviewPanels || {};
    return {
      supply: Boolean(panels.supply),
      overrides: Boolean(panels.overrides),
    };
  });
  expect(barePanels.supply).toBe(false);
  expect(barePanels.overrides).toBe(false);

  // reset and then activate read the summary again, the attention
  // list still renders, and the container holds the tiles, the list
  // cards, the Released orders card and the attention region.
  const summaryGetsBefore = bareMock.api.summaryGets;
  await bare.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => bareMock.api.summaryGets).toBeGreaterThan(summaryGetsBefore);
  await expect(bare.locator('#ov-attention-body')).toHaveText(
    'Nothing needs a decision right now.',
  );
  await expect(bare.locator('#ov-region-tiles + .ov-cards')).toHaveCount(1);
  await expect(bare.locator('.ov-cards + .ov-attention + #ov-region-releases')).toHaveCount(1);
  await expect(bare.locator('#ov-region-releases:last-child')).toHaveCount(1);

  // No read of either card went out, and the page raised no error.
  expect(bareMock.api.supplyGets).toBe(0);
  expect(bareMock.api.overridesGets).toBe(0);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'overview.js'), 'utf8');
  for (const movedFunction of [
    'ensureSupplySection',
    'removeSupplySection',
    'supplyAnswerValid',
    'supplyMoney',
    'renderSupply',
    'ensureOverridesSection',
    'removeOverridesSection',
    'overridesAnswerValid',
    'renderOverrides',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedFunction).toBe(false);
  }
  for (const movedVariable of [
    'SUPPLY_REGION_ID',
    'SUPPLY_PATH',
    'OVERRIDES_REGION_ID',
    'OVERRIDES_PROPOSALS_PATH',
  ]) {
    const declared = new RegExp('\\b(?:var|let|const)\\s+' + movedVariable + '\\b').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedVariable).toBe(false);
  }
});
