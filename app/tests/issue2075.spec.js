// Proving spec for AIERP issue #2075 — the Order plan screen's
// (#/orders) suggested top-ups and transfer suggestions failed
// reads: their lines and their Retries.
//
// A failed read — whatever its status — or a malformed answer (for
// the top-ups anything but an object with a suppliers array, for
// the transfers anything but an object with a suggestions array)
// shows the "Couldn't load the suggested top-ups" / "Couldn't load
// the transfer suggestions" line Shared.loadErrorText
// (app/js/shared.js) writes from the read's own message when there
// is one, in [data-testid="orders-top-ups-error"] /
// [data-testid="orders-transfers-error"] with role="alert", and
// right after the line a Retry button
// ([data-testid="orders-top-ups-retry"] /
// [data-testid="orders-transfers-retry"]) that sends that read
// again and nothing else — the top-ups' in the short block, the
// transfers' in the section — the blocks reading "Looking for
// top-ups…" while the top-ups read is out.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/supply-plan, whatever its
// query, answers a plan as of 2026-11-08 over 7 days, with two
// supplier blocks of one line each, every field its schema
// requires — S-A "Alpha Fasteners" (acumatica, vendor V-A),
// minimum 2500.00, total 1800.00, shortfall 700.00, a short block,
// its line item X at site 159, 180 units at 10.00; and S-C "Gamma
// Metals" (odoo, vendor V-C), minimum 100.00, total 400.00,
// shortfall 0.00, its line item C1 at site WHOLESALE, 40 units at
// 10.00 — and is counted; GET /api/supply-plan/top-ups and
// GET /api/supply-plan/transfers, whatever their query, each answer
// what the pass sets next for them, and are counted; both start
// with a 503 "The database is unavailable."; every other call
// answers 404 {"detail": "Not Found"}. Each Retry click waits for
// the new read, settles 400 ms, then proves the clicked read's
// count grew by exactly one and the other read's and the plan's
// counts did not change.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/orders at 1440x900, and records every
// page error: the two blocks show and one top-ups read has gone
// out; the first block's 503 shows the line with role="alert" —
// the page's only such line — and its Retry; the top-ups' Retry
// steers it to a plain-text 500 ("Request failed (500)."), to a
// 200 {"suppliers": "none"} (the line without a message) and to a
// 200 top-ups answer with no suppliers — as of 2026-11-08, horizon
// 7, lookahead 30, holding rate 0.25 — which shows "No top-ups
// suggested." with the line and its Retry gone; Show transfer
// suggestions sends one transfers read, whose 503 shows the line
// and its Retry; the transfers' Retry steers it to the plain-text
// 500, to a 200 {"suggestions": "none"} (the line without a
// message) and to a 200 answer with no suggestions — as of
// 2026-11-08, count 0, total 0.00 — which shows "No transfers
// suggested: no site holds surplus another site needs." with the
// line and its Retry gone; the 503 set for the transfers again,
// Refresh transfer suggestions sends a fifth transfers read, the
// line and its Retry are back; and the page raises no error.
//
// It ends as a NON-ADMIN (role 'user') after a full reload with the
// session wiped: bootAs signs that user in, the screen still
// renders — the two blocks, the top-ups table and the transfers
// table — and the admin-only controls are absent while it does.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2075 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass steers two reads' failed answers in one test;
// give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first answer of each read: a 503 whose detail carries its
// own full stop, which the API layer hands to the line as its
// message.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };

// A 500 whose body is plain text: no JSON detail to read, so the
// API layer's message is "Request failed (500)."
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};

// One plan line: every field its schema requires.
function planLine(itemCode, siteCode, quantity, supplierCode, sourceSystem) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    position_units: 10,
    reorder_point_units: 30,
    daily_demand: 2,
    due_in_days: 0,
    order_by: '2026-11-10',
    lead_time_days: 5,
    arrives_on: '2026-11-15',
    raw_quantity: quantity,
    quantity: quantity,
    adjustments: [],
    short_of_need: false,
    terms: null,
    unit_cost: 10,
    value: String(quantity * 10) + '.00',
    arithmetic: 'raw ' + quantity + ', at the minimum of 10 and the lot of 10 holds',
    supplier_code: supplierCode,
    source_system: sourceSystem,
  };
}

// The GET /api/supply-plan answer: as of 2026-11-08 over 7 days,
// two supplier blocks of one line each, every field its schema
// requires — the short S-A block and the not-short S-C block. A
// fresh copy per call.
function supplyAnswer() {
  return {
    as_of: '2026-11-08',
    horizon_days: 7,
    line_count: 2,
    total_value: 2200,
    suppliers: [
      {
        supplier_code: 'S-A',
        source_system: 'acumatica',
        vendor_code: 'V-A',
        name: 'Alpha Fasteners',
        line_count: 1,
        total_value: '1800.00',
        minimum: '2500.00',
        shortfall: '700.00',
        lines: [planLine('X', '159', 180, 'S-A', 'acumatica')],
      },
      {
        supplier_code: 'S-C',
        source_system: 'odoo',
        vendor_code: 'V-C',
        name: 'Gamma Metals',
        line_count: 1,
        total_value: '400.00',
        minimum: '100.00',
        shortfall: '0.00',
        lines: [planLine('C1', 'WHOLESALE', 40, 'S-C', 'odoo')],
      },
    ],
  };
}

// The no-suppliers top-ups answer: as of 2026-11-08, horizon 7,
// lookahead 30, holding rate 0.25.
const TOP_UPS_EMPTY = {
  status: 200,
  json: {
    as_of: '2026-11-08',
    horizon_days: 7,
    lookahead_days: 30,
    holding_rate: 0.25,
    suppliers: [],
  },
};

// The viewer pass's top-ups answer: the short block's entry, its
// one line topped up.
const TOP_UPS_VIEWER = {
  status: 200,
  json: {
    as_of: '2026-11-08',
    horizon_days: 7,
    lookahead_days: 30,
    holding_rate: 0.25,
    suppliers: [
      {
        supplier_code: 'S-A',
        source_system: 'acumatica',
        reaches_minimum: true,
        top_ups: [
          {
            item_code: 'X',
            site_code: '159',
            due_in_days: 10,
            order_by: '2026-11-20',
            quantity: 70,
            value: '700.00',
            holding_cost: '3.37',
          },
        ],
      },
    ],
  },
};

// The no-suggestions transfers answer: as of 2026-11-08, count 0,
// total 0.00.
const TRANSFERS_EMPTY = {
  status: 200,
  json: {
    as_of: '2026-11-08',
    suggestion_count: 0,
    total_value: '0.00',
    suggestions: [],
  },
};

// The viewer pass's transfers answer: one acumatica suggestion.
const TRANSFERS_VIEWER = {
  status: 200,
  json: {
    as_of: '2026-11-08',
    suggestion_count: 1,
    total_value: '400.00',
    suggestions: [
      {
        item_code: 'X',
        source_system: 'acumatica',
        from_site: 'WHOLESALE',
        to_site: '159',
        quantity: 40,
        unit_cost: 10,
        value: '400.00',
        to_site_need: 180,
        from_site_surplus: 40,
        arithmetic:
          'site 159 needs 180 (ROP 210 \u2212 position 30); site WHOLESALE holds 40 beyond ROP + order quantity; move 40',
      },
    ],
  },
};

test('issue2075 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes, which answer the sign-in before it: the
  // plan (counted), and the two reads, each answering what the pass
  // sets next for it (counted). Everything else answers 404.
  const ctrl = {
    topUpsAnswer: { ...DB_DOWN },
    transfersAnswer: { ...DB_DOWN },
    planGets: 0,
    topUpsGets: 0,
    topUpsQueries: [],
    transfersGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/supply-plan') {
      ctrl.planGets += 1;
      return route.fulfill({ status: 200, json: supplyAnswer() });
    }
    if (url.pathname === '/api/supply-plan/top-ups') {
      ctrl.topUpsGets += 1;
      ctrl.topUpsQueries.push(url.search);
      return route.fulfill(ctrl.topUpsAnswer);
    }
    if (url.pathname === '/api/supply-plan/transfers') {
      ctrl.transfersGets += 1;
      return route.fulfill(ctrl.transfersAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/orders', 'admin');

  const groups = page.locator('[data-testid="orders-supplier"]');
  const firstBlock = groups.first();
  const secondBlock = groups.nth(1);
  const topUpsError = page.locator('[data-testid="orders-top-ups-error"]');
  const topUpsRetry = page.locator('[data-testid="orders-top-ups-retry"]');
  const transfersShow = page.locator('[data-testid="orders-transfers-show"]');
  const transfersError = page.locator('[data-testid="orders-transfers-error"]');
  const transfersRetry = page.locator('[data-testid="orders-transfers-retry"]');
  const transfersEmpty = page.locator('[data-testid="orders-transfers-empty"]');

  // A Retry click: wait until the new read has arrived, then settle
  // 400 ms and prove the click read nothing else — the clicked
  // read's count grew by exactly one, the other read's and the
  // plan's counts did not change.
  async function clickRetry(retryLocator, section) {
    const before = {
      plan: ctrl.planGets,
      topUps: ctrl.topUpsGets,
      transfers: ctrl.transfersGets,
    };
    await retryLocator.click();
    await expect.poll(() => ctrl[section + 'Gets']).toBe(before[section] + 1);
    await page.waitForTimeout(400);
    expect(ctrl.planGets).toBe(before.plan);
    expect(ctrl.topUpsGets).toBe(section === 'topUps' ? before.topUps + 1 : before.topUps);
    expect(ctrl.transfersGets).toBe(
      section === 'transfers' ? before.transfers + 1 : before.transfers,
    );
  }

  // --- the two blocks show; one top-ups read has gone out ----------
  await expect(groups).toHaveCount(2);
  await expect(firstBlock.locator('h2')).toHaveText('Alpha Fasteners');
  await expect(secondBlock.locator('h2')).toHaveText('Gamma Metals');
  await expect.poll(() => ctrl.topUpsGets).toBe(1);
  expect(ctrl.planGets).toBe(1);
  expect(ctrl.transfersGets).toBe(0);

  // --- the top-ups' 503: the line, role="alert", the Retry ---------
  await expect(firstBlock.locator('[data-testid="orders-top-ups-error"]')).toHaveText(
    'Couldn\u2019t load the suggested top-ups: The database is unavailable.',
  );
  // It is the page's only such line ...
  await expect(topUpsError).toHaveCount(1);
  await expect(topUpsError).toHaveAttribute('role', 'alert');
  // ... and the block's Retry reads "Retry", type="button",
  // class btn-secondary.
  await expect(firstBlock.locator('[data-testid="orders-top-ups-retry"]')).toHaveText(
    'Retry',
  );
  await expect(firstBlock.locator('[data-testid="orders-top-ups-retry"]')).toHaveAttribute(
    'type',
    'button',
  );
  await expect(firstBlock.locator('[data-testid="orders-top-ups-retry"]')).toHaveClass(
    /btn-secondary/,
  );
  // The block without a shortfall carries no top-ups section.
  await expect(secondBlock.locator('[data-testid="orders-top-ups"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- a plain-text 500: the line with the status ------------------
  ctrl.topUpsAnswer = { ...PLAIN_500 };
  await clickRetry(topUpsRetry, 'topUps');
  await expect(topUpsError).toHaveText(
    'Couldn\u2019t load the suggested top-ups: Request failed (500).',
  );

  // --- a 200 that is not a top-ups answer: the line without one ----
  ctrl.topUpsAnswer = { status: 200, json: { suppliers: 'none' } };
  await clickRetry(topUpsRetry, 'topUps');
  await expect(topUpsError).toHaveText('Couldn\u2019t load the suggested top-ups.');

  // --- the no-suppliers top-ups answer: the empty note, line gone --
  ctrl.topUpsAnswer = { ...TOP_UPS_EMPTY };
  await clickRetry(topUpsRetry, 'topUps');
  await expect(firstBlock.locator('[data-testid="orders-top-ups-empty"]')).toHaveText(
    'No top-ups suggested.',
  );
  await expect(topUpsError).toHaveCount(0);
  await expect(topUpsRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the transfers: Show sends one read; the 503 line and Retry --
  await expect(transfersShow).toHaveText('Show transfer suggestions');
  await transfersShow.click();
  await expect.poll(() => ctrl.transfersGets).toBe(1);
  await expect(transfersError).toHaveText(
    'Couldn\u2019t load the transfer suggestions: The database is unavailable.',
  );
  await expect(transfersError).toHaveAttribute('role', 'alert');
  await expect(transfersRetry).toHaveText('Retry');
  await expect(transfersRetry).toHaveAttribute('type', 'button');
  await expect(transfersRetry).toHaveClass(/btn-secondary/);

  // --- a plain-text 500: the line with the status ------------------
  ctrl.transfersAnswer = { ...PLAIN_500 };
  await clickRetry(transfersRetry, 'transfers');
  await expect(transfersError).toHaveText(
    'Couldn\u2019t load the transfer suggestions: Request failed (500).',
  );

  // --- a 200 that is not a transfers answer: the line without one --
  ctrl.transfersAnswer = { status: 200, json: { suggestions: 'none' } };
  await clickRetry(transfersRetry, 'transfers');
  await expect(transfersError).toHaveText('Couldn\u2019t load the transfer suggestions.');

  // --- the no-suggestions answer: the empty note, the line gone ----
  ctrl.transfersAnswer = { ...TRANSFERS_EMPTY };
  await clickRetry(transfersRetry, 'transfers');
  await expect(transfersEmpty).toHaveText(
    'No transfers suggested: no site holds surplus another site needs.',
  );
  await expect(transfersError).toHaveCount(0);
  await expect(transfersRetry).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the 503 again: Refresh re-reads; the line and its Retry back
  ctrl.transfersAnswer = { ...DB_DOWN };
  await expect(transfersShow).toHaveText('Refresh transfer suggestions');
  await transfersShow.click();
  await expect.poll(() => ctrl.transfersGets).toBe(5);
  await expect(transfersError).toHaveText(
    'Couldn\u2019t load the transfer suggestions: The database is unavailable.',
  );
  await expect(transfersRetry).toHaveCount(1);
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role --------------
  // The session is wiped, so the reload starts signed out: bootAs
  // signs the non-admin in; the screen still renders — the two
  // blocks, the top-ups table, the transfers table — and the
  // admin-only controls are absent while it does.
  ctrl.topUpsAnswer = { ...TOP_UPS_VIEWER };
  ctrl.transfersAnswer = { ...TRANSFERS_VIEWER };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/orders', 'user');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('ca-user');

  // The screen renders: the two blocks again ...
  await expect(groups).toHaveCount(2);
  await expect(firstBlock.locator('h2')).toHaveText('Alpha Fasteners');
  await expect(secondBlock.locator('h2')).toHaveText('Gamma Metals');
  // ... the top-ups read has gone out, and its entry's row shows
  // without the admin-only choose checkbox ...
  await expect.poll(() => ctrl.topUpsGets).toBe(5);
  await expect(firstBlock.locator('[data-testid="orders-top-up"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="orders-top-up-choose"]')).toHaveCount(0);
  // ... the admin-only supplier release control is absent ...
  await expect(page.locator('[data-testid="orders-release"]')).toHaveCount(0);
  // ... and the transfers read, on the button's click, shows its
  // row without the admin-only Release button.
  await transfersShow.click();
  await expect.poll(() => ctrl.transfersGets).toBe(6);
  await expect(
    page.locator('[data-testid="orders-transfers-lines"] .op-transfers-row'),
  ).toHaveCount(1);
  await expect(page.locator('[data-testid="orders-transfer-release"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
