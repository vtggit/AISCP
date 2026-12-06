// Proving spec for AIERP issue #1806 — the Settings view's panel
// interface (app/js/settings.js) and the mappings panel: the "ERP
// code mappings" card moved into a module of its own
// (app/js/settings-mappings.js) that registers on
// window.SettingsPanels.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do. Proves,
// signed in as an admin through bootAs from app/tests/session.js
// (the catch-all 404 first, then the mocks the criteria name — one
// system setting; one stored mapping, m-1, and no suggested matches;
// a DELETE of the mapping that answers 204):
//   * with the panel: window.SettingsPanels.mappings is registered
//     as an object with its six functions; the .settings wrap's three
//     cards are System, Personal and the mappings card, with its one
//     row; typing both codes enables the Save button; the row's
//     Delete sends DELETE /api/erp-mappings/m-1 and removes the row;
//     the page raises no error;
//   * without it: a second page that aborts its request for
//     js/settings-mappings.js — the wrap holds only the System and
//     Personal cards, the purchasing-budget card still renders after
//     it, there is no mappings card and no
//     window.SettingsPanels.mappings, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1806 freeform"): the merge gate builds its junit nodeids from
// the Playwright test title, and a describe() block would join the
// titles with a "›" the contract nodeid does not carry, so the proof
// would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The pass boots two pages and drives several cards; give slow CI
// runners room without weakening the assertions.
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

// The one stored mapping GET /api/erp-mappings answers with.
const STORED_MAPPING = {
  id: 'm-1',
  kind: 'item',
  source_code: 'A1',
  target_code: 'B2',
  updated_at: '2026-11-02T09:30:00Z',
};

// Every /api/* call the pass does not name answers 404. The catch-all
// registers first, so the named mocks and bootAs's auth routes answer
// before it.
async function mockApi(page) {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await page.route('**/api/settings', (route) =>
    route.fulfill({ status: 200, json: [SYSTEM_SETTING] }),
  );
  await page.route('**/api/erp-mappings', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [STORED_MAPPING] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/erp-mappings/suggestions', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await page.route('**/api/erp-mappings/m-1', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

test('issue1806 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/settings', 'admin');

  // --- with the panel -----------------------------------------------
  // The panel registers on window.SettingsPanels under its name, as
  // an object with its six functions.
  const panel = await page.evaluate(() => {
    const registered = window.SettingsPanels && window.SettingsPanels.mappings;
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

  // The .settings wrap's three cards: System, Personal and the
  // mappings card, in order.
  await page.waitForSelector('#settings-root .settings [data-testid="erp-mappings"]');
  const wrapCards = await page.evaluate(() => {
    const wrap = document.querySelector('#settings-root .settings');
    return Array.from(wrap.children).map((card) => [
      card.tagName,
      card.getAttribute('aria-label'),
      card.getAttribute('data-testid'),
    ]);
  });
  expect(wrapCards).toEqual([
    ['ARTICLE', 'System', null],
    ['ARTICLE', 'Personal', null],
    ['ARTICLE', 'ERP code mappings', 'erp-mappings'],
  ]);

  // The mappings card's one row, with the stored mapping's values.
  const mappingCard = page.locator('#settings-root [data-testid="erp-mappings"]');
  const mappingRow = mappingCard.locator('[data-testid="erp-mapping-row"]');
  await expect(mappingRow).toHaveCount(1);
  await expect(mappingRow.first()).toContainText('Item');
  await expect(mappingRow.first()).toContainText('A1');
  await expect(mappingRow.first()).toContainText('B2');
  await expect(mappingRow.first()).toContainText('Updated 2026-11-02');
  await expect(mappingRow.first().locator('[aria-label="AISCP code: A1"]')).toHaveCount(1);
  await expect(mappingRow.first().locator('[aria-label="Odoo code: B2"]')).toHaveCount(1);

  // Typing both codes enables the Save button — one code alone does
  // not.
  await expect(page.locator('[data-testid="erp-mapping-form"]')).toBeVisible();
  await expect(page.locator('#erp-mapping-save')).toBeDisabled();
  await page.fill('#erp-mapping-source', 'C3');
  await expect(page.locator('#erp-mapping-save')).toBeDisabled();
  await page.fill('#erp-mapping-target', 'D4');
  await expect(page.locator('#erp-mapping-save')).toBeEnabled();

  // The row's Delete sends DELETE /api/erp-mappings/m-1 and removes
  // the row; the card stays, reading its empty note.
  const deleteRequest = page.waitForRequest(
    (request) =>
      request.method() === 'DELETE' &&
      new URL(request.url()).pathname === '/api/erp-mappings/m-1',
  );
  await page.click('[data-testid="erp-mapping-row"] .erp-mapping-delete');
  const sent = await deleteRequest;
  expect(sent.method()).toBe('DELETE');
  expect(new URL(sent.url()).pathname).toBe('/api/erp-mappings/m-1');
  await expect(mappingRow).toHaveCount(0);
  await expect(mappingCard).toContainText('No ERP code mappings yet.');

  expect(pageErrors).toEqual([]);

  // --- without it -----------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  await barePage.route('**/js/settings-mappings.js', (route) => route.abort());
  await mockApi(barePage);
  await bootAs(barePage, '/#/settings', 'admin');

  // No mappings card and no registration on the panel's registry.
  await expect(barePage.locator('#settings-root [data-testid="erp-mappings"]')).toHaveCount(0);
  const barePanel = await barePage.evaluate(
    () => (window.SettingsPanels ? window.SettingsPanels.mappings : null),
  );
  expect(barePanel).toBeNull();

  // The wrap holds only the System and Personal cards, once the
  // settings list has settled (a real row, not the loading skeletons).
  await barePage.waitForFunction(() =>
    !!document.querySelector('#settings-root .settings .settings-row[data-key]'),
  );
  const bareCards = await barePage.evaluate(() => {
    const wrap = document.querySelector('#settings-root .settings');
    return Array.from(wrap.children).map((card) => [
      card.tagName,
      card.getAttribute('aria-label'),
    ]);
  });
  expect(bareCards).toEqual([
    ['ARTICLE', 'System'],
    ['ARTICLE', 'Personal'],
  ]);

  // The purchasing-budget card still renders after the wrap — a
  // sibling of it under #settings-root, later in the child list.
  const budgetPlacement = await barePage.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const wrap = document.querySelector('#settings-root .settings');
    const budget = document.querySelector('#settings-root [data-testid="purchase-budgets"]');
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    const wrapIndex = wrap ? children.indexOf(wrap) : -1;
    return {
      budgetIsChild: budgetIndex !== -1,
      budgetAfterWrap: budgetIndex > wrapIndex && wrapIndex !== -1,
    };
  });
  expect(budgetPlacement).toEqual({ budgetIsChild: true, budgetAfterWrap: true });
  await expect(
    barePage.locator('#settings-root [data-testid="purchase-budgets"]'),
  ).toBeVisible();

  expect(bareErrors).toEqual([]);
  await barePage.close();
});
