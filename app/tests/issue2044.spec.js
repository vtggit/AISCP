// Proving spec for AIERP issue #2044 — the Scenario view's
// saved-scenarios control is a panel of its own (app/js/scenario-
// saved.js): it registers on window.ScenarioPanels under its name,
// "saved", and the view (app/js/scenario.js) attaches it at boot
// through PANEL_NAMES with one host object — the view's rootEl,
// buildBody, roundLever and clearClassGate — and calls the attached
// panels where it handled the control: renderRoot draws the control
// through panelHtml('saved') and mounts it where it found the
// control's elements, activate loads it, reset resets it, onRootClick
// offers it the click after its Retry, and onRootChange offers it the
// change, each stopping at the first panel that answers true.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler), registered
// before bootAs's own auth routes (app/tests/session.js; Playwright
// answers the last-registered match first): the saved list (GET
// /api/scenarios) answers newest first — S1 "Peak season" with
// service_level 0.98, demand_multiplier 1.2 and lead_time_multiplier
// null, then S2 "Slow lane" with service_level null, demand_multiplier
// 1.155 and lead_time_multiplier 0.9 — and the test can hold the next
// reads, a held read answering what the list held when the read
// arrived; a save (POST /api/scenarios) answers 201 with the posted
// body and the id S3, putting the row first in the list; a delete
// (DELETE /api/scenarios/{id}) answers 204 and drops the row, or 404
// when the list no longer holds it; a run (POST /api/scenarios/
// simulate) answers one item-site; everything else answers 404.
//
// The pass, as an admin through bootAs on #/scenario at 1440x900,
// recording every page error:
//   * the panel and the control — window.ScenarioPanels.saved's keys
//     are the seven functions in order, the select holds the
//     placeholder "Load a saved scenario…" then "Peak season" and
//     "Slow lane", the name is blank, Save is enabled, Delete is
//     disabled, the message is blank, and the root's children are, by
//     their test ids, the levers form, the class-level fieldset, the
//     control and the status region;
//   * picking — with class A at 97, Run shows the class-level message
//     and sends nothing; picking "Slow lane" sets the three fields to
//     "", "15.5" and "-10", blanks the three class inputs, clears the
//     message and enables Delete; picking "Peak season" sets them to
//     "98", "20" and "0"; no run went out;
//   * save — with the name " Promo ", Save posts exactly
//     {name "Promo", service_level 0.98, demand_multiplier 1.2,
//     lead_time_multiplier null} and reads the list once more; the
//     message reads "Saved", "Promo" is the first row and the selected
//     one, the name is blank, and Delete is enabled;
//   * delete — Delete sends DELETE /api/scenarios/S3 and reads the
//     list once more; the message reads "Deleted", the select stands
//     on the placeholder with "Peak season" and "Slow lane", and
//     Delete is disabled;
//   * already gone — "Slow lane" is picked and then dropped from the
//     list, so Delete gets the 404; the message reads "That scenario
//     is already gone.", the select holds the placeholder and "Peak
//     season", and stands on the placeholder;
//   * a reset — with the list held, window.Scenario.activate() sends a
//     read, and window.Scenario.reset() runs before the read lands;
//     when it lands the select holds only the placeholder and the
//     message is blank; a second activation shows "Peak season" again;
//   * a second load — a second load of js/scenario-saved.js leaves the
//     same object in place, and picking "Peak season" still fills
//     "98";
//   * the sources — app/index.html loads js/scenario-saved.js right
//     before js/scenario.js, and with comments removed app/js/
//     scenario.js names none of the eight moved functions, the five
//     state names, SAVED_PATH and the five element variables, and
//     holds var PANEL_NAMES = ['saved']; and panelHtml('saved') +;
//   * without the module — a second page aborts its request for
//     js/scenario-saved.js: there is no control, and
//     window.ScenarioPanels.saved does not exist; with class A at 97,
//     Run shows the class-level message, and clearing class A removes
//     it; with the service level at 98, Run posts exactly
//     {service_level 0.98, demand_multiplier null,
//     lead_time_multiplier null} and the summary shows; no saved list
//     was read.
// The pages raise no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2044 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// The one item-site the simulate answer carries: a summary built from
// it, the way the screen reads it, so the answer renders end to end.
const RUN_ANSWER = {
  summary: {
    item_sites: 1,
    reorder_point_units_delta_total: 12,
    safety_stock_units_delta_total: 5,
    reorder_point_up: 1,
    reorder_point_down: 0,
    reorder_point_unchanged: 0,
    dollar_impact: -1234.5,
    pipeline_dollar_impact: -234.5,
    item_sites_without_unit_cost: 0,
  },
  item_sites: [
    {
      item_code: 'I001',
      site_code: 'S1',
      baseline: { reorder_point_units: 100, safety_stock_units: 40 },
      scenario: { reorder_point_units: 112, safety_stock_units: 45 },
      reorder_point_units_delta: 12,
    },
  ],
};

// The saved list, newest first: the two rows the pass starts from.
const INITIAL_ROWS = [
  { id: 'S1', name: 'Peak season', service_level: 0.98, demand_multiplier: 1.2, lead_time_multiplier: null },
  { id: 'S2', name: 'Slow lane', service_level: null, demand_multiplier: 1.155, lead_time_multiplier: 0.9 },
];

test('issue2044 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // Every page error the pass raises.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const ctrl = {
    list: INITIAL_ROWS.map((row) => ({ ...row })),
    reads: 0, // every GET /api/scenarios, in order
    heldReads: [], // the reads held unanswered until the test answers
    holdReads: false, // from the point the pass says: hold each read
    saves: [], // the POST /api/scenarios bodies, in order
    deletes: [], // the DELETE /api/scenarios/{id} ids, in order
    runs: [], // the POST /api/scenarios/simulate bodies, in order
  };

  // The one /api/** mock, registered before bootAs's own auth routes.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/scenarios' && request.method() === 'GET') {
      ctrl.reads += 1;
      if (ctrl.holdReads) {
        // Held: it answers what the list held when the read arrived.
        ctrl.heldReads.push({ snapshot: ctrl.list.slice(), route });
        return;
      }
      return route.fulfill({ status: 200, json: ctrl.list });
    }
    if (url.pathname === '/api/scenarios/simulate' && request.method() === 'POST') {
      ctrl.runs.push(request.postDataJSON());
      return route.fulfill({ status: 200, json: RUN_ANSWER });
    }
    if (url.pathname === '/api/scenarios' && request.method() === 'POST') {
      const body = request.postDataJSON();
      ctrl.saves.push(body);
      const row = Object.assign({ id: 'S3' }, body);
      ctrl.list = [row].concat(ctrl.list);
      return route.fulfill({ status: 201, json: row });
    }
    if (request.method() === 'DELETE' && /^\/api\/scenarios\/[^/]+$/.test(url.pathname)) {
      const id = decodeURIComponent(url.pathname.split('/').pop());
      ctrl.deletes.push(id);
      if (!ctrl.list.some((row) => row.id === id)) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      ctrl.list = ctrl.list.filter((row) => row.id !== id);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/scenario', 'admin');

  const select = page.locator('[data-testid="scenario-saved-select"]');
  const nameInput = page.locator('[data-testid="scenario-name"]');
  const saveButton = page.locator('[data-testid="scenario-save"]');
  const deleteButton = page.locator('[data-testid="scenario-delete"]');
  const saveMsg = page.locator('[data-testid="scenario-save-msg"]');
  const serviceInput = page.locator('[data-testid="scenario-service-level"]');
  const demandInput = page.locator('[data-testid="scenario-demand-change"]');
  const leadInput = page.locator('[data-testid="scenario-lead-time-change"]');
  const classAInput = page.locator('[data-testid="scenario-class-level-a"]');
  const classBInput = page.locator('[data-testid="scenario-class-level-b"]');
  const classCInput = page.locator('[data-testid="scenario-class-level-c"]');
  const runButton = page.locator('[data-testid="scenario-run"]');
  const classGate = page.locator('[data-testid="scenario-class-gate"]');
  const PLACEHOLDER = 'Load a saved scenario\u2026';

  // --- the panel and the control -----------------------------------
  expect(await page.evaluate(() => Object.keys(window.ScenarioPanels.saved))).toEqual([
    'attach',
    'render',
    'mount',
    'load',
    'reset',
    'click',
    'change',
  ]);

  // The screen is settled once the saved list has landed.
  await expect(select.locator('option')).toHaveCount(3);
  expect(await select.locator('option').allTextContents()).toEqual([
    PLACEHOLDER,
    'Peak season',
    'Slow lane',
  ]);
  expect(await select.inputValue()).toBe('');
  expect(await nameInput.inputValue()).toBe('');
  await expect(saveButton).toBeEnabled();
  await expect(deleteButton).toBeDisabled();
  expect(await saveMsg.textContent()).toBe('');

  const rootChildren = page.locator('#scenario-root > *');
  await expect(rootChildren).toHaveCount(4);
  expect(await rootChildren.nth(0).getAttribute('data-testid')).toBe('scenario-levers');
  expect(await rootChildren.nth(1).getAttribute('data-testid')).toBe('scenario-class-levels');
  expect(await rootChildren.nth(2).getAttribute('data-testid')).toBe('scenario-saved');
  expect(await rootChildren.nth(3).getAttribute('data-testid')).toBe('scenario-status');

  // --- picking -------------------------------------------------------
  await classAInput.fill('97');
  await runButton.click();
  await expect(classGate).toHaveText('Fill in all three class levels, or leave them all blank.');
  expect(ctrl.runs).toEqual([]);

  await select.selectOption('S2');
  expect(await serviceInput.inputValue()).toBe('');
  expect(await demandInput.inputValue()).toBe('15.5');
  expect(await leadInput.inputValue()).toBe('-10');
  expect(await classAInput.inputValue()).toBe('');
  expect(await classBInput.inputValue()).toBe('');
  expect(await classCInput.inputValue()).toBe('');
  await expect(classGate).toHaveCount(0);
  await expect(deleteButton).toBeEnabled();

  await select.selectOption('S1');
  expect(await serviceInput.inputValue()).toBe('98');
  expect(await demandInput.inputValue()).toBe('20');
  expect(await leadInput.inputValue()).toBe('0');
  expect(ctrl.runs).toEqual([]);

  // --- save ------------------------------------------------------------
  const readsBeforeSave = ctrl.reads;
  await nameInput.fill(' Promo ');
  await saveButton.click();
  await expect(saveMsg).toHaveText('Saved');
  expect(ctrl.saves).toEqual([
    { name: 'Promo', service_level: 0.98, demand_multiplier: 1.2, lead_time_multiplier: null },
  ]);
  expect(ctrl.reads).toBe(readsBeforeSave + 1);
  expect(await select.locator('option').allTextContents()).toEqual([
    PLACEHOLDER,
    'Promo',
    'Peak season',
    'Slow lane',
  ]);
  expect(await select.inputValue()).toBe('S3');
  expect(await nameInput.inputValue()).toBe('');
  await expect(deleteButton).toBeEnabled();

  // --- delete ------------------------------------------------------------
  const readsBeforeDelete = ctrl.reads;
  await deleteButton.click();
  await expect(saveMsg).toHaveText('Deleted');
  expect(ctrl.deletes).toEqual(['S3']);
  expect(ctrl.reads).toBe(readsBeforeDelete + 1);
  expect(await select.locator('option').allTextContents()).toEqual([
    PLACEHOLDER,
    'Peak season',
    'Slow lane',
  ]);
  expect(await select.inputValue()).toBe('');
  await expect(deleteButton).toBeDisabled();

  // --- already gone --------------------------------------------------------
  await select.selectOption('S2');
  await expect(deleteButton).toBeEnabled();
  ctrl.list = ctrl.list.filter((row) => row.id !== 'S2');
  await deleteButton.click();
  await expect(saveMsg).toHaveText('That scenario is already gone.');
  expect(ctrl.deletes).toEqual(['S3', 'S2']);
  expect(await select.locator('option').allTextContents()).toEqual([PLACEHOLDER, 'Peak season']);
  expect(await select.inputValue()).toBe('');
  await expect(deleteButton).toBeDisabled();

  // --- a reset ---------------------------------------------------------------
  ctrl.holdReads = true;
  await page.evaluate(() => window.Scenario.activate());
  await expect.poll(() => ctrl.heldReads.length).toBe(1);
  await page.evaluate(() => window.Scenario.reset());
  // The reset re-drew the control: only the placeholder, blank message.
  expect(await select.locator('option').allTextContents()).toEqual([PLACEHOLDER]);
  expect(await saveMsg.textContent()).toBe('');
  // The held read lands: the reset moved the sequence on, so the
  // answer is stale and changes nothing.
  const held = ctrl.heldReads.shift();
  await held.route.fulfill({ status: 200, json: held.snapshot });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(await select.locator('option').allTextContents()).toEqual([PLACEHOLDER]);
  expect(await saveMsg.textContent()).toBe('');

  ctrl.holdReads = false;
  await page.evaluate(() => window.Scenario.activate());
  await expect(select.locator('option')).toHaveCount(2);
  expect(await select.locator('option').allTextContents()).toEqual([PLACEHOLDER, 'Peak season']);

  // --- a second load -----------------------------------------------------------
  const sameObject = await page.evaluate(async () => {
    const first = window.ScenarioPanels.saved;
    const text = await (await fetch('js/scenario-saved.js')).text();
    const script = document.createElement('script');
    script.textContent = text;
    document.body.appendChild(script);
    script.remove();
    return window.ScenarioPanels.saved === first;
  });
  expect(sameObject).toBe(true);

  await select.selectOption('S1');
  expect(await serviceInput.inputValue()).toBe('98');

  // --- the sources -----------------------------------------------------------------
  const indexHtml = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scriptNames = (indexHtml.match(/<script src="[^"]+"><\/script>/g) || []).map((tag) =>
    tag.match(/src="([^"]+)"/)[1],
  );
  const scenarioIndex = scriptNames.indexOf('js/scenario.js');
  expect(scenarioIndex).toBeGreaterThan(0);
  expect(scriptNames[scenarioIndex - 1]).toBe('js/scenario-saved.js');

  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'scenario.js'), 'utf8');
  const stripped = viewSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*/gm, '');
  for (const name of [
    'savedControlHtml',
    'renderSaved',
    'fetchSavedList',
    'selectSavedRow',
    'applySavedRow',
    'saveScenario',
    'deleteScenario',
    'leverFieldValues',
    'savedRows',
    'savedSelectedId',
    'savedBusy',
    'savedMessage',
    'savedSeq',
    'SAVED_PATH',
    'savedSelectEl',
    'savedNameEl',
    'savedSaveBtn',
    'savedDeleteBtn',
    'savedMsgEl',
  ]) {
    expect(new RegExp('\\b' + name + '\\b').test(stripped), name + ' must be gone from the view').toBe(false);
  }
  expect(stripped).toContain("var PANEL_NAMES = ['saved'];");
  expect(stripped).toContain("panelHtml('saved') +");

  // --- without the module --------------------------------------------------------------
  const barePage = await page.context().newPage();
  await barePage.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  // The panel's script never loads on this page.
  await barePage.route('**/js/scenario-saved.js', (route) => route.abort());
  const bareCtrl = {
    reads: 0, // every GET /api/scenarios
    runs: [], // the POST /api/scenarios/simulate bodies, in order
  };
  await barePage.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/scenarios' && request.method() === 'GET') {
      bareCtrl.reads += 1;
      return route.fulfill({ status: 200, json: INITIAL_ROWS.map((row) => ({ ...row })) });
    }
    if (url.pathname === '/api/scenarios/simulate' && request.method() === 'POST') {
      bareCtrl.runs.push(request.postDataJSON());
      return route.fulfill({ status: 200, json: RUN_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  await bootAs(barePage, '/#/scenario', 'admin');

  // No control, no registration: the view works without the panel.
  await expect(barePage.locator('[data-testid="scenario-empty"]')).toBeVisible();
  expect(await barePage.locator('[data-testid="scenario-saved"]').count()).toBe(0);
  expect(await barePage.evaluate(() => (window.ScenarioPanels && window.ScenarioPanels.saved) || undefined)).toBeUndefined();

  const bareClassA = barePage.locator('[data-testid="scenario-class-level-a"]');
  await bareClassA.fill('97');
  await barePage.locator('[data-testid="scenario-run"]').click();
  await expect(barePage.locator('[data-testid="scenario-class-gate"]')).toHaveText(
    'Fill in all three class levels, or leave them all blank.',
  );
  expect(bareCtrl.runs).toEqual([]);
  await bareClassA.fill('');
  await expect(barePage.locator('[data-testid="scenario-class-gate"]')).toHaveCount(0);

  await barePage.locator('[data-testid="scenario-service-level"]').fill('98');
  await barePage.locator('[data-testid="scenario-run"]').click();
  await expect(barePage.locator('[data-testid="scenario-summary"]')).toBeVisible();
  expect(bareCtrl.runs).toEqual([
    { service_level: 0.98, demand_multiplier: null, lead_time_multiplier: null },
  ]);
  expect(bareCtrl.reads).toBe(0);

  expect(bareErrors).toEqual([]);
  await barePage.close();

  expect(pageErrors).toEqual([]);
});
