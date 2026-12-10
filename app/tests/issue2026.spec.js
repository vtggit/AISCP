// Proving spec for AIERP issue #2026 — the Across ERPs site rows'
// decimal figures: daily demand and days of cover read through one
// Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }) made once
// in app/js/across.js — thousands separators, at most two decimals,
// trailing zeros dropped — while on hand, the reorder point, the
// suggested order and each side's total on hand keep reading as whole
// numbers, and a null figure still reads an em dash.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**') handler, registered
// before bootAs's own auth routes (app/tests/session.js; Playwright
// answers the last-registered match first): GET /api/cross-erp/items
// answers the one mapped item A-100 to O-100, no opportunity — its
// first side acumatica's A-100 with 401 on hand, its second odoo's
// O-100 with 2000048.4 on hand, no site with excess units — and
// everything else, GET /api/erp-currencies among them, answers 404.
//
// The pass, as an admin through bootAs on #/across at 1440x900, reads
// the card's two sides: the first side's rows read exactly
// "S1 | 400 | 32.52 | 12.3 | 500 | 900 | —" and
// "S2 | 1 | 0.99 | 1 | — | — | —", the second side's
// "S3 | 2,000,000 | 1,234.5 | 1,620.1 | 40,000 | 5,000 | —",
// "S4 | 48 | 120 | 0.4 | 900 | 1,200 | Stockout likely" and
// "S5 | 0 | — | — | — | — | —", the side totals read "On hand 401"
// and "On hand 2,000,048", and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2026 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// The one mapped item: A-100 to O-100, no opportunity. The first side
// (acumatica's A-100) holds 401 on hand across S1 and S2, the second
// (odoo's O-100) holds 2000048.4 across S3, S4 and S5; no site has
// excess units.
const ITEM = {
  source_code: 'A-100',
  target_code: 'O-100',
  description: null,
  sides: [
    {
      source_system: 'acumatica',
      item_code: 'A-100',
      sites: [
        {
          site_code: 'S1',
          on_hand_units: 400,
          daily_demand: 32.519444444444446,
          days_of_cover: 12.3,
          reorder_point_units: 500,
          suggested_order_quantity: 900,
          stockout_category: null,
          excess_units: 0,
        },
        {
          site_code: 'S2',
          on_hand_units: 1,
          daily_demand: 0.9888888888888889,
          days_of_cover: 1,
          reorder_point_units: null,
          suggested_order_quantity: null,
          stockout_category: null,
          excess_units: 0,
        },
      ],
      on_hand_units: 401,
    },
    {
      source_system: 'odoo',
      item_code: 'O-100',
      sites: [
        {
          site_code: 'S3',
          on_hand_units: 2000000,
          daily_demand: 1234.5,
          days_of_cover: 1620.1,
          reorder_point_units: 40000,
          suggested_order_quantity: 5000,
          stockout_category: null,
          excess_units: 0,
        },
        {
          site_code: 'S4',
          on_hand_units: 48.4,
          daily_demand: 120,
          days_of_cover: 0.4,
          reorder_point_units: 900,
          suggested_order_quantity: 1200,
          stockout_category: 'likely',
          excess_units: 0,
        },
        {
          site_code: 'S5',
          on_hand_units: 0,
          daily_demand: null,
          days_of_cover: null,
          reorder_point_units: null,
          suggested_order_quantity: null,
          stockout_category: null,
          excess_units: null,
        },
      ],
      on_hand_units: 2000048.4,
    },
  ],
  opportunity: false,
  short_side: null,
  excess_side: null,
  suggested_move_units: null,
};

// A side's site rows, read the way the pass checks them: the cells
// joined by " | ".
async function siteRowReads(page, sideIndex) {
  return page
    .locator('[data-testid="across-item"] .across-side')
    .nth(sideIndex)
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.cells)
          .map((cell) => (cell.textContent || '').trim())
          .join(' | '),
      ),
    );
}

test('issue2026 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // Every page error the pass raises.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  // The one /api/** mock, registered before bootAs's own auth routes:
  // GET /api/cross-erp/items answers the one mapped item; everything
  // else, GET /api/erp-currencies among them, answers 404.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/cross-erp/items') {
      return route.fulfill({
        status: 200,
        json: { as_of: '2026-12-09', rows: [ITEM] },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/across', 'admin');

  const sides = page.locator('[data-testid="across-item"] .across-side');

  // The first side, acumatica's A-100: its two rows read their
  // decimal figures through the one formatter — 32.519444444444446 as
  // "32.52", 0.9888888888888889 as "0.99" — its null figures as em
  // dashes, its on hand and the side's total as whole numbers.
  await expect(sides.nth(0).locator('tbody tr')).toHaveCount(2);
  await expect(sides.nth(0).locator('.across-side-total')).toHaveText(
    'On hand 401',
  );
  expect(await siteRowReads(page, 0)).toEqual([
    'S1 | 400 | 32.52 | 12.3 | 500 | 900 | —',
    'S2 | 1 | 0.99 | 1 | — | — | —',
  ]);

  // The second side, odoo's O-100: the whole figures with their
  // separators, 1620.1 as "1,620.1", 48.4 on hand as the whole
  // number "48", S4's stockout state word and S5's all-null figures
  // as em dashes, the side's total 2000048.4 as "2,000,048".
  await expect(sides.nth(1).locator('tbody tr')).toHaveCount(3);
  await expect(sides.nth(1).locator('.across-side-total')).toHaveText(
    'On hand 2,000,048',
  );
  expect(await siteRowReads(page, 1)).toEqual([
    'S3 | 2,000,000 | 1,234.5 | 1,620.1 | 40,000 | 5,000 | —',
    'S4 | 48 | 120 | 0.4 | 900 | 1,200 | Stockout likely',
    'S5 | 0 | — | — | — | — | —',
  ]);

  expect(pageErrors).toEqual([]);
});
