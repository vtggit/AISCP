// Proving spec for AIERP issue #2323 — the figure columns of the
// Value by class, Across ERPs and Demand signals tables align to
// the right, in the figures font, while the word columns stay at
// the left.
//
// Every /api/* call is mocked with page.route, registered before
// bootAs's auth routes, and sign-in goes through bootAs in
// app/tests/session.js. Anything not named answers 404. The test
// is TOP-LEVEL and its title is the full proof name
// ("issue2323 freeform").

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

const AS_OF = '2026-11-01';

function forecastRow(itemCode, siteCode) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    as_of: AS_OF,
    demand_class: 'lumpy',
    method: 'mean',
    params: {},
    history_buckets: 12,
    total_forecast: 36,
    total_effective_forecast: 36,
    overridden_buckets: 0,
    forecast: [
      { bucket_start: '2026-11-01', bucket_end: '2026-11-30', quantity: 20, override_days: 0 },
      { bucket_start: '2026-12-01', bucket_end: '2026-12-31', quantity: 16, override_days: 0 },
    ],
    backtest: { mae: 2, baseline_mae: 2, wape: 0.1, bias: 0 },
    arithmetic: 'mean',
    history: [],
    correction: null,
  };
}

const FORECAST_ROWS = [forecastRow('A', 'S1'), forecastRow('B', 'S2')];

const ABC = {
  total_annual_value: 1000,
  counts: { A: 2, B: 3, C: 1, unclassified: 1 },
  rows: [
    { abc_class: 'A', annual_value: 500 },
    { abc_class: 'A', annual_value: 100 },
    { abc_class: 'B', annual_value: 300 },
    { abc_class: 'C', annual_value: 100 },
  ],
};

function acrossSite(siteCode, onHand, dailyDemand, daysOfCover, reorderPoint, suggested, excessUnits) {
  return {
    site_code: siteCode,
    on_hand_units: onHand,
    daily_demand: dailyDemand,
    days_of_cover: daysOfCover,
    reorder_point_units: reorderPoint,
    suggested_order_quantity: suggested,
    stockout_category: null,
    excess_units: excessUnits,
  };
}

const ACROSS = {
  rows: [
    {
      description: 'Widget',
      opportunity: false,
      short_side: null,
      excess_side: null,
      sides: [
        {
          source_system: 'acumatica',
          item_code: 'WIDGET-1',
          on_hand_units: 363,
          sites: [
            acrossSite('WHOLESALE', 245, 12.4, 19.8, 339, 0, 60),
            acrossSite('RETAIL', 118, 12.4, 9.5, 160, 250, 0),
          ],
        },
        {
          source_system: 'odoo',
          item_code: 'WIDGET-2',
          on_hand_units: 652,
          sites: [
            acrossSite('MAIN', 65, 20.0, 3.3, 90, 120, 0),
            acrossSite('EAST', 587, 20.0, 29.4, 339, 0, 0),
          ],
        },
      ],
    },
  ],
};

const SIGNALS = [
  {
    id: 1, kind: 'promotion', item_code: 'A', site_code: 'S1',
    start_date: '2026-10-01', end_date: '2026-11-01',
    quantity: 10, reason: 'First signal', created_by_name: 'planner1',
  },
  {
    id: 2, kind: 'deal', item_code: 'A', site_code: 'S1',
    start_date: '2026-11-01', end_date: '2026-12-01',
    quantity: 25, reason: 'Second signal', created_by_name: 'planner1',
  },
];

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const ok = (json) => route.fulfill({ status: 200, json });
    if (request.method() === 'GET' && url.pathname === '/api/abc') {
      return ok(ABC);
    }
    if (request.method() === 'GET' && url.pathname === '/api/cross-erp/items') {
      return ok(ACROSS);
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast') {
      return ok(FORECAST_ROWS);
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/by-key') {
      const row = FORECAST_ROWS.find(
        (candidate) =>
          candidate.item_code === url.searchParams.get('item_code') &&
          candidate.site_code === url.searchParams.get('site_code'),
      );
      return row
        ? ok(row)
        : route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (request.method() === 'GET' && url.pathname === '/api/demand-signals') {
      const isFirst =
        url.searchParams.get('item_code') === 'A' &&
        url.searchParams.get('site_code') === 'S1';
      return ok(isFirst ? SIGNALS : []);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

async function go(page, view) {
  await page.click('.nav-btn[data-view="' + view + '"]');
  await expect(page.locator('#view-' + view + '.is-active')).toBeVisible();
}

function normalizeFontFamily(value) {
  return String(value || '')
    .replace(/['"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// One column of one table, by the head's text: the head's computed
// text-align, and every body cell under it — its text-align and
// font family — beside the --font-figures value the page carries.
async function column(page, tableSelector, header, tableIndex) {
  return page.evaluate(
    ([selector, heading, index]) => {
      const tables = Array.from(document.querySelectorAll(selector));
      const table = tables[index || 0];
      if (!table) {
        return null;
      }
      const heads = Array.from(table.querySelectorAll('thead th'));
      const position = heads.findIndex((th) => th.textContent.trim() === heading);
      if (position === -1) {
        return null;
      }
      const cells = Array.from(table.querySelectorAll('tbody tr')).map((row) => {
        const cell = row.children[position];
        if (!cell) {
          return null;
        }
        const style = getComputedStyle(cell);
        return { text: cell.textContent.trim(), textAlign: style.textAlign, fontFamily: style.fontFamily };
      });
      return {
        headerTextAlign: getComputedStyle(heads[position]).textAlign,
        cells,
        figuresFont: getComputedStyle(document.documentElement).getPropertyValue('--font-figures').trim(),
      };
    },
    [tableSelector, header, tableIndex || 0],
  );
}

async function expectFigureColumn(page, tableSelector, header, tableIndex) {
  const result = await column(page, tableSelector, header, tableIndex);
  expect(result, header + ' column in ' + tableSelector).not.toBeNull();
  expect(result.headerTextAlign, header + ' head').toBe('right');
  expect(result.cells.length, header + ' cells').toBeGreaterThan(0);
  for (const cell of result.cells) {
    expect(cell, header + ' cell ' + cell.text).not.toBeNull();
    expect(cell.textAlign, header + ' cell ' + cell.text).toBe('right');
    expect(
      normalizeFontFamily(cell.fontFamily),
      header + ' cell ' + cell.text + ' font',
    ).toBe(normalizeFontFamily(result.figuresFont));
  }
  return result;
}

async function expectTextColumn(page, tableSelector, header, tableIndex) {
  const result = await column(page, tableSelector, header, tableIndex);
  expect(result, header + ' column in ' + tableSelector).not.toBeNull();
  expect(result.headerTextAlign, header + ' head').toBe('left');
  expect(result.cells.length, header + ' cells').toBeGreaterThan(0);
  for (const cell of result.cells) {
    expect(cell, header + ' cell ' + cell.text).not.toBeNull();
    expect(cell.textAlign, header + ' cell ' + cell.text).not.toBe('right');
  }
  return result;
}

async function expectHeadAlign(page, tableSelector, header, expected, tableIndex) {
  const result = await column(page, tableSelector, header, tableIndex);
  expect(result, header + ' head in ' + tableSelector).not.toBeNull();
  expect(result.headerTextAlign, header + ' head').toBe(expected);
}

test('issue2323 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // Overview: the Value by class table, one row per class.
  await expect(page.locator('.ov-abc-table')).toBeVisible();
  await expect(page.locator('.ov-abc-table tbody tr')).toHaveCount(3);
  for (const header of ['Item-sites', 'Annual value', 'Share']) {
    await expectFigureColumn(page, '.ov-abc-table', header);
  }
  const classColumn = await expectTextColumn(page, '.ov-abc-table', 'Class');
  expect(classColumn.cells.map((cell) => cell.text)).toEqual(['A', 'B', 'C']);

  // Across ERPs: one item on two ERPs, two sites on each side.
  await go(page, 'across');
  await expect(page.locator('.across-table')).toHaveCount(2);
  await expect(page.locator('.across-state.is-excess')).toHaveCount(1);
  await expect(page.locator('.across-state.is-excess')).toHaveText('Excess 60 units');
  for (let tableIndex = 0; tableIndex < 2; tableIndex += 1) {
    for (const header of ['On hand', 'Daily demand', 'Days of cover', 'Reorder point', 'Suggested order']) {
      await expectFigureColumn(page, '.across-table', header, tableIndex);
    }
    await expectTextColumn(page, '.across-table', 'Site', tableIndex);
    await expectTextColumn(page, '.across-table', 'State', tableIndex);
  }

  // Demand: two item-sites; the first, opened with "Show signals",
  // carries two demand signals.
  await go(page, 'demand');
  await expect(page.locator('.d-row')).toHaveCount(2);
  await page.locator('.d-row').first().click();
  await expect(page.locator('[data-testid="demand-signals-show"]')).toBeVisible();
  await page.locator('[data-testid="demand-signals-show"]').click();
  await expect(page.locator('[data-testid="demand-signals-table"]')).toBeVisible();
  await expect(page.locator('[data-testid="demand-signal"]')).toHaveCount(2);
  await expectFigureColumn(page, '.d-signals-table', 'Units');
  for (const header of ['Kind', 'From', 'To', 'Reason', 'Added by']) {
    await expectTextColumn(page, '.d-signals-table', header);
  }
  await expectHeadAlign(page, '.d-signals-table', 'Action', 'right');

  expect(pageErrors).toEqual([]);
});
