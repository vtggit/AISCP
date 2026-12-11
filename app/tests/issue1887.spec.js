// Proving spec for AIERP issue #1887 — the S&OP review view's
// "Scenarios" section (#/sop, app/js/sop.js) moves out of the view
// into a module of its own, app/js/sop-scenarios.js, which
// registers itself on window.SopPanels under the name "scenarios".
// The view lists its panels by name — today
// ['signals', 'scenarios'] — and hands each panel one host holding
// its rootEl, render, chosenMonths, wholeDollars, deltaDollars,
// isUsable, wholeNumber and displayValue; the panel's section
// renders where the section stood, directly above the Sign-offs
// section, and the view works without a panel whose script did not
// load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the review, for whatever
// horizon is asked — two months, 2026-11 and 2026-12, no sign-off;
// the scenarios comparison, for whatever horizon is asked, which
// the answer repeats as horizon_months — the plan's demand value
// 6,073,300, its total spend 9,363,000, 0 months over budget and 1
// month short, then two of five saved scenarios: "Peak season", a
// service level of 0.95 and a demand multiplier of 1.5, demand
// 9,109,950 (+3,036,650), total spend 11,245,000.4
// (+1,882,000.4), 1 month over budget and 2 short; and "Broken
// lever", no lever set, the error "service level out of range" —
// which the test swaps for a no-scenarios answer or a 500 and can
// hold, a held read waiting to be answered; the demand signals —
// two rows; and a 404 for anything else. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, and every page
// error is recorded.
//
// Proves:
//   * with the panel: window.SopPanels.scenarios is registered
//     with the three functions; once the month table shows, the
//     section's heading reads "Scenarios" and its button "Compare
//     saved scenarios"; the review body's last three sections are,
//     in order, the demand signals, the scenarios and the
//     sign-offs; no comparison read has gone out; with the reads
//     held, Compare saved scenarios disables the button, which
//     reads "Comparing…", and one read goes out, for 3 months;
//     once it is answered, the button reads "Refresh the
//     comparison" and the heading "Over 3 months, compared with
//     the plan"; the table's first row reads "Plan",
//     "$6,073,300", "—", "$9,363,000", "—", "0" and "1"; the
//     second names "Peak season", its levers read "Service level
//     95.0% · Demand × 1.50", and its figures read "$9,109,950",
//     "+$3,036,650", "$11,245,000", "+$1,882,000", "1" and "2";
//     the third's levers read "Same as the plan", and its figures
//     cell reads "Could not be compared: service level out of
//     range"; below the table: "Showing the newest 2 of 5 saved
//     scenarios."; choosing the horizon "6 months" reads the
//     review for 6 months, and the month table shows again, the
//     comparison still showing its three rows and its heading
//     still saying 3 months, and no comparison read going out;
//     Refresh the comparison then reads it for 6 months, and the
//     heading reads "Over 6 months, compared with the plan"; with
//     no scenarios, Refresh shows "No saved scenarios yet. Save
//     one on the Scenario screen." and no table; with a 500,
//     Refresh shows "Couldn't load the scenario comparison: Internal
//     Server Error.", and the month table still shows; with the
//     reads held, Refresh
//     disables the button; window.Sop.reset() brings the section
//     back to its first state: the button is enabled and reads
//     "Compare saved scenarios", with no error and no empty note;
//     once the held read is answered, the section still shows no
//     heading and no table, and its button is enabled and reads
//     "Compare saved scenarios"; window.Sop.activate() reads the
//     review again, for 3 months, and the month table shows;
//     Compare saved scenarios then reads the comparison for
//     3 months and shows its three rows — the comparison reads
//     went out for 3, 6, 6, 6, 6 and 3 months, in that order, no
//     demand-signals read went out, and the page raises no error;
//   * without it: a second page aborts its request for
//     js/sop-scenarios.js — the month table, the Demand signals
//     section and the Sign-offs section show, the last two the
//     last sections of the review body, with no Scenarios section
//     and no window.SopPanels.scenarios; choosing the horizon
//     "6 months" reads the review for 6 months, and the month
//     table shows again; Show demand signals sends one read, and
//     the signals table shows its two rows; no comparison read
//     goes out, and the page raises no error;
//   * the view's source, read from disk, declares none of the six
//     functions the panel module takes over and no longer names
//     any of the section's seven constants, four state fields or
//     its sequence.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1887 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// CodeAgent terminal-state hook (frontend_recipe.build_terminal_state_hook)
// CodeAgent#751: once this proof's own assertions pass, nothing on the page may still
// show a loading placeholder. A render path that never reaches its terminal state
// (data, an empty note, an error) is a defect the proof did not ask about. Elements
// under [data-loading-ok] are exempt. Generated by the engine at write time -- edit
// the generator, not this block.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus || page.isClosed()) return;
  const stuck = await page.evaluate((markers) => Array.from(document.querySelectorAll('body *')).filter((el) => {
    if (el.children.length || el.closest('[data-loading-ok]')) return false;
    const t = (el.textContent || '').trim();
    if (!t || !markers.some((m) => t === m || t.startsWith(m))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).map((el) => {
    const p = el.closest('[data-panel]');
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    return (p && p.getAttribute('data-panel')) || (el.tagName.toLowerCase() + (cls ? '.' + cls : ''));
  }), ["Loading data\u2026", "Loading data...", "Loading\u2026", "Loading..."]).catch(() => []);
  test.expect(stuck, `element(s) still showing a loading placeholder after the proof: ${stuck.join(', ')} -- every render path must reach a terminal state (data, an empty note or an error), or declare data-loading-ok`).toEqual([]);
});

// The freeform pass boots two full pages; give slow CI runners room
// without weakening the assertions.
test.setTimeout(90000);

// One horizon month of the review answer: the unflagged default.
function sopMonth(month) {
  return {
    month: month,
    demand_units: 214900,
    demand_value: 3036650,
    supply_units: 176000,
    supply_value: 2522000,
    planned_receipts_units: 39500,
    planned_receipts_value: 571150,
    projected_on_hand_units: 8900,
    planned_on_hand_units: 48400,
    sites_short_as_is: [],
    sites_short_planned: [],
    committed_spend: 3980000,
    planned_spend: 701500,
    total_spend: 4681500,
    budget: null,
    remaining: null,
    over_budget: false,
  };
}

// The review answer, whatever horizon is asked: two months, 2026-11
// and 2026-12, no sign-off. A fresh copy per call.
function reviewAnswer() {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: null,
    months: [sopMonth('2026-11'), sopMonth('2026-12')],
  };
}

// The two demand-signal rows, out of start_date order: id 2, the
// ITEM-B deal at site 154 from 2027-01-05 to 2027-01-20 for 2,500
// units, added by Pat Admin, first; id 3, the ITEM-A promotion at
// site 159 from 2026-12-01 to 2026-12-30 for 300 units, added by
// Kim Planner, second. A fresh copy per call.
function signalRows() {
  return [
    {
      id: 2,
      kind: 'deal',
      item_code: 'ITEM-B',
      site_code: '154',
      start_date: '2027-01-05',
      end_date: '2027-01-20',
      quantity: 2500,
      reason: 'Big order',
      created_by_name: 'Pat Admin',
    },
    {
      id: 3,
      kind: 'promotion',
      item_code: 'ITEM-A',
      site_code: '159',
      start_date: '2026-12-01',
      end_date: '2026-12-30',
      quantity: 300,
      reason: 'Holiday',
      created_by_name: 'Kim Planner',
    },
  ];
}

// The scenarios comparison answer, whatever horizon is asked, which
// the answer repeats as horizon_months: the plan — demand value
// 6,073,300, total spend 9,363,000, 0 months over budget, 1 month
// short — and two of the five saved scenarios: "Peak season", a
// service level of 0.95 and a demand multiplier of 1.5, demand
// 9,109,950 (a change of 3,036,650), total spend 11,245,000.4 (a
// change of 1,882,000.4), 1 month over budget and 2 short; and
// "Broken lever", no lever set, the error "service level out of
// range". A fresh copy per call.
function fullScenarios(months) {
  return {
    horizon_months: months,
    baseline: {
      demand_value: 6073300,
      total_spend: 9363000,
      months_over_budget: 0,
      months_short_planned: 1,
    },
    scenarios: [
      {
        name: 'Peak season',
        service_level: 0.95,
        demand_multiplier: 1.5,
        demand_value: 9109950,
        demand_value_delta: 3036650,
        total_spend: 11245000.4,
        total_spend_delta: 1882000.4,
        months_over_budget: 1,
        months_short_planned: 2,
      },
      {
        name: 'Broken lever',
        service_level: null,
        demand_multiplier: null,
        lead_time_multiplier: null,
        error: 'service level out of range',
      },
    ],
    scenarios_total: 5,
  };
}

// The comparison answer with no saved scenarios: the plan and no
// rows. A fresh copy per call.
function emptyScenarios(months) {
  return {
    horizon_months: months,
    baseline: {
      demand_value: 6073300,
      total_spend: 9363000,
      months_over_budget: 0,
      months_short_planned: 1,
    },
    scenarios: [],
    scenarios_total: 0,
  };
}

// Mock every /api/* call the app makes: the review, for whatever
// horizon is asked; the scenarios comparison — full by default,
// which the test swaps for a no-scenarios answer or a 500 and can
// hold, a held read waiting to be answered; the demand signals —
// the two rows; and a 404 for anything else. The handler reads api
// on every request, so the test can steer it.
async function mockSopApi(page) {
  const api = {
    reviewGets: [],
    signalsGets: [],
    scenariosGets: [],
    scenariosAnswer: 'full', // 'full', 'empty' or 'error'
    holdScenarios: false,
    heldScenarios: [],
  };
  const fulfillScenarios = (route, months) => {
    if (api.scenariosAnswer === 'error') {
      return route.fulfill({ status: 500, json: { detail: 'Internal Server Error' } });
    }
    const json =
      api.scenariosAnswer === 'empty' ? emptyScenarios(months) : fullScenarios(months);
    return route.fulfill({ status: 200, json });
  };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (pathName === '/api/sop/review' && method === 'GET') {
      api.reviewGets.push(Number(url.searchParams.get('months')));
      return route.fulfill({ status: 200, json: reviewAnswer() });
    }
    if (pathName === '/api/demand-signals' && method === 'GET') {
      api.signalsGets.push(url.searchParams.get('limit'));
      return route.fulfill({ status: 200, json: signalRows() });
    }
    if (pathName === '/api/sop/scenarios' && method === 'GET') {
      const months = Number(url.searchParams.get('months'));
      api.scenariosGets.push(months);
      if (api.holdScenarios) {
        api.heldScenarios.push({ route, months });
        return;
      }
      return fulfillScenarios(route, months);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return api;
}

// Answer the held comparison reads, in the order they were held,
// with the answer the test holds at that moment.
function releaseHeldScenarios(api) {
  const held = api.heldScenarios.splice(0);
  for (const entry of held) {
    if (api.scenariosAnswer === 'error') {
      entry.route.fulfill({ status: 500, json: { detail: 'Internal Server Error' } });
    } else {
      const json =
        api.scenariosAnswer === 'empty'
          ? emptyScenarios(entry.months)
          : fullScenarios(entry.months);
      entry.route.fulfill({ status: 200, json });
    }
  }
}

test('issue1887 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockSopApi(page);
  await bootAs(page, '/#/sop', 'admin');

  // --- With the panel ---------------------------------------------------

  // The panel registered itself as window.SopPanels.scenarios, with
  // the three functions the view attaches through.
  const registered = await page.evaluate(() => {
    const panel = window.SopPanels && window.SopPanels.scenarios;
    if (!panel) {
      return null;
    }
    return ['attach', 'render', 'reset'].map((name) => typeof panel[name] === 'function');
  });
  expect(registered).toEqual([true, true, true]);

  const section = page.locator('[data-testid="sop-scenarios"]');
  const sectionHeading = section.locator('h2');
  const show = page.locator('[data-testid="sop-scenarios-show"]');
  const heading = page.locator('[data-testid="sop-scenarios-heading"]');
  const table = page.locator('[data-testid="sop-scenarios-table"]');
  const rows = page.locator('[data-testid="sop-scenarios-table"] tbody tr');
  const emptyNote = page.locator('[data-testid="sop-scenarios-empty"]');
  const errorNote = page.locator('[data-testid="sop-scenarios-error"]');
  const moreNote = page.locator('[data-testid="sop-scenarios-more"]');
  const monthTable = page.locator('[data-testid="sop-table"]');

  // Once the month table shows, the section's heading reads
  // "Scenarios" and its button "Compare saved scenarios".
  await expect(monthTable).toBeVisible();
  await expect(sectionHeading).toHaveText('Scenarios');
  await expect(show).toHaveText('Compare saved scenarios');

  // The review body's last three sections are, in order, the demand
  // signals, the scenarios and the sign-offs.
  const lastThreeSections = await page.evaluate(() => {
    const body = document.querySelector('#sop-root .sop-body');
    if (!body) {
      return null;
    }
    const sections = Array.from(body.querySelectorAll('section'));
    if (sections.length < 3) {
      return null;
    }
    return sections.slice(-3).map((el) => el.getAttribute('data-testid'));
  });
  expect(lastThreeSections).toEqual(['sop-signals', 'sop-scenarios', 'sop-history']);

  // No comparison read has gone out.
  expect(api.scenariosGets).toEqual([]);

  // With the reads held, Compare saved scenarios disables the
  // button, which reads "Comparing…", and one read goes out, for
  // 3 months.
  api.holdScenarios = true;
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(1);
  expect(api.scenariosGets).toEqual([3]);
  await expect(show).toBeDisabled();
  await expect(show).toHaveText('Comparing…');

  // Once it is answered, the button reads "Refresh the comparison"
  // and the heading "Over 3 months, compared with the plan".
  releaseHeldScenarios(api);
  api.holdScenarios = false;
  await expect(show).toBeEnabled();
  await expect(show).toHaveText('Refresh the comparison');
  await expect(heading).toHaveText('Over 3 months, compared with the plan');
  await expect(rows).toHaveCount(3);

  // The table's first row reads "Plan", "$6,073,300", "—",
  // "$9,363,000", "—", "0" and "1".
  await expect(rows.nth(0).locator('td')).toHaveText([
    'Plan',
    '$6,073,300',
    '—',
    '$9,363,000',
    '—',
    '0',
    '1',
  ]);

  // The second names "Peak season" ...
  const peakName = await rows.nth(1).locator('td').first().evaluate((cell) => {
    const clone = cell.cloneNode(true);
    const levers = clone.querySelector('[data-testid="sop-scenarios-levers"]');
    if (levers) {
      clone.removeChild(levers);
    }
    return (clone.textContent || '').trim();
  });
  expect(peakName).toBe('Peak season');
  // ... its levers read "Service level 95.0% · Demand × 1.50", and
  // its figures read "$9,109,950", "+$3,036,650", "$11,245,000",
  // "+$1,882,000", "1" and "2".
  await expect(rows.nth(1).locator('[data-testid="sop-scenarios-levers"]')).toHaveText(
    'Service level 95.0% · Demand × 1.50',
  );
  await expect(rows.nth(1).locator('td').nth(1)).toHaveText('$9,109,950');
  await expect(rows.nth(1).locator('td').nth(2)).toHaveText('+$3,036,650');
  await expect(rows.nth(1).locator('td').nth(3)).toHaveText('$11,245,000');
  await expect(rows.nth(1).locator('td').nth(4)).toHaveText('+$1,882,000');
  await expect(rows.nth(1).locator('td').nth(5)).toHaveText('1');
  await expect(rows.nth(1).locator('td').nth(6)).toHaveText('2');

  // The third names "Broken lever", its levers read "Same as the
  // plan", and its figures cell reads "Could not be compared:
  // service level out of range".
  const brokenName = await rows.nth(2).locator('td').first().evaluate((cell) => {
    const clone = cell.cloneNode(true);
    const levers = clone.querySelector('[data-testid="sop-scenarios-levers"]');
    if (levers) {
      clone.removeChild(levers);
    }
    return (clone.textContent || '').trim();
  });
  expect(brokenName).toBe('Broken lever');
  await expect(rows.nth(2).locator('[data-testid="sop-scenarios-levers"]')).toHaveText(
    'Same as the plan',
  );
  await expect(rows.nth(2).locator('td').nth(1)).toHaveText(
    'Could not be compared: service level out of range',
  );

  // Below the table: "Showing the newest 2 of 5 saved scenarios."
  await expect(moreNote).toHaveText('Showing the newest 2 of 5 saved scenarios.');

  // Choosing the horizon "6 months" reads the review for 6 months,
  // and the month table shows again.
  await page.selectOption('[data-testid="sop-months"]', '6');
  await expect(monthTable).toBeVisible();
  expect(api.reviewGets).toEqual([3, 6]);

  // The comparison still shows its three rows and its heading still
  // says 3 months, and no comparison read goes out.
  await expect(rows).toHaveCount(3);
  await expect(heading).toHaveText('Over 3 months, compared with the plan');
  expect(api.scenariosGets).toEqual([3]);

  // Refresh the comparison then reads it for 6 months, and the
  // heading reads "Over 6 months, compared with the plan".
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(2);
  expect(api.scenariosGets).toEqual([3, 6]);
  await expect(heading).toHaveText('Over 6 months, compared with the plan');
  await expect(rows).toHaveCount(3);

  // With no scenarios, Refresh shows "No saved scenarios yet. Save
  // one on the Scenario screen." and no table.
  api.scenariosAnswer = 'empty';
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(3);
  await expect(emptyNote).toHaveText('No saved scenarios yet. Save one on the Scenario screen.');
  await expect(table).toHaveCount(0);

  // With a 500, Refresh shows "Couldn't load the scenario
  // comparison: Internal Server Error.", and the month table still
  // shows.
  api.scenariosAnswer = 'error';
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(4);
  await expect(errorNote).toHaveText(
    'Couldn\u2019t load the scenario comparison: Internal Server Error.',
  );
  await expect(monthTable).toBeVisible();

  // With the reads held, Refresh disables the button.
  api.holdScenarios = true;
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(5);
  expect(api.scenariosGets).toEqual([3, 6, 6, 6, 6]);
  await expect(show).toBeDisabled();

  // window.Sop.reset() brings the section back to its first state:
  // the button is enabled and reads "Compare saved scenarios", with
  // no error and no empty note.
  await page.evaluate(() => {
    window.Sop.reset();
  });
  await expect(show).toBeEnabled();
  await expect(show).toHaveText('Compare saved scenarios');
  await expect(errorNote).toHaveCount(0);
  await expect(emptyNote).toHaveCount(0);
  await expect(heading).toHaveCount(0);
  await expect(table).toHaveCount(0);

  // Once the held read is answered, the section still shows no
  // heading and no table, and its button is enabled and reads
  // "Compare saved scenarios" — the answer arrived after the reset
  // and is discarded.
  releaseHeldScenarios(api);
  api.holdScenarios = false;
  await expect(heading).toHaveCount(0);
  await expect(table).toHaveCount(0);
  await expect(show).toBeEnabled();
  await expect(show).toHaveText('Compare saved scenarios');
  expect(api.heldScenarios).toEqual([]);

  // The comparison answer goes back to the full one for the reads
  // that follow.
  api.scenariosAnswer = 'full';

  // window.Sop.activate() reads the review again, for 3 months, and
  // the month table shows.
  await page.evaluate(() => {
    window.Sop.activate();
  });
  await expect(monthTable).toBeVisible();
  expect(api.reviewGets).toEqual([3, 6, 3]);

  // Compare saved scenarios then reads the comparison for 3 months
  // and shows its three rows.
  await show.click();
  await expect.poll(() => api.scenariosGets.length).toBe(6);
  await expect(rows).toHaveCount(3);
  await expect(heading).toHaveText('Over 3 months, compared with the plan');

  // The comparison reads went out for 3, 6, 6, 6, 6 and 3 months,
  // in that order; no demand-signals read went out, and the page
  // raises no error.
  expect(api.scenariosGets).toEqual([3, 6, 6, 6, 6, 3]);
  expect(api.signalsGets).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- Without it -------------------------------------------------------

  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/sop-scenarios.js', (route) => route.abort());
  const bareApi = await mockSopApi(bare);
  await bootAs(bare, '/#/sop', 'admin');

  // The month table, the Demand signals section and the Sign-offs
  // section show ...
  await expect(bare.locator('[data-testid="sop-table"]')).toBeVisible();
  await expect(bare.locator('[data-testid="sop-signals"]')).toBeVisible();
  await expect(bare.locator('[data-testid="sop-history"]')).toBeVisible();
  // ... the last two the last sections of the review body, with no
  // Scenarios section ...
  const bareLastTwoSections = await bare.evaluate(() => {
    const body = document.querySelector('#sop-root .sop-body');
    if (!body) {
      return null;
    }
    const sections = Array.from(body.querySelectorAll('section'));
    if (sections.length < 2) {
      return null;
    }
    return sections.slice(-2).map((el) => el.getAttribute('data-testid'));
  });
  expect(bareLastTwoSections).toEqual(['sop-signals', 'sop-history']);
  await expect(bare.locator('[data-testid="sop-scenarios"]')).toHaveCount(0);
  // ... and no window.SopPanels.scenarios.
  const bareScenariosRegistered = await bare.evaluate(
    () => Boolean(window.SopPanels && window.SopPanels.scenarios),
  );
  expect(bareScenariosRegistered).toBe(false);

  // Choosing the horizon "6 months" reads the review for 6 months,
  // and the month table shows again.
  await bare.selectOption('[data-testid="sop-months"]', '6');
  await expect(bare.locator('[data-testid="sop-table"]')).toBeVisible();
  expect(bareApi.reviewGets).toEqual([3, 6]);

  // Show demand signals sends one read, and the signals table shows
  // its two rows.
  await bare.click('[data-testid="sop-signals-show"]');
  await expect.poll(() => bareApi.signalsGets.length).toBe(1);
  await expect(bare.locator('[data-testid="sop-signals-table"] tbody tr')).toHaveCount(2);

  // No comparison read goes out, and the page raises no error.
  expect(bareApi.scenariosGets).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source ------------------------------------------------

  // The view on disk declares none of the six functions the panel
  // module takes over ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sop.js'), 'utf8');
  const movedFunctions = [
    'loadScenarios',
    'scenariosHtml',
    'scenariosAnswerHtml',
    'planRowHtml',
    'leversText',
    'scenarioRowHtml',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(false);
  }
  // ... and it no longer names any of the section's seven
  // constants, four state fields or its sequence.
  const removedNames = [
    'SCENARIOS_PATH',
    'SCENARIOS_TITLE',
    'SCENARIOS_SHOW',
    'SCENARIOS_REFRESH',
    'SCENARIOS_BUSY',
    'SCENARIOS_ERROR',
    'SCENARIOS_SAME_AS_PLAN',
    'scenariosAnswer',
    'scenariosError',
    'scenariosLoaded',
    'scenariosPending',
    'scenariosSeq',
  ];
  for (const name of removedNames) {
    expect(new RegExp('\\b' + name + '\\b').test(viewSource), name).toBe(false);
  }
});
