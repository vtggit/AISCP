// Proving spec for AIERP issue #2236 — the Aggregate and Scenario
// screens scroll as one page. On Aggregate the column
// (#aggregate-root) takes the vertical overflow and its controls
// (.ag-controls) pin at its top; on Scenario the view
// (#view-scenario) does and the levers (.sc-levers) pin at its top.
// The site-grid region and the item-site table stand at the height
// of what they hold — the table capped at ten rows, more rows
// scrolling inside it — and the document never scrolls. At 900px
// and below the shell (#app) scrolls instead, and the bars stack
// too high to stay, so they scroll with the rest, and nothing
// stands pinned above a control the keyboard reaches. The Guidance
// find field keeps the keyboard: a keystroke's
// redraw gives the new field the focus and the same caret, and a
// redraw for any other reason leaves the focus where the user left
// it.
//
// The gate serves the static app with no backend, so every /api/*
// call is answered by the spec: Aggregate reads six sites, six
// over-budget months, twelve suggested deferrals and a twelve-order
// release preview; Scenario's run answers forty item-sites;
// Guidance reads twenty items of which exactly one carries the
// word "rule" — in "Rule 12 ... rule 112 ..."; every other call
// answers 404.
//
// The pass, as an admin through bootAs from app/tests/session.js:
//   * Aggregate at 1440x900, 1280x720, 960x1000 and 600x900, one
//     page load of its own: the grid region is at least as high as
//     every table in it and has no scrolling of its own; the wheel
//     at the column's left edge, where no table scrolls, brings the
//     last site's table whole into the window below the controls —
//     and above 900 the controls stand at the column's top, found
//     by document.elementFromPoint 2px below their upper edge, in
//     their middle and 12px below the lowest select, on solid
//     surface; the column is scrolled until "Preview release"
//     stands behind them, the button gets the focus and comes out
//     below them; at 600x900 the controls have left the sight by
//     then, and the check asks only what stands in the window.
//   * Scenario, after a run of forty item-sites, at 1440x900,
//     1366x768, 1280x720, 960x1000 and 600x900, one page load of
//     its own: the table is ten rows high (eight at 600x900) — the
//     cap the inline rule in index.html names — and more rows
//     scroll inside it; the wheel brings the whole table into sight
//     below the levers, or its third row where the window is too
//     low for all of it (1280x720 and 600x900); the levers are
//     checked the same way, with the service level of class A as
//     the control that gets the focus.
//   * Guidance at 1440x900, with twenty items: "rule 12" typed
//     letter by letter, the field holds the text, keeps the focus
//     and one item shows; two steps to the left, a few letters
//     taken out and typed again, and a "1" in the middle give
//     "rule 112" with the caret where the typing left it; after a
//     click on "History" the field does not have the focus.
// The document scrolls neither down nor across on either screen.
//
// Positions are found and measured in one page.evaluate (a
// SNAPSHOT), repeated with expect.poll; the snapshot returns null
// for anything not on the screen yet — an error thrown inside it
// would end the repeating.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2236 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The pass drives ten full page loads with wheel loops; give slow
// CI runners room without weakening the assertions.
test.setTimeout(240000);

// The row token: --row-min in tokens.css, the row's 52px — the
// table region's cap is ten of them (eight at 900px and below).
const ROW_MIN_PX = 52;

/* ------------------------------ the answers ------------------------- */

const SITES = ['WH-ATL', 'WH-BOS', 'WH-CHI', 'WH-DAL', 'WH-SEA', 'WH-NYC'];
const MONTHS = ['2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'];

// The projection: six site groups, six months each.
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

// The spend: every one of the six months over its budget.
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

// The deferrals: two suggested orders per over-budget month —
// twelve in all.
const DEFERRALS = {
  months: MONTHS.map((month, i) => ({
    month,
    overrun: '8000.00',
    suggested_value: '3200.00',
    uncovered: '4800.00',
    next_month_over_after: false,
    candidates: [
      {
        item_code: 'ITM-A' + i,
        site_code: SITES[i],
        quantity: 64,
        value: '1600.00',
        cover_days_if_deferred: 21.5,
        suggested: true,
      },
      {
        item_code: 'ITM-B' + i,
        site_code: SITES[(i + 1) % 6],
        quantity: 80,
        value: '1600.00',
        cover_days_if_deferred: 18.2,
        suggested: true,
      },
    ],
  })),
};

// The release preview's answer: twelve orders to create.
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

// The scenario run's answer: forty item-sites, the summary built
// from the rows.
const SIMULATE = (() => {
  const rows = Array.from({ length: 40 }, (_, i) => {
    const baseline = 500 + i * 37;
    const delta = i % 4 === 0 ? 15 : i % 4 === 1 ? -10 : i % 4 === 2 ? 25 : 0;
    const ssDelta = Math.round(delta / 2);
    return {
      item_code: 'SIM-' + String(i + 1).padStart(2, '0'),
      site_code: i % 3 === 0 ? 'WH-ATL' : 'WH-SEA',
      baseline: {
        reorder_point: baseline - 0.4,
        reorder_point_units: baseline,
        safety_stock: 90 + i,
        safety_stock_units: 90 + i,
      },
      scenario: {
        reorder_point: baseline + delta - 0.4,
        reorder_point_units: baseline + delta,
        safety_stock: 90 + i + ssDelta,
        safety_stock_units: 90 + i + ssDelta,
      },
      reorder_point_units_delta: delta,
      safety_stock_units_delta: ssDelta,
    };
  });
  return {
    summary: {
      item_sites: rows.length,
      reorder_point_units_delta_total: rows.reduce(
        (acc, r) => acc + r.reorder_point_units_delta,
        0,
      ),
      safety_stock_units_delta_total: rows.reduce(
        (acc, r) => acc + r.safety_stock_units_delta,
        0,
      ),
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

const PUBLICATION = {
  id: 7,
  source: 'commit-7',
  published_at: '2026-11-12T08:30:00+00:00',
  published_by: 'admin',
  item_count: 20,
};

// The twenty items: GUID-01 is the only one whose text carries the
// word "rule" — in both "Rule 12" and "rule 112" — so the find
// "rule 12" and the edited "rule 112" each narrow to exactly it;
// the other nineteen name buffers, reorder points and the like, and
// carry no "rule" anywhere.
function guidanceItem(n, type, area, areaTitle, title, statement, status) {
  const key = 'GUID-' + String(n).padStart(2, '0');
  const hash = 'bbbb' + String(n).padStart(6, '0');
  return {
    key,
    hash,
    stamp: key + '@' + hash,
    type,
    scope: 'SHOP',
    area,
    area_title: areaTitle,
    title,
    statement,
    status: status || 'active',
    decided_by: 'github:planner',
    decided_on: '2026-11-0' + (1 + (n % 9)),
    decided_under: null,
    decided_ref: null,
    authority: null,
    since: '2026-11-10T09:00:00+00:00',
  };
}

const GUIDANCE_ITEMS = [
  guidanceItem(
    1,
    'direction',
    'release',
    'Release cadence',
    'Release window',
    'Rule 12 sets the release window; rule 112 amends it for year-end.',
  ),
  guidanceItem(2, 'design', 'buffer', 'Buffers', 'Buffer sizing', 'Buffer size follows the spread of lead-time demand.'),
  guidanceItem(3, 'design', 'buffer', 'Buffers', 'Safety stock', 'Safety stock holds the service target through demand spikes.'),
  guidanceItem(4, 'design', 'reorder', 'Reorder points', 'Reorder point', 'The reorder point counts pipeline plus the buffer.'),
  guidanceItem(5, 'boundary', 'lead-time', 'Lead times', 'Lead time', 'Lead time averages the last four quarters of receipts.'),
  guidanceItem(6, 'roadmap', 'demand', 'Demand', 'Seasonality', 'Seasonality factors reset each January.'),
  guidanceItem(7, 'direction', 'service', 'Service', 'Service tiers', 'Service tiers separate the classes by revenue share.'),
  guidanceItem(8, 'boundary', 'storage', 'Storage', 'Storage', 'Storage constraints cap on-hand per dock.'),
  guidanceItem(9, 'design', 'vendor', 'Vendors', 'Vendor windows', 'Vendor windows close on the third Friday.'),
  guidanceItem(10, 'roadmap', 'inventory', 'Inventory', 'Cycle counts', 'Cycle counts run weekly on the slow movers.'),
  guidanceItem(11, 'boundary', 'calendar', 'Calendar', 'Freeze', 'The freeze holds changes for the last week of the quarter.'),
  guidanceItem(12, 'design', 'allocation', 'Allocation', 'Allocation', 'Allocation prefers the oldest demand first.'),
  guidanceItem(13, 'design', 'ordering', 'Ordering', 'Rounding', 'Rounding keeps the order to the case pack.'),
  guidanceItem(14, 'direction', 'forecast', 'Forecast', 'Forecast horizon', 'The forecast horizon spans eighteen months.'),
  guidanceItem(15, 'boundary', 'ordering', 'Ordering', 'Minimum order', 'The minimum order covers one full pallet.'),
  guidanceItem(16, 'roadmap', 'retirement', 'Retirement', 'Scrap', 'Scrap policy retires the stock after two seasons.'),
  guidanceItem(17, 'design', 'backorder', 'Backorders', 'Backorders', 'Backorders age out after sixty days.'),
  guidanceItem(18, 'direction', 'priority', 'Priority', 'Priority', 'Priority follows the stockout risk of the site.'),
  guidanceItem(19, 'boundary', 'audit', 'Audit', 'Audit trail', 'The audit trail keeps every lever change.'),
  guidanceItem(20, 'design', 'returns', 'Returns', 'Overage', 'Overage returns to the pool at quarter close.', 'retired'),
];

// GUID-01's history, the "History" click's answer.
const HISTORY_GUID_01 = {
  key: 'GUID-01',
  current: true,
  versions: [
    {
      hash: 'bbbb000001',
      stamp: 'GUID-01@bbbb000001',
      type: 'direction',
      scope: 'SHOP',
      area: 'release',
      area_title: 'Release cadence',
      title: 'Release window',
      statement: 'Rule 12 sets the release window; rule 112 amends it for year-end.',
      status: 'active',
      current: true,
      decided_by: 'github:planner',
      decided_on: '2026-11-02',
      first: { publication_id: 7, source: 'commit-7', published_at: '2026-11-12T08:30:00+00:00', published_by: 'admin' },
      last: { publication_id: 7, source: 'commit-7', published_at: '2026-11-12T08:30:00+00:00', published_by: 'admin' },
    },
  ],
};

// Mock every /api/* call the pages make with one handler,
// registered before bootAs's own auth routes.
async function mockApi(p) {
  await p.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/feed/status') {
      return route.fulfill({
        status: 200,
        json: { synced_at: '2026-12-18T08:00:00Z', data_through: '2026-12-18' },
      });
    }
    if (path === '/api/settings') {
      return route.fulfill({
        status: 200,
        json: [{ key: 'aggregate.projected_excess_multiple', value: 3 }],
      });
    }
    if (path === '/api/scenarios') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/aggregate/projection') {
      return route.fulfill({ status: 200, json: PROJECTION });
    }
    if (path === '/api/aggregate/spend') {
      return route.fulfill({ status: 200, json: SPEND });
    }
    if (path === '/api/aggregate/deferrals') {
      return route.fulfill({ status: 200, json: DEFERRALS });
    }
    if (path === '/api/aggregate/release' && request.method() === 'POST') {
      return route.fulfill({ status: 200, json: RELEASE });
    }
    if (path === '/api/scenarios/simulate' && request.method() === 'POST') {
      return route.fulfill({ status: 200, json: SIMULATE });
    }
    if (path === '/api/guidance') {
      return route.fulfill({
        status: 200,
        json: { publication: PUBLICATION, items: GUIDANCE_ITEMS },
      });
    }
    if (path.startsWith('/api/guidance/items/')) {
      const key = decodeURIComponent(path.slice('/api/guidance/items/'.length));
      if (key === 'GUID-01') {
        return route.fulfill({ status: 200, json: HISTORY_GUID_01 });
      }
      return route.fulfill({ status: 404, json: { detail: 'Unknown guidance item' } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

/* ------------------------------ the snapshots ------------------------ */

// The one evaluate that finds and measures everything the pass
// checks on Aggregate: the document, the column's scroll (the
// shell's at 900px and below), the
// pinned controls with their background and the points elementFromPoint
// is asked about, the grid region and its tables, and the Preview
// release button. Anything not on the screen yet is null — an error
// thrown inside this would end the expect.poll repetition.
const AGG_SNAPSHOT = () => {
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height };
  };
  const rootEl = document.querySelector('#aggregate-root');
  const shellEl = document.getElementById('app');
  const scrollerEl = window.innerWidth <= 900 && shellEl ? shellEl : rootEl;
  const controls = document.querySelector('.ag-controls');
  const region = document.querySelector('.ag-grid-region');
  const preview = document.querySelector('[data-testid="aggregate-release-preview"]');
  const tables = Array.from(document.querySelectorAll('.ag-group .ag-table')).map(rectOf);
  const selects = controls ? Array.from(controls.querySelectorAll('select')) : [];
  const lastSelect = selects.length > 0 ? selects[selects.length - 1] : null;
  const doc = document.documentElement;
  const cr = rectOf(controls);
  const lr = rectOf(lastSelect);
  const rr = rectOf(rootEl);
  const probe = (x, y) => {
    if (!controls || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const el = document.elementFromPoint(x, y);
    if (!el) return 'none';
    if (el === controls) return 'self';
    return el.closest && el.closest('.ag-controls') ? 'inside' : 'other';
  };
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    doc: {
      top: doc.scrollTop,
      left: doc.scrollLeft,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      scrollHeight: doc.scrollHeight,
      clientHeight: doc.clientHeight,
    },
    root: scrollerEl
      ? {
          ...rectOf(scrollerEl),
          scrollTop: scrollerEl.scrollTop,
          scrollHeight: scrollerEl.scrollHeight,
          clientHeight: scrollerEl.clientHeight,
        }
      : null,
    controls: controls ? { ...cr, bg: getComputedStyle(controls).backgroundColor } : null,
    lastSelect: lr,
    region: region
      ? {
          ...rectOf(region),
          scrollHeight: region.scrollHeight,
          clientHeight: region.clientHeight,
        }
      : null,
    tables,
    lastTable: tables.length > 0 ? tables[tables.length - 1] : null,
    preview: rectOf(preview),
    probes:
      cr && lr && rr
        ? {
            topEdge: probe(rr.left + 2, cr.top + 2),
            middle: probe(rr.left + 2, cr.top + cr.height / 2),
            belowSelect: probe(rr.left + 2, lr.bottom + 12),
          }
        : null,
    groups: document.querySelectorAll('.ag-group').length,
    overBudget: document.querySelectorAll('[data-testid="aggregate-over-budget"]').length,
    deferred: document.querySelectorAll('[data-testid="aggregate-deferral-suggested"]').length,
    releaseRows: document.querySelectorAll('.ag-release-table tbody tr').length,
    error: (document.querySelector('[data-testid="aggregate-error"]') || {}).textContent || null,
  };
};

// The one evaluate that finds and measures everything the pass
// checks on Scenario: the document, the view's scroll (the
// shell's at 900px and below), the pinned
// levers with their background and the points elementFromPoint is
// asked about, the table region with its cap and its rows, and the
// service level of class A. Anything not on the screen yet is null —
// an error thrown inside this would end the expect.poll repetition.
const SCN_SNAPSHOT = () => {
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height };
  };
  const view = document.querySelector('#view-scenario');
  const shellEl = document.getElementById('app');
  const scrollerEl = window.innerWidth <= 900 && shellEl ? shellEl : view;
  const rootEl = document.querySelector('#scenario-root');
  const levers = document.querySelector('.sc-levers');
  const region = document.querySelector('.sc-table-region');
  const classA = document.querySelector('[data-testid="scenario-class-level-a"]');
  const table = document.querySelector('[data-testid="scenario-table"]');
  const inputs = levers ? Array.from(levers.querySelectorAll('input')) : [];
  const lastInput = inputs.length > 0 ? inputs[inputs.length - 1] : null;
  const doc = document.documentElement;
  const vr = rectOf(view);
  const lr = rectOf(levers);
  const ir = rectOf(lastInput);
  const rr = rectOf(rootEl);
  const rows = table ? Array.from(table.querySelectorAll('tbody tr')).map(rectOf) : [];
  const probe = (x, y) => {
    if (!levers || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const el = document.elementFromPoint(x, y);
    if (!el) return 'none';
    if (el === levers) return 'self';
    return el.closest && el.closest('.sc-levers') ? 'inside' : 'other';
  };
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    doc: {
      top: doc.scrollTop,
      left: doc.scrollLeft,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      scrollHeight: doc.scrollHeight,
      clientHeight: doc.clientHeight,
    },
    view: scrollerEl
      ? {
          ...rectOf(scrollerEl),
          scrollTop: scrollerEl.scrollTop,
          scrollHeight: scrollerEl.scrollHeight,
          clientHeight: scrollerEl.clientHeight,
        }
      : null,
    root: rr,
    levers: levers ? { ...lr, bg: getComputedStyle(levers).backgroundColor } : null,
    lastInput: ir,
    classA: rectOf(classA),
    region: region
      ? {
          ...rectOf(region),
          scrollHeight: region.scrollHeight,
          clientHeight: region.clientHeight,
          maxHeight: getComputedStyle(region).maxHeight,
        }
      : null,
    rows,
    rowCount: rows.length,
    row3: rows.length >= 3 ? rows[2] : null,
    probes:
      lr && ir && rr
        ? {
            topEdge: probe(rr.left + 2, lr.top + 2),
            middle: probe(rr.left + 2, lr.top + lr.height / 2),
            belowInput: probe(rr.left + 2, ir.bottom + 12),
          }
        : null,
    error: (document.querySelector('[data-testid="scenario-error-msg"]') || {}).textContent || null,
  };
};

// The one evaluate that finds and measures everything the pass
// checks on Guidance: the find field's value, focus and caret, the
// count's text, the items shown and the history buttons. Anything
// not on the screen yet is null — an error thrown inside this would
// end the expect.poll repetition.
const GUID_SNAPSHOT = () => {
  const input = document.querySelector('#guidance-find-input');
  const focused = !!(document.activeElement && document.activeElement.id === 'guidance-find-input');
  return {
    value: input ? input.value : null,
    focused,
    caret: focused && input && typeof input.selectionStart === 'number' ? input.selectionStart : null,
    countText: (document.querySelector('[data-testid="guidance-count"]') || {}).textContent || null,
    visible: document.querySelectorAll('[data-testid="guidance-item"]').length,
    historyButtons: document.querySelectorAll('[data-testid="guidance-history"]').length,
    error: (document.querySelector('[data-testid="guidance-error"]') || {}).textContent || null,
  };
};

/* ------------------------------ the goals ---------------------------- */

// The document scrolls neither down nor across.
const docQuiet = (s) =>
  s.doc.top === 0 &&
  s.doc.left === 0 &&
  s.doc.scrollWidth <= s.doc.clientWidth &&
  s.doc.scrollHeight <= s.doc.clientHeight;

// The grid region: at least as high as every table in it, no
// scrolling of its own.
const regionGoal = (s) =>
  s.region &&
  s.tables.length === 6 &&
  s.tables.every((t) => t.height <= s.region.clientHeight) &&
  s.region.scrollHeight <= s.region.clientHeight + 0.5;

// The last site's table whole in the window: above 900 below the
// controls, at 600 with the controls left the sight.
const lastTableGoal = (wide) => (s) =>
  s.lastTable &&
  s.controls &&
  s.lastTable.top >= 0 &&
  s.lastTable.bottom <= s.viewport.height &&
  s.lastTable.left >= 0 &&
  (wide ? s.lastTable.top >= s.controls.bottom - 0.5 : s.controls.bottom <= 0);

// The last table's lower edge within reach of the window: the coarse
// steps stop and the fine ones take over.
const lastTableNear = (s) => s.lastTable && s.lastTable.bottom <= s.viewport.height + 400;

// "Preview release" stands behind the controls.
const buttonBehindGoal = (s) =>
  s.preview && s.controls && s.preview.top < s.controls.bottom - 0.5;

const buttonBehindNear = (s) =>
  s.preview && s.controls && s.preview.top <= s.controls.bottom + 400;

// The focused button has come out below the controls, in the window.
const buttonOutGoal = (s) =>
  s.preview &&
  s.controls &&
  s.preview.top >= s.controls.bottom - 0.5 &&
  s.preview.bottom <= s.viewport.height &&
  s.preview.left >= 0;

// The table region: the cap the inline rule names, ten rows (eight
// at 900px and below) of the row token, and more rows scrolling
// inside it.
const capGoal = (cap) => (s) =>
  s.region &&
  s.rowCount === 40 &&
  s.region.maxHeight === cap + 'px' &&
  Math.abs(s.region.clientHeight - (cap - 2)) <= 1 &&
  s.region.scrollHeight > s.region.clientHeight + 1;

// The whole table in the window below the levers.
const regionBelowGoal = (s) =>
  s.region &&
  s.levers &&
  s.region.top >= s.levers.bottom - 0.5 &&
  s.region.bottom <= s.viewport.height &&
  s.region.left >= 0 &&
  s.region.right <= s.viewport.width;

const regionBelowNear = (s) => s.region && s.region.bottom <= s.viewport.height + 400;

// The table's third row in the window: above 900 below the levers,
// at 600 with the levers left the sight.
const thirdRowGoal = (wide) => (s) => {
  if (!s.row3 || !s.levers) return false;
  if (s.row3.top < 0 || s.row3.bottom > s.viewport.height || s.row3.left < 0) return false;
  if (wide) return s.row3.top >= s.levers.bottom - 0.5;
  return s.levers.bottom <= 0;
};

const thirdRowNear = (s) => s.row3 && s.row3.bottom <= s.viewport.height + 400;

// The service level of class A stands behind the levers.
const classABehindGoal = (s) =>
  s.classA && s.levers && s.classA.top < s.levers.bottom - 0.5;

const classABehindNear = (s) =>
  s.classA && s.levers && s.classA.top <= s.levers.bottom + 400;

// The focused class-A level has come out below the levers, in the
// window.
const classAOutGoal = (s) =>
  s.classA &&
  s.levers &&
  s.classA.top >= s.levers.bottom - 0.5 &&
  s.classA.bottom <= s.viewport.height &&
  s.classA.left >= 0;

/* ------------------------------ the wheel ---------------------------- */

// The wheel at the column's left edge: the pointer stands in the
// scroller's left padding, where no table and no region's own
// scroll stand under it, so the wheel turns the scroller, never a
// table. The pointer rides 150px below the scroller's own upper
// edge, which stands still while its content moves — above 900px
// on Aggregate the scroller is the root, on Scenario the view (the
// root moves up with the content, so its edge would climb out of
// the window into the page header, where the wheel turns nothing);
// at 900px and below the scroller is the shell. The coarse
// steps close the distance; when the goal's element is within reach
// (near) the fine 10px steps take over, so the wheel lands where
// the goal stands — the goals' standing bands are narrower than a
// coarse step. Each step re-measures the screen with the SNAPSHOT;
// the loop hands back the first snapshot where the goal stands, or
// null when the steps are spent.
async function wheelTo(p, snapshot, goal, near) {
  const point = (s) => {
    const scroller = s.view || s.root;
    return { x: s.root.left + 2, y: scroller.top + 150 };
  };
  let s = await p.evaluate(snapshot);
  for (let i = 0; i < 60; i += 1) {
    if (goal(s)) return s;
    if (near(s)) break;
    if (!s.root) return null;
    await p.mouse.move(point(s).x, point(s).y);
    await p.mouse.wheel(0, 400);
    s = await p.evaluate(snapshot);
  }
  for (let i = 0; i < 240; i += 1) {
    if (goal(s)) return s;
    if (!s.root) return null;
    await p.mouse.move(point(s).x, point(s).y);
    await p.mouse.wheel(0, 10);
    s = await p.evaluate(snapshot);
  }
  return goal(s) ? s : null;
}

/* -------------------------------- the pass --------------------------- */

test('issue2236 freeform', async ({ page }) => {
  // ------------------------------ Aggregate -------------------------
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 960, height: 1000 },
    { width: 600, height: 900 },
  ]) {
    const wide = viewport.width > 900;
    const p = await page.context().newPage();
    const pageErrors = [];
    p.on('pageerror', (error) => pageErrors.push(error.message));
    p.setViewportSize(viewport);
    await mockApi(p);
    await bootAs(p, '/#/aggregate', 'admin');

    // Six sites, six months over budget, twelve deferrals suggested.
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({
      groups: 6,
      overBudget: 6,
      deferred: 12,
    });

    // The planned view brings the release panel; its preview
    // answers twelve orders.
    await p.locator('[data-testid="aggregate-plan-toggle"]').selectOption('planned');
    const previewButton = p.locator('[data-testid="aggregate-release-preview"]');
    await expect(previewButton).toBeVisible();
    await previewButton.click();
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT)).toMatchObject({ releaseRows: 12 });

    // The grid region is at least as high as every table in it,
    // with no scrolling of its own.
    await expect.poll(() => p.evaluate(AGG_SNAPSHOT).then(regionGoal)).toBe(true);

    // The wheel at the column's left edge brings the last site's
    // table whole into the window — below the controls above 900,
    // the controls left the window at 600.
    const last = await wheelTo(p, AGG_SNAPSHOT, lastTableGoal(wide), lastTableNear);
    expect(last, 'the last site table never stood whole in the window at ' + viewport.width + 'x' + viewport.height).not.toBeNull();
    expect(docQuiet(last), 'the document scrolls at ' + viewport.width + 'x' + viewport.height).toBe(true);

    if (wide) {
      // The controls stand at the column's top — nothing above
      // them — and elementFromPoint finds them 2px below their
      // upper edge, in their middle and 12px below the lowest
      // select, on solid surface.
      expect(last.controls.top, 'the controls do not stand at the column top').toBeCloseTo(last.root.top, 1);
      expect(
        last.probes,
        'elementFromPoint does not find the controls where the column edge asks',
      ).toMatchObject({ topEdge: /self|inside/, middle: /self|inside/, belowSelect: /self|inside/ });
      expect(last.controls.bg, 'the controls are not on solid surface').toBe('rgb(255, 255, 255)');

      // The column is scrolled until "Preview release" stands
      // behind the controls; the button gets the focus and comes
      // out below them.
      await p.evaluate(() => {
        document.querySelector('#aggregate-root').scrollTop = 0;
      });
      const behind = await wheelTo(p, AGG_SNAPSHOT, buttonBehindGoal, buttonBehindNear);
      expect(behind, '"Preview release" never stood behind the controls').not.toBeNull();
      await previewButton.evaluate((node) => node.focus());
      await expect
        .poll(() => p.evaluate(AGG_SNAPSHOT).then(buttonOutGoal), 'the focused button stands below the controls')
        .toBe(true);
      const out = await p.evaluate(AGG_SNAPSHOT);
      expect(docQuiet(out), 'the document scrolls after the focus at ' + viewport.width + 'x' + viewport.height).toBe(true);
    }

    expect(pageErrors).toEqual([]);
    await p.close();
  }

  // ------------------------------ Scenario --------------------------
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 960, height: 1000 },
    { width: 600, height: 900 },
  ]) {
    const wide = viewport.width > 900;
    // Ten rows of the row token — the cap the inline rule in
    // index.html names — eight at 900px and below.
    const cap = wide ? ROW_MIN_PX * 10 : ROW_MIN_PX * 8;
    // The whole table stands below the levers where the window is
    // tall enough for it; the third row stands in for it where the
    // window is too low.
    const whole = wide && viewport.height >= 768;
    const p = await page.context().newPage();
    const pageErrors = [];
    p.on('pageerror', (error) => pageErrors.push(error.message));
    p.setViewportSize(viewport);
    await mockApi(p);
    await bootAs(p, '/#/scenario', 'admin');

    // A run of forty item-sites.
    await p.locator('[data-testid="scenario-run"]').click();
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then((s) => s.rowCount)).toBe(40);

    // The table is ten rows high (eight at 600x900), and more rows
    // scroll inside it.
    await expect.poll(() => p.evaluate(SCN_SNAPSHOT).then(capGoal(cap))).toBe(true);

    // The wheel brings the whole table into sight below the
    // levers — or its third row where the window is too low for
    // all of it.
    const reached = await wheelTo(
      p,
      SCN_SNAPSHOT,
      whole ? regionBelowGoal : thirdRowGoal(wide),
      whole ? regionBelowNear : thirdRowNear,
    );
    expect(reached, 'the table never stood in the window at ' + viewport.width + 'x' + viewport.height).not.toBeNull();
    expect(docQuiet(reached), 'the document scrolls at ' + viewport.width + 'x' + viewport.height).toBe(true);

    if (wide) {
      // The levers stand at the view's top — nothing above them —
      // and elementFromPoint finds them 2px below their upper
      // edge, in their middle and 12px below the lowest input, on
      // solid surface.
      expect(reached.levers.top, 'the levers do not stand at the view top').toBeCloseTo(reached.view.top, 1);
      expect(
        reached.probes,
        'elementFromPoint does not find the levers where the column edge asks',
      ).toMatchObject({ topEdge: /self|inside/, middle: /self|inside/, belowInput: /self|inside/ });
      expect(reached.levers.bg, 'the levers are not on solid surface').toBe('rgb(255, 255, 255)');

      // The service level of class A stands behind the levers; it
      // gets the focus and comes out below them.
      const behind = await wheelTo(p, SCN_SNAPSHOT, classABehindGoal, classABehindNear);
      expect(behind, 'the class-A level never stood behind the levers').not.toBeNull();
      await p.locator('[data-testid="scenario-class-level-a"]').evaluate((node) => node.focus());
      await expect
        .poll(() => p.evaluate(SCN_SNAPSHOT).then(classAOutGoal), 'the focused class-A level stands below the levers')
        .toBe(true);
      const out = await p.evaluate(SCN_SNAPSHOT);
      expect(docQuiet(out), 'the document scrolls after the focus at ' + viewport.width + 'x' + viewport.height).toBe(true);
    }

    expect(pageErrors).toEqual([]);
    await p.close();
  }

  // ------------------------------ Guidance --------------------------
  const g = await page.context().newPage();
  const pageErrors = [];
  g.on('pageerror', (error) => pageErrors.push(error.message));
  g.setViewportSize({ width: 1440, height: 900 });
  await mockApi(g);
  await bootAs(g, '/#/guidance', 'admin');

  // Twenty items on screen.
  await expect.poll(() => g.evaluate(GUID_SNAPSHOT).then((s) => s.countText)).toBe('20 items');
  expect(await g.evaluate(GUID_SNAPSHOT).then((s) => s.visible)).toBe(20);

  // "rule 12" typed letter by letter: the filter narrows on the
  // very first keystroke, and the field keeps the focus.
  await g.locator('#guidance-find-input').click();
  await g.keyboard.type('r');
  await expect
    .poll(() => g.evaluate(GUID_SNAPSHOT).then((s) => s.countText), 'the filter does not apply on the first keystroke')
    .toMatch(/\d+ of 20 items$/);
  await g.keyboard.type('ule 12');
  await expect.poll(() => g.evaluate(GUID_SNAPSHOT)).toMatchObject({
    value: 'rule 12',
    focused: true,
    caret: 7,
    countText: '1 of 20 items',
    visible: 1,
  });

  // Two steps to the left, a few letters taken out and typed
  // again, and a "1" in the middle: "rule 112", with the caret
  // where the typing left it — not jumped to the end.
  await g.keyboard.press('ArrowLeft');
  await g.keyboard.press('ArrowLeft');
  await g.keyboard.press('Backspace');
  await g.keyboard.press('Backspace');
  await g.keyboard.type('e');
  await g.keyboard.type(' ');
  await g.keyboard.type('1');
  await expect.poll(() => g.evaluate(GUID_SNAPSHOT)).toMatchObject({
    value: 'rule 112',
    focused: true,
    caret: 6,
    countText: '1 of 20 items',
    visible: 1,
  });

  // A click on "History" leaves the field without the focus.
  await g.locator('[data-testid="guidance-history"]').first().click();
  await expect
    .poll(() => g.evaluate(GUID_SNAPSHOT).then((s) => s.focused), 'the find field keeps the focus after the History click')
    .toBe(false);

  expect(pageErrors).toEqual([]);
  await g.close();
});
