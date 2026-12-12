// Proving spec for AIERP issue #1925 — the Buffers view's "Planned
// adjustments" panel: the "Planned adjustments" section of the
// Buffers screen (#/buffers, app/js/buffers.js) moves out of the
// view into a module of its own, app/js/buffers-adjustments.js,
// which registers itself on window.BuffersPanels under the name
// "adjustments". The view lists its panels by name — PANEL_NAMES,
// with 'adjustments' before 'performance' — and at boot attaches the
// registered panels with one host object; the panels' sections come,
// in that order, right after the suggested buffers, each panel's
// load() going out right after the suggested buffers' read, and a
// panel with controls listening for their events on the view's root
// element itself. The panel carries the section's state, its three
// reads and its saves, and the view works without a panel whose
// script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the plan — two buffers,
// ITEM-A at WHOLESALE in the red zone with an adjustment factor of
// 1, and ITEM-B at WH with an adjustment factor of 1.5, the zones
// sizing both; the suggested buffers — CAND-X at MAIN; the planned
// adjustments — a store the mock keeps, at first one row, id 1, for
// every buffer, a factor of 1.5 from 2026-11-01 to 2026-11-30, with
// no note (the list read answers the rows as a bare list, and the
// test can swap it for a 500; a POST stores its body as id 2 and
// answers 201 with the stored row, and a DELETE removes the row and
// answers 204); the proposals — one line, ITEM-A at WHOLESALE from
// 2026-12-01 to 2026-12-31, a factor of 1.2 against a forecast of 12
// a day and an ADU of 10 a day, with no existing factor; the record
// — 3 saved, 2 with a proposal, 1 taken, 1 below and 0 above; and
// the performance — one row, ITEM-A at WHOLESALE. A 404 for
// everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, and every page error is
// recorded.
//
// Proves:
//   * with the panel: window.BuffersPanels.adjustments is registered
//     with the four functions attach, render, load and reset; once
//     the plan's table shows, the section's heading reads "Planned
//     adjustments", and in the scrolling body the suggested buffers,
//     the planned adjustments and the performance sections come one
//     after another, in that order; one adjustments read, one
//     proposals read and one record read have gone out; the stored
//     line reads "All buffers", "2026-11-01 – 2026-11-30" and
//     "×1.5"; the proposal line reads "ITEM-A / WHOLESALE",
//     "2026-12-01 – 2026-12-31", "×1.2" and "forecast 12.0/day
//     against 10.0/day"; the record line reads "Saved at the
//     proposal: 1 of 2 adjustments saved where a factor was proposed
//     (1 below it, 0 above it)"; ITEM-B's plan row shows the "×1.5"
//     badge;
//   * the proposal's Use types it into the add form — item ITEM-A,
//     site WHOLESALE, start 2026-12-01, end 2026-12-31, factor
//     "1.2" and the note "Proposed from the forecast: 12.0/day
//     against 10.0/day" — and nothing is posted;
//   * "Add adjustment" posts the six fields once, with the factor as
//     the number 1.2; the plan read and the section's three reads go
//     out again, and the section lists two lines;
//   * Delete on the first line asks "Delete this adjustment?"; its
//     confirm sends one DELETE, for id 1; the adjustments are read
//     again, and the one line left reads "ITEM-A / WHOLESALE";
//   * with the adjustments read failing, Refresh shows "Couldn't
//     load the planned adjustments: Adjustments could not be
//     loaded." in the section, and the plan's table still shows;
//   * window.Buffers.reset() clears the section to its heading — no
//     line, no error, no empty note, no record line and no form;
//     window.Buffers.activate(), with the read answering again,
//     reads the adjustments once more, and the section shows its one
//     line; the page raises no error;
//   * without the panel: a second page aborts its request for
//     js/buffers-adjustments.js — the plan's table shows, with
//     ITEM-B's "×1.5" badge, and the performance section shows;
//     there is no planned adjustments section and no
//     window.BuffersPanels.adjustments, and in the scrolling body
//     the performance section comes right after the suggested
//     buffers; Refresh reads the plan again, no adjustments,
//     proposals or record read goes out, and the page raises no
//     error;
//   * the view's source, read from disk, declares none of the 25
//     functions the panel module takes over, no longer names the
//     section's ten constants or its three sequences, no longer
//     reads the section's eight state fields, and its PANEL_NAMES
//     names 'adjustments' before 'performance' (other names around
//     them are allowed, for later panels).
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1925 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass boots two full pages; give slow CI runners room
// without weakening the assertions.
test.setTimeout(90000);

// The plan's two buffers, in the answer's order: ITEM-A at
// WHOLESALE in the red zone, its adjustment factor 1 (no badge), and
// ITEM-B at WH over the top of green, its adjustment factor 1.5.
const PLAN_ROWS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    red: 10,
    yellow: 20,
    green: 30,
    top_of_red: 10,
    top_of_yellow: 30,
    top_of_green: 60,
    net_flow: 5,
    planning_zone: 'red',
    order_signal: false,
    suggested_order_units: null,
    on_hand: 4,
    on_hand_status: 'low',
    planning_priority_pct: 8.3,
    adjustment_factor: 1,
  },
  {
    item_code: 'ITEM-B',
    site_code: 'WH',
    red: 5,
    yellow: 10,
    green: 15,
    top_of_red: 5,
    top_of_yellow: 15,
    top_of_green: 30,
    net_flow: 35,
    planning_zone: 'over',
    order_signal: false,
    suggested_order_units: null,
    on_hand: 35,
    on_hand_status: 'ok',
    planning_priority_pct: 116.7,
    adjustment_factor: 1.5,
  },
];

// The zones: the two plan buffers, both sized.
const ZONES = {
  rows: [
    {
      item_code: 'ITEM-A',
      site_code: 'WHOLESALE',
      status: 'ok',
      red: 10,
      yellow: 20,
      green: 30,
      top_of_red: 10,
      top_of_yellow: 30,
      top_of_green: 60,
    },
    {
      item_code: 'ITEM-B',
      site_code: 'WH',
      status: 'ok',
      red: 5,
      yellow: 10,
      green: 15,
      top_of_red: 5,
      top_of_yellow: 15,
      top_of_green: 30,
    },
  ],
};

// The suggested buffers: one row, CAND-X at MAIN.
const CANDIDATES = {
  rows: [
    {
      item_code: 'CAND-X',
      site_code: 'MAIN',
      abc_class: 'A',
      annual_value: 18500,
      dlt_days: 21,
      reason: 'A item with a lead time of a week or more',
    },
  ],
};

// The planned adjustments the mock stores: at first one row, id 1,
// for every buffer, a factor of 1.5 from 2026-11-01 to 2026-11-30,
// with no note (the list read answers the rows as a bare list).
const FIRST_ADJUSTMENT = {
  id: 1,
  item_code: null,
  site_code: null,
  start_on: '2026-11-01',
  end_on: '2026-11-30',
  factor: 1.5,
  note: null,
};

// The one proposal: ITEM-A at WHOLESALE from 2026-12-01 to
// 2026-12-31, a factor of 1.2 against a forecast of 12 a day and an
// ADU of 10 a day, with no existing factor.
const PROPOSALS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    start_on: '2026-12-01',
    end_on: '2026-12-31',
    factor: 1.2,
    forecast_daily: 12,
    adu_base: 10,
    existing_factor: null,
  },
];

// The record: 3 saved, 2 with a proposal, 1 taken, 1 below and 0
// above.
const RECORD = { saved: 3, with_proposal: 2, taken: 1, below: 1, above: 0 };

// The one performance row: ITEM-A at WHOLESALE over 90 observed
// days, 40% in red, 30% in yellow, 20% in green, 10% over, 5.0%
// stocked out.
const PERFORMANCE_ROW = {
  item_code: 'ITEM-A',
  site_code: 'WHOLESALE',
  days_observed: 90,
  red_pct: 40,
  yellow_pct: 30,
  green_pct: 20,
  over_pct: 10,
  stocked_out_pct: 5.0,
};

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// The adjustments answer is a store the mock keeps: at first the one
// row, a POST storing its body as id 2 and answering 201 with the
// stored row, a DELETE removing the row and answering 204; the list
// read answers the rows as a bare list, and can be swapped for a
// 500. Records the read counts and the saves, so the spec can
// inspect them.
async function mockBuffersApi(page) {
  const api = {
    planGets: 0,
    zoneGets: 0,
    candidateGets: 0,
    adjustmentGets: 0,
    proposalGets: 0,
    recordGets: 0,
    perfGets: 0,
    posts: [],
    deletes: [],
    adjustments: [Object.assign({}, FIRST_ADJUSTMENT)],
    adjustMode: 'rows', // 'rows' | 'error'
  };

  const deepCopy = (value) => JSON.parse(JSON.stringify(value));

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'GET') {
      if (pathname === '/api/ddmrp/plan') {
        api.planGets += 1;
        return route.fulfill({ status: 200, json: { rows: deepCopy(PLAN_ROWS) } });
      }
      if (pathname === '/api/ddmrp/zones') {
        api.zoneGets += 1;
        return route.fulfill({ status: 200, json: deepCopy(ZONES) });
      }
      if (pathname === '/api/ddmrp/candidates') {
        api.candidateGets += 1;
        return route.fulfill({
          status: 200,
          json: { rows: deepCopy(CANDIDATES.rows) },
        });
      }
      if (pathname === '/api/ddmrp/adjustments') {
        api.adjustmentGets += 1;
        if (api.adjustMode === 'error') {
          return route.fulfill({
            status: 500,
            json: { detail: 'Adjustments could not be loaded' },
          });
        }
        return route.fulfill({ status: 200, json: deepCopy(api.adjustments) });
      }
      if (pathname === '/api/ddmrp/adjustments/proposals') {
        api.proposalGets += 1;
        return route.fulfill({
          status: 200,
          json: { proposals: deepCopy(PROPOSALS) },
        });
      }
      if (pathname === '/api/ddmrp/adjustments/record') {
        api.recordGets += 1;
        return route.fulfill({ status: 200, json: Object.assign({}, RECORD) });
      }
      if (pathname === '/api/ddmrp/performance') {
        api.perfGets += 1;
        return route.fulfill({
          status: 200,
          json: { rows: [deepCopy(PERFORMANCE_ROW)] },
        });
      }
    }
    if (method === 'POST' && pathname === '/api/ddmrp/adjustments') {
      const body = request.postDataJSON();
      api.posts.push(body);
      const stored = Object.assign({ id: 2 }, body);
      api.adjustments.push(stored);
      return route.fulfill({ status: 201, json: Object.assign({}, stored) });
    }
    const deleted = /^\/api\/ddmrp\/adjustments\/([^/]+)$/.exec(pathname);
    if (method === 'DELETE' && deleted) {
      const id = Number(deleted[1]);
      api.deletes.push(deleted[1]);
      const kept = api.adjustments.filter((row) => row.id !== id);
      if (kept.length === api.adjustments.length) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      api.adjustments = kept;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

// The scrolling body's sections, by testid, in the body's order.
const scrollSectionOrder = (page) =>
  page.evaluate(() => {
    const scroll = document.querySelector('#buffers-root .bf-scroll');
    if (!scroll) {
      return null;
    }
    return Array.from(scroll.children)
      .filter((el) => el.tagName === 'SECTION')
      .map((el) => el.getAttribute('data-testid'));
  });

test('issue1925 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockBuffersApi(page);
  await bootAs(page, '/#/buffers', 'admin');

  // --- With the panel ---------------------------------------------------

  // The panel registered itself as window.BuffersPanels.adjustments,
  // with the four functions the view attaches through.
  const registered = await page.evaluate(() => {
    const panel = window.BuffersPanels && window.BuffersPanels.adjustments;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset'].map(
      (name) => typeof panel[name] === 'function',
    );
  });
  expect(registered).toEqual([true, true, true, true]);

  const planTable = page.locator('[data-testid="buffers-table"]');
  const section = page.locator('[data-testid="buffers-adjustments"]');
  const storedLines = section
    .locator('> ul.bf-adjust-list')
    .first()
    .locator('li.bf-adjust-line');

  // Once the plan's table shows ...
  await expect(planTable).toBeVisible();
  // ... the section's heading reads "Planned adjustments".
  await expect(section.locator('h2')).toHaveText('Planned adjustments');

  // In the scrolling body, the suggested buffers, the planned
  // adjustments and the performance sections come one after another,
  // in that order (other sections may sit around them).
  const sectionOrder = await scrollSectionOrder(page);
  expect(sectionOrder).not.toBeNull();
  const atCandidates = sectionOrder.indexOf('buffers-candidates');
  expect(atCandidates).toBeGreaterThan(-1);
  expect(sectionOrder.slice(atCandidates, atCandidates + 3)).toEqual([
    'buffers-candidates',
    'buffers-adjustments',
    'buffers-performance',
  ]);

  // One adjustments read, one proposals read and one record read have
  // gone out.
  await expect.poll(() => api.adjustmentGets).toBe(1);
  await expect.poll(() => api.proposalGets).toBe(1);
  await expect.poll(() => api.recordGets).toBe(1);

  // The stored line reads "All buffers", "2026-11-01 – 2026-11-30"
  // and "×1.5".
  await expect(storedLines).toHaveCount(1);
  await expect(storedLines.first().locator('.bf-pair')).toHaveText('All buffers');
  await expect(storedLines.first().locator('.bf-adjust-window')).toHaveText(
    '2026-11-01 \u2013 2026-11-30',
  );
  await expect(storedLines.first().locator('.bf-adjust-factor')).toHaveText(
    '\u00d71.5',
  );

  // The proposal line reads "ITEM-A / WHOLESALE",
  // "2026-12-01 – 2026-12-31", "×1.2" and "forecast 12.0/day against
  // 10.0/day".
  const proposalLine = section.locator('[data-testid="buffers-adjust-proposal"]');
  await expect(proposalLine).toHaveCount(1);
  await expect(proposalLine.locator('.bf-pair')).toHaveText('ITEM-A / WHOLESALE');
  await expect(proposalLine.locator('.bf-adjust-window')).toHaveText(
    '2026-12-01 \u2013 2026-12-31',
  );
  await expect(proposalLine.locator('.bf-adjust-factor')).toHaveText('\u00d71.2');
  await expect(proposalLine.locator('.bf-adjust-note')).toHaveText(
    'forecast 12.0/day against 10.0/day',
  );

  // The record line reads "Saved at the proposal: 1 of 2 adjustments
  // saved where a factor was proposed (1 below it, 0 above it)".
  await expect(section.locator('[data-testid="buffers-adjust-record"]')).toHaveText(
    'Saved at the proposal: 1 of 2 adjustments saved where a factor was proposed (1 below it, 0 above it)',
  );

  // ITEM-B's plan row shows the "×1.5" badge.
  const itemBRow = planTable.locator('tr').filter({ hasText: 'ITEM-B' });
  await expect(itemBRow.locator('[data-testid="buffers-adjust-badge"]')).toHaveText(
    '\u00d71.5',
  );

  // Use types the proposal into the add form, and posts nothing.
  await proposalLine.locator('[data-testid="buffers-adjust-use"]').click();
  const form = section.locator('[data-testid="buffers-adjust-add"]');
  await expect(form.locator('input[name="item_code"]')).toHaveValue('ITEM-A');
  await expect(form.locator('input[name="site_code"]')).toHaveValue('WHOLESALE');
  await expect(form.locator('input[name="start_on"]')).toHaveValue('2026-12-01');
  await expect(form.locator('input[name="end_on"]')).toHaveValue('2026-12-31');
  await expect(form.locator('input[name="factor"]')).toHaveValue('1.2');
  await expect(form.locator('input[name="note"]')).toHaveValue(
    'Proposed from the forecast: 12.0/day against 10.0/day',
  );
  expect(api.posts).toEqual([]);

  // "Add adjustment" posts the six fields once, with the factor as
  // the number 1.2 ...
  await form.locator('[data-testid="buffers-adjust-submit"]').click();
  await expect.poll(() => api.posts).toHaveLength(1);
  expect(api.posts[0]).toEqual({
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    start_on: '2026-12-01',
    end_on: '2026-12-31',
    factor: 1.2,
    note: 'Proposed from the forecast: 12.0/day against 10.0/day',
  });
  // ... the plan read and the section's three reads go out again, and
  // the section lists two lines.
  await expect.poll(() => api.planGets).toBe(2);
  await expect.poll(() => api.adjustmentGets).toBe(2);
  await expect.poll(() => api.proposalGets).toBe(2);
  await expect.poll(() => api.recordGets).toBe(2);
  await expect(storedLines).toHaveCount(2);

  // Delete on the first line asks "Delete this adjustment?".
  await storedLines.first().locator('[data-testid="buffers-adjust-delete"]').click();
  await expect(section.locator('.bf-confirm-msg')).toHaveText(
    'Delete this adjustment?',
  );
  // Its confirm sends one DELETE, for id 1; the adjustments are read
  // again, and the one line left reads "ITEM-A / WHOLESALE".
  await section.locator('[data-testid="buffers-adjust-delete-confirm"]').click();
  await expect.poll(() => api.deletes).toEqual(['1']);
  await expect.poll(() => api.adjustmentGets).toBe(3);
  await expect(storedLines).toHaveCount(1);
  await expect(storedLines.first().locator('.bf-pair')).toHaveText(
    'ITEM-A / WHOLESALE',
  );

  // With the adjustments read failing, Refresh shows the load error
  // in the section, and the plan's table still shows.
  api.adjustMode = 'error';
  await page.click('[data-testid="buffers-refresh"]');
  await expect(section.locator('[data-testid="buffers-adjustments-error"] .bf-section-msg')).toHaveText(
    'Couldn\u2019t load the planned adjustments: Adjustments could not be loaded.',
  );
  await expect(planTable).toBeVisible();

  // window.Buffers.reset() clears the section to its heading: no
  // line, no error, no empty note, no record line and no form.
  await page.evaluate(() => {
    window.Buffers.reset();
  });
  await expect(section.locator('h2')).toHaveText('Planned adjustments');
  await expect(storedLines).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-adjustments-error"]')).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-adjustments-empty"]')).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-adjust-record"]')).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-adjust-add"]')).toHaveCount(0);

  // window.Buffers.activate(), with the read answering again, reads
  // the adjustments once more, and the section shows its one line.
  api.adjustMode = 'rows';
  await page.evaluate(() => {
    window.Buffers.activate();
  });
  await expect.poll(() => api.adjustmentGets).toBe(5);
  await expect(storedLines).toHaveCount(1);

  // The page raises no error.
  expect(pageErrors).toEqual([]);

  // --- Without the panel ------------------------------------------------

  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/buffers-adjustments.js', (route) => route.abort());
  const bareApi = await mockBuffersApi(bare);
  await bootAs(bare, '/#/buffers', 'admin');

  // The plan's table shows, with ITEM-B's "×1.5" badge ...
  await expect(bare.locator('[data-testid="buffers-table"]')).toBeVisible();
  await expect(
    bare
      .locator('[data-testid="buffers-table"] tr')
      .filter({ hasText: 'ITEM-B' })
      .locator('[data-testid="buffers-adjust-badge"]'),
  ).toHaveText('\u00d71.5');
  // ... and the performance section shows.
  await expect(bare.locator('[data-testid="buffers-performance"]')).toBeVisible();

  // There is no planned adjustments section ...
  await expect(bare.locator('[data-testid="buffers-adjustments"]')).toHaveCount(0);
  // ... and no window.BuffersPanels.adjustments.
  const bareHasPanel = await bare.evaluate(
    () => Boolean(window.BuffersPanels && window.BuffersPanels.adjustments),
  );
  expect(bareHasPanel).toBe(false);

  // In the scrolling body, the performance section comes right after
  // the suggested buffers.
  const bareOrder = await scrollSectionOrder(bare);
  expect(bareOrder).not.toBeNull();
  const bareAtCandidates = bareOrder.indexOf('buffers-candidates');
  expect(bareAtCandidates).toBeGreaterThan(-1);
  expect(bareOrder[bareAtCandidates + 1]).toBe('buffers-performance');

  // Refresh reads the plan again; no adjustments, proposals or record
  // read goes out, and the page raises no error.
  await bare.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => bareApi.planGets).toBe(2);
  expect(bareApi.adjustmentGets).toBe(0);
  expect(bareApi.proposalGets).toBe(0);
  expect(bareApi.recordGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- The view's source ------------------------------------------------

  // The view on disk declares none of the 25 functions the panel
  // module takes over, freshAdjustDraft among them ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'buffers.js'), 'utf8');
  const movedFunctions = [
    'adjustmentRows',
    'adjustmentById',
    'loadAdjustments',
    'loadProposals',
    'loadRecord',
    'usableRecord',
    'doAddAdjustment',
    'openAdjustDeleteConfirm',
    'cancelAdjustDeleteConfirm',
    'doDeleteAdjustment',
    'readAdjustDraft',
    'useProposalAdjustment',
    'isUsableProposal',
    'usableProposals',
    'proposalsBlockHtml',
    'proposalLineHtml',
    'existingFactorSpanHtml',
    'proposalUseButtonHtml',
    'recordLineHtml',
    'adjustmentsSectionHtml',
    'adjustmentLineHtml',
    'windowDate',
    'adjustDeleteControlsHtml',
    'adjustFormHtml',
    'freshAdjustDraft',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(
      false,
    );
  }
  // ... it no longer names the ten constants or the three sequences
  // the panel carries ...
  for (const name of [
    'ADJUSTMENTS_PATH',
    'PROPOSALS_PATH',
    'RECORD_PATH',
    'ADJUSTMENTS_TITLE',
    'PROPOSALS_LEAD',
    'ADJUSTMENTS_EMPTY',
    'ADJUSTMENTS_LOAD_ERROR',
    'ALL_BUFFERS_SCOPE',
    'DELETE_ADJUSTMENT_QUESTION',
    'EN_DASH',
    'adjustmentsSeq',
    'proposalsSeq',
    'recordSeq',
  ]) {
    expect(viewSource.includes(name), name).toBe(false);
  }
  // ... and it no longer reads the section's eight state fields.
  for (const field of [
    'state.adjustments',
    'state.adjustDraft',
    'state.adjustSaving',
    'state.adjustError',
    'state.confirmAdjustDelete',
    'state.adjustDeleteError',
    'state.proposals',
    'state.record',
  ]) {
    expect(viewSource.includes(field), field).toBe(false);
  }
  // Its PANEL_NAMES names 'adjustments' before 'performance'; other
  // names may sit around them, for later panels.
  const panelNames = /var PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(panelNames).not.toBeNull();
  const adjustmentsAt = panelNames[1].indexOf("'adjustments'");
  const performanceAt = panelNames[1].indexOf("'performance'");
  expect(adjustmentsAt).toBeGreaterThan(-1);
  expect(performanceAt).toBeGreaterThan(adjustmentsAt);
});
