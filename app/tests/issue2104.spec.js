// Proving spec for AIERP issue #2104 — the transfer suggestions
// section's loading state on the Order plan screen (#/orders).
//
// While a transfers read is out, the section
// ([data-testid="orders-transfers"]) carries aria-busy="true" and
// holds the skeleton rows ([data-testid="orders-transfers-loading"],
// aria-hidden="true", at least three .skel bars, no text) in the
// answer's place — no summary, no error. Once the answer lands or
// the read fails, the skeleton goes and the section has no
// aria-busy.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**') handler,
// registered before bootAs's auth routes: the admin signs in through
// bootAs in app/tests/session.js on #/orders at 1440x900. GET
// /api/supply-plan answers one supplier block, not short of its
// minimum, with one line, and is counted. GET
// /api/supply-plan/transfers is counted: the handler waits at the
// next hold the test has queued, if there is one, then answers what
// the test set — at first a 200 with two suggestions,
// suggestion_count 2 and total_value "1500.00". Every call not
// listed answers 404 {"detail": "Not Found"}. The page's errors are
// recorded for the whole pass.
//
// The pass: once the supplier block shows, the button reads "Show
// transfer suggestions" and no transfers read has gone out; a held
// click puts the section into its loading state; when the hold
// opens, the summary reads "2 transfers · $1,500" and the section
// settles. With the read set to a 503, the next held click settles
// on "Couldn't load the transfer suggestions: The database is
// unavailable." and its Retry; a held click on the Retry, the read
// set back to the two suggestions, settles on the summary again. At
// the end the plan was read exactly once and the page raised no
// error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2104 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The pass holds the transfers read in flight at three points; give
// slow CI runners room without weakening the assertions.
test.setTimeout(90000);

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

// The two suggestions the transfers read answers with at first (and
// again after the failure): value and total_value are the route's
// decimal strings, read as numbers.
function transfersTwo() {
  return {
    as_of: '2026-10-30',
    suggestion_count: 2,
    total_value: '1500.00',
    suggestions: [
      {
        item_code: 'ITEM-T',
        source_system: 'acumatica',
        from_site: '154',
        to_site: '159',
        quantity: 30,
        unit_cost: 30,
        value: '900.00',
        to_site_need: 40,
        from_site_surplus: 30,
        arithmetic:
          'site 159 needs 40 (ROP 60 \u2212 position 20); site 154 holds 30 beyond ROP + order quantity; move 30',
      },
      {
        item_code: 'ITEM-U',
        source_system: 'acumatica',
        from_site: 'W2',
        to_site: 'W7',
        quantity: 25,
        unit_cost: 24,
        value: '600.00',
        to_site_need: 35,
        from_site_surplus: 25,
        arithmetic:
          'site W7 needs 35 (ROP 50 \u2212 position 15); site W2 holds 25 beyond ROP + order quantity; move 25',
      },
    ],
  };
}

// The supply plan: one supplier block, not short of its minimum
// (a shortfall of 0 shows no "Below minimum" badge), with one line.
const SUPPLY_PLAN = {
  as_of: '2026-10-30',
  horizon_days: 7,
  line_count: 1,
  total_value: 100,
  suppliers: [
    {
      supplier_code: 'SUP-A',
      source_system: 'acumatica',
      vendor_code: 'V-100',
      name: 'Acme Fasteners',
      shortfall: 0,
      line_count: 1,
      total_value: 100,
      lines: [
        {
          item_code: 'ITEM-A',
          site_code: 'MAIN',
          position_units: 4,
          reorder_point_units: 20,
          daily_demand: 3,
          due_in_days: 2,
          order_by: '2026-11-01',
          lead_time_days: 5,
          arrives_on: '2026-11-05',
          raw_quantity: 10,
          quantity: 10,
          adjustments: [],
          short_of_need: false,
          terms: null,
          unit_cost: 10,
          value: 100,
          arithmetic: 'raw 10, nothing to fit',
          supplier_code: 'SUP-A',
          source_system: 'acumatica',
        },
      ],
    },
  ],
};

// Mock every /api/* call with one handler, registered before bootAs
// so the two auth routes bootAs adds answer the sign-in before it.
// GET /api/supply-plan answers the one-block plan and is counted
// (ctrl.planGets). GET /api/supply-plan/transfers is counted
// (ctrl.transfersGets), waits at the next hold the test has queued
// (ctrl.holdNext, opened through openHold) if there is one, then
// answers what the test set (ctrl.answer). Every call not listed
// answers 404 {"detail": "Not Found"}.
async function mockOrdersApi(page) {
  const ctrl = {
    planGets: 0,
    transfersGets: 0,
    answer: { status: 200, json: transfersTwo() },
    holdNext: false,
    heldRoute: null,
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    if (request.method() === 'GET' && pathname === '/api/supply-plan') {
      ctrl.planGets += 1;
      return route.fulfill({ status: 200, json: deepCopy(SUPPLY_PLAN) });
    }
    if (request.method() === 'GET' && pathname === '/api/supply-plan/transfers') {
      ctrl.transfersGets += 1;
      if (ctrl.holdNext) {
        ctrl.holdNext = false;
        ctrl.heldRoute = route;
        return; // held: the test opens the hold
      }
      return route.fulfill(ctrl.answer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue2104 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockOrdersApi(page);
  await bootAs(page, '/#/orders', 'admin');

  // Open the hold the test queued: the held read answers what the
  // test set.
  const openHold = () => {
    ctrl.heldRoute.fulfill(ctrl.answer);
    ctrl.heldRoute = null;
  };

  const section = page.locator('[data-testid="orders-transfers"]');
  const loading = section.locator('[data-testid="orders-transfers-loading"]');
  const bars = loading.locator('.skel');
  const summary = section.locator('[data-testid="orders-transfers-summary"]');
  const errorLine = section.locator('[data-testid="orders-transfers-error"]');
  const retry = section.locator('[data-testid="orders-transfers-retry"]');
  const show = section.locator('[data-testid="orders-transfers-show"]');
  const block = page.locator('[data-testid="orders-supplier"]');

  /* -------- the settled section: the button, no read ------------ */
  await expect(block).toHaveCount(1);
  await expect(show).toHaveText('Show transfer suggestions');
  expect(ctrl.transfersGets).toBe(0);
  await expect(loading).toHaveCount(0);
  await expect(section).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ------- a held click: the section is being read -------------- */
  ctrl.holdNext = true;
  await show.click(); // the read goes out and is held
  await expect.poll(() => ctrl.transfersGets).toBe(1);
  await expect(show).toBeDisabled();
  await expect(section).toHaveAttribute('aria-busy', 'true');
  await expect(loading).toBeVisible();
  await expect(loading).toHaveAttribute('aria-hidden', 'true');
  expect(await bars.count()).toBeGreaterThanOrEqual(3);
  await expect(bars.first()).toBeVisible();
  await expect(loading).toHaveText('');
  await expect(summary).toHaveCount(0);
  await expect(errorLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------- the settled section: the summary --------------- */
  openHold();
  await expect(summary).toHaveText('2 transfers \u00b7 $1,500');
  await expect(loading).toHaveCount(0);
  await expect(section).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ------- the failed read: the 503, the line and the Retry ----- */
  ctrl.answer = { status: 503, json: { detail: 'The database is unavailable.' } };
  await expect(show).toHaveText('Refresh transfer suggestions');
  ctrl.holdNext = true;
  await show.click(); // the 503, held
  await expect.poll(() => ctrl.transfersGets).toBe(2);
  await expect(section).toHaveAttribute('aria-busy', 'true');
  await expect(loading).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect(errorLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  openHold();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the transfer suggestions: The database is unavailable.',
  );
  await expect(retry).toHaveText('Retry');
  await expect(loading).toHaveCount(0);
  await expect(section).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ---------- the Retry: the read again, held, then 200 --------- */
  ctrl.answer = { status: 200, json: transfersTwo() };
  ctrl.holdNext = true;
  await retry.click();
  await expect.poll(() => ctrl.transfersGets).toBe(3);
  await expect(section).toHaveAttribute('aria-busy', 'true');
  await expect(loading).toBeVisible();
  await expect(summary).toHaveCount(0);
  await expect(errorLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  openHold();
  await expect(summary).toHaveText('2 transfers \u00b7 $1,500');
  await expect(loading).toHaveCount(0);
  await expect(section).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* -------------- the end: the plan read exactly once ----------- */
  expect(ctrl.planGets).toBe(1);
  expect(pageErrors).toEqual([]);
});
