// Proving spec for AIERP issue #2237 — the Settings view redraws
// through Shared.placeKeeper, every list row carries its own
// data-row, a stored mapping passes the keyboard to its form's
// first field, and a late suggestion answer leaves the focus
// where the user has gone.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE page.route handler registered before
// bootAs: the stand-in stores what it is sent and answers the next
// read from what it stored, keyed by method and URL. Sign-in is
// through bootAs from app/tests/session.js as an admin at 1280x720.
// Every interaction is by the keyboard (Tab, Enter, typing) except
// for the explicit scroll and focus re-establishment of the table
// wraps at 390x844. After each step the test compares the list of
// everything sent with what was meant, and Enter is pressed a
// second time wherever a row has taken the focus.

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

const sentEntry = (method, path, body = null) => ({ method, path, body });

function settingEntry(overrides) {
  return Object.assign(
    {
      key: 'demo.filler',
      scope: 'system',
      type: 'boolean',
      allowed: null,
      default: false,
      description: 'A filler setting.',
      value: false,
      source: 'default',
      editable: true,
      updated_by: null,
      updated_by_name: null,
      updated_at: null,
    },
    overrides,
  );
}

function initialSettings() {
  const entries = [];
  for (let i = 0; i < 8; i += 1) {
    entries.push(
      settingEntry({
        key: 'demo.filler.' + i,
        description: 'Filler setting ' + i + ' with a long description to fill the window.',
      }),
    );
  }
  entries.push(
    settingEntry({
      key: 'demo.switch',
      default: true,
      value: true,
      description: 'The switch in the middle of the list.',
    }),
  );
  for (let i = 0; i < 2; i += 1) {
    entries.push(
      settingEntry({
        key: 'demo.middle.' + i,
        description: 'A middle filler setting ' + i + '.',
      }),
    );
  }
  entries.push(
    settingEntry({
      key: 'demo.number',
      type: 'number',
      default: 10,
      min: 0,
      max: 100,
      value: 10,
      description: 'The number in the middle of the list.',
    }),
  );
  for (let i = 0; i < 2; i += 1) {
    entries.push(
      settingEntry({
        key: 'demo.late.' + i,
        description: 'A late filler setting ' + i + '.',
      }),
    );
  }
  entries.push(
    settingEntry({
      key: 'demo.choice',
      scope: 'user',
      type: 'enum',
      allowed: ['open', 'decided', 'all'],
      default: 'open',
      value: 'open',
      description: 'The choice at the end of the list.',
    }),
  );
  return entries;
}

function curvePoint(level, units, value, holding, delta, current) {
  return {
    level,
    safety_stock_units: units,
    safety_stock_value: value,
    holding_cost: holding,
    holding_cost_delta: delta,
    current,
    expected_fill_rate: 0.97,
  };
}

const CURVE = {
  as_of: '2026-12-01',
  by_class: false,
  service_target: 'fill_rate',
  holding_rate: 0.25,
  classes: [
    {
      abc_class: 'A',
      item_sites: 3,
      fill_rate_item_sites: 3,
      current_level: 0.95,
      points: [
        curvePoint(0.9, 100, 1000, 250, null, false),
        curvePoint(0.95, 110, 1100, 275, 25, true),
        curvePoint(0.995, 130, 1300, 325, 50, false),
      ],
    },
    {
      abc_class: 'B',
      item_sites: 0,
      fill_rate_item_sites: 0,
      current_level: 0.95,
      points: [],
    },
    {
      abc_class: 'C',
      item_sites: 1,
      fill_rate_item_sites: 1,
      current_level: 0.95,
      points: [
        curvePoint(0.9, 10, 100, 25, null, false),
        curvePoint(0.95, 11, 110, 27.5, 2.5, true),
      ],
    },
  ],
};

const REACHED = {
  as_of: '2026-12-01',
  days: 30,
  snapshot_dates: 30,
  unclassified_item_sites: 0,
  classes: [
    {
      abc_class: 'A',
      item_sites: 3,
      item_site_days: 90,
      days_in_stock: 85,
      share_in_stock: 0.9444444444444444,
      level: 0.95,
    },
    {
      abc_class: 'B',
      item_sites: 0,
      item_site_days: 0,
      days_in_stock: 0,
      share_in_stock: null,
      level: null,
    },
    {
      abc_class: 'C',
      item_sites: 1,
      item_site_days: 30,
      days_in_stock: 29,
      share_in_stock: 0.9666666666666667,
      level: 0.95,
    },
  ],
};

function suggestionPayload(targetFraction) {
  return {
    as_of: '2026-12-01',
    service_target: 'fill_rate',
    holding_rate: 0.25,
    target_fill_rate: targetFraction,
    current: {
      levels: { A: 0.95, B: 0.95, C: 0.95 },
      expected_fill_rate: 0.972,
      holding_cost: 723160.41,
    },
    highest: {
      levels: { A: 0.995, B: 0.995, C: 0.995 },
      expected_fill_rate: 0.9979,
      holding_cost: 1132464.15,
    },
    suggested: {
      levels: { A: 0.95, B: 0.92, C: 0.97 },
      expected_fill_rate: 0.9703,
      holding_cost: 710358.35,
    },
    holding_cost_delta: -12802.06,
  };
}

const BASIS = {
  compared_buckets: 3,
  history_wape: 0.25,
  forecast_wape: 0.31,
  value_added: -0.06,
  item_sites: [
    {
      item_code: 'ITEM-1',
      site_code: 'SITE-A',
      compared_buckets: 3,
      history_wape: 0.25,
      forecast_wape: 0.31,
      value_added: -0.06,
    },
    {
      item_code: 'ITEM-2',
      site_code: 'SITE-B',
      compared_buckets: 3,
      history_wape: 0.2,
      forecast_wape: 0.22,
      value_added: -0.02,
    },
  ],
};

test('issue2237 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1280, height: 720 });

  const state = {
    settings: initialSettings(),
    mappings: [
      {
        id: 1,
        kind: 'item',
        source_code: 'SRC-A',
        target_code: 'TGT-A',
        target_system: 'odoo',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 2,
        kind: 'site',
        source_code: 'SRC-S1',
        target_code: 'TGT-S1',
        target_system: 'odoo',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 3,
        kind: 'vendor',
        source_code: 'SRC-V1',
        target_code: 'TGT-V1',
        target_system: 'odoo',
        updated_at: '2026-12-01T00:00:00Z',
      },
    ],
    nextMappingId: 10,
    suggestions: [
      {
        source_code: 'SRC-1',
        target_code: 'TGT-1',
        matched_on: 'code',
        ambiguous: false,
        source_description: 'First source',
        target_description: 'First target',
      },
      {
        source_code: 'SRC-2',
        target_code: 'TGT-2A',
        matched_on: 'description',
        ambiguous: true,
        source_description: 'Second source',
        target_description: 'Second target A',
      },
      {
        source_code: 'SRC-2',
        target_code: 'TGT-2B',
        matched_on: 'code',
        ambiguous: true,
        source_description: 'Second source',
        target_description: 'Second target B',
      },
      {
        source_code: 'SRC-3',
        target_code: 'TGT-3',
        matched_on: 'code',
        ambiguous: false,
        source_description: 'Third source',
        target_description: 'Third target',
      },
    ],
    budgets: [
      { month: '2026-01', amount: 1000, updated_at: '2026-01-15T00:00:00Z', updated_by: 'ca-admin' },
      { month: '2026-02', amount: 2000, updated_at: '2026-02-15T00:00:00Z', updated_by: 'ca-admin' },
    ],
    proposals: {
      margin: 0.1,
      months: [
        { month: '2026-01', proposed_budget: 1100, total_spend: 1000 },
        { month: '2026-02', proposed_budget: 2200, total_spend: 2000 },
        { month: '2026-03', proposed_budget: 3300, total_spend: 3000 },
      ],
      record: { saved: 0, with_proposal: 0, taken: 0, below: 0, above: 0 },
    },
    impact: [
      {
        item_code: 'ITEM-X',
        site_code: 'SITE-A',
        demand_class: 'intermittent',
        unit_cost: 100,
        current_reorder_point: 10,
        empirical_reorder_point_units: 20,
        reorder_point_units_delta: 10,
        dollar_delta: 300,
        adopted: false,
      },
      {
        item_code: 'ITEM-X',
        site_code: 'SITE-B',
        demand_class: 'intermittent',
        unit_cost: 100,
        current_reorder_point: 10,
        empirical_reorder_point_units: 20,
        reorder_point_units_delta: 10,
        dollar_delta: 200,
        adopted: false,
      },
      {
        item_code: 'ITEM-Y',
        site_code: 'SITE-A',
        demand_class: 'lumpy',
        unit_cost: 50,
        current_reorder_point: 5,
        empirical_reorder_point_units: 15,
        reorder_point_units_delta: 10,
        dollar_delta: 100,
        adopted: false,
      },
    ],
  };
  const ctrl = {
    failNextMappingPut: 0,
    failNextImpactPut: 0,
    holdImpact: false,
    heldImpact: [],
    holdSuggestions: false,
    heldSuggestions: [],
    holdSuggestion: false,
    heldSuggestion: [],
  };
  const sent = [];
  const clone = (value) => JSON.parse(JSON.stringify(value));

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    let body = null;
    if (request.method() === 'PUT' || request.method() === 'POST') {
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = null;
      }
    }
    sent.push(sentEntry(request.method(), path + url.search, body));

    if (request.method() === 'GET' && path === '/api/feed/status') {
      const now = new Date().toISOString();
      return route.fulfill({
        status: 200,
        json: { synced_at: now, oldest_synced_at: now, data_through: '2026-12-01' },
      });
    }
    if (request.method() === 'GET' && path === '/api/settings') {
      return route.fulfill({ status: 200, json: clone(state.settings) });
    }
    const settingMatch = /^\/api\/settings\/([^/]+)$/.exec(path);
    if (settingMatch) {
      const key = decodeURIComponent(settingMatch[1]);
      const entry = state.settings.find((item) => item.key === key);
      if (!entry) {
        return route.fulfill({ status: 404, json: { detail: 'Unknown setting: ' + key } });
      }
      if (request.method() === 'PUT') {
        entry.value = body ? body.value : entry.value;
        entry.source = entry.scope;
        entry.updated_by = 'ca-admin';
        entry.updated_by_name = 'ca-admin';
        entry.updated_at = '2026-12-22T00:00:00Z';
        return route.fulfill({ status: 200, json: clone(entry) });
      }
      if (request.method() === 'DELETE') {
        entry.value = entry.default;
        entry.source = 'default';
        entry.updated_by = null;
        entry.updated_by_name = null;
        entry.updated_at = null;
        return route.fulfill({ status: 200, json: clone(entry) });
      }
      return route.fulfill({ status: 404, json: { detail: 'not mocked' } });
    }
    if (request.method() === 'GET' && path === '/api/erp-mappings') {
      return route.fulfill({ status: 200, json: clone(state.mappings) });
    }
    if (request.method() === 'GET' && path === '/api/erp-mappings/suggestions') {
      if (ctrl.holdSuggestions) {
        ctrl.heldSuggestions.push(route);
        return;
      }
      return route.fulfill({ status: 200, json: clone(state.suggestions) });
    }
    if (request.method() === 'PUT' && path === '/api/erp-mappings') {
      if (ctrl.failNextMappingPut > 0) {
        ctrl.failNextMappingPut -= 1;
        return route.fulfill({ status: 422, json: { detail: 'The mapping was refused.' } });
      }
      const existing = state.mappings.find(
        (item) => item.kind === body.kind && item.source_code === body.source_code,
      );
      let stored;
      if (existing) {
        existing.target_code = body.target_code;
        existing.target_system = body.target_system;
        stored = existing;
      } else {
        stored = {
          id: state.nextMappingId,
          kind: body.kind,
          source_code: body.source_code,
          target_code: body.target_code,
          target_system: body.target_system,
          updated_at: '2026-12-22T00:00:00Z',
        };
        state.nextMappingId += 1;
        state.mappings.push(stored);
      }
      state.suggestions = state.suggestions.filter(
        (item) =>
          !(item.source_code === body.source_code && item.target_code === body.target_code),
      );
      return route.fulfill({ status: 200, json: clone(stored) });
    }
    const mappingMatch = /^\/api\/erp-mappings\/([^/]+)$/.exec(path);
    if (mappingMatch && request.method() === 'DELETE') {
      const id = decodeURIComponent(mappingMatch[1]);
      state.mappings = state.mappings.filter((item) => String(item.id) !== id);
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    if (request.method() === 'GET' && path === '/api/purchase-budgets') {
      return route.fulfill({ status: 200, json: clone(state.budgets) });
    }
    if (request.method() === 'GET' && path === '/api/purchase-budgets/proposals') {
      return route.fulfill({ status: 200, json: clone(state.proposals) });
    }
    const budgetMatch = /^\/api\/purchase-budgets\/([^/]+)$/.exec(path);
    if (budgetMatch) {
      const month = decodeURIComponent(budgetMatch[1]);
      if (request.method() === 'PUT') {
        let row = state.budgets.find((item) => item.month === month);
        if (!row) {
          row = { month, amount: body.amount, updated_at: '2026-12-22T00:00:00Z', updated_by: 'ca-admin' };
          state.budgets.push(row);
        } else {
          row.amount = body.amount;
        }
        return route.fulfill({ status: 200, json: clone(row) });
      }
      if (request.method() === 'DELETE') {
        state.budgets = state.budgets.filter((item) => item.month !== month);
        return route.fulfill({ status: 200, json: { ok: true } });
      }
    }
    if (request.method() === 'GET' && path === '/api/recommendations/intermittent-impact') {
      if (ctrl.holdImpact) {
        ctrl.heldImpact.push(route);
        return;
      }
      return route.fulfill({
        status: 200,
        json: {
          summary: {
            item_sites: state.impact.length,
            current_value: 1000,
            empirical_value: 1600,
            dollar_delta: 600,
            item_sites_without_unit_cost: 0,
            switch_on: true,
          },
          item_sites: clone(state.impact),
        },
      });
    }
    if (request.method() === 'PUT' && path === '/api/empirical-adoptions') {
      if (ctrl.failNextImpactPut > 0) {
        ctrl.failNextImpactPut -= 1;
        return route.fulfill({ status: 422, json: { detail: 'The adoption was refused.' } });
      }
      const row = state.impact.find(
        (item) => item.item_code === body.item_code && item.site_code === body.site_code,
      );
      if (row) row.adopted = true;
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    if (request.method() === 'DELETE' && path === '/api/empirical-adoptions') {
      const row = state.impact.find(
        (item) =>
          item.item_code === url.searchParams.get('item_code') &&
          item.site_code === url.searchParams.get('site_code'),
      );
      if (row) row.adopted = false;
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    if (request.method() === 'GET' && path === '/api/service-levels/curve') {
      return route.fulfill({ status: 200, json: clone(CURVE) });
    }
    if (request.method() === 'GET' && path === '/api/service-levels/reached') {
      return route.fulfill({ status: 200, json: clone(REACHED) });
    }
    if (request.method() === 'GET' && path === '/api/service-levels/suggestion') {
      const target = Number(url.searchParams.get('target_fill_rate'));
      if (ctrl.holdSuggestion) {
        ctrl.heldSuggestion.push({ route, target });
        return;
      }
      return route.fulfill({ status: 200, json: suggestionPayload(target) });
    }
    if (request.method() === 'GET' && path === '/api/forecast/accuracy/basis') {
      return route.fulfill({ status: 200, json: clone(BASIS) });
    }
    return route.fulfill({ status: 404, json: { detail: 'not mocked' } });
  });

  await bootAs(page, '/#/settings', 'admin');

  const switchLocator = () => page.locator('[data-row="setting demo.switch"] .settings-switch');
  const numberInput = () => page.locator('[data-row="setting demo.number"] .settings-number-input');
  const numberSave = () => page.locator('[data-row="setting demo.number"] .settings-number-save');
  const choiceLocator = () =>
    page.locator('[data-row="setting demo.choice"] .settings-choice[data-value="decided"]');
  const mappingSource = () => page.locator('#erp-mapping-source');
  const mappingTarget = () => page.locator('#erp-mapping-target');
  const mappingSave = () => page.locator('#erp-mapping-save');
  const suggestTarget = () => page.locator('#service-curve-suggest-target');
  const suggestGo = () => page.locator('#service-curve-suggest-go');

  async function tabTo(selector) {
    for (let i = 0; i < 300; i += 1) {
      await page.keyboard.press('Tab');
      const reached = await page.evaluate((sel) => {
        const el = document.activeElement;
        return !!el && typeof el.matches === 'function' && el.matches(sel);
      }, selector);
      if (reached) return;
    }
    throw new Error('Tab did not reach ' + selector);
  }
  async function expectFocused(selector) {
    await expect(page.locator(selector)).toBeFocused();
  }
  async function expectRowFocused(dataRow) {
    await expect(page.locator('[data-row="' + dataRow + '"]')).toBeFocused();
  }
  async function expectSent(expected) {
    await expect.poll(() => sent.slice(), { timeout: 5000 }).toEqual(expected);
  }
  function viewScrollTop() {
    return page.evaluate(() => {
      const view = document.querySelector('#view-settings');
      return view ? view.scrollTop : null;
    });
  }

  await expect(switchLocator()).toBeVisible();
  await expect(page.locator('[data-testid="erp-mapping-row"]')).toHaveCount(3);
  await expect(page.locator('[data-testid="erp-suggestion-row"]')).toHaveCount(4);
  await expect(
    page.locator(
      '[data-testid="purchase-budgets"] [data-testid="purchase-budget-row"], [data-testid="purchase-budgets"] [data-testid="purchase-budget-proposal"]',
    ),
  ).toHaveCount(5);
  await expect(page.locator('[data-testid="intermittent-impact-table"] tbody tr')).toHaveCount(3);
  await expect(page.locator('.service-curve-table-wrap')).toHaveCount(2);
  await expect(page.locator('[data-testid="demand-basis-table"] tbody tr')).toHaveCount(2);

  const expected = [
    sentEntry('GET', '/api/settings'),
    sentEntry('GET', '/api/erp-mappings/suggestions'),
    sentEntry('GET', '/api/erp-mappings'),
    sentEntry('GET', '/api/purchase-budgets/proposals'),
    sentEntry('GET', '/api/purchase-budgets'),
    sentEntry('GET', '/api/recommendations/intermittent-impact'),
    sentEntry('GET', '/api/service-levels/curve'),
    sentEntry('GET', '/api/service-levels/reached'),
    sentEntry('GET', '/api/forecast/accuracy/basis?bucket_index=1'),
    sentEntry('GET', '/api/feed/status'),
  ];
  await expectSent(expected);

  // The names: every row of these lists has a data-row, and no two
  // have the same.
  const rowNames = await page.evaluate(() => {
    const groups = [
      document.querySelectorAll('.settings .settings-row[data-key]'),
      document.querySelectorAll('[data-testid="erp-mapping-row"]'),
      document.querySelectorAll('[data-testid="erp-suggestion-row"]'),
      document.querySelectorAll(
        '[data-testid="purchase-budgets"] [data-testid="purchase-budget-row"], [data-testid="purchase-budgets"] [data-testid="purchase-budget-proposal"]',
      ),
      document.querySelectorAll('[data-testid="intermittent-impact-table"] tbody tr'),
    ];
    const names = [];
    for (const group of groups) {
      for (const row of group) names.push(row.getAttribute('data-row'));
    }
    return names;
  });
  expect(rowNames.length).toBeGreaterThan(0);
  expect(rowNames.every((name) => typeof name === 'string' && name !== '')).toBe(true);
  expect(new Set(rowNames).size).toBe(rowNames.length);

  // Settings: the switch keeps the focus and the view keeps its
  // scroll after its change is stored.
  const viewFits = await page.evaluate(() => {
    const view = document.querySelector('#view-settings');
    return view.scrollHeight > view.clientHeight;
  });
  expect(viewFits).toBe(true);
  await tabTo('[data-row="setting demo.switch"] .settings-switch');
  await page.evaluate(() => {
    document.querySelector('#view-settings').scrollTop = 250;
  });
  await expect.poll(viewScrollTop).toBe(250);
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.switch', { value: false }));
  await expect(switchLocator()).toHaveAttribute('aria-checked', 'false');
  await expectFocused('[data-row="setting demo.switch"] .settings-switch');
  await expect.poll(viewScrollTop).toBe(250);
  await expectSent(expected);

  // Reset to default: the row takes the focus, a second Enter sends
  // nothing, and the next Tab leads to the switch at its default.
  await tabTo('[data-row="setting demo.switch"] [data-testid="settings-reset"]');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('DELETE', '/api/settings/demo.switch'));
  await expect(switchLocator()).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-row="setting demo.switch"] [data-testid="settings-reset"]')).toHaveCount(0);
  await expectRowFocused('setting demo.switch');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expect(sent.slice()).toEqual(expected);
  await page.keyboard.press('Tab');
  await expectFocused('[data-row="setting demo.switch"] .settings-switch');
  await expect(switchLocator()).toHaveAttribute('aria-checked', 'true');

  // Enter in the number's field: the field keeps the focus and a
  // digit typed on stands at the end of the number.
  await tabTo('[data-row="setting demo.number"] .settings-number-input');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('4');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.number', { value: 4 }));
  await expect(numberInput()).toHaveValue('4');
  await expectFocused('[data-row="setting demo.number"] .settings-number-input');
  await expectSent(expected);
  await page.keyboard.type('2');
  await expect(numberInput()).toHaveValue('42');
  await tabTo('[data-row="setting demo.number"] .settings-number-save');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.number', { value: 42 }));
  await expect(numberInput()).toHaveValue('42');
  await expectFocused('[data-row="setting demo.number"] .settings-number-save');
  await expectSent(expected);

  // The choice keeps the focus again after its change is stored.
  await tabTo('[data-row="setting demo.choice"] .settings-choice[data-value="decided"]');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.choice', { value: 'decided' }));
  await expect(choiceLocator()).toHaveAttribute('aria-pressed', 'true');
  await expectFocused('[data-row="setting demo.choice"] .settings-choice[data-value="decided"]');
  await expectSent(expected);

  // Mappings: a refused save leaves the focus on Save; a stored one
  // puts it into the empty first field.
  const mappingBody = {
    kind: 'item',
    target_system: 'odoo',
    source_code: 'SRC-NEW',
    target_code: 'TGT-NEW',
  };
  await tabTo('#erp-mapping-source');
  await page.keyboard.type('SRC-NEW');
  await tabTo('#erp-mapping-target');
  await page.keyboard.type('TGT-NEW');
  await tabTo('#erp-mapping-save');
  ctrl.failNextMappingPut = 1;
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/erp-mappings', mappingBody));
  await expect(page.locator('[data-testid="erp-mappings"] .settings-row-error')).toHaveText(
    'The mapping was refused.',
  );
  await expectFocused('#erp-mapping-save');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/erp-mappings', mappingBody));
  await expect(mappingSource()).toHaveValue('');
  await expect(mappingTarget()).toHaveValue('');
  await expect(mappingSave()).toBeDisabled();
  await expectFocused('#erp-mapping-source');
  await expect(page.locator('[data-testid="erp-mapping-row"]')).toHaveCount(4);
  await expectSent(expected);

  // After Delete the next mapping's row has the focus.
  await tabTo('[data-row="mapping 1"] .erp-mapping-delete');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('DELETE', '/api/erp-mappings/1'));
  await expect(page.locator('[data-row="mapping 1"]')).toHaveCount(0);
  await expectRowFocused('mapping 2');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expect(sent.slice()).toEqual(expected);

  // A refused match, the second of the two for one code, leaves the
  // focus on its own Confirm match.
  const confirmBody = {
    kind: 'item',
    target_system: 'odoo',
    source_code: 'SRC-2',
    target_code: 'TGT-2B',
  };
  await tabTo('[data-row="suggestion SRC-2 TGT-2B"] .erp-suggestion-confirm');
  ctrl.failNextMappingPut = 1;
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/erp-mappings', confirmBody));
  await expect(
    page.locator('[data-testid="erp-suggestions"] .erp-suggestions-confirm-error'),
  ).toHaveText('The mapping was refused.');
  await expectFocused('[data-row="suggestion SRC-2 TGT-2B"] .erp-suggestion-confirm');
  await expectSent(expected);

  // Once it is stored, both lists are read again: while the answer
  // with the matches is held back, nothing has the focus, and then
  // the row now in the match's place has it.
  ctrl.holdSuggestions = true;
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('PUT', '/api/erp-mappings', confirmBody),
    sentEntry('GET', '/api/erp-mappings/suggestions'),
    sentEntry('GET', '/api/erp-mappings'),
  );
  await expect(page.locator('[data-testid="erp-mapping-row"]')).toHaveCount(4);
  await expect.poll(() =>
    page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  await expectSent(expected);
  ctrl.holdSuggestions = false;
  const heldSuggestions = ctrl.heldSuggestions.shift();
  await heldSuggestions.fulfill({ status: 200, json: clone(state.suggestions) });
  await expect(page.locator('[data-testid="erp-suggestion-row"]')).toHaveCount(3);
  await expectRowFocused('suggestion SRC-3 TGT-3');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expect(sent.slice()).toEqual(expected);

  // Budgets: Use and Save keep the focus.
  await tabTo('[data-row="proposal 2026-02"] .purchase-budget-use');
  await page.keyboard.press('Enter');
  await expectFocused('[data-row="proposal 2026-02"] .purchase-budget-use');
  await expect(page.locator('#purchase-budget-month')).toHaveValue('2026-02');
  await expect(page.locator('#purchase-budget-amount')).toHaveValue('2200');
  expect(sent.slice()).toEqual(expected);
  await tabTo('#purchase-budget-save');
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('PUT', '/api/purchase-budgets/2026-02', { amount: 2200 }),
    sentEntry('GET', '/api/purchase-budgets/proposals'),
    sentEntry('GET', '/api/purchase-budgets'),
  );
  await expect(
    page.locator('[data-row="budget 2026-02"] .purchase-budget-amount'),
  ).toHaveText('$2,200');
  await expectFocused('#purchase-budget-save');
  await expectSent(expected);

  // After Delete the next stored budget has the focus, not the
  // proposal for the month that is gone.
  await tabTo('[data-row="budget 2026-01"] .purchase-budget-delete');
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('DELETE', '/api/purchase-budgets/2026-01'),
    sentEntry('GET', '/api/purchase-budgets/proposals'),
    sentEntry('GET', '/api/purchase-budgets'),
  );
  await expect(page.locator('[data-row="budget 2026-01"]')).toHaveCount(0);
  await expectRowFocused('budget 2026-02');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expect(sent.slice()).toEqual(expected);

  // Empirical reorder points: after Adopt the row has the focus,
  // the one at the second site.
  await tabTo('[data-row="impact ITEM-X SITE-B"] .ii-adopt');
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('PUT', '/api/empirical-adoptions', { item_code: 'ITEM-X', site_code: 'SITE-B' }),
    sentEntry('GET', '/api/recommendations/intermittent-impact'),
  );
  await expect(
    page.locator('[data-row="impact ITEM-X SITE-B"] .intermittent-impact-adopted'),
  ).toHaveText('Yes');
  await expectRowFocused('impact ITEM-X SITE-B');
  await expectSent(expected);
  await page.keyboard.press('Enter');
  expect(sent.slice()).toEqual(expected);

  // A refused Adopt leaves its message, and a reload of the card
  // drops it: leaving Settings and coming back re-reads the card,
  // and the fresh read shows no stale save error.
  await tabTo('[data-row="impact ITEM-X SITE-A"] .ii-adopt');
  ctrl.failNextImpactPut = 1;
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('PUT', '/api/empirical-adoptions', { item_code: 'ITEM-X', site_code: 'SITE-A' }),
  );
  await expect(page.locator('[data-testid="intermittent-impact-msg"]')).toHaveText(
    'Could not save: The adoption was refused.',
  );
  await expectFocused('[data-row="impact ITEM-X SITE-A"] .ii-adopt');
  await expectSent(expected);
  await tabTo('.nav-btn[data-view="guidance"]');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('GET', '/api/guidance'));
  await expectSent(expected);
  await tabTo('.nav-btn[data-view="settings"]');
  ctrl.holdImpact = true;
  await page.keyboard.press('Enter');
  expected.push(
    sentEntry('GET', '/api/settings'),
    sentEntry('GET', '/api/erp-mappings/suggestions'),
    sentEntry('GET', '/api/erp-mappings'),
    sentEntry('GET', '/api/purchase-budgets/proposals'),
    sentEntry('GET', '/api/purchase-budgets'),
    sentEntry('GET', '/api/recommendations/intermittent-impact'),
    sentEntry('GET', '/api/service-levels/curve'),
    sentEntry('GET', '/api/service-levels/reached'),
    sentEntry('GET', '/api/forecast/accuracy/basis?bucket_index=1'),
  );
  await expectSent(expected);
  await expect.poll(() => ctrl.heldImpact.length).toBe(1);
  ctrl.holdImpact = false;
  const heldImpact = ctrl.heldImpact.shift();
  await heldImpact.fulfill({
    status: 200,
    json: {
      summary: {
        item_sites: state.impact.length,
        current_value: 1000,
        empirical_value: 1600,
        dollar_delta: 600,
        item_sites_without_unit_cost: 0,
        switch_on: true,
      },
      item_sites: clone(state.impact),
    },
  });
  await expect(page.locator('[data-testid="intermittent-impact-table"] tbody tr')).toHaveCount(3);
  await expect(page.locator('[data-testid="intermittent-impact-msg"]')).toHaveCount(0);
  await expectSent(expected);

  // The levels to suggest: the field keeps the keyboard when the
  // answer arrives, and a late answer leaves the focus where the
  // user has gone to the button.
  await tabTo('#service-curve-suggest-target');
  await page.keyboard.type('97');
  ctrl.holdSuggestion = true;
  await page.keyboard.press('Enter');
  expected.push(sentEntry('GET', '/api/service-levels/suggestion?target_fill_rate=0.97'));
  await expectSent(expected);
  ctrl.holdSuggestion = false;
  const firstHeld = ctrl.heldSuggestion.shift();
  await firstHeld.route.fulfill({ status: 200, json: suggestionPayload(firstHeld.target) });
  await expect(page.locator('[data-testid="service-curve-suggest-result"]')).toBeVisible();
  await expectFocused('#service-curve-suggest-target');
  await expectSent(expected);

  ctrl.holdSuggestion = true;
  await page.keyboard.press('Enter');
  expected.push(sentEntry('GET', '/api/service-levels/suggestion?target_fill_rate=0.97'));
  await expectSent(expected);
  await tabTo('#service-curve-suggest-go');
  await expectFocused('#service-curve-suggest-go');
  ctrl.holdSuggestion = false;
  const secondHeld = ctrl.heldSuggestion.shift();
  await secondHeld.route.fulfill({ status: 200, json: suggestionPayload(secondHeld.target) });
  await expect(page.locator('[data-testid="service-curve-suggest-result"]')).toBeVisible();
  await expectFocused('#service-curve-suggest-go');
  await expectSent(expected);

  // The tables at 390x844 stand 40 px across, and still do after a
  // switch: scroll and focus are re-established for each named
  // wrap, then the switch is toggled without reloading the page.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.intermittent-impact-table-wrap')).toHaveCount(1);
  await expect(page.locator('.service-curve-table-wrap')).toHaveCount(2);
  await expect(page.locator('.demand-basis-table-wrap')).toHaveCount(1);
  const wrapSelectors = [
    '.intermittent-impact-table-wrap',
    '.service-curve-table-wrap',
    '.demand-basis-table-wrap',
  ];
  async function reestablishWraps() {
    await page.evaluate((selectors) => {
      for (const selector of selectors) {
        for (const wrap of document.querySelectorAll(selector)) {
          wrap.scrollLeft = 40;
          const row = wrap.querySelector('tr');
          if (row) {
            row.setAttribute('tabindex', '-1');
            row.focus({ preventScroll: true });
          }
        }
      }
    }, wrapSelectors);
  }
  async function wrapScrollLefts() {
    return page.evaluate((selectors) => {
      const values = [];
      for (const selector of selectors) {
        for (const wrap of document.querySelectorAll(selector)) {
          values.push(wrap.scrollLeft);
        }
      }
      return values;
    }, wrapSelectors);
  }
  await reestablishWraps();
  await tabTo('[data-row="setting demo.switch"] .settings-switch');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.switch', { value: false }));
  await expect(switchLocator()).toHaveAttribute('aria-checked', 'false');
  await expectFocused('[data-row="setting demo.switch"] .settings-switch');
  await expect.poll(wrapScrollLefts).toEqual([40, 40, 40, 40]);
  await expectSent(expected);
  await reestablishWraps();
  await tabTo('[data-row="setting demo.switch"] .settings-switch');
  await page.keyboard.press('Enter');
  expected.push(sentEntry('PUT', '/api/settings/demo.switch', { value: true }));
  await expect(switchLocator()).toHaveAttribute('aria-checked', 'true');
  await expectFocused('[data-row="setting demo.switch"] .settings-switch');
  await expect.poll(wrapScrollLefts).toEqual([40, 40, 40, 40]);
  await expectSent(expected);

  expect(pageErrors).toEqual([]);
});
