// Proving spec for AIERP issue #2238 — the Suppliers, Releases,
// S&OP and Order plan views redraw through Shared.placeKeeper:
// focused controls, carets and every registered region's scroll
// survive redraws, a changed list key starts only its own table at
// the top, and a control that is gone hands the focus to its row
// or its successor.
//
// The gate serves the static app with no backend, so every /api/*
// call is answered by the test with one page.route handler
// registered before bootAs. Sign-in is through bootAs from
// app/tests/session.js as an admin. Interactions are by the
// keyboard (Tab, Shift+Tab, Enter, Space, arrow keys, typing);
// scroll positions are set and measured in one page.evaluate per
// snapshot, repeated with expect.poll where an answer draws the
// screen again, and a snapshot that finds nothing returns null.

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(240000);

const pad = (n, width) => String(n).padStart(width || 2, '0');

/* ------------------------------ snapshots ------------------------------ */

// One evaluate that finds and measures every requested box and the
// focused control. Returns null when any requested selector finds
// nothing, so expect.poll repeats instead of ending on an error.
async function snap(page, selectors) {
  return page.evaluate((sels) => {
    const active = document.activeElement;
    let focus = null;
    if (active && active.tagName) {
      const data = {};
      if (active.attributes) {
        for (const attr of active.attributes) {
          if (attr.name.indexOf('data-') === 0) data[attr.name] = attr.value;
        }
      }
      let row = null;
      let current = active;
      while (current) {
        if (current.hasAttribute && current.hasAttribute('data-row')) {
          row = current.getAttribute('data-row');
          break;
        }
        current = current.parentElement;
      }
      focus = {
        tag: active.tagName,
        testid: active.getAttribute('data-testid'),
        id: active.id || null,
        text: (active.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
        value: typeof active.value === 'string' ? active.value : null,
        selStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
        selEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
        checked: typeof active.checked === 'boolean' ? active.checked : null,
        disabled: active.disabled === true,
        row,
        data,
      };
    }
    const boxes = {};
    for (const sel of sels) {
      const els = document.querySelectorAll(sel);
      if (els.length === 0) return null;
      boxes[sel] = Array.from(els).map((el) => ({
        scrollTop: el.scrollTop,
        scrollLeft: el.scrollLeft,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        dataList: el.hasAttribute('data-list') ? el.getAttribute('data-list') : null,
      }));
    }
    return { boxes, focus };
  }, selectors);
}

async function focusDesc(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    if (!active || !active.tagName) return null;
    const data = {};
    if (active.attributes) {
      for (const attr of active.attributes) {
        if (attr.name.indexOf('data-') === 0) data[attr.name] = attr.value;
      }
    }
    let row = null;
    let current = active;
    while (current) {
      if (current.hasAttribute && current.hasAttribute('data-row')) {
        row = current.getAttribute('data-row');
        break;
      }
      current = current.parentElement;
    }
    return {
      tag: active.tagName,
      testid: active.getAttribute('data-testid'),
      id: active.id || null,
      text: (active.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
      value: typeof active.value === 'string' ? active.value : null,
      selStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
      selEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
      checked: typeof active.checked === 'boolean' ? active.checked : null,
      disabled: active.disabled === true,
      row,
      data,
    };
  });
}

async function tabTo(page, predicate, maxTabs) {
  for (let i = 0; i <= (maxTabs || 160); i += 1) {
    const desc = await focusDesc(page);
    if (desc && predicate(desc)) return desc;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab did not reach the wanted control');
}

// A supplier block of the Order plan is known by the two parts of its
// data-row, its ERP and its supplier code, however they are joined.
function blockIs(row, erp, code) {
  if (typeof row !== 'string') return false;
  const parts = row.split(/[^A-Za-z0-9_-]+/).filter(Boolean);
  return parts.length === 2 && parts[0] === erp && parts[1] === code;
}

async function shiftTabTo(page, predicate, maxTabs) {
  for (let i = 0; i <= (maxTabs || 160); i += 1) {
    const desc = await focusDesc(page);
    if (desc && predicate(desc)) return desc;
    await page.keyboard.press('Shift+Tab');
  }
  throw new Error('Shift+Tab did not reach the wanted control');
}

// Set scrollTop / scrollLeft on the nth match of each selector,
// clamped to what the box has room for; returns what was reached.
async function setScrolls(page, items) {
  return page.evaluate((list) => {
    const out = [];
    for (const item of list) {
      const els = document.querySelectorAll(item.selector);
      const el = els[item.index || 0];
      if (!el) return null;
      if (typeof item.top === 'number') {
        el.scrollTop = Math.max(0, Math.min(item.top, el.scrollHeight - el.clientHeight));
      }
      if (typeof item.left === 'number') {
        el.scrollLeft = Math.max(0, Math.min(item.left, el.scrollWidth - el.clientWidth));
      }
      out.push({
        scrollTop: el.scrollTop,
        scrollLeft: el.scrollLeft,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      });
    }
    return out;
  }, items);
}

function boxOf(snapshot, selector, index) {
  return snapshot && snapshot.boxes ? snapshot.boxes[selector][index || 0] : null;
}

function assertScrollable(reached, label) {
  expect(reached, label).not.toBeNull();
  expect(
    reached.scrollHeight > reached.clientHeight || reached.scrollWidth > reached.clientWidth,
    label + ' is scrollable',
  ).toBe(true);
}

/* ------------------------------ fixtures ------------------------------ */

const SUPPLIER_CODES = Array.from({ length: 30 }, (_, i) => 'SUP-' + pad(i + 1));

function performanceAnswer() {
  return {
    as_of: '2026-12-18',
    window_days: 365,
    suppliers: SUPPLIER_CODES.map((code, i) => ({
      supplier_code: code,
      supplier_name: 'Supplier ' + code,
      vendor_code: 'V-' + code,
      receipts: 20 + i,
      with_promise: 20 + i,
      on_time: 18 + (i % 3),
      late: 2,
      on_time_rate: 0.9,
      avg_days_late: 1.4,
      max_days_late: 5,
      avg_lead_time_days: 11.8,
      p90_lead_time_days: 17,
      last_received_on: '2026-12-10',
    })),
  };
}

function riskAnswer() {
  const levels = ['high', 'medium', 'low'];
  return {
    as_of: '2026-12-18',
    suppliers: SUPPLIER_CODES.map((code, i) => ({
      supplier_code: code,
      supplier_name: 'Supplier ' + code,
      late: i % 5 === 0,
      variable: i % 3 === 0,
      sole_source: i < 2,
      sole_source_items: i < 2 ? 2 : 0,
      sole_source_item_codes: i < 2 ? ['IT-' + code + '-A', 'IT-' + code + '-B'] : [],
      on_time_rate: 0.9,
      lead_time_cv: 0.25,
      risk: levels[i % 3],
    })),
  };
}

function secondAnswer() {
  const levels = ['high', 'medium', 'low'];
  return {
    as_of: '2026-12-18',
    items: SUPPLIER_CODES.map((code, i) => ({
      item_code: 'IT-' + code,
      description: 'Item ' + code,
      supplier_code: code,
      supplier_name: 'Supplier ' + code,
      supplier_risk: levels[i % 3],
      candidates: [],
      daily_demand: 2.5,
      bridge_days: 14,
      bridge_basis: 'candidate_lead_time',
      bridge_units: 35,
      on_hand_units: 30,
      bridge_short_units: i % 2 === 0 ? 5 : 0,
      bridge_arithmetic: '2.5 a day x 14 days = 35 units; on hand 30, short 5',
    })),
  };
}

function supplierEntries() {
  return SUPPLIER_CODES.map((code, i) => ({
    id: 's-' + (i + 1),
    supplier_code: code,
    vendor_code: 'V-' + code,
    name: 'Supplier ' + code,
    status: 'active',
    source_system: i % 2 === 0 ? 'acumatica' : 'odoo',
    synced_at: '2026-12-18T08:00:00+00:00',
  }));
}

function termsAnswer(code) {
  return Array.from({ length: 30 }, (_, i) => ({
    item_code: 'IT-' + code + '-' + pad(i + 1),
    min_order_qty: 10 + i,
    lot_size: 5,
    max_order_qty: 500,
    lead_time_days: 7,
    is_default: i === 0,
  }));
}

function initialMinimums() {
  return Array.from({ length: 20 }, (_, i) => ({
    id: i + 1,
    source_system: i % 2 === 0 ? 'acumatica' : 'odoo',
    supplier_code: SUPPLIER_CODES[i],
    amount: 100 + i * 10,
    updated_at: '2026-12-19T09:00:00+00:00',
    updated_by: 'ca-admin',
  }));
}

function releaseOrders() {
  const orders = Array.from({ length: 30 }, (_, i) => ({
    order_nbr: 'PO-' + (4100 + i),
    state: i % 3 === 0 ? 'late' : i % 3 === 1 ? 'open' : 'received',
    supplier_name: 'Supplier ' + pad(i + 1),
    vendor_code: 'V-' + pad(i + 1),
    supplier_code: 'SUP-' + pad(i + 1),
    warehouse_code: 'WH-1',
    released_at: '2026-12-10T10:00:00+00:00',
    actor: 'ca-admin',
    value: '12040.00',
    promised_on: '2026-12-28',
    days_late: i % 3 === 0 ? 3 : null,
    days_waiting: null,
    lines: [
      { item_code: 'IT-' + pad(i + 1) + '-A', item_description: 'Item A ' + pad(i + 1), warehouse_code: 'WH-1', order_qty: 10, received_qty: 0, promised: '2026-12-28', source: 'reorder_point' },
      { item_code: 'IT-' + pad(i + 1) + '-B', item_description: 'Item B ' + pad(i + 1), warehouse_code: 'WH-1', order_qty: 5, received_qty: 0, promised: '2026-12-28', source: 'reorder_point' },
    ],
  }));
  // Prototype keys as states: the badge reads the key itself,
  // never a value inherited from the badge map's prototype.
  for (const state of ['toString', 'constructor']) {
    orders.push({
      order_nbr: 'PO-41' + state.length + state[0].toUpperCase(),
      state,
      supplier_name: 'Prototype Supplier',
      vendor_code: 'V-PROTO',
      supplier_code: 'SUP-PROTO',
      warehouse_code: 'WH-1',
      released_at: '2026-12-10T10:00:00+00:00',
      actor: 'ca-admin',
      value: '12040.00',
      promised_on: '2026-12-28',
      days_late: null,
      days_waiting: null,
      lines: [],
    });
  }
  return orders;
}

function transferAuditRows() {
  return Array.from({ length: 30 }, (_, i) => ({
    reference_nbr: 'TR-' + (100 + i),
    from_warehouse_code: 'WH-1',
    to_warehouse_code: 'WH-2',
    lines: [{ item_code: 'IT-' + pad(i + 1), quantity: 4 }],
    outcome: 'released',
    erp_status: 'posted',
    created_at: '2026-12-10T10:00:00+00:00',
  }));
}

function grantRows() {
  return Array.from({ length: 25 }, (_, i) => ({
    id: 41 + i,
    process: i % 2 === 0 ? 'order_plan_release' : 'transfer_release',
    max_document_value: 5000 + i * 100,
    max_daily_value: 20000,
    max_data_age_hours: 26,
    created_at: '2026-11-12T09:15:00+00:00',
    created_by: 'ca-admin',
    revoked_at: null,
    revoked_by: null,
    in_force: true,
  }));
}

function grantRuns() {
  const runs = Array.from({ length: 25 }, (_, i) => ({
    started_at: '2026-12-10T10:00:00+00:00',
    process: i % 2 === 0 ? 'order_plan_release' : 'transfer_release',
    outcome: 'released',
    documents: 2,
    value: 1000 + i * 10,
    left_out: [],
    reason: '',
  }));
  // Prototype keys as outcomes: the badge reads the key itself,
  // never a value inherited from the badge map's prototype.
  for (const outcome of ['constructor', '__proto__']) {
    runs.push({
      started_at: '2026-12-10T10:00:00+00:00',
      process: 'order_plan_release',
      outcome,
      documents: 2,
      value: 1000,
      left_out: [],
      reason: '',
    });
  }
  return runs;
}

function sopMonth(month, i) {
  return {
    month,
    demand_units: 10000 + i * 100,
    demand_value: 100000 + i * 1000,
    signal_units: 100 + i,
    supply_units: 9000 + i * 100,
    supply_value: 90000 + i * 1000,
    planned_receipts_units: 2000 + i * 10,
    planned_receipts_value: 20000 + i * 100,
    projected_on_hand_units: 500 + i,
    planned_on_hand_units: 800 + i,
    sites_short_as_is: ['WH-1'],
    sites_short_planned: [],
    committed_spend: 30000 + i * 100,
    planned_spend: 20000 + i * 100,
    total_spend: 50000 + i * 200,
    budget: 60000,
    remaining: 10000 - i * 200,
    over_budget: false,
  };
}

function sopReviewAnswer(api) {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: api ? api.sopSignoff : null,
    item_sites_without_unit_cost: 0,
    forecast: {
      as_of: '2026-11-02', compared_buckets: 42, wape: 0.445, bias: 0.023,
      effective_wape: null, effective_bias: null, value_added: null,
      overridden_buckets: 0, next_month_wape: 0.291, next_month_bias: null,
    },
    months: Array.from({ length: 12 }, (_, i) => sopMonth('2026-' + pad(i + 1), i)),
    since_signoff: {
      signoff_id: 1, signed_month: '2026-10', signed_at: '2026-10-05T09:00:00+00:00',
      signed_by: 'Pat Admin', signed_as_of: '2026-10-05',
      months: Array.from({ length: 12 }, (_, i) => ({
        month: '2026-' + pad(i + 1), demand_units_delta: i, demand_value_delta: i * 100,
        signal_units_delta: 1500, supply_value_delta: 0, planned_receipts_value_delta: 0,
        total_spend_delta: 0, budget_delta: 0,
      })),
    },
  };
}

function sopSignoffRows() {
  return Array.from({ length: 25 }, (_, i) => ({
    id: 1 + i,
    month: '2026-' + pad((i % 12) + 1),
    note: 'Reviewed by a very long signing name for horizontal room ' + pad(i + 1),
    actor: 'ca-admin',
    actor_name: 'A Very Long Signing Name Number ' + pad(i + 1),
    created_at: '2026-10-05T09:00:00+00:00',
  }));
}

function demandSignalRows() {
  return Array.from({ length: 25 }, (_, i) => ({
    id: i + 1, item_code: 'IT-SIG-' + pad(i + 1), site_code: 'WH-1',
    kind: 'manual', start_date: '2026-12-' + pad((i % 28) + 1),
    end_date: '2026-12-' + pad((i % 28) + 1), quantity: 10 + i,
    reason: 'A reason that wraps and keeps going ' + pad(i + 1), created_by_name: 'ca-admin',
  }));
}

function scenariosAnswer() {
  return {
    horizon_months: 3,
    baseline: { demand_value: 100000, total_spend: 50000, months_over_budget: 0, months_short_planned: 2 },
    scenarios: Array.from({ length: 25 }, (_, i) => ({
      name: 'Scenario ' + pad(i + 1), demand_value: 100000 + i * 1000,
      demand_value_delta: i * 100, total_spend: 50000 + i * 500,
      total_spend_delta: i * 50, months_over_budget: i % 2, months_short_planned: 1,
      service_level: 0.95, demand_multiplier: 1.1, lead_time_multiplier: 1.2,
    })),
    scenarios_total: 25,
  };
}

function planLines(prefix) {
  return Array.from({ length: 10 }, (_, i) => ({
    item_code: 'IT-' + prefix + '-' + pad(i + 1), site_code: 'WH-1', due_in_days: 2 + i,
    order_by: '2026-12-28', arrives_on: '2027-01-02', quantity: 10, value: '500.00',
    arithmetic: '10 a day x 2 days = 20 units', short_of_need: false, adjustments: [],
  }));
}

function supplyPlanAnswer() {
  const group = (source, code, name, vendor, total) => ({
    source_system: source, supplier_code: code, name, vendor_code: vendor,
    line_count: 10, total_value: total, minimum: 1000, shortfall: 200,
    lines: planLines(code),
  });
  return {
    line_count: 40, total_value: '17000.00',
    suppliers: [
      group('acumatica', 'SHARED', 'Shared Supplier', 'V-SHARED', '5000.00'),
      group('odoo', 'SHARED', 'Shared Supplier Odoo', 'V-SHARED-O', '4000.00'),
      group('acumatica', 'ONLY-1', 'Only One', 'V-ONLY1', '3000.00'),
      group('acumatica', 'ONLY-2', 'Only Two', 'V-ONLY2', '3000.00'),
    ],
  };
}

function topUpsAnswer() {
  const entry = (source, code) => ({
    source_system: source, supplier_code: code, suggestion: 'add_top_ups',
    suggestion_reason: 'A top-up reaches the minimum.', reaches_minimum: false,
    still_short: 200,
    top_ups: Array.from({ length: 10 }, (_, i) => ({
      item_code: 'IT-' + code + '-' + pad(i + 1), site_code: 'WH-1', due_in_days: 3 + i,
      order_by: '2026-12-28', quantity: 5 + i, value: '120.00', holding_cost: '4.00',
    })),
  });
  return {
    lookahead_days: 14,
    suppliers: [entry('acumatica', 'SHARED'), entry('odoo', 'SHARED'),
      entry('acumatica', 'ONLY-1'), entry('acumatica', 'ONLY-2')],
  };
}

function transferSuggestionsAnswer() {
  return {
    suggestion_count: 25, total_value: '2500.00',
    suggestions: Array.from({ length: 25 }, (_, i) => ({
      item_code: 'IT-TR-' + pad(i + 1), from_site: 'WH-1', to_site: 'WH-2',
      quantity: 4 + i, value: '100.00', source_system: 'acumatica',
      arithmetic: '4 units move from WH-1 to WH-2',
    })),
  };
}

/* ------------------------------ the API ------------------------------ */

async function registerApi(page) {
  const api = {
    sent: [],
    holdCounts: {},
    pendingHolds: {},
    minStore: initialMinimums(),
    sopSignoff: null,
  };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const key = request.method() + ' ' + path + url.search;
    let body = null;
    if (request.method() === 'PUT' || request.method() === 'POST') {
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = null;
      }
    }
    api.sent.push({ method: request.method(), path: path + url.search, body });
    if ((api.holdCounts[key] || 0) > 0) {
      api.holdCounts[key] -= 1;
      api.pendingHolds[key] = route;
      return;
    }
    const ok = (json) => route.fulfill({ status: 200, json });
    if (path === '/api/feed/status') return ok({ synced_at: null, data_through: null });
    if (path === '/api/settings') {
      return ok([{ key: 'erp.standing_grants_enabled', value: true }]);
    }
    if (path === '/api/suppliers/performance') return ok(performanceAnswer());
    if (path === '/api/supplier-risk') return ok(riskAnswer());
    if (path === '/api/second-sources') return ok(secondAnswer());
    if (path === '/api/suppliers') return ok(supplierEntries());
    if (path === '/api/supplier-terms') {
      return ok(termsAnswer(url.searchParams.get('supplier_code') || ''));
    }
    if (path === '/api/aggregate/releases') {
      return ok({
        as_of: '2026-12-18',
        orders: releaseOrders(),
        counts: { late: 10, awaiting_approval: 0, partly_received: 0, received: 10 },
      });
    }
    if (path === '/api/supply-plan/transfers/release/audit') {
      return ok(transferAuditRows());
    }
    if (path === '/api/standing-grants' && request.method() === 'GET') {
      return ok(grantRows());
    }
    if (path === '/api/standing-grants/runs' && request.method() === 'GET') {
      return ok(grantRuns());
    }
    if (/^\/api\/standing-grants\/\d+\/revoke$/.test(path) && request.method() === 'POST') {
      return route.fulfill({ status: 200, json: {} });
    }
    if (path === '/api/supplier-order-minimums' && request.method() === 'GET') {
      return ok(api.minStore.map((row) => ({ ...row })));
    }
    if (path === '/api/supplier-order-minimums' && request.method() === 'PUT') {
      const row = {
        id: 100 + api.sent.length,
        source_system: body.source_system,
        supplier_code: body.supplier_code,
        amount: body.amount,
        updated_at: '2026-12-19T09:00:00+00:00',
        updated_by: 'ca-admin',
      };
      api.minStore = api.minStore.filter(
        (r) => !(r.source_system === row.source_system && r.supplier_code === row.supplier_code),
      );
      api.minStore.push(row);
      return route.fulfill({ status: 200, json: { ...row } });
    }
    const deleteMatch = /^\/api\/supplier-order-minimums\/(\d+)$/.exec(path);
    if (deleteMatch && request.method() === 'DELETE') {
      api.minStore = api.minStore.filter((row) => row.id !== Number(deleteMatch[1]));
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/sop/review') return ok(sopReviewAnswer(api));
    if (path === '/api/forecast/accuracy/signals') {
      return ok({ as_of: '2026-11-02', compared_buckets: 1200, before_wape: 0.2, after_wape: 0.04, value_added: 0.16 });
    }
    if (path === '/api/sop/signoffs/proposals') {
      return ok({ signoffs: 3, proposed: 1, not_proposed: 2, without_proposal: 0 });
    }
    if (path === '/api/demand-signals') return ok(demandSignalRows());
    if (path === '/api/sop/scenarios') return ok(scenariosAnswer());
    if (path === '/api/sop/signoffs' && request.method() === 'GET') return ok(sopSignoffRows());
    if (path === '/api/sop/signoffs' && request.method() === 'POST') {
      api.sopSignoff = {
        month: body.month, note: body.note || null, actor: 'ca-admin',
        actor_name: 'ca-admin', created_at: '2026-12-24T09:00:00+00:00',
      };
      return route.fulfill({ status: 200, json: { ...api.sopSignoff } });
    }
    const figuresMatch = /^\/api\/sop\/signoffs\/(\d+)$/.exec(path);
    if (figuresMatch && request.method() === 'GET') {
      const row = sopSignoffRows()[Number(figuresMatch[1]) - 1] || sopSignoffRows()[0];
      return ok({ ...row, figures: sopReviewAnswer(api) });
    }
    if (path === '/api/supply-plan' && request.method() === 'GET') return ok(supplyPlanAnswer());
    if (path === '/api/supply-plan/top-ups' && request.method() === 'GET') return ok(topUpsAnswer());
    if (path === '/api/supply-plan/transfers' && request.method() === 'GET') {
      return ok(transferSuggestionsAnswer());
    }
    if (path === '/api/supply-plan/release' && request.method() === 'POST') {
      return ok({ groups: [{ site_code: 'WH-1', value: '5000.00', lines: planLines('REL'), outcome: 'created', order_nbr: 'PO-9001' }], unreleasable: [] });
    }
    if (path === '/api/supply-plan/transfers/release' && request.method() === 'POST') {
      return ok({ groups: [{ from_site: 'WH-1', to_site: 'WH-2', lines: [{ item_code: 'IT-TR-01', quantity: 4 }] }], unreleasable: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return api;
}

function holdNext(api, key) {
  api.holdCounts[key] = (api.holdCounts[key] || 0) + 1;
}

async function releaseHold(api, key, status, json) {
  // The view sends its request after the key press: wait for it.
  await expect
    .poll(() => Boolean(api.pendingHolds[key]), { message: 'a held answer for ' + key })
    .toBe(true);
  const route = api.pendingHolds[key];
  delete api.pendingHolds[key];
  await route.fulfill(json === undefined ? { status } : { status, json });
}

test('issue2238 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  /* ------------------------------ Suppliers ------------------------------ */
  await page.setViewportSize({ width: 1280, height: 720 });
  const api = await registerApi(page);
  // Hold the first minimums list answer: the amount is typed while
  // it is still out, and the answer draws the screen again.
  holdNext(api, 'GET /api/supplier-order-minimums');
  await bootAs(page, '/#/suppliers', 'admin');

  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region']);
      return s && s.boxes['.sp-risk-region'][0].scrollHeight > s.boxes['.sp-risk-region'][0].clientHeight;
    })
    .toBe(true);

  // An amount typed with an answer arriving in the middle.
  await tabTo(page, (d) => d.testid === 'suppliers-minimum-amount');
  await page.keyboard.type('12');
  expect((await focusDesc(page)).value).toBe('12');
  await releaseHold(api, 'GET /api/supplier-order-minimums', 200, api.minStore);
  await expect
    .poll(async () => {
      const d = await focusDesc(page);
      return d && d.testid === 'suppliers-minimum-amount' && d.value === '12';
    })
    .toBe(true);
  await page.keyboard.type('50');
  expect((await focusDesc(page)).value).toBe('1250');

  // "Show items" keeps the focus and every place.
  await shiftTabTo(page, (d) => d.testid === 'suppliers-risk-items-toggle' && d.data['data-row-index'] === '0');
  let reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before Show items'));
  expect(reached.map((r) => r.scrollTop).every((v) => v > 0)).toBe(true);
  const beforeShowItems = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region']);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-risk-items-toggle' &&
        s.focus.data['data-row-index'] === '0' &&
        s.focus.text === 'Hide items' &&
        boxOf(s, '.sp-table-region').scrollTop === boxOf(beforeShowItems, '.sp-table-region').scrollTop &&
        boxOf(s, '.sp').scrollTop === boxOf(beforeShowItems, '.sp').scrollTop &&
        boxOf(s, '.sp-risk-region').scrollTop === boxOf(beforeShowItems, '.sp-risk-region').scrollTop &&
        boxOf(s, '.sp-second-region').scrollTop === boxOf(beforeShowItems, '.sp-second-region').scrollTop
      );
    })
    .toBe(true);

  // The short-only check box keeps the focus and every place.
  await tabTo(page, (d) => d.testid === 'suppliers-second-short-only');
  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before the check box'));
  const beforeCheck = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region']);
  await page.keyboard.press('Space');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-second-short-only' &&
        s.focus.checked === true &&
        boxOf(s, '.sp-table-region').scrollTop === boxOf(beforeCheck, '.sp-table-region').scrollTop &&
        boxOf(s, '.sp').scrollTop === boxOf(beforeCheck, '.sp').scrollTop &&
        boxOf(s, '.sp-risk-region').scrollTop === boxOf(beforeCheck, '.sp-risk-region').scrollTop &&
        boxOf(s, '.sp-second-region').scrollTop === boxOf(beforeCheck, '.sp-second-region').scrollTop
      );
    })
    .toBe(true);

  expect(pageErrors).toEqual([]);

  // "Show terms" for the same supplier keeps the place.
  await tabTo(page, (d) => d.testid === 'suppliers-terms-supplier');
  await page.keyboard.press('ArrowDown'); // choose SUP-01
  await tabTo(page, (d) => d.testid === 'suppliers-terms-show');
  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before Show terms'));
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-terms-show' &&
        boxOf(s, '.sp-terms-region').dataList === 'Supplier SUP-01' &&
        boxOf(s, '.sp-table-region').scrollTop === 120 &&
        boxOf(s, '.sp').scrollTop === 100
      );
    })
    .toBe(true);

  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
    { selector: '.sp-terms-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before Show terms again'));
  expect(reached[4].scrollTop).toBeGreaterThan(0);
  const beforeTermsAgain = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-terms-show' &&
        boxOf(s, '.sp-terms-region').scrollTop === boxOf(beforeTermsAgain, '.sp-terms-region').scrollTop &&
        boxOf(s, '.sp-table-region').scrollTop === boxOf(beforeTermsAgain, '.sp-table-region').scrollTop &&
        boxOf(s, '.sp').scrollTop === boxOf(beforeTermsAgain, '.sp').scrollTop
      );
    })
    .toBe(true);

  // "Show terms" for another supplier starts its table at the top,
  // and leaves every other place alone.
  await shiftTabTo(page, (d) => d.testid === 'suppliers-terms-supplier');
  await page.keyboard.press('ArrowDown'); // SUP-02
  await tabTo(page, (d) => d.testid === 'suppliers-terms-show');
  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
    { selector: '.sp-terms-region', top: 80 },
  ]);
  const beforeOtherTerms = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-terms-show' &&
        boxOf(s, '.sp-terms-region').dataList === 'Supplier SUP-02' &&
        boxOf(s, '.sp-terms-region').scrollTop === 0 &&
        boxOf(s, '.sp-table-region').scrollTop === boxOf(beforeOtherTerms, '.sp-table-region').scrollTop &&
        boxOf(s, '.sp-risk-region').scrollTop === boxOf(beforeOtherTerms, '.sp-risk-region').scrollTop &&
        boxOf(s, '.sp-second-region').scrollTop === boxOf(beforeOtherTerms, '.sp-second-region').scrollTop &&
        boxOf(s, '.sp').scrollTop === boxOf(beforeOtherTerms, '.sp').scrollTop
      );
    })
    .toBe(true);

  // Another window starts only its own table at the top.
  await shiftTabTo(page, (d) => d.testid === 'suppliers-window');
  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 120 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-risk-region', top: 80 },
    { selector: '.sp-second-region', top: 80 },
    { selector: '.sp-terms-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before the window change'));
  const beforeWindow = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
  await page.keyboard.press('ArrowUp'); // 365 days -> 180 days
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-risk-region', '.sp-second-region', '.sp-terms-region']);
      return (
        s &&
        s.focus.testid === 'suppliers-window' &&
        s.focus.value === '180' &&
        boxOf(s, '.sp-table-region').scrollTop === 0 &&
        boxOf(s, '.sp').scrollTop === boxOf(beforeWindow, '.sp').scrollTop &&
        boxOf(s, '.sp-risk-region').scrollTop === boxOf(beforeWindow, '.sp-risk-region').scrollTop &&
        boxOf(s, '.sp-second-region').scrollTop === boxOf(beforeWindow, '.sp-second-region').scrollTop &&
        boxOf(s, '.sp-terms-region').scrollTop === boxOf(beforeWindow, '.sp-terms-region').scrollTop
      );
    })
    .toBe(true);

  // After "Remove" the row now in its place has the focus, and a
  // further Enter removes nothing.
  await tabTo(page, (d) => d.testid === 'suppliers-minimum-remove' && d.data['data-id'] === '1');
  expect((await focusDesc(page)).row).toBe('1');
  reached = await setScrolls(page, [
    { selector: '.sp-table-region', top: 100 },
    { selector: '.sp', top: 100 },
    { selector: '.sp-minimums-region', top: 60 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'suppliers regions before Remove'));
  const beforeRemove = await snap(page, ['.sp-table-region', '.sp', '.sp-minimums-region']);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(page, ['.sp-table-region', '.sp', '.sp-minimums-region']);
      return (
        s &&
        s.focus.tag === 'TR' &&
        s.focus.row === '2' &&
        boxOf(s, '.sp-minimums-region').scrollTop === boxOf(beforeRemove, '.sp-minimums-region').scrollTop &&
        boxOf(s, '.sp-table-region').scrollTop === boxOf(beforeRemove, '.sp-table-region').scrollTop
      );
    })
    .toBe(true);
  expect(api.sent.filter((e) => e.method === 'DELETE').length).toBe(1);
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(page);
      return d && d.tag === 'TR' && d.row === '2';
    })
    .toBe(true);
  expect(api.sent.filter((e) => e.method === 'DELETE').length).toBe(1);

  /* ------------------------------ Releases ------------------------------ */
  const relPage = await page.context().newPage();
  relPage.on('pageerror', (error) => pageErrors.push(String(error)));
  await relPage.setViewportSize({ width: 1280, height: 720 });
  const relApi = await registerApi(relPage);
  await bootAs(relPage, '/#/releases', 'admin');

  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region']);
      return s && boxOf(s, '.rl-table-region').scrollHeight > boxOf(s, '.rl-table-region').clientHeight;
    })
    .toBe(true);

  // A state that names a prototype key reads itself in the badge,
  // never a value inherited from the badge map's prototype.
  await expect
    .poll(async () =>
      relPage.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid="releases-badge"]')).map((el) =>
          el.textContent.trim(),
        ),
      ),
    )
    .toEqual(expect.arrayContaining(['toString', 'constructor']));
  const stateBadges = await relPage.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="releases-badge"]')).map((el) =>
      el.textContent.trim(),
    ),
  );
  expect(stateBadges.some((text) => text.includes('function ') || text.includes('[object'))).toBe(false);

  // "Show transfer orders" keeps the focus and the table's place.
  await tabTo(relPage, (d) => d.testid === 'releases-transfers-show');
  reached = await setScrolls(relPage, [{ selector: '.rl-table-region', top: 120 }]);
  assertScrollable(reached[0], 'releases table before Show transfer orders');
  const beforeTransfersShow = await snap(relPage, ['.rl-table-region']);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region', '.rl-transfers-region']);
      return (
        s &&
        s.focus.testid === 'releases-transfers-show' &&
        s.focus.text === 'Refresh transfer orders' &&
        boxOf(s, '.rl-table-region').scrollTop === boxOf(beforeTransfersShow, '.rl-table-region').scrollTop
      );
    })
    .toBe(true);

  // Cap the transfers section and fix its region lower than the cap,
  // scroll both, then a chip press: only the order table starts at
  // its top; the transfers region keeps its place. The cap is a
  // stylesheet rule, not inline styles, so a rebuild keeps it.
  await relPage.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'issue2238-cap';
    style.textContent =
      '#app .rl-transfers{flex:0 0 200px !important;height:200px !important;max-height:200px !important}' +
      '#app .rl-transfers-region{flex:0 0 160px !important;height:160px !important;max-height:160px !important}';
    document.head.appendChild(style);
  });
  reached = await setScrolls(relPage, [
    { selector: '.rl-transfers', top: 30 },
    { selector: '.rl-transfers-region', top: 80 },
    { selector: '.rl-table-region', top: 120 },
  ]);
  assertScrollable(reached[0], 'capped transfers section before the chip');
  assertScrollable(reached[1], 'capped transfers region before the chip');
  expect(reached[0].scrollTop).toBeGreaterThan(0);
  expect(reached[1].scrollTop).toBeGreaterThan(0);
  await shiftTabTo(relPage, (d) => d.tag === 'BUTTON' && d.data['data-state'] === 'late');
  const beforeChip = await snap(relPage, ['.rl-table-region', '.rl-transfers', '.rl-transfers-region']);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region', '.rl-transfers', '.rl-transfers-region']);
      return (
        s &&
        s.focus.data['data-state'] === 'late' &&
        boxOf(s, '.rl-table-region').scrollTop === 0 &&
        boxOf(s, '.rl-transfers-region').scrollTop === boxOf(beforeChip, '.rl-transfers-region').scrollTop
      );
    })
    .toBe(true);
  // A further redraw with the cap still in force gives the
  // section its place back too.
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region', '.rl-transfers', '.rl-transfers-region']);
      return (
        s &&
        s.focus.data['data-state'] === 'late' &&
        boxOf(s, '.rl-transfers').scrollTop === boxOf(beforeChip, '.rl-transfers').scrollTop &&
        boxOf(s, '.rl-transfers-region').scrollTop === boxOf(beforeChip, '.rl-transfers-region').scrollTop
      );
    })
    .toBe(true);

  // An opened order keeps the focus.
  await tabTo(relPage, (d) => d.testid === 'releases-row' && d.data['data-row-id'] === '3');
  reached = await setScrolls(relPage, [
    { selector: '.rl-table-region', top: 40 },
    { selector: '.rl-transfers-region', top: 80 },
  ]);
  const beforeOpen = await snap(relPage, ['.rl-table-region', '.rl-transfers-region']);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region', '.rl-transfers-region']);
      return (
        s &&
        s.focus.testid === 'releases-row' &&
        s.focus.data['data-row-id'] === '3' &&
        boxOf(s, '.rl-table-region').scrollTop === boxOf(beforeOpen, '.rl-table-region').scrollTop &&
        boxOf(s, '.rl-transfers-region').scrollTop === boxOf(beforeOpen, '.rl-transfers-region').scrollTop
      );
    })
    .toBe(true);
  await expect(relPage.locator('[data-testid="releases-lines"]').first()).toBeVisible();
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(relPage);
      return d && d.testid === 'releases-row' && d.data['data-row-id'] === '3';
    })
    .toBe(true);

  // "Show standing grants" keeps the focus and every place.
  await tabTo(relPage, (d) => d.testid === 'releases-grants-show');
  reached = await setScrolls(relPage, [
    { selector: '.rl-table-region', top: 40 },
    { selector: '.rl-transfers-region', top: 80 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'releases regions before Show standing grants'));
  const beforeGrantsShow = await snap(relPage, ['.rl-table-region', '.rl-transfers-region']);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(relPage, ['.rl-table-region', '.rl-transfers-region', '.rl-grants-region']);
      return (
        s &&
        s.focus.testid === 'releases-grants-show' &&
        s.focus.text === 'Refresh standing grants' &&
        boxOf(s, '.rl-table-region').scrollTop === boxOf(beforeGrantsShow, '.rl-table-region').scrollTop &&
        boxOf(s, '.rl-transfers-region').scrollTop === boxOf(beforeGrantsShow, '.rl-transfers-region').scrollTop
      );
    })
    .toBe(true);

  // An outcome that names a prototype key reads itself in the badge,
  // never a value inherited from the badge map's prototype.
  await expect
    .poll(async () =>
      relPage.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid="releases-grant-run-outcome"]')).map((el) =>
          el.textContent.trim(),
        ),
      ),
    )
    .toEqual(expect.arrayContaining(['constructor', '__proto__']));
  const outcomeBadges = await relPage.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="releases-grant-run-outcome"]')).map((el) =>
      el.textContent.trim(),
    ),
  );
  expect(outcomeBadges.some((text) => text.includes('function ') || text.includes('[object'))).toBe(false);

  // Enter on "Revoke" arms it and the row has the focus; a second
  // Enter sends nothing; "Cancel" leaves the focus on the row.
  await tabTo(relPage, (d) => d.testid === 'releases-grant-revoke' && d.row === 'grant 41');
  expect((await focusDesc(relPage)).data['data-armed']).toBeUndefined();
  // Cap the grants section like the transfers one, so that the section
  // and its rows' region both have a place to keep.
  await relPage.evaluate(() => {
    const style = document.createElement('style');
    style.id = 'issue2238-grants-cap';
    style.textContent =
      '#app .rl-grants{flex:0 0 150px !important;height:150px !important;max-height:150px !important}' +
      '#app .rl-grants-region{flex:0 0 110px !important;height:110px !important;max-height:110px !important}';
    document.head.appendChild(style);
  });
  const grantBoxes = ['.rl-table-region', '.rl-grants', '.rl-grants-region'];
  reached = await setScrolls(relPage, [
    { selector: '.rl-table-region', top: 40 },
    { selector: '.rl-grants', top: 30 },
    { selector: '.rl-grants-region', top: 60, index: 0 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'releases boxes before Revoke'));
  const beforeRevoke = await snap(relPage, grantBoxes);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(relPage);
      return d && d.tag === 'TR' && d.row === 'grant 41';
    })
    .toBe(true);
  // The redraw that arms the button leaves every box where it stood.
  const armedPlaces = await snap(relPage, grantBoxes);
  for (const selector of grantBoxes) {
    expect(boxOf(armedPlaces, selector).scrollTop, selector + ' keeps its place').toBe(
      boxOf(beforeRevoke, selector).scrollTop,
    );
  }
  const armedButton = relPage.locator('[data-testid="releases-grant-revoke"][data-armed="yes"]');
  await expect(armedButton).toHaveCount(1);
  await expect(armedButton).toHaveText('Confirm revoke');
  expect(relApi.sent.filter((e) => e.method === 'POST' && e.path.indexOf('/revoke') !== -1).length).toBe(0);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(relPage);
      return d && d.tag === 'TR' && d.row === 'grant 41';
    })
    .toBe(true);
  expect(relApi.sent.filter((e) => e.method === 'POST' && e.path.indexOf('/revoke') !== -1).length).toBe(0);
  await relPage.keyboard.press('Tab');
  await tabTo(relPage, (d) => d.testid === 'releases-grant-cancel', 10);
  await relPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(relPage);
      return d && d.tag === 'TR' && d.row === 'grant 41';
    })
    .toBe(true);
  await expect(relPage.locator('[data-testid="releases-grant-revoke"][data-armed="yes"]')).toHaveCount(0);
  expect(relApi.sent.filter((e) => e.method === 'POST' && e.path.indexOf('/revoke') !== -1).length).toBe(0);
  const afterRevoke = await snap(relPage, ['.rl-table-region', '.rl-grants-region']);
  expect(boxOf(afterRevoke, '.rl-table-region').scrollTop).toBe(boxOf(beforeRevoke, '.rl-table-region').scrollTop);

  /* ------------------------------ S&OP ------------------------------ */
  const sopPage = await page.context().newPage();
  sopPage.on('pageerror', (error) => pageErrors.push(String(error)));
  await sopPage.setViewportSize({ width: 1280, height: 720 });
  const sopApi = await registerApi(sopPage);
  await bootAs(sopPage, '/#/sop', 'admin');
  await expect.poll(async () => await snap(sopPage, ['.sop-body'])).not.toBeNull();

  // "Show sign-offs" keeps the focus and the body's place.
  await tabTo(sopPage, (d) => d.testid === 'sop-history-show');
  reached = await setScrolls(sopPage, [{ selector: '.sop-body', top: 40 }]);
  assertScrollable(reached[0], 'S&OP body before Show sign-offs');
  const beforeHistoryShow = await snap(sopPage, ['.sop-body']);
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(sopPage, ['.sop-body']);
      return (
        s && s.focus.testid === 'sop-history-show' &&
        s.focus.text === 'Refresh sign-offs' &&
        boxOf(s, '.sop-body').scrollTop === boxOf(beforeHistoryShow, '.sop-body').scrollTop
      );
    })
    .toBe(true);

  // Demand signals, then "View figures" keeps the focus and places.
  await tabTo(sopPage, (d) => d.testid === 'sop-signals-show');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-signals-show' && d.text === 'Refresh demand signals';
    })
    .toBe(true);
  await tabTo(sopPage, (d) => d.testid === 'sop-history-view' && d.data['data-sop-history-index'] === '0');
  reached = await setScrolls(sopPage, [
    { selector: '.sop-body', top: 40 },
    { selector: '.sop-signals-region', top: 40 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'S&OP body/signals before View figures'));
  const beforeFigures = await snap(sopPage, ['.sop-body', '.sop-signals-region']);
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(sopPage, ['.sop-body', '.sop-signals-region']);
      return (
        s && s.focus.testid === 'sop-history-view' &&
        s.focus.data['data-sop-history-index'] === '0' &&
        boxOf(s, '.sop-body').scrollTop === boxOf(beforeFigures, '.sop-body').scrollTop &&
        boxOf(s, '.sop-signals-region').scrollTop === boxOf(beforeFigures, '.sop-signals-region').scrollTop
      );
    })
    .toBe(true);
  await expect(sopPage.locator('[data-testid="sop-history-figures"]')).toBeVisible();

  // "Close" hands the focus back to a control in the same part.
  await tabTo(sopPage, (d) => d.testid === 'sop-history-close');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-history-view' && d.data['data-sop-history-index'] === '0';
    })
    .toBe(true);
  await expect(sopPage.locator('[data-testid="sop-history-figures"]')).toHaveCount(0);

  // "Refresh" with its answer held back keeps the focus and places.
  holdNext(sopApi, 'GET /api/sop/review?months=3');
  await tabTo(sopPage, (d) => d.testid === 'sop-refresh');
  reached = await setScrolls(sopPage, [
    { selector: '.sop-body', top: 40 },
    { selector: '.sop-signals-region', top: 40 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'S&OP body/signals before Refresh'));
  const beforeSopRefresh = await snap(sopPage, ['.sop-body', '.sop-signals-region']);
  await sopPage.keyboard.press('Enter');
  await releaseHold(sopApi, 'GET /api/sop/review?months=3', 200, sopReviewAnswer(sopApi));
  await expect
    .poll(async () => {
      const s = await snap(sopPage, ['.sop-body', '.sop-signals-region']);
      return (
        s && s.focus.testid === 'sop-refresh' &&
        boxOf(s, '.sop-body').scrollTop === boxOf(beforeSopRefresh, '.sop-body').scrollTop &&
        boxOf(s, '.sop-signals-region').scrollTop === boxOf(beforeSopRefresh, '.sop-signals-region').scrollTop
      );
    })
    .toBe(true);

  // "Sign off" opens its panel with the focus in the note.
  await tabTo(sopPage, (d) => d.testid === 'sop-signoff-open');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-signoff-text';
    })
    .toBe(true);
  await sopPage.keyboard.type('Keep ');
  // A note typed while a demand-signals answer arrives keeps its
  // text and its caret.
  holdNext(sopApi, 'GET /api/demand-signals?limit=200');
  await tabTo(sopPage, (d) => d.testid === 'sop-signals-show');
  await sopPage.keyboard.press('Enter');
  await shiftTabTo(sopPage, (d) => d.testid === 'sop-signoff-text');
  await sopPage.keyboard.type('me');
  // The caret stands inside the note when the answer comes, not at its
  // end, where a text put back after the caret would also leave it.
  await sopPage.keyboard.press('ArrowLeft');
  await sopPage.keyboard.press('ArrowLeft');
  await sopPage.evaluate(() => {
    document.querySelector('#app .sop-body').setAttribute('data-issue2238-old', '');
  });
  await releaseHold(sopApi, 'GET /api/demand-signals?limit=200', 200, demandSignalRows());
  await expect(sopPage.locator('[data-issue2238-old]')).toHaveCount(0);
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return (
        d && d.testid === 'sop-signoff-text' && d.value === 'Keep me' && d.selStart === 5 && d.selEnd === 5
      );
    })
    .toBe(true);
  await sopPage.keyboard.type('!');
  expect((await focusDesc(sopPage)).value).toBe('Keep !me');

  // "Cancel" leads back to "Sign off".
  await tabTo(sopPage, (d) => d.testid === 'sop-signoff-cancel');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-signoff-open';
    })
    .toBe(true);

  // A stored sign-off leads back to the button too.
  await tabTo(sopPage, (d) => d.testid === 'sop-signoff-open');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-signoff-text';
    })
    .toBe(true);
  await sopPage.keyboard.type('Stored note');
  // The keyboard leaves the note for another control and comes back
  // before the sign-off is stored: the focus still goes back to
  // "Sign off", not to the control pressed last.
  await tabTo(sopPage, (d) => d.testid === 'sop-signals-show');
  await sopPage.keyboard.press('Enter');
  await shiftTabTo(sopPage, (d) => d.testid === 'sop-signoff-text');
  await tabTo(sopPage, (d) => d.testid === 'sop-signoff-confirm');
  await sopPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(sopPage);
      return d && d.testid === 'sop-signoff-open' && d.text.indexOf('again') !== -1;
    })
    .toBe(true);

  /* ------------------------------ Order plan ------------------------------ */
  const ordPage = await page.context().newPage();
  ordPage.on('pageerror', (error) => pageErrors.push(String(error)));
  await ordPage.setViewportSize({ width: 1280, height: 720 });
  const ordApi = await registerApi(ordPage);
  await bootAs(ordPage, '/#/orders', 'admin');
  await expect.poll(async () => await snap(ordPage, ['.op-body', '.op-top-ups-region'])).not.toBeNull();

  // The release panel of the acumatica block that shares its code
  // with the odoo block keeps the focus in its own block.
  await tabTo(ordPage, (d) => d.testid === 'orders-release' && blockIs(d.row, 'acumatica', 'SHARED'));
  reached = await setScrolls(ordPage, [{ selector: '.op-body', top: 40 }]);
  assertScrollable(reached[0], 'Order plan body before the first release');
  const beforeReleaseShared = await snap(ordPage, ['.op-body']);
  await ordPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(ordPage);
      return d && d.testid === 'orders-release' && blockIs(d.row, 'acumatica', 'SHARED');
    })
    .toBe(true);
  await expect(ordPage.locator('[data-testid="orders-release-panel"]').first()).toBeVisible();

  // The release panel of another supplier keeps the focus there.
  await tabTo(ordPage, (d) => d.testid === 'orders-release' && blockIs(d.row, 'acumatica', 'ONLY-1'));
  reached = await setScrolls(ordPage, [{ selector: '.op-body', top: 40 }]);
  assertScrollable(reached[0], 'Order plan body before the second release');
  const beforeReleaseOnly = await snap(ordPage, ['.op-body']);
  await ordPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(ordPage, ['.op-body']);
      return (
        s && s.focus.testid === 'orders-release' && blockIs(s.focus.row, 'acumatica', 'ONLY-1') &&
        boxOf(s, '.op-body').scrollTop === boxOf(beforeReleaseOnly, '.op-body').scrollTop
      );
    })
    .toBe(true);

  // A top-up check box keeps the focus and the body's place.
  await tabTo(ordPage, (d) =>
    d.testid === 'orders-top-up-choose' && d.data['data-item'] === 'IT-SHARED-01');
  reached = await setScrolls(ordPage, [{ selector: '.op-body', top: 40 }]);
  assertScrollable(reached[0], 'Order plan body before a top-up tick');
  const beforeTopUp = await snap(ordPage, ['.op-body']);
  await ordPage.keyboard.press('Space');
  await expect
    .poll(async () => {
      const s = await snap(ordPage, ['.op-body']);
      return (
        s && s.focus.testid === 'orders-top-up-choose' &&
        s.focus.data['data-item'] === 'IT-SHARED-01' && s.focus.checked === true &&
        boxOf(s, '.op-body').scrollTop === boxOf(beforeTopUp, '.op-body').scrollTop
      );
    })
    .toBe(true);

  // The transfer suggestions and their release panel's "Cancel".
  await tabTo(ordPage, (d) => d.testid === 'orders-transfers-show');
  await ordPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(ordPage);
      return d && d.testid === 'orders-transfers-show' && d.text === 'Refresh transfer suggestions';
    })
    .toBe(true);
  await tabTo(ordPage, (d) =>
    d.testid === 'orders-transfer-release' && d.data['data-item'] === 'IT-TR-01');
  await ordPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(ordPage);
      return d && d.testid === 'orders-transfer-release' && d.data['data-item'] === 'IT-TR-01';
    })
    .toBe(true);
  await expect(ordPage.locator('[data-testid="orders-transfer-panel"]')).toBeVisible();
  await tabTo(ordPage, (d) => d.testid === 'orders-transfer-cancel');
  await ordPage.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const d = await focusDesc(ordPage);
      return d && d.testid === 'orders-transfer-release' && d.data['data-item'] === 'IT-TR-01';
    })
    .toBe(true);
  await expect(ordPage.locator('[data-testid="orders-transfer-panel"]')).toHaveCount(0);

  // "Refresh" with its answer held back keeps the focus and place.
  holdNext(ordApi, 'GET /api/supply-plan?horizon_days=7');
  await tabTo(ordPage, (d) => d.testid === 'orders-refresh');
  reached = await setScrolls(ordPage, [{ selector: '.op-body', top: 40 }]);
  assertScrollable(reached[0], 'Order plan body before Refresh');
  const beforeOrdRefresh = await snap(ordPage, ['.op-body']);
  await ordPage.keyboard.press('Enter');
  await releaseHold(ordApi, 'GET /api/supply-plan?horizon_days=7', 200, supplyPlanAnswer());
  await expect
    .poll(async () => {
      const s = await snap(ordPage, ['.op-body']);
      return (
        s && s.focus.testid === 'orders-refresh' &&
        boxOf(s, '.op-body').scrollTop === boxOf(beforeOrdRefresh, '.op-body').scrollTop
      );
    })
    .toBe(true);

  /* ------------------------------ 390x844 ------------------------------ */
  const mobSop = await page.context().newPage();
  mobSop.on('pageerror', (error) => pageErrors.push(String(error)));
  await mobSop.setViewportSize({ width: 390, height: 844 });
  const mobSopApi = await registerApi(mobSop);
  await bootAs(mobSop, '/#/sop', 'admin');
  await expect.poll(async () => await snap(mobSop, ['.sop-body'])).not.toBeNull();
  for (const [wanted, table] of [
    ['sop-signals-show', 'sop-signals-table'],
    ['sop-scenarios-show', 'sop-scenarios-table'],
    ['sop-history-show', 'sop-history-table'],
  ]) {
    await tabTo(mobSop, (d) => d.testid === wanted);
    await mobSop.keyboard.press('Enter');
    await expect
      .poll(async () => {
        const d = await focusDesc(mobSop);
        return d && d.testid === wanted;
      })
      .toBe(true);
    await expect(mobSop.locator('[data-testid="' + table + '"]')).toBeVisible();
  }
  void mobSopApi;
  await expect
    .poll(async () => {
      const s = await snap(mobSop, [
        '.sop-table-region', '.sop-since-region', '.sop-signals-region',
        '.sop-scenarios-region', '.sop-history-region',
      ]);
      return s && s.boxes['.sop-table-region'][0].scrollWidth > s.boxes['.sop-table-region'][0].clientWidth;
    })
    .toBe(true);
  await tabTo(mobSop, (d) => d.testid === 'sop-refresh');
  reached = await setScrolls(mobSop, [
    { selector: '.sop-table-region', left: 40 },
    { selector: '.sop-since-region', left: 40 },
    { selector: '.sop-signals-region', top: 40 },
    { selector: '.sop-scenarios-region', left: 40 },
    { selector: '.sop-history-region', left: 40 },
  ]);
  reached.forEach((r) => assertScrollable(r, 'S&OP regions at 390x844'));
  const beforeMobSop = await snap(mobSop, [
    '.sop-table-region', '.sop-since-region', '.sop-signals-region',
    '.sop-scenarios-region', '.sop-history-region',
  ]);
  await mobSop.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(mobSop, [
        '.sop-table-region', '.sop-since-region', '.sop-signals-region',
        '.sop-scenarios-region', '.sop-history-region',
      ]);
      if (!s || s.focus.testid !== 'sop-refresh') return false;
      return ['.sop-table-region', '.sop-since-region', '.sop-signals-region',
        '.sop-scenarios-region', '.sop-history-region'].every((sel) =>
        boxOf(s, sel).scrollTop === boxOf(beforeMobSop, sel).scrollTop &&
        boxOf(s, sel).scrollLeft === boxOf(beforeMobSop, sel).scrollLeft);
    })
    .toBe(true);

  const mobOrd = await page.context().newPage();
  mobOrd.on('pageerror', (error) => pageErrors.push(String(error)));
  await mobOrd.setViewportSize({ width: 390, height: 844 });
  await registerApi(mobOrd);
  await bootAs(mobOrd, '/#/orders', 'admin');
  await expect.poll(async () => await snap(mobOrd, ['.op-body', '.op-top-ups-region'])).not.toBeNull();
  await tabTo(mobOrd, (d) => d.testid === 'orders-transfers-show');
  await mobOrd.keyboard.press('Enter');
  await expect.poll(async () => await snap(mobOrd, ['.op-transfers-region'])).not.toBeNull();
  const mobileScrollItems = [];
  for (let i = 0; i < 4; i += 1) {
    mobileScrollItems.push({ selector: '.op-lines-region', left: 40, index: i });
    mobileScrollItems.push({ selector: '.op-top-ups-region', left: 40, index: i });
  }
  mobileScrollItems.push({ selector: '.op-transfers-region', left: 40 });
  await tabTo(mobOrd, (d) => d.testid === 'orders-refresh');
  reached = await setScrolls(mobOrd, mobileScrollItems);
  reached.forEach((r) => assertScrollable(r, 'Order plan regions at 390x844'));
  const beforeMobOrd = await snap(mobOrd, [
    '.op-lines-region', '.op-top-ups-region', '.op-transfers-region',
  ]);
  await mobOrd.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const s = await snap(mobOrd, [
        '.op-lines-region', '.op-top-ups-region', '.op-transfers-region',
      ]);
      if (!s || s.focus.testid !== 'orders-refresh') return false;
      return ['.op-lines-region', '.op-top-ups-region', '.op-transfers-region'].every((sel) =>
        s.boxes[sel].every((box, i) =>
          box.scrollTop === beforeMobOrd.boxes[sel][i].scrollTop &&
          box.scrollLeft === beforeMobOrd.boxes[sel][i].scrollLeft));
    })
    .toBe(true);

  expect(pageErrors).toEqual([]);
});
