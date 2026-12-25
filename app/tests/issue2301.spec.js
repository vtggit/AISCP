// Proving spec for AIERP issue #2301 — the find and index tools
// block on the Settings view (#/settings, app/js/settings.js).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs (as in app/tests/issue2090.spec.js): GET /api/settings is
// counted and answers five settings — four System ones, of which
// two hold "lead" in their descriptions and one only in its key,
// and one Personal one; GET /api/erp-mappings and GET
// /api/purchase-budgets answer []; GET
// /api/recommendations/intermittent-impact answers an empty
// summary with no item-sites, and GET /api/forecast/accuracy/basis
// answers {"compared_buckets": 0, "item_sites": []}; every other
// call answers 404. Signed in as an admin through bootAs from
// app/tests/session.js on #/settings at 1440x900, proves:
//   * the tools block is #settings-root's first child with an
//     empty find input and an index naming the seven cards in
//     page order; clicking "ERP code mappings" brings that card's
//     top to the view's top and focuses its title;
//   * "  LEAD " leaves the two System rows whose descriptions hold
//     it and no Personal card, hides every panel's card whose text
//     lacks it, and the index names exactly the cards that show;
//   * "service", typed key by key, keeps the focus and the text in
//     the input, leaves no System or Personal card, and shows the
//     service-levels card;
//   * "zzqx" leaves no card and no index, and the note reads
//     "No setting matches."; clearing the input brings every row
//     and card back;
//   * with "LEAD" typed, a re-read keeps the text and the two rows,
//     and Settings.reset() followed by Settings.activate() empties
//     the input;
//   * at 390x844 the block and its seven index buttons stay inside
//     the view, the input keeps at least 150px, and the page does
//     not scroll sideways;
//   * with the settings read switched to 500, no tools block is
//     present and the existing error card is shown unchanged;
//   * the page raised no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2301 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

const CARD_TITLES = [
  'System',
  'Personal',
  'ERP code mappings',
  'Purchasing budget',
  'Intermittent and lumpy items',
  'Service levels and their cost',
  'Demand basis: history or forecast',
];

const PANEL_TESTIDS = [
  'erp-mappings',
  'purchase-budgets',
  'intermittent-impact',
  'service-curve',
  'demand-basis',
];

const LEAD_DESCRIPTION_KEYS = ['replenishment.default_time', 'replenishment.arrival_days'];
const KEY_ONLY_LEAD_KEY = 'planning.lead_factor';

function settingEntry(key, scope, description) {
  return {
    key,
    scope,
    type: 'boolean',
    allowed: null,
    default: true,
    description,
    value: true,
    source: 'default',
    editable: true,
    updated_by: null,
    updated_at: null,
  };
}

const SETTINGS_ENTRIES = [
  settingEntry(KEY_ONLY_LEAD_KEY, 'system', 'A factor applied to planned replenishment quantities.'),
  settingEntry(
    'replenishment.default_time',
    'system',
    'The Lead time used to time replenishment orders.',
  ),
  settingEntry(
    'replenishment.arrival_days',
    'system',
    'The lead days counted before a replenishment arrives.',
  ),
  settingEntry('replenishment.safety_stock', 'system', 'Safety stock held above the expected demand.'),
  settingEntry('personal.compact_view', 'user', 'Compact rows in your own lists.'),
];

const IMPACT_EMPTY = {
  summary: {
    item_sites: 0,
    current_value: 0,
    empirical_value: 0,
    dollar_delta: 0,
    item_sites_without_unit_cost: 0,
    switch_on: false,
  },
  item_sites: [],
};

const BASIS_EMPTY = { compared_buckets: 0, item_sites: [] };

async function mockApi(page, api) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/settings') {
      api.counts.settings += 1;
      if (api.settingsStatus !== 200) {
        return route.fulfill({
          status: api.settingsStatus,
          json: { detail: 'The settings service is unavailable.' },
        });
      }
      return route.fulfill({ status: 200, json: SETTINGS_ENTRIES });
    }
    if (request.method() === 'GET' && url.pathname === '/api/erp-mappings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/purchase-budgets') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (
      request.method() === 'GET' &&
      url.pathname === '/api/recommendations/intermittent-impact'
    ) {
      return route.fulfill({ status: 200, json: IMPACT_EMPTY });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/accuracy/basis') {
      return route.fulfill({ status: 200, json: BASIS_EMPTY });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

test('issue2301 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = {
    counts: { settings: 0 },
    settingsStatus: 200,
  };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/settings', 'admin');

  const tools = page.locator('[data-testid="settings-tools"]');
  const findInput = page.locator('[data-testid="settings-find"]');
  const index = page.locator('[data-testid="settings-index"]');
  const indexButtons = index.locator('.settings-index-link');
  const settingsRows = page.locator('#settings-root .settings-row[data-key]');
  const systemRows = page.locator(
    'article.settings-card[data-scope="system"] .settings-row[data-key]',
  );
  const panelCard = (testid) => page.locator(`[data-testid="${testid}"]`);
  // A hidden panel card must be present and carry the hidden
  // attribute: toBeHidden alone also passes when the card is absent.
  const expectPanelHidden = async (testid) => {
    await expect(panelCard(testid)).toHaveCount(1);
    await expect(panelCard(testid)).toHaveAttribute('hidden', '');
    await expect(panelCard(testid)).toBeHidden();
  };

  // --- the block: first child, empty input, seven index names ------
  await expect.poll(() => api.counts.settings).toBeGreaterThanOrEqual(1);
  await expect(indexButtons).toHaveCount(7);
  await expect(indexButtons).toHaveText(CARD_TITLES);

  const firstChild = await page.evaluate(() => {
    const first = document.getElementById('settings-root').firstElementChild;
    return {
      tag: first.tagName,
      classes: first.className,
      testid: first.getAttribute('data-testid'),
    };
  });
  expect(firstChild).toEqual({
    tag: 'DIV',
    classes: 'settings-tools',
    testid: 'settings-tools',
  });
  await expect(tools).toBeVisible();
  await expect(findInput).toHaveAttribute('id', 'settings-find-input');
  await expect(findInput).toHaveAttribute('type', 'text');
  await expect(findInput).toHaveValue('');
  await expect(page.locator('label[for="settings-find-input"]')).toHaveText('Find a setting');
  await expect(index).toHaveAttribute('aria-label', 'Sections');
  await expect(indexButtons.nth(0)).toHaveAttribute('type', 'button');

  // --- an index click scrolls the card to the view's top -----------
  await expect(indexButtons.nth(2)).toHaveText('ERP code mappings');
  await indexButtons.nth(2).click();
  await expect(
    page.locator('[data-testid="erp-mappings"] .settings-card-title'),
  ).toBeFocused();
  await expect(
    page.locator('[data-testid="erp-mappings"] .settings-card-title'),
  ).toHaveAttribute('tabindex', '-1');
  const topOffset = await page.evaluate(() => {
    const view = document.getElementById('view-settings');
    const card = document.querySelector('[data-testid="erp-mappings"]');
    return Math.abs(card.getBoundingClientRect().top - view.getBoundingClientRect().top);
  });
  expect(topOffset).toBeLessThan(1);

  // --- "  LEAD ": description only, System card only ---------------
  await findInput.fill('  LEAD ');
  await expect(findInput).toHaveValue('  LEAD ');
  await expect(systemRows).toHaveCount(2);
  await expect(settingsRows).toHaveCount(2);
  expect(await systemRows.evaluateAll((rows) => rows.map((row) => row.getAttribute('data-key')))).toEqual(
    LEAD_DESCRIPTION_KEYS,
  );
  await expect(page.locator(`.settings-row[data-key="${KEY_ONLY_LEAD_KEY}"]`)).toHaveCount(0);
  await expect(page.locator('article.settings-card[data-scope="system"]')).toHaveCount(1);
  await expect(page.locator('article.settings-card[data-scope="user"]')).toHaveCount(0);
  for (const testid of PANEL_TESTIDS) {
    await expectPanelHidden(testid);
  }
  await expect(indexButtons).toHaveCount(1);
  await expect(indexButtons).toHaveText(['System']);

  // --- "service", key by key: focus and text stay in the input -----
  await findInput.fill('');
  await expect(settingsRows).toHaveCount(5);
  await findInput.click();
  await page.keyboard.type('service', { delay: 25 });
  await expect(findInput).toHaveValue('service');
  await expect(findInput).toBeFocused();
  await expect(page.locator('article.settings-card[data-scope="system"]')).toHaveCount(0);
  await expect(page.locator('article.settings-card[data-scope="user"]')).toHaveCount(0);
  await expect(panelCard('service-curve')).toHaveCount(1);
  await expect(panelCard('service-curve')).toBeVisible();
  await expect(panelCard('service-curve')).not.toHaveAttribute('hidden');
  for (const testid of PANEL_TESTIDS) {
    if (testid !== 'service-curve') {
      await expectPanelHidden(testid);
    }
  }
  await expect(indexButtons).toHaveCount(1);
  await expect(indexButtons).toHaveText(['Service levels and their cost']);

  // --- "zzqx": no card, no index, the note --------------------------
  await findInput.fill('zzqx');
  await expect(index).toHaveCount(0);
  await expect(page.locator('article.settings-card:not([hidden])')).toHaveCount(0);
  await expect(page.locator('article.settings-card[data-scope]')).toHaveCount(0);
  await expect(page.locator('article.settings-card')).toHaveCount(PANEL_TESTIDS.length);
  for (const testid of PANEL_TESTIDS) {
    await expectPanelHidden(testid);
  }
  const nomatch = page.locator('[data-testid="settings-nomatch"]');
  await expect(nomatch).toBeVisible();
  await expect(nomatch).toHaveText('No setting matches.');
  const nomatchInfo = await nomatch.evaluate((node) => ({
    tag: node.tagName.toLowerCase(),
    classes: node.className,
  }));
  expect(nomatchInfo).toEqual({ tag: 'p', classes: 'settings-nomatch' });

  // --- clearing brings every row and card back ----------------------
  await findInput.fill('');
  await expect(findInput).toHaveValue('');
  await expect(settingsRows).toHaveCount(5);
  await expect(indexButtons).toHaveCount(7);
  await expect(indexButtons).toHaveText(CARD_TITLES);
  for (const testid of PANEL_TESTIDS) {
    await expect(panelCard(testid)).toBeVisible();
  }
  await expect(nomatch).toHaveCount(0);

  // --- a re-read keeps the text and the two rows --------------------
  await findInput.fill('LEAD');
  await expect(systemRows).toHaveCount(2);
  const settingsBeforeReread = api.counts.settings;
  await page.evaluate(() => window.Settings.activate());
  await expect.poll(() => api.counts.settings).toBeGreaterThan(settingsBeforeReread);
  await expect(findInput).toHaveValue('LEAD');
  await expect(systemRows).toHaveCount(2);
  await expect(indexButtons).toHaveText(['System']);

  // --- reset() then activate() empties the input --------------------
  const settingsBeforeReset = api.counts.settings;
  await page.evaluate(() => {
    window.Settings.reset();
    window.Settings.activate();
  });
  await expect.poll(() => api.counts.settings).toBeGreaterThan(settingsBeforeReset);
  await expect(findInput).toHaveValue('');
  await expect(settingsRows).toHaveCount(5);
  await expect(indexButtons).toHaveCount(7);

  // --- 390x844: the block stays inside the view ---------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(indexButtons).toHaveCount(7);
  const narrow = await page.evaluate(() => {
    const view = document.getElementById('view-settings').getBoundingClientRect();
    const toolsRect = document
      .querySelector('[data-testid="settings-tools"]')
      .getBoundingClientRect();
    const inputRect = document
      .querySelector('[data-testid="settings-find"]')
      .getBoundingClientRect();
    const buttons = Array.from(
      document.querySelectorAll('[data-testid="settings-index"] .settings-index-link'),
    ).map((button) => {
      const rect = button.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    });
    return {
      viewLeft: view.left,
      viewRight: view.right,
      toolsLeft: toolsRect.left,
      toolsRight: toolsRect.right,
      inputWidth: inputRect.width,
      buttons,
      scrollWidth: document.documentElement.scrollWidth,
    };
  });
  expect(narrow.buttons).toHaveLength(7);
  expect(narrow.toolsLeft).toBeGreaterThanOrEqual(narrow.viewLeft - 1);
  expect(narrow.toolsRight).toBeLessThanOrEqual(narrow.viewRight + 1);
  for (const button of narrow.buttons) {
    expect(button.left).toBeGreaterThanOrEqual(narrow.viewLeft - 1);
    expect(button.right).toBeLessThanOrEqual(narrow.viewRight + 1);
  }
  expect(narrow.inputWidth).toBeGreaterThanOrEqual(150);
  expect(narrow.scrollWidth).toBeLessThanOrEqual(390);

  // --- a failed read: no block, the error card unchanged ------------
  api.settingsStatus = 500;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('about:blank');
  const settingsBeforeError = api.counts.settings;
  await bootAs(page, '/#/settings', 'admin');
  await expect.poll(() => api.counts.settings).toBeGreaterThan(settingsBeforeError);
  await expect(page.locator('[data-testid="settings-tools"]')).toHaveCount(0);
  await expect(findInput).toHaveCount(0);
  const errorFirstChild = await page.evaluate(() => {
    const first = document.getElementById('settings-root').firstElementChild;
    return { tag: first.tagName, classes: first.className };
  });
  expect(errorFirstChild).toEqual({ tag: 'DIV', classes: 'settings' });
  await expect(
    page.locator('#settings-root > .settings > article.card.settings-card > .settings-card-title'),
  ).toHaveText('Settings');
  const errorBox = page.locator('#settings-root .settings-load-error');
  await expect(errorBox).toHaveAttribute('role', 'alert');
  await expect(errorBox.locator('.settings-load-error-msg')).toHaveText(
    'Couldn\u2019t load the settings: The settings service is unavailable.',
  );
  const retry = errorBox.locator('.settings-retry');
  await expect(retry).toHaveText('Retry');
  await expect(retry).toHaveAttribute('type', 'button');

  expect(pageErrors).toEqual([]);
});
