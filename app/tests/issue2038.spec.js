// Proving spec for AIERP issue #2038 — the Buffers screen's table
// region keeps its full height in the scroll region below the
// toolbar, so the view scrolls in one place: .bf-table-region is
// flex none, never flex 1 (the sections below never shrink, so a
// table region that could shrink would take all of the squeeze and
// scroll on its own), and at narrow widths it, not the region or
// the document, takes the sideways overflow (overflow-x auto).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the plan — 24 buffers, ITEM-A to ITEM-X at
// WH, zones of 10, 20 and 30 and net flows from 5 up in steps of 5;
// the zones — those 24 buffers, every one sized; the suggested
// buffers — one row, CAND-X at MAIN; the performance — one row,
// ITEM-A at WH; the planned adjustments — one stored row, id 1, for
// every buffer, a factor of 1.5 from 2026-11-01 to 2026-11-30, one
// proposal, ITEM-A at WH from 2026-12-01 to 2026-12-31, a factor of
// 1.2 against a forecast of 12 a day and an ADU of 10 a day, and
// the record. A 404 for every other call. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, at 1440x900, and
// every page error is recorded.
//
// Proves:
//   * at 1440x900 the table region scrolls down by at most 1 — it
//     is at least the table's height, and the last row's bottom is
//     at most its bottom plus 1 — while the scroll region below the
//     toolbar scrolls down by more than 0, and the document scrolls
//     neither down nor sideways by more than 1;
//   * with the region scrolled to its bottom, the performance
//     section sits whole inside the region's box, within 1 at each
//     edge;
//   * at 600x900 the table region scrolls sideways by more than
//     100, its computed overflow-x is auto or scroll, neither the
//     region nor the document scrolls sideways by more than 1, and
//     the document does not scroll down by more than 1; the table
//     region still scrolls down by at most 1, the last row's bottom
//     still at most its bottom plus 1;
//   * the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2038 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// The plan's 24 buffers, ITEM-A to ITEM-X, all at WH: zones of 10,
// 20 and 30 (tops 10, 30, 60), net flows from 5 up in steps of 5 —
// 5 and 10 in the red, 15 to 30 in the yellow, 35 to 60 in the
// green, 65 up in the over.
function planRow(index) {
  const topOfRed = 10;
  const topOfYellow = 30;
  const topOfGreen = 60;
  const netFlow = 5 * (index + 1);
  const planningZone =
    netFlow <= topOfRed
      ? 'red'
      : netFlow <= topOfYellow
        ? 'yellow'
        : netFlow <= topOfGreen
          ? 'green'
          : 'over';
  return {
    item_code: 'ITEM-' + String.fromCharCode(65 + index),
    site_code: 'WH',
    red: 10,
    yellow: 20,
    green: 30,
    top_of_red: topOfRed,
    top_of_yellow: topOfYellow,
    top_of_green: topOfGreen,
    net_flow: netFlow,
    planning_zone: planningZone,
    order_signal: false,
    suggested_order_units: null,
    on_hand: netFlow,
    on_hand_status: 'ok',
    planning_priority_pct: Math.round((netFlow / topOfGreen) * 1000) / 10,
    adjustment_factor: 1,
  };
}

const PLAN_ROWS = Array.from({ length: 24 }, (_, index) => planRow(index));

// The zones: the plan's 24 buffers, every one sized.
const ZONES_ROWS = PLAN_ROWS.map((row) => ({
  item_code: row.item_code,
  site_code: row.site_code,
  status: 'ok',
  red: row.red,
  yellow: row.yellow,
  green: row.green,
  top_of_red: row.top_of_red,
  top_of_yellow: row.top_of_yellow,
  top_of_green: row.top_of_green,
}));

// The suggested buffers: one row, CAND-X at MAIN.
const CANDIDATES_ROWS = [
  {
    item_code: 'CAND-X',
    site_code: 'MAIN',
    abc_class: 'A',
    annual_value: 18500,
    dlt_days: 21,
    reason: 'A item with a lead time of a week or more',
  },
];

// The one stored adjustment: id 1, for every buffer, a factor of
// 1.5 from 2026-11-01 to 2026-11-30, with no note.
const STORED_ADJUSTMENT = {
  id: 1,
  item_code: null,
  site_code: null,
  start_on: '2026-11-01',
  end_on: '2026-11-30',
  factor: 1.5,
  note: null,
};

// The one proposal: ITEM-A at WH from 2026-12-01 to 2026-12-31, a
// factor of 1.2 against a forecast of 12 a day and an ADU of 10 a
// day, with no existing factor.
const PROPOSALS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WH',
    start_on: '2026-12-01',
    end_on: '2026-12-31',
    factor: 1.2,
    forecast_daily: 12,
    adu_base: 10,
    existing_factor: null,
  },
];

// The record: 3 saved, 2 with a proposal, 1 taken, 1 below and 0
// above.
const RECORD = { saved: 3, with_proposal: 2, taken: 1, below: 1, above: 0 };

// The one performance row: ITEM-A at WH over 90 observed days, 40%
// in red, 30% in yellow, 20% in green, 10% over, 5.0% stocked out.
const PERFORMANCE_ROWS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WH',
    days_observed: 90,
    red_pct: 40,
    yellow_pct: 30,
    green_pct: 20,
    over_pct: 10,
    stocked_out_pct: 5.0,
  },
];

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way:
// the named GETs answer their answers, every other call a 404.
async function mockBuffersApi(page) {
  const deepCopy = (value) => JSON.parse(JSON.stringify(value));

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (pathname === '/api/ddmrp/plan') {
      return route.fulfill({
        status: 200,
        json: { rows: deepCopy(PLAN_ROWS) },
      });
    }
    if (pathname === '/api/ddmrp/zones') {
      return route.fulfill({
        status: 200,
        json: { rows: deepCopy(ZONES_ROWS) },
      });
    }
    if (pathname === '/api/ddmrp/candidates') {
      return route.fulfill({
        status: 200,
        json: { rows: deepCopy(CANDIDATES_ROWS) },
      });
    }
    if (pathname === '/api/ddmrp/performance') {
      return route.fulfill({
        status: 200,
        json: { rows: deepCopy(PERFORMANCE_ROWS) },
      });
    }
    if (pathname === '/api/ddmrp/adjustments') {
      return route.fulfill({
        status: 200,
        json: deepCopy([STORED_ADJUSTMENT]),
      });
    }
    if (pathname === '/api/ddmrp/adjustments/proposals') {
      return route.fulfill({
        status: 200,
        json: { proposals: deepCopy(PROPOSALS) },
      });
    }
    if (pathname === '/api/ddmrp/adjustments/record') {
      return route.fulfill({ status: 200, json: Object.assign({}, RECORD) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
}

// The layout the spec measures: the boxes of the scroll region, the
// table region, the table, the last row and the performance
// section; how far each scrolls down (scrollHeight minus
// clientHeight) and sideways (scrollWidth minus clientWidth); and
// the document's scrollingElement measured against the viewport.
function layout(page) {
  return page.evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    };
    const region = document.querySelector('#buffers-root .bf-scroll');
    const tableRegion = document.querySelector(
      '#buffers-root .bf-table-region',
    );
    const table = document.querySelector('[data-testid="buffers-table"]');
    const rows = document.querySelectorAll(
      '[data-testid="buffers-table"] tbody tr',
    );
    const performance = document.querySelector(
      '[data-testid="buffers-performance"]',
    );
    const doc = document.scrollingElement;
    return {
      region: box(region),
      regionDown: region.scrollHeight - region.clientHeight,
      regionSide: region.scrollWidth - region.clientWidth,
      tableRegion: box(tableRegion),
      tableRegionDown: tableRegion.scrollHeight - tableRegion.clientHeight,
      tableRegionSide: tableRegion.scrollWidth - tableRegion.clientWidth,
      table: box(table),
      lastRow: box(rows[rows.length - 1]),
      performance: box(performance),
      docDown: doc.scrollHeight - window.innerHeight,
      docSide: doc.scrollWidth - window.innerWidth,
    };
  });
}

test('issue2038 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await mockBuffersApi(page);
  page.setViewportSize({ width: 1440, height: 900 });
  await bootAs(page, '/#/buffers', 'admin');

  // The plan's 24 buffers render, one Remove each, and the
  // performance section's one bar.
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(24);
  await expect(page.locator('[data-testid="buffers-perf-bar"]')).toHaveCount(1);

  // --- 1440x900: the table region never scrolls down on its own ----
  // It keeps the table's full height, so it does not scroll down by
  // more than 1, is at least the table's height, and the last row
  // sits at most 1 inside its bottom.
  let m = await layout(page);
  expect(m.tableRegionDown).toBeLessThanOrEqual(1);
  expect(m.tableRegion.height).toBeGreaterThanOrEqual(m.table.height - 1);
  expect(m.lastRow.bottom).toBeLessThanOrEqual(m.tableRegion.bottom + 1);
  // ... while the scroll region below the toolbar does the view's
  // scrolling, and the document scrolls neither down nor sideways.
  expect(m.regionDown).toBeGreaterThan(0);
  expect(m.docDown).toBeLessThanOrEqual(1);
  expect(m.docSide).toBeLessThanOrEqual(1);

  // With the region scrolled to its bottom, the performance section
  // sits whole inside the region's box, within 1 at each edge.
  await expect
    .poll(async () => {
      await page.evaluate(() => {
        const region = document.querySelector('#buffers-root .bf-scroll');
        region.scrollTop = region.scrollHeight;
      });
      const m = await layout(page);
      return (
        m.performance.top >= m.region.top - 1 &&
        m.performance.bottom <= m.region.bottom + 1 &&
        m.performance.left >= m.region.left - 1 &&
        m.performance.right <= m.region.right + 1
      );
    })
    .toBe(true);

  // --- 600x900: the table region takes the sideways overflow ------
  page.setViewportSize({ width: 600, height: 900 });
  await expect
    .poll(() => layout(page).then((m) => m.tableRegionSide))
    .toBeGreaterThan(100);
  // The table region's computed overflow-x is auto or scroll ...
  const overflowX = await page.evaluate(() =>
    getComputedStyle(
      document.querySelector('#buffers-root .bf-table-region'),
    ).overflowX,
  );
  expect(['auto', 'scroll']).toContain(overflowX);
  // ... and neither the region nor the document scrolls sideways,
  // the document not down either; the table region still keeps the
  // table's full height.
  const narrow = await layout(page);
  expect(narrow.regionSide).toBeLessThanOrEqual(1);
  expect(narrow.docSide).toBeLessThanOrEqual(1);
  expect(narrow.docDown).toBeLessThanOrEqual(1);
  expect(narrow.tableRegionDown).toBeLessThanOrEqual(1);
  expect(narrow.lastRow.bottom).toBeLessThanOrEqual(narrow.tableRegion.bottom + 1);

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
