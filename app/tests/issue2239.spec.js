// Proving spec for AIERP issue #2239 — focus and scroll places
// survive rebuilds through Shared.placeKeeper on Aggregate,
// Across ERPs, Guidance and Scenario.
//
// Every /api/* call is answered by the spec. Held gates pause a
// chosen answer so the pass can see the screen while it is out
// and again when it lands; held-route state is reset before each
// screen, so each screen is verified on its own. Places are read
// in one page.evaluate per screen, repeated with expect.poll;
// a snapshot returns null for anything not on the screen yet.

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(240000);

const SITES = ['WH-ATL', 'WH-BOS', 'WH-CHI', 'WH-DAL', 'WH-SEA', 'WH-NYC'];
const MONTHS = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];

const PROJECTION = SITES.map((code, i) => ({
  group: { code },
  item_sites_without_unit_cost: 0,
  buckets: MONTHS.map((month, j) => ({
    month,
    projected_demand_units: 100 + i * 7 + j * 3,
    projected_supply_units: 112 + i * 5 + j * 2,
    projected_on_hand_units: 40 + i * 2 + j,
    projected_shortfall: false,
    planned_receipts_units: 90 + i * 4 + j * 2,
    planned_on_hand_units: 36 + i * 2 + j,
    planned_shortfall: false,
  })),
}));

const SPEND = {
  months: MONTHS.map((month) => ({
    month,
    committed_spend: '38000.00',
    planned_spend: '20000.00',
    total_spend: '58000.00',
    budget: '50000.00',
    remaining: '-8000.00',
    over_budget: true,
  })),
  item_sites_without_unit_cost: 0,
};

function deferralCandidate(i) {
  return {
    item_code: 'ITM-' + String(i + 1).padStart(2, '0'),
    site_code: SITES[i % 6],
    quantity: 64,
    value: '1600.00',
    cover_days_if_deferred: 21.5,
    suggested: true,
  };
}
// Twelve suggested orders in all: eight in the first month, so
// its table scrolls, and one in each of the next four.
const DEFERRALS = {
  months: MONTHS.map((month, i) => ({
    month,
    overrun: '8000.00',
    suggested_value: '3200.00',
    uncovered: '4800.00',
    next_month_over_after: false,
    candidates: i === 0
      ? Array.from({ length: 8 }, (_, k) => deferralCandidate(k))
      : i < 5
        ? [deferralCandidate(8 + i - 1)]
        : [],
  })),
};

const RELEASE = {
  acumatica_available: true,
  total_value: '15006.00',
  unreleasable: [],
  groups: Array.from({ length: 12 }, (_, i) => ({
    warehouse_code: SITES[i % 6],
    vendor_code: 'VND-' + (i % 4 + 1),
    lines: [{ line: 1 }],
    value: '1250.50',
    outcome: 'would_create',
  })),
};

const SIMULATE = (() => {
  const rows = Array.from({ length: 40 }, (_, i) => {
    const baseline = 500 + i * 37;
    const delta = i % 4 === 0 ? 15 : i % 4 === 1 ? -10 : i % 4 === 2 ? 25 : 0;
    return {
      item_code: 'SIM-' + String(i + 1).padStart(2, '0'),
      site_code: i % 3 === 0 ? 'WH-ATL' : 'WH-SEA',
      baseline: { reorder_point_units: baseline, safety_stock_units: 90 + i },
      scenario: { reorder_point_units: baseline + delta, safety_stock_units: 90 + i + Math.round(delta / 2) },
      reorder_point_units_delta: delta,
      safety_stock_units_delta: Math.round(delta / 2),
    };
  });
  return {
    summary: {
      item_sites: rows.length,
      reorder_point_units_delta_total: rows.reduce((a, r) => a + r.reorder_point_units_delta, 0),
      safety_stock_units_delta_total: rows.reduce((a, r) => a + r.safety_stock_units_delta, 0),
      reorder_point_up: rows.filter((r) => r.reorder_point_units_delta > 0).length,
      reorder_point_down: rows.filter((r) => r.reorder_point_units_delta < 0).length,
      reorder_point_unchanged: rows.filter((r) => r.reorder_point_units_delta === 0).length,
      dollar_impact: -84210.55,
      pipeline_dollar_impact: -1200.0,
      item_sites_without_unit_cost: 0,
    },
    item_sites: rows,
  };
})();

function acrossRow(n) {
  // Twenty-eight sites a side, so each site region has real scroll
  // room for the 20 px place the pass sets on it.
  const sites = Array.from({ length: 28 }, (_, k) => ({
    site_code: 'SITE-' + String(k + 1).padStart(2, '0'),
    on_hand_units: 100 + k * 10,
    daily_demand: 5 + k,
    days_of_cover: Math.max(0, 20 - k),
    reorder_point_units: 50 + k,
    suggested_order_quantity: 20 + k,
    stockout_category: null,
    excess_units: null,
  }));
  return {
    item_code: 'XERP-' + String(n).padStart(2, '0'),
    description: 'Item ' + n,
    opportunity: n % 2 === 1,
    short_side: 'acumatica',
    excess_side: 'odoo',
    suggested_move_units: n % 2 === 1 ? 25 : null,
    sides: [
      { source_system: 'acumatica', item_code: 'AC-' + n, on_hand_units: 120, sites },
      { source_system: 'odoo', item_code: 'OD-' + n, on_hand_units: 340, sites },
    ],
  };
}
const ACROSS = { rows: Array.from({ length: 12 }, (_, i) => acrossRow(i + 1)) };
const CURRENCIES = {
  reporting_currency: 'USD',
  sources: [
    { source_system: 'acumatica', currencies: ['USD'] },
    { source_system: 'odoo', currencies: ['USD'] },
  ],
};

function guidanceItem(n) {
  const types = ['direction', 'design', 'boundary', 'roadmap'];
  return {
    key: 'GUID-' + String(n).padStart(2, '0'),
    hash: 'bbbb' + String(n).padStart(6, '0'),
    stamp: 'GUID-' + String(n).padStart(2, '0') + '@bbbb' + String(n).padStart(6, '0'),
    type: types[n % 4],
    scope: 'SHOP',
    area: 'area-' + n,
    area_title: 'Area ' + n,
    title: n === 1 ? 'Release window' : 'Item ' + n,
    statement: n === 1 ? 'Rule 12 sets the release window.' : 'Statement ' + n + ' about stock and supply.',
    status: n === 20 ? 'retired' : 'active',
    decided_by: 'github:planner',
    decided_on: '2026-11-02',
    decided_under: null,
    decided_ref: null,
    authority: null,
    since: '2026-11-10T09:00:00+00:00',
  };
}
const GUIDANCE = {
  publication: { id: 7, source: 'commit-7', published_at: '2026-11-12T08:30:00+00:00', published_by: 'admin', item_count: 20 },
  items: Array.from({ length: 20 }, (_, i) => guidanceItem(i + 1)),
};
const HISTORY_GUID_01 = {
  key: 'GUID-01',
  current: true,
  versions: [{
    hash: 'bbbb000001', stamp: 'GUID-01@bbbb000001', type: 'direction', scope: 'SHOP',
    area: 'release', area_title: 'Release cadence', title: 'Release window',
    statement: 'Rule 12 sets the release window.', status: 'active', current: true,
    decided_by: 'github:planner', decided_on: '2026-11-02',
    first: { publication_id: 7, source: 'commit-7', published_at: '2026-11-12T08:30:00+00:00', published_by: 'admin' },
    last: { publication_id: 7, source: 'commit-7', published_at: '2026-11-12T08:30:00+00:00', published_by: 'admin' },
  }],
};

function freshState() {
  return {
    hold: {},
    deferralsFail: false,
    releaseMode: 'success',
    releaseRequests: 0,
    delete404Next: false,
    savedList: [
      { id: 's1', name: 'First', service_level: 0.98, demand_multiplier: 1.2, lead_time_multiplier: null },
      { id: 's2', name: 'Second', service_level: null, demand_multiplier: null, lead_time_multiplier: 1.1 },
    ],
  };
}

function makeGate() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

async function mockApi(p, state) {
  await p.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const hold = async (key) => { if (state.hold[key]) await state.hold[key].promise; };
    if (path === '/api/feed/status') {
      return route.fulfill({ status: 200, json: { synced_at: '2026-12-18T08:00:00Z', data_through: '2026-12-18' } });
    }
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, json: [{ key: 'aggregate.projected_excess_multiple', value: 3 }] });
    }
    if (path === '/api/scenarios' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: state.savedList.map((row) => ({ ...row })) });
    }
    if (path === '/api/aggregate/projection') {
      await hold('projection');
      return route.fulfill({ status: 200, json: PROJECTION });
    }
    if (path === '/api/aggregate/spend') {
      return route.fulfill({ status: 200, json: SPEND });
    }
    if (path === '/api/aggregate/deferrals') {
      await hold('deferrals');
      if (state.deferralsFail) {
        return route.fulfill({ status: 500, json: { detail: 'deferral boom' } });
      }
      return route.fulfill({ status: 200, json: DEFERRALS });
    }
    if (path === '/api/aggregate/release' && request.method() === 'POST') {
      state.releaseRequests += 1;
      await hold('release');
      let body = {};
      try { body = request.postDataJSON() || {}; } catch (e) { body = {}; }
      if (body.confirm === true && state.releaseMode === '502') {
        return route.fulfill({ status: 502, json: { detail: 'ERP unavailable' } });
      }
      if (body.confirm === true && state.releaseMode === 'malformed') {
        return route.fulfill({ status: 200, json: { total_value: '15006.00' } });
      }
      return route.fulfill({ status: 200, json: RELEASE });
    }
    if (path === '/api/scenarios/simulate' && request.method() === 'POST') {
      await hold('simulate');
      return route.fulfill({ status: 200, json: SIMULATE });
    }
    if (path === '/api/cross-erp/items') {
      await hold('across');
      return route.fulfill({ status: 200, json: ACROSS });
    }
    if (path === '/api/erp-currencies') {
      return route.fulfill({ status: 200, json: CURRENCIES });
    }
    if (path === '/api/guidance') {
      await hold('guidance');
      return route.fulfill({ status: 200, json: GUIDANCE });
    }
    if (path.startsWith('/api/guidance/items/')) {
      return route.fulfill({ status: 200, json: HISTORY_GUID_01 });
    }
    if (path === '/api/scenarios' && request.method() === 'POST') {
      await hold('save');
      let body = {};
      try { body = request.postDataJSON() || {}; } catch (e) { body = {}; }
      const created = { id: 's-peak', name: body.name || 'Peak', service_level: body.service_level ?? null, demand_multiplier: body.demand_multiplier ?? null, lead_time_multiplier: body.lead_time_multiplier ?? null };
      if (!state.savedList.some((row) => row.id === created.id)) state.savedList.unshift(created);
      return route.fulfill({ status: 201, json: created });
    }
    if (path.startsWith('/api/scenarios/') && request.method() === 'DELETE') {
      const id = decodeURIComponent(path.slice('/api/scenarios/'.length));
      state.savedList = state.savedList.filter((row) => row.id !== id);
      if (state.delete404Next) {
        state.delete404Next = false;
        return route.fulfill({ status: 404, json: { detail: 'Already gone' } });
      }
      return route.fulfill({ status: 200, json: {} });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

const AGG_SNAPSHOT = () => {
  const root = document.querySelector('#aggregate-root');
  if (!root) return null;
  const ae = document.activeElement;
  const wrap = (sel) => {
    const el = root.querySelector(sel);
    if (!el) return null;
    return { top: el.scrollTop, left: el.scrollLeft, dataList: el.getAttribute('data-list') };
  };
  const text = (sel) => { const el = root.querySelector(sel); return el ? el.textContent : null; };
  const val = (sel) => { const el = root.querySelector(sel); return el ? el.value : null; };
  return {
    focused: ae ? (ae.getAttribute('data-testid') || ae.id || null) : null,
    rootTop: root.scrollTop,
    groups: root.querySelectorAll('.ag-group').length,
    skeleton: !!root.querySelector('[data-testid="aggregate-skeleton"]'),
    deferralRetry: !!root.querySelector('[data-testid="aggregate-deferrals-retry"]'),
    deferralSkeleton: !!root.querySelector('[data-testid="aggregate-deferrals-skeleton"]'),
    deferralWraps: Array.from(root.querySelectorAll('.ag-deferral-wrap')).map((el) => ({ top: el.scrollTop, left: el.scrollLeft })),
    gridWrap: wrap('.ag-grid .ag-table-wrap'),
    spendWrap: wrap('.ag-spend-wrap'),
    releaseWrap: wrap('.ag-release-wrap'),
    releaseRows: root.querySelectorAll('.ag-release-table tbody tr').length,
    summary: text('[data-testid="aggregate-release-summary"]'),
    releaseError: text('[data-testid="aggregate-release-error"]'),
    loading: !!root.querySelector('[data-testid="aggregate-release-loading"]'),
    ask: !!root.querySelector('[data-testid="aggregate-release-confirm-ask"]'),
    months: val('[data-testid="aggregate-months"]'),
    unit: val('[data-testid="aggregate-unit-toggle"]'),
    plan: val('[data-testid="aggregate-plan-toggle"]'),
    releaseMonth: val('[data-testid="aggregate-release-month"]'),
  };
};

const ACROSS_SNAPSHOT = () => {
  const root = document.querySelector('#across-root');
  if (!root) return null;
  const body = root.querySelector('.across-body');
  const ae = document.activeElement;
  return {
    focused: ae ? (ae.getAttribute('data-testid') || ae.id || null) : null,
    items: root.querySelectorAll('[data-testid="across-item"]').length,
    skeleton: !!root.querySelector('.across-skel'),
    currencies: root.querySelectorAll('[data-testid="across-side-currency"]').length,
    bodyTop: body ? body.scrollTop : null,
    regions: Array.from(root.querySelectorAll('.across-site-region')).slice(0, 2).map((el) => ({ top: el.scrollTop, left: el.scrollLeft })),
  };
};

const GUID_SNAPSHOT = () => {
  const root = document.querySelector('#guidance-root');
  if (!root) return null;
  const body = root.querySelector('.g-body');
  const find = root.querySelector('#guidance-find-input');
  const ae = document.activeElement;
  const versions = root.querySelector('[data-testid="guidance-versions"]');
  const count = root.querySelector('[data-testid="guidance-count"]');
  return {
    focused: ae ? (ae.getAttribute('data-testid') || ae.id || null) : null,
    value: find ? find.value : null,
    caret: find && typeof find.selectionStart === 'number' ? find.selectionStart : null,
    countText: count ? count.textContent : null,
    visible: root.querySelectorAll('[data-testid="guidance-item"]').length,
    bodyTop: body ? body.scrollTop : null,
    versionsHidden: versions ? versions.hidden : null,
    versionRows: root.querySelectorAll('.g-version').length,
    skeleton: !!root.querySelector('.g-skel'),
  };
};

const SCN_SNAPSHOT = () => {
  const root = document.querySelector('#scenario-root');
  if (!root) return null;
  const view = document.getElementById('view-scenario');
  const region = root.querySelector('.sc-table-region');
  const ae = document.activeElement;
  const msg = root.querySelector('[data-testid="scenario-save-msg"]');
  const select = root.querySelector('[data-testid="scenario-saved-select"]');
  const del = root.querySelector('[data-testid="scenario-delete"]');
  return {
    focused: ae ? (ae.getAttribute('data-testid') || ae.id || null) : null,
    viewTop: view ? view.scrollTop : null,
    regionTop: region ? region.scrollTop : null,
    rows: root.querySelectorAll('[data-testid="scenario-row"]').length,
    skeleton: !!root.querySelector('[data-testid="scenario-skeleton"]'),
    saveMsg: msg ? msg.textContent : null,
    selectValue: select ? select.value : null,
    selectOptions: select ? select.querySelectorAll('option').length : null,
    deleteDisabled: del ? del.disabled : null,
  };
};

async function focusTestid(p, testid) {
  await p.evaluate((tid) => {
    const el = document.querySelector('[data-testid="' + tid + '"]');
    if (el) el.focus({ preventScroll: true });
  }, testid);
}

test('issue2239 freeform', async ({ page }) => {
  // ------------------------------ Aggregate -------------------------
  {
    const state = freshState();
    state.deferralsFail = true;
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 1440, height: 900 });
    await mockApi(p, state);
    await bootAs(p, '/#/aggregate', 'admin');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.groups)).toBe(6);
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.deferralRetry)).toBe(true);

    // Retry suggestions: focus it, hold the answer, Enter.
    const deferralGate = makeGate();
    state.hold.deferrals = deferralGate;
    state.deferralsFail = false;
    await focusTestid(p, 'aggregate-deferrals-retry');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused)).toBe('aggregate-deferrals-retry');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.deferralSkeleton)).toBe(true);
    deferralGate.resolve();
    delete state.hold.deferrals;
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({
      focused: 'aggregate-deferrals',
      groups: 6,
    });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.deferralWraps.length)).toBe(6);

    // Scroll the column and a deferral table, then switch Figures.
    await p.evaluate(() => {
      document.querySelector('#aggregate-root').scrollTop = 120;
      const wrap = document.querySelector('.ag-deferral-wrap');
      if (wrap) wrap.scrollTop = 40;
    });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.rootTop === 120 && s.deferralWraps[0] && s.deferralWraps[0].top === 40)).toBe(true);
    await focusTestid(p, 'aggregate-unit-toggle');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused === 'aggregate-unit-toggle' && s.unit === 'dollars' && s.rootTop === 120 && s.deferralWraps[0] && s.deferralWraps[0].top === 40)).toBe(true);
    await p.keyboard.press('ArrowUp');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-unit-toggle', unit: 'units', rootTop: 120 });

    // Months: hold the projection answer.
    const projectionGate = makeGate();
    state.hold.projection = projectionGate;
    await focusTestid(p, 'aggregate-months');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.skeleton)).toBe(true);
    projectionGate.resolve();
    delete state.hold.projection;
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused === 'aggregate-months' && s.months === '9' && s.groups === 6 && s.rootTop === 120 && s.deferralWraps[0] && s.deferralWraps[0].top === 40)).toBe(true);

    // Plan: planned view shows the release panel.
    await focusTestid(p, 'aggregate-plan-toggle');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused === 'aggregate-plan-toggle' && s.plan === 'planned' && s.rootTop === 120 && s.deferralWraps[0] && s.deferralWraps[0].top === 40)).toBe(true);

    // Preview: hold the release answer, then the button has it again.
    const previewGate = makeGate();
    state.hold.release = previewGate;
    await focusTestid(p, 'aggregate-release-preview');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.loading)).toBe(true);
    previewGate.resolve();
    delete state.hold.release;
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({
      focused: 'aggregate-release-preview', releaseRows: 12,
    });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.summary)).toContain('12 purchase orders');

    // Scroll the release table, open the ask, press Enter again.
    await p.evaluate(() => {
      const wrap = document.querySelector('.ag-release-wrap');
      if (wrap) wrap.scrollTop = 50;
    });
    await focusTestid(p, 'aggregate-release-confirm');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-confirm-ask', ask: true });
    const callsBefore = state.releaseRequests;
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused)).toBe('aggregate-release-confirm-ask');
    expect(state.releaseRequests).toBe(callsBefore);

    // Tab to Cancel, Enter: the release button has it.
    await p.keyboard.press('Tab');
    await p.keyboard.press('Tab');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused)).toBe('aggregate-release-confirm-no');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-confirm', ask: false });

    // Confirm: the loading note has it, then the summary.
    const confirmGate = makeGate();
    state.hold.release = confirmGate;
    await focusTestid(p, 'aggregate-release-confirm');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.focused)).toBe('aggregate-release-confirm-yes');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-loading', loading: true });
    confirmGate.resolve();
    delete state.hold.release;
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-summary', releaseRows: 12 });

    // Another month starts at its top.
    const firstMonth = (await p.evaluate(AGG_SNAPSHOT)).releaseMonth;
    await focusTestid(p, 'aggregate-release-month');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.releaseMonth && s.releaseMonth !== firstMonth)).toBeTruthy();
    await focusTestid(p, 'aggregate-release-preview');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-preview', releaseRows: 12 });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.releaseWrap && s.releaseWrap.top)).toBe(0);

    // Confirm into a 502: the error has it.
    state.releaseMode = '502';
    await focusTestid(p, 'aggregate-release-confirm');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-error' });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.releaseError)).toContain('ERP unavailable');

    // Confirm into an answer without its figures: the error has it.
    state.releaseMode = 'malformed';
    await focusTestid(p, 'aggregate-release-confirm');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ focused: 'aggregate-release-error' });
    expect(errors).toEqual([]);
    await p.close();
  }

  // ------------------------------ Across ERPs -------------------------
  {
    const state = freshState();
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 1440, height: 900 });
    await mockApi(p, state);
    await bootAs(p, '/#/across', 'admin');
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.items)).toBe(12);
    // Both reads of the initial load have landed: the currency read
    // redraws the screen after the items, so the places below are set
    // only once no initial redraw is still out.
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.currencies)).toBe(24);
    await p.evaluate(() => {
      const body = document.querySelector('.across-body');
      if (body) body.scrollTop = 300;
      const region = document.querySelector('.across-site-region');
      if (region) region.scrollTop = 20;
    });
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.bodyTop === 300 && s.regions[0] && s.regions[0].top === 20)).toBe(true);
    const gate = makeGate();
    state.hold.across = gate;
    await focusTestid(p, 'across-refresh');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.skeleton)).toBe(true);
    gate.resolve();
    delete state.hold.across;
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.items)).toBe(12);
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.focused === 'across-refresh' && s.items === 12 && s.bodyTop === 300 && s.regions[0] && s.regions[0].top === 20)).toBe(true);
    expect(errors).toEqual([]);
    await p.close();
  }

  // ------------------------------ Guidance -------------------------
  {
    const state = freshState();
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 1440, height: 900 });
    await mockApi(p, state);
    await bootAs(p, '/#/guidance', 'admin');
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT).then((s) => s && s.countText)).toBe('20 items');
    await p.evaluate(() => {
      const body = document.querySelector('.g-body');
      if (body) body.scrollTop = 200;
    });
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT).then((s) => s && s.bodyTop)).toBe(200);
    await focusTestid(p, 'guidance-history');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT)).toMatchObject({
      focused: 'guidance-history', bodyTop: 200, versionRows: 1, versionsHidden: false,
    });
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT)).toMatchObject({
      focused: 'guidance-history', bodyTop: 200, versionsHidden: true,
    });
    const gate = makeGate();
    state.hold.guidance = gate;
    await focusTestid(p, 'guidance-refresh');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT).then((s) => s && s.skeleton)).toBe(true);
    gate.resolve();
    delete state.hold.guidance;
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT)).toMatchObject({
      focused: 'guidance-refresh', bodyTop: 200, countText: '20 items',
    });
    await p.locator('#guidance-find-input').focus();
    await p.keyboard.type('r');
    await expect.poll(() => p.evaluate(GUID_SNAPSHOT)).toMatchObject({
      focused: 'guidance-find', value: 'r', caret: 1, bodyTop: 0,
    });
    expect(errors).toEqual([]);
    await p.close();
  }

  // ------------------------------ Scenario -------------------------
  {
    const state = freshState();
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 1440, height: 900 });
    await mockApi(p, state);
    await bootAs(p, '/#/scenario', 'admin');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.selectOptions)).toBe(3);
    await focusTestid(p, 'scenario-run');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.rows)).toBe(40);
    await p.evaluate(() => {
      const view = document.getElementById('view-scenario');
      if (view) view.scrollTop = 200;
      const region = document.querySelector('.sc-table-region');
      if (region) region.scrollTop = 100;
    });
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT)).toMatchObject({ viewTop: 200, regionTop: 100 });
    const gate = makeGate();
    state.hold.simulate = gate;
    await focusTestid(p, 'scenario-run');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.skeleton)).toBe(true);
    gate.resolve();
    delete state.hold.simulate;
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT)).toMatchObject({
      focused: 'scenario-run', rows: 40, viewTop: 200, regionTop: 100,
    });
    // Save: focus returns with the answer.
    await focusTestid(p, 'scenario-name');
    await p.keyboard.type('Peak');
    const saveGate = makeGate();
    state.hold.save = saveGate;
    await focusTestid(p, 'scenario-save');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.saveMsg === 'Saved')).toBe(false);
    saveGate.resolve();
    delete state.hold.save;
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT)).toMatchObject({ focused: 'scenario-save', saveMsg: 'Saved' });
    // Delete the first saved scenario: the list has the keyboard.
    await focusTestid(p, 'scenario-saved-select');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.selectValue && s.deleteDisabled === false)).toBeTruthy();
    await focusTestid(p, 'scenario-delete');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT)).toMatchObject({ focused: 'scenario-saved-select', saveMsg: 'Deleted' });
    // Delete a scenario that is already gone (404): the list again.
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s && s.selectValue && s.deleteDisabled === false)).toBeTruthy();
    state.delete404Next = true;
    await focusTestid(p, 'scenario-delete');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT)).toMatchObject({
      focused: 'scenario-saved-select', saveMsg: 'That scenario is already gone.',
    });
    expect(errors).toEqual([]);
    await p.close();
  }

  // ------------------------------ 390x844 -------------------------
  {
    const state = freshState();
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 390, height: 844 });
    await mockApi(p, state);
    await bootAs(p, '/#/aggregate', 'admin');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.groups)).toBe(6);
    await focusTestid(p, 'aggregate-plan-toggle');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.plan)).toBe('planned');
    await focusTestid(p, 'aggregate-release-preview');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.releaseRows)).toBe(12);
    await p.evaluate(() => {
      const set = (sel, top, left) => {
        const el = document.querySelector(sel);
        if (el) { if (top !== null) el.scrollTop = top; if (left !== null) el.scrollLeft = left; }
      };
      set('.ag-grid .ag-table-wrap', null, 30);
      set('.ag-spend-wrap', null, 30);
      set('.ag-deferral-wrap', 30, 30);
      set('.ag-release-wrap', 30, 30);
    });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({
      gridWrap: { left: 30 }, spendWrap: { left: 30 }, releaseWrap: { top: 30, left: 30 },
    });
    await focusTestid(p, 'aggregate-unit-toggle');
    await p.keyboard.press('ArrowDown');
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({
      focused: 'aggregate-unit-toggle', unit: 'dollars',
      gridWrap: { left: 30 }, spendWrap: { left: 30 },
      releaseWrap: { top: 30, left: 30 },
    });
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then((s) => s && s.deferralWraps[0] && s.deferralWraps[0].top === 30 && s.deferralWraps[0].left === 30)).toBe(true);
    expect(errors).toEqual([]);
    await p.close();
  }
  {
    const state = freshState();
    const p = await page.context().newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.setViewportSize({ width: 390, height: 844 });
    await mockApi(p, state);
    await bootAs(p, '/#/across', 'admin');
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.items)).toBe(12);
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.currencies)).toBe(24);
    await p.evaluate(() => {
      const region = document.querySelector('.across-site-region');
      if (region) { region.scrollTop = 20; region.scrollLeft = 30; }
    });
    await focusTestid(p, 'across-refresh');
    await p.keyboard.press('Enter');
    await expect.poll(() => p.evaluate(ACROSS_SNAPSHOT).then((s) => s && s.focused === 'across-refresh' && s.items === 12 && s.regions[0] && s.regions[0].top === 20 && s.regions[0].left === 30)).toBe(true);
    expect(errors).toEqual([]);
    await p.close();
  }
});
