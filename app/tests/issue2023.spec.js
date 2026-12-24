// Proving spec for AIERP issue #2023 — the Work queue's two figure
// tiles and Why block move out of the view (app/js/queue.js) into
// panels of their own (app/js/queue-why.js), registered on
// window.QueuePanels as "figures" and "why": the figures panel
// draws the tiles right after the detail pane's header, and the
// why panel draws the Why block after the Decision block.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with page.route. All rows sit at site S1, undecided, with
// no description. The Reorder points list holds D1 (a drift row built
// on history, with a service level and markup in its arithmetic), D3
// (a drift row with no demand basis and null arithmetic) and D2 (an
// unranked no-reorder-point row built on the forecast), in that
// order; the Excess list holds X1 (an excess row), X2 (dead, stopped)
// and X3 (dead, never, with no money tied up); the Stockout risk list
// holds Y1, Y2 (no stockout figures, empty arithmetic) and Y3. The
// decision histories are empty and a posted decision is answered with
// the stored decision; no settings, no ERP sources, an empty feed
// status, 404 for the rest.
//
// The freeform pass, signed in through app/tests/session.js's bootAs
// as an admin on #/queue at 1440x900, proves, in order:
//   * the panels: window.QueuePanels.figures and
//     window.QueuePanels.why each have the seven functions in
//     order, and their click and input answer false;
//   * the section, row by row: D1 is selected first, then D3, D2,
//     then the Excess tab's X1, X2, X3, then the Stockout risk tab's
//     Y1, Y2, Y3 — each row's two tiles (the second one the accent),
//     the reason, the inputs (the tab's first row's labels), the
//     basis lines when there are any and the arithmetic, the Why
//     block's heading and aria-label, its children, and no b element
//     in the pane;
//   * the placement: the pane's parts are the head, the tiles, the
//     Decision block and the Why block; then the service level line,
//     for D1 only; then the draft PO section, on the Reorder points
//     and Stockout risk tabs;
//   * a second load: a second load of js/queue-why.js leaves the same
//     figures and why objects in place, and back on the Reorder
//     points tab D1's section reads as before;
//   * the sources: app/index.html loads js/queue-history.js,
//     js/queue-why.js and js/queue.js one after another; with
//     comments removed, app/js/queue.js names none of the moved code
//     and holds the six-panel PANEL_NAMES and the panels' placement;
//   * without the module: a second page that aborts its request for
//     js/queue-why.js still decides — D1's pane is the head, the
//     Decision block, the service level line and the draft PO
//     section, Accept posts and the badge reads "Accepted", X1's
//     pane is the head and the Decision block,
//     window.QueuePanels.figures and window.QueuePanels.why do not
//     exist while the other four panels do, and no page error is
//     raised.
//
// The test is TOP-LEVEL and its title is the full proof name ("issue
// 2023 freeform"): the merge gate builds its junit nodeids from the
// Playwright test title, and a describe() block would join the titles
// with a "›" the contract nodeid does not carry, so the proof would
// read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// --- the mocked lists ----------------------------------------------------
// Every row at site S1, undecided, without an item description.

// The Reorder points rows, in list order: D1 (rank 1, built on history,
// a finite service level, markup in the arithmetic), D3 (rank 2, no
// demand basis, null arithmetic) and D2 (unranked, no reorder point,
// built on the forecast).
const DRIFT = [
  {
    item_code: 'D1',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 1,
    category: 'drift',
    direction: 'over',
    units_gap: 40,
    current_reorder_point: 140,
    reorder_point_units: 100,
    mu_l: 80.4,
    sigma_l: 19.6,
    k: 1.284,
    safety_stock: 20,
    money_at_stake: 1234.5,
    demand_basis: 'history',
    other_basis: { basis: 'forecast', reorder_point_units: 92, safety_stock_units: 18 },
    service_level: 0.98,
    service_level_source: { source: 'class', abc_class: 'A' },
    arithmetic: 'ROP = 80 + 20 = 100 units <b>check</b>',
  },
  {
    item_code: 'D3',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 2,
    category: 'drift',
    direction: 'under',
    units_gap: -25,
    current_reorder_point: 100,
    reorder_point_units: 125,
    mu_l: 100,
    sigma_l: 15,
    k: 0.5,
    safety_stock: 25,
    money_at_stake: 0.4,
    arithmetic: null,
  },
  {
    item_code: 'D2',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: null,
    category: 'no_reorder_point',
    units_gap: null,
    current_reorder_point: null,
    k: null,
    money_at_stake: null,
    reorder_point_units: 60,
    mu_l: 48,
    sigma_l: 9,
    safety_stock: 12,
    demand_basis: 'forecast',
    other_basis: { reorder_point_units: 75 },
    arithmetic: 'ROP = 48 + 12 = 60 units',
  },
];

// The Excess and dead stock rows: X1 an excess row, X2 dead and
// stopped, X3 dead and never with nothing tied up.
const EXCESS = [
  {
    item_code: 'X1',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 1,
    category: 'excess',
    on_hand_units: 500,
    justified_units: 100,
    excess_units: 400,
    months_of_cover: 6.24,
    money_tied_up: 1200.4,
    demand_basis: 'history',
    other_basis: { basis: 'forecast', reorder_point_units: 75 },
    arithmetic: 'Excess = 500 - 100 = 400 units',
  },
  {
    item_code: 'X2',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 2,
    category: 'dead',
    dead_reason: 'stopped',
    on_hand_units: 80,
    justified_units: 0,
    excess_units: 80,
    months_of_cover: null,
    money_tied_up: 640,
    arithmetic: 'Excess = 80 - 0 = 80 units',
  },
  {
    item_code: 'X3',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 3,
    category: 'dead',
    dead_reason: 'never',
    on_hand_units: 30,
    justified_units: 0,
    excess_units: 30,
    months_of_cover: null,
    money_tied_up: null,
    arithmetic: 'Excess = 30 - 0 = 30 units',
  },
];

// The Stockout risk rows: Y1 a row with full figures, Y2 one with no
// stockout figures and an empty arithmetic, Y3 one without a lead
// time.
const STOCKOUT = [
  {
    item_code: 'Y1',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 1,
    category: 'stockout',
    on_hand_units: 10,
    open_supply_units: 0,
    p_stockout: 0.854,
    lead_time_days: 14,
    days_of_cover: 3.14,
    expected_units_short: 60,
    money_at_risk: 700.4,
    demand_basis: 'forecast',
    arithmetic: 'P(stockout) = 0.854',
  },
  {
    item_code: 'Y2',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 2,
    category: 'stockout',
    on_hand_units: 5,
    open_supply_units: 20,
    p_stockout: null,
    lead_time_days: null,
    days_of_cover: null,
    expected_units_short: null,
    money_at_risk: null,
    arithmetic: '',
  },
  {
    item_code: 'Y3',
    site_code: 'S1',
    decision: null,
    item_description: null,
    rank: 3,
    category: 'stockout',
    on_hand_units: 40,
    open_supply_units: 0,
    p_stockout: 0.3,
    lead_time_days: null,
    days_of_cover: 12,
    expected_units_short: 4.6,
    money_at_risk: 55.5,
    arithmetic: 'P(stockout) = 0.3',
  },
];

// --- the expected sections, row by row -----------------------------------
// The inputs' labels are the tab's first row's for every row of the tab.
const DRIFT_LABELS = [
  'Average lead-time demand',
  'Lead-time demand variability (std dev)',
  'Service level the ERP point gives (k)',
  'Recommended safety stock',
  'Money at stake',
];
const EXCESS_LABELS = ['On hand', 'Justified units', 'Months of cover', 'Money tied up'];
const STOCKOUT_LABELS = ['Lead time', 'Days of cover', 'Expected units short', 'Money at risk'];

function inputs(labels, values) {
  return labels.map((label, i) => ({ label, value: values[i] }));
}

const BASIS_CHILDREN = ['h3', 'p.q-why-text', 'dl.q-inputs', 'div.q-basis-lines', 'pre.q-arithmetic'];
const NO_BASIS_CHILDREN = ['h3', 'p.q-why-text', 'dl.q-inputs', 'pre.q-arithmetic'];

const EXPECTED = {
  D1: {
    tiles: [
      { label: 'ERP reorder point', value: '140', accent: false },
      { label: 'Recommended', value: '100', accent: true },
    ],
    reason: 'The ERP reorder point sits 40 units above the recommended point.',
    inputs: inputs(DRIFT_LABELS, ['80', '20', '1.28', '20', '$1,235']),
    basis: ['Built on history', 'On the forecast: reorder point 92 units, safety stock 18 units (\u22128)'],
    arithmetic: 'ROP = 80 + 20 = 100 units <b>check</b>',
    whyChildren: BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'q-service-level', 'queue-draftpo'],
  },
  D3: {
    tiles: [
      { label: 'ERP reorder point', value: '100', accent: false },
      { label: 'Recommended', value: '125', accent: true },
    ],
    reason: 'The ERP reorder point sits 25 units below the recommended point.',
    inputs: inputs(DRIFT_LABELS, ['100', '15', '0.50', '25', '$0']),
    basis: null,
    arithmetic: '',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'queue-draftpo'],
  },
  D2: {
    tiles: [
      { label: 'ERP reorder point', value: 'not set', accent: false },
      { label: 'Recommended', value: '60', accent: true },
    ],
    reason:
      'The ERP has no reorder point yet; demand over the lead time justifies 60 ' +
      'units. It is listed for confirmation rather than ranked: items without a ' +
      'reorder point are often deliberately not stocked, for example made to order.',
    inputs: inputs(DRIFT_LABELS, ['48', '9', '\u2014', '12', '\u2014']),
    basis: ['Built on the forecast', 'On history: reorder point 75 units (+15)'],
    arithmetic: 'ROP = 48 + 12 = 60 units',
    whyChildren: BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'queue-draftpo'],
  },
  X1: {
    tiles: [
      { label: 'On hand', value: '500', accent: false },
      { label: 'Excess units', value: '400', accent: true },
    ],
    reason: 'Stock on hand is 400 units beyond justified cover.',
    inputs: inputs(EXCESS_LABELS, ['500', '100', '6.2', '$1,200']),
    basis: null,
    arithmetic: 'Excess = 500 - 100 = 400 units',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why'],
  },
  X2: {
    tiles: [
      { label: 'On hand', value: '80', accent: false },
      { label: 'Excess units', value: '80', accent: true },
    ],
    reason: 'Dead stock: demand has stopped.',
    inputs: inputs(EXCESS_LABELS, ['80', '0', '\u2014', '$640']),
    basis: null,
    arithmetic: 'Excess = 80 - 0 = 80 units',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why'],
  },
  X3: {
    tiles: [
      { label: 'On hand', value: '30', accent: false },
      { label: 'Excess units', value: '30', accent: true },
    ],
    reason: 'Dead stock: the item has never moved.',
    inputs: inputs(EXCESS_LABELS, ['30', '0', '\u2014', '\u2014']),
    basis: null,
    arithmetic: 'Excess = 30 - 0 = 30 units',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why'],
  },
  Y1: {
    tiles: [
      { label: 'On hand + open supply', value: '10 + 0', accent: false },
      { label: 'Chance of stockout', value: '85%', accent: true },
    ],
    reason: '85% chance of stockout within 14.0 days.',
    inputs: inputs(STOCKOUT_LABELS, ['14.0 days', '3.1', '60', '$700']),
    basis: null,
    arithmetic: 'P(stockout) = 0.854',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'queue-draftpo'],
  },
  Y2: {
    tiles: [
      { label: 'On hand + open supply', value: '5 + 20', accent: false },
      { label: 'Chance of stockout', value: '\u2014', accent: true },
    ],
    reason: 'Stock is likely to run out before open supply lands.',
    inputs: inputs(STOCKOUT_LABELS, ['\u2014', '\u2014', '\u2014', '\u2014']),
    basis: null,
    arithmetic: '',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'queue-draftpo'],
  },
  Y3: {
    tiles: [
      { label: 'On hand + open supply', value: '40 + 0', accent: false },
      { label: 'Chance of stockout', value: '30%', accent: true },
    ],
    reason: '30% chance of stockout.',
    inputs: inputs(STOCKOUT_LABELS, ['\u2014', '12.0', '5', '$56']),
    basis: null,
    arithmetic: 'P(stockout) = 0.3',
    whyChildren: NO_BASIS_CHILDREN,
    parts: ['q-detail-head', 'q-figures', 'q-decision', 'q-why', 'queue-draftpo'],
  },
};

// --- the mock -------------------------------------------------------------
// Every /api/* call the queue (and the shell around it) makes: the three
// lists, the selected row's history (empty until a decision is posted,
// which is answered with the stored decision), no settings, no ERP
// sources, an empty feed status, 404 for the rest. The sign-in routes
// come from bootAs, registered after this catch-all so they answer
// before it.
async function mockQueueApi(page) {
  const histories = { drift: {}, excess: {}, stockout: {} }; // item -> entries, newest first
  const lists = { drift: DRIFT, excess: EXCESS, stockout: STOCKOUT };
  const reads = [];
  const posts = [];
  const kindByDecisionsPath = {
    '/api/drift/decisions': 'drift',
    '/api/excess/decisions': 'excess',
    '/api/stockout/decisions': 'stockout',
  };

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/feed/status') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (path === '/api/settings' || path === '/api/erp-sources') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      return route.fulfill({ status: 200, json: lists[path.slice('/api/'.length)] });
    }
    if (kindByDecisionsPath[path]) {
      const kind = kindByDecisionsPath[path];
      if (request.method() === 'POST') {
        const body = JSON.parse(request.postData() || '{}');
        const entry = {
          item_code: body.item_code,
          site_code: body.site_code,
          decision: body.decision,
          action: body.action || null,
          reason: body.reason || null,
          snooze_until: body.snooze_until || null,
          decided_by: 'planner1',
          decided_at: '2026-12-09T07:00:00Z',
        };
        (histories[kind][body.item_code] =
          histories[kind][body.item_code] || []).unshift(entry);
        posts.push({ kind, body });
        return route.fulfill({ status: 201, json: entry });
      }
      const item = url.searchParams.get('item_code');
      reads.push({ kind, item, site: url.searchParams.get('site_code') });
      return route.fulfill({ status: 200, json: histories[kind][item] || [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return { reads, posts };
}

// The selected row's why section, as the page reads it: the two tiles
// (the second one the accent), the reason, the inputs, the basis lines
// (null while there are none), the arithmetic, the Why block's heading
// and aria-label, the block's children and whether the pane holds a b
// element.
async function sectionFacts(page) {
  return page.evaluate(() => {
    const why = document.querySelector('section.q-why');
    const basis = why ? why.querySelector('.q-basis-lines') : null;
    const arithmetic = why ? why.querySelector('.q-arithmetic') : null;
    return {
      tiles: Array.from(document.querySelectorAll('.q-figures .q-figure-tile')).map((tile) => ({
        label: tile.querySelector('.q-figure-label').textContent,
        value: tile.querySelector('.q-figure-value').textContent,
        accent: tile.querySelector('.q-figure-value').classList.contains('is-accent'),
      })),
      reason: why ? why.querySelector('.q-why-text').textContent : null,
      inputs: why
        ? Array.from(why.querySelectorAll('.q-input')).map((input) => ({
            label: input.querySelector('dt').textContent,
            value: input.querySelector('dd').textContent,
          }))
        : null,
      basis: basis ? Array.from(basis.children).map((line) => line.textContent) : null,
      arithmetic: arithmetic ? arithmetic.textContent : null,
      whyHeading: why ? why.querySelector('h3').textContent : null,
      whyAria: why ? why.getAttribute('aria-label') : null,
      whyChildren: why
        ? Array.from(why.children).map((child) =>
            child.tagName.toLowerCase() + (child.classList.length ? '.' + child.classList[0] : ''),
          )
        : null,
      paneHasB: !!document.querySelector('.q-detail b'),
    };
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

// Select the row and prove its section and the pane's parts.
async function expectRow(page, item, tab) {
  if (tab) {
    await page.click('.q-tab[data-kind="' + tab + '"]');
  } else {
    await page.click('.q-row[data-item="' + item + '"]');
  }
  await expect(page.locator('.q-row[data-item="' + item + '"]')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.locator('.q-detail-title')).toHaveText(item);
  const expected = EXPECTED[item];
  expect(
    await sectionFacts(page),
    item + ' section',
  ).toEqual({
    tiles: expected.tiles,
    reason: expected.reason,
    inputs: expected.inputs,
    basis: expected.basis,
    arithmetic: expected.arithmetic,
    whyHeading: 'Why',
    whyAria: 'Why',
    whyChildren: expected.whyChildren,
    paneHasB: false,
  });
  expect(await detailParts(page), item + ' placement').toEqual(expected.parts);
}

test('issue2023 freeform', async ({ page, context }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });

  await mockQueueApi(page);
  await bootAs(page, '#/queue', 'admin');

  // --- the panels: seven functions in order, click and input false ------
  expect(await page.evaluate(() => Object.keys(window.QueuePanels.figures))).toEqual([
    'attach',
    'render',
    'load',
    'clear',
    'reset',
    'click',
    'input',
  ]);
  expect(await page.evaluate(() => window.QueuePanels.figures.click())).toBe(false);
  expect(await page.evaluate(() => window.QueuePanels.figures.input())).toBe(false);
  expect(await page.evaluate(() => Object.keys(window.QueuePanels.why))).toEqual([
    'attach',
    'render',
    'load',
    'clear',
    'reset',
    'click',
    'input',
  ]);
  expect(await page.evaluate(() => window.QueuePanels.why.click())).toBe(false);
  expect(await page.evaluate(() => window.QueuePanels.why.input())).toBe(false);

  // --- the section, row by row -------------------------------------------
  // D1 is selected first: the first row of the Reorder points list.
  await expect(page.locator('.q-row[data-item="D1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-detail-title')).toHaveText('D1');
  expect(await sectionFacts(page), 'D1 section').toEqual({
    tiles: EXPECTED.D1.tiles,
    reason: EXPECTED.D1.reason,
    inputs: EXPECTED.D1.inputs,
    basis: EXPECTED.D1.basis,
    arithmetic: EXPECTED.D1.arithmetic,
    whyHeading: 'Why',
    whyAria: 'Why',
    whyChildren: EXPECTED.D1.whyChildren,
    paneHasB: false,
  });
  expect(await detailParts(page), 'D1 placement').toEqual(EXPECTED.D1.parts);

  await expectRow(page, 'D3');
  await expectRow(page, 'D2');
  await expectRow(page, 'X1', 'excess');
  await expectRow(page, 'X2');
  await expectRow(page, 'X3');
  await expectRow(page, 'Y1', 'stockout');
  await expectRow(page, 'Y2');
  await expectRow(page, 'Y3');

  // --- a second load leaves the same objects; D1 reads as before --------
  await page.evaluate(() => {
    window.__issue2023FiguresPanel = window.QueuePanels.figures;
    window.__issue2023WhyPanel = window.QueuePanels.why;
  });
  await page.addScriptTag({ url: 'js/queue-why.js' });
  expect(
    await page.evaluate(() => window.QueuePanels.figures === window.__issue2023FiguresPanel),
  ).toBe(true);
  expect(await page.evaluate(() => window.QueuePanels.why === window.__issue2023WhyPanel)).toBe(
    true,
  );
  await expectRow(page, 'D1', 'drift');

  // --- the sources ---------------------------------------------------------
  const appRoot = path.join(__dirname, '..');
  const indexHtml = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const historyAt = indexHtml.indexOf('js/queue-history.js');
  const whyAt = indexHtml.indexOf('js/queue-why.js');
  const queueAt = indexHtml.indexOf('js/queue.js');
  expect(historyAt).toBeGreaterThan(-1);
  expect(whyAt).toBeGreaterThan(-1);
  expect(queueAt).toBeGreaterThan(-1);
  expect(historyAt).toBeLessThan(whyAt);
  expect(whyAt).toBeLessThan(queueAt);

  const queueSource = fs.readFileSync(path.join(appRoot, 'js', 'queue.js'), 'utf8');
  const stripped = queueSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const name of [
    'figureTiles',
    'whyText',
    'inputList',
    'basisLines',
    'factorValue',
    'q-figure-tile',
    'q-why',
    'q-inputs',
    'q-basis',
    'q-arithmetic',
  ]) {
    expect(stripped.includes(name), 'queue.js still names ' + name).toBe(false);
  }
  expect(stripped).toContain(
    "var PANEL_NAMES = ['remedy', 'reorder', 'draftPo', 'history', 'figures', 'why'];",
  );
  const paneParts = [
    "'</header>' +",
    "panelHtml('figures') +",
    "panelHtml('remedy') +",
    "renderDecisionBlock(row, badge) +",
    "panelHtml('why') +",
    "panelHtml('reorder') +",
    "panelHtml('draftPo') +",
  ];
  let previousPart = null;
  let previousAt = -1;
  for (const part of paneParts) {
    const at = stripped.indexOf(part, previousAt + 1);
    expect(at, 'pane part ' + part).toBeGreaterThan(-1);
    if (previousPart !== null) {
      expect(stripped.slice(previousAt + previousPart.length, at).trim()).toBe('');
    }
    previousPart = part;
    previousAt = at;
  }

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- without the module: a second page that aborts the script ----------
  const page2 = await context.newPage();
  const page2Errors = [];
  page2.on('pageerror', (error) => page2Errors.push(error.message));
  await page2.route('**/js/queue-why.js', (route) => route.abort());
  const api2 = await mockQueueApi(page2);
  await bootAs(page2, '#/queue', 'admin');

  // window.QueuePanels.figures and window.QueuePanels.why do not
  // exist; the other four panels do.
  expect(
    await page2.evaluate(() => {
      const panels = window.QueuePanels || {};
      return {
        figures: !!panels.figures,
        why: !!panels.why,
        others: ['remedy', 'reorder', 'draftPo', 'history'].every((name) => !!panels[name]),
      };
    }),
  ).toEqual({ figures: false, why: false, others: true });

  // D1's pane is the head, the Decision block, the service level
  // line and the draft PO section — no tiles, no Why block.
  await expect(page2.locator('.q-row[data-item="D1"]')).toHaveAttribute('aria-current', 'true');
  expect(await page2.locator('.q-figures').count()).toBe(0);
  expect(await page2.locator('section.q-why').count()).toBe(0);
  expect(await detailParts(page2)).toEqual([
    'q-detail-head',
    'q-decision',
    'q-service-level',
    'queue-draftpo',
  ]);

  // Accept posts exactly D1's decision and the badge reads "Accepted".
  await page2.click('#q-accept');
  await expect.poll(() => api2.posts.length).toBe(1);
  expect(api2.posts[0].body).toEqual({
    item_code: 'D1',
    site_code: 'S1',
    decision: 'accepted',
  });
  await expect(page2.locator('.q-row[data-item="D1"] .badge')).toHaveText('Accepted');

  // X1's pane is the head and the Decision block.
  await page2.click('.q-tab[data-kind="excess"]');
  await expect(page2.locator('.q-row[data-item="X1"]')).toHaveAttribute('aria-current', 'true');
  expect(await detailParts(page2)).toEqual(['q-detail-head', 'q-decision']);

  // The page raised no error.
  expect(page2Errors).toEqual([]);
});
