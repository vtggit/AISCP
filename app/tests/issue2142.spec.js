// Proving spec for AIERP issue #2142 — the no-rows state of the
// Across ERPs view (#/across). With zero matched rows the list
// region holds the shared empty state alone — the .empty-state div
// with the test id across-empty, its heading "No items matched
// across ERPs", its sentence about an ERP code mapping in Settings,
// and its link "Set up the ERP code mappings" to #/settings: the
// count line and the limits do not show then. With rows again, the
// count, the limits and the list show and the state does not.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/cross-erp/items answers the rows the pass set —
// none at first — and is counted, GET /api/erp-currencies answers
// the USD reporting currency with no sources, GET /api/settings
// answers [], and every other call — any call other than a GET
// included — answers 404 {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/across at 1440x900, and records every
// page error: it checks the state (which fills the body and centres
// its parts in it), then clicks the state's link (the Settings view
// takes over at #/settings, a window marker set before the click
// still set), then gives the comparison one matched item that is
// not an opportunity (going back to #/across reads it again: one
// card, the count and the limits, no state), and finally Refresh
// with no rows again (the state shows, alone, and the page raises
// no error).
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2142 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The as-of the comparison answer carries (the screen does not read
// it, but the answer is complete the way the API's is).
const AS_OF = '2026-11-05';

const EMPTY_TITLE = 'No items matched across ERPs';
const EMPTY_TEXT =
  'An item appears here once an ERP code mapping in Settings pairs its code in one ERP with its code in the other.';
const EMPTY_LINK_LABEL = 'Set up the ERP code mappings';

// The one-row answer: one matched item that is not an opportunity.
const ONE_ROW = {
  source_code: 'MATCHED-1',
  target_code: 'MATCHED-1O',
  description: 'Flange DN80',
  sides: [
    {
      source_system: 'acumatica',
      item_code: 'MATCHED-1',
      sites: [
        {
          site_code: '154',
          on_hand_units: 400,
          daily_demand: 8,
          days_of_cover: 50,
          status: 'ok',
          reorder_point_units: 80,
          suggested_order_quantity: 0,
          stockout_category: null,
          excess_units: 0,
        },
      ],
      on_hand_units: 400,
    },
    {
      source_system: 'odoo',
      item_code: 'MATCHED-1O',
      sites: [
        {
          site_code: 'WH',
          on_hand_units: 350,
          daily_demand: 7,
          days_of_cover: 50,
          status: 'ok',
          reorder_point_units: 60,
          suggested_order_quantity: 0,
          stockout_category: null,
          excess_units: 0,
        },
      ],
      on_hand_units: 350,
    },
  ],
  opportunity: false,
  short_side: null,
  excess_side: null,
};

test('issue2142 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const rows = { current: [] };
  const reads = { items: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/cross-erp/items') {
      reads.items += 1;
      return route.fulfill({
        status: 200,
        json: { as_of: AS_OF, rows: rows.current },
      });
    }
    if (url.pathname === '/api/erp-currencies') {
      return route.fulfill({
        status: 200,
        json: { reporting_currency: 'USD', sources: [] },
      });
    }
    if (url.pathname === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/across', 'admin');

  const state = page.locator(
    '#across-root .across-body [data-testid="across-empty"]',
  );
  const anchor = state.locator('a');
  const count = page.locator('[data-testid="across-count"]');
  const limits = page.locator('[data-testid="across-limits"]');
  const cards = page.locator('[data-testid="across-item"]');

  // The body's children, each read as its test id or else its first
  // class.
  const bodyChildren = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelector('#across-root .across-body').children,
      ).map((child) => {
        const testId = child.getAttribute('data-testid');
        if (testId) return testId;
        const firstClass = (child.className || '').trim().split(/\s+/)[0];
        return firstClass || child.tagName.toLowerCase();
      }),
    );

  // The whole state, held or not: visible with the exact class, its
  // heading, its sentence, its link and the body holding it alone.
  const stateShown = () =>
    page.evaluate((expected) => {
      const body = document.querySelector('#across-root .across-body');
      if (!body) return false;
      const el = body.querySelector('[data-testid="across-empty"]');
      if (!el || el.getAttribute('class') !== 'empty-state') return false;
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return false;
      const title = el.querySelector('h2.empty-state-title');
      const text = el.querySelector('p.empty-state-text');
      const link = el.querySelector('a');
      if (!title || !text || !link) return false;
      if (title.textContent !== expected.title) return false;
      if (text.textContent !== expected.text) return false;
      if (link.className !== 'empty-state-link') return false;
      if (link.getAttribute('href') !== '#/settings') return false;
      if (link.textContent !== expected.label) return false;
      const kids = Array.from(body.children).map((child) => {
        const testId = child.getAttribute('data-testid');
        if (testId) return testId;
        const firstClass = (child.className || '').trim().split(/\s+/)[0];
        return firstClass || child.tagName.toLowerCase();
      });
      return kids.length === 1 && kids[0] === 'across-empty';
    }, { title: EMPTY_TITLE, text: EMPTY_TEXT, label: EMPTY_LINK_LABEL });

  /* ------------------- no rows: the empty state --------------------- */
  await expect.poll(() => reads.items).toBe(1);
  await expect.poll(stateShown).toBe(true);
  await expect(state).toBeVisible();
  expect(await state.getAttribute('class')).toBe('empty-state');
  await expect(state.locator('h2.empty-state-title')).toHaveText(EMPTY_TITLE);
  await expect(state.locator('p.empty-state-text')).toHaveText(EMPTY_TEXT);
  await expect(anchor).toHaveCount(1);
  await expect(anchor).toHaveClass('empty-state-link');
  expect(await anchor.getAttribute('href')).toBe('#/settings');
  await expect(anchor).toHaveText(EMPTY_LINK_LABEL);
  expect(await bodyChildren()).toEqual(['across-empty']);
  // The count and the limits do not show then, and no card does.
  await expect(count).toHaveCount(0);
  await expect(limits).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  // The old note's words are gone from the view.
  await expect(page.locator('#view-across')).not.toContainText(
    'No items are matched',
  );
  expect(pageErrors).toEqual([]);

  // It fills the body: the body is more than 200 px tall, the state
  // takes more than 90% of its height, and the state's parts, taken
  // together, are centred within 10% across the body and within 10%
  // down it.
  const geom = await page.evaluate(() => {
    const body = document.querySelector('#across-root .across-body');
    const el = body.querySelector('[data-testid="across-empty"]');
    const bodyBox = body.getBoundingClientRect();
    const stateBox = el.getBoundingClientRect();
    const parts = Array.from(el.children).map((child) =>
      child.getBoundingClientRect(),
    );
    const left = Math.min(...parts.map((box) => box.left));
    const right = Math.max(...parts.map((box) => box.right));
    const top = Math.min(...parts.map((box) => box.top));
    const bottom = Math.max(...parts.map((box) => box.bottom));
    return {
      bodyW: bodyBox.width,
      bodyH: bodyBox.height,
      bodyCx: bodyBox.left + bodyBox.width / 2,
      bodyCy: bodyBox.top + bodyBox.height / 2,
      stateH: stateBox.height,
      partsCx: (left + right) / 2,
      partsCy: (top + bottom) / 2,
    };
  });
  expect(geom.bodyH).toBeGreaterThan(200);
  expect(geom.stateH).toBeGreaterThan(0.9 * geom.bodyH);
  expect(Math.abs(geom.partsCx - geom.bodyCx)).toBeLessThanOrEqual(
    0.1 * geom.bodyW,
  );
  expect(Math.abs(geom.partsCy - geom.bodyCy)).toBeLessThanOrEqual(
    0.1 * geom.bodyH,
  );

  /* --------------------------- the link ----------------------------- */
  await page.evaluate(() => {
    window.__issue2142Marker = true;
  });
  await anchor.click();
  await expect(page).toHaveURL(/#\/settings$/);
  await expect(page.locator('#view-settings')).toHaveClass(/is-active/);
  expect(await page.evaluate(() => window.__issue2142Marker)).toBe(true);

  /* ------------------------ one row again --------------------------- */
  rows.current = [ONE_ROW];
  await page.click('.nav-btn[data-view="across"]');
  await expect.poll(() => reads.items).toBe(2);
  await expect(cards).toHaveCount(1);
  expect(await bodyChildren()).toEqual([
    'across-count',
    'across-limits',
    'across-list',
  ]);
  await expect(count).toHaveText(
    'No item is short in one ERP with excess in the other.',
  );
  await expect(limits.locator('p')).toHaveCount(2);
  await expect(state).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* --------------------- Refresh: no rows again --------------------- */
  rows.current = [];
  await page.click('[data-testid="across-refresh"]');
  await expect.poll(() => reads.items).toBe(3);
  await expect.poll(stateShown).toBe(true);
  expect(await bodyChildren()).toEqual(['across-empty']);
  await expect(count).toHaveCount(0);
  await expect(limits).toHaveCount(0);
  await expect(cards).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
