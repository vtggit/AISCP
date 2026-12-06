// Proving spec for AIERP issue #1810 — the curve panel: the
// "Service levels and their cost" card of the Settings view
// (app/js/settings.js) moved into a module of its own
// (app/js/settings-curve.js) that registers on window.SettingsPanels
// under 'curve', the fourth of the view's PANEL_NAMES.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do
// (the catch-all 404 first, then the named mocks; bootAs from
// app/tests/session.js signs in the two auth routes last, so they
// answer first). Proves, signed in as an admin:
//   * with the panel: window.SettingsPanels.curve is registered with
//     its six functions and its optional keydown; the service-level
//     card comes right after the budget card, the demand-basis card
//     right after it, both children of #settings-root; the card shows
//     three class blocks — the first headed "Class A · 3 item-sites ·
//     now 95%" with the note "Fill rate from 2 of 3 item-sites with
//     an order quantity.", the second its empty note —, the reached
//     block comes right before the suggestion block and reads "Days
//     in stock over the last 30 days, from 3 daily on-hand snapshots
//     up to 2026-11-22.", and the curve and the reached block are
//     each read once; with 97 typed in the target input an Enter
//     sends one GET
//     /api/service-levels/suggestion?target_fill_rate=0.97, the
//     result reads "Now: A 95%, B 95%, C 95%. Fill rate 97.20%,
//     holding cost $723,160.41 a year." and "Suggested: A 95%,
//     B 92%, C 97%. Fill rate 97.03%, holding cost $710,358.35 a
//     year, $12,802.06 less." and the focus is back in the input;
//     with 40 typed, a click on Suggest levels shows "Enter a target
//     from 50 to 99.9." and sends no request, the input still holds
//     40; the page raises no error;
//   * without it: a second page that aborts its request for
//     js/settings-curve.js — the demand-basis card comes right after
//     the budget card, there is no service-level card and no
//     window.SettingsPanels.curve, the basis panel is still
//     registered, the page sends no curve, reached or suggestion
//     read, and it raises no error;
//   * the view's source (app/js/settings.js) declares neither
//     IMPACT_TITLE nor IMPACT_SAVE_FAILED_PREFIX.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1810 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The pass boots two pages and drives the suggestion block; give
// slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The one system setting GET /api/settings answers with.
const SYSTEM_SETTING = {
  key: 'replenishment.safety_factor',
  value: 1.2,
  scope: 'system',
  type: 'number',
  min: 0,
  max: 5,
  description: 'Safety factor',
  source: 'default',
  editable: false,
};

// The curve answer: three classes — A with three item-sites, two of
// them with a fill rate, B with none and C with one, all at a 95%
// current level.
const CURVE = {
  by_class: false,
  holding_rate: 0.25,
  classes: [
    {
      abc_class: 'A',
      item_sites: 3,
      fill_rate_item_sites: 2,
      current_level: 0.95,
      points: [
        {
          level: 0.9,
          safety_stock_units: 120,
          safety_stock_value: 2400.5,
          holding_cost: 600.12,
          holding_cost_delta: null,
          current: false,
          expected_fill_rate: 0.931,
        },
        {
          level: 0.95,
          safety_stock_units: 210,
          safety_stock_value: 4201.75,
          holding_cost: 1050.44,
          holding_cost_delta: 450.32,
          current: true,
          expected_fill_rate: 0.962,
        },
        {
          level: 0.99,
          safety_stock_units: 340,
          safety_stock_value: 6802.2,
          holding_cost: 1700.55,
          holding_cost_delta: 650.11,
          current: false,
          expected_fill_rate: 0.989,
        },
      ],
    },
    {
      abc_class: 'B',
      item_sites: 0,
      current_level: 0.95,
      points: [],
    },
    {
      abc_class: 'C',
      item_sites: 1,
      fill_rate_item_sites: 1,
      current_level: 0.95,
      points: [
        {
          level: 0.95,
          safety_stock_units: 40,
          safety_stock_value: 800,
          holding_cost: 200,
          holding_cost_delta: null,
          current: true,
          expected_fill_rate: 0.958,
        },
      ],
    },
  ],
};

// The reached answer: a 30-day window with three snapshot dates, up
// to 2026-11-22.
const REACHED = {
  as_of: '2026-11-22',
  days: 30,
  snapshot_dates: 3,
  unclassified_item_sites: 0,
  classes: [
    {
      abc_class: 'A',
      level: 0.95,
      item_sites: 3,
      item_site_days: 90,
      days_in_stock: 81,
      share_in_stock: 0.9,
    },
    {
      abc_class: 'B',
      level: null,
      item_sites: 0,
      item_site_days: 0,
      days_in_stock: 0,
      share_in_stock: null,
    },
    {
      abc_class: 'C',
      level: 0.95,
      item_sites: 1,
      item_site_days: 30,
      days_in_stock: 28,
      share_in_stock: 0.9333,
    },
  ],
};

// The suggestion answer for a 97% target: the current combination at
// 95/95/95, the suggested one at 95/92/97, $12,802.06 less a year.
const SUGGESTION = {
  target_fill_rate: 0.97,
  current: {
    levels: { A: 0.95, B: 0.95, C: 0.95 },
    holding_cost: 723160.41,
    expected_fill_rate: 0.972,
  },
  highest: {
    levels: { A: 0.99, B: 0.99, C: 0.99 },
    holding_cost: 915244.02,
    expected_fill_rate: 0.991,
  },
  suggested: {
    levels: { A: 0.95, B: 0.92, C: 0.97 },
    holding_cost: 710358.35,
    expected_fill_rate: 0.9703,
  },
  holding_cost_delta: -12802.06,
};

// The demand-basis answer: no completed period.
const BASIS = {
  as_of: '2026-12-06',
  compared_buckets: 0,
  history_wape: null,
  forecast_wape: null,
  value_added: null,
  item_sites: [],
};

// The lines the criterion quotes.
const CLASS_A_TITLE = 'Class A \u00B7 3 item-sites \u00B7 now 95%';
const FILL_NOTE_A = 'Fill rate from 2 of 3 item-sites with an order quantity.';
const EMPTY_NOTE = 'No item-sites in this class.';
const REACHED_WINDOW =
  'Days in stock over the last 30 days, from 3 daily on-hand snapshots up to 2026-11-22.';
const NOW_LINE =
  'Now: A 95%, B 95%, C 95%. Fill rate 97.20%, holding cost $723,160.41 a year.';
const SUGGESTED_LINE =
  'Suggested: A 95%, B 92%, C 97%. Fill rate 97.03%, holding cost $710,358.35 a year, $12,802.06 less.';
const INVALID_LINE = 'Enter a target from 50 to 99.9.';

// Every /api/* call the pass does not name answers 404 — in
// particular the intermittent-impact read, so that card is absent
// and the service-level card sits right after the budget card. The
// catch-all registers first, so the named mocks and bootAs's auth
// routes answer before it; api records the curve, reached and
// suggestion reads with their queries.
async function mockApi(page, api) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await page.route('**/api/settings', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [SYSTEM_SETTING] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/erp-mappings', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/erp-mappings/suggestions', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await page.route('**/api/purchase-budgets', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/service-levels/curve', (route) => {
    if (route.request().method() === 'GET') {
      api.curveGets += 1;
      return route.fulfill({ status: 200, json: CURVE });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/service-levels/reached', (route) => {
    if (route.request().method() === 'GET') {
      api.reachedGets += 1;
      return route.fulfill({ status: 200, json: REACHED });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  // The suggestion read carries its query, so the glob takes it.
  await page.route('**/api/service-levels/suggestion*', (route) => {
    if (route.request().method() === 'GET') {
      api.suggestionGets += 1;
      api.suggestionQueries.push(new URL(route.request().url()).search);
      return route.fulfill({ status: 200, json: SUGGESTION });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  // The basis read carries its query, so the glob takes it.
  await page.route('**/api/forecast/accuracy/basis*', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: BASIS });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

test('issue1810 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const api = { curveGets: 0, reachedGets: 0, suggestionGets: 0, suggestionQueries: [] };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/settings', 'admin');

  // --- with the panel -----------------------------------------------
  // The panel registers on window.SettingsPanels under its name, as
  // an object with its six functions and its optional keydown.
  const panel = await page.evaluate(() => {
    const registered = window.SettingsPanels && window.SettingsPanels.curve;
    if (!registered) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset', 'click', 'input', 'keydown'].map(
      (name) => [name, typeof registered[name]],
    );
  });
  expect(panel).toEqual([
    ['attach', 'function'],
    ['render', 'function'],
    ['load', 'function'],
    ['reset', 'function'],
    ['click', 'function'],
    ['input', 'function'],
    ['keydown', 'function'],
  ]);

  // The service-level card, once its read has rendered it, and the
  // demand-basis card beside it.
  await page.waitForSelector('[data-testid="service-curve"]');
  await page.waitForSelector('[data-testid="demand-basis"]');

  // The card is a child of #settings-root, right after the budget
  // card, and the demand-basis card comes right after it — the
  // intermittent-impact read 404s, so that card is absent and the
  // curve card sits where it did, the basis card where it did.
  const placement = await page.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const budget = document.querySelector('[data-testid="purchase-budgets"]');
    const curve = document.querySelector('#settings-root [data-testid="service-curve"]');
    const basis = document.querySelector('#settings-root [data-testid="demand-basis"]');
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    const curveIndex = curve ? children.indexOf(curve) : -1;
    const basisIndex = basis ? children.indexOf(basis) : -1;
    return {
      curveIsChildOfRoot: curveIndex !== -1,
      curveRightAfterBudget: curveIndex === budgetIndex + 1,
      basisRightAfterCurve: basisIndex === curveIndex + 1,
    };
  });
  expect(placement).toEqual({
    curveIsChildOfRoot: true,
    curveRightAfterBudget: true,
    basisRightAfterCurve: true,
  });

  // Three class blocks, in the answer's order: A headed by its
  // level with its fill note, B with its empty note.
  const classBlocks = page.locator('[data-testid="service-curve-class"]');
  await expect(classBlocks).toHaveCount(3);
  await expect(classBlocks.nth(0).locator('.service-curve-class-title')).toHaveText(CLASS_A_TITLE);
  await expect(classBlocks.nth(0).locator('[data-testid="service-curve-fill-note"]')).toHaveText(
    FILL_NOTE_A,
  );
  await expect(classBlocks.nth(1).locator('[data-testid="service-curve-empty"]')).toHaveText(
    EMPTY_NOTE,
  );

  // The reached block, once its read has rendered it: right before
  // the suggestion block, the card's second to last child, reading
  // its 30-day window line.
  await expect(page.locator('[data-testid="service-reached-window"]')).toHaveText(REACHED_WINDOW);
  const reachedPlacement = await page.evaluate(() => {
    const card = document.querySelector('[data-testid="service-curve"]');
    const reached = card.querySelector('[data-testid="service-reached"]');
    const suggest = card.querySelector('[data-testid="service-curve-suggest"]');
    return reached !== null && reached.nextElementSibling === suggest;
  });
  expect(reachedPlacement).toBe(true);

  // The curve and the reached block are each read once, with the
  // activation's panels' loads; the suggestion block sends nothing
  // until it is asked.
  expect(api.curveGets).toBe(1);
  expect(api.reachedGets).toBe(1);
  expect(api.suggestionGets).toBe(0);

  // With 97 typed, an Enter sends the one GET for the 97% target,
  // and the answer reads the current and the suggested lines.
  const target = page.locator('[data-testid="service-curve-suggest-target"]');
  await target.fill('97');
  await target.press('Enter');
  await expect.poll(() => api.suggestionGets).toBe(1);
  expect(api.suggestionQueries).toEqual(['?target_fill_rate=0.97']);
  await expect(page.locator('[data-testid="service-curve-suggest-current"]')).toHaveText(NOW_LINE);
  await expect(page.locator('[data-testid="service-curve-suggest-suggested"]')).toHaveText(
    SUGGESTED_LINE,
  );

  // The focus came back to the target input when the answer was
  // shown.
  const focusBack = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="service-curve-suggest-target"]');
    return document.activeElement === input;
  });
  expect(focusBack).toBe(true);

  // With 40 typed, a click on Suggest levels is refused: the invalid
  // line shows, no request goes out, and the input still holds 40.
  await target.fill('40');
  await page.locator('[data-testid="service-curve-suggest-go"]').click();
  await expect(page.locator('[data-testid="service-curve-suggest-invalid"]')).toHaveText(
    INVALID_LINE,
  );
  expect(api.suggestionGets).toBe(1);
  await expect(target).toHaveValue('40');

  expect(pageErrors).toEqual([]);

  // --- without it -----------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = { curveGets: 0, reachedGets: 0, suggestionGets: 0, suggestionQueries: [] };
  await barePage.route('**/js/settings-curve.js', (route) => route.abort());
  await mockApi(barePage, bareApi);
  await bootAs(barePage, '/#/settings', 'admin');

  // The demand-basis card, once its read has rendered it: right
  // after the budget card, a child of #settings-root — with no
  // service-level card between them.
  await barePage.waitForSelector('[data-testid="demand-basis"]');
  const barePlacement = await barePage.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const budget = document.querySelector('[data-testid="purchase-budgets"]');
    const curve = document.querySelector('#settings-root [data-testid="service-curve"]');
    const basis = document.querySelector('#settings-root [data-testid="demand-basis"]');
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    const basisIndex = basis ? children.indexOf(basis) : -1;
    return {
      hasCurveCard: !!curve,
      basisRightAfterBudget: basisIndex === budgetIndex + 1,
    };
  });
  expect(barePlacement).toEqual({ hasCurveCard: false, basisRightAfterBudget: true });

  // No curve, reached or suggestion read was sent.
  expect(bareApi.curveGets).toBe(0);
  expect(bareApi.reachedGets).toBe(0);
  expect(bareApi.suggestionGets).toBe(0);

  // No curve panel on the registry — the basis panel is still
  // registered, with its six functions.
  const barePanels = await barePage.evaluate(() => {
    const registry = window.SettingsPanels;
    const basis = registry && registry.basis;
    return {
      curve: registry && registry.curve ? 'present' : null,
      basis: basis
        ? ['attach', 'render', 'load', 'reset', 'click', 'input'].map(
            (name) => typeof basis[name],
          )
        : null,
    };
  });
  expect(barePanels).toEqual({
    curve: null,
    basis: [
      'function',
      'function',
      'function',
      'function',
      'function',
      'function',
    ],
  });

  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
  await barePage.close();

  // --- the view's source ----------------------------------------------
  // The view reads the file the way the gate serves it: from disk,
  // the frontend root's js directory. It declares neither of the two
  // constants the intermittent-impact card's move left behind.
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'settings.js'), 'utf8');
  expect(viewSource).not.toMatch(/var\s+IMPACT_TITLE\s*=/);
  expect(viewSource).not.toMatch(/var\s+IMPACT_SAVE_FAILED_PREFIX\s*=/);
});
