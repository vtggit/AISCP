// Proving spec for AIERP issue #2325 — the Buffers view's figure
// columns (#/buffers, app/css/buffers.css): in the suggested
// buffers table the Annual value and Lead time heads and cells, and
// in the performance table the Days observed and Stocked out heads
// and cells, align right; the figure-holding cells draw in the
// figures font. The Item and Site, Class and Reason heads and
// cells, and the Time in zone bar, stay at the left.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs: the plan and the zones carry one buffer, the suggested
// buffers three candidates of classes A, B and C, and the
// performance three buffers, with the figures in each table of
// different lengths; every other call answers 404 {"detail":
// "Not Found"}. Signed in as an admin through bootAs from
// app/tests/session.js on #/buffers at 1440x900, the proof checks
// the computed alignment and font of each figure head and cell
// against the named text heads and cells, and that the page
// raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2325 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The one buffered item-site, shaped as in the other buffers specs:
// the plan and the zones both carry it, with status "ok".
const BUFFER_ROW = {
  item_code: 'ITEM-A',
  site_code: 'WHOLESALE',
  status: 'ok',
  red: 125,
  yellow: 200,
  green: 300,
  top_of_red: 125,
  top_of_yellow: 325,
  top_of_green: 625,
  net_flow: 100,
  planning_zone: 'red',
  order_signal: false,
  suggested_order_units: 0,
  on_hand: 300,
  on_hand_status: 'ok',
  planning_priority_pct: 16.0,
};

// Three candidates, classes A, B and C, with annual values and
// lead times of different lengths in each column.
const CANDIDATES = [
  {
    item_code: 'ITEM-A', site_code: 'WHOLESALE', abc_class: 'A',
    annual_value: 5, dlt_days: 3, reason: 'High annual value',
  },
  {
    item_code: 'ITEM-B', site_code: 'WH', abc_class: 'B',
    annual_value: 1000, dlt_days: 12, reason: 'Long lead time',
  },
  {
    item_code: 'ITEM-C', site_code: 'RETAIL', abc_class: 'C',
    annual_value: 125000, dlt_days: 140, reason: 'Seasonal demand',
  },
];

// Three performance rows, with days observed and stocked-out
// figures of different lengths in each column.
const PERFORMANCE_ROWS = [
  {
    item_code: 'ITEM-A', site_code: 'WHOLESALE', days_observed: 7,
    red_pct: 10, yellow_pct: 20, green_pct: 60, over_pct: 10,
    stocked_out_pct: 0.5,
  },
  {
    item_code: 'ITEM-B', site_code: 'WH', days_observed: 45,
    red_pct: 40, yellow_pct: 30, green_pct: 20, over_pct: 10,
    stocked_out_pct: 12.3,
  },
  {
    item_code: 'ITEM-C', site_code: 'RETAIL', days_observed: 120,
    red_pct: 70, yellow_pct: 15, green_pct: 10, over_pct: 5,
    stocked_out_pct: 100.0,
  },
];

// Every /api/* call the one handler answers: the plan, the zones,
// the candidates and the performance; 404 {"detail": "Not Found"}
// for the rest. Registered before bootAs, whose auth routes answer
// the two /api/auth paths before it.
async function mockApi(page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const ok = (json) => route.fulfill({ status: 200, json });
    if (url.pathname === '/api/ddmrp/plan') {
      return ok({ as_of: '2026-10-29', rows: [BUFFER_ROW], summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 } });
    }
    if (url.pathname === '/api/ddmrp/zones') {
      return ok({ as_of: '2026-10-29', rows: [BUFFER_ROW] });
    }
    if (url.pathname === '/api/ddmrp/candidates') {
      return ok({ rows: CANDIDATES });
    }
    if (url.pathname === '/api/ddmrp/performance') {
      return ok({ rows: PERFORMANCE_ROWS });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The figures font, as the token declares it, with quotes and
// spacing normalised so a computed font-family can be compared
// with it directly.
function normaliseFontFamily(value) {
  return String(value || '').replace(/['"]/g, '').replace(/\s+/g, ' ').trim();
}

async function figuresFont(page) {
  return page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--font-figures').trim(),
  );
}

// One column of a table, found by its head's text: the head and
// every body cell under it, with their computed text-align and
// font-family and their class lists.
async function columnOf(page, tableSelector, headerText) {
  return page.evaluate(
    (args) => {
      const table = document.querySelector(args.tableSelector);
      if (!table) {
        return null;
      }
      const heads = Array.from(table.querySelectorAll('thead th'));
      const index = heads.findIndex((head) => head.textContent.trim() === args.headerText);
      if (index === -1) {
        return null;
      }
      const describe = (element) => {
        const style = getComputedStyle(element);
        return {
          text: element.textContent.trim(),
          textAlign: style.textAlign,
          fontFamily: style.fontFamily,
          classes: Array.from(element.classList),
        };
      };
      return {
        head: describe(heads[index]),
        cells: Array.from(table.querySelectorAll('tbody tr')).map((row) =>
          row.children[index] ? describe(row.children[index]) : null,
        ),
      };
    },
    { tableSelector, headerText },
  );
}

async function expectFigureColumn(page, tableSelector, headerText, rowCount, figuresFontValue, cellClasses) {
  const column = await columnOf(page, tableSelector, headerText);
  expect(column, headerText + ' column in ' + tableSelector).not.toBeNull();
  expect(column.head.text, headerText + ' head text').toBe(headerText);
  expect(column.head.textAlign, headerText + ' head').toBe('right');
  expect(column.head.classes, headerText + ' head class').toContain('bf-th-num');
  expect(column.cells, headerText + ' cells').toHaveLength(rowCount);
  const lengths = new Set();
  for (const cell of column.cells) {
    expect(cell, headerText + ' cell').not.toBeNull();
    expect(cell.textAlign, headerText + ' cell ' + cell.text).toBe('right');
    expect(normaliseFontFamily(cell.fontFamily), headerText + ' cell font').toBe(
      normaliseFontFamily(figuresFontValue),
    );
    for (const cls of cellClasses) {
      expect(cell.classes, headerText + ' cell ' + cell.text + ' class').toContain(cls);
    }
    lengths.add(cell.text.length);
  }
  // The figures in the column have different lengths.
  expect(lengths.size, headerText + ' figure lengths').toBe(rowCount);
}

async function expectTextColumn(page, tableSelector, headerText, rowCount) {
  const column = await columnOf(page, tableSelector, headerText);
  expect(column, headerText + ' column in ' + tableSelector).not.toBeNull();
  expect(column.head.text, headerText + ' head text').toBe(headerText);
  expect(column.head.textAlign, headerText + ' head').toBe('left');
  expect(column.head.classes, headerText + ' head class').not.toContain('bf-th-num');
  expect(column.cells, headerText + ' cells').toHaveLength(rowCount);
  for (const cell of column.cells) {
    expect(cell, headerText + ' cell').not.toBeNull();
    expect(cell.textAlign, headerText + ' cell ' + cell.text).not.toBe('right');
  }
  return column;
}

test('issue2325 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/buffers', 'admin');

  // The plan and the zones: one buffer. The suggested buffers:
  // three candidates, classes A, B and C. The performance: three
  // buffers.
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(1);
  await expect(page.locator('.bf-cand-table tbody tr')).toHaveCount(3);
  await expect(page.locator('.bf-perf-table tbody tr')).toHaveCount(3);

  const font = await figuresFont(page);
  expect(font).not.toBe('');

  // Candidates: the figure columns align right in the figures
  // font; the Class letter stays in a plain numeric cell, at the
  // left with the Item and Site and Reason columns.
  await expectFigureColumn(page, '.bf-cand-table', 'Annual value', 3, font, ['bf-cell-num', 'bf-cand-fig']);
  await expectFigureColumn(page, '.bf-cand-table', 'Lead time', 3, font, ['bf-cell-num', 'bf-cand-fig']);
  await expectTextColumn(page, '.bf-cand-table', 'Item and Site', 3);
  const classColumn = await expectTextColumn(page, '.bf-cand-table', 'Class', 3);
  expect(classColumn.cells.map((cell) => cell.text)).toEqual(['A', 'B', 'C']);
  for (const cell of classColumn.cells) {
    expect(cell.classes, 'Class cell ' + cell.text).toEqual(['bf-cell-num']);
  }
  await expectTextColumn(page, '.bf-cand-table', 'Reason', 3);

  // Performance: the figure columns align right in the figures
  // font; the Item and Site column and the Time in zone bar stay
  // at the left.
  await expectFigureColumn(page, '.bf-perf-table', 'Days observed', 3, font, ['bf-cell-num']);
  await expectFigureColumn(page, '.bf-perf-table', 'Stocked out', 3, font, ['bf-cell-num']);
  await expectTextColumn(page, '.bf-perf-table', 'Item and Site', 3);
  await expectTextColumn(page, '.bf-perf-table', 'Time in zone', 3);

  // The page raised no error.
  expect(pageErrors).toEqual([]);
});
