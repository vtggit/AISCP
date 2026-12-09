// Proving spec for AIERP issue #1932 — the "Release to ERP" panel
// ([data-testid="aggregate-release"]) of the Aggregate planning
// screen (#/aggregate) moves out of the view (app/js/aggregate.js)
// into a module of its own, app/js/aggregate-release.js, which
// registers on window.AggregatePanels under 'release' as an object
// with the six functions attach, render, load, reset, activate and
// planChanged. At boot the view attaches it with one host object —
// the view's root element as rootEl, and the view's state and
// render — the panel listens on the root for the month select's
// change and the four release buttons' clicks, the view calls its
// activate() where it sent its own role read and its planChanged()
// where it cleared the panel's state, and PANEL_NAMES is now
// ['spend', 'release'].
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): one projection (one site,
// one month, with the planned fields), a spend with 2026-11 over
// its budget by 200 (so the What to defer block shows), the
// deferrals covering 2026-11, one saved scenario ("Peak +20%"), the
// release (each request's body recorded, the next one holdable) —
// the preview answers two groups (WHOLESALE / CONPERIPH would be
// created, 2 lines, "513.50"; RETAIL / FOODWESTER already in the
// ERP as PO000777, 1 line, "80.00"), one unreleasable item and
// "593.50" in total, and a "confirm": true request answers the same
// with the first group created as PO003100 — and a 404 for
// everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/aggregate at 1440x900;
// every page error is recorded, and every GET /api/auth/me (the
// role read) is counted, whichever route answers it.
//
// Proves:
//   * with the panel, as an admin: window.AggregatePanels.release
//     is registered with the six functions; in As is the grid, the
//     spend block and the What to defer block show and the panel
//     does not, and in With planned orders the panel's heading
//     reads "Release to ERP" with the spend block, the What to
//     defer block, the panel and the site grid standing in that
//     order; the month select offers the current month and the next
//     two, holding the current month; a preview POSTs
//     {"month": <month>} and renders the summary "2 purchase
//     orders, $594 in total", the two rows, the unreleasable note
//     and "Release 1 purchase order to the ERP"; the confirm flow
//     (the month select disabled and nothing sent until Confirm,
//     which POSTs {"month": <month>, "confirm": true} and reads
//     "Created PO003100", the button gone); a month change clears
//     the answer with no request; a plan switch clears the answer
//     and keeps the month; a held preview survives the plan
//     round-trip as stale; a saved scenario shows the baseline-only
//     note with no controls, and Baseline brings them back holding
//     the next month with no answer; window.Aggregate.activate()
//     sends one role read; with a preview held,
//     window.Aggregate.reset() hides the panel and the held answer
//     stays stale, window.Aggregate.activate() sends one more role
//     read, and the panel comes back with the current month, no
//     answer and no loading line, and a new preview shows the
//     summary and the release button; the page raises no error;
//   * as a non-admin (role 'user'): in With planned orders a
//     preview shows the summary and "Only an admin can release.",
//     with no release button, and the page raises no error;
//   * without the panel: a page that aborts js/aggregate-release.js
//     shows the spend block and the site grid, has the spend panel
//     but no release panel on window.AggregatePanels, and in With
//     planned orders the plan note, the What to defer block and the
//     site grid show with the release panel absent;
//     window.Aggregate.activate() reads the projection again and
//     sends no role read, no release request goes out, and the page
//     raises no error;
//   * the view's source on disk declares none of the 13 functions
//     the module takes over, declares none of RELEASE_PATH,
//     ME_PATH, releaseSeq, releaseAdmin or releaseMeSeq, sets none
//     of the panel's five state fields, and names 'spend' before
//     'release' in PANEL_NAMES.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1932 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass boots three pages and holds release requests
// mid-flight; give slow CI runners room without weakening the
// assertions.
test.setTimeout(90000);

// The YYYY-MM of the current month shifted by ``offset`` months —
// the same rule the panel's month options use.
function monthLabel(offset) {
  const now = new Date();
  const index = now.getFullYear() * 12 + now.getMonth() + offset;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

// The projection answer: one site, one month — the grid only has to
// keep rendering while the panel is under test, and it carries the
// planned fields the "With planned orders" view reads.
const PROJECTION = [
  {
    group: { dimension: 'site', code: 'S1' },
    buckets: [
      {
        month: '2026-10',
        projected_demand_units: 100,
        projected_supply_units: 0,
        projected_on_hand_units: 400,
        projected_shortfall: false,
        projected_demand_value: 500,
        projected_supply_value: 0,
        planned_receipts_units: 100,
        planned_receipts_value: 500,
        planned_on_hand_units: 400,
        planned_shortfall: false,
      },
    ],
    item_sites_without_unit_cost: 0,
  },
];

// The spend answer: 2026-11 over its budget of 6,000 by 200
// (remaining -200), so the What to defer block shows.
const SPEND_PAYLOAD = {
  months: [
    {
      month: '2026-10',
      committed_spend: 1200,
      planned_spend: 2300,
      total_spend: 3500,
      budget: 5000,
      remaining: 1500,
      over_budget: false,
    },
    {
      month: '2026-11',
      committed_spend: 200,
      planned_spend: 6000,
      total_spend: 6200,
      budget: 6000,
      remaining: -200,
      over_budget: true,
    },
    {
      month: '2026-12',
      committed_spend: 0,
      planned_spend: 800,
      total_spend: 800,
      budget: null,
      remaining: null,
      over_budget: false,
    },
  ],
  item_sites_without_unit_cost: 0,
};

// The deferrals answer: the one over-budget month, 2026-11, over by
// 200, 1,250 suggested and nothing uncovered.
const DEFERRALS_PAYLOAD = {
  months: [
    {
      month: '2026-11',
      overrun: 200,
      suggested_value: 1250,
      uncovered: 0,
      next_month_over_after: true,
      next_month: '2026-12',
      candidates: [
        {
          item_code: 'ITEM-A',
          site_code: 'S1',
          quantity: 1200,
          value: 1250,
          cover_days_if_deferred: 23.9,
          suggested: true,
          would_stock_out: false,
        },
        {
          item_code: 'ITEM-B',
          site_code: 'S1',
          quantity: 300,
          value: 400,
          cover_days_if_deferred: 8.1,
          suggested: false,
          would_stock_out: true,
        },
      ],
    },
  ],
};

// The one saved scenario the Scenario control offers besides
// Baseline.
const SCENARIOS = [
  {
    id: 'sc-peak',
    name: 'Peak +20%',
    service_level: 0.98,
    demand_multiplier: 1.2,
    lead_time_multiplier: null,
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
  },
];

// The release answer: two groups — would_create (WHOLESALE /
// CONPERIPH, 2 lines, "513.50") and exists (RETAIL / FOODWESTER,
// 1 line, "80.00", PO000777) — one unreleasable item and
// total_value "593.50".
function releasePayload() {
  const month = monthLabel(0);
  return {
    month,
    acumatica_available: true,
    total_value: '593.50',
    groups: [
      {
        site_code: '154',
        supplier_code: 'CONPERIPH',
        origin: `AIERP plan ${month} site 154 vendor CONPERIPH`,
        lines: [
          { item_code: 'AACOMPUT01', quantity: 1, unit_cost: '283.50', value: '283.50' },
          { item_code: 'CONMITT', quantity: 1, unit_cost: '230.00', value: '230.00' },
        ],
        value: '513.50',
        outcome: 'would_create',
        warehouse_code: 'WHOLESALE',
        vendor_code: 'CONPERIPH',
        order_nbr: null,
        error: null,
      },
      {
        site_code: '159',
        supplier_code: 'FOODWESTER',
        origin: `AIERP plan ${month} site 159 vendor FOODWESTER`,
        lines: [{ item_code: 'GLASSBOTT', quantity: 1, unit_cost: '80.00', value: '80.00' }],
        value: '80.00',
        outcome: 'exists',
        warehouse_code: 'RETAIL',
        vendor_code: 'FOODWESTER',
        order_nbr: 'PO000777',
        error: null,
      },
    ],
    unreleasable: [
      { item_code: 'GLASSJAR', site_code: '154', reason: 'no supplier in purchase history' },
    ],
  };
}

// The confirm's answer: the same, with the first group created as
// PO003100.
function releasePayloadConfirmed() {
  const payload = releasePayload();
  payload.groups[0].outcome = 'created';
  payload.groups[0].order_nbr = 'PO003100';
  return payload;
}

// Mock every /api/* call the app makes: the projection, the spend,
// the deferrals, the saved scenarios, and the release — each
// request's body recorded in ctrl.releasePosts, and the next one
// held (ctrl.holdRelease) until the test answers it. The caller
// registers this before bootAs's auth routes.
async function mockAggregateApi(page) {
  const ctrl = {
    projectionGets: [],
    spendGets: [],
    deferralGets: [],
    releasePosts: [],
    holdRelease: false,
    heldRelease: null,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    if (pathName === '/api/aggregate/projection' && request.method() === 'GET') {
      ctrl.projectionGets.push(url.search);
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(PROJECTION)) });
    }
    if (pathName === '/api/aggregate/spend' && request.method() === 'GET') {
      ctrl.spendGets.push(url.search);
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SPEND_PAYLOAD)) });
    }
    if (pathName === '/api/aggregate/deferrals' && request.method() === 'GET') {
      ctrl.deferralGets.push(url.search);
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DEFERRALS_PAYLOAD)) });
    }
    if (pathName === '/api/scenarios' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SCENARIOS)) });
    }
    if (pathName === '/api/aggregate/release' && request.method() === 'POST') {
      let body = null;
      try {
        body = request.postData() ? JSON.parse(request.postData()) : null;
      } catch (error) {
        body = null;
      }
      ctrl.releasePosts.push(body);
      if (ctrl.holdRelease) {
        ctrl.holdRelease = false;
        ctrl.heldRelease = { route, body }; // held until the test answers it
        return;
      }
      const payload = body && body.confirm === true ? releasePayloadConfirmed() : releasePayload();
      return route.fulfill({ status: 200, json: payload });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

// Answer a held release request, the same way the handler would:
// the confirmed answer for a "confirm": true body, the preview
// otherwise.
function releaseHeld(ctrl) {
  if (!ctrl.heldRelease) {
    return;
  }
  const held = ctrl.heldRelease;
  ctrl.heldRelease = null;
  const payload =
    held.body && held.body.confirm === true ? releasePayloadConfirmed() : releasePayload();
  held.route.fulfill({ status: 200, json: payload });
}

// Every GET /api/auth/me (the role read), whichever route answers
// it, counted on this page.
function countRoleReads(page) {
  const counter = { count: 0 };
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/auth/me' && request.method() === 'GET') {
      counter.count += 1;
    }
  });
  return counter;
}

test('issue1932 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const meCounter = countRoleReads(page);

  const months = [monthLabel(0), monthLabel(1), monthLabel(2)];
  const currentMonth = months[0];

  const grid = page.locator('[data-testid="aggregate-grid"]');
  const spend = page.locator('[data-testid="aggregate-spend"]');
  const deferrals = page.locator('[data-testid="aggregate-deferrals"]');
  const planNote = page.locator('[data-testid="aggregate-plan-note"]');
  const planToggle = page.locator('[data-testid="aggregate-plan-toggle"]');
  const scenarioSelect = page.locator('[data-testid="aggregate-scenario"]');
  const release = page.locator('[data-testid="aggregate-release"]');
  const releaseTitle = release.locator('.ag-release-title');
  const releaseMonth = page.locator('[data-testid="aggregate-release-month"]');
  const releasePreview = page.locator('[data-testid="aggregate-release-preview"]');
  const releaseSummary = release.locator('[data-testid="aggregate-release-summary"]');
  const releaseRows = release.locator('[data-testid="aggregate-release-table"] tbody tr');
  const releaseUnreleasable = release.locator('[data-testid="aggregate-release-unreleasable"]');
  const releaseConfirm = release.locator('[data-testid="aggregate-release-confirm"]');
  const releaseConfirmYes = release.locator('[data-testid="aggregate-release-confirm-yes"]');
  const releaseConfirmNo = release.locator('[data-testid="aggregate-release-confirm-no"]');
  const releaseLoading = release.locator('[data-testid="aggregate-release-loading"]');
  const releaseAdminNote = release.locator('[data-testid="aggregate-release-admin-note"]');
  const releaseBaselineNote = release.locator('[data-testid="aggregate-release-baseline-note"]');

  // --- With the panel, as an admin -----------------------------------
  const ctrl = await mockAggregateApi(page);
  await bootAs(page, '/#/aggregate', 'admin');

  // The module registered itself on window.AggregatePanels with the
  // six functions the view calls through.
  const registered = await page.evaluate(() => {
    const panel = window.AggregatePanels && window.AggregatePanels.release;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'load', 'reset', 'activate', 'planChanged'].map(
      (name) => typeof panel[name] === 'function',
    );
  });
  expect(registered).toEqual([true, true, true, true, true, true]);

  // As is: the site grid, the spend block and the What to defer
  // block show, and the planned view's panel does not.
  await expect(grid).toBeVisible();
  await expect(spend).toBeVisible();
  await expect(deferrals).toBeVisible();
  await expect(release).toHaveCount(0);

  // With planned orders: the panel's heading reads "Release to
  // ERP", and the spend block, the What to defer block, the panel
  // and the site grid stand in that order (other elements may sit
  // around them).
  await planToggle.selectOption('planned');
  await expect(releaseTitle).toHaveText('Release to ERP');
  const order = await page.evaluate(() => {
    const root = document.querySelector('#aggregate-root');
    if (!root) {
      return null;
    }
    const ids = Array.from(root.children).map((el) => {
      const own = el.getAttribute('data-testid');
      if (own) {
        return own;
      }
      const inner = el.querySelector('[data-testid="aggregate-grid"]');
      return inner ? 'aggregate-grid' : null;
    });
    const index = (id) => ids.indexOf(id);
    return {
      spend: index('aggregate-spend'),
      deferrals: index('aggregate-deferrals'),
      release: index('aggregate-release'),
      grid: index('aggregate-grid'),
    };
  });
  expect(order).not.toBeNull();
  expect(order.spend).toBeGreaterThanOrEqual(0);
  expect(order.deferrals).toBeGreaterThan(order.spend);
  expect(order.release).toBeGreaterThan(order.deferrals);
  expect(order.grid).toBeGreaterThan(order.release);

  // The month select offers the current month and the next two, as
  // YYYY-MM, holding the current month.
  await expect(releaseMonth.locator('option')).toHaveText(months);
  await expect(releaseMonth).toHaveValue(currentMonth);

  // --- Preview -------------------------------------------------------
  await releasePreview.click();
  // The POST is recorded when it reaches the mocked route, which can be
  // a moment after the click returns.
  await expect.poll(() => ctrl.releasePosts).toEqual([{ month: currentMonth }]);
  await expect(releaseSummary).toHaveText('2 purchase orders, $594 in total');
  const row1 = releaseRows.nth(0).locator('td');
  await expect(row1.nth(0)).toHaveText('WHOLESALE');
  await expect(row1.nth(1)).toHaveText('CONPERIPH');
  await expect(row1.nth(2)).toHaveText('2');
  await expect(row1.nth(3)).toHaveText('$514');
  await expect(row1.nth(4)).toHaveText('Will create');
  const row2 = releaseRows.nth(1).locator('td');
  await expect(row2.nth(0)).toHaveText('RETAIL');
  await expect(row2.nth(1)).toHaveText('FOODWESTER');
  await expect(row2.nth(2)).toHaveText('1');
  await expect(row2.nth(3)).toHaveText('$80');
  await expect(row2.nth(4)).toHaveText('Already in ERP PO000777');
  await expect(releaseUnreleasable).toHaveText(
    'Cannot release: GLASSJAR \u00b7 154: no supplier in purchase history.',
  );
  await expect(releaseConfirm).toHaveText('Release 1 purchase order to the ERP');

  // --- Confirm -------------------------------------------------------
  await releaseConfirm.click();
  await expect(releaseConfirmYes).toHaveText('Confirm release');
  await expect(releaseConfirmNo).toHaveText('Cancel');
  // The month select is disabled while the ask is open, and nothing
  // is sent.
  await expect(releaseMonth).toBeDisabled();
  expect(ctrl.releasePosts).toEqual([{ month: currentMonth }]);
  // Cancel closes the pair, and nothing is sent.
  await releaseConfirmNo.click();
  await expect(releaseConfirmYes).toHaveCount(0);
  await expect(releaseMonth).toBeEnabled();
  expect(ctrl.releasePosts).toEqual([{ month: currentMonth }]);
  // Confirm release POSTs the confirmed request, and the answer
  // renders the same way: the first row created, the button gone.
  await releaseConfirm.click();
  await releaseConfirmYes.click();
  await expect(releaseRows.nth(0).locator('td').nth(4)).toHaveText('Created PO003100');
  await expect(releaseConfirm).toHaveCount(0);
  expect(ctrl.releasePosts).toEqual([{ month: currentMonth }, { month: currentMonth, confirm: true }]);

  // --- Month change ----------------------------------------------------
  // Choosing the next month clears the answer, with no request.
  await releaseMonth.selectOption(months[1]);
  await expect(releaseSummary).toHaveCount(0);
  await expect(releaseMonth).toHaveValue(months[1]);
  expect(ctrl.releasePosts).toEqual([{ month: currentMonth }, { month: currentMonth, confirm: true }]);

  // --- Plan switch -----------------------------------------------------
  // A preview for the next month, then "As is" and back: the answer
  // is gone, the select still holds the next month, and the plan
  // switch itself sent nothing.
  await releasePreview.click();
  await expect(releaseSummary).toHaveText('2 purchase orders, $594 in total');
  expect(ctrl.releasePosts.length).toBe(3);
  await planToggle.selectOption('as-is');
  await expect(release).toHaveCount(0);
  await planToggle.selectOption('planned');
  await expect(releaseSummary).toHaveCount(0);
  await expect(releaseMonth).toHaveValue(months[1]);
  expect(ctrl.releasePosts.length).toBe(3);

  // --- Plan switch with a preview out ----------------------------------
  // A held preview shows the loading line.
  ctrl.holdRelease = true;
  await releasePreview.click();
  await expect(releaseLoading).toBeVisible();
  // After "As is" and back, the loading line is gone and Preview
  // release is enabled; the answer the held preview carries is
  // stale and shows no answer.
  await planToggle.selectOption('as-is');
  await planToggle.selectOption('planned');
  await expect(releaseLoading).toHaveCount(0);
  await expect(releasePreview).toBeEnabled();
  releaseHeld(ctrl);
  await page.waitForTimeout(100);
  await expect(releaseSummary).toHaveCount(0);

  // --- Scenario ----------------------------------------------------------
  // After a preview, choosing the saved scenario shows the
  // baseline-only note, with no month select and no Preview
  // release.
  await releasePreview.click();
  await expect(releaseSummary).toHaveText('2 purchase orders, $594 in total');
  await scenarioSelect.selectOption('sc-peak');
  await expect(releaseBaselineNote).toHaveText(
    'Releasing uses the baseline plan. Switch Scenario to Baseline to release.',
  );
  await expect(releaseMonth).toHaveCount(0);
  await expect(releasePreview).toHaveCount(0);
  // Baseline brings the controls back, holding the next month, with
  // no answer.
  await scenarioSelect.selectOption('');
  await expect(releasePreview).toBeVisible();
  await expect(releaseMonth).toHaveValue(months[1]);
  await expect(releaseSummary).toHaveCount(0);

  // --- Role read -----------------------------------------------------------
  // window.Aggregate.activate() sends one role read.
  const meBeforeActivate = meCounter.count;
  await page.evaluate(() => window.Aggregate.activate());
  await expect.poll(() => meCounter.count).toBe(meBeforeActivate + 1);

  // --- Sign-out with a preview out ----------------------------------------
  // A preview is held, and window.Aggregate.reset() hides the panel.
  ctrl.holdRelease = true;
  await releasePreview.click();
  await expect(releaseLoading).toBeVisible();
  await page.evaluate(() => window.Aggregate.reset());
  await expect(release).toHaveCount(0);
  // Once the held preview answers, the panel is still hidden: the
  // answer is stale.
  releaseHeld(ctrl);
  await page.waitForTimeout(100);
  await expect(release).toHaveCount(0);
  // window.Aggregate.activate() sends one more role read.
  const meBeforeSecondActivate = meCounter.count;
  await page.evaluate(() => window.Aggregate.activate());
  await expect.poll(() => meCounter.count).toBe(meBeforeSecondActivate + 1);
  // With planned orders, the select holds the current month again,
  // with no answer and no loading line; a new preview shows the
  // summary and the release button.
  await planToggle.selectOption('planned');
  await expect(releaseMonth).toHaveValue(currentMonth);
  await expect(releaseSummary).toHaveCount(0);
  await expect(releaseLoading).toHaveCount(0);
  await releasePreview.click();
  await expect(releaseSummary).toHaveText('2 purchase orders, $594 in total');
  await expect(releaseConfirm).toHaveText('Release 1 purchase order to the ERP');
  expect(pageErrors).toEqual([]);

  // --- As a non-admin (role 'user') ------------------------------------
  const viewer = await page.context().newPage();
  const viewerErrors = [];
  viewer.on('pageerror', (error) => viewerErrors.push(String(error)));
  countRoleReads(viewer);
  const viewerCtrl = await mockAggregateApi(viewer);
  await bootAs(viewer, '/#/aggregate', 'user');

  // In With planned orders, a preview shows the summary and "Only an
  // admin can release.", with no release button; the page still
  // renders and raises no error.
  await expect(viewer.locator('[data-testid="aggregate-grid"]')).toBeVisible();
  const vRelease = viewer.locator('[data-testid="aggregate-release"]');
  await viewer.locator('[data-testid="aggregate-plan-toggle"]').selectOption('planned');
  await vRelease.locator('[data-testid="aggregate-release-preview"]').click();
  await expect(vRelease.locator('[data-testid="aggregate-release-summary"]')).toHaveText(
    '2 purchase orders, $594 in total',
  );
  await expect(vRelease.locator('[data-testid="aggregate-release-admin-note"]')).toHaveText(
    'Only an admin can release.',
  );
  await expect(vRelease.locator('[data-testid="aggregate-release-confirm"]')).toHaveCount(0);
  expect(viewerCtrl.releasePosts).toEqual([{ month: currentMonth }]);
  expect(viewerErrors).toEqual([]);

  // --- Without the panel ---------------------------------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareMe = countRoleReads(bare);
  const bareCtrl = await mockAggregateApi(bare);
  await bare.route('**/js/aggregate-release.js', (route) => route.abort());
  await bootAs(bare, '/#/aggregate', 'admin');

  // The spend block and the site grid show.
  await expect(bare.locator('[data-testid="aggregate-spend"]')).toBeVisible();
  await expect(bare.locator('[data-testid="aggregate-grid"]')).toBeVisible();
  // window.AggregatePanels has the spend panel and no release panel.
  const barePanels = await bare.evaluate(() => {
    const panels = window.AggregatePanels;
    if (!panels) {
      return null;
    }
    return {
      spend:
        !!panels.spend &&
        ['attach', 'render', 'load', 'reset'].every((name) => typeof panels.spend[name] === 'function'),
      hasRelease: Object.prototype.hasOwnProperty.call(panels, 'release'),
    };
  });
  expect(barePanels).toEqual({ spend: true, hasRelease: false });
  // In With planned orders the plan note, the What to defer block
  // and the site grid show, and the release panel is absent.
  await bare.locator('[data-testid="aggregate-plan-toggle"]').selectOption('planned');
  await expect(bare.locator('[data-testid="aggregate-plan-note"]')).toBeVisible();
  await expect(bare.locator('[data-testid="aggregate-deferrals"]')).toBeVisible();
  await expect(bare.locator('[data-testid="aggregate-grid"]')).toBeVisible();
  await expect(bare.locator('[data-testid="aggregate-release"]')).toHaveCount(0);
  // window.Aggregate.activate() reads the projection again and sends
  // no role read; no release request goes out.
  const bareProjectionBefore = bareCtrl.projectionGets.length;
  const bareMeBefore = bareMe.count;
  await bare.evaluate(() => window.Aggregate.activate());
  await expect.poll(() => bareCtrl.projectionGets.length).toBe(bareProjectionBefore + 1);
  await page.waitForTimeout(100);
  expect(bareMe.count).toBe(bareMeBefore);
  expect(bareCtrl.releasePosts).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source -----------------------------------------------------
  // The view on disk declares none of the 13 functions the module
  // takes over ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'aggregate.js'), 'utf8');
  const movedFunctions = [
    'monthLabel',
    'releaseMonths',
    'releaseValid',
    'moneyWholeDollars',
    'releaseGroupStatus',
    'releaseTitleHtml',
    'releaseTableHtml',
    'releaseConfirmHtml',
    'releaseAnswerHtml',
    'releaseHtml',
    'startRelease',
    'clearReleaseState',
    'startMeLoad',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(false);
  }
  // ... and none of the panel's paths, sequences or role flag.
  for (const name of ['RELEASE_PATH', 'ME_PATH', 'releaseSeq', 'releaseAdmin', 'releaseMeSeq']) {
    expect(viewSource.includes(name), name).toBe(false);
  }
  // ... and it sets none of the panel's five fields, either in an
  // object literal or by assignment.
  for (const field of ['releaseMonth', 'releaseAnswer', 'releaseLoading', 'releaseError', 'confirmAsk']) {
    expect(new RegExp(field + '\\s*:').test(viewSource), field + ' literal').toBe(false);
    expect(new RegExp(field + '\\s*=').test(viewSource), field + ' assignment').toBe(false);
  }
  // ... and it names 'spend' before 'release' in PANEL_NAMES (other
  // names may sit between or around them).
  const panelNamesLine = viewSource.split('\n').find((line) => line.includes('PANEL_NAMES'));
  expect(panelNamesLine).toBeTruthy();
  const spendIndex = panelNamesLine.indexOf('spend');
  const releaseIndex = panelNamesLine.indexOf('release');
  expect(spendIndex).toBeGreaterThanOrEqual(0);
  expect(releaseIndex).toBeGreaterThan(spendIndex);
});
