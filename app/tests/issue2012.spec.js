// Proving spec for AIERP issue #2012 — the Work queue's draft PO
// panel (app/js/queue-draftpo.js): the quantity and the unit price
// read as typed numbers, and a blank quantity or unit price is
// missing, so it never counts as 0 — the Preview (confirm false) and
// Create (confirm true) buttons stay disabled until the supplier is
// non-blank, the quantity is a number of at least 1 and the unit
// price a number of at least 0.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the reorder point list — two rows, D1 and
// D2, at site S1 —; the excess list — one row, X1 —; the stockout
// list — one row, Y1 —; the empty decision histories; the by-key
// recommendation — D1's, the suggested order quantity 120 and no
// unit cost, and Y1's, 30 and 12, a 404 for any other row — and the
// draft PO route — a preview answering the origin
// "AISCP/<item>/<site>" and a target, a create answering the order
// "PO000042", a 404 for anything else. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, on #/queue, and every
// page error is recorded.
//
// Proves, at 1440x900:
//   * D1, whose by-key read carries no unit cost: the quantity reads
//     120, the price and the supplier are blank, and exactly one
//     by-key read went out, for D1 at S1;
//   * no price: with the supplier "V9" typed, the Preview
//     (#q-draftpo-preview) and Create (#q-draftpo-confirm) stay
//     disabled — a blank unit price is missing, not 0;
//   * text that is no number: with "1e" typed key by key into the
//     price, the price reads back blank and both buttons stay
//     disabled; the price is then cleared;
//   * a typed 0: with 0 as the price, both buttons enable, and
//     Preview shows a result that contains "Would create a draft
//     purchase order (origin: AISCP/D1/S1)";
//   * cleared again: with the price cleared, both buttons disable;
//   * a typed price: with 7.25 as the price, Create enables, and
//     pressing it shows exactly "Draft purchase order created:
//     PO000042";
//   * no quantity: with the quantity cleared, both buttons disable;
//   * D2, whose by-key read answers 404: a second by-key read went
//     out and the price is blank; with the supplier "V9" and 5 as the
//     quantity both buttons stay disabled, and with 1 as the price
//     both enable;
//   * Y1, with a unit cost: on the Stockout tab the quantity reads
//     30 and the price 12, and with the supplier "V9" typed both
//     buttons enable;
//   * the posts: exactly two draft PO posts went out — the preview
//     with the price 0 and confirm false, then the create with the
//     price 7.25 and confirm true — and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2012 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// Give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// --- the mocked lists -------------------------------------------------
// The reorder points list: two rows at site S1, D1 first.
function driftRow(item, rank) {
  return {
    rank,
    category: 'drift',
    direction: 'over',
    units_gap: 40,
    money_at_stake: 1000.0,
    unit_cost: 4.5,
    money_basis: 'unit_cost',
    notes: [],
    reorder_point: 100.0,
    reorder_point_units: 100,
    safety_stock: 20.0,
    arithmetic: 'ROP = 80 + 20 = 100 units',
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

// The excess list: one row, X1.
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

// The stockout list: one row, Y1.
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
// and record the by-key reads and the draft PO posts the assertions
// count. The caller registers this before bootAs's auth routes, which
// then answer /api/auth/* ahead of the catch-all 404.
async function mockQueueApi(page) {
  const calls = {
    byKey: [],
    draftPoPosts: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (pathname === '/api/drift' && method === 'GET') {
      return route.fulfill({ status: 200, json: [driftRow('D1', 1), driftRow('D2', 2)] });
    }
    if (pathname === '/api/excess' && method === 'GET') {
      return route.fulfill({ status: 200, json: [X1] });
    }
    if (pathname === '/api/stockout' && method === 'GET') {
      return route.fulfill({ status: 200, json: [Y1] });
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
    if (pathname === '/api/recommendations/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      calls.byKey.push({ item, site });
      if (item === 'D1' && site === 'S1') {
        // D1's read: the suggested order quantity, no unit cost.
        return route.fulfill({
          status: 200,
          json: { suggested_order_quantity: 120, unit_cost: null },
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
    if (pathname === '/api/replenishment/actions/draft-po' && method === 'POST') {
      const body = request.postDataJSON();
      calls.draftPoPosts.push(body);
      if (body && body.confirm === false) {
        // The preview: the origin and the target the client was
        // called with.
        return route.fulfill({
          status: 200,
          json: {
            origin: 'AISCP/' + body.item_code + '/' + body.site_code,
            target: {
              item_code: body.item_code,
              site_code: body.site_code,
              supplier_code: body.supplier_code,
            },
          },
        });
      }
      if (body && body.confirm === true) {
        // The create: the new order's name.
        return route.fulfill({ status: 200, json: { name: 'PO000042' } });
      }
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return calls;
}

test('issue2012 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const calls = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  const qty = page.locator('#queue-draftpo-qty');
  const price = page.locator('#queue-draftpo-price');
  const supplier = page.locator('#queue-draftpo-supplier');
  const preview = page.locator('#q-draftpo-preview');
  const confirm = page.locator('#q-draftpo-confirm');
  const result = page.locator('[data-testid="queue-draftpo-result"]');

  // D1, with no unit cost: the quantity reads 120, the price and the
  // supplier are blank, and one by-key read went out, for D1 at S1.
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  await expect(qty).toHaveValue('120');
  await expect(price).toHaveValue('');
  await expect(supplier).toHaveValue('');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();
  expect(calls.byKey).toEqual([{ item: 'D1', site: 'S1' }]);

  // No price: with the supplier "V9" typed, both buttons stay
  // disabled — a blank unit price is missing, so it never counts as 0.
  await supplier.fill('V9');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();

  // Text that is no number: with "1e" typed key by key into the price,
  // the price reads back blank and both buttons stay disabled.
  await page.type('#queue-draftpo-price', '1e');
  await expect(price).toHaveValue('');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();
  // The price is then cleared.
  await price.fill('');

  // A typed 0: with 0 as the price, both buttons enable, and Preview
  // shows a result that contains the would-create outcome with the
  // origin.
  await price.fill('0');
  await expect(preview).toBeEnabled();
  await expect(confirm).toBeEnabled();
  await preview.click();
  await expect(result).toContainText(
    'Would create a draft purchase order (origin: AISCP/D1/S1)',
  );

  // Cleared again: with the price cleared, both buttons disable.
  await price.fill('');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();

  // A typed price: with 7.25 as the price, Create is enabled, and
  // pressing it shows exactly the created outcome.
  await price.fill('7.25');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(result).toHaveText('Draft purchase order created: PO000042');

  // No quantity: with the quantity cleared, both buttons disable.
  await qty.fill('');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();

  // D2, whose by-key read answers 404: after a click on D2's row, a
  // second by-key read went out and the price is blank.
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-detail-title')).toHaveText('D2');
  await expect.poll(() => calls.byKey.length).toBe(2);
  expect(calls.byKey).toEqual([
    { item: 'D1', site: 'S1' },
    { item: 'D2', site: 'S1' },
  ]);
  await expect(price).toHaveValue('');

  // With the supplier "V9" and 5 as the quantity, both buttons stay
  // disabled; with 1 as the price, both enable.
  await supplier.fill('V9');
  await qty.fill('5');
  await expect(preview).toBeDisabled();
  await expect(confirm).toBeDisabled();
  await price.fill('1');
  await expect(preview).toBeEnabled();
  await expect(confirm).toBeEnabled();

  // Y1, with a unit cost: on the Stockout tab the quantity reads 30
  // and the price 12, and with the supplier "V9" typed both buttons
  // enable.
  await page.click('.q-tab[data-kind="stockout"]');
  await expect(page.locator('.q-detail-title')).toHaveText('Y1');
  await expect(qty).toHaveValue('30');
  await expect(price).toHaveValue('12');
  await supplier.fill('V9');
  await expect(preview).toBeEnabled();
  await expect(confirm).toBeEnabled();

  // The posts: exactly two draft PO posts went out — the preview with
  // the price 0 and confirm false, then the create with the price
  // 7.25 and confirm true — and the page raised no error.
  expect(calls.draftPoPosts).toEqual([
    { item_code: 'D1', site_code: 'S1', supplier_code: 'V9', quantity: 120, unit_price: 0, confirm: false },
    { item_code: 'D1', site_code: 'S1', supplier_code: 'V9', quantity: 120, unit_price: 7.25, confirm: true },
  ]);
  expect(pageErrors).toEqual([]);
});
