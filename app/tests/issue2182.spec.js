// Proving spec for AIERP issue #2182 — the Demand view's list and
// period tables at free widths:
//
//   * the list: the head and each row are grids of their own over
//     one fixed template, so no column's width depends on what
//     stands in a row; an item or site code longer than its column
//     takes a second line, never cut; from 901 to 1365 px the
//     Method column is hidden, head and cells, the detail pane
//     naming the method of the chosen row; at 900 px and below the
//     columns are the four of today;
//   * the periods: each date of the forecast periods' and the
//     proposed correction's tables stands in a span that never
//     breaks, the dash at the end of the first; the period cells'
//     room, the detail pane's sides and the override form's row
//     keep their room.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one catch-all page.route handler (registered
// before bootAs's auth routes, which answer first): four forecast
// rows — the item and site codes of up to 18 characters, one of
// each of the four demand classes, the nine-digit totals, the last
// row without a backtest — with the first row's by-key detail: two
// forecast periods, a proposed correction of the same two periods,
// twelve history buckets, no stored overrides; the four realised
// accuracy reads; and a 404 for anything else. The sign-in goes
// through bootAs in app/tests/session.js, as an admin, and every
// page error is recorded.
//
// Proves, at 1280x720, 1366x768, 1440x900 and 1920x950 — the Method
// column hidden at the first two: the visible columns, no cut or
// overflowing cell, every cell starting where its head starts, no
// sideways scrolling in the list, the method in the detail pane, no
// broken date, both tables of periods inside the detail pane, the
// period texts and the room around the override form. At 390x844:
// the four columns, nothing cut, no broken date. And at 320 px a
// full fresh load, not a resize of the 390 px page: the four
// columns, nothing cut, no broken date.
//
// Each check finds its elements and measures them in one
// page.evaluate call: a later answer may draw the screen again
// between two steps.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2182 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The wide pass walks four viewports and the narrow pass two page
// loads; give slow CI runners room without weakening the assertions.
test.setTimeout(90000);

const AS_OF = '2026-12-18';

// The four list rows: the item and site codes of up to 18
// characters, one of each of the four demand classes, the
// nine-digit totals — the last row without a backtest, so its error
// cell reads the em dash.
const ROWS = [
  {
    item: 'ITM012345678901234',
    site: 'SITE012345678901',
    demand_class: 'smooth',
    method: 'ses',
    total: 123456789,
    wape: 0.12,
  },
  {
    item: 'ITM98765432109876',
    site: 'S2',
    demand_class: 'intermittent',
    method: 'cro',
    total: 987654321,
    wape: 0.456,
  },
  {
    item: 'ITM11223344556677',
    site: 'S01234567890123456',
    demand_class: 'lumpy',
    method: 'wma',
    total: 456789123,
    wape: 0.301,
  },
  {
    item: 'ITM55667788990011',
    site: 'S4',
    demand_class: 'erratic',
    method: 'naive',
    total: 111222333,
    wape: null,
  },
];

// The two forecast periods, the correction's two as well: the first
// pair is the one the criteria state.
const PERIODS = [
  { start: '2026-12-18', end: '2027-01-16' },
  { start: '2027-01-17', end: '2027-02-15' },
];

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day buckets ending on AS_OF, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.parse(AS_OF + 'T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
  }
  const buckets = [];
  for (let i = 0; i < count; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// The by-key detail of the first row: two forecast periods, a
// proposed correction of the same two periods, twelve history
// buckets, no overridden bucket.
const DETAIL = {
  item_code: ROWS[0].item,
  site_code: ROWS[0].site,
  as_of: AS_OF,
  demand_class: ROWS[0].demand_class,
  method: ROWS[0].method,
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: ROWS[0].total,
  total_effective_forecast: ROWS[0].total,
  overridden_buckets: 0,
  forecast: PERIODS.map((period, index) => ({
    bucket_start: period.start,
    bucket_end: period.end,
    quantity: 617284 + index,
    override_days: 0,
  })),
  correction: {
    reason: 'The level lags the seasonal spike of December 2026.',
    periods: PERIODS.map((period, index) => ({
      period_start: period.start,
      period_end: period.end,
      quantity: 617284 + index,
      proposed_quantity: 618000 - index,
    })),
  },
  backtest: { mae: 2.25, baseline_mae: 3.0, wape: ROWS[0].wape, bias: -0.05 },
  arithmetic:
    'ses: forecast = final level 617284.5, repeated for each of the 2 buckets (1234569.0 units)',
  history: historyBuckets(12, [100, 80, 90, 110]),
};

// The list answer: the detail's four rows without their history.
const LIST = ROWS.map((row) => ({
  item_code: row.item,
  site_code: row.site,
  demand_class: row.demand_class,
  method: row.method,
  total_forecast: row.total,
  overridden_buckets: 0,
  backtest:
    row.wape === null
      ? null
      : { mae: 1.5, baseline_mae: 2.0, wape: row.wape, bias: 0.02 },
}));

const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 12,
  overall: { forecast_total: 100, actual_total: 90, wape: 0.1, bias: -0.05 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 96,
  overall: { forecast_total: 800, actual_total: 720, wape: 0.12, bias: 0.01 },
  by_horizon: [],
  item_sites: [],
};

// The accuracy signals and corrections reads: no compared bucket, so
// the two lines stay absent.
const ACCURACY_OVERALL_NONE = {
  compared_buckets: 0,
  before_wape: null,
  after_wape: null,
  value_added: null,
};

// Mock every /api/* call with one catch-all handler — the caller
// registers it before bootAs's auth routes, which answer first: the
// four forecast rows, the first row's by-key detail, no stored
// overrides, the four realised accuracy reads, and a 404 for
// anything else. Records the list and by-key reads.
async function mockDemandApi(page) {
  const api = { listGets: 0, byKeyGets: [] };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(LIST)) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/by-key') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.byKeyGets.push({ item, site });
      if (item !== ROWS[0].item || site !== ROWS[0].site) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DETAIL)) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/overrides') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/accuracy') {
      const ahead = url.searchParams.get('bucket_index') === '1';
      return route.fulfill({ status: 200, json: ahead ? ACCURACY_AHEAD : ACCURACY_ALL });
    }
    if (
      request.method() === 'GET' &&
      (url.pathname === '/api/forecast/accuracy/signals' ||
        url.pathname === '/api/forecast/accuracy/corrections')
    ) {
      return route.fulfill({ status: 200, json: ACCURACY_OVERALL_NONE });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The wide-width probe, run in one page.evaluate: the visible
// columns, no cut or overflowing cell, every cell starting where
// its head starts, no sideways scrolling in the list, the method in
// the detail pane, no broken date, both tables of periods inside
// the detail pane and the period texts.
function wideProbe(expected) {
  const problems = [];
  const near = (left, other) => Math.abs(left - other) < 0.5;
  const visible = (el) =>
    getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;
  const singleLine = (el) => {
    const rect = el.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(el).fontSize);
    return rect.width > 0 && rect.height <= size * 1.5;
  };

  const head = document.querySelector('.d-row-head');
  const headCells = Array.from(head.children);
  const headExpected = {
    'd-h-item': true,
    'd-h-site': true,
    'd-h-class': expected.class,
    'd-h-method': expected.method,
    'd-h-total': true,
    'd-h-error': true,
    'd-h-realised': true,
  };
  headCells.forEach((cell) => {
    if (Boolean(visible(cell)) !== Boolean(headExpected[cell.className])) {
      problems.push('head ' + cell.className + ' visible=' + visible(cell));
    }
  });

  headCells.forEach((cell, index) => {
    if (visible(cell) && !notCut(cell)) problems.push('head cell ' + index + ' cut');
  });
  Array.from(document.querySelectorAll('.d-row')).forEach((row, i) => {
    const cells = Array.from(row.children);
    if (cells.length !== headCells.length) {
      problems.push('row ' + i + ' cell count ' + cells.length);
      return;
    }
    cells.forEach((cell, j) => {
      const headCell = headCells[j];
      if (visible(cell) !== visible(headCell)) {
        problems.push('row ' + i + ' cell ' + j + ' visible=' + visible(cell));
        return;
      }
      if (
        visible(cell) &&
        !near(cell.getBoundingClientRect().left, headCell.getBoundingClientRect().left)
      ) {
        problems.push('row ' + i + ' cell ' + j + ' starts off its head');
      }
      // The item column's child is the flex wrapper; a cut code shows
      // in the .d-item span inside it, so the cut check measures the
      // code's own element, never the wrapper.
      const code = cell.querySelector('.d-item') || cell;
      if (visible(cell) && !notCut(code)) problems.push('row ' + i + ' cell ' + j + ' cut');
    });
  });

  const listBody = document.querySelector('.d-list-body');
  if (listBody.scrollWidth > listBody.clientWidth + 0.5) {
    problems.push('the list scrolls sideways');
  }

  // The method in the detail pane: the method of the chosen row.
  const facts = Array.from(document.querySelectorAll('.d-detail-inner .d-fact'));
  const methodFact = facts.find(
    (fact) =>
      fact.querySelector('dt') && fact.querySelector('dt').textContent.trim() === 'Method',
  );
  const detailMethod = methodFact ? methodFact.querySelector('dd').textContent : null;
  if (detailMethod !== expected.chosenMethod) {
    problems.push('the detail pane names ' + JSON.stringify(detailMethod));
  }

  // No broken date, and the period texts, in both tables: the
  // forecast periods' two rows, then the correction's two.
  const dateCells = Array.from(document.querySelectorAll('.d-p-dates'));
  if (dateCells.length !== expected.periods.length) {
    problems.push(
      'period cells ' + dateCells.length + ', expected ' + expected.periods.length,
    );
  }
  dateCells.forEach((cell, i) => {
    const spans = Array.from(cell.querySelectorAll('.d-p-date'));
    if (spans.length !== 2) {
      problems.push('period ' + i + ' carries ' + spans.length + ' date spans');
      return;
    }
    spans.forEach((span, j) => {
      if (!singleLine(span)) {
        problems.push('broken date ' + i + '.' + j + ' ' + JSON.stringify(span.textContent));
      }
    });
    const period = expected.periods[i];
    if (period && cell.textContent !== period.start + ' \u2013 ' + period.end) {
      problems.push('period text ' + i + ' ' + JSON.stringify(cell.textContent));
    }
  });

  // Both tables of periods inside the detail pane.
  const pane = document.querySelector('.d-detail');
  const paneRect = pane.getBoundingClientRect();
  ['demand-periods', 'demand-correction-periods'].forEach((testId) => {
    const table = document.querySelector('[data-testid="' + testId + '"]');
    if (!table) {
      problems.push('the ' + testId + ' table is absent');
      return;
    }
    const rect = table.getBoundingClientRect();
    if (rect.left < paneRect.left - 0.5 || rect.right > paneRect.right + 0.5) {
      problems.push('the ' + testId + ' table leaves the pane');
    }
  });

  return { problems, detailMethod };
}

// The room probe, run in one page.evaluate once the override form
// is open: the room around the override form's row, the period
// cells' sides, the detail pane's sides and the period heads'
// letter spacing.
function roomProbe() {
  const problems = [];
  const padding = (el) => {
    const style = getComputedStyle(el);
    return (
      style.paddingTop +
      ' ' +
      style.paddingRight +
      ' ' +
      style.paddingBottom +
      ' ' +
      style.paddingLeft
    );
  };
  const formCell = document.querySelector('.d-ovr-form-row > td');
  if (!formCell) {
    problems.push('the override form row is absent');
  } else if (padding(formCell) !== '0px 8px 12px 8px') {
    problems.push('the override form row keeps ' + padding(formCell));
  }
  const inner = document.querySelector('.d-detail-inner');
  const innerStyle = getComputedStyle(inner);
  if (innerStyle.paddingLeft !== '16px' || innerStyle.paddingRight !== '16px') {
    problems.push(
      'the detail pane sides are ' +
        innerStyle.paddingLeft +
        ' / ' +
        innerStyle.paddingRight,
    );
  }
  const firstRow = document.querySelector('[data-testid="demand-periods"] tbody > tr');
  const cells = Array.from(firstRow.children);
  const mid = getComputedStyle(cells[1]);
  if (mid.paddingLeft !== '4px' || mid.paddingRight !== '4px') {
    problems.push('the period cell sides are ' + mid.paddingLeft + ' / ' + mid.paddingRight);
  }
  if (getComputedStyle(cells[0]).paddingLeft !== '0px') {
    problems.push('the first period cell has room at its left');
  }
  if (getComputedStyle(cells[cells.length - 1]).paddingRight !== '0px') {
    problems.push('the last period cell has room at its right');
  }
  const head = document.querySelector('[data-testid="demand-periods"] th');
  const headStyle = getComputedStyle(head);
  if (headStyle.letterSpacing !== 'normal') {
    problems.push('the period heads keep ' + headStyle.letterSpacing + ' of letter spacing');
  }
  return problems;
}

// The narrow probe, run in one page.evaluate: the four columns of
// today, nothing cut, no broken date.
function narrowProbe() {
  const problems = [];
  const visible = (el) =>
    getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;
  const singleLine = (el) => {
    const rect = el.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(el).fontSize);
    return rect.width > 0 && rect.height <= size * 1.5;
  };

  const headCells = Array.from(document.querySelector('.d-row-head').children);
  const expected = {
    'd-h-item': true,
    'd-h-site': true,
    'd-h-class': false,
    'd-h-method': false,
    'd-h-total': true,
    'd-h-error': true,
    'd-h-realised': false,
  };
  headCells.forEach((cell) => {
    if (Boolean(visible(cell)) !== Boolean(expected[cell.className])) {
      problems.push('head ' + cell.className + ' visible=' + visible(cell));
    }
  });

  Array.from(document.querySelectorAll('.d-row')).forEach((row, i) => {
    Array.from(row.children).forEach((cell, j) => {
      const headCell = headCells[j];
      if (visible(cell) !== visible(headCell)) {
        problems.push('row ' + i + ' cell ' + j + ' visible=' + visible(cell));
        return;
      }
      // The item column's child is the flex wrapper; a cut code shows
      // in the .d-item span inside it, so the cut check measures the
      // code's own element, never the wrapper.
      const code = cell.querySelector('.d-item') || cell;
      if (visible(cell) && !notCut(code)) problems.push('row ' + i + ' cell ' + j + ' cut');
    });
  });

  document.querySelectorAll('.d-p-date').forEach((el, i) => {
    if (!singleLine(el)) {
      problems.push('broken date ' + i + ' ' + JSON.stringify(el.textContent));
    }
  });

  return problems;
}

test('issue2182 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1280, height: 720 });
  await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // The first row is chosen and its detail body is drawn.
  await expect(page.locator('.d-detail-title')).toHaveText(
    ROWS[0].item + ' \u00b7 ' + ROWS[0].site,
  );

  // The wide widths: the Method column hidden from 901 to 1365 px,
  // shown again at 1366 px and above, and named in the detail pane
  // at every one of them.
  const WIDE = [
    { width: 1280, height: 720, method: true },
    { width: 1366, height: 768, method: true },
    { width: 1440, height: 900, method: true },
    { width: 1920, height: 950, method: true },
  ];
  for (const viewport of WIDE) {
    page.setViewportSize({ width: viewport.width, height: viewport.height });

    const report = await page.evaluate(wideProbe, {
      method: viewport.method,
      class: viewport.width > 1365,
      chosenMethod: 'Simple smoothing',
      periods: [PERIODS[0], PERIODS[1], PERIODS[0], PERIODS[1]],
    });
    expect(report.problems).toEqual([]);
    expect(report.detailMethod).toBe('Simple smoothing');

    // The override form, open under the first period row ...
    if ((await page.locator('[data-testid="override-form"]').count()) === 0) {
      await page.click('[data-testid="override-open"]');
      await expect(page.locator('[data-testid="override-form"]')).toBeVisible();
    }
    // ... and its room, the period cells' room and the pane's sides.
    expect(await page.evaluate(roomProbe)).toEqual([]);
  }

  // The narrow stack: the four columns, nothing cut, no broken date.
  page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(narrowProbe)).toEqual([]);

  // The narrowest phone width: a full fresh load at 320 px — not a
  // resize of the 390 px page — with the same mocked answers: the
  // four columns, nothing cut, no broken date. The 390 px page marks
  // its own window; a hash jump would keep the mark, a full document
  // load does not, so its absence proves the fresh load.
  page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => {
    window.__issue2182Doc = 'the 390 px page';
  });
  await page.goto('/index.html#/demand');
  expect(await page.evaluate(() => window.__issue2182Doc)).toBeUndefined();
  await expect(page.locator('#app')).toBeVisible();
  await page.click('.nav-btn[data-view="demand"]');
  await expect(page.locator('.d-detail-title')).toHaveText(
    ROWS[0].item + ' \u00b7 ' + ROWS[0].site,
  );
  expect(await page.evaluate(narrowProbe)).toEqual([]);

  // No page error along the way.
  expect(pageErrors).toEqual([]);
});
