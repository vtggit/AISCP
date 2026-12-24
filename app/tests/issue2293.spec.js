// Proving spec for AIERP issue #2293 — the Buffers view's tops line
// (#/buffers, app/js/buffers.js): in each buffer row's zone tops
// line (.bf-tops, below the bar), each of the three short names is
// an <abbr> with the class bf-top-name whose title spells it out
// ("TOR" -> "Top of red", "TOY" -> "Top of yellow", "TOG" ->
// "Top of green"), with the numbers outside the <abbr> elements
// and the line's text unchanged ("TOR <n> · TOY <n> · TOG <n>").
// In app/css/buffers.css, .bf-top-name is underlined with dots and
// shows the help cursor.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs: GET /api/ddmrp/plan ({as_of, rows, summary}) and GET
// /api/ddmrp/zones ({as_of, rows}) answer the same two buffered
// item-sites, both with the status "ok" — ITEM-A at WHOLESALE with
// the tops 125, 325 and 625, and ITEM-B at WH with the tops 40, 90
// and 160 — and every other call answers 404 {"detail": "Not
// Found"}. Signed in as a planner (role "user") through bootAs
// from app/tests/session.js on #/buffers at 1440x900, the proof
// checks the two tops lines in order, their three <abbr> elements
// each, and the computed style of each <abbr>. A second pass in
// the same test after a full reload, signed in again as a
// NON-ADMIN (role "user"), shows the admin-only controls (the Add
// buffer form and the Remove buttons) absent while the page still
// renders, and no page error occurs in either pass.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2293 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// One buffered item-site's answer, shaped as in issue2091: the
// buffer zones and the plan's row for it. The zone widths are
// chosen so the cumulative tops are the ones the caller names:
// the top of red is the red width, the top of yellow adds the
// yellow width, and the top of green adds the green width.
function workingRow(itemCode, siteCode, tops) {
  const red = tops[0];
  const yellow = tops[1] - tops[0];
  const green = tops[2] - tops[1];
  return {
    item_code: itemCode,
    site_code: siteCode,
    status: 'ok',
    red: red,
    yellow: yellow,
    green: green,
    top_of_red: tops[0],
    top_of_yellow: tops[1],
    top_of_green: tops[2],
    net_flow: 100,
    planning_zone: 'red',
    order_signal: false,
    suggested_order_units: 0,
    on_hand: 300,
    on_hand_status: 'ok',
    planning_priority_pct: 16.0,
  };
}

// The working rows: the two buffered item-sites, ITEM-A at
// WHOLESALE with the tops 125, 325 and 625, and ITEM-B at WH with
// the tops 40, 90 and 160, both with the status "ok".
function workingRows() {
  return [
    workingRow('ITEM-A', 'WHOLESALE', [125, 325, 625]),
    workingRow('ITEM-B', 'WH', [40, 90, 160]),
  ];
}

// Every /api/* call the one handler answers: the plan and the
// zones their working lists, and 404 {"detail": "Not Found"} for
// the rest. Registered before bootAs, whose auth routes answer
// the two /api/auth paths before it.
async function mockApi(page) {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/plan') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-10-29',
          rows: workingRows(),
          summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 },
        },
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/zones') {
      return route.fulfill({
        status: 200,
        json: { as_of: '2026-10-29', rows: workingRows() },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The tops lines the table should show, in order, and the
// spelled-out titles their three <abbr> elements should carry.
const EXPECTED_LINES = [
  'TOR 125 \u00b7 TOY 325 \u00b7 TOG 625',
  'TOR 40 \u00b7 TOY 90 \u00b7 TOG 160',
];
const EXPECTED_NUMBERS = [
  ['125', '325', '625'],
  ['40', '90', '160'],
];
const EXPECTED_NAMES = ['TOR', 'TOY', 'TOG'];
const EXPECTED_TITLES = ['Top of red', 'Top of yellow', 'Top of green'];

// The two tops lines: each reads its expected line exactly, holds
// exactly three <abbr class="bf-top-name"> elements reading
// "TOR", "TOY" and "TOG" with their spelled-out titles, keeps
// its numbers outside the <abbr> elements, and each <abbr> is
// dotted-underlined with the help cursor.
async function assertTopsLines(page) {
  const table = page.locator('[data-testid="buffers-table"]');
  await expect(table).toBeVisible();
  const tops = table.locator('.bf-tops');
  await expect(tops).toHaveCount(2);
  for (let i = 0; i < EXPECTED_LINES.length; i += 1) {
    const line = tops.nth(i);
    expect(await line.textContent()).toBe(EXPECTED_LINES[i]);
    // The numbers live in the line's own text, not inside an
    // <abbr>: the text nodes outside the <abbr> elements carry
    // every number, and no <abbr> carries one.
    const outside = await line.evaluate((element) =>
      Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join(''),
    );
    for (const number of EXPECTED_NUMBERS[i]) {
      expect(outside).toContain(number);
    }
    const abbrs = line.locator('abbr.bf-top-name');
    await expect(abbrs).toHaveCount(3);
    for (let j = 0; j < EXPECTED_NAMES.length; j += 1) {
      await expect(abbrs.nth(j)).toHaveText(EXPECTED_NAMES[j]);
      await expect(abbrs.nth(j)).toHaveAttribute('title', EXPECTED_TITLES[j]);
      const computed = await abbrs.nth(j).evaluate((element) => {
        const style = window.getComputedStyle(element);
        return {
          line: style.textDecorationLine,
          decorationStyle: style.textDecorationStyle,
          cursor: style.cursor,
        };
      });
      expect(computed.line).toContain('underline');
      expect(computed.decorationStyle).toBe('dotted');
      expect(computed.cursor).toBe('help');
    }
  }
}

test('issue2293 freeform', async ({ page }) => {
  // Every page error, in either pass: the proof ends with none.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/buffers', 'user');

  // The planner pass: the table's two tops lines, with the
  // admin-only controls absent.
  await assertTopsLines(page);
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);

  // The non-admin pass: a full reload, signed in again as a
  // NON-ADMIN (role "user") through bootAs with the spec's one
  // /api/** mock. The page still renders its two tops lines, and
  // the admin-only controls are still absent.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('about:blank');
  page.setViewportSize({ width: 1440, height: 900 });
  await bootAs(page, '/#/buffers', 'user');

  await assertTopsLines(page);
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);

  // The page raised no error, in either pass.
  expect(pageErrors).toEqual([]);
});
