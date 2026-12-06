// Proving spec for AIERP issue #1808 — the impact panel: the
// "Intermittent and lumpy items" card of the Settings view
// (app/js/settings.js) moved into a module of its own
// (app/js/settings-impact.js) that registers on window.SettingsPanels.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do. Proves,
// signed in as an admin through bootAs from app/tests/session.js
// (the catch-all 404 first, then the mocks the pass names — one
// system setting; no stored mappings and no suggested matches; no
// stored budgets; an intermittent-impact answer with the switch off
// and two item-sites, WIDGET at MAIN not adopted with a dollar change
// of 100 and GADGET at EAST adopted with a dollar change of 1149.75
// and reorder points of 1000 (ERP) and 1115 (empirical), and a
// summary of 1500.5 now, 2750.25 with the empirical reorder points,
// and a change of 1249.75; a PUT and a DELETE of
// /api/empirical-adoptions, both of which answer 204):
//   * with the panel: window.SettingsPanels.impact is registered as
//     an object with its six functions; the impact card comes right
//     after the budget card, a child of #settings-root; its summary
//     reads the two item-sites and the reorder-point value at unit
//     cost; its first row is GADGET, with reorder points "1,000" and
//     "1,115", and its second row is WIDGET; WIDGET's Adopt sends
//     {"item_code": "WIDGET", "site_code": "MAIN"} to PUT
//     /api/empirical-adoptions and the card reads the impact again;
//     GADGET's Withdraw sends DELETE
//     /api/empirical-adoptions?item_code=GADGET&site_code=EAST and
//     the card reads the impact again; the page raises no error;
//   * without it: a second page that aborts its request for
//     js/settings-impact.js — the service-level card comes right
//     after the budget card, there is no intermittent card and no
//     window.SettingsPanels.impact, the budgets panel is still
//     registered, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1808 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The pass boots two pages and drives the card's adopt and withdraw;
// give slow CI runners room without weakening the assertions.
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

// The two item-sites of the impact answer. The card orders its rows
// by the largest absolute dollar change first: GADGET (1149.75),
// then WIDGET (100).
const WIDGET = {
  item_code: 'WIDGET',
  site_code: 'MAIN',
  demand_class: 'B',
  unit_cost: 2,
  current_reorder_point: 40,
  empirical_reorder_point_units: 42,
  reorder_point_units_delta: 2,
  dollar_delta: 100,
  adopted: false,
};

const GADGET = {
  item_code: 'GADGET',
  site_code: 'EAST',
  demand_class: 'A',
  unit_cost: 50,
  current_reorder_point: 1000,
  empirical_reorder_point_units: 1115,
  reorder_point_units_delta: 115,
  dollar_delta: 1149.75,
  adopted: true,
};

// The intermittent-impact answer: the switch off, the two item-sites
// above and the summary of the reorder-point value at unit cost.
const IMPACT = {
  summary: {
    item_sites: 2,
    current_value: 1500.5,
    empirical_value: 2750.25,
    dollar_delta: 1249.75,
    item_sites_without_unit_cost: 0,
    switch_on: false,
  },
  item_sites: [WIDGET, GADGET],
};

// Every /api/* call the pass does not name answers 404. The catch-all
// registers first, so the named mocks and bootAs's auth routes answer
// before it; api records the impact reads and the adoption writes.
async function mockApi(page, api) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await page.route('**/api/settings', (route) =>
    route.fulfill({ status: 200, json: [SYSTEM_SETTING] }),
  );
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
  await page.route('**/api/recommendations/intermittent-impact', (route) => {
    if (route.request().method() === 'GET') {
      api.impactGets += 1;
      return route.fulfill({ status: 200, json: IMPACT });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  // The withdraw DELETE carries the pair as a query string, so the
  // glob takes it.
  await page.route('**/api/empirical-adoptions*', (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      api.puts.push({ url: request.url(), body: request.postDataJSON() });
      return route.fulfill({ status: 204 });
    }
    if (request.method() === 'DELETE') {
      api.deletes.push(request.url());
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

test('issue1808 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const api = { impactGets: 0, puts: [], deletes: [] };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/settings', 'admin');

  // --- with the panel -----------------------------------------------
  // The panel registers on window.SettingsPanels under its name, as
  // an object with its six functions.
  const panel = await page.evaluate(() => {
    const registered = window.SettingsPanels && window.SettingsPanels.impact;
    if (!registered) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset', 'click', 'input'].map(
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
  ]);

  // The card's summary line, once its read has rendered the table.
  await page.waitForSelector('[data-testid="intermittent-impact-summary"]');
  const impactGetsAfterLoad = api.impactGets;

  // The card is a child of #settings-root, right after the budget
  // card — where the view appended it before the panel took it over.
  const placement = await page.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const budget = document.querySelector(
      '#settings-root [data-testid="purchase-budgets"]',
    );
    const impact = document.querySelector(
      '#settings-root [data-testid="intermittent-impact"]',
    );
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    const impactIndex = impact ? children.indexOf(impact) : -1;
    return {
      impactIsChildOfRoot: impactIndex !== -1,
      impactRightAfterBudget:
        budgetIndex !== -1 && impactIndex === budgetIndex + 1,
    };
  });
  expect(placement).toEqual({
    impactIsChildOfRoot: true,
    impactRightAfterBudget: true,
  });

  // The summary reads the count and the reorder-point value at unit
  // cost in the card's formats.
  await expect(
    page.locator('[data-testid="intermittent-impact-summary"]'),
  ).toHaveText(
    '2 item-sites. Reorder-point value at unit cost: $1,500.50 now, ' +
      '$2,750.25 with the empirical reorder points (+$1,249.75).',
  );

  // The rows, largest absolute dollar change first: GADGET, then
  // WIDGET, with the reorder points in the card's unit format.
  const rows = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll(
        '[data-testid="intermittent-impact-table"] tbody tr',
      ),
    ).map((tr) =>
      Array.from(tr.querySelectorAll('td')).map((td) => td.textContent),
    ),
  );
  expect(rows[0][0]).toBe('GADGET');
  expect(rows[0][1]).toBe('EAST');
  expect(rows[0][3]).toBe('1,000');
  expect(rows[0][4]).toBe('1,115');
  expect(rows[1][0]).toBe('WIDGET');
  expect(rows[1][1]).toBe('MAIN');

  // WIDGET's Adopt sends the row's pair to the adoptions endpoint,
  // and the card reads the impact again.
  const adoptButton = page.locator('[data-testid="intermittent-impact-adopt"]');
  await expect(adoptButton).toHaveCount(1);
  await adoptButton.click();
  await expect.poll(() => api.puts.length).toBe(1);
  expect(new URL(api.puts[0].url).pathname).toBe('/api/empirical-adoptions');
  expect(api.puts[0].body).toEqual({ item_code: 'WIDGET', site_code: 'MAIN' });
  await expect.poll(() => api.impactGets).toBe(impactGetsAfterLoad + 1);

  // GADGET's Withdraw DELETEs the same path with the pair as query
  // parameters, and the card reads the impact again.
  const withdrawButton = page.locator(
    '[data-testid="intermittent-impact-withdraw"]',
  );
  await expect(withdrawButton).toHaveCount(1);
  await withdrawButton.click();
  await expect.poll(() => api.deletes.length).toBe(1);
  const deleteUrl = new URL(api.deletes[0]);
  expect(deleteUrl.pathname).toBe('/api/empirical-adoptions');
  expect(deleteUrl.searchParams.get('item_code')).toBe('GADGET');
  expect(deleteUrl.searchParams.get('site_code')).toBe('EAST');
  await expect.poll(() => api.impactGets).toBe(impactGetsAfterLoad + 2);

  expect(pageErrors).toEqual([]);

  // --- without it -----------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = { impactGets: 0, puts: [], deletes: [] };
  await barePage.route('**/js/settings-impact.js', (route) => route.abort());
  await mockApi(barePage, bareApi);
  await bootAs(barePage, '/#/settings', 'admin');

  // The settings list has settled (a real row, not the loading
  // skeletons); the service-level card sits right after the budget
  // card, and there is no intermittent card.
  await barePage.waitForFunction(() =>
    !!document.querySelector('#settings-root .settings .settings-row[data-key]'),
  );
  const barePlacement = await barePage.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const budget = document.querySelector(
      '#settings-root [data-testid="purchase-budgets"]',
    );
    const curve = document.querySelector(
      '#settings-root [data-testid="service-curve"]',
    );
    const impact = document.querySelector(
      '#settings-root [data-testid="intermittent-impact"]',
    );
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    const curveIndex = curve ? children.indexOf(curve) : -1;
    return {
      hasImpactCard: !!impact,
      curveRightAfterBudget:
        budgetIndex !== -1 && curveIndex === budgetIndex + 1,
    };
  });
  expect(barePlacement).toEqual({
    hasImpactCard: false,
    curveRightAfterBudget: true,
  });
  expect(bareApi.impactGets).toBe(0);

  // No impact panel on the registry — the budgets panel is still
  // registered, with its six functions.
  const barePanels = await barePage.evaluate(() => {
    const registry = window.SettingsPanels;
    const budgets = registry && registry.budgets;
    return {
      impact: registry && registry.impact ? Object.keys(registry.impact) : null,
      budgets: budgets
        ? ['attach', 'render', 'load', 'reset', 'click', 'input'].map(
            (name) => typeof budgets[name],
          )
        : null,
    };
  });
  expect(barePanels).toEqual({
    impact: null,
    budgets: [
      'function',
      'function',
      'function',
      'function',
      'function',
      'function',
    ],
  });

  expect(bareErrors).toEqual([]);
  await barePage.close();
});
