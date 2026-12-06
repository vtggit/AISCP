// Proving spec for AIERP issue #1807 — the budgets panel: the
// "Purchasing budget" card of the Settings view (app/js/settings.js)
// moved into a module of its own (app/js/settings-budgets.js) that
// registers on window.SettingsPanels.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do. Proves,
// signed in as an admin through bootAs from app/tests/session.js
// (the catch-all 404 first, then the mocks the criteria name — one
// system setting; no stored mappings and no suggested matches; one
// stored budget, 250000.5 for 2026-11; a proposals answer with a
// margin of 0.05 and one month, 2026-12, proposing 120000; a PUT of
// the 2026-12 budget and a DELETE of the 2026-11 budget, both of
// which answer 204):
//   * with the panel: window.SettingsPanels.budgets is registered as
//     an object with its six functions; the .settings wrap's three
//     cards are System, Personal and the mappings card, with the
//     budget card right after the wrap; the stored row reads
//     "Nov 2026" and "$250,001"; the proposal's Use sets the month
//     to 2026-12 and the amount to 120000 and sends nothing; with
//     the amount changed to 125000, Save sends {"amount": 125000} to
//     PUT /api/purchase-budgets/2026-12; the stored row's Delete
//     sends DELETE /api/purchase-budgets/2026-11; the page raises no
//     error;
//   * without it: a second page that aborts its request for
//     js/settings-budgets.js — the wrap still holds System, Personal
//     and the mappings card, there is no budget card and no
//     window.SettingsPanels.budgets, the mappings panel is still
//     registered, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1807 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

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

// The one stored budget GET /api/purchase-budgets answers with:
// 250000.5 for 2026-11, read "Nov 2026" and "$250,001".
const STORED_BUDGET = {
  month: '2026-11',
  amount: 250000.5,
  updated_at: '2026-10-17T09:30:00Z',
  updated_by: 'jason',
};

// The proposals answer: a margin of 0.05 and one month, 2026-12,
// proposing 120000.
const PROPOSALS = {
  margin: 0.05,
  months: [{ month: '2026-12', proposed_budget: 120000, total_spend: 100000 }],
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
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/erp-mappings/suggestions', (route) =>
    route.fulfill({ status: 200, json: [] }),
  );
  await page.route('**/api/purchase-budgets', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ status: 200, json: [STORED_BUDGET] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/purchase-budgets/proposals', (route) =>
    route.fulfill({ status: 200, json: PROPOSALS }),
  );
  await page.route('**/api/purchase-budgets/2026-12', (route) => {
    if (route.request().method() === 'PUT') {
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route('**/api/purchase-budgets/2026-11', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

test('issue1807 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  // Every /api/purchase-budgets* request the page sends, in order —
  // the Use click must add none.
  const budgetRequests = [];
  page.on('request', (request) => {
    const pathname = new URL(request.url()).pathname;
    if (pathname.startsWith('/api/purchase-budgets')) {
      budgetRequests.push({ method: request.method(), pathname: pathname });
    }
  });

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/settings', 'admin');

  // --- with the panel -----------------------------------------------
  // The panel registers on window.SettingsPanels under its name, as
  // an object with its six functions.
  const panel = await page.evaluate(() => {
    const registered = window.SettingsPanels && window.SettingsPanels.budgets;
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
  // mappings card, in order — and the budget card sits right after
  // the wrap, a child of #settings-root, not of the wrap.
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
  const budgetPlacement = await page.evaluate(() => {
    const root = document.getElementById('settings-root');
    const children = Array.from(root.children);
    const wrapIndex = children.findIndex((child) =>
      child.classList.contains('settings'),
    );
    const budget = document.querySelector(
      '#settings-root [data-testid="purchase-budgets"]',
    );
    const budgetIndex = budget ? children.indexOf(budget) : -1;
    return {
      budgetIsChildOfRoot: budgetIndex !== -1,
      budgetRightAfterWrap: wrapIndex !== -1 && budgetIndex === wrapIndex + 1,
    };
  });
  expect(budgetPlacement).toEqual({
    budgetIsChildOfRoot: true,
    budgetRightAfterWrap: true,
  });

  // The stored row reads the month and the amount in the card's
  // formats.
  const storedRow = page.locator(
    '#settings-root [data-testid="purchase-budgets"] [data-testid="purchase-budget-row"][data-month="2026-11"]',
  );
  await expect(storedRow).toBeVisible();
  await expect(storedRow).toContainText('Nov 2026');
  await expect(storedRow).toContainText('$250,001');

  // The proposal's Use sets the form's month and amount to the row's
  // month and proposed budget, and sends nothing.
  const useButton = page.locator(
    '[data-testid="purchase-budget-proposal"] [data-testid="purchase-budget-use"]',
  );
  await expect(useButton).toHaveCount(1);
  const requestsBeforeUse = budgetRequests.length;
  await useButton.click();
  await expect(page.locator('#purchase-budget-month')).toHaveValue('2026-12');
  await expect(page.locator('#purchase-budget-amount')).toHaveValue('120000');
  expect(budgetRequests.length).toBe(requestsBeforeUse);

  // With the amount changed to 125000, Save sends {"amount": 125000}
  // to the month's path.
  const putRequest = page.waitForRequest((request) =>
    request.method() === 'PUT' &&
    new URL(request.url()).pathname === '/api/purchase-budgets/2026-12',
  );
  await page.fill('#purchase-budget-amount', '125000');
  await page.click('[data-testid="purchase-budget-save"]');
  const put = await putRequest;
  expect(put.method()).toBe('PUT');
  expect(new URL(put.url()).pathname).toBe('/api/purchase-budgets/2026-12');
  expect(put.postDataJSON()).toEqual({ amount: 125000 });

  // The stored row's Delete sends DELETE to the row's month's path.
  const deleteRequest = page.waitForRequest((request) =>
    request.method() === 'DELETE' &&
    new URL(request.url()).pathname === '/api/purchase-budgets/2026-11',
  );
  const storedDelete = page.locator(
    '#settings-root [data-testid="purchase-budgets"] [data-testid="purchase-budget-row"][data-month="2026-11"] .purchase-budget-delete',
  );
  await expect(storedDelete).toBeVisible();
  await storedDelete.click();
  const deleted = await deleteRequest;
  expect(deleted.method()).toBe('DELETE');
  expect(new URL(deleted.url()).pathname).toBe('/api/purchase-budgets/2026-11');

  expect(pageErrors).toEqual([]);

  // --- without it -----------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  await barePage.route('**/js/settings-budgets.js', (route) => route.abort());
  await mockApi(barePage);
  await bootAs(barePage, '/#/settings', 'admin');

  // No budget card, and no budgets panel on the registry — the
  // mappings panel is still registered, with its six functions.
  await expect(
    barePage.locator('#settings-root [data-testid="purchase-budgets"]'),
  ).toHaveCount(0);
  const barePanels = await barePage.evaluate(() => {
    const registry = window.SettingsPanels;
    const mappings = registry && registry.mappings;
    return {
      budgets: registry && registry.budgets ? Object.keys(registry.budgets) : null,
      mappings: mappings
        ? ['attach', 'render', 'load', 'reset', 'click', 'input'].map(
            (name) => typeof mappings[name],
          )
        : null,
    };
  });
  expect(barePanels).toEqual({
    budgets: null,
    mappings: ['function', 'function', 'function', 'function', 'function', 'function'],
  });

  // The wrap still holds System, Personal and the mappings card, once
  // the settings list has settled (a real row, not the loading
  // skeletons).
  await barePage.waitForFunction(() =>
    !!document.querySelector('#settings-root .settings .settings-row[data-key]'),
  );
  const bareCards = await barePage.evaluate(() => {
    const wrap = document.querySelector('#settings-root .settings');
    return Array.from(wrap.children).map((card) => [
      card.tagName,
      card.getAttribute('aria-label'),
      card.getAttribute('data-testid'),
    ]);
  });
  expect(bareCards).toEqual([
    ['ARTICLE', 'System', null],
    ['ARTICLE', 'Personal', null],
    ['ARTICLE', 'ERP code mappings', 'erp-mappings'],
  ]);

  expect(bareErrors).toEqual([]);
  await barePage.close();
});
