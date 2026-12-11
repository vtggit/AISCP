// Proving spec for AIERP issue #2041 — the Work queue's draft PO
// panel outcome text (app/js/queue-draftpo.js, #/queue): the Create's
// answer (confirm true) carries the already-existed signal in its
// `already_existed` boolean — true reads "Draft purchase order already
// existed: <name>. Its unit price was left as it was." with the
// top-level name, any other value "Draft purchase order created:
// <name>" — and never reads the Preview's `existing` object; the
// Preview's answer (confirm false) reads as before: "A draft purchase
// order already exists: <name>" when it carries an `existing` object
// (that object's name, else the top-level one), else "Would create a
// draft purchase order" with the origin. The target-codes line, the
// error texts, the buttons and the bodies posted are unchanged.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the drift and excess lists empty, the
// stockout list one row — item Y1 at site S1 as of 2026-10-17,
// category at_risk, rank 1, p_stockout 0.67, lead time 12 days, 20
// units on hand, no open supply, 5.5 days of cover, 18 units short,
// 2160.0 at risk, no decision, not lapsed — the settings empty, the
// by-key recommendation Y1 at S1 with status ok, suggested order
// quantity 45 and unit cost 12.5, the three decision histories empty,
// and the draft-po POST recording each body and answering 200 with
// the answer the test set for it; a 404 for everything else. The
// sign-in goes through bootAs in app/tests/session.js, as an admin,
// onto #/queue at 1440x900, and every page error is recorded.
//
// Proves:
//   * on the Stockout risk tab, row Y1, the quantity reads 45 and the
//     unit price 12.5;
//   * with the supplier V001 and unit price 11 entered, a Create
//     answered {dry_run: false, odoo_id: 4242, name: "PO004242",
//     state: "draft", already_existed: true} reads exactly "Draft
//     purchase order already existed: PO004242. Its unit price was
//     left as it was.", and the body posted was {item_code: "Y1",
//     site_code: "S1", supplier_code: "V001", quantity: 45,
//     unit_price: 11, confirm: true};
//   * a Create answered the same with odoo_id 4711, name "PO004711"
//     and already_existed false reads exactly "Draft purchase order
//     created: PO004711";
//   * a Preview answered with existing {odoo_id: 4242, name:
//     "PO004242", state: "draft"} (origin "AIERP/Y1/S1", would_create
//     false) reads exactly "A draft purchase order already exists:
//     PO004242";
//   * a Preview answered with existing null (would_create true, same
//     origin) reads exactly "Would create a draft purchase order
//     (origin: AIERP/Y1/S1)";
//   * a Create answered with already_existed true and target
//     {item_code: "Y1", site_code: "S1", supplier_code: "V001"}
//     contains the already-existed text, and the result holds one
//     [data-testid="queue-draftpo-target"];
//   * five bodies were posted in all, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2041 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// The one stockout row the tab shows: item Y1 at site S1 as of
// 2026-10-17, category at_risk, rank 1, p_stockout 0.67, lead time 12
// days, 20 units on hand, no open supply, 5.5 days of cover, 18 units
// short, 2160.0 at risk, no decision, not lapsed.
const STOCKOUT_ROW = {
  item_code: 'Y1',
  site_code: 'S1',
  as_of: '2026-10-17',
  category: 'at_risk',
  rank: 1,
  p_stockout: 0.67,
  lead_time_days: 12.0,
  on_hand_units: 20,
  open_supply_units: 0,
  days_of_cover: 5.5,
  expected_units_short: 18,
  money_at_risk: 2160.0,
  decision: null,
  decision_lapsed: false,
};

// The by-key recommendation the panel prefills from: Y1 at S1, status
// ok, suggested order quantity 45, unit cost 12.5.
const BY_KEY = {
  item_code: 'Y1',
  site_code: 'S1',
  status: 'ok',
  suggested_order_quantity: 45,
  unit_cost: 12.5,
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes: the drift and excess lists empty, the stockout list
// the one row, the settings empty, the by-key recommendation, the
// three decision histories empty, and the draft-po POST recording each
// body and answering 200 with the answer the test set for it
// (api.answer). A 404 for everything else.
async function mockQueueApi(page) {
  const api = {
    posts: [],
    answer: null,
  };

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'GET') {
      if (pathname === '/api/drift' || pathname === '/api/excess') {
        return route.fulfill({ status: 200, json: [] });
      }
      if (pathname === '/api/stockout') {
        return route.fulfill({ status: 200, json: [STOCKOUT_ROW] });
      }
      if (pathname === '/api/settings') {
        return route.fulfill({ status: 200, json: [] });
      }
      if (pathname === '/api/recommendations/by-key') {
        return route.fulfill({ status: 200, json: BY_KEY });
      }
      if (/^\/api\/(drift|excess|stockout)\/decisions$/.test(pathname)) {
        return route.fulfill({ status: 200, json: [] });
      }
    }
    if (method === 'POST' && pathname === '/api/replenishment/actions/draft-po') {
      api.posts.push(request.postDataJSON());
      return route.fulfill({ status: 200, json: api.answer });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

test('issue2041 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  const supplierInput = page.locator('[data-testid="queue-draftpo-supplier"]');
  const qtyInput = page.locator('[data-testid="queue-draftpo-qty"]');
  const priceInput = page.locator('[data-testid="queue-draftpo-price"]');
  const previewButton = page.locator('[data-testid="queue-draftpo-preview"]');
  const confirmButton = page.locator('[data-testid="queue-draftpo-confirm"]');
  const result = page.locator('[data-testid="queue-draftpo-result"]');

  // --- Stockout risk tab, row Y1: the prefill reads 45 / 12.5 ---------
  await page.click('.q-tab[data-kind="stockout"]');
  await page.click('.q-row[data-item="Y1"]');
  await expect(page.locator('[data-testid="queue-draftpo"]')).toBeVisible();
  await expect(qtyInput).toHaveValue('45');
  await expect(priceInput).toHaveValue('12.5');

  // Enter the supplier and the unit price.
  await supplierInput.fill('V001');
  await priceInput.fill('11');
  await expect(previewButton).toBeEnabled();
  await expect(confirmButton).toBeEnabled();

  // --- a Create answered already_existed true: the unit price was left
  // --- as it was ------------------------------------------------------
  api.answer = {
    dry_run: false,
    odoo_id: 4242,
    name: 'PO004242',
    state: 'draft',
    already_existed: true,
  };
  await confirmButton.click();
  await expect(result).toHaveText(
    'Draft purchase order already existed: PO004242. Its unit price was left as it was.',
  );
  expect(api.posts).toEqual([
    {
      item_code: 'Y1',
      site_code: 'S1',
      supplier_code: 'V001',
      quantity: 45,
      unit_price: 11,
      confirm: true,
    },
  ]);

  // --- a Create answered already_existed false: created ----------------
  api.answer = {
    dry_run: false,
    odoo_id: 4711,
    name: 'PO004711',
    state: 'draft',
    already_existed: false,
  };
  await confirmButton.click();
  await expect(result).toHaveText('Draft purchase order created: PO004711');

  // --- a Preview answered with an existing draft: it names it ----------
  api.answer = {
    dry_run: true,
    would_create: false,
    origin: 'AIERP/Y1/S1',
    existing: { odoo_id: 4242, name: 'PO004242', state: 'draft' },
  };
  await previewButton.click();
  await expect(result).toHaveText('A draft purchase order already exists: PO004242');

  // --- a Preview answered with no existing: would-create with the
  // --- origin ----------------------------------------------------------
  api.answer = {
    dry_run: true,
    would_create: true,
    origin: 'AIERP/Y1/S1',
    existing: null,
  };
  await previewButton.click();
  await expect(result).toHaveText('Would create a draft purchase order (origin: AIERP/Y1/S1)');

  // --- a Create answered already_existed true with a target: the
  // --- already-existed text plus the target line -----------------------
  api.answer = {
    dry_run: false,
    odoo_id: 4242,
    name: 'PO004242',
    state: 'draft',
    already_existed: true,
    target: { item_code: 'Y1', site_code: 'S1', supplier_code: 'V001' },
  };
  await confirmButton.click();
  await expect(result).toContainText(
    'Draft purchase order already existed: PO004242. Its unit price was left as it was.',
  );
  await expect(result.locator('[data-testid="queue-draftpo-target"]')).toHaveCount(1);

  // Five bodies were posted in all, and the page raises no error.
  expect(api.posts.length).toBe(5);
  expect(pageErrors).toEqual([]);
});
