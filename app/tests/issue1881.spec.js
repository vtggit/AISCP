// Proving spec for AIERP issue #1881 — the Work queue's draft PO
// panel: the "Approve → draft PO" section of the detail pane moves
// out of app/js/queue.js into a module of its own,
// app/js/queue-draftpo.js, which registers itself on
// window.QueuePanels under the name "draftPo". The view gains
// PANEL_NAMES and attachPanels at boot, and calls the attached
// panels where it handled the section — render, load, clear, reset,
// click and input; a name with no registered panel, or a panel
// without the seven functions, is left out, and the rest of the view
// works without the section.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the reorder point list —
// two undecided rows at site S1, D1 and D2 —, the excess list — one
// row, X1 —, the stockout list — one row, Y1 —, empty decision
// histories, a posted decision answered with the stored decision,
// the by-key recommendation — D1's (suggested order quantity 120,
// unit cost 4.5) and Y1's (30 and 12), a 404 for any other row — and
// the draft PO route — a preview answering that it would create an
// order with the origin "AISCP/<item>/<site>" and a target (Odoo
// item "ODOO-<item>", site "WH", the posted supplier), a create
// answering the order "PO000042", a 404 for anything else. The
// sign-in goes through bootAs in app/tests/session.js, as an admin,
// on #/queue, and every page error is recorded.
//
// Proves, at 1440x900:
//   * with the panel: window.QueuePanels.draftPo is registered with
//     the seven functions; D1 is selected, the section's heading
//     reads "Approve → draft PO" and the section is the last part of
//     the detail pane; exactly one by-key read went out, for D1, and
//     the form reads 120 and 4.5, a blank supplier and disabled
//     buttons; with the supplier "V9" typed both buttons enable;
//     Preview shows "Would create a draft purchase order (origin:
//     AISCP/D1/S1)" and the target line "Odoo item ODOO-D1 · site
//     WH · vendor V9"; Create shows "Draft purchase order created:
//     PO000042"; the two posts carried D1, S1, "V9", 120 and 4.5,
//     with confirm false and then true; selecting D2, whose by-key
//     read answers 404, shows the section with a blank form, an
//     empty result and disabled buttons; on the Excess tab X1 shows
//     no section and no by-key read goes out for it; on the
//     Stockout tab Y1 shows the section last in the pane, with 30
//     and 12; window.Queue.reset() and then window.Queue.activate()
//     read the lists again and select D1, whose form reads 120 and
//     4.5 from a new by-key read for D1, with a blank supplier and
//     an empty result; the page raises no error;
//   * without it: a second page aborts its request for
//     js/queue-draftpo.js — D1 is selected, with its Accept button
//     and no section, and there is no window.QueuePanels.draftPo;
//     Accept posts D1's decision to /api/drift/decisions, the
//     decision block's badge reads "Accepted" and the Reorder
//     points tab's count drops to 1; D2 and then the Stockout tab
//     can still be selected, with no section; no by-key read and no
//     draft PO post go out, and the page raises no error;
//   * the view's source: app/js/queue.js declares none of the moved
//     functions draftPoEligible, draftPoInput, syncDraftPoButtons,
//     loadDraftPoPrefill, draftPoResultHtml, draftPoTargetHtml,
//     draftPoErrorText, renderDraftPoBlock and postDraftPo, and no
//     longer reads state.draftPo.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1881 freeform"): the merge gate builds its junit nodeids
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
function driftRow(item, rank) {
  return {
    rank,
    category: 'drift',
    direction: 'over',
    units_gap: 40,
    money_at_stake: 1000.0,
    unit_cost: 4.5,
    notes: [],
    money_basis: 'unit_cost',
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

// The excess list: one undecided row, X1.
const X1 = {
  rank: 1,
  category: 'excess',
  on_hand_units: 500,
  justified_units: 100,
  excess_units: 400,
  months_of_cover: 6.2,
  money_tied_up: 1200.0,
  item_description: null,
  item_code: 'X1',
  site_code: 'S1',
  as_of: '2026-12-01',
  decision: null,
  decision_lapsed: false,
};

// The stockout list: one undecided row, Y1.
const Y1 = {
  rank: 1,
  category: 'stockout',
  on_hand_units: 10,
  open_supply_units: 0,
  p_stockout: 0.85,
  lead_time_days: 14,
  days_of_cover: 3.1,
  expected_units_short: 60,
  money_at_risk: 700.0,
  item_description: null,
  item_code: 'Y1',
  site_code: 'S1',
  as_of: '2026-12-01',
  decision: null,
  decision_lapsed: false,
};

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
    draftPoPosts: [],
    decisionPosts: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    if (path === '/api/drift' && method === 'GET') {
      calls.driftLists += 1;
      return route.fulfill({ status: 200, json: [driftRow('D1', 1), driftRow('D2', 2)] });
    }
    if (path === '/api/excess' && method === 'GET') {
      calls.excessLists += 1;
      return route.fulfill({ status: 200, json: [X1] });
    }
    if (path === '/api/stockout' && method === 'GET') {
      calls.stockoutLists += 1;
      return route.fulfill({ status: 200, json: [Y1] });
    }
    if (path === '/api/settings' && method === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/erp-sources' && method === 'GET') {
      return route.fulfill({ status: 200, json: { sources: [], item_sites: [] } });
    }
    if (path === '/api/feed/status' && method === 'GET') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (
      method === 'GET' &&
      (path === '/api/drift/decisions' ||
        path === '/api/excess/decisions' ||
        path === '/api/stockout/decisions')
    ) {
      // The decision histories: empty.
      return route.fulfill({ status: 200, json: [] });
    }
    if (
      method === 'POST' &&
      (path === '/api/drift/decisions' ||
        path === '/api/excess/decisions' ||
        path === '/api/stockout/decisions')
    ) {
      // A posted decision: answered with the stored decision.
      const stored = request.postDataJSON();
      calls.decisionPosts.push(stored);
      return route.fulfill({ status: 200, json: stored });
    }
    if (path === '/api/recommendations/by-key' && method === 'GET') {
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
    if (path === '/api/replenishment/actions/draft-po' && method === 'POST') {
      const body = request.postDataJSON();
      calls.draftPoPosts.push(body);
      const usable =
        body &&
        typeof body === 'object' &&
        typeof body.item_code === 'string' &&
        typeof body.site_code === 'string' &&
        typeof body.supplier_code === 'string' &&
        typeof body.confirm === 'boolean';
      if (usable && body.confirm === false) {
        // The preview: it would create an order with the origin and
        // the target the Odoo client was called with.
        return route.fulfill({
          status: 200,
          json: {
            origin: 'AISCP/' + body.item_code + '/' + body.site_code,
            target: {
              item_code: 'ODOO-' + body.item_code,
              site_code: 'WH',
              supplier_code: body.supplier_code,
            },
          },
        });
      }
      if (usable && body.confirm === true) {
        // The create: the new order's name.
        return route.fulfill({ status: 200, json: { name: 'PO000042' } });
      }
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return calls;
}

test('issue1881 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panel ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const calls = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  // The panel registered itself on window.QueuePanels under the name
  // "draftPo", with the seven functions.
  const panelFns = await page.evaluate(() => {
    const panel = window.QueuePanels && window.QueuePanels.draftPo;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'].map((name) =>
      typeof panel[name] === 'function' ? name : null,
    );
  });
  expect(panelFns).toEqual(['attach', 'render', 'load', 'clear', 'reset', 'click', 'input']);

  // D1 is selected: the section's heading reads "Approve → draft
  // PO" and the section is the last part of the detail pane.
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  const section = page.locator('[data-testid="queue-draftpo"]');
  await expect(section).toHaveCount(1);
  await expect(section.locator('h3')).toHaveText('Approve → draft PO');
  expect(
    await page.evaluate(() => {
      const inner = document.querySelector('.q-detail-inner');
      const last = inner && inner.lastElementChild;
      return !!last && last.getAttribute('data-testid') === 'queue-draftpo';
    }),
    'the draft PO section is not the last part of the detail pane',
  ).toBe(true);

  // One by-key read went out, for D1: the form reads 120 and 4.5,
  // the supplier is blank and both buttons are disabled.
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('120');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('4.5');
  await expect(page.locator('#queue-draftpo-supplier')).toHaveValue('');
  await expect(page.locator('#q-draftpo-preview')).toBeDisabled();
  await expect(page.locator('#q-draftpo-confirm')).toBeDisabled();
  expect(calls.byKey).toEqual([{ item: 'D1', site: 'S1' }]);

  // With the supplier "V9" typed, both buttons enable.
  await page.fill('#queue-draftpo-supplier', 'V9');
  await expect(page.locator('#q-draftpo-preview')).toBeEnabled();
  await expect(page.locator('#q-draftpo-confirm')).toBeEnabled();

  // Preview: the would-create outcome with the origin, and the
  // target line.
  await page.click('#q-draftpo-preview');
  const result = page.locator('[data-testid="queue-draftpo-result"]');
  await expect(result).toContainText(
    'Would create a draft purchase order (origin: AISCP/D1/S1)',
  );
  await expect(page.locator('[data-testid="queue-draftpo-target"]')).toHaveText(
    'Odoo item ODOO-D1 · site WH · vendor V9',
  );

  // Create: the new order's name.
  await page.click('#q-draftpo-confirm');
  await expect(result).toHaveText('Draft purchase order created: PO000042');

  // The two posts carried D1, S1, "V9", 120 and 4.5, with confirm
  // false and then true.
  expect(calls.draftPoPosts).toEqual([
    { item_code: 'D1', site_code: 'S1', supplier_code: 'V9', quantity: 120, unit_price: 4.5, confirm: false },
    { item_code: 'D1', site_code: 'S1', supplier_code: 'V9', quantity: 120, unit_price: 4.5, confirm: true },
  ]);

  // Selecting D2, whose by-key read answers 404, shows the section
  // with a blank form, an empty result and disabled buttons.
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-detail-title')).toHaveText('D2');
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('');
  await expect(page.locator('#queue-draftpo-supplier')).toHaveValue('');
  await expect(result).toHaveText('');
  await expect(page.locator('#q-draftpo-preview')).toBeDisabled();
  await expect(page.locator('#q-draftpo-confirm')).toBeDisabled();
  await expect.poll(() => calls.byKey.length).toBe(2);
  expect(calls.byKey).toEqual([
    { item: 'D1', site: 'S1' },
    { item: 'D2', site: 'S1' },
  ]);

  // On the Excess tab, X1 shows no section, and no by-key read goes
  // out for it.
  await page.click('.q-tab[data-kind="excess"]');
  await expect(page.locator('.q-detail-title')).toHaveText('X1');
  await expect(page.locator('[data-testid="queue-draftpo"]')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(calls.byKey).toEqual([
    { item: 'D1', site: 'S1' },
    { item: 'D2', site: 'S1' },
  ]);

  // On the Stockout tab, Y1 shows the section last in the pane, with
  // 30 and 12.
  await page.click('.q-tab[data-kind="stockout"]');
  await expect(page.locator('.q-detail-title')).toHaveText('Y1');
  await expect(page.locator('[data-testid="queue-draftpo"]')).toHaveCount(1);
  expect(
    await page.evaluate(() => {
      const inner = document.querySelector('.q-detail-inner');
      const last = inner && inner.lastElementChild;
      return !!last && last.getAttribute('data-testid') === 'queue-draftpo';
    }),
    'the draft PO section is not the last part of the detail pane',
  ).toBe(true);
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('30');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('12');

  // window.Queue.reset() and then window.Queue.activate() read the
  // lists again and select D1: its form reads 120 and 4.5 from a new
  // by-key read for D1, with a blank supplier and an empty result.
  await page.evaluate(() => {
    window.Queue.reset();
    window.Queue.activate();
  });
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  await expect(page.locator('#queue-draftpo-qty')).toHaveValue('120');
  await expect(page.locator('#queue-draftpo-price')).toHaveValue('4.5');
  await expect(page.locator('#queue-draftpo-supplier')).toHaveValue('');
  await expect(page.locator('[data-testid="queue-draftpo-result"]')).toHaveText('');
  expect(calls.driftLists).toBe(2);
  expect(calls.excessLists).toBe(2);
  expect(calls.stockoutLists).toBe(2);
  expect(calls.byKey).toEqual([
    { item: 'D1', site: 'S1' },
    { item: 'D2', site: 'S1' },
    { item: 'Y1', site: 'S1' },
    { item: 'D1', site: 'S1' },
  ]);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/queue-draftpo.js', (route) => route.abort());
  const bareCalls = await mockQueueApi(bare);
  await bootAs(bare, '/#/queue', 'admin');

  // D1 is selected, with its Accept button and no section, and there
  // is no window.QueuePanels.draftPo.
  await expect(bare.locator('.q-detail-title')).toHaveText('D1');
  await expect(bare.locator('#q-accept')).toBeVisible();
  await expect(bare.locator('[data-testid="queue-draftpo"]')).toHaveCount(0);
  expect(
    await bare.evaluate(() => Boolean(window.QueuePanels && window.QueuePanels.draftPo)),
    'window.QueuePanels.draftPo exists without the panel script',
  ).toBe(false);

  // Accept posts D1's decision to /api/drift/decisions; the decision
  // block's badge reads "Accepted" and the Reorder points tab's
  // count drops to 1.
  await bare.click('#q-accept');
  await expect(bare.locator('.q-decision .badge')).toHaveText('Accepted');
  await expect(bare.locator('.q-tab[data-kind="drift"]')).toHaveText('Reorder points 1');
  expect(bareCalls.decisionPosts).toEqual([{ item_code: 'D1', site_code: 'S1', decision: 'accepted' }]);

  // D2 and then the Stockout tab can still be selected, with no
  // section.
  await bare.click('.q-row[data-item="D2"]');
  await expect(bare.locator('.q-detail-title')).toHaveText('D2');
  await expect(bare.locator('[data-testid="queue-draftpo"]')).toHaveCount(0);
  await bare.click('.q-tab[data-kind="stockout"]');
  await expect(bare.locator('.q-detail-title')).toHaveText('Y1');
  await expect(bare.locator('[data-testid="queue-draftpo"]')).toHaveCount(0);

  // No by-key read and no draft PO post went out, and the page
  // raised no error.
  await bare.waitForLoadState('networkidle');
  expect(bareCalls.byKey).toEqual([]);
  expect(bareCalls.draftPoPosts).toEqual([]);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'queue.js'), 'utf8');
  for (const movedFunction of [
    'draftPoEligible',
    'draftPoInput',
    'syncDraftPoButtons',
    'loadDraftPoPrefill',
    'draftPoResultHtml',
    'draftPoTargetHtml',
    'draftPoErrorText',
    'renderDraftPoBlock',
    'postDraftPo',
  ]) {
    const declared = new RegExp('function\\s+' + movedFunction + '\\s*\\(').test(viewSource);
    expect(declared, 'queue.js still declares ' + movedFunction).toBe(false);
  }
  expect(
    new RegExp('state\\.draftPo\\b').test(viewSource),
    'queue.js still reads state.draftPo',
  ).toBe(false);
});
