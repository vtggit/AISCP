// Proving spec for AIERP issue #2153 — the Exceptions view's Open
// link. The link's href is the row's view, rendered only when the
// view starts with "#/"; a view that is exactly "#/demand",
// "#/buffers" or "#/expedite" gains "?item=<code>&site=<code>",
// each code percent-encoded, only when the row's item_code and
// site_code are both non-empty strings; a queue view that does not
// name its row (no "?item=" or "&item=" in it) gains
// "&item=<code>&site=<code>" under the same condition — the queue
// selects the row from its link, as it does from the Overview's
// links.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/exceptions answers {"as_of", "counts", "rows",
// "sources_failed": []} with the nine rows the test sets, and is
// counted; every other call answers 404 {"detail": "Not Found"}.
//
// The pass signs in as an admin through bootAs from
// app/tests/session.js on #/exceptions at 1440x900, and records
// every page error: the table shows the nine rows in the answer's
// order, each with exactly its expected exceptions-open link or
// none, the first link reads "Open", the first href's query, read
// with URLSearchParams, gives back stockout, "AB 1&2+x" and
// "MAIN/E#1" exactly, no link under #exceptions-root has an href
// that starts with "javascript:", and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2153 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(60000);

// The nine rows, in the order the screen lists them.
const ROWS = [
  {
    kind: 'stockout_likely',
    severity: 'high',
    key: 'stockout_likely:AB 1&2+x/MAIN/E#1',
    item_code: 'AB 1&2+x',
    site_code: 'MAIN/E#1',
    detail: 'projected stockout 2026-12-20, 82% chance',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'medium',
    key: 'stockout_likely:WIDGET-01/WHOLESALE',
    item_code: 'WIDGET-01',
    site_code: 'WHOLESALE',
    detail: 'projected stockout 2026-12-24, 64% chance',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'medium',
    key: 'stockout_likely:WIDGET-02/',
    item_code: 'WIDGET-02',
    site_code: null,
    detail: 'projected stockout 2026-12-26, 51% chance',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'buffer_stocked_out',
    severity: 'high',
    key: 'buffer_stocked_out:BUF-9/WH-1',
    item_code: 'BUF-9',
    site_code: 'WH-1',
    detail: 'on hand 0 (0% of top of red)',
    view: '#/buffers',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'forecast_bias',
    severity: 'medium',
    key: 'forecast_bias:X-1/S-1',
    item_code: 'X-1',
    site_code: 'S-1',
    detail: 'bias 12% over the window',
    view: '#/queue?kind=drift&item=X-1&site=S-1',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'release_awaiting_approval',
    severity: 'medium',
    key: 'release_awaiting_approval:REL-4',
    item_code: null,
    site_code: null,
    detail: 'awaiting ERP approval',
    view: '#/releases',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'high',
    key: 'stockout_likely:JS-1/WH-1',
    item_code: 'JS-1',
    site_code: 'WH-1',
    detail: 'a view that is not a planner hash',
    view: 'javascript:alert(1)//#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'medium',
    key: 'stockout_likely:NUM-1/WH-1',
    item_code: 42,
    site_code: 'WH-1',
    detail: 'an item code that is not text',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'medium',
    key: 'stockout_likely:/WH-1',
    item_code: '',
    site_code: 'WH-1',
    detail: 'an item code that is empty',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-18',
    acknowledged: false,
  },
];

// Each row's expected Open href; null for the row that renders no
// link.
const EXPECTED_HREFS = [
  '#/queue?kind=stockout&item=AB%201%262%2Bx&site=MAIN%2FE%231',
  '#/queue?kind=stockout&item=WIDGET-01&site=WHOLESALE',
  '#/queue?kind=stockout',
  '#/buffers?item=BUF-9&site=WH-1',
  '#/queue?kind=drift&item=X-1&site=S-1',
  '#/releases',
  null,
  '#/queue?kind=stockout',
  '#/queue?kind=stockout',
];

test('issue2153 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The mock's state: how many times the list read answered.
  const ctrl = { exceptionsGets: 0 };

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes: GET /api/exceptions answers the nine rows
  // (each read counted), every other call 404 {"detail":
  // "Not Found"}.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      ctrl.exceptionsGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          counts: { high: 3, medium: 6, acknowledged: 0 },
          rows: JSON.parse(JSON.stringify(ROWS)),
          sources_failed: [],
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/exceptions', 'admin');

  const rows = page.locator('#exceptions-root [data-testid="exceptions-row"]');

  // The exceptions read answered, and the table shows the nine rows
  // in the answer's order.
  await expect(rows).toHaveCount(9);
  await expect.poll(() => ctrl.exceptionsGets).toBeGreaterThanOrEqual(1);
  expect(pageErrors).toEqual([]);

  // Each row has exactly its expected exceptions-open link, or none.
  for (let i = 0; i < ROWS.length; i += 1) {
    const link = rows.nth(i).locator('[data-testid="exceptions-open"]');
    if (EXPECTED_HREFS[i] === null) {
      await expect(link).toHaveCount(0);
    } else {
      await expect(link).toHaveCount(1);
      await expect(link).toHaveAttribute('href', EXPECTED_HREFS[i]);
    }
  }

  // The first link reads "Open", and its href's query, read with
  // URLSearchParams, gives back stockout, "AB 1&2+x" and "MAIN/E#1"
  // exactly.
  const firstLink = rows.nth(0).locator('[data-testid="exceptions-open"]');
  await expect(firstLink).toHaveText('Open');
  const firstHref = await firstLink.getAttribute('href');
  const params = new URLSearchParams(firstHref.slice(firstHref.indexOf('?') + 1));
  expect(params.get('kind')).toBe('stockout');
  expect(params.get('item')).toBe('AB 1&2+x');
  expect(params.get('site')).toBe('MAIN/E#1');

  // No link under #exceptions-root has an href that starts with
  // "javascript:".
  const jsHrefs = await page
    .locator('#exceptions-root a')
    .evaluateAll((anchors) =>
      anchors
        .map((anchor) => anchor.getAttribute('href') || '')
        .filter((href) => href.indexOf('javascript:') === 0),
    );
  expect(jsHrefs).toEqual([]);
  expect(pageErrors).toEqual([]);
});
