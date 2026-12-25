// Proving spec for AIERP issue #2240 — Expedite and Buffers draw
// through Shared.placeKeeper, the Work queue's downloads regain
// focus, and a proposed factor says when its forecast is a
// corrected one.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: the expedite lines and the supplier-risk answer (held
// back once, and again after a reload), the buffers plan, zones,
// candidates, adjustments, proposals and record, and the Work
// queue's lists and exports. Sign-in is through bootAs from
// app/tests/session.js as an admin at 1280x720, with the keyboard
// driving every control. Focus and scroll are read in one
// page.evaluate and repeated with expect.poll. The pass ends with
// a second pass in the same test after a full reload, signed in as
// a NON-ADMIN (role 'user'): the buffers table still renders and
// the admin-only controls are absent.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2240 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs, signIn } = require('./session');

test.setTimeout(120000);

// ------------------------------------------------------------------
// Data
// ------------------------------------------------------------------

function expediteLine(overrides) {
  return Object.assign(
    {
      order_nbr: 'PO-0',
      line_nbr: 1,
      order_type: 'purchase',
      item_code: 'EXP-0',
      item_description: 'Expedite item',
      site_code: 'SITE-0',
      supplier_name: 'Supplier',
      supplier_code: 'SUP-0',
      supplier_on_time_rate: 0.9,
      promised_on: '2026-12-20',
      days_late: 0,
      open_units: 10,
      open_value: 1000,
      days_of_cover: 5,
      projected_stockout_on: '2026-12-25',
      reasons: ['late'],
    },
    overrides,
  );
}

// Thirty lines: indices 9 and 10 (lines 10 and 11) are two lines
// of one Odoo order, differing only in line number.
const EXPEDITE_LINES = [];
for (let i = 0; i < 30; i += 1) {
  EXPEDITE_LINES.push(
    expediteLine({
      order_nbr: 'PO-' + i,
      line_nbr: 1,
      item_code: 'EXP-' + i,
      site_code: 'SITE-' + (i % 3),
      supplier_name: 'Supplier ' + i,
      supplier_code: 'SUP-' + i,
      days_late: i % 2 === 0 ? 3 : 0,
      reasons: i % 2 === 0 ? ['late'] : ['after_stockout'],
    }),
  );
}
EXPEDITE_LINES[9] = expediteLine({
  order_nbr: 'ODOO-100',
  line_nbr: 1,
  order_type: 'sale.order',
  item_code: 'EXP-09',
  supplier_code: 'SUP-9',
  reasons: ['late'],
  days_late: 2,
});
EXPEDITE_LINES[10] = expediteLine({
  order_nbr: 'ODOO-100',
  line_nbr: 2,
  order_type: 'sale.order',
  item_code: 'EXP-10',
  supplier_code: 'SUP-10',
  reasons: ['after_stockout'],
  days_late: 0,
});
const EXPEDITE_ROW_11 = 'sale.order ODOO-100 2';

function bufferRow(index, overrides) {
  return Object.assign(
    {
      item_code: 'BF-' + String(index).padStart(2, '0'),
      site_code: 'SITE-' + index,
      red: 10,
      yellow: 20,
      green: 30,
      top_of_red: 10,
      top_of_yellow: 30,
      top_of_green: 60,
      net_flow: 25,
      planning_zone: 'yellow',
      order_signal: index < 4,
      suggested_order_units: 5,
      on_hand: 12,
      on_hand_status: 'ok',
      planning_priority_pct: 16,
      adjustment_factor: 1,
    },
    overrides,
  );
}

const PLAN_ROWS_0 = [];
for (let i = 0; i < 14; i += 1) PLAN_ROWS_0.push(bufferRow(i));
const bufferKey = (row) => row.item_code + '\u0001' + row.site_code;
const bufferRowName = (row) => 'buffer ' + bufferKey(row);

const CANDIDATES_0 = [
  { item_code: 'CAND-1', site_code: 'S1', abc_class: 'A', annual_value: 50000, dlt_days: 21, reason: 'A class' },
  { item_code: 'CAND-2', site_code: 'S2', abc_class: 'B', annual_value: 8000, dlt_days: 14, reason: 'B class' },
  { item_code: 'CAND-3', site_code: 'S3', abc_class: 'B', annual_value: 6000, dlt_days: 12, reason: 'B class' },
];

const ADJUSTMENTS_0 = [
  { id: 'adj-1', item_code: 'BF-00', site_code: 'SITE-0', start_on: '2026-11-01', end_on: '2026-11-30', factor: 1.2, note: 'first' },
  { id: 'adj-2', item_code: null, site_code: null, start_on: '2026-12-01', end_on: '2026-12-31', factor: 1.5, note: 'second' },
  { id: 'adj-3', item_code: 'BF-02', site_code: 'SITE-2', start_on: '2027-01-01', end_on: '2027-01-31', factor: 0.8, note: 'third' },
];

const PROPOSALS = [
  {
    item_code: 'PROP-1', site_code: 'S1', start_on: '2026-11-21', end_on: '2026-12-20',
    adu_base: 12.5, forecast_daily: 17.2, uncorrected_daily: 29.2, factor: 1.4, existing_factor: null,
  },
  {
    item_code: 'PROP-2', site_code: 'S2', start_on: '2026-12-21', end_on: '2027-01-19',
    adu_base: 5.0, forecast_daily: 8.0, factor: 0.9, existing_factor: 1.2,
  },
];

const DRIFT_ROWS = [
  {
    rank: 1, category: 'drift', direction: 'under', units_gap: -120, money_at_stake: 9600.0,
    unit_cost: 4.5, notes: [], reorder_point: 950.0, reorder_point_units: 950, safety_stock: 210.0,
    arithmetic: 'ROP = 700 + 1.645 x 127.6 = 950.0', current_reorder_point: 830, mu_l: 700,
    sigma_l: 127.6, k: 1.645, item_code: 'Q-D1', site_code: 'S1', as_of: '2026-12-24',
    decision: null, decision_lapsed: false,
  },
  {
    rank: 2, category: 'drift', direction: 'over', units_gap: 40, money_at_stake: 3200.0,
    unit_cost: 8.0, notes: [], reorder_point: 250.0, reorder_point_units: 250, safety_stock: 60.0,
    arithmetic: 'ROP = 190 + 1.28 x 47 = 250.2', current_reorder_point: 290, mu_l: 190,
    sigma_l: 47, k: 1.28, item_code: 'Q-D2', site_code: 'S1', as_of: '2026-12-24',
    decision: null, decision_lapsed: false,
  },
];
const EXCESS_ROWS = [
  {
    rank: 1, category: 'excess', item_code: 'Q-X1', site_code: 'S1', on_hand_units: 4200,
    unit_cost: 4.5, months_of_cover: 4.7, justified_units: 3500, excess_units: 700,
    money_tied_up: 18900.0, as_of: '2026-12-24', notes: [], arithmetic: 'excess = 4200 - 3500',
    decision: null, decision_lapsed: false,
  },
];
const STOCKOUT_ROWS = [
  {
    rank: 1, category: 'likely', item_code: 'Q-S1', site_code: 'S1', on_hand_units: 250,
    open_supply_units: 100, unit_cost: 4.5, lead_time_days: 21, p_stockout: 0.72,
    days_of_cover: 2.4, projected_stockout_on: '2026-11-02', expected_units_short: 170,
    money_at_risk: 765.0, as_of: '2026-12-24', notes: [], arithmetic: 'cover 2.4 days',
    decision: null, decision_lapsed: false,
  },
];

const CSV_BODIES = {
  '/api/drift/export.csv': 'item_code,site_code\nQ-D1,S1\n',
  '/api/excess/export.csv': 'item_code,site_code\nQ-X1,S1\n',
  '/api/stockout/export.csv': 'item_code,site_code\nQ-S1,S1\n',
  '/api/recommendations/export.csv': 'item_code,site_code\nQ-D1,S1\n',
};

// ------------------------------------------------------------------
// Mock API
// ------------------------------------------------------------------

async function mockApi(page) {
  const ctrl = {
    planRows: PLAN_ROWS_0.map((row) => ({ ...row })),
    candidatesRows: CANDIDATES_0.map((row) => ({ ...row })),
    adjustmentsRows: ADJUSTMENTS_0.map((row) => ({ ...row })),
    holdRisk: true,
    heldRisk: [],
    holdPlanNext: false,
    heldPlan: [],
    holdCsvNext: false,
    heldCsv: [],
    holdAdjustPostNext: false,
    heldAdjustPost: [],
    refuseNextExpedite: false,
    removeNextStatus: null,
    designateNextStatus: null,
    csvFailNext: null,
    sent: [],
  };

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (['PUT', 'POST', 'DELETE'].includes(request.method())) {
      let body = null;
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = null;
      }
      ctrl.sent.push({ method: request.method(), path: path + url.search, body });
    }
    if (request.method() === 'GET' && path === '/api/expedite') {
      if (ctrl.refuseNextExpedite) {
        ctrl.refuseNextExpedite = false;
        return route.fulfill({ status: 500, json: { detail: 'Expedite refused.' } });
      }
      return route.fulfill({ status: 200, json: { as_of: '2026-12-18', lines: EXPEDITE_LINES, stale_excluded: 0 } });
    }
    if (request.method() === 'GET' && path === '/api/supplier-risk') {
      if (ctrl.holdRisk) {
        ctrl.holdRisk = false;
        ctrl.heldRisk.push(route);
        return undefined;
      }
      return route.fulfill({
        status: 200,
        json: { suppliers: [{ supplier_code: 'SUP-10', risk: 'high', late: true, variable: false, sole_source: false }] },
      });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/plan') {
      if (ctrl.holdPlanNext) {
        ctrl.holdPlanNext = false;
        ctrl.heldPlan.push(route);
        return undefined;
      }
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18', rows: ctrl.planRows,
          summary: { signals: 4, stocked_out: 0, critical: 0, low: 0 },
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/zones') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          rows: ctrl.planRows.map((row) => ({ item_code: row.item_code, site_code: row.site_code, status: 'ok' }))
            .concat([{ item_code: 'UNSIZED-1', site_code: 'SITE-9', status: 'no_demand' }]),
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/candidates') {
      return route.fulfill({ status: 200, json: { rows: ctrl.candidatesRows } });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/adjustments/proposals') {
      return route.fulfill({ status: 200, json: { proposals: PROPOSALS } });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/adjustments/record') {
      return route.fulfill({ status: 200, json: { saved: 1, with_proposal: 1, taken: 1, below: 0, above: 0 } });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/adjustments') {
      return route.fulfill({ status: 200, json: ctrl.adjustmentsRows });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/performance') {
      return route.fulfill({ status: 200, json: { rows: [] } });
    }
    if (request.method() === 'DELETE' && path === '/api/ddmrp/buffers') {
      if (ctrl.removeNextStatus) {
        const status = ctrl.removeNextStatus;
        ctrl.removeNextStatus = null;
        return route.fulfill({ status, json: { detail: 'No such buffer.' } });
      }
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      ctrl.planRows = ctrl.planRows.filter((row) => !(row.item_code === item && row.site_code === site));
      return route.fulfill({ status: 204 });
    }
    if (request.method() === 'PUT' && path === '/api/ddmrp/buffers') {
      if (ctrl.designateNextStatus) {
        const status = ctrl.designateNextStatus;
        ctrl.designateNextStatus = null;
        return route.fulfill({ status, json: { detail: 'Not found.' } });
      }
      let body = {};
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = {};
      }
      ctrl.candidatesRows = ctrl.candidatesRows.filter(
        (row) => !(row.item_code === body.item_code && row.site_code === body.site_code),
      );
      return route.fulfill({ status: 200, json: {} });
    }
    if (request.method() === 'POST' && path === '/api/ddmrp/adjustments') {
      let body = {};
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = {};
      }
      ctrl.adjustmentsRows.push({
        id: 'adj-new', item_code: body.item_code, site_code: body.site_code,
        start_on: body.start_on, end_on: body.end_on, factor: body.factor, note: body.note,
      });
      if (ctrl.holdAdjustPostNext) {
        ctrl.holdAdjustPostNext = false;
        ctrl.heldAdjustPost.push(route);
        return undefined;
      }
      return route.fulfill({ status: 201, json: {} });
    }
    if (request.method() === 'DELETE' && path.indexOf('/api/ddmrp/adjustments/') === 0) {
      const id = decodeURIComponent(path.slice('/api/ddmrp/adjustments/'.length));
      ctrl.adjustmentsRows = ctrl.adjustmentsRows.filter((row) => String(row.id) !== id);
      return route.fulfill({ status: 204 });
    }
    if (request.method() === 'GET' && path in CSV_BODIES) {
      if (ctrl.holdCsvNext) {
        ctrl.holdCsvNext = false;
        ctrl.heldCsv.push({ route, path });
        return undefined;
      }
      if (ctrl.csvFailNext) {
        const failure = ctrl.csvFailNext;
        ctrl.csvFailNext = null;
        return route.fulfill({ status: failure.status, json: { detail: failure.detail } });
      }
      return route.fulfill({
        status: 200, body: CSV_BODIES[path],
        headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="download.csv"' },
      });
    }
    if (request.method() === 'GET' && path === '/api/drift') {
      return route.fulfill({ status: 200, json: DRIFT_ROWS });
    }
    if (request.method() === 'GET' && path === '/api/excess') {
      return route.fulfill({ status: 200, json: EXCESS_ROWS });
    }
    if (request.method() === 'GET' && path === '/api/stockout') {
      return route.fulfill({ status: 200, json: STOCKOUT_ROWS });
    }
    if (request.method() === 'GET' && path === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && path === '/api/recommendations/by-key') {
      return route.fulfill({ status: 200, json: { suggested_order_quantity: 42, unit_cost: 12.5 } });
    }
    if (request.method() === 'GET' && path.endsWith('/decisions') && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

// ------------------------------------------------------------------
// Helpers: focus and place, read in one evaluate, null when absent
// ------------------------------------------------------------------

function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    const row = el.closest ? el.closest('[data-row]') : null;
    return {
      tag: el.tagName,
      testid: el.getAttribute('data-testid'),
      id: el.id || null,
      name: el.getAttribute('name'),
      isBody: el === document.body,
      dataRowSelf: el.getAttribute('data-row'),
      dataRow: row ? row.getAttribute('data-row') : null,
      value: typeof el.value === 'string' ? el.value : null,
      selStart: typeof el.selectionStart === 'number' ? el.selectionStart : null,
      selEnd: typeof el.selectionEnd === 'number' ? el.selectionEnd : null,
    };
  });
}

function scrollInfo(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    return el ? { top: el.scrollTop, left: el.scrollLeft } : null;
  }, selector);
}

async function focusByTestid(page, testid) {
  return page.evaluate((tid) => {
    const el = document.querySelector('[data-testid="' + tid + '"]');
    if (!el) return null;
    el.focus({ preventScroll: true });
    return true;
  }, testid);
}

async function focusInRow(page, dataRow, testid) {
  return page.evaluate(({ dataRow, testid }) => {
    const rows = document.querySelectorAll('[data-row]');
    for (const row of rows) {
      if (row.getAttribute('data-row') === dataRow) {
        const el = testid ? row.querySelector('[data-testid="' + testid + '"]') : row;
        if (el) {
          el.focus({ preventScroll: true });
          return true;
        }
        return null;
      }
    }
    return null;
  }, { dataRow, testid });
}

async function focusByAttr(page, attr, value) {
  return page.evaluate(({ attr, value }) => {
    const els = document.querySelectorAll('[' + attr + ']');
    for (const el of els) {
      if (el.getAttribute(attr) === value) {
        el.focus({ preventScroll: true });
        return true;
      }
    }
    return null;
  }, { attr, value });
}

async function focusAndScroll(page, dataRow, testid, scrollSelector, top, left) {
  return page.evaluate(
    ({ dataRow, testid, scrollSelector, top, left }) => {
      const scrollEl = scrollSelector ? document.querySelector(scrollSelector) : null;
      if (scrollSelector && !scrollEl) return null;
      const rows = document.querySelectorAll('[data-row]');
      for (const row of rows) {
        if (row.getAttribute('data-row') === dataRow) {
          const el = testid ? row.querySelector('[data-testid="' + testid + '"]') : row;
          if (!el) return null;
          if (scrollEl) {
            if (typeof top === 'number') scrollEl.scrollTop = top;
            if (typeof left === 'number') scrollEl.scrollLeft = left;
          }
          el.focus({ preventScroll: true });
          return true;
        }
      }
      return null;
    },
    { dataRow, testid, scrollSelector, top, left },
  );
}

async function setScroll(page, selector, top, left) {
  return page.evaluate(
    ({ selector, top, left }) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      if (typeof top === 'number') el.scrollTop = top;
      if (typeof left === 'number') el.scrollLeft = left;
      return { top: el.scrollTop, left: el.scrollLeft };
    },
    { selector, top, left },
  );
}

function allDataRows(page, selector) {
  return page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return null;
    return Array.from(root.querySelectorAll('[data-row]')).map((el) => el.getAttribute('data-row'));
  }, selector);
}

// ------------------------------------------------------------------
// Proof
// ------------------------------------------------------------------

test('issue2240 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1280, height: 720 });
  const ctrl = await mockApi(page);
  await bootAs(page, '/#/expedite', 'admin');

  // ---------------- Expedite ----------------
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  // The names: every expedite row has one, no two alike, and the
  // two lines of one Odoo order are two rows.
  const expediteRows = await allDataRows(page, '#view-expedite');
  expect(expediteRows).not.toBeNull();
  expect(expediteRows.length).toBe(30);
  expect(new Set(expediteRows).size).toBe(30);
  expect(expediteRows).toContain('sale.order ODOO-100 1');
  expect(expediteRows).toContain(EXPEDITE_ROW_11);

  // The risk answer, held back, lands while the focus is on
  // "Draft request" of line 11 with the table at 200 px.
  await expect.poll(() => ctrl.heldRisk.length).toBe(1);
  await focusAndScroll(page, EXPEDITE_ROW_11, 'expedite-draft-open', '.ex-table-region', 200, 0);
  ctrl.heldRisk.shift().fulfill({
    status: 200,
    json: { suppliers: [{ supplier_code: 'SUP-10', risk: 'high', late: true, variable: false, sole_source: false }] },
  });
  await expect.poll(() => focusInfo(page)).toMatchObject({
    testid: 'expedite-draft-open', dataRow: EXPEDITE_ROW_11,
  });
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 200 });

  // Open the draft: focus goes to Copy.
  await page.keyboard.press('Enter');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'expedite-draft-copy' });
  await expect(page.locator('[data-testid="expedite-draft"]')).toBeVisible();

  // Close leads back to the line's "Draft request".
  await focusByTestid(page, 'expedite-draft-close');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-draft"]')).toHaveCount(0);
  await expect.poll(() => focusInfo(page)).toMatchObject({
    testid: 'expedite-draft-open', dataRow: EXPEDITE_ROW_11,
  });

  // Later, the risk answer lands while the text of an open draft
  // is selected: focus and selection survive the redraw.
  ctrl.holdRisk = true;
  await page.reload();
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  await expect.poll(() => ctrl.heldRisk.length).toBe(1);
  await focusInRow(page, EXPEDITE_ROW_11, 'expedite-draft-open');
  await page.keyboard.press('Enter');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'expedite-draft-copy' });
  await page.evaluate(() => {
    const box = document.querySelector('[data-testid="expedite-draft-text"]');
    if (box) {
      box.focus({ preventScroll: true });
      box.setSelectionRange(0, 5);
    }
  });
  ctrl.heldRisk.shift().fulfill({
    status: 200,
    json: { suppliers: [{ supplier_code: 'SUP-10', risk: 'high', late: true, variable: false, sole_source: false }] },
  });
  await expect.poll(() => focusInfo(page)).toMatchObject({
    testid: 'expedite-draft-text', selStart: 0, selEnd: 5,
  });

  // Refresh keeps the place.
  await setScroll(page, '.ex-table-region', 200, 0);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 200 });
  await focusByTestid(page, 'expedite-refresh');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 200 });
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'expedite-refresh' });

  // Refresh after a refusal, then Retry refused again, then answered.
  ctrl.refuseNextExpedite = true;
  await focusByTestid(page, 'expedite-refresh');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-retry"]')).toBeVisible();
  ctrl.refuseNextExpedite = true;
  await focusByTestid(page, 'expedite-retry');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-retry"]')).toBeVisible();
  await focusByTestid(page, 'expedite-retry');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);

  // A chip starts the table at its top.
  await setScroll(page, '.ex-table-region', 200, 0);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 200 });
  await focusByAttr(page, 'data-state', 'late');
  await page.keyboard.press('Enter');
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 0 });
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(15);
  await focusByAttr(page, 'data-state', 'all');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);

  // A sign-out and the next sign-in start the table at its top.
  await setScroll(page, '.ex-table-region', 200, 0);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 200 });
  await page.click('#signout-button');
  await expect(page.locator('#signin-form')).toBeVisible();
  await signIn(page, { username: 'ca-admin' });
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toMatchObject({ top: 0 });

  // ---------------- Buffers ----------------
  await page.evaluate(() => { window.location.hash = '#/buffers'; });
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(14);
  await expect(page.locator('[data-testid="buffers-unsized"] li')).toHaveCount(1);
  await expect(page.locator('[data-testid="buffers-designate"]')).toHaveCount(3);
  await expect(page.locator('[data-testid="buffers-adjustments"] [data-testid="buffers-adjust-stored"] li')).toHaveCount(3);
  await expect(page.locator('[data-testid="buffers-adjust-proposal"]')).toHaveCount(2);
  // The names: every buffers row has one, no two alike.
  const buffersRows = await allDataRows(page, '#view-buffers');
  expect(buffersRows).not.toBeNull();
  expect(buffersRows.length).toBe(23);
  expect(new Set(buffersRows).size).toBe(23);
  expect(buffersRows).toContain('buffer BF-00\u0001SITE-0');
  expect(buffersRows).toContain('buffer UNSIZED-1\u0001SITE-9');
  expect(buffersRows).toContain('candidate CAND-1 S1');
  expect(buffersRows).toContain('adjustment adj-1');
  expect(buffersRows).toContain('proposal PROP-1 S1 2026-11-21');
  await expect(page.locator('[data-testid="buffers-table-region"]')).toBeVisible();

  // The proposals: the line and the typed note with the corrected
  // forecast, and the line without one.
  const proposalTexts = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="buffers-adjust-proposal"]')).map((el) => el.textContent),
  );
  expect(proposalTexts[0]).toContain('forecast 17.2/day (corrected from 29.2) against 12.5/day');
  expect(proposalTexts[1]).toContain('forecast 8.0/day against 5.0/day');
  expect(proposalTexts[1]).not.toContain('corrected from');
  await focusInRow(page, 'proposal PROP-1 S1 2026-11-21', 'buffers-adjust-use');
  await page.keyboard.press('Enter');
  await expect.poll(() => focusInfo(page)).toMatchObject({
    testid: 'buffers-adjust-use', dataRow: 'proposal PROP-1 S1 2026-11-21',
  });
  await expect(page.locator('[data-testid="buffers-adjust-add"] input[name="note"]')).toHaveValue(
    'Proposed from the forecast: 17.2/day (corrected from 29.2) against 12.5/day',
  );
  await expect(page.locator('[data-testid="buffers-adjust-add"] input[name="factor"]')).toHaveValue('1.4');

  // "Remove" leads to the row, and a second Enter sends nothing;
  // "Cancel" leads to the row.
  const firstBuffer = bufferRowName(PLAN_ROWS_0[0]);
  const sentBeforeRemove = ctrl.sent.length;
  await focusInRow(page, firstBuffer, 'buffers-remove');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-remove-confirm"]')).toBeVisible();
  await expect.poll(() => focusInfo(page)).toMatchObject({ dataRowSelf: firstBuffer });
  await page.keyboard.press('Enter');
  expect(ctrl.sent.length).toBe(sentBeforeRemove);
  await page.keyboard.press('Tab');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-remove-confirm' });
  await page.keyboard.press('Tab');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-remove-cancel' });
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-remove-confirm"]')).toHaveCount(0);
  await expect.poll(() => focusInfo(page)).toMatchObject({ dataRowSelf: firstBuffer });

  // "Confirm" has the focus again after a 404.
  ctrl.removeNextStatus = 404;
  await focusInRow(page, firstBuffer, 'buffers-remove');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-remove-confirm' });
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-remove-error"]')).toBeVisible();
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-remove-confirm' });

  // After the removal, with the plan held back, nobody has the
  // focus, and then the row that now stands in its place. The
  // screen stands down the page, and it stands there still once
  // the plan has been read again.
  const screenAtRemoval = await setScroll(page, '.bf-scroll', 150, null);
  expect(screenAtRemoval.top, 'the screen stands down the page').toBeGreaterThan(0);
  ctrl.holdPlanNext = true;
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldPlan.length).toBe(1);
  await expect.poll(() => focusInfo(page)).toMatchObject({ isBody: true });
  ctrl.heldPlan.shift().fulfill({
    status: 200,
    json: {
      as_of: '2026-12-18', rows: ctrl.planRows,
      summary: { signals: 3, stocked_out: 0, critical: 0, low: 0 },
    },
  });
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await expect.poll(() => focusInfo(page)).toMatchObject({
    dataRowSelf: bufferRowName(PLAN_ROWS_0[1]),
  });
  await expect.poll(() => scrollInfo(page, '.bf-scroll'), 'the screen stands where it stood')
    .toEqual(screenAtRemoval);

  // "Designate" after a 404, and after its success the next candidate.
  ctrl.designateNextStatus = 404;
  await focusInRow(page, 'candidate CAND-1 S1', 'buffers-designate');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-designate-error"]')).toBeVisible();
  await expect.poll(() => focusInfo(page)).toMatchObject({
    testid: 'buffers-designate', dataRow: 'candidate CAND-1 S1',
  });
  await page.keyboard.press('Enter');
  await expect.poll(() => page.locator('[data-testid="buffers-designate"]').count()).toBe(2);
  await expect.poll(() => focusInfo(page)).toMatchObject({
    dataRowSelf: 'candidate CAND-2 S2',
  });

  // "1.4", an answer, and a "5" read 1.45.
  const factorInput = page.locator('[data-testid="buffers-adjust-add"] input[name="factor"]');
  await factorInput.evaluate((el) => { el.focus({ preventScroll: true }); el.select(); });
  await page.keyboard.type('1.4');
  await expect(factorInput).toHaveValue('1.4');
  ctrl.holdPlanNext = true;
  await page.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => ctrl.heldPlan.length).toBe(1);
  await page.waitForTimeout(400);
  await factorInput.evaluate((el) => el.focus({ preventScroll: true }));
  await expect.poll(() => focusInfo(page)).toMatchObject({ name: 'factor', value: '1.4' });
  await factorInput.evaluate((el) => { el.drawnBeforeTheAnswer = true; });
  ctrl.heldPlan.shift().fulfill({
    status: 200,
    json: {
      as_of: '2026-12-18', rows: ctrl.planRows,
      summary: { signals: 3, stocked_out: 0, critical: 0, low: 0 },
    },
  });
  // The "5" comes after the answer has drawn the field anew.
  await expect.poll(() => factorInput.evaluate((el) => !el.drawnBeforeTheAnswer)).toBe(true);
  await expect.poll(() => focusInfo(page)).toMatchObject({ name: 'factor', value: '1.4' });
  await page.keyboard.press('5');
  await expect(factorInput).toHaveValue('1.45');

  // "Add adjustment" has the focus again once the answer is there.
  ctrl.holdAdjustPostNext = true;
  await focusByTestid(page, 'buffers-adjust-submit');
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldAdjustPost.length).toBe(1);
  ctrl.heldAdjustPost.shift().fulfill({ status: 201, json: {} });
  await expect.poll(() => page.locator('[data-testid="buffers-adjust-stored"] li.bf-adjust-line').count()).toBe(4);
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-adjust-submit' });

  // After each "Delete" the row in its place has the focus, and
  // after the last one the note.
  const deleteSteps = [
    { id: 'adj-1', next: 'adjustment adj-2' },
    { id: 'adj-2', next: 'adjustment adj-3' },
    { id: 'adj-3', next: 'adjustment adj-new' },
    { id: 'adj-new', next: 'no adjustment' },
  ];
  for (const step of deleteSteps) {
    const rowName = 'adjustment ' + step.id;
    const sentBeforeDelete = ctrl.sent.length;
    await focusInRow(page, rowName, 'buffers-adjust-delete');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="buffers-adjust-delete-confirm"]')).toBeVisible();
    await expect.poll(() => focusInfo(page)).toMatchObject({ dataRowSelf: rowName });
    if (step.id === 'adj-1') {
      await page.keyboard.press('Enter');
      expect(ctrl.sent.length).toBe(sentBeforeDelete);
    }
    await page.keyboard.press('Tab');
    await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'buffers-adjust-delete-confirm' });
    await page.keyboard.press('Enter');
    await expect.poll(() => focusInfo(page)).toMatchObject({ dataRowSelf: step.next });
  }
  await expect(page.locator('[data-testid="buffers-adjustments-empty"]')).toHaveText('No planned adjustments.');

  // A chip and the next session start at the top.
  await setScroll(page, '.bf-scroll', 200, 0);
  await expect.poll(() => scrollInfo(page, '.bf-scroll')).toMatchObject({ top: 200 });
  await focusByAttr(page, 'data-filter', 'signals');
  await page.keyboard.press('Enter');
  await expect.poll(() => scrollInfo(page, '.bf-scroll')).toMatchObject({ top: 0 });
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(3);
  await focusByAttr(page, 'data-filter', 'all');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await setScroll(page, '.bf-scroll', 200, 0);
  await page.click('#signout-button');
  await expect(page.locator('#signin-form')).toBeVisible();
  await signIn(page, { username: 'ca-admin' });
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await expect.poll(() => scrollInfo(page, '.bf-scroll')).toMatchObject({ top: 0 });

  // At the end the list of everything sent holds only what was meant.
  expect(ctrl.sent).toEqual([
    {
      method: 'DELETE',
      path: '/api/ddmrp/buffers?item_code=BF-00&site_code=SITE-0',
      body: null,
    },
    {
      method: 'DELETE',
      path: '/api/ddmrp/buffers?item_code=BF-00&site_code=SITE-0',
      body: null,
    },
    { method: 'PUT', path: '/api/ddmrp/buffers', body: { item_code: 'CAND-1', site_code: 'S1' } },
    { method: 'PUT', path: '/api/ddmrp/buffers', body: { item_code: 'CAND-1', site_code: 'S1' } },
    {
      method: 'POST',
      path: '/api/ddmrp/adjustments',
      body: {
        item_code: 'PROP-1', site_code: 'S1', start_on: '2026-11-21', end_on: '2026-12-20',
        factor: 1.45,
        note: 'Proposed from the forecast: 17.2/day (corrected from 29.2) against 12.5/day',
      },
    },
    { method: 'DELETE', path: '/api/ddmrp/adjustments/adj-1', body: null },
    { method: 'DELETE', path: '/api/ddmrp/adjustments/adj-2', body: null },
    { method: 'DELETE', path: '/api/ddmrp/adjustments/adj-3', body: null },
    { method: 'DELETE', path: '/api/ddmrp/adjustments/adj-new', body: null },
  ]);

  // ---------------- Work queue downloads ----------------
  await page.evaluate(() => { window.location.hash = '#/queue'; });
  await expect(page.locator('.q-row')).toHaveCount(2);
  await expect(page.locator('[data-testid="queue-download"]')).toBeVisible();
  let downloadCount = 0;
  page.on('download', () => { downloadCount += 1; });
  const [firstDownload] = await Promise.all([
    page.waitForEvent('download'),
    (async () => {
      await focusByTestid(page, 'queue-download');
      await page.keyboard.press('Enter');
    })(),
  ]);
  expect(firstDownload.suggestedFilename()).toBe('drift.csv');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'queue-download' });
  await expect(page.locator('[data-testid="queue-download-msg"]')).toHaveCount(0);

  ctrl.csvFailNext = { status: 404, detail: 'Export refused.' };
  const beforeFail = downloadCount;
  await focusByTestid(page, 'queue-download-plan');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="queue-download-msg"]')).toContainText('Download failed.');
  await expect.poll(() => focusInfo(page)).toMatchObject({ testid: 'queue-download-plan' });
  await expect(page.locator('[data-testid="queue-download-plan"]')).toBeEnabled();
  await page.waitForTimeout(200);
  expect(downloadCount).toBe(beforeFail);

  ctrl.holdCsvNext = true;
  await focusByTestid(page, 'queue-download');
  await page.keyboard.press('Enter');
  await expect.poll(() => ctrl.heldCsv.length).toBe(1);
  await focusByAttr(page, 'data-filter', 'all');
  await expect.poll(() => focusInfo(page)).toMatchObject({ name: null, testid: null });
  const heldCsv = ctrl.heldCsv.shift();
  heldCsv.route.fulfill({ status: 200, body: CSV_BODIES[heldCsv.path], headers: { 'content-type': 'text/csv' } });
  await expect(page.locator('[data-testid="queue-download"]')).toBeEnabled();
  await expect.poll(() => focusInfo(page)).toMatchObject({ dataRow: null });
  // The chip still holds the focus: its data-filter is the marker.
  const chipFocus = await page.evaluate(() => {
    const el = document.activeElement;
    return el ? el.getAttribute('data-filter') : null;
  });
  expect(chipFocus).toBe('all');

  // ---------------- At 390x844 both tables stand where they were ----------------
  page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { window.location.hash = '#/expedite'; });
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  await setScroll(page, '.ex-table-region', 120, 60);
  const expediteBefore = await scrollInfo(page, '.ex-table-region');
  expect(expediteBefore.top).toBeGreaterThan(0);
  expect(expediteBefore.left).toBeGreaterThan(0);
  await focusByTestid(page, 'expedite-refresh');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="expedite-table"] tbody tr')).toHaveCount(30);
  await expect.poll(() => scrollInfo(page, '.ex-table-region')).toEqual(expediteBefore);

  await page.evaluate(() => { window.location.hash = '#/buffers'; });
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await setScroll(page, '.bf-scroll', 120, 0);
  await setScroll(page, '.bf-table-region', 0, 60);
  const buffersBefore = {
    scroll: await scrollInfo(page, '.bf-scroll'),
    table: await scrollInfo(page, '.bf-table-region'),
  };
  expect(buffersBefore.scroll.top).toBeGreaterThan(0);
  expect(buffersBefore.table.left).toBeGreaterThan(0);
  // The read that Refresh makes answers the second proposal's
  // uncorrected figure as null, as the API does when there is none,
  // with a new forecast figure.
  PROPOSALS[1].uncorrected_daily = null;
  PROPOSALS[1].forecast_daily = 8.4;
  await focusByTestid(page, 'buffers-refresh');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await expect.poll(() => scrollInfo(page, '.bf-scroll')).toEqual(buffersBefore.scroll);
  await expect.poll(() => scrollInfo(page, '.bf-table-region')).toEqual(buffersBefore.table);
  // A null uncorrected figure reads as a missing one.
  await expect(page.locator('[data-testid="buffers-adjust-proposal"]').nth(1))
    .toContainText('forecast 8.4/day against 5.0/day');
  await expect(page.locator('[data-testid="buffers-adjust-proposal"]').nth(1))
    .not.toContainText('corrected from');

  // ---------------- Viewer pass ----------------
  ctrl.holdRisk = false;
  ctrl.holdPlanNext = false;
  ctrl.holdCsvNext = false;
  ctrl.holdAdjustPostNext = false;
  ctrl.heldRisk.length = 0;
  ctrl.heldPlan.length = 0;
  ctrl.heldCsv.length = 0;
  ctrl.heldAdjustPost.length = 0;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('about:blank');
  await bootAs(page, '/#/buffers', 'user');
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(13);
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-designate"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-adjust-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-adjust-delete"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-adjust-use"]')).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
