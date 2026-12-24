// Proving spec for AIERP issue #1920 — the Work queue's remedy panel
// (app/js/queue-remedy.js) and reorder panel (app/js/queue-reorder.js):
// the detail pane's remedy sections and the Reorder points tab's
// service level line and Order quantity block move out of
// app/js/queue.js into a module of their own, each registering
// itself on window.QueuePanels — "remedy" and "reorder" —, and the
// view keeps its attached panels by name and places each panel's
// section through panelHtml(name).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the reorder point list — D1, with the
// service level 0.98 from class A, the economic order quantity of
// 171 units for 85.5 days of cover at an order cost of 50 and a
// holding rate of 0.25, the recommended max 230, the ERP's order
// quantity 50 and no ERP max, and D2, with neither a service level
// nor an order quantity, both at site S1 —; the excess list — X1,
// whose remedy is a reduce with a reason, and X2, which has no
// remedy key —; the stockout list — Y1, whose remedy is an expedite
// of line 2 of order PO000123 from Acme Supply, 1,200 units expected
// 2026-12-18, with a reason, and Y2, whose remedy is null —; empty
// decision histories; a posted decision answered with the stored
// decision; the by-key recommendation for D1 and Y1; and a 404 for
// anything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/queue, and every page
// error is recorded.
//
// Proves, at 1440x900:
//   * with the panels: window.QueuePanels.remedy and
//     window.QueuePanels.reorder are registered with the seven
//     functions; the parts of the detail pane — each child of
//     .q-detail-inner, read by its data-testid or, without one, its
//     first class — hold, in order, for D1 the head, the figure
//     tiles, the Decision block and the Why block, the line
//     "Service level 98% · class A
//     level", the Order quantity block (facts "171 units · 85.5 days
//     of cover", "230 units", "50" and an em dash, the basis line
//     "Economic order quantity at $50 an order and 25% a year
//     holding cost." and the arithmetic), then the draft PO section;
//     D2's pane holds neither the service level line nor the block;
//     on the Stockout risk tab Y1's pane holds the "Proposed remedy"
//     section right after the figure tiles and right before the
//     Decision block, then the Why block and the draft PO section
//     last, the proposal
//     reading "Expedite: order PO000123 line 2 from Acme Supply,
//     1,200 units expected 2026-12-18." with the reason line
//     following, and Y2's section reads "No remedy proposed."; on
//     the Excess and dead stock tab X1's pane holds the "Proposed
//     action" section right after the figure tiles and right before
//     the Decision block, then the Why block,
//     reading "Reduce." and the reason, and X2's pane holds no
//     section; window.Queue.reset() and then window.Queue.activate()
//     read the three lists again and select D1, whose two parts are
//     back in place; the page raises no error;
//   * without them: a second page aborts its requests for
//     js/queue-remedy.js and js/queue-reorder.js — neither panel is
//     registered, and window.QueuePanels.draftPo is; D1's pane holds
//     the head, the tiles, the Decision block, the Why block and the
//     draft PO section; Accept posts D1's decision, the decision
//     block's badge reads "Accepted" and the Reorder points tab's
//     count drops to 1; Y1's pane holds the head, the tiles, the
//     Decision block, the Why block and the draft PO section; X1's
//     pane holds the head, the tiles, the Decision block and the
//     Why block; the page raises no error;
//   * the view's source: app/js/queue.js declares none of the moved
//     functions remedyValue, remedySupplier, remedyProposalText,
//     remedyHtml, excessRemedyProposalText, excessRemedyHtml,
//     holdingRatePercent, serviceLevelPercent, serviceLevelHtml and
//     orderQuantityHtml.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1920 freeform"): the merge gate builds its junit nodeids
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

// --- the mocked lists -------------------------------------------------
// The reorder points list: two undecided rows at site S1, D1 first.
// D1 carries the class-A service level and an economic order
// quantity; D2 carries neither a service level nor an order
// quantity.
function driftRow(item, rank) {
  return {
    rank,
    category: 'drift',
    direction: 'over',
    units_gap: 40,
    money_at_stake: 1000.0,
    unit_cost: 4.5,
    notes: [],
    reorder_point: 100.0,
    reorder_point_units: 100,
    safety_stock: 20.0,
    arithmetic: 'ROP = 80 + 20 = 100 units',
    // Far enough from the recommendation that an accepted decision
    // reads "Accepted", not "Applied".
    current_reorder_point: 140,
    mu_l: 80,
    sigma_l: 20,
    k: 1.28,
    item_description: null,
    item_code: item,
    site_code: 'S1',
    as_of: '2026-12-01',
    decision: null,
    decision_lapsed: false,
  };
}

const D1_OQ_ARITHMETIC =
  'EOQ = sqrt(2 x 90 x 50 / (4.5 x 0.25)) = 171.2 -> 171 units';

const D1 = Object.assign(driftRow('D1', 1), {
  service_level: 0.98,
  service_level_source: { source: 'class', abc_class: 'A' },
  order_quantity: {
    basis: 'eoq',
    order_quantity_units: 171,
    cover_days: 85.5,
    recommended_max_units: 230,
    current_order_qty: 50,
    current_max_qty: null,
    order_cost: 50,
    holding_rate: 0.25,
    arithmetic: D1_OQ_ARITHMETIC,
  },
});

const D2 = driftRow('D2', 2);

// The excess list: X1 carries a reduce remedy with a reason; X2 has
// no remedy key (an older server).
const X1_REMEDY_REASON = 'Demand has fallen; cover runs to 2027.';

function excessRow(item, rank) {
  return {
    rank,
    category: 'excess',
    on_hand_units: 500,
    justified_units: 100,
    excess_units: 400,
    months_of_cover: 6.2,
    money_tied_up: 1200.0,
    item_description: null,
    item_code: item,
    site_code: 'S1',
    as_of: '2026-12-01',
    decision: null,
    decision_lapsed: false,
  };
}

const X1 = Object.assign(excessRow('X1', 1), {
  remedy: { kind: 'reduce', reason: X1_REMEDY_REASON },
});

const X2 = excessRow('X2', 2);

// The stockout list: Y1 carries an expedite remedy with a reason;
// Y2's remedy is null.
const Y1_REMEDY_REASON = 'Cover runs out before the open order lands.';

function stockoutRow(item, rank) {
  return {
    rank,
    category: 'stockout',
    on_hand_units: 10,
    open_supply_units: 0,
    p_stockout: 0.85,
    lead_time_days: 14,
    days_of_cover: 3.1,
    expected_units_short: 60,
    money_at_risk: 700.0,
    item_description: null,
    item_code: item,
    site_code: 'S1',
    as_of: '2026-12-01',
    decision: null,
    decision_lapsed: false,
  };
}

const Y1 = Object.assign(stockoutRow('Y1', 1), {
  remedy: {
    kind: 'expedite',
    order_type: 'RO',
    order_nbr: 'PO000123',
    line_nbr: '2',
    expected_on: '2026-12-18',
    supplier_code: 'ACS',
    supplier_name: 'Acme Supply',
    units: 1200,
    reason: Y1_REMEDY_REASON,
  },
});

const Y2 = Object.assign(stockoutRow('Y2', 2), { remedy: null });

// Mock every /api/* call the queue (and the shell around it) makes,
// and record the reads and posts the assertions count. The caller
// registers this before bootAs's auth routes, which then answer
// /api/auth/* ahead of the catch-all 404.
async function mockQueueApi(page) {
  const calls = {
    driftLists: 0,
    excessLists: 0,
    stockoutLists: 0,
    byKey: [],
    decisionPosts: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (pathname === '/api/drift' && method === 'GET') {
      calls.driftLists += 1;
      return route.fulfill({ status: 200, json: [D1, D2] });
    }
    if (pathname === '/api/excess' && method === 'GET') {
      calls.excessLists += 1;
      return route.fulfill({ status: 200, json: [X1, X2] });
    }
    if (pathname === '/api/stockout' && method === 'GET') {
      calls.stockoutLists += 1;
      return route.fulfill({ status: 200, json: [Y1, Y2] });
    }
    if (pathname === '/api/settings' && method === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (pathname === '/api/erp-sources' && method === 'GET') {
      return route.fulfill({ status: 200, json: { sources: [], item_sites: [] } });
    }
    if (pathname === '/api/feed/status' && method === 'GET') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (
      method === 'GET' &&
      (pathname === '/api/drift/decisions' ||
        pathname === '/api/excess/decisions' ||
        pathname === '/api/stockout/decisions')
    ) {
      // The decision histories: empty.
      return route.fulfill({ status: 200, json: [] });
    }
    if (
      method === 'POST' &&
      (pathname === '/api/drift/decisions' ||
        pathname === '/api/excess/decisions' ||
        pathname === '/api/stockout/decisions')
    ) {
      // A posted decision: answered with the stored decision.
      const stored = request.postDataJSON();
      calls.decisionPosts.push(stored);
      return route.fulfill({ status: 200, json: stored });
    }
    if (pathname === '/api/recommendations/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      calls.byKey.push({ item, site });
      if (item === 'D1' && site === 'S1') {
        return route.fulfill({
          status: 200,
          json: { suggested_order_quantity: 120, unit_cost: 4.5 },
        });
      }
      if (item === 'Y1' && site === 'S1') {
        return route.fulfill({
          status: 200,
          json: { suggested_order_quantity: 30, unit_cost: 12 },
        });
      }
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return calls;
}

// The parts of the detail pane, in order: each child of
// .q-detail-inner, by its data-testid or, without one, its first
// class.
async function detailParts(page) {
  return page.evaluate(() => {
    const inner = document.querySelector('.q-detail-inner');
    if (!inner) {
      return null;
    }
    return Array.from(inner.children).map((child) => {
      const testId = child.getAttribute('data-testid');
      if (testId) {
        return testId;
      }
      const classes = (child.getAttribute('class') || '').trim().split(/\s+/);
      return classes[0] || child.tagName.toLowerCase();
    });
  });
}

test('issue1920 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panels ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const calls = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  // Both panels registered on window.QueuePanels with the seven
  // functions.
  expect(
    await page.evaluate(() => {
      const panels = window.QueuePanels || {};
      const fns = ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'];
      const report = {};
      for (const name of ['remedy', 'reorder']) {
        const panel = panels[name];
        report[name] = panel
          ? fns.map((fn) => (typeof panel[fn] === 'function' ? fn : null))
          : null;
      }
      return report;
    }),
  ).toEqual({
    remedy: ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'],
    reorder: ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'],
  });

  // D1 is selected: the head, the figure tiles, the Decision block
  // and the Why block, the service level line, the Order quantity
  // block, then the draft PO section.
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'q-service-level',
    'q-orderqty',
    'queue-draftpo',
  ]);
  await expect(page.locator('.q-service-level')).toHaveText(
    'Service level 98% \u00b7 class A level',
  );
  expect(
    await page.evaluate(() =>
      Array.from(document.querySelectorAll('.q-orderqty .q-oq-fact dd')).map(
        (dd) => dd.textContent,
      ),
    ),
  ).toEqual(['171 units \u00b7 85.5 days of cover', '230 units', '50', '\u2014']);
  await expect(page.locator('.q-orderqty .q-oq-basis')).toHaveText(
    'Economic order quantity at $50 an order and 25% a year holding cost.',
  );
  await expect(page.locator('.q-orderqty .q-oq-arithmetic')).toHaveText(
    D1_OQ_ARITHMETIC,
  );
  // The by-key recommendation for D1 prefilled the draft PO form.
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('120');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('4.5');

  // D2's pane holds neither the service level line nor the block.
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-detail-title')).toHaveText('D2');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ]);
  expect(await page.locator('.q-service-level').count()).toBe(0);
  expect(await page.locator('.q-orderqty').count()).toBe(0);

  // Stockout risk: Y1's "Proposed remedy" section right after the
  // figure tiles and right before the Decision block, then the Why
  // block and the draft PO section last.
  await page.click('.q-tab[data-kind="stockout"]');
  await expect(page.locator('.q-detail-title')).toHaveText('Y1');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'queue-remedy',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ]);
  await expect(page.locator('[data-testid="queue-remedy-proposal"]')).toHaveText(
    'Expedite: order PO000123 line 2 from Acme Supply, 1,200 units expected 2026-12-18.',
  );
  await expect(page.locator('[data-testid="queue-remedy-reason"]')).toHaveText(
    Y1_REMEDY_REASON,
  );
  // The by-key recommendation for Y1 prefilled the draft PO form.
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('30');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('12');

  // Y2's section reads "No remedy proposed."
  await page.click('.q-row[data-item="Y2"]');
  await expect(page.locator('.q-detail-title')).toHaveText('Y2');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'queue-remedy',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ]);
  await expect(page.locator('[data-testid="queue-remedy-none"]')).toHaveText(
    'No remedy proposed.',
  );

  // Excess and dead stock: X1's "Proposed action" section right
  // after the figure tiles and right before the Decision block,
  // then the Why block; X2's pane holds no section.
  await page.click('.q-tab[data-kind="excess"]');
  await expect(page.locator('.q-detail-title')).toHaveText('X1');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'queue-excess-remedy',
    'q-decision',
    'q-why',
  ]);
  await expect(page.locator('[data-testid="queue-excess-remedy-proposal"]')).toHaveText(
    'Reduce.',
  );
  await expect(page.locator('[data-testid="queue-excess-remedy-reason"]')).toHaveText(
    X1_REMEDY_REASON,
  );

  await page.click('.q-row[data-item="X2"]');
  await expect(page.locator('.q-detail-title')).toHaveText('X2');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
  ]);

  // Reset: the three lists read again, D1 selected, its two parts
  // back in place.
  expect(calls.driftLists).toBe(1);
  expect(calls.excessLists).toBe(1);
  expect(calls.stockoutLists).toBe(1);
  await page.evaluate(() => {
    window.Queue.reset();
    window.Queue.activate();
  });
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  expect(await detailParts(page)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'q-service-level',
    'q-orderqty',
    'queue-draftpo',
  ]);
  expect(calls.driftLists).toBe(2);
  expect(calls.excessLists).toBe(2);
  expect(calls.stockoutLists).toBe(2);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without them -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/queue-remedy.js', (route) => route.abort());
  await bare.route('**/js/queue-reorder.js', (route) => route.abort());
  const bareCalls = await mockQueueApi(bare);
  await bootAs(bare, '/#/queue', 'admin');

  // Neither panel is registered, and the draft PO panel is.
  expect(
    await bare.evaluate(() => {
      const panels = window.QueuePanels || {};
      const fns = ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'];
      return {
        remedy: Boolean(panels.remedy),
        reorder: Boolean(panels.reorder),
        draftPo: panels.draftPo
          ? fns.every((fn) => typeof panels.draftPo[fn] === 'function')
          : false,
      };
    }),
  ).toEqual({ remedy: false, reorder: false, draftPo: true });

  // D1's pane: the head, the tiles, the Decision block, the Why
  // block and the draft PO section.
  await expect(bare.locator('.q-detail-title')).toHaveText('D1');
  expect(await detailParts(bare)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ]);

  // Accept posts D1's decision; the decision block's badge reads
  // "Accepted" and the Reorder points tab's count drops to 1.
  await bare.click('#q-accept');
  await expect(bare.locator('.q-decision .badge')).toHaveText('Accepted');
  await expect(bare.locator('.q-tab[data-kind="drift"]')).toHaveText('Reorder points 1');
  expect(bareCalls.decisionPosts).toEqual([
    { item_code: 'D1', site_code: 'S1', decision: 'accepted' },
  ]);

  // Y1's pane: the head, the tiles, the Decision block, the Why
  // block and the draft PO section.
  await bare.click('.q-tab[data-kind="stockout"]');
  await expect(bare.locator('.q-detail-title')).toHaveText('Y1');
  expect(await detailParts(bare)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ]);

  // X1's pane: the head, the tiles, the Decision block and the Why
  // block.
  await bare.click('.q-tab[data-kind="excess"]');
  await expect(bare.locator('.q-detail-title')).toHaveText('X1');
  expect(await detailParts(bare)).toEqual([
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
  ]);

  // The page raised no error.
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source ---------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'queue.js'), 'utf8');
  for (const movedFunction of [
    'remedyValue',
    'remedySupplier',
    'remedyProposalText',
    'remedyHtml',
    'excessRemedyProposalText',
    'excessRemedyHtml',
    'holdingRatePercent',
    'serviceLevelPercent',
    'serviceLevelHtml',
    'orderQuantityHtml',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'queue.js still declares ' + movedFunction).toBe(false);
  }
});
