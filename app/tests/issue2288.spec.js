// Proving spec for AIERP issue #2288 — the Work queue's figure
// tiles become a panel of their own, and the detail pane's order
// changes: the head, the figure tiles, the remedy section when the
// row has one, the Decision block, the Why block, the service
// level line and the Order quantity block when the row has them,
// then the draft PO section when it shows.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs's auth routes: a Reorder points row D1 (an item
// description, a service level, an order quantity and arithmetic
// in two steps), an Excess row X1 whose remedy is a reduce, and a
// Stockout risk row Y1 whose remedy is an expedite, all at site
// S1 and undecided; empty decision histories, no settings, no ERP
// sources, an empty feed status, and 404 for anything else.
//
// The freeform pass, signed in through app/tests/session.js's
// bootAs as an admin on #/queue, proves the figures and why
// panels, the pane's parts, the figure tiles and decision buttons
// in view without scrolling the pane, the Why block's arithmetic
// and its top separator, and that a second load of
// js/queue-why.js leaves both panels in place — first at
// 1440x900, then again at 1366x768.

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// --- the mocked rows ---------------------------------------------------

const D1_ARITHMETIC = 'ROP = d\u00b7LT + k\u00b7\u03c3_L = 80 + 1.28 \u00d7 20 = 105.6 \u2192 100 units';
const X1_ARITHMETIC = 'Excess = 500 - 100 = 400 units';
const Y1_ARITHMETIC = 'P(stockout) = 0.85 within 14 days';

const D1 = {
  rank: 1,
  category: 'drift',
  direction: 'over',
  units_gap: 40,
  current_reorder_point: 140,
  reorder_point_units: 100,
  mu_l: 80,
  sigma_l: 20,
  k: 1.28,
  safety_stock: 20,
  money_at_stake: 1000,
  service_level: 0.98,
  service_level_source: { source: 'class', abc_class: 'A' },
  order_quantity: {
    basis: 'eoq',
    order_quantity_units: 171,
    cover_days: 85.5,
    recommended_max_units: 230,
    current_order_qty: 50,
    current_max_qty: null,
    order_cost: 50,
    holding_rate: 0.25,
    arithmetic: 'EOQ = sqrt(2 x 90 x 50 / (4.5 x 0.25)) = 171.2 -> 171 units',
  },
  arithmetic: D1_ARITHMETIC,
  item_description: 'Reorder widget',
  item_code: 'D1',
  site_code: 'S1',
  decision: null,
};

const X1 = {
  rank: 1,
  category: 'excess',
  on_hand_units: 500,
  justified_units: 100,
  excess_units: 400,
  months_of_cover: 6.2,
  money_tied_up: 1200,
  remedy: { kind: 'reduce', reason: 'Demand has fallen; cover runs to 2027.' },
  arithmetic: X1_ARITHMETIC,
  item_description: null,
  item_code: 'X1',
  site_code: 'S1',
  decision: null,
};

const Y1 = {
  rank: 1,
  category: 'stockout',
  on_hand_units: 10,
  open_supply_units: 0,
  p_stockout: 0.85,
  lead_time_days: 14,
  days_of_cover: 3.1,
  expected_units_short: 60,
  money_at_risk: 700,
  remedy: {
    kind: 'expedite',
    order_type: 'RO',
    order_nbr: 'PO000123',
    line_nbr: '2',
    expected_on: '2026-12-18',
    supplier_code: 'ACS',
    supplier_name: 'Acme Supply',
    units: 1200,
    reason: 'Cover runs out before the open order lands.',
  },
  arithmetic: Y1_ARITHMETIC,
  item_description: null,
  item_code: 'Y1',
  site_code: 'S1',
  decision: null,
};

const EXPECTED_PARTS = {
  D1: [
    'q-detail-head',
    'q-figures',
    'q-decision',
    'q-why',
    'q-service-level',
    'q-orderqty',
    'queue-draftpo',
  ],
  X1: ['q-detail-head', 'q-figures', 'queue-excess-remedy', 'q-decision', 'q-why'],
  Y1: [
    'q-detail-head',
    'q-figures',
    'queue-remedy',
    'q-decision',
    'q-why',
    'queue-draftpo',
  ],
};

const ARITHMETIC_BY_ROW = { D1: D1_ARITHMETIC, X1: X1_ARITHMETIC, Y1: Y1_ARITHMETIC };

// Mock every /api/* call with one handler, registered before
// bootAs's auth routes, which then answer /api/auth/* ahead of it.
async function mockQueueApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/drift' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: [D1] });
    }
    if (path === '/api/excess' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: [X1] });
    }
    if (path === '/api/stockout' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: [Y1] });
    }
    if (path === '/api/feed/status') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (path === '/api/settings' || path === '/api/erp-sources') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (
      request.method() === 'GET' &&
      (path === '/api/drift/decisions' ||
        path === '/api/excess/decisions' ||
        path === '/api/stockout/decisions')
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The parts of the detail pane, in order: each child of
// .q-detail-inner, by its data-testid or, without one, its first class.
async function detailParts(page) {
  return page.evaluate(() => {
    const inner = document.querySelector('.q-detail-inner');
    if (!inner) {
      return null;
    }
    return Array.from(inner.children).map((child) => {
      const testId = child.getAttribute('data-testid');
      if (testId) {
        return testId;
      }
      const classes = (child.getAttribute('class') || '').trim().split(/\s+/);
      return classes[0] || child.tagName.toLowerCase();
    });
  });
}

// Select a row through its tab: click the tab, then wait for the
// row to be the selected one.
async function selectThroughTab(page, tab, item) {
  await page.click('.q-tab[data-kind="' + tab + '"]');
  await expect(page.locator('.q-row[data-item="' + item + '"]')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.locator('.q-detail-title')).toHaveText(item);
}

// Whether every element matching the selector lies inside the
// visible part of the pane with the pane not scrolled: its box,
// cut at the window's bottom.
async function insideVisiblePane(page, selector) {
  return page.evaluate((selector) => {
    const pane = document.querySelector('.q-detail');
    pane.scrollTop = 0;
    const paneRect = pane.getBoundingClientRect();
    const visibleBottom = Math.min(paneRect.bottom, window.innerHeight);
    return Array.from(document.querySelectorAll(selector)).map((element) => {
      const rect = element.getBoundingClientRect();
      return (
        rect.top >= paneRect.top &&
        rect.bottom <= visibleBottom &&
        rect.left >= paneRect.left &&
        rect.right <= paneRect.right
      );
    });
  }, selector);
}

// The Why block's arithmetic and its top separator, against the
// Decision block's.
async function whyAndDecisionStyles(page) {
  return page.evaluate(() => {
    const why = document.querySelector('section.q-why');
    const decision = document.querySelector('section.q-decision');
    const borderOf = (element) => {
      const style = getComputedStyle(element);
      return {
        width: style.borderTopWidth,
        style: style.borderTopStyle,
        color: style.borderTopColor,
        paddingTop: style.paddingTop,
      };
    };
    return {
      arithmetic: why ? why.querySelector('.q-arithmetic').textContent : null,
      why: why ? borderOf(why) : null,
      decision: decision ? borderOf(decision) : null,
    };
  });
}

test('issue2288 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });

  await mockQueueApi(page);
  await bootAs(page, '#/queue', 'admin');

  // The figures and why panels: seven functions in order, and the
  // figures panel's click and input answer false.
  const panelFns = ['attach', 'render', 'load', 'clear', 'reset', 'click', 'input'];
  expect(await page.evaluate(() => Object.keys(window.QueuePanels.figures))).toEqual(panelFns);
  expect(await page.evaluate(() => Object.keys(window.QueuePanels.why))).toEqual(panelFns);
  expect(await page.evaluate(() => window.QueuePanels.figures.click())).toBe(false);
  expect(await page.evaluate(() => window.QueuePanels.figures.input())).toBe(false);

  // Each row, through its tab, at 1440x900 and again at 1366x768.
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    for (const [tab, item] of [
      ['drift', 'D1'],
      ['excess', 'X1'],
      ['stockout', 'Y1'],
    ]) {
      await selectThroughTab(page, tab, item);
      expect(await detailParts(page), item + ' parts at ' + viewport.width + 'x' + viewport.height).toEqual(
        EXPECTED_PARTS[item],
      );

      const styles = await whyAndDecisionStyles(page);
      expect(styles.arithmetic, item + ' arithmetic').toBe(ARITHMETIC_BY_ROW[item]);
      expect(styles.decision.width, item + ' decision border width').toBe('1px');
      expect(styles.decision.style, item + ' decision border style').toBe('solid');
      expect(styles.why, item + ' why separator').toEqual(styles.decision);

      // With the pane not scrolled, the figure tiles and the
      // decision buttons lie inside the visible part of the pane.
      expect(await insideVisiblePane(page, '.q-figure-tile'), item + ' figure tiles').toEqual([
        true,
        true,
      ]);
      for (const button of ['#q-accept', '#q-dismiss', '#q-snooze']) {
        expect(await insideVisiblePane(page, button), item + ' ' + button).toEqual([true]);
      }
    }
  }

  // A second load leaves both panels in place, and D1 reads as before.
  await page.evaluate(() => {
    window.__issue2288FiguresPanel = window.QueuePanels.figures;
    window.__issue2288WhyPanel = window.QueuePanels.why;
  });
  await page.addScriptTag({ url: 'js/queue-why.js' });
  expect(
    await page.evaluate(() => window.QueuePanels.figures === window.__issue2288FiguresPanel),
  ).toBe(true);
  expect(
    await page.evaluate(() => window.QueuePanels.why === window.__issue2288WhyPanel),
  ).toBe(true);
  await selectThroughTab(page, 'drift', 'D1');
  expect(await detailParts(page), 'D1 parts after second load').toEqual(EXPECTED_PARTS.D1);

  // The page raised no error.
  expect(pageErrors).toEqual([]);
});
