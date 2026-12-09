// Proving spec for AIERP issue #1933 — the Overview view's
// list-card blocks: the Reorder points card's "acceptance" and
// "pushes" blocks, the Stockout risk card's "proposed remedy"
// block and the Excess and dead stock card's "proposed action"
// block, leave app/js/overview.js and move into a module of their
// own, app/js/overview-blocks.js, loaded right before the view.
// Each block registers itself on window.OverviewBlocks under its
// name, as an object with a string kind — the kind of the card the
// block stands in — a string path, the block's read, and the
// functions attach, usable and element; the view lists its blocks
// by name in BLOCK_NAMES, holds the attached blocks in blocksByKind
// by their card's kind, and at boot calls attachBlocks(). For a
// list card, loadRegion sends the card's blocks' reads beside the
// summary and the list, each with its own catch that answers null,
// and renderCard stands each block whose usable holds its answer,
// in BLOCK_NAMES order, after the figures row and before the Open
// button; a failed read or an unusable body leaves the block out —
// the card renders exactly as before.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the decisions summary
// with zero totals, the three decision lists empty, no released
// orders, the acceptance read (accepted 3, dismissed 2, rate 0.6,
// money rate 0.6667, raise 2 accepted and 0 dismissed, lower 1
// and 1), the writeback record (pushed 5, read 4, unchanged 3),
// the stockout proposals (4 proposed and 3 chosen; expedite 2 and
// 2, transfer 1 and 0, raise_order 1 and 1; 1 without a proposal)
// and the excess proposals (5 proposed and 3 chosen;
// stop_replenishing 2 and 1, reduce 2 and 1, dispose 1 and 1; 2
// without a proposal) — each block's read answering its current
// answer, a 500 or a network error as the test steers it; a 404
// for anything else, so the other cards are removed. The sign-in
// goes through bootAs in app/tests/session.js, as an admin, on
// #/overview, and every page error is recorded.
//
// Proves, at 1440x900:
//   * with the blocks: window.OverviewBlocks holds acceptance and
//     pushes with kind drift, remedy with kind stockout and action
//     with kind excess, each with its read's path and the
//     functions attach, usable and element; the acceptance line
//     reads "Recommendation accepted in 3 of 5 decided rows
//     (60%), 67% of the money at stake" and its direction line
//     "Raises 2 of 2 · Cuts 1 of 2"; the pushes line reads
//     "Reorder points still as pushed in the ERP: 3 of 4 read back
//     (75%)"; the remedy block reads "Proposed remedy taken in 3
//     of 4 accepted decisions (75%)", "Expedite 2 of 2 · Transfer
//     0 of 1 · Raise order 1 of 1" and "1 accepted before
//     proposals were kept"; the action block reads "Proposed
//     action taken in 3 of 5 accepted decisions (60%)", "Stop
//     replenishing 1 of 2 · Reduce 1 of 2 · Dispose 1 of 1" and
//     "2 accepted before proposals were kept"; in each card the
//     head, the blurb, the figures row, its blocks and the Open
//     button stand in that order, the acceptance block before the
//     pushes block; one read of each of the four paths went out;
//     with the acceptance read answering 500, the pushes block
//     stands right after the figures row and the card shows no
//     Retry and no [role="alert"]; with the acceptance read
//     answering again and the record at pushed 2, read 0 and
//     unchanged 0, the pushes line reads "Reorder points pushed:
//     2; none read back by a sync yet" and stands after the
//     acceptance block; with pushed, read and unchanged all 0, the
//     pushes block is left out and the acceptance block stays;
//     with a remedy answer whose total's proposed is the string
//     "four" and a network error on the action read, the Stockout
//     risk card and the Excess and dead stock card render with no
//     block and no Retry, each showing its head, blurb, figures
//     row and Open button; with every read answering again, every
//     block is back; after the six loads, six reads of each of the
//     four paths have gone out; the page raises no error;
//   * without the blocks: a second page aborts its request for
//     js/overview-blocks.js — the three value tiles render and
//     each list card holds its head, blurb, figures row and Open
//     button with no block; none of the four names is registered
//     on window.OverviewBlocks; window.Overview.reset() and then
//     window.Overview.activate() read the summary again and the
//     cards render again with no block; none of the four reads
//     goes out, and the page raises no error;
//   * as a non-admin: a full reload with the session dropped signs
//     in through bootAs as a user whose one role is 'user' — the
//     admin-only control is absent while the page still renders,
//     the blocks stand, and the page raises no error;
//   * the view's source: app/js/overview.js declares none of the
//     eight functions the criterion takes out, none of the four
//     constants and the two lists, and names 'acceptance' before
//     'pushes' in BLOCK_NAMES, naming 'remedy' and 'action' there
//     as well.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1933 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry,
// so the proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass runs three full page boots plus a reload; give
// slow CI runners room without weakening the assertions.
test.setTimeout(120000);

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

// The acceptance read: 3 accepted and 2 dismissed, rate 0.6 and
// money rate 0.6667, raise 2 accepted and 0 dismissed, lower 1
// accepted and 1 dismissed.
const ACCEPTANCE = {
  accepted: { count: 3 },
  dismissed: { count: 2 },
  rate: 0.6,
  money_rate: 0.6667,
  raise: { accepted: 2, dismissed: 0 },
  lower: { accepted: 1, dismissed: 1 },
};

// The writeback record, the reorder-point kind: pushed 5, read 4,
// unchanged 3.
const WRITEBACK = {
  reorder_points: { pushed: 5, read: 4, unchanged: 3 },
};

// The stockout proposals: 4 proposed and 3 chosen; expedite 2 and
// 2, transfer 1 and 0, raise_order 1 and 1; 1 without a proposal.
const STOCKOUT_PROPOSALS = {
  total: { proposed: 4, chosen: 3 },
  expedite: { proposed: 2, chosen: 2 },
  transfer: { proposed: 1, chosen: 0 },
  raise_order: { proposed: 1, chosen: 1 },
  without_proposal: 1,
};

// The excess proposals: 5 proposed and 3 chosen;
// stop_replenishing 2 and 1, reduce 2 and 1, dispose 1 and 1; 2
// without a proposal.
const EXCESS_PROPOSALS = {
  total: { proposed: 5, chosen: 3 },
  stop_replenishing: { proposed: 2, chosen: 1 },
  reduce: { proposed: 2, chosen: 1 },
  dispose: { proposed: 1, chosen: 1 },
  without_proposal: 2,
};

// The four blocks' reads.
const BLOCK_PATHS = {
  acceptance: '/api/drift/decisions/acceptance',
  pushes: '/api/parameter-writeback/record',
  remedy: '/api/stockout/proposals',
  action: '/api/excess/proposals',
};

// The criterion's line strings.
const ACCEPTANCE_LINE =
  'Recommendation accepted in 3 of 5 decided rows (60%), 67% of the money at stake';
const ACCEPTANCE_DIRECTION = 'Raises 2 of 2 \u00b7 Cuts 1 of 2';
const PUSHES_LINE = 'Reorder points still as pushed in the ERP: 3 of 4 read back (75%)';
const PUSHES_NO_SYNC_LINE = 'Reorder points pushed: 2; none read back by a sync yet';
const REMEDY_LINE = 'Proposed remedy taken in 3 of 4 accepted decisions (75%)';
const REMEDY_KINDS = 'Expedite 2 of 2 \u00b7 Transfer 0 of 1 \u00b7 Raise order 1 of 1';
const REMEDY_NOTE = '1 accepted before proposals were kept';
const ACTION_LINE = 'Proposed action taken in 3 of 5 accepted decisions (60%)';
const ACTION_KINDS = 'Stop replenishing 1 of 2 \u00b7 Reduce 1 of 2 \u00b7 Dispose 1 of 1';
const ACTION_NOTE = '2 accepted before proposals were kept';

// The card's parts with every block standing, in the order the
// criterion names.
const DRIFT_PARTS_WITH_BLOCKS = [
  'head',
  'blurb',
  'figures',
  'block:ov-drift-acceptance-line',
  'block:ov-drift-pushes-line',
  'open',
];
const CARD_PARTS_WITHOUT_BLOCKS = ['head', 'blurb', 'figures', 'open'];

// Mock every /api/* call: the decisions summary, the three
// decision lists, no released orders, the four blocks' reads —
// each answering its current answer (a plain object in ctrl), a
// 500 ('error') or a network error ('network') as ctrl steers it —
// and a 404 for anything else, so the other cards are removed.
// Records the summary's reads and each block's reads. The caller
// registers this before bootAs's auth routes.
async function mockOverviewApi(page) {
  const ctrl = { acceptance: null, writeback: null, remedy: null, action: null };
  const api = {
    summaryGets: 0,
    acceptanceGets: 0,
    writebackGets: 0,
    remedyGets: 0,
    actionGets: 0,
  };
  const blockAnswer = (mode, fallback) => (route) => {
    if (mode === 'error') {
      return route.fulfill({ status: 500, json: { detail: 'down' } });
    }
    if (mode === 'network') {
      return route.abort();
    }
    const body =
      mode && typeof mode === 'object'
        ? JSON.parse(JSON.stringify(mode))
        : JSON.parse(JSON.stringify(fallback));
    return route.fulfill({ status: 200, json: body });
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/decisions/summary' && request.method() === 'GET') {
      api.summaryGets += 1;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SUMMARY)) });
    }
    if (
      request.method() === 'GET' &&
      (url.pathname === '/api/drift' ||
        url.pathname === '/api/excess' ||
        url.pathname === '/api/stockout')
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/aggregate/releases' && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(RELEASES_NONE)),
      });
    }
    if (url.pathname === BLOCK_PATHS.acceptance && request.method() === 'GET') {
      api.acceptanceGets += 1;
      return blockAnswer(ctrl.acceptance, ACCEPTANCE)(route);
    }
    if (url.pathname === BLOCK_PATHS.pushes && request.method() === 'GET') {
      api.writebackGets += 1;
      return blockAnswer(ctrl.writeback, WRITEBACK)(route);
    }
    if (url.pathname === BLOCK_PATHS.remedy && request.method() === 'GET') {
      api.remedyGets += 1;
      return blockAnswer(ctrl.remedy, STOCKOUT_PROPOSALS)(route);
    }
    if (url.pathname === BLOCK_PATHS.action && request.method() === 'GET') {
      api.actionGets += 1;
      return blockAnswer(ctrl.action, EXCESS_PROPOSALS)(route);
    }
    return route.fulfill({ status: 404, json: { detail: 'not found' } });
  });
  return { api, ctrl };
}

// The card's parts, in document order, reduced to the parts the
// criterion names: the head, the blurb, the figures row, the
// card's blocks by their line's testid and the Open button — other
// elements may stand around them.
function cardParts(page, cardId) {
  return page.evaluate((id) => {
    const card = document.getElementById(id);
    if (!card) return null;
    return Array.from(card.children)
      .map((child) => {
        if (child.classList.contains('ov-card-head')) return 'head';
        if (child.classList.contains('ov-card-blurb')) return 'blurb';
        if (child.classList.contains('ov-card-figures')) return 'figures';
        if (child.classList.contains('ov-open')) return 'open';
        const line = child.querySelector('[data-testid$="-line"]');
        if (line) return 'block:' + line.getAttribute('data-testid');
        return null;
      })
      .filter((part) => part !== null);
  }, cardId);
}

test('issue1933 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the blocks ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const { api, ctrl } = await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // The four blocks registered themselves on window.OverviewBlocks
  // under their names, with their card's kind, their read's path
  // and the three functions.
  const blocks = await page.evaluate(() => {
    const describe = (name) => {
      const block = window.OverviewBlocks && window.OverviewBlocks[name];
      if (!block) return null;
      return {
        kind: block.kind,
        path: block.path,
        attach: typeof block.attach,
        usable: typeof block.usable,
        element: typeof block.element,
      };
    };
    return {
      acceptance: describe('acceptance'),
      pushes: describe('pushes'),
      remedy: describe('remedy'),
      action: describe('action'),
    };
  });
  expect(blocks).toEqual({
    acceptance: {
      kind: 'drift',
      path: BLOCK_PATHS.acceptance,
      attach: 'function',
      usable: 'function',
      element: 'function',
    },
    pushes: {
      kind: 'drift',
      path: BLOCK_PATHS.pushes,
      attach: 'function',
      usable: 'function',
      element: 'function',
    },
    remedy: {
      kind: 'stockout',
      path: BLOCK_PATHS.remedy,
      attach: 'function',
      usable: 'function',
      element: 'function',
    },
    action: {
      kind: 'excess',
      path: BLOCK_PATHS.action,
      attach: 'function',
      usable: 'function',
      element: 'function',
    },
  });

  // The four blocks' lines read the criterion's strings.
  await expect(page.locator('[data-testid="ov-drift-acceptance-line"]')).toHaveText(
    ACCEPTANCE_LINE,
  );
  await expect(page.locator('[data-testid="ov-drift-acceptance-direction"]')).toHaveText(
    ACCEPTANCE_DIRECTION,
  );
  await expect(page.locator('[data-testid="ov-drift-pushes-line"]')).toHaveText(PUSHES_LINE);
  await expect(page.locator('[data-testid="ov-stockout-proposals-line"]')).toHaveText(REMEDY_LINE);
  await expect(page.locator('[data-testid="ov-stockout-proposals-kinds"]')).toHaveText(REMEDY_KINDS);
  await expect(page.locator('[data-testid="ov-stockout-proposals-note"]')).toHaveText(REMEDY_NOTE);
  await expect(page.locator('[data-testid="ov-excess-proposals-line"]')).toHaveText(ACTION_LINE);
  await expect(page.locator('[data-testid="ov-excess-proposals-kinds"]')).toHaveText(ACTION_KINDS);
  await expect(page.locator('[data-testid="ov-excess-proposals-note"]')).toHaveText(ACTION_NOTE);

  // In each card the head, the blurb, the figures row, its blocks
  // and the Open button stand in that order; in the Reorder points
  // card the acceptance block comes before the pushes block.
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual(DRIFT_PARTS_WITH_BLOCKS);
  await expect.poll(() => cardParts(page, 'ov-region-card-stockout')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-stockout-proposals-line',
    'open',
  ]);
  await expect.poll(() => cardParts(page, 'ov-region-card-excess')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-excess-proposals-line',
    'open',
  ]);

  // One read of each of the four paths went out.
  await expect.poll(() => api.acceptanceGets).toBe(1);
  await expect.poll(() => api.writebackGets).toBe(1);
  await expect.poll(() => api.remedyGets).toBe(1);
  await expect.poll(() => api.actionGets).toBe(1);

  // --- Failures ------------------------------------------------------------
  const reload = () =>
    page.evaluate(() => {
      window.Overview.invalidate();
      window.Overview.activate();
    });

  // With the acceptance read answering 500, the pushes block stands
  // right after the figures row; the card shows no Retry and no
  // [role="alert"].
  ctrl.acceptance = 'error';
  await reload();
  await expect(page.locator('[data-testid="ov-drift-acceptance"]')).toHaveCount(0);
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-drift-pushes-line',
    'open',
  ]);
  await expect(page.locator('#ov-region-card-drift .ov-retry')).toHaveCount(0);
  await expect(page.locator('#ov-region-card-drift [role="alert"]')).toHaveCount(0);

  // With the acceptance read answering again, and the record at
  // pushed 2, read 0 and unchanged 0, the pushes line reads the
  // no-sync line and stands after the acceptance block.
  ctrl.acceptance = null;
  ctrl.writeback = { reorder_points: { pushed: 2, read: 0, unchanged: 0 } };
  await reload();
  await expect(page.locator('[data-testid="ov-drift-acceptance-line"]')).toHaveText(
    ACCEPTANCE_LINE,
  );
  await expect(page.locator('[data-testid="ov-drift-pushes-line"]')).toHaveText(PUSHES_NO_SYNC_LINE);
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual(DRIFT_PARTS_WITH_BLOCKS);

  // With pushed, read and unchanged all 0, the pushes block is
  // left out, and the acceptance block stays.
  ctrl.writeback = { reorder_points: { pushed: 0, read: 0, unchanged: 0 } };
  await reload();
  await expect(page.locator('[data-testid="ov-drift-pushes"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="ov-drift-acceptance"]')).toHaveCount(1);
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-drift-acceptance-line',
    'open',
  ]);

  // With a remedy answer whose total's proposed is the string
  // "four", and a network error on the action read, two cards
  // render with no block and no Retry: the Stockout risk card and
  // the Excess and dead stock card, each with its head, blurb,
  // figures row and Open button.
  ctrl.remedy = {
    ...STOCKOUT_PROPOSALS,
    total: { proposed: 'four', chosen: 3 },
  };
  ctrl.action = 'network';
  await reload();
  await expect.poll(() => cardParts(page, 'ov-region-card-stockout')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect.poll(() => cardParts(page, 'ov-region-card-excess')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect(page.locator('#ov-region-card-stockout .ov-retry')).toHaveCount(0);
  await expect(page.locator('#ov-region-card-stockout [role="alert"]')).toHaveCount(0);
  await expect(page.locator('#ov-region-card-excess .ov-retry')).toHaveCount(0);
  await expect(page.locator('#ov-region-card-excess [role="alert"]')).toHaveCount(0);

  // With every read answering again, every block is back.
  ctrl.writeback = null;
  ctrl.remedy = null;
  ctrl.action = null;
  await reload();
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual(DRIFT_PARTS_WITH_BLOCKS);
  await expect.poll(() => cardParts(page, 'ov-region-card-stockout')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-stockout-proposals-line',
    'open',
  ]);
  await expect.poll(() => cardParts(page, 'ov-region-card-excess')).toEqual([
    'head',
    'blurb',
    'figures',
    'block:ov-excess-proposals-line',
    'open',
  ]);
  await expect(page.locator('[data-testid="ov-drift-acceptance-line"]')).toHaveText(
    ACCEPTANCE_LINE,
  );
  await expect(page.locator('[data-testid="ov-drift-pushes-line"]')).toHaveText(PUSHES_LINE);
  await expect(page.locator('[data-testid="ov-stockout-proposals-line"]')).toHaveText(REMEDY_LINE);
  await expect(page.locator('[data-testid="ov-excess-proposals-line"]')).toHaveText(ACTION_LINE);

  // After the six loads, six reads of each of the four paths have
  // gone out.
  expect(api.acceptanceGets).toBe(6);
  expect(api.writebackGets).toBe(6);
  expect(api.remedyGets).toBe(6);
  expect(api.actionGets).toBe(6);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without the blocks --------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-blocks.js', (route) => route.abort());
  const bareMock = await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  // The three value tiles render, and each list card holds its
  // head, blurb, figures row and Open button, with no block.
  await expect(bare.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect.poll(() => cardParts(bare, 'ov-region-card-drift')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect.poll(() => cardParts(bare, 'ov-region-card-excess')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect.poll(() => cardParts(bare, 'ov-region-card-stockout')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect(bare.locator('#view-overview .ov-proposals')).toHaveCount(0);

  // None of the four names is registered on window.OverviewBlocks.
  const bareBlocks = await bare.evaluate(() => {
    const registered = (name) => Boolean(window.OverviewBlocks && window.OverviewBlocks[name]);
    return {
      acceptance: registered('acceptance'),
      pushes: registered('pushes'),
      remedy: registered('remedy'),
      action: registered('action'),
    };
  });
  expect(bareBlocks).toEqual({
    acceptance: false,
    pushes: false,
    remedy: false,
    action: false,
  });

  // window.Overview.reset() and then window.Overview.activate()
  // read the summary again, and the cards render again with no
  // block.
  const summaryGetsBefore = bareMock.api.summaryGets;
  await bare.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => bareMock.api.summaryGets).toBeGreaterThan(summaryGetsBefore);
  await expect(bare.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect.poll(() => cardParts(bare, 'ov-region-card-drift')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect.poll(() => cardParts(bare, 'ov-region-card-excess')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);
  await expect.poll(() => cardParts(bare, 'ov-region-card-stockout')).toEqual(CARD_PARTS_WITHOUT_BLOCKS);

  // None of the four reads went out, and the page raised no error.
  expect(bareMock.api.acceptanceGets).toBe(0);
  expect(bareMock.api.writebackGets).toBe(0);
  expect(bareMock.api.remedyGets).toBe(0);
  expect(bareMock.api.actionGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- As a non-admin ------------------------------------------------------
  // A full reload with the session dropped, signed in through
  // bootAs as a user whose one role is 'user'.
  await page.evaluate(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });
  await page.reload();
  await bootAs(page, '/#/overview', 'user');

  // The admin-only control is absent while the page still renders:
  // nothing carries the admin-only marker, the Overview is the
  // current view, the value tiles stand and the blocks stand.
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('[data-admin-only]')).toHaveCount(0);
  await expect(
    page.locator('.nav-btn[data-view="overview"]'),
  ).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect.poll(() => cardParts(page, 'ov-region-card-drift')).toEqual(DRIFT_PARTS_WITH_BLOCKS);
  await expect(page.locator('[data-testid="ov-drift-acceptance-line"]')).toHaveText(
    ACCEPTANCE_LINE,
  );
  await expect(page.locator('[data-testid="ov-stockout-proposals-line"]')).toHaveText(REMEDY_LINE);
  await expect(page.locator('[data-testid="ov-excess-proposals-line"]')).toHaveText(ACTION_LINE);
  expect(pageErrors).toEqual([]);

  // --- The view's source ---------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'overview.js'), 'utf8');
  for (const movedFunction of [
    'proposalsAnswerValid',
    'proposalsBlock',
    'excessProposalsBlock',
    'driftAcceptanceValid',
    'driftAcceptanceBlock',
    'driftPushesCountOk',
    'driftPushesValid',
    'driftPushesBlock',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedFunction).toBe(false);
  }
  for (const movedVariable of [
    'STOCKOUT_PROPOSALS_PATH',
    'EXCESS_PROPOSALS_PATH',
    'DRIFT_ACCEPTANCE_PATH',
    'WRITEBACK_RECORD_PATH',
    'PROPOSAL_KINDS',
    'EXCESS_PROPOSAL_KINDS',
  ]) {
    const declared = new RegExp('\\b(?:var|let|const)\\s+' + movedVariable + '\\b').test(viewSource);
    expect(declared, 'overview.js still declares ' + movedVariable).toBe(false);
  }
  // BLOCK_NAMES names the four blocks, with 'acceptance' before
  // 'pushes'; other names are allowed.
  const blockNamesDecl = /var\s+BLOCK_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(blockNamesDecl, 'overview.js does not declare BLOCK_NAMES').not.toBeNull();
  const nameIndex = (name) => {
    const match = new RegExp('[\'"]' + name + '[\'"]').exec(blockNamesDecl[1]);
    return match ? match.index : -1;
  };
  const acceptanceIndex = nameIndex('acceptance');
  const pushesIndex = nameIndex('pushes');
  expect(acceptanceIndex, "BLOCK_NAMES does not name 'acceptance'").toBeGreaterThanOrEqual(0);
  expect(pushesIndex, "BLOCK_NAMES does not name 'pushes'").toBeGreaterThanOrEqual(0);
  expect(pushesIndex).toBeGreaterThan(acceptanceIndex);
  expect(nameIndex('remedy'), "BLOCK_NAMES does not name 'remedy'").toBeGreaterThanOrEqual(0);
  expect(nameIndex('action'), "BLOCK_NAMES does not name 'action'").toBeGreaterThanOrEqual(0);
});
