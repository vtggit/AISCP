// Proving spec for AIERP issue #2379 — the forecast method names on
// the Demand screen: the list rows and the detail pane name a method
// in plain words, never in its internal code. A code that the screen
// does not know is shown as it is, so it can still be read, and a
// row whose method is missing, empty or not a string reads an em
// dash.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one catch-all page.route handler registered
// before bootAs's auth routes (app/tests/session.js; Playwright
// answers the last-registered match first). GET /api/forecast
// answers one row per method case — the five known codes in
// differing cases, a null method, a row with no method key, an
// unknown code, a numeric method and prototype-named values — and
// GET /api/forecast/by-key answers the chosen row's detail carrying
// the same method value. The sign-in goes through bootAs as an
// admin on #/demand at a laptop width, and every page error is
// recorded.
//
// Proves: each known code reads its plain-word label in the row and
// in the detail pane; a code with no words of its own reads as it
// is in both, markup included as text; every other value reads a
// single em dash, never "null", "Not set" or "[object Object]"; and
// wherever the method column stands (1366 px and wider) nothing in
// it is cut off, while the demand pattern keeps its own column at
// 1280 px.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

const DASH = '\u2014';

const BACKTEST = { mae: 1.5, baseline_mae: 2.0, wape: 0.12, bias: 0.02 };

function row(item, method, hasMethod) {
  const entry = {
    item_code: item,
    site_code: 'S1',
    demand_class: 'smooth',
    total_forecast: 1200,
    overridden_buckets: 0,
    backtest: BACKTEST,
  };
  if (hasMethod !== false) {
    entry.method = method;
  }
  return entry;
}

// [item, method value, hasMethod, expected label]
const CASES = [
  ['MEAN-1', 'mean', true, 'Average'],
  ['SES-1', 'SES', true, 'Simple smoothing'],
  ['DAMPED-1', 'Damped_Trend', true, 'Damped trend'],
  ['SEASONAL-1', 'seasonal', true, 'Seasonal'],
  ['SBA-1', 'sBa', true, 'Irregular demand'],
  ['NULL-1', null, true, DASH],
  ['MISSING-1', undefined, false, DASH],
  ['EMPTY-1', ' ', true, DASH],
  ['UNKNOWN-1', 'cro', true, 'cro'],
  ['MARKUP-1', '<b>croston_new</b>', true, '<b>croston_new</b>'],
  ['NUMBER-1', 42, true, DASH],
  ['OBJECT-1', { code: 'ses' }, true, DASH],
  ['PROTO-1', 'toString', true, 'toString'],
  ['PROTO-2', '__proto__', true, '__proto__'],
  ['PROTO-3', 'constructor', true, 'constructor'],
];

const ROWS = CASES.map(([item, method, hasMethod]) => row(item, method, hasMethod));

// The server starts the arithmetic with the method's code.
const FORMULA = 'forecast = final level, repeated for each bucket';

const HISTORY = [
  { bucket_start: '2026-09-11', bucket_end: '2026-10-10', quantity: 100 },
];
const FORECAST = [
  { bucket_start: '2026-10-11', bucket_end: '2026-11-09', quantity: 100, override_days: 0 },
];

function detailFor(entry) {
  const detail = {
    item_code: entry.item_code,
    site_code: entry.site_code,
    as_of: '2026-10-10',
    demand_class: entry.demand_class,
    params: {},
    history_buckets: 1,
    total_forecast: entry.total_forecast,
    total_effective_forecast: entry.total_forecast,
    overridden_buckets: 0,
    forecast: FORECAST,
    backtest: BACKTEST,
    arithmetic:
      typeof entry.method === 'string' && entry.method.trim()
        ? entry.method + ': ' + FORMULA
        : FORMULA,
    history: HISTORY,
  };
  if ('method' in entry) {
    detail.method = entry.method;
  }
  return detail;
}

async function mockApi(page) {
  const deepCopy = (value) => JSON.parse(JSON.stringify(value));
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/forecast') {
      return route.fulfill({ status: 200, json: deepCopy(ROWS) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/by-key') {
      const entry = ROWS.find(
        (candidate) =>
          String(candidate.item_code) === url.searchParams.get('item_code') &&
          String(candidate.site_code) === url.searchParams.get('site_code'),
      );
      if (!entry) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      return route.fulfill({ status: 200, json: deepCopy(detailFor(entry)) });
    }
    if (request.method() === 'GET' && url.pathname === '/api/forecast/overrides') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The method fact's text in the detail pane, or null when the pane
// draws no such fact.
async function detailMethod(page) {
  return page.evaluate(() => {
    const facts = Array.from(document.querySelectorAll('.d-detail-inner .d-fact'));
    const fact = facts.find(
      (element) =>
        element.querySelector('dt') && element.querySelector('dt').textContent.trim() === 'Method',
    );
    return fact ? fact.querySelector('dd').textContent : null;
  });
}

// Every .d-method cell: visible, and nothing in it cut off.
async function methodCellsUncut(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.d-method')).map((cell) => {
      const style = getComputedStyle(cell);
      return {
        text: cell.textContent,
        visible: style.display !== 'none' && cell.getBoundingClientRect().width > 0,
        uncut: cell.scrollWidth <= cell.clientWidth + 0.5,
        overflow: style.textOverflow,
      };
    }),
  );
}

test('issue2379 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1366, height: 768 });

  await mockApi(page);
  await bootAs(page, '/#/demand', 'admin');

  const rows = page.locator('[data-testid="demand-row"]');
  await expect(rows).toHaveCount(CASES.length);
  await expect(page.locator('.d-h-method')).toBeVisible();

  // The rows name each method in plain words, or as it came.
  for (const [item, , , expected] of CASES) {
    await expect(
      rows.filter({ has: page.locator('.d-item', { hasText: item }) }).locator('.d-method'),
    ).toHaveText(expected);
  }
  const uncut = await methodCellsUncut(page);
  expect(uncut).toHaveLength(CASES.length);
  for (const cell of uncut) {
    expect(cell.visible).toBe(true);
    expect(cell.uncut).toBe(true);
    expect(cell.overflow).not.toBe('ellipsis');
  }

  // The detail pane names the same label for every case, as a fact
  // and at the start of the arithmetic.
  for (const [item, , , expected] of CASES) {
    await rows
      .filter({ has: page.locator('.d-item', { hasText: item }) })
      .first()
      .click();
    await expect(page.locator('.d-detail-title')).toHaveText(item + ' \u00b7 S1');
    expect(await detailMethod(page)).toBe(expected);
    await expect(page.locator('[data-testid="demand-arithmetic"]')).toHaveText(
      expected === DASH ? FORMULA : expected + ': ' + FORMULA,
    );
  }

  // The raw codes never reach the screen at either display site.
  const bodyText = await page.evaluate(() => document.body.innerText);
  for (const code of ['damped_trend', 'Damped_Trend', 'sBa', '[object Object]', 'Not set']) {
    expect(bodyText).not.toContain(code);
  }

  // Wider than a laptop, the longest labels still stand whole.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('.d-detail-title')).toHaveText('PROTO-3 \u00b7 S1');
  for (const cell of await methodCellsUncut(page)) {
    expect(cell.visible).toBe(true);
    expect(cell.uncut).toBe(true);
  }

  // Narrower, the list keeps the demand pattern, and the detail pane
  // names the method.
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(page.locator('.d-h-class')).toBeVisible();
  await expect(page.locator('.d-h-method')).toBeHidden();
  expect(await detailMethod(page)).toBe('constructor');

  expect(pageErrors).toEqual([]);
});
