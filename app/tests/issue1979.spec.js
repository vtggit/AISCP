// Proving spec for AIERP issue #1979 — the Buffers view's
// "Suggested buffers" panel: the "Suggested buffers" section of the
// Buffers screen (#/buffers, app/js/buffers.js) moves out of the view
// into a module of its own, app/js/buffers-candidates.js, which
// registers itself on window.BuffersPanels under the name
// "candidates". The view lists its panels by name — PANEL_NAMES, with
// 'candidates' before 'adjustments' — and at boot attaches the
// registered panels with one host object, now also carrying saving()
// and designateError(); the panels' sections come, in that order,
// right after the unsized list and the admin's Add buffer form, each
// panel's load() going out right after the plan and zones read. The
// panel draws the section and, for an admin, the "Designate" button
// per row; the view keeps the button's click handler, which sends
// PUT /api/ddmrp/buffers with the pair under the lock the add and
// remove forms share and then refetches everything. The view works
// without a panel whose script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the plan — one buffer,
// ITEM-A at WHOLESALE — and the zones sizing it, plus ITEM-C at MAIN
// with no demand; the suggested buffers — CAND-X at MAIN (class A,
// annual value 18,500, a lead time of 21 days, its reason) and
// CAND-Y at WH (an empty class, annual value 7,200, a lead time of
// "n/a", the reason "<b>bulk</b> buy"), with a null and a string
// between them — the mock can switch the answer to CAND-Y alone, to
// no rows, or to a 500, and can hold the next read, which then
// answers what the suggestions were when it arrived; the designation
// — a PUT to /api/ddmrp/buffers records its body and answers 200,
// and the mock can hold it or answer 404 with a detail, or 500; and
// everything else — no planned adjustments, no performance rows, a
// 404 for anything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, at 1440x900, and every page
// error is recorded.
//
// Proves:
//   * the panel: window.BuffersPanels.candidates carries the four
//     functions attach, render, load and reset, in that order;
//   * the section: its heading reads "Suggested buffers" and it
//     lists the two rows — CAND-X / MAIN, A, $18,500, 21 d, its
//     reason and Designate; CAND-Y / WH, an em dash, $7,200, an em
//     dash, "<b>bulk</b> buy" as text (no b element) and Designate —
//     under six header cells, CAND-Y's button carrying data-item and
//     data-site; the section sits right after the Add buffer form
//     and right before the planned adjustments section; one
//     suggestions read went out;
//   * a designation: with the PUT held, CAND-X's Designate sends
//     exactly {"item_code": "CAND-X", "site_code": "MAIN"}; while it
//     is out both Designate buttons and the Add buffer button are
//     disabled; once it lands, the plan, the zones and the
//     suggestions are each read a second time, and the buttons are
//     enabled again;
//   * a failed designation: with the PUT answering 404, CAND-Y's
//     Designate shows the detail in the buffers-designate-error note,
//     the section's next element; with it answering 500, the note
//     reads "The change could not be saved.";
//   * the notes: with no rows, Refresh shows the empty note and no
//     row; with a 500, Refresh shows "Suggestions could not be
//     loaded.", and the plan's table and the planned adjustments
//     section still show;
//   * only the newest read: with the next read held, Refresh, then
//     with the suggestions switched to CAND-Y alone, Refresh again —
//     one row shows; the held read then lands with two rows, and the
//     one row stays;
//   * a sign-out: with the next read held, Refresh, then
//     window.Buffers.reset() — no row, no note and no designation
//     message show; the held read then lands, and still no row shows;
//     window.Buffers.activate() then shows both Designate buttons
//     again; the page raises no error;
//   * a user who is not an admin: a second page signs in with the
//     role planner — the section lists the two rows with five header
//     cells and no Designate button, the admin-only Add buffer form
//     is absent, and the page raises no error;
//   * without the module: a third page aborts its request for
//     js/buffers-candidates.js — the plan's table, the Add buffer
//     form, the planned adjustments and the performance show, with
//     no suggested buffers section and no
//     window.BuffersPanels.candidates; Refresh reads the plan and the
//     adjustments again, no suggestions read goes out, and the page
//     raises no error;
//   * the sources: index.html loads js/buffers-candidates.js before
//     js/buffers-adjustments.js and before js/buffers.js; with
//     comments removed, buffers.js names none of the names the panel
//     takes over, nor loadSections, and its PANEL_NAMES names
//     'candidates' before 'adjustments'.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1979 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass boots three full pages; give slow CI runners room
// without weakening the assertions.
test.setTimeout(90000);

// The one plan buffer: ITEM-A at WHOLESALE in the red zone.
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
];

// The zones: the plan buffer, sized, and ITEM-C at MAIN with no
// demand (an unsized line).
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
      item_code: 'ITEM-C',
      site_code: 'MAIN',
      status: 'no_demand',
    },
  ],
};

// The suggested buffers, in the answer's order: CAND-X at MAIN, a
// null, a string and CAND-Y at WH — the two real candidates with
// malformed lines between them.
const CAND_X = {
  item_code: 'CAND-X',
  site_code: 'MAIN',
  abc_class: 'A',
  annual_value: 18500,
  dlt_days: 21,
  reason: 'A item with a lead time of a week or more',
};
const CAND_Y = {
  item_code: 'CAND-Y',
  site_code: 'WH',
  abc_class: '',
  annual_value: 7200,
  dlt_days: 'n/a',
  reason: '<b>bulk</b> buy',
};
const CAND_ROWS_BOTH = [CAND_X, null, 'a candidate line that is not an object', CAND_Y];

const CANDIDATES_EMPTY_NOTE =
  'No suggestions: every A and B item-site with a lead time of a week or more is already buffered, or none qualifies.';
const SAVE_FAILED_NOTE = 'The change could not be saved.';
const PUT_NOT_FOUND_DETAIL = 'No such item-site';

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// The candidates answer is a mode the mock keeps: 'both' (the two
// candidates with the malformed lines between them), 'y' (CAND-Y
// alone), 'empty' (no rows) and 'error' (a 500); the mock can hold
// the next candidates read, which then answers what the suggestions
// were when it arrived, and hold the next designation PUT, which then
// answers 200. The PUT records its body and can answer 404 with a
// detail or 500. Everything else — no planned adjustments, no
// performance rows — answers a 404.
async function mockBuffersApi(page) {
  const api = {
    planGets: 0,
    zoneGets: 0,
    candidateGets: 0,
    adjustmentGets: 0,
    perfGets: 0,
    puts: [],
    candMode: 'both', // 'both' | 'y' | 'empty' | 'error'
    putStatus: 200, // 200 | 404 | 500
    holdNextCandidates: false, // park the next suggestions read
    holdNextPut: false, // park the next designation PUT
  };
  const held = [];

  const deepCopy = (value) => JSON.parse(JSON.stringify(value));

  // The suggestions answer as the mode stands: captured when a read
  // arrives, so a held read answers what the suggestions were then.
  const candidatesAnswer = () => {
    if (api.candMode === 'error') {
      return { status: 500, json: { detail: 'Suggestions exploded' } };
    }
    if (api.candMode === 'empty') {
      return { status: 200, json: { rows: [] } };
    }
    if (api.candMode === 'y') {
      return { status: 200, json: { rows: [deepCopy(CAND_Y)] } };
    }
    return { status: 200, json: { rows: deepCopy(CAND_ROWS_BOTH) } };
  };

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
        const answer = candidatesAnswer();
        if (api.holdNextCandidates) {
          api.holdNextCandidates = false;
          held.push(() => route.fulfill(answer));
          return;
        }
        return route.fulfill(answer);
      }
      if (pathname === '/api/ddmrp/adjustments') {
        api.adjustmentGets += 1;
        return route.fulfill({ status: 200, json: [] });
      }
      if (pathname === '/api/ddmrp/performance') {
        api.perfGets += 1;
        return route.fulfill({ status: 200, json: { rows: [] } });
      }
    }
    if (method === 'PUT' && pathname === '/api/ddmrp/buffers') {
      const body = request.postDataJSON();
      api.puts.push(body);
      if (api.holdNextPut) {
        api.holdNextPut = false;
        held.push(() =>
          route.fulfill({
            status: 200,
            json: { item_code: body.item_code, site_code: body.site_code },
          }),
        );
        return;
      }
      if (api.putStatus === 404) {
        return route.fulfill({ status: 404, json: { detail: PUT_NOT_FOUND_DETAIL } });
      }
      if (api.putStatus === 500) {
        return route.fulfill({ status: 500, json: { detail: 'Designation exploded' } });
      }
      return route.fulfill({
        status: 200,
        json: { item_code: body.item_code, site_code: body.site_code },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);

  // Land every parked read or PUT, in the order it was parked.
  api.releaseHeld = () => {
    while (held.length > 0) {
      held.shift()();
    }
  };

  return api;
}

test('issue1979 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockBuffersApi(page);
  await bootAs(page, '/#/buffers', 'admin');

  // --- The panel ------------------------------------------------------

  // The panel registered itself as window.BuffersPanels.candidates,
  // with the four functions in the view's order.
  const panelKeys = await page.evaluate(() => {
    const panel = window.BuffersPanels && window.BuffersPanels.candidates;
    if (!panel) {
      return null;
    }
    return Object.keys(panel);
  });
  expect(panelKeys).toEqual(['attach', 'render', 'load', 'reset']);
  const panelKinds = await page.evaluate(() => {
    const panel = window.BuffersPanels && window.BuffersPanels.candidates;
    return ['attach', 'render', 'load', 'reset'].map((name) => typeof panel[name]);
  });
  expect(panelKinds).toEqual(['function', 'function', 'function', 'function']);

  // --- The section ------------------------------------------------------

  const planTable = page.locator('[data-testid="buffers-table"]');
  const section = page.locator('[data-testid="buffers-candidates"]');
  const table = section.locator('table');
  const rows = table.locator('tbody tr');

  // Once the plan's table shows ...
  await expect(planTable).toBeVisible();
  // ... the section's heading reads "Suggested buffers" and it lists
  // the two rows, under six header cells.
  await expect(section.locator('h2')).toHaveText('Suggested buffers');
  await expect(table).toBeVisible();
  await expect(table.locator('thead th')).toHaveCount(6);
  await expect(rows).toHaveCount(2);

  // CAND-X's cells read "CAND-X / MAIN", "A", "$18,500", "21 d", its
  // reason and "Designate".
  const rowX = rows.nth(0).locator('td');
  await expect(rowX).toHaveCount(6);
  await expect(rowX.nth(0)).toHaveText('CAND-X / MAIN');
  await expect(rowX.nth(1)).toHaveText('A');
  await expect(rowX.nth(2)).toHaveText('$18,500');
  await expect(rowX.nth(3)).toHaveText('21 d');
  await expect(rowX.nth(4)).toHaveText('A item with a lead time of a week or more');
  await expect(rowX.nth(5)).toHaveText('Designate');

  // CAND-Y's read "CAND-Y / WH", an em dash, "$7,200", an em dash,
  // "<b>bulk</b> buy" and "Designate", and no b element is in the
  // section.
  const rowY = rows.nth(1).locator('td');
  await expect(rowY).toHaveCount(6);
  await expect(rowY.nth(0)).toHaveText('CAND-Y / WH');
  await expect(rowY.nth(1)).toHaveText('\u2014');
  await expect(rowY.nth(2)).toHaveText('$7,200');
  await expect(rowY.nth(3)).toHaveText('\u2014');
  await expect(rowY.nth(4)).toHaveText('<b>bulk</b> buy');
  await expect(rowY.nth(5)).toHaveText('Designate');
  await expect(section.locator('b')).toHaveCount(0);

  // CAND-Y's button carries the pair.
  const buttonY = rows.nth(1).locator('[data-testid="buffers-designate"]');
  await expect(buttonY).toHaveAttribute('data-item', 'CAND-Y');
  await expect(buttonY).toHaveAttribute('data-site', 'WH');

  // The section's previous element is the Add buffer form and its
  // next is the planned adjustments section.
  const placement = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="buffers-candidates"]');
    if (!el) {
      return null;
    }
    return {
      prev: el.previousElementSibling ? el.previousElementSibling.getAttribute('data-testid') : null,
      next: el.nextElementSibling ? el.nextElementSibling.getAttribute('data-testid') : null,
    };
  });
  expect(placement).toEqual({ prev: 'buffers-add', next: 'buffers-adjustments' });

  // One suggestions read went out.
  await expect.poll(() => api.candidateGets).toBe(1);

  // --- A designation ------------------------------------------------------

  // With the PUT held, CAND-X's Designate sends exactly the pair ...
  api.holdNextPut = true;
  await page.click('[data-testid="buffers-designate"][data-item="CAND-X"]');
  await expect.poll(() => api.puts).toHaveLength(1);
  expect(api.puts[0]).toEqual({ item_code: 'CAND-X', site_code: 'MAIN' });
  // ... and while it is out, both Designate buttons and the Add
  // buffer button are disabled.
  const designateButtons = page.locator('[data-testid="buffers-designate"]');
  await expect(designateButtons).toHaveCount(2);
  await expect(designateButtons.nth(0)).toBeDisabled();
  await expect(designateButtons.nth(1)).toBeDisabled();
  await expect(page.locator('[data-testid="buffers-add-submit"]')).toBeDisabled();
  // Once it lands, the plan, the zones and the suggestions are each
  // read a second time, and the buttons are enabled again.
  api.releaseHeld();
  await expect.poll(() => api.planGets).toBe(2);
  await expect.poll(() => api.zoneGets).toBe(2);
  await expect.poll(() => api.candidateGets).toBe(2);
  await expect(designateButtons.nth(0)).toBeEnabled();
  await expect(designateButtons.nth(1)).toBeEnabled();
  await expect(page.locator('[data-testid="buffers-add-submit"]')).toBeEnabled();

  // --- A failed designation ------------------------------------------------

  // With the PUT answering 404, CAND-Y's Designate shows the detail
  // in the designate-error note, the section's next element ...
  api.putStatus = 404;
  await page.click('[data-testid="buffers-designate"][data-item="CAND-Y"]');
  const designateErrorNote = page.locator('[data-testid="buffers-designate-error"]');
  await expect(designateErrorNote).toHaveText(PUT_NOT_FOUND_DETAIL);
  const errorPlacement = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="buffers-candidates"]');
    return el && el.nextElementSibling
      ? el.nextElementSibling.getAttribute('data-testid')
      : null;
  });
  expect(errorPlacement).toBe('buffers-designate-error');
  // ... and with it answering 500, the note reads the save failure.
  api.putStatus = 500;
  await page.click('[data-testid="buffers-designate"][data-item="CAND-Y"]');
  await expect(designateErrorNote).toHaveText(SAVE_FAILED_NOTE);
  api.putStatus = 200;

  // --- The notes ----------------------------------------------------------

  // With no rows, Refresh shows the empty note and no row ...
  api.candMode = 'empty';
  await page.click('[data-testid="buffers-refresh"]');
  await expect(section.locator('[data-testid="buffers-candidates-empty"]')).toHaveText(
    CANDIDATES_EMPTY_NOTE,
  );
  await expect(table).toHaveCount(0);
  // ... and with a 500, Refresh shows the load error, while the
  // plan's table and the planned adjustments section still show.
  api.candMode = 'error';
  await page.click('[data-testid="buffers-refresh"]');
  await expect(section.locator('[data-testid="buffers-candidates-error"] .bf-section-msg')).toHaveText(
    'Couldn\u2019t load the suggested buffers: Suggestions exploded.',
  );
  await expect(planTable).toBeVisible();
  await expect(page.locator('[data-testid="buffers-adjustments"]')).toBeVisible();

  // --- Only the newest read --------------------------------------------------

  // With the next read held, Refresh ...
  api.candMode = 'both';
  api.holdNextCandidates = true;
  await page.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => api.candidateGets).toBe(5);
  // ... the held read has not landed yet, so the section still
  // shows the newest successful answer — the empty note — with no
  // error note. Then, with the suggestions switched to CAND-Y
  // alone, Refresh again, and one row shows.
  await expect(table).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-candidates-empty"]')).toHaveText(
    CANDIDATES_EMPTY_NOTE,
  );
  await expect(section.locator('[data-testid="buffers-candidates-error"]')).toHaveCount(0);
  api.candMode = 'y';
  await page.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => api.candidateGets).toBe(6);
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('CAND-Y / WH');
  // The held read then lands with two rows — an answer from before
  // the newest read — and the one row stays.
  api.releaseHeld();
  await page.waitForTimeout(150);
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('td').nth(0)).toHaveText('CAND-Y / WH');

  // --- A sign-out -----------------------------------------------------------

  // With the next read held, Refresh, then window.Buffers.reset(): no
  // row, no note and no designation message show.
  api.candMode = 'both';
  api.holdNextCandidates = true;
  await page.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => api.candidateGets).toBe(7);
  await page.evaluate(() => {
    window.Buffers.reset();
  });
  await expect(table).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-candidates-empty"]')).toHaveCount(0);
  await expect(section.locator('[data-testid="buffers-candidates-error"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-designate-error"]')).toHaveCount(0);
  // The held read then lands, and still no row shows.
  api.releaseHeld();
  await page.waitForTimeout(150);
  await expect(table).toHaveCount(0);
  // window.Buffers.activate() then shows both Designate buttons
  // again, and the page raises no error.
  await page.evaluate(() => {
    window.Buffers.activate();
  });
  await expect.poll(() => api.candidateGets).toBe(8);
  await expect(designateButtons).toHaveCount(2);
  await expect(designateButtons.nth(0)).toBeEnabled();
  await expect(designateButtons.nth(1)).toBeEnabled();
  expect(pageErrors).toEqual([]);

  // --- A user who is not an admin -------------------------------------------

  const planner = await page.context().newPage();
  const plannerErrors = [];
  planner.on('pageerror', (error) => plannerErrors.push(String(error)));
  await planner.setViewportSize({ width: 1440, height: 900 });
  const plannerApi = await mockBuffersApi(planner);
  await bootAs(planner, '/#/buffers', 'planner');

  // The section lists the two rows with five header cells and no
  // Designate button; the admin-only Add buffer form is absent, and
  // the page still renders.
  const plannerSection = planner.locator('[data-testid="buffers-candidates"]');
  await expect(plannerSection.locator('h2')).toHaveText('Suggested buffers');
  await expect(plannerSection.locator('table')).toBeVisible();
  await expect(plannerSection.locator('thead th')).toHaveCount(5);
  await expect(plannerSection.locator('tbody tr')).toHaveCount(2);
  await expect(planner.locator('[data-testid="buffers-designate"]')).toHaveCount(0);
  await expect(planner.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(planner.locator('[data-testid="buffers-table"]')).toBeVisible();
  expect(plannerErrors).toEqual([]);
  await planner.close();

  // --- Without the module -----------------------------------------------------

  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.setViewportSize({ width: 1440, height: 900 });
  await bare.route('**/js/buffers-candidates.js', (route) => route.abort());
  const bareApi = await mockBuffersApi(bare);
  await bootAs(bare, '/#/buffers', 'admin');

  // The plan's table, the Add buffer form, the planned adjustments
  // and the performance show, with no suggested buffers section and
  // no window.BuffersPanels.candidates.
  await expect(bare.locator('[data-testid="buffers-table"]')).toBeVisible();
  await expect(bare.locator('[data-testid="buffers-add"]')).toBeVisible();
  await expect(bare.locator('[data-testid="buffers-adjustments"]')).toBeVisible();
  await expect(bare.locator('[data-testid="buffers-performance"]')).toBeVisible();
  await expect(bare.locator('[data-testid="buffers-candidates"]')).toHaveCount(0);
  const bareHasPanel = await bare.evaluate(
    () => Boolean(window.BuffersPanels && window.BuffersPanels.candidates),
  );
  expect(bareHasPanel).toBe(false);

  // Refresh reads the plan and the adjustments again, no suggestions
  // read goes out, and the page raises no error.
  await bare.click('[data-testid="buffers-refresh"]');
  await expect.poll(() => bareApi.planGets).toBe(2);
  await expect.poll(() => bareApi.adjustmentGets).toBe(2);
  expect(bareApi.candidateGets).toBe(0);
  expect(bareErrors).toEqual([]);
  await bare.close();

  // --- The sources -------------------------------------------------------------

  // index.html loads the candidates panel before the adjustments
  // panel and before the view.
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const candidatesScriptAt = indexHtml.indexOf('js/buffers-candidates.js');
  const adjustmentsScriptAt = indexHtml.indexOf('js/buffers-adjustments.js');
  const viewScriptAt = indexHtml.indexOf('"js/buffers.js"');
  expect(candidatesScriptAt).toBeGreaterThan(-1);
  expect(adjustmentsScriptAt).toBeGreaterThan(candidatesScriptAt);
  expect(viewScriptAt).toBeGreaterThan(candidatesScriptAt);

  // With comments removed, the view names none of the names the
  // panel takes over, nor loadSections ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'buffers.js'), 'utf8');
  const viewCode = viewSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const name of [
    'CANDIDATES_PATH',
    'CANDIDATES_TITLE',
    'CANDIDATES_EMPTY',
    'CANDIDATES_LOAD_ERROR',
    'state.candidates',
    'state.candidatesLoading',
    'state.candidatesError',
    'candidatesSeq',
    'candidateRows',
    'loadCandidates',
    'candidatesSectionHtml',
    'candidatesTableHtml',
    'candidateRowHtml',
    'loadSections',
  ]) {
    expect(viewCode.includes(name), name).toBe(false);
  }
  // ... and its PANEL_NAMES names 'candidates' before 'adjustments';
  // other names may sit around them, for later panels.
  const panelNames = /var PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewCode);
  expect(panelNames).not.toBeNull();
  const candidatesAt = panelNames[1].indexOf("'candidates'");
  const adjustmentsAt = panelNames[1].indexOf("'adjustments'");
  expect(candidatesAt).toBeGreaterThan(-1);
  expect(adjustmentsAt).toBeGreaterThan(candidatesAt);
});
