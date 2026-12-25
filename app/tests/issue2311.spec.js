// Proving spec for the Demand view's chart axes (#/demand).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked by one catch-all page.route handler registered
// before bootAs from app/tests/session.js (the pattern of
// issue2182.spec.js): four forecast rows, each answering its own
// by-key detail, with 30-day buckets, the forecast starting on
// 2026-12-18 and the history ending the day before. An admin lands
// on #/demand at 1440x900 and chooses each row in turn; each chart
// is read in one page.evaluate call and checked against the axis
// the bucket values give it: the 1, 2 or 5 step, the gutter, the
// gridlines, the bars' slots and heights, the date axis and its
// ticks, the forecast divider and its middle date, and the
// chart's aria-label.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2311 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

const FORECAST_START = '2026-12-18';
const INK_3 = 'rgb(74, 88, 101)';
const BORDER = 'rgb(221, 227, 233)';

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day history buckets ending the day before the forecast,
// oldest first, cycling through quantities.
function historyBuckets(count, quantities) {
  const buckets = [];
  let end = Date.parse(FORECAST_START + 'T00:00:00Z') - 86400000;
  for (let i = count - 1; i >= 0; i -= 1) {
    const start = end - 29 * 86400000;
    buckets[i] = {
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity: quantities[i % quantities.length],
      effective_quantity: quantities[i % quantities.length],
      override_days: 0,
    };
    end = start - 86400000;
  }
  return buckets;
}

// 30-day forecast buckets from the forecast start, oldest first.
// overrides maps a bucket index to { days, effective }.
function forecastBuckets(quantities, overrides) {
  const overridesByIndex = overrides || {};
  const buckets = [];
  let start = Date.parse(FORECAST_START + 'T00:00:00Z');
  for (let i = 0; i < quantities.length; i += 1) {
    const end = start + 29 * 86400000;
    const overridden = overridesByIndex[i];
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity: quantities[i],
      effective_quantity: overridden ? overridden.effective : quantities[i],
      override_days: overridden ? overridden.days : 0,
    });
    start = end + 86400000;
  }
  return buckets;
}

const CASES = [
  {
    item: 'AX-A',
    site: 'S1',
    demand_class: 'smooth',
    history: historyBuckets(18, [10, 20, 37, 0, 12, 25]),
    forecast: forecastBuckets(new Array(12).fill(30), { 3: { days: 30, effective: 36 } }),
    labels: ['0', '10', '20', '30', '40'],
    top: 40,
    middle: true,
  },
  {
    item: 'AX-B',
    site: 'S2',
    demand_class: 'erratic',
    history: historyBuckets(12, [500000, 617285, 450000]),
    forecast: forecastBuckets([600000, 610000]),
    labels: ['0', '200,000', '400,000', '600,000', '800,000'],
    top: 800000,
    middle: false,
  },
  {
    item: 'AX-C',
    site: 'S3',
    demand_class: 'lumpy',
    history: historyBuckets(6, [0.01, 0.02, 0.005, 0, 0.015, 0.01]),
    forecast: forecastBuckets(new Array(6).fill(0.012)),
    labels: ['0', '0.01', '0.02'],
    top: 0.02,
    middle: true,
  },
  {
    item: 'AX-D',
    site: 'S4',
    demand_class: 'intermittent',
    history: [],
    forecast: forecastBuckets(new Array(4).fill(0)),
    labels: ['0', '0.5', '1'],
    top: 1,
    middle: false,
  },
];

function totalOf(buckets) {
  return buckets.reduce((sum, bucket) => sum + bucket.quantity, 0);
}

const LIST = CASES.map((entry) => ({
  item_code: entry.item,
  site_code: entry.site,
  as_of: FORECAST_START,
  demand_class: entry.demand_class,
  method: 'ses',
  params: { alpha: 0.3 },
  history_buckets: entry.history.length,
  total_forecast: totalOf(entry.forecast),
  total_effective_forecast: totalOf(entry.forecast),
  overridden_buckets: entry.forecast.filter((bucket) => bucket.override_days > 0).length,
  backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
}));

const DETAILS = {};
CASES.forEach((entry) => {
  DETAILS[entry.item + '|' + entry.site] = {
    item_code: entry.item,
    site_code: entry.site,
    as_of: FORECAST_START,
    demand_class: entry.demand_class,
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: entry.history.length,
    total_forecast: totalOf(entry.forecast),
    total_effective_forecast: totalOf(entry.forecast),
    overridden_buckets: entry.forecast.filter((bucket) => bucket.override_days > 0).length,
    history: entry.history,
    forecast: entry.forecast,
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
    arithmetic: 'ses: forecast = final level, repeated for each bucket',
  };
});

const ACCURACY_AHEAD = {
  as_of: FORECAST_START,
  compared_buckets: 12,
  overall: { forecast_total: 100, actual_total: 90, wape: 0.1, bias: -0.05 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_ALL = {
  as_of: FORECAST_START,
  compared_buckets: 96,
  overall: { forecast_total: 800, actual_total: 720, wape: 0.12, bias: 0.01 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_OVERALL_NONE = {
  compared_buckets: 0,
  before_wape: null,
  after_wape: null,
  value_added: null,
};

// One catch-all handler for every /api/* call, registered before
// bootAs so the auth routes bootAs adds answer first.
async function mockDemandApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/forecast') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(LIST)) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/by-key') {
      const detail = DETAILS[url.searchParams.get('item_code') + '|' + url.searchParams.get('site_code')];
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(detail)) });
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
}

// One read of one chart: everything the checks below need, gathered
// in a single page.evaluate call.
function readChart() {
  const svg = document.querySelector('[data-testid="demand-chart"]');
  if (!svg) {
    return { missing: true };
  }
  const num = (value) => {
    const parsed = parseFloat(value);
    return Number.isNaN(parsed) ? null : parsed;
  };
  const box = (el) => {
    const b = el.getBBox();
    return {
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      right: b.x + b.width,
      bottom: b.y + b.height,
      centerX: b.x + b.width / 2,
      centerY: b.y + b.height / 2,
    };
  };
  const styleOf = (el) => {
    const cs = getComputedStyle(el);
    return {
      fontSize: cs.fontSize,
      fontFamily: cs.fontFamily,
      color: cs.color,
      fill: cs.fill,
      stroke: cs.stroke,
      strokeDasharray: cs.strokeDasharray,
    };
  };
  const textOf = (selector) =>
    Array.from(svg.querySelectorAll(selector)).map((el) => ({
      text: el.textContent,
      x: num(el.getAttribute('x')),
      y: num(el.getAttribute('y')),
      anchor: el.getAttribute('text-anchor'),
      bbox: box(el),
      style: styleOf(el),
    }));
  const lineOf = (el) => ({
    x1: num(el.getAttribute('x1')),
    y1: num(el.getAttribute('y1')),
    x2: num(el.getAttribute('x2')),
    y2: num(el.getAttribute('y2')),
    style: styleOf(el),
  });
  const unit = svg.querySelector('.d-chart-unit');
  const divider = svg.querySelector('.d-chart-divider');
  const baseline = svg.querySelector('.d-chart-baseline');
  const badAttributes = [];
  Array.from(svg.querySelectorAll('*')).concat([svg]).forEach((el) => {
    Array.from(el.attributes || []).forEach((attr) => {
      if (attr.value.indexOf('NaN') !== -1 || attr.value.indexOf('Infinity') !== -1) {
        badAttributes.push({ tag: el.tagName, name: attr.name, value: attr.value });
      }
    });
  });
  return {
    missing: false,
    viewBox: svg.getAttribute('viewBox').trim().split(/\s+/).map(Number),
    ariaLabel: svg.getAttribute('aria-label'),
    ylabels: textOf('.d-chart-ylabel'),
    xlabels: textOf('.d-chart-xlabel'),
    unit: unit
      ? { text: unit.textContent, x: num(unit.getAttribute('x')), y: num(unit.getAttribute('y')), bbox: box(unit), style: styleOf(unit) }
      : null,
    gridlines: Array.from(svg.querySelectorAll('.d-chart-grid')).map(lineOf),
    baseline: baseline ? lineOf(baseline) : null,
    divider: divider ? lineOf(divider) : null,
    ticks: Array.from(svg.querySelectorAll('.d-chart-tick')).map(lineOf),
    rects: Array.from(svg.querySelectorAll('rect')).map((el) => ({
      series: el.getAttribute('data-series'),
      x: num(el.getAttribute('x')),
      y: num(el.getAttribute('y')),
      width: num(el.getAttribute('width')),
      height: num(el.getAttribute('height')),
      title: el.querySelector('title') ? el.querySelector('title').textContent : null,
    })),
    badAttributes,
  };
}

function closeTo(actual, expected, tolerance) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

function dashValues(style) {
  return style.strokeDasharray
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((part) => parseFloat(part));
}

function expectFiguresLabel(label) {
  expect(label.style.fontSize).toBe('10px');
  expect(label.style.fontFamily).toContain('IBM Plex Mono');
  expect(label.style.color).toBe(INK_3);
  expect(label.style.fill).toBe(INK_3);
}

function checkCase(entry, chart) {
  const all = entry.history.concat(entry.forecast);
  const longest = Math.max.apply(null, entry.labels.map((label) => label.length));
  const gutter = 8 + 7 * longest;
  const width = gutter + 440;
  const levelY = (value) => 150 - (value / entry.top) * 126;
  const hasDivider = entry.history.length > 0 && entry.forecast.length > 0;
  const dividerX = hasDivider ? gutter + entry.history.length * (440 / all.length) : null;
  const showMiddle =
    hasDivider && dividerX - gutter >= 100 && gutter + 440 - dividerX >= 100;
  // The middle date only when the criterion's distance holds; for
  // AX-B the divider stands 63 units from the plot's right end.
  expect(showMiddle).toBe(entry.middle);

  expect(chart.missing).toBe(false);
  expect(chart.viewBox).toEqual([0, 0, width, 176]);
  expect(chart.badAttributes).toEqual([]);

  // The unit axis: labels from 0 to the top, in order.
  expect(chart.ylabels.map((label) => label.text)).toEqual(entry.labels);
  chart.ylabels.forEach((label, index) => {
    const value = parseFloat(label.text.replace(/,/g, ''));
    expect(label.anchor).toBe('end');
    closeTo(label.x, gutter - 6, 0.06);
    closeTo(label.y, levelY(value) + 3.5, 0.06);
    expect(label.bbox.x).toBeGreaterThanOrEqual(-0.06);
    expect(label.bbox.y).toBeGreaterThanOrEqual(-0.06);
    expect(label.bbox.right).toBeLessThanOrEqual(width + 0.06);
    expect(label.bbox.bottom).toBeLessThanOrEqual(176 + 0.06);
    expect(gutter - label.bbox.right).toBeGreaterThanOrEqual(2 - 0.06);
    closeTo(label.bbox.centerY, levelY(value), 2);
    expectFiguresLabel(label);
  });

  // The word "Units" inside the chart, above the top label.
  expect(chart.unit).not.toBeNull();
  expect(chart.unit.text).toBe('Units');
  expect(chart.unit.x).toBe(0);
  expect(chart.unit.y).toBe(12);
  expect(chart.unit.bbox.x).toBeGreaterThanOrEqual(-0.06);
  expect(chart.unit.bbox.y).toBeGreaterThanOrEqual(-0.06);
  expect(chart.unit.bbox.right).toBeLessThanOrEqual(width + 0.06);
  expect(chart.unit.bbox.bottom).toBeLessThanOrEqual(176 + 0.06);
  expect(chart.unit.bbox.bottom).toBeLessThanOrEqual(chart.ylabels[chart.ylabels.length - 1].bbox.y + 0.06);
  expect(chart.unit.style.fontSize).toBe('10px');
  expect(chart.unit.style.color).toBe(INK_3);
  expect(chart.unit.style.fill).toBe(INK_3);

  // The gridlines: one at every level above 0, across the plot.
  const expectedGridYs = entry.labels
    .slice(1)
    .map((label) => levelY(parseFloat(label.replace(/,/g, ''))));
  expect(chart.gridlines.map((line) => line.y1)).toHaveLength(expectedGridYs.length);
  chart.gridlines.forEach((line, index) => {
    closeTo(line.x1, gutter, 0.06);
    closeTo(line.x2, gutter + 440, 0.06);
    closeTo(line.y1, expectedGridYs[index], 0.06);
    closeTo(line.y2, expectedGridYs[index], 0.06);
    expect(line.style.stroke).toBe(BORDER);
    expect(dashValues(line.style)).toEqual([2, 3]);
  });

  // The line at 0 starts at the gutter.
  expect(chart.baseline).not.toBeNull();
  closeTo(chart.baseline.x1, gutter, 0.06);
  closeTo(chart.baseline.x2, gutter + 440, 0.06);
  expect(chart.baseline.y1).toBe(150);
  expect(chart.baseline.y2).toBe(150);

  // The bars: one rect per bucket, in order, at its slot and height.
  expect(chart.rects).toHaveLength(all.length);
  const slot = 440 / all.length;
  const barWidth = Math.min(slot * 0.7, 24);
  chart.rects.forEach((rect, index) => {
    const bucket = all[index];
    const isHistory = index < entry.history.length;
    const isOverride = !isHistory && bucket.override_days > 0;
    const value = isOverride ? bucket.effective_quantity : bucket.quantity;
    const expectedHeight = value <= 0 ? 0 : Math.max(2, (value / entry.top) * 126);
    expect(rect.series).toBe(isOverride ? 'override' : isHistory ? 'history' : 'forecast');
    closeTo(rect.x, gutter + index * slot + (slot - barWidth) / 2, 0.06);
    closeTo(rect.width, barWidth, 0.06);
    closeTo(rect.height, expectedHeight, 0.06);
    closeTo(rect.y, 150 - expectedHeight, 0.06);
  });

  // The date axis.
  const expectedDates = [{ text: all[0].bucket_start, anchor: 'start', x: gutter }];
  if (showMiddle) {
    expectedDates.push({ text: entry.forecast[0].bucket_start, anchor: 'middle', x: dividerX });
  }
  expectedDates.push({ text: all[all.length - 1].bucket_end, anchor: 'end', x: gutter + 440 });
  expect(chart.xlabels.map((label) => label.text)).toEqual(expectedDates.map((date) => date.text));
  chart.xlabels.forEach((label, index) => {
    const expected = expectedDates[index];
    expect(label.anchor).toBe(expected.anchor);
    expect(label.y).toBe(166);
    closeTo(label.x, expected.x, 0.06);
    expect(label.bbox.y).toBeGreaterThanOrEqual(154 - 0.06);
    expect(label.bbox.x).toBeGreaterThanOrEqual(-0.06);
    expect(label.bbox.right).toBeLessThanOrEqual(width + 0.06);
    expect(label.bbox.bottom).toBeLessThanOrEqual(176 + 0.06);
    expectFiguresLabel(label);
    if (index === 0) {
      closeTo(label.bbox.x, gutter, 1);
    }
    if (index === chart.xlabels.length - 1) {
      closeTo(label.bbox.right, gutter + 440, 1);
    }
    if (expected.anchor === 'middle') {
      closeTo(label.bbox.centerX, dividerX, 1);
    }
  });
  for (let i = 1; i < chart.xlabels.length; i += 1) {
    expect(chart.xlabels[i].bbox.x - chart.xlabels[i - 1].bbox.right).toBeGreaterThanOrEqual(2 - 0.06);
  }
  expect(chart.ticks).toHaveLength(chart.xlabels.length);
  chart.ticks.forEach((tick, index) => {
    closeTo(tick.x1, expectedDates[index].x, 0.06);
    closeTo(tick.x2, expectedDates[index].x, 0.06);
    expect(tick.y1).toBe(150);
    expect(tick.y2).toBe(154);
    expect(tick.style.stroke).toBe(INK_3);
  });

  // The forecast divider, when history and forecast are both shown.
  if (hasDivider) {
    expect(chart.divider).not.toBeNull();
    closeTo(chart.divider.x1, dividerX, 0.06);
    closeTo(chart.divider.x2, dividerX, 0.06);
    expect(chart.divider.y1).toBe(24);
    expect(chart.divider.y2).toBe(150);
    expect(chart.divider.style.stroke).toBe(INK_3);
    expect(dashValues(chart.divider.style)).toEqual([4, 3]);
  } else {
    expect(chart.divider).toBeNull();
  }

  // The chart's label.
  let expectedAria = 'Units per bucket from ' + all[0].bucket_start + ' to ' + all[all.length - 1].bucket_end;
  if (hasDivider) {
    expectedAria += ', the forecast from ' + entry.forecast[0].bucket_start;
  }
  expectedAria += '; the axis runs from 0 to ' + entry.labels[entry.labels.length - 1];
  expect(chart.ariaLabel).toBe(expectedAria);
}

test('issue2311 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await mockDemandApi(page);
  await bootAs(page, '#/demand', 'admin');

  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(CASES.length);

  for (const entry of CASES) {
    if (entry !== CASES[0]) {
      await page.click(
        '[data-testid="demand-row"][data-item="' + entry.item + '"][data-site="' + entry.site + '"]',
      );
    }
    await expect(page.locator('.d-detail-title')).toHaveText(entry.item + ' \u00b7 ' + entry.site);
    await expect(page.locator('[data-testid="demand-chart"]')).toBeVisible();
    const chart = await page.evaluate(readChart);
    checkCase(entry, chart);
  }

  expect(pageErrors).toEqual([]);
});
