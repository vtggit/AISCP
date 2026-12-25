// Proving spec for AIERP issue #2187 — the top-bar shell from
// 901px to 1279px, and the list, detail and table widths that go
// with it:
//
//   * the sidebar runs across the top as one row, the main area
//     fills the rest of the window and neither the document nor
//     the shell scrolls; at 1280px the sidebar stands at the left
//     with its group names, as today;
//   * the Work queue and Demand lists keep their detail pane
//     beside them, dropping one column the detail shows;
//   * the Across ERPs sides stand beside each other only in a row
//     of 1120px or more and stack in a narrower one (here they stand
//     beside each other at 1279px and stack at the others), their
//     states in the page font, each on one line when its text fits
//     its cell and on more when it does not (how wide text is drawn
//     depends on the font, and GitHub's runners draw another than
//     other machines), and the Exceptions signals keep their words
//     whole.
//
// Every /api/* call is mocked with one catch-all page.route
// handler registered before bootAs, which signs in as an admin
// through app/tests/session.js. The mocked answers name two
// ERPs. The test browser draws no scroll bars, so a right border
// of 15px on .q-list-body, .d-list-body and .ex-scroll stands
// for them. Each check finds its elements and measures them in
// one page.evaluate call, repeated with expect.poll until it
// holds, because a later answer may draw the screen again; a
// probe that finds nothing returns null rather than throwing.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2187 freeform"): the merge gate builds its junit
// nodeids from the Playwright test title, and a describe()
// block would join the titles with a "›" the contract nodeid
// does not carry.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');
const { NAV_VIEWS, NAV_LABELS } = require('./nav_order');

test.setTimeout(240000);

const AS_OF = '2026-12-18';

const NOW = new Date();
const FEED_STATUS = {
  synced_at: NOW.toISOString(),
  oldest_synced_at: NOW.toISOString(),
  data_through: NOW.toISOString().slice(0, 10),
};

// Three Work queue rows: a 31-character item code, eight-digit
// figures and a ten-digit money figure on each row.
const QUEUE_ROWS = [
  {
    item_code: 'Q-ITEM-0123456789ABCDEFGHIJ1234',
    site_code: 'SITE-1',
    as_of: AS_OF,
    category: 'drift',
    rank: 1,
    current_reorder_point: 12345678,
    reorder_point_units: 87654321,
    money_at_stake: 1234567890,
    decision: null,
    decision_lapsed: false,
  },
  {
    item_code: 'Q-ITEM-9876543210ZYXWVUTSRQPONM',
    site_code: 'SITE-2',
    as_of: AS_OF,
    category: 'drift',
    rank: 2,
    current_reorder_point: 87654321,
    reorder_point_units: 12345678,
    money_at_stake: 1234567890,
    decision: null,
    decision_lapsed: false,
  },
  {
    item_code: 'Q-ITEM-111122223333444455556688',
    site_code: 'SITE-3',
    as_of: AS_OF,
    category: 'drift',
    rank: 3,
    current_reorder_point: 12345678,
    reorder_point_units: 87654321,
    money_at_stake: 1234567890,
    decision: null,
    decision_lapsed: false,
  },
];

// Three Demand rows: a 31-character item code and a nine-digit
// total on each row.
const DEMAND_ROWS = [
  {
    item_code: 'D-ITEM-0123456789ABCDEFGHIJ1234',
    site_code: 'SITE-1',
    demand_class: 'smooth',
    method: 'ses',
    total_forecast: 123456789,
    overridden_buckets: 0,
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.12, bias: 0.02 },
  },
  {
    item_code: 'D-ITEM-9876543210ZYXWVUTSRQPONM',
    site_code: 'SITE-2',
    demand_class: 'intermittent',
    method: 'cro',
    total_forecast: 987654321,
    overridden_buckets: 0,
    backtest: { mae: 2.5, baseline_mae: 3.0, wape: 0.45, bias: 0.01 },
  },
  {
    item_code: 'D-ITEM-111122223333444455556688',
    site_code: 'SITE-3',
    demand_class: 'lumpy',
    method: 'wma',
    total_forecast: 456789123,
    overridden_buckets: 0,
    backtest: { mae: 3.5, baseline_mae: 4.0, wape: 0.67, bias: -0.03 },
  },
];

const PERIODS = [
  { start: '2026-12-18', end: '2027-01-16' },
  { start: '2027-01-17', end: '2027-02-15' },
];

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.parse(AS_OF + 'T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
  }
  const buckets = [];
  for (let i = 0; i < count; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

const DEMAND_DETAIL = {
  item_code: DEMAND_ROWS[0].item_code,
  site_code: DEMAND_ROWS[0].site_code,
  as_of: AS_OF,
  demand_class: DEMAND_ROWS[0].demand_class,
  method: DEMAND_ROWS[0].method,
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: DEMAND_ROWS[0].total_forecast,
  total_effective_forecast: DEMAND_ROWS[0].total_forecast,
  overridden_buckets: 0,
  forecast: PERIODS.map((period, index) => ({
    bucket_start: period.start,
    bucket_end: period.end,
    quantity: 617284 + index,
    override_days: 0,
  })),
  correction: {
    reason: 'The level lags the seasonal spike of December 2026.',
    periods: PERIODS.map((period, index) => ({
      period_start: period.start,
      period_end: period.end,
      quantity: 617284 + index,
      proposed_quantity: 618000 - index,
    })),
  },
  backtest: { mae: 2.25, baseline_mae: 3.0, wape: DEMAND_ROWS[0].backtest.wape, bias: -0.05 },
  arithmetic: 'ses: forecast = final level 617284.5, repeated for each of the 2 buckets',
  history: historyBuckets(12, [100, 80, 90, 110]),
};

const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 12,
  overall: { forecast_total: 100, actual_total: 90, wape: 0.1, bias: -0.05 },
  by_horizon: [],
  item_sites: DEMAND_ROWS.map((row, index) => ({
    item_code: row.item_code,
    site_code: row.site_code,
    compared_buckets: 12,
    wape: [0.12, 0.45, 0.67][index],
    bias: 0.02,
  })),
};

const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 96,
  overall: { forecast_total: 800, actual_total: 720, wape: 0.12, bias: 0.01 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_OVERALL_NONE = {
  compared_buckets: 0,
  before_wape: null,
  after_wape: null,
  value_added: null,
};

// Three Exceptions rows with long details.
const EXCEPTIONS = {
  rows: [
    {
      key: 'ex-1',
      kind: 'stockout_likely',
      title: 'Stockout likely',
      item_code: 'EX-ITEM-0123456789',
      site_code: 'SITE-EX-1',
      detail:
        'The item-site has been short for several weeks and the planner needs to review the reorder point and the open supply before the next cycle closes.',
      detected_on: '2026-12-20',
      severity: 'high',
      acknowledged: false,
      new: true,
      view: '#/queue?kind=stockout',
    },
    {
      key: 'ex-2',
      kind: 'forecast_bias',
      title: 'Forecast bias',
      item_code: 'EX-ITEM-9876543210',
      site_code: 'SITE-EX-2',
      detail:
        'The forecast for the item-site has run below the actual demand for several consecutive buckets and the method and its parameters need a careful second look.',
      detected_on: '2026-12-19',
      severity: 'medium',
      acknowledged: false,
      new: false,
      view: '#/queue?kind=drift',
    },
    {
      key: 'ex-3',
      kind: 'cross_erp_opportunity',
      title: 'Short in one ERP, excess in the other',
      item_code: 'EX-ITEM-1111222233',
      site_code: 'SITE-EX-3',
      detail:
        'The same item is short in one ERP while the other holds a large excess, so moving stock between the two systems could cover the shortfall without a new order.',
      detected_on: '2026-12-18',
      severity: 'high',
      acknowledged: false,
      new: true,
      view: '#/across',
    },
  ],
  counts: { new: 2, high: 2, medium: 1, acknowledged: 0 },
  sources_failed: [],
};

function acrossSite(siteCode, onHand, daily, days, reorder, suggested, excessUnits) {
  return {
    site_code: siteCode,
    on_hand_units: onHand,
    daily_demand: daily,
    days_of_cover: days,
    reorder_point_units: reorder,
    suggested_order_quantity: suggested,
    stockout_category: null,
    excess_units: excessUnits,
  };
}

// One Across item: the first side has two sites, one of them
// named with fifteen characters, both carrying a seven-digit
// excess; the other side carries "Excess 12,040 units".
const ACROSS = {
  as_of: AS_OF,
  rows: [
    {
      source_code: 'ACROSS-ITEM-1',
      target_code: 'ACROSS-ITEM-2',
      description: 'Across item for the layout proof',
      sides: [
        {
          source_system: 'acumatica',
          item_code: 'ACROSS-ITEM-1',
          sites: [
            acrossSite('SITE-1234567890', 123, 12, 12, 12, 12, 1234567),
            acrossSite('S2', 234, 23, 23, 23, 23, 9876543),
          ],
          on_hand_units: 357,
        },
        {
          source_system: 'odoo',
          item_code: 'ACROSS-ITEM-2',
          sites: [acrossSite('SITE-OTHER', 345, 34, 34, 34, 34, 12040)],
          on_hand_units: 345,
        },
      ],
      opportunity: true,
      short_side: 1,
      excess_side: 0,
      suggested_move_units: 12040,
    },
  ],
};

const CURRENCIES = {
  reporting_currency: 'USD',
  sources: [
    { source_system: 'acumatica', currency_code: 'USD' },
    { source_system: 'odoo', currency_code: 'USD' },
  ],
};

function erpSources() {
  const itemSites = [];
  const push = (row, source) => {
    itemSites.push({
      item_code: row.item_code,
      site_code: row.site_code,
      source_system: source,
    });
  };
  QUEUE_ROWS.forEach((row, index) => push(row, index % 2 === 0 ? 'acumatica' : 'odoo'));
  DEMAND_ROWS.forEach((row, index) => push(row, index % 2 === 0 ? 'acumatica' : 'odoo'));
  EXCEPTIONS.rows.forEach((row, index) =>
    push(row, index % 2 === 0 ? 'acumatica' : 'odoo'),
  );
  return {
    sources: [
      { source_system: 'acumatica', item_sites: 3, last_synced_at: NOW.toISOString() },
      { source_system: 'odoo', item_sites: 3, last_synced_at: NOW.toISOString() },
    ],
    item_sites: itemSites,
  };
}

// Mock every /api/* call with one catch-all handler, registered
// before bootAs: the auth routes bootAs adds answer first. Two
// ERPs, and a 404 for anything else.
async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    switch (url.pathname) {
      case '/api/feed/status':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(FEED_STATUS)) });
      case '/api/drift':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(QUEUE_ROWS)) });
      case '/api/excess':
      case '/api/stockout':
        return route.fulfill({ status: 200, json: [] });
      case '/api/settings':
        return route.fulfill({ status: 200, json: [] });
      case '/api/erp-sources':
        return route.fulfill({ status: 200, json: erpSources() });
      case '/api/forecast':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DEMAND_ROWS)) });
      case '/api/forecast/by-key': {
        const item = url.searchParams.get('item_code');
        const site = url.searchParams.get('site_code');
        if (item !== DEMAND_ROWS[0].item_code || site !== DEMAND_ROWS[0].site_code) {
          return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
        }
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DEMAND_DETAIL)) });
      }
      case '/api/forecast/overrides':
        return route.fulfill({ status: 200, json: [] });
      case '/api/forecast/accuracy': {
        const ahead = url.searchParams.get('bucket_index') === '1';
        return route.fulfill({
          status: 200,
          json: JSON.parse(JSON.stringify(ahead ? ACCURACY_AHEAD : ACCURACY_ALL)),
        });
      }
      case '/api/forecast/accuracy/signals':
      case '/api/forecast/accuracy/corrections':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_OVERALL_NONE)) });
      case '/api/exceptions':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(EXCEPTIONS)) });
      case '/api/cross-erp/items':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACROSS)) });
      case '/api/erp-currencies':
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(CURRENCIES)) });
      default:
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
  });
}

// The shell probe, run in one page.evaluate: the sidebar as a
// top bar, or standing at the left at 1280px. Returns null when
// the shell is not drawn yet.
function shellProbe(expected) {
  try {
    const app = document.getElementById('app');
    const sidebar = document.querySelector('.sidebar');
    const main = document.querySelector('.main');
    const brand = document.querySelector('.brand');
    const nav = document.querySelector('.nav');
    const foot = document.querySelector('.sidebar-foot');
    const feed = document.querySelector('.feed-status');
    const userName = document.getElementById('user-name');
    const signout = document.getElementById('signout-button');
    const mainHeader = document.querySelector('.main-header');
    if (
      !app || !sidebar || !main || !brand || !nav || !foot || !feed ||
      !userName || !signout || !mainHeader ||
      getComputedStyle(app).display === 'none'
    ) {
      return null;
    }
    const problems = [];
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const styleOf = (el) => getComputedStyle(el);
    const inside = (frame, el) => {
      const f = rectOf(frame);
      const e = rectOf(el);
      return e.left >= f.left - 1 && e.top >= f.top - 1 && e.right <= f.right + 1 && e.bottom <= f.bottom + 1;
    };
    const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;
    const near = (a, b, tolerance) => Math.abs(a - b) <= (tolerance || 2);
    const topBar = expected.topBar;

    const appRect = rectOf(app);
    const sidebarRect = rectOf(sidebar);
    const mainRect = rectOf(main);
    if (styleOf(app).flexDirection !== (topBar ? 'column' : 'row')) {
      problems.push('the shell runs ' + styleOf(app).flexDirection);
    }
    if (!near(appRect.height, window.innerHeight, 1.5)) {
      problems.push('the shell height ' + appRect.height + ' against ' + window.innerHeight);
    }
    if (styleOf(app).overflowX !== 'hidden' || styleOf(app).overflowY !== 'hidden') {
      problems.push('the shell scrolls: ' + styleOf(app).overflowX + '/' + styleOf(app).overflowY);
    }
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1 || doc.scrollHeight > doc.clientHeight + 1) {
      problems.push('the document scrolls');
    }
    if (app.scrollWidth > app.clientWidth + 1 || app.scrollHeight > app.clientHeight + 1) {
      problems.push('the shell scrolls its own content');
    }

    if (topBar) {
      if (!near(sidebarRect.width, window.innerWidth, 2)) {
        problems.push('the top bar width ' + sidebarRect.width + ' against ' + window.innerWidth);
      }
      if (sidebarRect.top > 1) problems.push('the top bar is not at the top');
      if (styleOf(sidebar).flexDirection !== 'row') problems.push('the top bar is not a row');
      if (styleOf(sidebar).flexWrap !== 'nowrap') problems.push('the top bar wraps its parts');
      if (styleOf(sidebar).alignItems !== 'center') problems.push('the top bar parts are not centred');
      if (styleOf(sidebar).paddingTop !== '8px' || styleOf(sidebar).paddingBottom !== '8px') {
        problems.push('the top bar vertical room is ' + styleOf(sidebar).paddingTop + '/' + styleOf(sidebar).paddingBottom);
      }
      if (styleOf(sidebar).paddingLeft !== '16px' || styleOf(sidebar).paddingRight !== '16px') {
        problems.push('the top bar side room is ' + styleOf(sidebar).paddingLeft + '/' + styleOf(sidebar).paddingRight);
      }
      if (styleOf(sidebar).gap !== '12px') problems.push('the top bar parts keep ' + styleOf(sidebar).gap);
      if (mainRect.top < sidebarRect.bottom - 1.5) problems.push('the main area starts above the top bar');
      if (!(mainRect.height > 0.75 * window.innerHeight)) {
        problems.push('the main area fills ' + mainRect.height + ' of ' + window.innerHeight);
      }
      if (!near(mainRect.bottom, window.innerHeight, 1.5)) problems.push('the main area does not reach the bottom');
      if (styleOf(mainHeader).paddingTop !== '16px') {
        problems.push('the header title room above is ' + styleOf(mainHeader).paddingTop);
      }
      const centres = [brand, nav, foot].map((el) => rectOf(el).top + rectOf(el).height / 2);
      if (!near(centres[0], centres[1]) || !near(centres[1], centres[2])) {
        problems.push('the top bar parts are not centred on one line: ' + centres.join(','));
      }
      if (styleOf(nav).flexDirection !== 'row' || styleOf(nav).flexWrap !== 'wrap') {
        problems.push('the menu is not a wrapping row');
      }
      if (styleOf(nav).overflowX !== 'visible' || styleOf(nav).overflowY !== 'visible') {
        problems.push('the menu scrolls');
      }
      Array.from(document.querySelectorAll('.nav-group')).forEach((group, index) => {
        if (styleOf(group).display !== 'contents') problems.push('nav group ' + index + ' is ' + styleOf(group).display);
      });
      Array.from(document.querySelectorAll('.nav-group-label')).forEach((label, index) => {
        if (styleOf(label).display !== 'none' || rectOf(label).width > 0) {
          problems.push('group name ' + index + ' shows');
        }
      });
      const buttons = Array.from(document.querySelectorAll('.nav .nav-btn'));
      if (buttons.length !== expected.views.length) {
        problems.push('nav buttons ' + buttons.length + ', expected ' + expected.views.length);
      }
      buttons.forEach((button, index) => {
        const label = expected.labels[index] || '';
        if (button.getAttribute('data-view') !== expected.views[index]) {
          problems.push('nav button ' + index + ' is ' + button.getAttribute('data-view'));
        }
        if ((button.textContent || '').trim() !== label) {
          problems.push('nav button ' + index + ' reads ' + JSON.stringify(button.textContent));
        }
        if (rectOf(button).width <= 0 || rectOf(button).height <= 0) {
          problems.push('nav button ' + index + ' has no size');
        }
        if (!inside(sidebar, button)) problems.push('nav button ' + index + ' leaves the top bar');
        if (!notCut(button)) problems.push('nav button ' + index + ' is cut');
      });
      if (styleOf(foot).borderTopWidth !== '0px') problems.push('the foot keeps an upper line');
      if (styleOf(foot).maxWidth !== '240px') problems.push('the foot cap is ' + styleOf(foot).maxWidth);
      if (styleOf(foot).flexShrink !== '0') problems.push('the foot shrinks: ' + styleOf(foot).flexShrink);
      if (rectOf(foot).width > 240.5) problems.push('the foot is ' + rectOf(foot).width + ' wide');
      if (!near(rectOf(foot).right, sidebarRect.right - 16)) problems.push('the foot is not at the right');
      [feed, userName, signout].forEach((el, index) => {
        if (!inside(foot, el)) problems.push('foot part ' + index + ' leaves the foot');
        if (!notCut(el)) problems.push('foot part ' + index + ' is cut');
        if (!(el.textContent || '').trim()) problems.push('foot part ' + index + ' is empty');
      });
      if ((signout.textContent || '').trim() !== 'Sign out') problems.push('the foot button reads ' + JSON.stringify(signout.textContent));
    } else {
      if (!near(sidebarRect.width, 232, 2)) problems.push('the sidebar width ' + sidebarRect.width);
      if (sidebarRect.left > 1) problems.push('the sidebar is not at the left');
      if (!near(sidebarRect.height, window.innerHeight, 1.5)) problems.push('the sidebar height ' + sidebarRect.height);
      if (mainRect.left < sidebarRect.right - 1.5) problems.push('the main area starts inside the sidebar');
      const labels = Array.from(document.querySelectorAll('.nav-group-label'));
      if (labels.length !== 4) problems.push('group names ' + labels.length);
      labels.forEach((label, index) => {
        if (styleOf(label).display === 'none' || rectOf(label).width <= 0 || !(label.textContent || '').trim()) {
          problems.push('group name ' + index + ' does not show');
        }
      });
    }
    return { ready: true, problems };
  } catch (error) {
    return null;
  }
}

// The Work queue probe, run in one page.evaluate and scoped to
// the shown screen. Returns null until three rows are drawn.
function queueProbe(expected) {
  try {
    const active = document.querySelector('.view.is-active');
    if (!active || active.getAttribute('data-view') !== 'queue') return null;
    const list = active.querySelector('.q-list');
    const detail = active.querySelector('.q-detail');
    const body = active.querySelector('.q-list-body');
    const head = active.querySelector('.q-row-head');
    const rows = Array.from(active.querySelectorAll('.q-row'));
    if (!list || !detail || !body || !head || rows.length !== 3) return null;
    const problems = [];
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const visible = (el) => el && getComputedStyle(el).display !== 'none' && rectOf(el).width > 0;
    const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;
    const figureVisible = expected.width > 1040;
    if (visible(head.querySelector('.q-h-figure')) !== figureVisible) {
      problems.push('the figure head shows ' + visible(head.querySelector('.q-h-figure')));
    }
    if (!visible(head.querySelector('.q-h-money'))) problems.push('the money head is hidden');
    if (!visible(head.querySelector('.q-h-badge'))) problems.push('the decision head is hidden');
    if (getComputedStyle(body).borderRightWidth !== '15px') {
      problems.push('the list body does not stand in for a 15px scroll bar: ' + getComputedStyle(body).borderRightWidth);
    }
    if (body.scrollWidth > body.clientWidth + 0.5) problems.push('the list scrolls sideways');
    if (rectOf(detail).left < rectOf(list).right - 1.5) problems.push('the detail is not beside the list');
    if (Math.abs(rectOf(detail).top - rectOf(list).top) > 2) problems.push('the detail does not line up with the list');
    if (rectOf(detail).width <= 0) problems.push('the detail has no width');
    const headCells = Array.from(head.children);
    rows.forEach((row, index) => {
      Array.from(row.children).forEach((cell, column) => {
        const headCell = headCells[column];
        if (!headCell) return;
        if (visible(cell) !== visible(headCell)) {
          problems.push('row ' + index + ' column ' + column + ' visibility differs from its head');
          return;
        }
        if (!visible(cell)) return;
        const measure = cell.querySelector('.q-item-site') || cell;
        if (!notCut(measure)) problems.push('row ' + index + ' column ' + column + ' is cut');
        const cellRect = rectOf(cell);
        const rowRect = rectOf(row);
        if (cellRect.left < rowRect.left - 1 || cellRect.right > rowRect.right + 1) {
          problems.push('row ' + index + ' column ' + column + ' overflows its row');
        }
      });
      if (visible(row.querySelector('.q-figure')) !== figureVisible) {
        problems.push('row ' + index + ' figure shows ' + visible(row.querySelector('.q-figure')));
      }
      if (!visible(row.querySelector('.q-money'))) problems.push('row ' + index + ' money is hidden');
      if (!visible(row.querySelector('.q-row-badge'))) problems.push('row ' + index + ' decision is hidden');
    });
    return { ready: true, problems };
  } catch (error) {
    return null;
  }
}

// The Demand probe, run in one page.evaluate and scoped to the
// shown screen. Returns null until three rows are drawn.
function demandProbe(expected) {
  try {
    const active = document.querySelector('.view.is-active');
    if (!active || active.getAttribute('data-view') !== 'demand') return null;
    const list = active.querySelector('.d-list');
    const detail = active.querySelector('.d-detail');
    const body = active.querySelector('.d-list-body');
    const head = active.querySelector('.d-row-head');
    const rows = Array.from(active.querySelectorAll('.d-row'));
    if (!list || !detail || !body || !head || rows.length !== 3) return null;
    const problems = [];
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const visible = (el) => el && getComputedStyle(el).display !== 'none' && rectOf(el).width > 0;
    const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;
    const classVisible = expected.width > 1040;
    const methodVisible = expected.width > 1365;
    if (visible(head.querySelector('.d-h-class')) !== classVisible) {
      problems.push('the class head shows ' + visible(head.querySelector('.d-h-class')));
    }
    if (visible(head.querySelector('.d-h-method')) !== methodVisible) {
      problems.push('the method head shows ' + visible(head.querySelector('.d-h-method')));
    }
    if (getComputedStyle(body).borderRightWidth !== '15px') {
      problems.push('the list body does not stand in for a 15px scroll bar: ' + getComputedStyle(body).borderRightWidth);
    }
    if (body.scrollWidth > body.clientWidth + 0.5) problems.push('the list scrolls sideways');
    if (rectOf(detail).left < rectOf(list).right - 1.5) problems.push('the detail is not beside the list');
    if (Math.abs(rectOf(detail).top - rectOf(list).top) > 2) problems.push('the detail does not line up with the list');
    if (rectOf(detail).width <= 0) problems.push('the detail has no width');
    const headCells = Array.from(head.children);
    rows.forEach((row, index) => {
      Array.from(row.children).forEach((cell, column) => {
        const headCell = headCells[column];
        if (!headCell) return;
        if (visible(cell) !== visible(headCell)) {
          problems.push('row ' + index + ' column ' + column + ' visibility differs from its head');
          return;
        }
        if (!visible(cell)) return;
        const measure = cell.querySelector('.d-item') || cell;
        if (!notCut(measure)) problems.push('row ' + index + ' column ' + column + ' is cut');
        const cellRect = rectOf(cell);
        const rowRect = rectOf(row);
        if (cellRect.left < rowRect.left - 1 || cellRect.right > rowRect.right + 1) {
          problems.push('row ' + index + ' column ' + column + ' overflows its row');
        }
      });
      if (visible(row.querySelector('.d-class')) !== classVisible) {
        problems.push('row ' + index + ' class shows ' + visible(row.querySelector('.d-class')));
      }
      if (visible(row.querySelector('.d-method')) !== methodVisible) {
        problems.push('row ' + index + ' method shows ' + visible(row.querySelector('.d-method')));
      }
    });
    return { ready: true, problems };
  } catch (error) {
    return null;
  }
}

// The Exceptions probe, run in one page.evaluate and scoped to
// the shown screen. Returns null until three rows are drawn.
function exceptionsProbe() {
  try {
    const active = document.querySelector('.view.is-active');
    if (!active || active.getAttribute('data-view') !== 'exceptions') return null;
    const scroll = active.querySelector('.ex-scroll');
    const rows = Array.from(active.querySelectorAll('[data-testid="exceptions-row"]'));
    if (!scroll || rows.length !== 3) return null;
    const problems = [];
    const wordBroken = (el) => {
      const node = el.firstChild;
      if (!node || node.nodeType !== 3) return false;
      const text = node.textContent || '';
      const re = /\S+/g;
      let match;
      while ((match = re.exec(text)) !== null) {
        const range = document.createRange();
        try {
          range.setStart(node, match.index);
          range.setEnd(node, match.index + match[0].length);
        } catch (error) {
          return false;
        }
        if (Array.from(range.getClientRects()).filter((r) => r.width > 0).length !== 1) return true;
      }
      return false;
    };
    if (getComputedStyle(scroll).borderRightWidth !== '15px') {
      problems.push('the scroll does not stand in for a 15px scroll bar: ' + getComputedStyle(scroll).borderRightWidth);
    }
    if (scroll.scrollWidth > scroll.clientWidth + 0.5) problems.push('the list scrolls sideways');
    if (active.scrollWidth > active.clientWidth + 0.5) problems.push('the view scrolls sideways');
    rows.forEach((row, index) => {
      const signal = row.querySelector('.ex-signal');
      const detail = row.querySelector('.ex-detail');
      if (!signal || !detail) {
        problems.push('row ' + index + ' is missing a signal or detail');
        return;
      }
      if (getComputedStyle(signal).overflowWrap !== 'break-word') {
        problems.push('row ' + index + ' signal keeps ' + getComputedStyle(signal).overflowWrap);
      }
      if (wordBroken(signal)) problems.push('row ' + index + ' breaks a word of its signal');
      if (!(signal.textContent || '').trim()) problems.push('row ' + index + ' signal is empty');
      if ((detail.textContent || '').trim().length <= 20) problems.push('row ' + index + ' detail is not long');
    });
    return { ready: true, problems };
  } catch (error) {
    return null;
  }
}

// The Across ERPs probe, run in one page.evaluate and scoped to
// the shown screen. Returns null until both sides are drawn.
function acrossProbe(expected) {
  try {
    const active = document.querySelector('.view.is-active');
    if (!active || active.getAttribute('data-view') !== 'across') return null;
    const sides = Array.from(active.querySelectorAll('.across-side'));
    const states = Array.from(active.querySelectorAll('.across-state'));
    if (sides.length !== 2 || states.length !== 3) return null;
    const problems = [];
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const lineCount = (el) => {
      if (!(el.textContent || '').trim()) return 0;
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects()).filter((r) => r.width > 0).length;
    };
    Array.from(active.querySelectorAll('.across-site-region')).forEach((region, index) => {
      if (region.scrollWidth > region.clientWidth + 0.5) problems.push('side ' + index + ' scrolls sideways');
    });
    states.forEach((state, index) => {
      const first = (getComputedStyle(state).fontFamily || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      if (first !== 'IBM Plex Sans') problems.push('state ' + index + ' is in ' + first);
    });
    // The sides stand beside each other only in a row of 1120px or
    // more; in a narrower one they stack, each as wide as the row.
    const row = active.querySelector('.across-sides');
    const rowWidth = row ? row.clientWidth : 0;
    if ([1279].includes(expected.width)) {
      if (rowWidth < 1120) problems.push('the row is ' + rowWidth + ' wide at ' + expected.width + 'px');
      if (rectOf(sides[1]).left < rectOf(sides[0]).right - 1.5) problems.push('the sides do not stand beside each other');
      if (Math.abs(rectOf(sides[1]).top - rectOf(sides[0]).top) > 2) problems.push('the sides do not line up');
    } else {
      if (rowWidth >= 1120) problems.push('the row is ' + rowWidth + ' wide at ' + expected.width + 'px');
      if (rectOf(sides[1]).top < rectOf(sides[0]).bottom - 1.5) problems.push('the sides do not stack');
      if (Math.abs(rectOf(sides[1]).left - rectOf(sides[0]).left) > 2) problems.push('the stacked sides do not line up');
      if (Math.abs(rectOf(sides[0]).width - rowWidth) > 1) {
        problems.push('a stacked side is ' + rectOf(sides[0]).width + ' wide in a row of ' + rowWidth);
      }
    }
    const firstStates = Array.from(sides[0].querySelectorAll('.across-state'));
    const secondStates = Array.from(sides[1].querySelectorAll('.across-state'));
    if (firstStates.length !== 2 || secondStates.length !== 1) {
      problems.push('the sides carry ' + firstStates.length + ' and ' + secondStates.length + ' states');
    } else {
      // How many lines a state takes depends on the font the page is
      // drawn in, and the table gives a column more room as the text in
      // the others gets narrower. So each state is held to its own cell:
      // one line when its text fits there, more than one when it does
      // not, and never cut. What the rules give is checked as such: from
      // 1041px on a state may take a second line (white-space: normal)
      // and the cells have 1.5 times --space-1 (6px) at their sides, and
      // at 1279px, where a side has room, a state's column is 9rem wide.
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const oneLine = (el) => {
        const copy = document.createElement('span');
        copy.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;';
        copy.textContent = el.textContent;
        el.appendChild(copy);
        const width = copy.getBoundingClientRect().width;
        copy.remove();
        return width;
      };
      const at = ' at ' + expected.width + 'px';
      const named = firstStates.map((state, index) => ['first side state ' + index, state]);
      named.push(['the other side state', secondStates[0]]);
      named.forEach(([name, state]) => {
        const style = getComputedStyle(state);
        const room = state.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const text = oneLine(state);
        const lines = lineCount(state);
        if (state.scrollWidth > state.clientWidth + 0.5) problems.push(name + ' is cut' + at);
        if (text <= room - 1 && lines !== 1) problems.push(name + ' fits but takes ' + lines + ' lines' + at);
        if (text > room + 1 && lines <= 1) problems.push(name + ' does not fit but takes one line' + at);
        if (expected.width >= 1041 && style.whiteSpace !== 'normal') {
          problems.push(name + ' keeps white-space: ' + style.whiteSpace + at);
        }
        if (expected.width === 1279 && Math.abs(rectOf(state).width - 9 * rem) > 1) {
          problems.push(name + ' is ' + rectOf(state).width + 'px wide' + at + ', not 9rem');
        }
      });
      if (expected.width >= 1041) {
        const cells = Array.from(active.querySelectorAll('.across-table th, .across-table td'));
        const loose = cells.filter((cell) => {
          const style = getComputedStyle(cell);
          return style.paddingLeft !== '6px' || style.paddingRight !== '6px';
        });
        if (loose.length) problems.push(loose.length + ' of ' + cells.length + ' cells have other sides than 6px' + at);
      }
      const other = secondStates[0];
      if ((other.textContent || '').trim() !== 'Excess 12,040 units') {
        problems.push('the other side state reads ' + JSON.stringify(other.textContent));
      }
    }
    return { ready: true, problems };
  } catch (error) {
    return null;
  }
}

async function pollProbe(page, probe, arg) {
  let report = null;
  const holds = async () => {
    report = await page.evaluate(probe, arg);
    return !!report && report.ready && report.problems.length === 0;
  };
  try {
    await expect.poll(holds, { timeout: 10000, intervals: [100] }).toBe(true);
  } catch (error) {
    // Say why the check never held: its last list of problems, and
    // the size it was measured at.
    const where = probe.name + ' at ' + page.viewportSize().width + 'px';
    expect(report, where + ' found nothing to measure').not.toBeNull();
    expect(report.problems, where).toEqual([]);
    throw error;
  }
  return report;
}

async function goView(page, view) {
  const shown = await page.evaluate(() => {
    const section = document.querySelector('.view.is-active');
    return section ? section.getAttribute('data-view') : null;
  });
  if (shown !== view) {
    await page.click('.nav-btn[data-view="' + view + '"]');
  }
}

test('issue2187 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await mockApi(page);
  // No scroll bars are drawn in this browser: a right border of
  // 15px on each list body stands for the scroll bar it hides.
  // An init script re-injects the rule on every navigation, so
  // bootAs's sign-in navigation cannot discard it; waiting for
  // DOMContentLoaded puts the rule after the page's stylesheets,
  // so it wins over .ex-scroll's own border.
  await page.addInitScript(() => {
    const inject = () => {
      if (document.querySelector('style[data-issue2187-scrollbar]')) return;
      const style = document.createElement('style');
      style.setAttribute('data-issue2187-scrollbar', '');
      style.textContent =
        '.q-list-body, .d-list-body, .ex-scroll { border-right: 15px solid transparent; }';
      (document.head || document.documentElement).appendChild(style);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', inject, { once: true });
    } else {
      inject();
    }
  });

  const viewports = [
    { width: 901, height: 950 },
    { width: 960, height: 950 },
    { width: 1040, height: 768 },
    { width: 1041, height: 800 },
    { width: 1279, height: 800 },
    { width: 1280, height: 720 },
  ];

  await page.setViewportSize(viewports[0]);
  await bootAs(page, '/#/queue', 'admin');

  for (const viewport of viewports) {
    if (viewport !== viewports[0]) {
      await page.setViewportSize(viewport);
    }
    await pollProbe(page, shellProbe, {
      topBar: viewport.width <= 1279,
      views: NAV_VIEWS,
      labels: NAV_LABELS,
    });

    await goView(page, 'queue');
    await pollProbe(page, queueProbe, { width: viewport.width });

    await goView(page, 'demand');
    await pollProbe(page, demandProbe, { width: viewport.width });

    await goView(page, 'exceptions');
    await pollProbe(page, exceptionsProbe);

    await goView(page, 'across');
    await pollProbe(page, acrossProbe, { width: viewport.width });
  }

  expect(pageErrors).toEqual([]);
});
