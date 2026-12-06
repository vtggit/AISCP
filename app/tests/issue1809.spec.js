// Proving spec for AIERP issue #1809 — the demand-basis card of the
// Settings view (#/settings) moved out of app/js/settings.js into
// the basis panel, a module of its own (app/js/settings-basis.js)
// that registers on window.SettingsPanels under 'basis', the fourth
// of the view's PANEL_NAMES.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do
// (the catch-all 404 first, then the named mocks; bootAs from
// app/tests/session.js signs in the two auth routes last, so they
// answer first). Proves, signed in as an admin:
//   * with the panel: window.SettingsPanels.basis is registered as
//     an object with its six functions; the demand-basis card comes
//     right after the service-level card, a child of #settings-root;
//     its lines read "Reorder points use the history.", "One period
//     ahead, over 12 periods: 25.0% error on the history, 15.0% on
//     the forecast." and "The forecast was 10.0 points nearer what
//     sold.", its proposal is to switch to the forecast, its first
//     row reads WIDGET, MAIN, 12, 30.0%, 20.0% and +10.0 pts and
//     its second GADGET, EAST, 1,200, two em dashes and −5.0 pts;
//     the System card's "forecast" choice for the demand basis
//     sends {"value": "forecast"} to PUT
//     /api/settings/replenishment.demand_basis, then the card reads
//     "Reorder points use the forecast." and shows no proposal, and
//     the basis has been read only once; the page raises no error;
//   * without it: a second page that aborts its request for
//     js/settings-basis.js — the service-level card is the last
//     card under #settings-root, there is no demand-basis card and
//     no window.SettingsPanels.basis, the impact panel is still
//     registered, the page sends no read of the demand basis, and
//     it raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1809 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The pass boots two pages and drives the demand basis setting;
// give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The em dash and the minus sign U+2212 the card's formats use.
const EM_DASH = '\u2014';
const MINUS = '\u2212';

// The three system settings GET /api/settings answers with: the
// demand basis on "history" and the two switch thresholds.
const DEMAND_BASIS_KEY = 'replenishment.demand_basis';
const DEMAND_BASIS_ENTRY = {
  key: DEMAND_BASIS_KEY,
  scope: 'system',
  type: 'enum',
  allowed: ['history', 'forecast'],
  default: 'history',
  description: 'The demand basis the reorder points use.',
  value: 'history',
  source: 'default',
  editable: true,
  updated_by: null,
  updated_by_name: null,
  updated_at: null,
};
const MARGIN_ENTRY = {
  key: 'exceptions.basis_switch_margin',
  scope: 'system',
  type: 'number',
  allowed: null,
  default: 5,
  min: 0,
  max: 100,
  description: 'The value-added points that propose a demand basis switch.',
  value: 5,
  source: 'default',
  editable: true,
  updated_by: null,
  updated_by_name: null,
  updated_at: null,
};
const MIN_PERIODS_ENTRY = {
  key: 'exceptions.basis_switch_min_periods',
  scope: 'system',
  type: 'number',
  allowed: null,
  default: 10,
  min: 0,
  max: 100000,
  description: 'The compared periods behind a proposed demand basis switch.',
  value: 10,
  source: 'default',
  editable: true,
  updated_by: null,
  updated_by_name: null,
  updated_at: null,
};
const SETTINGS = [DEMAND_BASIS_ENTRY, MARGIN_ENTRY, MIN_PERIODS_ENTRY];

// The demand-basis answer: 12 periods compared, the history 25.0%
// off, the forecast 15.0% off and 0.1 nearer what sold; two
// item-sites — WIDGET at MAIN (12 periods, 30.0% / 20.0%, +0.1) and
// GADGET at EAST (1200 periods, no errors computed, −0.05).
const BASIS = {
  as_of: '2026-12-06',
  compared_buckets: 12,
  history_wape: 0.25,
  forecast_wape: 0.15,
  value_added: 0.1,
  item_sites: [
    {
      item_code: 'WIDGET',
      site_code: 'MAIN',
      compared_buckets: 12,
      history_wape: 0.3,
      forecast_wape: 0.2,
      value_added: 0.1,
    },
    {
      item_code: 'GADGET',
      site_code: 'EAST',
      compared_buckets: 1200,
      history_wape: null,
      forecast_wape: null,
      value_added: -0.05,
    },
  ],
};

// The card's texts, as the criterion quotes them.
const CURRENT_HISTORY = 'Reorder points use the history.';
const CURRENT_FORECAST = 'Reorder points use the forecast.';
const SUMMARY =
  'One period ahead, over 12 periods: 25.0% error on the history, 15.0% on the forecast.';
const VERDICT = 'The forecast was 10.0 points nearer what sold.';
const PROPOSAL_FORECAST =
  'Proposed: switch reorder points to the forecast. The exceptions inbox shows the same proposal; an admin makes the switch with the demand basis setting above.';

// Every /api/* call the pass does not name answers 404. The
// catch-all registers first, so the named mocks and bootAs's auth
// routes answer before it; api records the basis reads and the
// demand-basis PUT.
async function mockApi(page, api) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await page.route('**/api/settings', (route) => {
    if (route.request().method() === 'GET') {
      api.settingsGets += 1;
      return route.fulfill({ status: 200, json: SETTINGS });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  // The demand basis PUT answers the changed row.
  await page.route('**/api/settings/replenishment.demand_basis', (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      api.puts.push({ url: request.url(), body: request.postDataJSON() });
      return route.fulfill({
        status: 200,
        json: Object.assign({}, DEMAND_BASIS_ENTRY, { value: 'forecast' }),
      });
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
  // The basis read carries its query, so the glob takes it.
  await page.route('**/api/forecast/accuracy/basis*', (route) => {
    if (route.request().method() === 'GET') {
      api.basisGets += 1;
      return route.fulfill({ status: 200, json: BASIS });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

test('issue1809 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const api = { settingsGets: 0, basisGets: 0, puts: [] };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/settings', 'admin');

  // --- with the panel -----------------------------------------------
  // The panel registers on window.SettingsPanels under its name, as
  // an object with its six functions.
  const panel = await page.evaluate(() => {
    const registered = window.SettingsPanels && window.SettingsPanels.basis;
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

  // The demand-basis card, once its read has rendered it.
  await page.waitForSelector('[data-testid="demand-basis"]');

  // The card is a child of #settings-root, right after the
  // service-level card — where the view appended it before the
  // panel took it over.
  const placement = await page.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const curve = document.querySelector(
      '#settings-root [data-testid="service-curve"]',
    );
    const basis = document.querySelector(
      '#settings-root [data-testid="demand-basis"]',
    );
    const curveIndex = curve ? children.indexOf(curve) : -1;
    const basisIndex = basis ? children.indexOf(basis) : -1;
    return {
      basisIsChildOfRoot: basisIndex !== -1,
      basisRightAfterCurve: curveIndex !== -1 && basisIndex === curveIndex + 1,
    };
  });
  expect(placement).toEqual({ basisIsChildOfRoot: true, basisRightAfterCurve: true });

  // The card's lines: the current line from the screen's own
  // demand_basis entry, the summary and the verdict from the read,
  // and the proposal — 12 periods at least the 10 minimum, and
  // +10.0 points at least the 5 margin, on the history.
  await expect(page.locator('[data-testid="demand-basis-current"]')).toHaveText(CURRENT_HISTORY);
  await expect(page.locator('[data-testid="demand-basis-summary"]')).toHaveText(SUMMARY);
  await expect(page.locator('[data-testid="demand-basis-verdict"]')).toHaveText(VERDICT);
  await expect(page.locator('[data-testid="demand-basis-proposal"]')).toHaveText(PROPOSAL_FORECAST);

  // The table's two rows: WIDGET with its measures, GADGET with
  // none of its errors computed (two em dashes) and the negative
  // difference in the card's minus sign.
  const rows = page.locator('[data-testid="demand-basis-row"]');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('td')).toHaveText([
    'WIDGET',
    'MAIN',
    '12',
    '30.0%',
    '20.0%',
    '+10.0 pts',
  ]);
  await expect(rows.nth(1).locator('td')).toHaveText([
    'GADGET',
    'EAST',
    '1,200',
    EM_DASH,
    EM_DASH,
    MINUS + '5.0 pts',
  ]);

  // The basis read started with the activation, with the panels'
  // loads: one request so far.
  expect(api.basisGets).toBe(1);

  // The System card's "forecast" choice for the demand basis sends
  // the changed value to the setting's path.
  const forecastChoice = page.locator(
    '.settings-row[data-key="' + DEMAND_BASIS_KEY + '"] button.settings-choice[data-value="forecast"]',
  );
  await expect(forecastChoice).toHaveCount(1);
  await forecastChoice.click();
  await expect.poll(() => api.puts.length).toBe(1);
  expect(new URL(api.puts[0].url).pathname).toBe('/api/settings/replenishment.demand_basis');
  expect(api.puts[0].body).toEqual({ value: 'forecast' });

  // Then the card's current line follows the changed entry, and the
  // proposal is gone — on the forecast, the measured value added
  // points the other way; the card's read is not re-started by the
  // change.
  await expect(page.locator('[data-testid="demand-basis-current"]')).toHaveText(CURRENT_FORECAST);
  await expect(page.locator('[data-testid="demand-basis-proposal"]')).toHaveCount(0);
  expect(api.basisGets).toBe(1);

  expect(pageErrors).toEqual([]);

  // --- without it -----------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = { settingsGets: 0, basisGets: 0, puts: [] };
  await barePage.route('**/js/settings-basis.js', (route) => route.abort());
  await mockApi(barePage, bareApi);
  await bootAs(barePage, '/#/settings', 'admin');

  // The settings list has settled (a real row, not the loading
  // skeletons); the service-level card is the last card under
  // #settings-root, and there is no demand-basis card.
  await barePage.waitForFunction(() =>
    !!document.querySelector('#settings-root .settings .settings-row[data-key]'),
  );
  const barePlacement = await barePage.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const curve = document.querySelector(
      '#settings-root [data-testid="service-curve"]',
    );
    const basis = document.querySelector(
      '#settings-root [data-testid="demand-basis"]',
    );
    const curveIndex = curve ? children.indexOf(curve) : -1;
    return {
      hasBasisCard: !!basis,
      curveIsLastCard: curveIndex !== -1 && curveIndex === children.length - 1,
    };
  });
  expect(barePlacement).toEqual({ hasBasisCard: false, curveIsLastCard: true });

  // No read of the demand basis was sent.
  expect(bareApi.basisGets).toBe(0);

  // No basis panel on the registry — the impact panel is still
  // registered, with its six functions.
  const barePanels = await barePage.evaluate(() => {
    const registry = window.SettingsPanels;
    const impact = registry && registry.impact;
    return {
      basis: registry && registry.basis ? 'present' : null,
      impact: impact
        ? ['attach', 'render', 'load', 'reset', 'click', 'input'].map(
            (name) => typeof impact[name],
          )
        : null,
    };
  });
  expect(barePanels).toEqual({
    basis: null,
    impact: [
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
});
