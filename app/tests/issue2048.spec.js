// Proving spec for AIERP issue #2048 — the two supplier pickers of the
// Suppliers screen name themselves, the current row of the service
// curve marks itself, and the focus ring in the dark sidebar (the top
// bar at narrow widths) is visible: the pale accent, not the accent.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with one page.route('**/api/**', handler), registered
// before bootAs's own auth routes (app/tests/session.js; Playwright
// answers the last-registered match first). Every call but the named
// GETs answers 404: GET /api/suppliers/performance answers two
// suppliers, S-01 and S-02, for whatever window is asked; GET
// /api/supplier-risk answers no supplier; GET /api/second-sources no
// item; GET /api/supplier-terms one row, ITEM-A; GET /api/suppliers
// answers AA Services (acumatica, 7117) and Odoo Parts (odoo, 42);
// GET /api/supplier-order-minimums one minimum, 2,500 for AA
// Services; GET /api/settings, /api/erp-mappings and
// /api/purchase-budgets answer []; and GET /api/service-levels/curve
// two classes, A and C, of three points each — A's second point and
// C's third current. The sign-in goes through bootAs in
// app/tests/session.js, as an admin on #/suppliers at 1440x900, and
// every page error is recorded.
//
// Proves:
//   * the pickers: both the order minimums' supplier select
//     ([data-testid="suppliers-minimum-supplier"]) and the supplier
//     terms' supplier select ([data-testid="suppliers-terms-supplier"])
//     show, and each one's own name is "Supplier" — its
//     aria-labelledby text, else its aria-label, else the words of its
//     <label> (not the text of the select inside it; a title, a
//     placeholder or the chosen option do not count) — and the
//     minimums picker still offers "Choose a supplier", "AA Services
//     (acumatica)" and "Odoo Parts (odoo)";
//   * the ring on the sidebar: the first sidebar button
//     (.sidebar .nav-btn), reached by Tab (a keyboard focus, so the
//     button matches :focus-visible), has a solid outline of at least
//     2 px whose colour carries at least 3:1 contrast against the
//     sidebar's background, and Tab moves the focus to the next
//     sidebar button;
//   * the ring in the screen: [data-testid="suppliers-window"],
//     reached by Tab, tabs on to a control outside the sidebar that
//     matches :focus-visible with the accent's outline, rgb(29, 78,
//     216);
//   * the current level: on Settings, each of the two
//     [data-testid="service-curve-class"] blocks carries three
//     [data-testid="service-curve-point"] rows, in each block exactly
//     one row has is-current — its level reads "(now)" and it carries
//     aria-current="true" — and every other row's aria-current is
//     absent or false;
//   * the top bar: at 390x844 the sidebar ring check repeats with the
//     same result, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2048 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// The suppliers list GET /api/suppliers answers, in the answer's
// order: AA Services (acumatica, 7117) and Odoo Parts (odoo, 42).
const SUPPLIERS = [
  {
    id: 's-7117',
    supplier_code: '7117',
    vendor_code: 'AASERVICES',
    name: 'AA Services',
    status: 'active',
    source_system: 'acumatica',
    synced_at: '2026-12-01T08:00:00+00:00',
  },
  {
    id: 's-42',
    supplier_code: '42',
    vendor_code: null,
    name: 'Odoo Parts',
    status: 'active',
    source_system: 'odoo',
    synced_at: '2026-12-01T08:00:00+00:00',
  },
];

// The performance answer: the two suppliers S-01 and S-02, for
// whatever window the request asks — the window echoed as asked.
function performanceAnswer(windowDays) {
  return {
    as_of: '2026-12-08',
    window_days: windowDays,
    suppliers: [
      {
        supplier_code: 'S-01',
        supplier_name: 'S-01',
        vendor_code: 'V-01',
        receipts: 30,
        with_promise: 30,
        on_time: 28,
        late: 2,
        on_time_rate: 0.93,
        avg_days_late: 1.5,
        max_days_late: 4,
        avg_lead_time_days: 8.2,
        p90_lead_time_days: 12,
        last_received_on: '2026-12-01',
      },
      {
        supplier_code: 'S-02',
        supplier_name: 'S-02',
        vendor_code: 'V-02',
        receipts: 20,
        with_promise: 20,
        on_time: 18,
        late: 2,
        on_time_rate: 0.9,
        avg_days_late: 2.2,
        max_days_late: 5,
        avg_lead_time_days: 10.1,
        p90_lead_time_days: 15,
        last_received_on: '2026-11-27',
      },
    ],
  };
}

// The one minimum GET /api/supplier-order-minimums answers: 2,500 for
// AA Services.
const MINIMUMS = [
  {
    id: 1,
    source_system: 'acumatica',
    supplier_code: '7117',
    amount: 2500,
    updated_at: '2026-12-01T09:00:00+00:00',
    updated_by: 'admin1',
  },
];

// The one terms row GET /api/supplier-terms answers.
const TERMS = [
  {
    item_code: 'ITEM-A',
    min_order_qty: 10,
    lot_size: 20,
    max_order_qty: 100,
    lead_time_days: 7,
    is_default: true,
  },
];

// One point of the curve answer.
function curvePoint(level, units, value, holding, delta, current) {
  return {
    level: level,
    safety_stock_units: units,
    safety_stock_value: value,
    holding_cost: holding,
    holding_cost_delta: delta,
    current: current,
  };
}

// The curve answer GET /api/service-levels/curve serves: two classes,
// A and C, of three points each — A's second point and C's third are
// current.
const CURVE = {
  by_class: true,
  holding_rate: 0.25,
  service_target: 'fill_rate',
  classes: [
    {
      abc_class: 'A',
      item_sites: 120,
      current_level: 0.97,
      points: [
        curvePoint(0.95, 400, 8000, 2000, null, false),
        curvePoint(0.97, 600, 12000, 3000, 1000, true),
        curvePoint(0.99, 900, 18000, 4500, 1500, false),
      ],
    },
    {
      abc_class: 'C',
      item_sites: 40,
      current_level: 0.95,
      points: [
        curvePoint(0.85, 10, 200, 50, null, false),
        curvePoint(0.9, 30, 600, 150, 100, false),
        curvePoint(0.95, 60, 1200, 300, 150, true),
      ],
    },
  ],
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. Every call
// but the named GETs answers 404.
async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (path === '/api/suppliers/performance') {
      const windowDays = Number(url.searchParams.get('window_days') || 365);
      return route.fulfill({ status: 200, json: performanceAnswer(windowDays) });
    }
    if (path === '/api/supplier-risk') {
      return route.fulfill({ status: 200, json: { suppliers: [] } });
    }
    if (path === '/api/second-sources') {
      return route.fulfill({ status: 200, json: { items: [] } });
    }
    if (path === '/api/supplier-terms') {
      return route.fulfill({ status: 200, json: TERMS });
    }
    if (path === '/api/suppliers') {
      return route.fulfill({ status: 200, json: SUPPLIERS });
    }
    if (path === '/api/supplier-order-minimums') {
      return route.fulfill({ status: 200, json: MINIMUMS });
    }
    if (
      path === '/api/settings' ||
      path === '/api/erp-mappings' ||
      path === '/api/purchase-budgets'
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/service-levels/curve') {
      return route.fulfill({ status: 200, json: CURVE });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// Press Tab until the focus reaches a control matching the selector
// — the first such control when first is set, whichever control
// holds the focus now: the walk wraps at the end of the document, so
// any starting focus arrives at the target.
async function tabTo(page, selector, first = false, cap = 300) {
  for (let i = 0; i < cap; i += 1) {
    await page.keyboard.press('Tab');
    const reached = await page.evaluate(
      ({ selector: sel, first: isFirst }) => {
        const el = document.activeElement;
        return (
          el !== null &&
          typeof el.matches === 'function' &&
          el.matches(sel) &&
          (!isFirst || el === document.querySelector(sel))
        );
      },
      { selector, first },
    );
    if (reached) {
      return;
    }
  }
  throw new Error('Tab did not move the focus to the expected control');
}

// The WCAG contrast ratio of two rgb()/rgba() colours, as computed
// styles report them.
function contrast(colorA, colorB) {
  const parts = (color) => {
    const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
    if (!match) {
      throw new Error('unparseable colour: ' + color);
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])];
  };
  const luminance = (values) => {
    const channel = (value) => {
      const scaled = value / 255;
      return scaled <= 0.04045
        ? scaled / 12.92
        : Math.pow((scaled + 0.055) / 1.055, 2.4);
    };
    return (
      0.2126 * channel(values[0]) +
      0.7152 * channel(values[1]) +
      0.0722 * channel(values[2])
    );
  };
  const a = luminance(parts(colorA));
  const b = luminance(parts(colorB));
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

// The control's own name, the way the criteria read it: its
// aria-labelledby text, else its aria-label, else the words of its
// <label> — a label for= its id or one wrapping it, the text of the
// control inside it not counted. A title, a placeholder or the chosen
// option do not count; null when the control names itself no way.
async function ownName(page, testId) {
  return page.evaluate((id) => {
    const el = document.querySelector('[data-testid="' + id + '"]');
    if (!el) {
      return null;
    }
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby !== null) {
      let text = '';
      for (const part of labelledby.trim().split(/\s+/)) {
        const node = document.getElementById(part);
        if (node) {
          text += ' ' + node.textContent;
        }
      }
      text = text.replace(/\s+/g, ' ').trim();
      if (text !== '') {
        return text;
      }
    }
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel !== null && ariaLabel.trim() !== '') {
      return ariaLabel.trim();
    }
    const labelWords = (label) => {
      let text = '';
      const walk = (node) => {
        if (node === el) {
          return; // the control's own text does not count
        }
        if (node.nodeType === Node.TEXT_NODE) {
          text += ' ' + node.nodeValue;
          return;
        }
        for (const child of node.childNodes) {
          walk(child);
        }
      };
      walk(label);
      return text.replace(/\s+/g, ' ').trim();
    };
    for (const label of document.querySelectorAll('label')) {
      const associated =
        (el.id !== '' && label.htmlFor === el.id) || label.contains(el);
      if (associated) {
        const words = labelWords(label);
        if (words !== '') {
          return words;
        }
      }
    }
    return null;
  }, testId);
}

// The sidebar ring at whatever width the page holds: Tab to the first
// sidebar button, check the ring while the keyboard focus is there —
// solid, at least 2 px, at least 3:1 against the sidebar's ground —
// then Tab on to the next sidebar button.
async function expectSidebarRing(page) {
  await tabTo(page, '.sidebar .nav-btn', true);
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    const style = getComputedStyle(el);
    return {
      focusVisible: el.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidthPx: parseFloat(style.outlineWidth),
      outlineColor: style.outlineColor,
      sidebarBackground: getComputedStyle(
        document.querySelector('.sidebar'),
      ).backgroundColor,
    };
  });
  expect(ring.focusVisible).toBe(true);
  expect(ring.outlineStyle).toBe('solid');
  expect(ring.outlineWidthPx).toBeGreaterThanOrEqual(2);
  expect(contrast(ring.outlineColor, ring.sidebarBackground)).toBeGreaterThanOrEqual(3);
  await page.keyboard.press('Tab');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const buttons = document.querySelectorAll('.sidebar .nav-btn');
        return buttons.length > 1 && document.activeElement === buttons[1];
      }),
    )
    .toBe(true);
}

test('issue2048 freeform', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  // --- The pickers ---------------------------------------------------
  const minimumSelect = page.locator('[data-testid="suppliers-minimum-supplier"]');
  const termsSelect = page.locator('[data-testid="suppliers-terms-supplier"]');
  await expect(minimumSelect).toBeVisible();
  await expect(termsSelect).toBeVisible();
  expect(await ownName(page, 'suppliers-minimum-supplier')).toBe('Supplier');
  expect(await ownName(page, 'suppliers-terms-supplier')).toBe('Supplier');

  // The minimums picker still offers its own words, in order — the
  // three named options as an in-order run of the option texts.
  const minimumOptions = await minimumSelect.locator('option').allTextContents();
  let cursor = -1;
  for (const expected of [
    'Choose a supplier',
    'AA Services (acumatica)',
    'Odoo Parts (odoo)',
  ]) {
    const index = minimumOptions.indexOf(expected, cursor + 1);
    expect(
      index,
      'the minimums picker offers "' + expected + '" in its options',
    ).toBeGreaterThan(cursor);
    cursor = index;
  }

  // --- The ring on the sidebar ---------------------------------------
  await expectSidebarRing(page);

  // --- The ring in the screen ----------------------------------------
  await tabTo(page, '[data-testid="suppliers-window"]');
  await page.keyboard.press('Tab');
  const screen = await page.evaluate(() => {
    const el = document.activeElement;
    return {
      inSidebar: el.closest('.sidebar') !== null,
      focusVisible: el.matches(':focus-visible'),
      outlineColor: getComputedStyle(el).outlineColor,
    };
  });
  expect(screen.inSidebar).toBe(false);
  expect(screen.focusVisible).toBe(true);
  expect(screen.outlineColor).toBe('rgb(29, 78, 216)');

  // --- The current level ----------------------------------------------
  await page.click('.nav-btn[data-view="settings"]');
  const classBlocks = page.locator('[data-testid="service-curve-class"]');
  await expect(classBlocks).toHaveCount(2);
  for (let i = 0; i < 2; i += 1) {
    const block = classBlocks.nth(i);
    const points = block.locator('[data-testid="service-curve-point"]');
    await expect(points).toHaveCount(3);
    const current = block.locator(
      '[data-testid="service-curve-point"].is-current',
    );
    await expect(current).toHaveCount(1);
    await expect(current.locator('.service-curve-level')).toHaveText(
      /\(now\)$/,
    );
    expect(await current.getAttribute('aria-current')).toBe('true');
    const others = block.locator(
      '[data-testid="service-curve-point"]:not(.is-current)',
    );
    expect(await others.count()).toBe(2);
    for (let j = 0; j < (await others.count()); j += 1) {
      const ariaCurrent = await others.nth(j).getAttribute('aria-current');
      expect(ariaCurrent === null || ariaCurrent === 'false').toBe(true);
    }
  }

  // --- The top bar ------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await expectSidebarRing(page);

  expect(errors).toEqual([]);
});
