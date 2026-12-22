// Proving spec for AIERP issue #2183 — the Work queue's list (#/queue)
// at free widths, the item cell's first line, and the history's
// decider:
//
//   * the list: the head and each row are grids of their own over one
//     fixed template — the rank 2.25rem, the item, the figure and the
//     money sharing the rest as 2, 1.25 and 0.95 (the money never
//     less than 6.5rem), the decision 6.75rem — the gap --space-2,
//     the sides --space-4; at 900px and below the rank, the item and
//     the decision. --space-2 above and below the text, head and rows
//     alike: the head and every row use the same template, gap and
//     padding, so a wrapped badge never shifts a row's cells against
//     the head. A long badge takes two lines inside its column, its
//     text centred; a long code and a long figure take a second line,
//     neither cut.
//   * the item cell: the "CODE · SITE" text and the row's ERP tag
//     stand in one flex line, the tag beside the codes while both
//     fit and beneath them otherwise; the description stays the
//     cell's second line.
//   * the history: the decider is the entry's decided_by_name, its
//     decided_by id when the name is absent, empty or only blanks,
//     and no " by …" clause with neither — the name in as text.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one catch-all page.route handler (registered
// before bootAs's auth routes, which answer first): the three lists —
// five drift rows (every base badge kind, the 32-character code with
// its eight-digit figure and ten-digit amount, a row without a tag, a
// row without a description), two excess rows (the long "Accepted ·
// Stop replenishing" badge, the eight-digit excess figure) and one
// stockout row — with two ERP sources, and the first row's five-entry
// history: a name, a name that holds HTML, no name, a blank name and
// neither name nor id. The erp-sources answer is held until the lists
// stand, so the list's re-draw on that later answer is the one the
// proof walks through.
//
// Proves, signed in as an admin through app/tests/session.js's
// bootAs, at 1280x720, 1440x900, 1920x950 and 390x844: the visible
// columns, no cut or overflowing text, every cell starting where its
// head starts, at least 6px between a row's text and its lines, no
// sideways scrolling, every badge kind across the three lists, the
// long badge's two lines, and the tag's and the description's place
// for a short code, a long one, a row without a tag and a row without
// a description. And the history's five lines: the name, the HTML
// name as text, the id fallback, the blank-name fallback and no
// clause at all.
//
// Each check finds its elements and measures them in one
// page.evaluate call: the list is drawn again when a later answer
// comes, and an element found before that has no size any more.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2183 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass walks four viewports over three tabs; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The 32-character item code: one unbreakable run that can only fit
// by taking a second line.
const LONG_CODE = 'ABCDEFGHIJKLMNOPQRSTUVWX12345678';
expect(LONG_CODE.length).toBe(32);

// --- the mocked lists -----------------------------------------------------
// Five drift rows: every base badge kind, the 32-character code with
// its eight-digit figure and ten-digit amount, a row whose item-site
// the sources answer does not list (no tag) and a row without a
// description. Two excess rows (the long action badge, the eight-digit
// excess figure) and one stockout row.
function driftRow({ item, site, rank, current, recommended, money, description, decision }) {
  return {
    item_code: item,
    site_code: site,
    as_of: '2026-12-20',
    category: 'drift',
    rank: rank,
    direction: current >= recommended ? 'over' : 'under',
    units_gap: current - recommended,
    money_at_stake: money,
    unit_cost: 12.0,
    notes: [],
    money_basis: 'unit_cost',
    reorder_point: recommended,
    reorder_point_units: recommended,
    safety_stock: 20.0,
    arithmetic:
      'ROP = d\u00b7LT + k\u00b7\u03c3_L = 60 + 1.28 \u00d7 20 = 85.6 \u2192 ' +
      recommended +
      ' units',
    current_reorder_point: current,
    mu_l: 60,
    sigma_l: 20,
    k: 1.28,
    units_short_per_cycle: null,
    order_qty: null,
    cycles_per_year: null,
    units_short_per_year: null,
    item_description: description,
    decision: decision,
    decision_lapsed: false,
  };
}

const DRIFT_ROWS = [
  // The short code: the tag stands beside the codes.
  driftRow({
    item: 'BOX',
    site: '154',
    rank: 1,
    current: 100,
    recommended: 210,
    money: 18720.0,
    description: 'Short code, a description, an Odoo tag',
    decision: null,
  }),
  // The long code: eight-digit figure, ten-digit amount, the tag
  // drops beneath the codes.
  driftRow({
    item: LONG_CODE,
    site: '154',
    rank: 2,
    current: 12345678,
    recommended: 87654321,
    money: 1234567890.0,
    description: 'Long code, a description, an Acumatica tag',
    decision: { decision: 'dismissed', action: null, reason: 'drifted', snooze_until: null },
  }),
  // The row without a tag: its item-site is not in the sources answer.
  driftRow({
    item: 'NOTAGROW',
    site: '207',
    rank: 3,
    current: 90,
    recommended: 120,
    money: 640.0,
    description: 'The row without a tag',
    decision: { decision: 'snoozed', action: null, reason: null, snooze_until: '2026-12-30' },
  }),
  // The row without a description.
  driftRow({
    item: 'NODESC',
    site: '154',
    rank: 4,
    current: 100,
    recommended: 300,
    money: 9900.0,
    description: null,
    decision: { decision: 'accepted', action: null, reason: null, snooze_until: null },
  }),
  // The applied row: the accepted point the ERP now carries.
  driftRow({
    item: 'APPLIED',
    site: '154',
    rank: 5,
    current: 210,
    recommended: 210,
    money: 1200.0,
    description: 'The applied row',
    decision: { decision: 'accepted', action: null, reason: null, snooze_until: null },
  }),
];

const EXCESS_ROWS = [
  {
    rank: 1,
    category: 'excess',
    dead_reason: null,
    item_code: 'EXCESS-01',
    site_code: '154',
    on_hand_units: 15678900,
    unit_cost: 6.3,
    last_demand_on: '2026-11-30',
    demand_window_units: 3333222,
    months_of_cover: 8.1,
    justified_units: 3333222,
    excess_units: 12345678,
    money_tied_up: 987654321.0,
    as_of: '2026-12-20',
    notes: [],
    arithmetic: 'excess = on hand \u2212 justified = 15,678,900 \u2212 3,333,222 = 12,345,678 units',
    item_description: 'The excess row with the long badge',
    decision: { decision: 'accepted', action: 'stop_replenishing', reason: null, snooze_until: null },
    decision_lapsed: false,
  },
  {
    rank: 2,
    category: 'dead',
    dead_reason: 'stopped',
    item_code: 'EX-02',
    site_code: '154',
    on_hand_units: 150,
    unit_cost: 8.0,
    last_demand_on: '2026-01-12',
    demand_window_units: 0,
    months_of_cover: null,
    justified_units: 0,
    excess_units: 150,
    money_tied_up: 1200.0,
    as_of: '2026-12-20',
    notes: [],
    arithmetic: 'dead: no demand since 2026-01-12; 150 units on hand',
    item_description: null,
    decision: null,
    decision_lapsed: false,
  },
];

const STOCKOUT_ROWS = [
  {
    rank: 1,
    category: 'likely',
    item_code: 'SO-01',
    site_code: '154',
    on_hand_units: 250,
    open_supply_units: 100,
    open_supply_due_by: '2026-12-29',
    unit_cost: 4.5,
    lead_time_days: 21,
    lead_time_demand: 520,
    p_stockout: 0.72,
    days_of_cover: 2.4,
    projected_stockout_on: '2026-12-28',
    recommended_reorder_point_units: null,
    expected_units_short: 170,
    money_at_risk: 765.0,
    as_of: '2026-12-20',
    notes: [],
    arithmetic: 'cover = (250 + 100) \u00f7 146 per day = 2.4 days < lead time 21',
    item_description: 'The stockout row',
    decision: null,
    decision_lapsed: false,
  },
];

// The two ERPs: the tags read "Acumatica" for acumatica and "Odoo"
// for odoo; NOTAGROW's item-site is deliberately not listed, so that
// row shows no tag.
const ERP_SOURCES = {
  sources: [{ source_system: 'acumatica' }, { source_system: 'odoo' }],
  item_sites: [
    { item_code: 'BOX', site_code: '154', source_system: 'odoo' },
    { item_code: LONG_CODE, site_code: '154', source_system: 'acumatica' },
    { item_code: 'NODESC', site_code: '154', source_system: 'odoo' },
    { item_code: 'APPLIED', site_code: '154', source_system: 'acumatica' },
    { item_code: 'EXCESS-01', site_code: '154', source_system: 'odoo' },
    { item_code: 'SO-01', site_code: '154', source_system: 'acumatica' },
  ],
};

// The first row's decision history, newest first: a name, a name that
// holds HTML, no name (the id stands), a blank name (the id stands)
// and neither name nor id (no " by …" at all).
const HISTORY = [
  {
    decision: 'accepted',
    action: null,
    reason: null,
    snooze_until: null,
    decided_by: 'u-1',
    decided_by_name: 'Ada Lovelace',
    decided_at: '2026-12-01T10:00:00Z',
  },
  {
    decision: 'dismissed',
    action: null,
    reason: null,
    snooze_until: null,
    decided_by: 'u-2',
    decided_by_name: '<b>Bo</b>ld',
    decided_at: '2026-11-30T09:30:00Z',
  },
  {
    decision: 'snoozed',
    action: null,
    reason: null,
    snooze_until: '2026-12-30',
    decided_by: 'u-3',
    decided_by_name: null,
    decided_at: '2026-11-29T08:15:00Z',
  },
  {
    decision: 'dismissed',
    action: null,
    reason: null,
    snooze_until: null,
    decided_by: 'u-4',
    decided_by_name: '   ',
    decided_at: '2026-11-28T07:45:00Z',
  },
  {
    decision: 'accepted',
    action: null,
    reason: null,
    snooze_until: null,
    decided_by: null,
    decided_by_name: null,
    decided_at: '2026-11-27T06:00:00Z',
  },
];

const HISTORY_LINES = [
  '2026-12-01 10:00 UTC Accepted by Ada Lovelace',
  '2026-11-30 09:30 UTC Dismissed by <b>Bo</b>ld',
  '2026-11-29 08:15 UTC Snoozed by u-3 (until 2026-12-30)',
  '2026-11-28 07:45 UTC Dismissed by u-4',
  '2026-11-27 06:00 UTC Accepted',
];

// The badges each tab shows under the "All" chip, in row order.
const BADGES_BY_KIND = {
  drift: ['Undecided', 'Dismissed', 'Snoozed', 'Accepted', 'Applied'],
  excess: ['Accepted \u00b7 Stop replenishing', 'Undecided'],
  stockout: ['Undecided'],
};

const ROW_COUNTS_BY_KIND = { drift: 5, excess: 2, stockout: 1 };

// Mock every /api/* call with one catch-all handler — the caller
// registers it before bootAs's auth routes, which answer first: the
// three lists, the held erp-sources answer, the first row's history
// (an empty history for every other read), and a 404 for anything
// else.
async function mockQueueApi(page) {
  const api = { listGets: [], historyGets: [], heldSources: null };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'GET' && path === '/api/feed/status') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (
      request.method() === 'GET' &&
      (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout')
    ) {
      api.listGets.push({ kind: path.slice('/api/'.length), query: url.search });
      const rows =
        path === '/api/drift' ? DRIFT_ROWS : path === '/api/excess' ? EXCESS_ROWS : STOCKOUT_ROWS;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(rows)) });
    }
    if (request.method() === 'GET' && path === '/api/erp-sources') {
      if (api.heldSources === null) {
        api.heldSources = route;
        return;
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ERP_SOURCES)) });
    }
    const decisions = /^\/api\/(drift|excess|stockout)\/decisions$/.exec(path);
    if (request.method() === 'GET' && decisions) {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.historyGets.push({ kind: decisions[1], item, site });
      if (decisions[1] === 'drift' && item === 'BOX' && site === '154') {
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(HISTORY)) });
      }
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The list probe, run in one page.evaluate: the visible columns, the
// head's own metrics, the head and every row on the same template,
// gap and padding, no cut or overflowing text, every cell starting
// where its head starts, at least 6px between a row's text and its
// lines, and no sideways scrolling.
function listProbe({ narrow, viewportWidth }) {
  const problems = [];
  const near = (a, b) => Math.abs(a - b) < 0.5;
  const visible = (el) =>
    getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
  const notCut = (el) => el.scrollWidth <= el.clientWidth + 0.5;

  const head = document.querySelector('.q-row-head');
  const rows = Array.from(document.querySelectorAll('.q-list-body .q-row'));
  if (!head) {
    return { problems: ['the column head is absent'], headMetrics: null, badges: [] };
  }
  if (rows.length === 0) {
    problems.push('the list holds no row');
  }

  const expectedVisible = {
    'q-h-rank': true,
    'q-h-item': true,
    'q-h-figure': !narrow,
    'q-h-money': !narrow,
    'q-h-badge': true,
  };
  const headCells = Array.from(head.children);
  const headStyle = getComputedStyle(head);
  const headMetrics = {
    gap: headStyle.gap,
    padding:
      headStyle.paddingTop +
      ' ' +
      headStyle.paddingRight +
      ' ' +
      headStyle.paddingBottom +
      ' ' +
      headStyle.paddingLeft,
    tracks: headStyle.gridTemplateColumns.split(' ').filter(Boolean),
  };
  headCells.forEach((cell) => {
    if (expectedVisible[cell.className] === undefined) {
      problems.push('unknown head cell ' + cell.className);
      return;
    }
    if (Boolean(visible(cell)) !== expectedVisible[cell.className]) {
      problems.push('head ' + cell.className + ' visible=' + visible(cell));
    }
    if (visible(cell) && !notCut(cell)) problems.push('head ' + cell.className + ' cut');
  });

  const textMargins = (root, rootRect, label) => {
    const range = document.createRange();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    let top = Infinity;
    let bottom = Infinity;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      top = Math.min(top, rect.top - rootRect.top);
      bottom = Math.min(bottom, rootRect.bottom - rect.bottom);
      if (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1) {
        problems.push(label + ' text leaves its grid');
      }
    }
    if (top < 6) problems.push(label + ' text ' + top.toFixed(1) + 'px from its top line');
    if (bottom < 6) problems.push(label + ' text ' + bottom.toFixed(1) + 'px from its bottom line');
  };

  textMargins(head, head.getBoundingClientRect(), 'the head');

  rows.forEach((row, i) => {
    const style = getComputedStyle(row);
    if (style.gridTemplateColumns !== headStyle.gridTemplateColumns) {
      problems.push('row ' + i + ' template ' + style.gridTemplateColumns + ' differs from the head');
    }
    if (style.gap !== headStyle.gap) problems.push('row ' + i + ' gap differs from the head');
    if (
      style.paddingTop !== headStyle.paddingTop ||
      style.paddingRight !== headStyle.paddingRight ||
      style.paddingBottom !== headStyle.paddingBottom ||
      style.paddingLeft !== headStyle.paddingLeft
    ) {
      problems.push('row ' + i + ' padding differs from the head');
    }

    const cells = Array.from(row.children);
    if (cells.length !== headCells.length) {
      problems.push('row ' + i + ' holds ' + cells.length + ' cells');
      return;
    }
    cells.forEach((cell, j) => {
      const headCell = headCells[j];
      if (visible(cell) !== visible(headCell)) {
        problems.push('row ' + i + ' cell ' + j + ' visible=' + visible(cell));
        return;
      }
      if (!visible(cell)) return;
      if (!near(cell.getBoundingClientRect().left, headCell.getBoundingClientRect().left)) {
        problems.push('row ' + i + ' cell ' + j + ' starts off its head');
      }
      if (!notCut(cell)) problems.push('row ' + i + ' cell ' + j + ' cut');
    });

    textMargins(row, row.getBoundingClientRect(), 'row ' + i);
  });

  const listBody = document.querySelector('.q-list-body');
  if (listBody.scrollWidth > listBody.clientWidth + 0.5) {
    problems.push('the list scrolls sideways');
  }
  if (
    document.documentElement.scrollWidth > viewportWidth + 0.5 ||
    document.body.scrollWidth > viewportWidth + 0.5
  ) {
    problems.push('the page scrolls sideways');
  }

  // The lines a badge's text takes, one range rect per line: the
  // badge's line-height reads "normal", so it cannot be divided out
  // of the box's height.
  const badges = Array.from(document.querySelectorAll('.q-row-badge .badge')).map((badge) => {
    const style = getComputedStyle(badge);
    let lines = 0;
    const textNode = badge.firstChild;
    if (textNode && textNode.nodeType === Node.TEXT_NODE) {
      const range = document.createRange();
      range.selectNodeContents(textNode);
      lines = Array.from(range.getClientRects()).filter((lineRect) => lineRect.height > 0).length;
    }
    return {
      text: badge.textContent,
      lines: lines || 1,
      cut: badge.scrollWidth > badge.clientWidth + 0.5,
      sidePadding: style.paddingLeft + ' / ' + style.paddingRight,
      textAlign: style.textAlign,
    };
  });

  return { problems, headMetrics, badges };
}

// The placement probe, run in one page.evaluate: the tag's and the
// description's place for the short code, the long one, the row
// without a tag and the row without a description.
function placementProbe(items) {
  // One line of the site's own text, measured in a hidden span that
  // carries the site's font: the line's height for the same-line and
  // second-line checks (the computed line-height reads "normal").
  const lineSpan = (site) => {
    const style = getComputedStyle(site);
    const measure = document.createElement('span');
    measure.style.cssText =
      'position:absolute;visibility:hidden;white-space:nowrap;' +
      'font-family:' + style.fontFamily +
      ';font-size:' + style.fontSize +
      ';font-weight:' + style.fontWeight +
      ';font-style:' + style.fontStyle +
      ';line-height:' + style.lineHeight;
    measure.textContent = 'X';
    document.body.appendChild(measure);
    const height = measure.getBoundingClientRect().height;
    document.body.removeChild(measure);
    return height;
  };
  const report = {};
  items.forEach((item) => {
    const row = document.querySelector('.q-row[data-item="' + item + '"]');
    if (!row) {
      report[item] = { absent: true };
      return;
    }
    const cell = row.querySelector('.q-item-cell');
    const line = row.querySelector('.q-item-line');
    const site = row.querySelector('.q-item-site');
    const desc = row.querySelector('.q-item-desc');
    const tag = row.querySelector('[data-testid="queue-erp-tag"]');
    const box = (el) => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height };
    };
    report[item] = {
      absent: false,
      cellChildren: cell.children.length,
      firstIsLine: cell.children[0] === line,
      secondIsDesc: !!(desc && cell.children[1] === desc),
      siteInLine: line.contains(site),
      tagInLine: !!(tag && line.contains(tag)),
      hasTag: !!tag,
      hasDesc: !!desc,
      line: box(line),
      site: box(site),
      tag: tag ? box(tag) : null,
      desc: desc ? box(desc) : null,
      lineHeight: lineSpan(site),
    };
  });
  return report;
}

// The history probe, run in one page.evaluate: the five lines' text
// and whether any of them carries markup of its own.
function historyProbe() {
  const items = Array.from(document.querySelectorAll('.q-history-list .q-history-item'));
  return {
    lines: items.map((li) => li.textContent),
    ownMarkup: items.map((li) => li.querySelector('b, img, span.q-history-extra b') !== null),
    imgCount: document.querySelectorAll('#q-root img').length,
  };
}

test('issue2183 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1280, height: 720 });
  const api = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  // --- the lists stand before the later answer -------------------------
  // The "To decide" chip shows the one undecided drift row (BOX),
  // selected, with no tag while the sources answer is still out.
  await expect(page.locator('.q-list-body .q-row')).toHaveCount(1);
  await expect(page.locator('.q-row[data-item="BOX"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('#view-queue [data-testid="queue-erp-tag"]')).toHaveCount(0);

  // Hold the erp-sources read (the one the load sent) and find the
  // row as it stands.
  await expect.poll(() => api.heldSources !== null).toBeTruthy();
  const oldRow = await page.locator('.q-list-body .q-row').first().elementHandle();

  // The later answer: the list is drawn again, and the row found
  // before it has no size any more.
  await api.heldSources.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ERP_SOURCES)) });
  await expect(page.locator('.q-row[data-item="BOX"] [data-testid="queue-erp-tag"]')).toHaveText(
    'Odoo',
  );
  const oldRowAfter = await oldRow.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { connected: el.isConnected, width: rect.width, height: rect.height };
  });
  expect(oldRowAfter.connected).toBe(false);
  expect(oldRowAfter.width).toBe(0);
  expect(oldRowAfter.height).toBe(0);

  // --- the history: the decider's name, or its id, or no clause --------
  await expect(page.locator('.q-history-list .q-history-item')).toHaveCount(5);
  const history = await page.evaluate(historyProbe);
  expect(history.lines).toEqual(HISTORY_LINES);
  // The name goes in as text: the HTML name is not markup, and the
  // id shows only where the name is absent or only blanks.
  expect(history.ownMarkup).toEqual([false, false, false, false, false]);
  expect(history.imgCount).toBe(0);
  expect(history.lines[0]).toContain('Ada Lovelace');
  expect(history.lines[0]).not.toContain('u-1');
  expect(history.lines[3]).toContain('by u-4');

  // --- the three lists at the four widths ------------------------------
  // Every row, not only the undecided ones.
  await page.click('.q-chip[data-filter="all"]');
  await expect(page.locator('.q-list-body .q-row')).toHaveCount(ROW_COUNTS_BY_KIND.drift);

  const allBadges = [];
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1440, height: 900 },
    { width: 1920, height: 950 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const kind of ['drift', 'excess', 'stockout']) {
      await page.click('.q-tab[data-kind="' + kind + '"]');
      await expect(page.locator('.q-list-body .q-row')).toHaveCount(ROW_COUNTS_BY_KIND[kind]);

      const report = await page.evaluate(listProbe, {
        narrow: viewport.width <= 900,
        viewportWidth: viewport.width,
      });
      expect(report.problems, kind + ' at ' + viewport.width + 'x' + viewport.height).toEqual([]);

      // The head's own metrics: the gap, the sides and the tracks the
      // criteria name — the rank, the money's 6.5rem floor and the
      // decision at every width, the figure and money dropped at 900px
      // and below.
      const narrow = viewport.width <= 900;
      expect(report.headMetrics.gap).toBe('8px');
      expect(report.headMetrics.padding).toBe('8px 16px 8px 16px');
      if (narrow) {
        expect(report.headMetrics.tracks).toHaveLength(3);
        expect(report.headMetrics.tracks[0]).toBe('36px');
        expect(report.headMetrics.tracks[2]).toBe('108px');
      } else {
        expect(report.headMetrics.tracks).toHaveLength(5);
        expect(report.headMetrics.tracks[0]).toBe('36px');
        expect(parseFloat(report.headMetrics.tracks[3])).toBeGreaterThanOrEqual(104);
        expect(report.headMetrics.tracks[4]).toBe('108px');
      }

      // The badges: the tab's kinds in row order, centred text,
      // --space-2 at the sides, nothing cut.
      expect(report.badges.map((badge) => badge.text)).toEqual(BADGES_BY_KIND[kind]);
      report.badges.forEach((badge) => {
        expect(badge.cut, badge.text).toBe(false);
        expect(badge.sidePadding, badge.text).toBe('8px / 8px');
        expect(badge.textAlign, badge.text).toBe('center');
      });
      const longBadge = report.badges.filter(
        (badge) => badge.text === 'Accepted \u00b7 Stop replenishing',
      );
      if (kind === 'excess') {
        // The long badge takes two lines inside its column.
        expect(longBadge.map((badge) => badge.lines)).toEqual([2]);
      } else {
        expect(longBadge).toEqual([]);
      }
      expect(
        report.badges
          .filter((badge) => badge.text !== 'Accepted \u00b7 Stop replenishing')
          .every((badge) => badge.lines === 1),
      ).toBe(true);
      allBadges.push(...report.badges.map((badge) => badge.text));

      // The tag's and the description's place, at the first width.
      if (viewport.width === 1280 && kind === 'drift') {
        const placement = await page.evaluate(placementProbe, [
          'BOX',
          LONG_CODE,
          'NOTAGROW',
          'NODESC',
        ]);
        Object.keys(placement).forEach((item) => expect(placement[item].absent).toBe(false));

        ['BOX', LONG_CODE, 'NOTAGROW', 'NODESC'].forEach((item) => {
          const entry = placement[item];
          expect(entry.firstIsLine, item).toBe(true);
          expect(entry.siteInLine, item).toBe(true);
        });

        // The short code: the tag beside the codes on the line's first
        // line; the description the cell's second line.
        const short = placement.BOX;
        expect(short.hasTag).toBe(true);
        expect(short.tagInLine).toBe(true);
        expect(short.tag.top).toBeLessThan(short.site.top + short.lineHeight);
        expect(short.tag.bottom).toBeGreaterThan(short.site.top);
        expect(short.tag.left).toBeGreaterThan(short.site.right - 1);
        expect(short.site.height).toBeLessThanOrEqual(short.lineHeight * 1.5);
        expect(short.hasDesc).toBe(true);
        expect(short.cellChildren).toBe(2);
        expect(short.secondIsDesc).toBe(true);
        expect(short.desc.top).toBeGreaterThanOrEqual(short.line.bottom - 0.5);

        // The long code: it takes a second line, the tag drops
        // beneath the codes, the description stays the second line.
        const long = placement[LONG_CODE];
        expect(long.hasTag).toBe(true);
        expect(long.tagInLine).toBe(true);
        expect(long.site.height).toBeGreaterThan(long.lineHeight * 1.5);
        expect(long.tag.top).toBeGreaterThanOrEqual(long.site.bottom - 0.5);
        expect(long.hasDesc).toBe(true);
        expect(long.cellChildren).toBe(2);
        expect(long.secondIsDesc).toBe(true);
        expect(long.desc.top).toBeGreaterThanOrEqual(long.line.bottom - 0.5);

        // The row without a tag and the row without a description.
        expect(placement.NOTAGROW.hasTag).toBe(false);
        expect(placement.NOTAGROW.hasDesc).toBe(true);
        expect(placement.NODESC.hasTag).toBe(true);
        expect(placement.NODESC.hasDesc).toBe(false);
        expect(placement.NODESC.cellChildren).toBe(1);
      }
    }
  }

  // Every kind of badge across the three lists.
  ['Undecided', 'Accepted', 'Applied', 'Dismissed', 'Snoozed'].forEach((kind) => {
    expect(allBadges, 'missing ' + kind).toContain(kind);
  });

  // No page error along the way.
  expect(pageErrors).toEqual([]);
});
