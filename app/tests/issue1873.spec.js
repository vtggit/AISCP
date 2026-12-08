// Proving spec for AIERP issue #1873 — the Order plan view's
// transfers panel: the transfer suggestions section (issue #856),
// the plan rows' transfer marks (issue #862) and the transfer
// release control (issue #883) move out of app/js/orders.js into a
// module of its own, app/js/orders-transfers.js, which registers
// itself on window.OrdersPanels under the name "transfers". The view
// attaches each registered panel at boot with one host object,
// renders the attached panels where the section used to sit, takes
// the rows' marks from the transfers panel's lineMarks, gives the
// click target to the attached panels and resets them before its
// render.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the plan, one Acumatica
// supplier block, "Acme Fasteners", whose two lines are A (100
// units, $100) and B (50 units, $50), both at site 159; the
// transfers answer, one Acumatica suggestion, 120 units of A from
// site 154 to site 159, worth "120.00"; the transfer release, the
// preview's one group (154 to 159, A, 120), and for a body with
// confirm the same group with the outcome "created" and the
// reference "TR-0042"; and a 404 for anything else. The sign-in
// goes through bootAs in app/tests/session.js, as an admin, and
// every page error is recorded.
//
// Proves, at 1440x900:
//   * with the panel: window.OrdersPanels.transfers is registered;
//     the "Transfer suggestions" section is the last element in the
//     screen's body and no transfers read goes out before its button
//     is clicked; the click sends exactly one transfers read; the
//     summary reads "1 transfers · $120", the table has one row and
//     the button reads "Refresh transfer suggestions"; A's plan
//     line, and only it, carries data-transfer="true" and the note
//     "transfer of 120 from site 154 could cover this"; the row's
//     Release button posts exactly the one suggestion's item and
//     sites, the panel's Confirm posts the same with confirm and the
//     outcome reads "Transfer TR-0042 created on hold"; the page
//     raises no error;
//   * without it: a second page aborts its request for
//     js/orders-transfers.js — the supplier block shows both lines,
//     with no transfer mark, and its totals read "2 lines · $150";
//     the block is the last element in the body, there is no
//     transfers section and no window.OrdersPanels.transfers;
//     Refresh reads the plan again; no transfers read and no release
//     post goes out, and the page raises no error;
//   * the view's source: app/js/orders.js declares none of the moved
//     functions loadTransfers, lineTransferMarks, transferNoteText,
//     sendTransferRelease, startTransferPreview, transfersSectionHtml
//     and transferReleasePanelHtml, and no variable named
//     TRANSFERS_PATH, TRANSFERS_TITLE, TRANSFER_RELEASE_PATH,
//     TRANSFER_RELEASE_403, NOTHING_TO_TRANSFER_RELEASE,
//     TRANSFER_OUTCOME_CLASS, transfersSeq or transferReleaseGen.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1873 freeform"): the merge gate builds its junit nodeids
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

const AS_OF = '2026-12-04';

// The supplier block's line A: 100 units of A at site 159, worth
// $100, not short of need (no top-ups read goes out for the block).
function lineA() {
  return {
    item_code: 'A',
    site_code: '159',
    position_units: 40,
    reorder_point_units: 20,
    daily_demand: 2,
    due_in_days: 3,
    order_by: '2026-12-09',
    lead_time_days: 6,
    arrives_on: '2026-12-15',
    raw_quantity: 100,
    quantity: 100,
    adjustments: [],
    short_of_need: false,
    terms: { min_order_qty: 25, lot_size: null, max_order_qty: null },
    unit_cost: 1,
    value: 100,
    arithmetic: 'raw 100, within the minimum of 25 and no lot to round',
    supplier_code: 'SUP-ACME',
    source_system: 'acumatica',
  };
}

// The supplier block's line B: 50 units of B at site 159, worth
// $50, no suggestion receives at it (no transfer mark).
function lineB() {
  return {
    item_code: 'B',
    site_code: '159',
    position_units: 10,
    reorder_point_units: 8,
    daily_demand: 1,
    due_in_days: 5,
    order_by: '2026-12-11',
    lead_time_days: 6,
    arrives_on: '2026-12-17',
    raw_quantity: 50,
    quantity: 50,
    adjustments: [],
    short_of_need: false,
    terms: { min_order_qty: 25, lot_size: null, max_order_qty: null },
    unit_cost: 1,
    value: 50,
    arithmetic: 'raw 50, within the minimum of 25 and no lot to round',
    supplier_code: 'SUP-ACME',
    source_system: 'acumatica',
  };
}

// The mocked supply-plan answer: the one Acumatica supplier block,
// two lines, $150 in total. A fresh copy per call.
function planBase() {
  return {
    as_of: AS_OF,
    horizon_days: 7,
    line_count: 2,
    total_value: 150,
    suppliers: [
      {
        supplier_code: 'SUP-ACME',
        source_system: 'acumatica',
        vendor_code: 'V-100',
        name: 'Acme Fasteners',
        line_count: 2,
        total_value: 150,
        lines: [lineA(), lineB()],
      },
    ],
  };
}

// The mocked transfers answer: the one Acumatica suggestion, 120
// units of A from site 154 to site 159, worth "120.00". A fresh copy
// per call.
function transfersBase() {
  return {
    as_of: AS_OF,
    suggestion_count: 1,
    total_value: '120.00',
    suggestions: [
      {
        item_code: 'A',
        source_system: 'acumatica',
        from_site: '154',
        to_site: '159',
        quantity: 120,
        unit_cost: 1,
        value: '120.00',
        arithmetic: 'site 154 holds a surplus of 120 against site 159\'s need of 100',
      },
    ],
  };
}

// The release answer's one group (154 to 159, A, 120); the confirm
// answer carries the outcome "created" and the reference "TR-0042"
// on top.
function releaseGroup(confirmed) {
  const group = {
    from_site: '154',
    to_site: '159',
    lines: [{ item_code: 'A', quantity: 120 }],
    value: '120.00',
    outcome: null,
    reference_nbr: null,
  };
  if (confirmed) {
    group.outcome = 'created';
    group.reference_nbr = 'TR-0042';
  }
  return group;
}

// Mock every /api/* call: the plan, the transfers answer, the
// transfer release (the confirm body answers with the outcome) and a
// 404 for anything else (the plan's supplier-risk read among them).
// Records the plan and transfers reads and the release bodies so the
// test can inspect them. The caller registers this before bootAs's
// auth routes.
async function mockOrdersApi(page) {
  const api = { planGets: 0, transfersGets: 0, releasePosts: [] };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === '/api/supply-plan' && method === 'GET') {
      api.planGets += 1;
      return route.fulfill({ status: 200, json: planBase() });
    }
    if (url.pathname === '/api/supply-plan/transfers' && method === 'GET') {
      api.transfersGets += 1;
      return route.fulfill({ status: 200, json: transfersBase() });
    }
    if (url.pathname === '/api/supply-plan/transfers/release' && method === 'POST') {
      const body = JSON.parse(request.postData() || '{}');
      api.releasePosts.push(body);
      return route.fulfill({
        status: 200,
        json: { groups: [releaseGroup(body.confirm === true)], unreleasable: [] },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The data-testid of the screen's body's last element: null while
// the body is a skeleton or empty.
function lastBodyTestId(page) {
  return () =>
    page.evaluate(() => {
      const body = document.querySelector('#orders-root .op-body');
      const last = body ? body.lastElementChild : null;
      return last ? last.getAttribute('data-testid') : null;
    });
}

test('issue1873 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- With the panel ---------------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockOrdersApi(page);
  await bootAs(page, '/#/orders', 'admin');

  // The panel registered itself as window.OrdersPanels.transfers.
  const registered = await page.evaluate(
    () => Boolean(window.OrdersPanels && window.OrdersPanels.transfers),
  );
  expect(registered).toBe(true);

  // The plan read lands: the "Transfer suggestions" section is the
  // last element in the screen's body, and no transfers read went
  // out before its button is clicked.
  await expect.poll(() => api.planGets).toBe(1);
  await expect.poll(lastBodyTestId(page)).toBe('orders-transfers');
  expect(api.transfersGets).toBe(0);

  // The button sends exactly one transfers read ...
  await page.click('[data-testid="orders-transfers-show"]');
  await expect.poll(() => api.transfersGets).toBe(1);
  // ... and the section reads its summary, its one row and its
  // refreshed label.
  await expect(page.locator('[data-testid="orders-transfers-summary"]')).toHaveText(
    '1 transfers \u00b7 $120',
  );
  await expect(page.locator('[data-testid="orders-transfers-lines"] tbody tr')).toHaveCount(1);
  await expect(page.locator('[data-testid="orders-transfers-show"]')).toHaveText(
    'Refresh transfer suggestions',
  );

  // A's plan line, and only it, carries the mark and the note.
  const rows = page.locator('[data-testid="orders-lines"] tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-transfer', 'true');
  await expect(rows.nth(1)).not.toHaveAttribute('data-transfer');
  const note = page.locator('[data-testid="orders-line-transfer"]');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveText('transfer of 120 from site 154 could cover this');

  // The row's Release button posts exactly the one suggestion's item
  // and sites.
  await page.click('[data-testid="orders-transfer-release"]');
  await expect.poll(() => api.releasePosts.length).toBe(1);
  expect(api.releasePosts[0]).toEqual({
    transfers: [{ item_code: 'A', from_site: '154', to_site: '159' }],
  });

  // The panel's Confirm posts the same with the confirm flag, and
  // the outcome reads the created reference.
  const confirm = page.locator('[data-testid="orders-transfer-confirm"]');
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => api.releasePosts.length).toBe(2);
  expect(api.releasePosts[1]).toEqual({
    transfers: [{ item_code: 'A', from_site: '154', to_site: '159' }],
    confirm: true,
  });
  await expect(page.locator('[data-testid="orders-transfer-outcome"]')).toHaveText(
    'Transfer TR-0042 created on hold',
  );

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/orders-transfers.js', (route) => route.abort());
  const bareApi = await mockOrdersApi(bare);
  await bootAs(bare, '/#/orders', 'admin');

  // The supplier block shows both lines, with no transfer mark, and
  // its totals read "2 lines · $150"; the block is the last element
  // in the body.
  await expect(bare.locator('[data-testid="orders-supplier-totals"]')).toHaveText(
    '2 lines \u00b7 $150',
  );
  const bareRows = bare.locator('[data-testid="orders-lines"] tbody tr');
  await expect(bareRows).toHaveCount(2);
  await expect(bareRows.nth(0)).not.toHaveAttribute('data-transfer');
  await expect(bareRows.nth(1)).not.toHaveAttribute('data-transfer');
  await expect(bare.locator('[data-testid="orders-line-transfer"]')).toHaveCount(0);
  await expect.poll(lastBodyTestId(bare)).toBe('orders-supplier');

  // There is no transfers section and no window.OrdersPanels.transfers.
  await expect(bare.locator('[data-testid="orders-transfers"]')).toHaveCount(0);
  const bareRegistered = await bare.evaluate(
    () => Boolean(window.OrdersPanels && window.OrdersPanels.transfers),
  );
  expect(bareRegistered).toBe(false);

  // Refresh reads the plan again; no transfers read and no release
  // post goes out.
  await bare.click('[data-testid="orders-refresh"]');
  await expect.poll(() => bareApi.planGets).toBe(2);
  expect(bareApi.transfersGets).toBe(0);
  expect(bareApi.releasePosts).toEqual([]);

  // Neither page raised an error.
  expect(pageErrors).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source --------------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'orders.js'), 'utf8');
  for (const movedName of [
    'loadTransfers',
    'lineTransferMarks',
    'transferNoteText',
    'sendTransferRelease',
    'startTransferPreview',
    'transfersSectionHtml',
    'transferReleasePanelHtml',
  ]) {
    expect(viewSource).not.toContain('function ' + movedName + '(');
  }
  for (const movedVar of [
    'TRANSFERS_PATH',
    'TRANSFERS_TITLE',
    'TRANSFER_RELEASE_PATH',
    'TRANSFER_RELEASE_403',
    'NOTHING_TO_TRANSFER_RELEASE',
    'TRANSFER_OUTCOME_CLASS',
    'transfersSeq',
    'transferReleaseGen',
  ]) {
    expect(viewSource).not.toContain(movedVar);
  }
});
