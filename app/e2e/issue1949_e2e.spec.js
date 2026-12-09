// E2E proof for issue 1949.
//
// One test walks the saved-scenario journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch, opens #/scenario through the URL
// hash and waits for the page's own GET /api/scenarios, which answers
// 200 with an empty list on the fresh database. Once settled, the
// saved-scenarios select holds only its placeholder ("Load a saved
// scenario…"), Delete is disabled and the empty prompt invites the
// levers to be set and the scenario run.
//
// The journey runs the scenario: it fills the target service level
// with 95, the demand change with 50 and the lead-time change with
// 20, and clicks Run with the POST /api/scenarios/simulate armed
// before the click. The request body is exactly
// {"service_level": 0.95, "demand_multiplier": 1.5,
// "lead_time_multiplier": 1.2}; the answer's summary.levers echoes
// it, its service_level_by_class is null, it holds at least one
// item-site row and its three reorder-point counts and its two
// unit-delta totals are the rows' figures summed. Once settled, the
// summary reads the two dollar figures with cents, the two unit
// totals signed with a leading + or -, the three counts, and the
// table holds the header row and one row per answer row in order:
// item, site, the baseline and scenario reorder points as whole
// units and the signed unit change.
//
// The journey saves the levers under the name "E2E stress": the POST
// /api/scenarios armed before the Save click answers 201, its body
// exactly the name and the three levers, and its answer holds a new
// id, the name, the levers and a created_at timestamp; the refreshed
// GET /api/scenarios answers 200 with exactly the stored scenario.
// Once settled, the message reads Saved, the select holds the
// placeholder and the new scenario (selected), Delete is enabled and
// the three lever fields still read 95, 50 and 20.
//
// Then it opens #/sop through the URL hash, waits for the page's own
// GET /api/sop/review (200) and settles, where the Scenarios section
// shows its "Compare saved scenarios" button and no table. Clicking
// the button sends GET /api/sop/scenarios with months 3: the
// baseline is the plan — the review months' demand value and total
// spend summed to the cent, and the review's over-budget and
// short-with-plan month counts — and the one scenario is the stored
// one (its id, name and levers, no error): its demand value is the
// plan's times 1.5 to the dollar and its two deltas are its figures
// less the plan's to the cent. Once settled, the heading reads "Over
// 3 months, compared with the plan", the button reads "Refresh the
// comparison", the levers line reads "Service level 95.0% · Demand ×
// 1.50 · Lead time × 1.20" and the table holds the header row, the
// Plan row (whole dollars, an em dash per change, the two counts)
// and the scenario's row (its name and levers line as one cell, its
// figures, its signed changes and its two counts).
//
// The journey deletes the scenario: back on #/scenario (the list
// answering 200 with exactly the stored scenario) it picks the
// scenario's id in the select — the three lever fields read 95, 50
// and 20 — and clicks Delete with the DELETE
// /api/scenarios/<id> (204) and the refreshed list (an empty 200)
// armed before the click. Once settled, the message reads Deleted,
// the select holds only the placeholder and Delete is disabled.
//
// Finally it opens #/sop once more and reads the comparison again on
// the button, with the same checks of the read and the plan: now the
// answer's scenarios_total is 0 and its scenarios is empty, and its
// baseline equals the first comparison's — deleting a scenario
// changes nothing in the plan. Once settled, the empty note reads
// "No saved scenarios yet. Save one on the Scenario screen." with
// its link to #/scenario, and there is no table and no levers line.
//
// The figures read as the screens write them: money with cents as US
// dollars ($1,489.56), the way Intl.NumberFormat('en-US',
// {style: 'currency', currency: 'USD'}) writes it; whole units,
// rounded, with thousands separators; a signed unit figure, rounded,
// with a leading + or -, and 0 when it rounds to zero; whole dollars,
// rounded ($13,965); and a dollar change, rounded, with a leading +$
// or -$ (No change when it rounds to zero). A table's cells are, for
// each tr in order, the trimmed text of its th and td cells in order.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The levers the journey sets: the field values and the wire values
// the screen derives from them (the percentage/100, 1 + change/100).
const LEVER_INPUTS = {
  serviceLevel: '95',
  demandChange: '50',
  leadTimeChange: '20',
};
const LEVERS = {
  service_level: 0.95,
  demand_multiplier: 1.5,
  lead_time_multiplier: 1.2,
};
// The saved scenario's name: unique to this proof.
const SCENARIO_NAME = 'E2E stress';
// The saved-scenarios select's placeholder option.
const PLACEHOLDER_OPTION = { value: '', text: 'Load a saved scenario\u2026' };
// The em dash the screens render for a missing figure, and the
// scenario's levers line on the comparison.
const EM_DASH = '\u2014';
const LEVERS_LINE =
  'Service level 95.0% \u00b7 Demand \u00d7 1.50 \u00b7 Lead time \u00d7 1.20';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;

// The page's own saved-scenario list read.
function isScenarioListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/scenarios'
  );
}

// The page's own scenario run.
function isScenarioSimulate(response) {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/scenarios/simulate'
  );
}

// The page's own scenario save.
function isScenarioSave(response) {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/scenarios'
  );
}

// The page's own delete of one stored scenario.
function isScenarioDelete(scenarioId) {
  return (response) =>
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname ===
      '/api/scenarios/' + encodeURIComponent(scenarioId);
}

// The page's own S&OP review read.
function isSopReviewRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/review'
  );
}

// The page's own scenarios comparison read.
function isSopScenariosRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/scenarios'
  );
}

const US_DOLLARS = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

// Money with cents as US dollars, the way the Scenario screen's
// currency formatter writes it (1489.56 -> "$1,489.56").
function moneyWithCents(value) {
  return US_DOLLARS.format(value);
}

// Whole units with thousands separators (10460.7 -> "10,461").
function wholeUnits(value) {
  return Math.round(value).toLocaleString('en-US');
}

// A signed unit figure (12345 -> "+12,345", -678.4 -> "-678",
// 0.2 -> "0").
function signedUnits(value) {
  const rounded = Math.round(value);
  const digits = Math.abs(rounded).toLocaleString('en-US');
  if (rounded > 0) {
    return '+' + digits;
  }
  if (rounded < 0) {
    return '-' + digits;
  }
  return '0';
}

// Whole dollars with separators (13964.6 -> "$13,965").
function wholeDollars(value) {
  return '$' + Math.round(value).toLocaleString('en-US');
}

// A dollar change (1000 -> "+$1,000", -5678.4 -> "-$5,678",
// 0.2 -> "No change").
function dollarChange(value) {
  const rounded = Math.round(value);
  if (rounded === 0) {
    return 'No change';
  }
  return (rounded > 0 ? '+$' : '-$') + Math.abs(rounded).toLocaleString('en-US');
}

// The trimmed text of the element holding the testid.
async function textOf(page, testId) {
  return (
    await page.locator('[data-testid="' + testId + '"]').textContent()
  ).trim();
}

// The saved-scenarios select's options, value and text each.
async function savedSelectOptions(page) {
  return page
    .locator('[data-testid="scenario-saved-select"] option')
    .evaluateAll((options) =>
      options.map((option) => ({
        value: option.value,
        text: option.textContent.trim(),
      }))
    );
}

// The saved-scenarios select's current value.
async function savedSelectValue(page) {
  return page.$eval(
    '[data-testid="scenario-saved-select"]',
    (select) => select.value
  );
}

// A table's cells: for each tr in order, the trimmed text of its th
// and td cells in order.
async function tableCells(page, testId) {
  return page
    .locator('[data-testid="' + testId + '"]')
    .locator('tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.querySelectorAll('th, td')).map((cell) =>
          cell.textContent.trim()
        )
      )
    );
}

// A figure the proof sums or formats: a finite number. A null would
// be coerced to 0 — passing the checks a missing figure must fail —
// or crash the counting that reads it, so each such figure is
// checked before it is summed.
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// The comparison's baseline is the plan: the review months' demand
// value and total spend summed, to the cent, and the review's two
// month counts.
function expectBaselineIsPlan(baseline, review, label) {
  // The sums and counts below read every month's figures and the
  // baseline's: a null figure would be coerced to 0 and pass, and a
  // missing site list would crash the short-with-plan count, so each
  // must stand as the read gave it.
  for (const month of review.months) {
    expect(
      isFiniteNumber(month.demand_value),
      label + ' month ' + month.month + ' demand value must be a number'
    ).toBe(true);
    expect(
      isFiniteNumber(month.total_spend),
      label + ' month ' + month.month + ' total spend must be a number'
    ).toBe(true);
    expect(
      Array.isArray(month.sites_short_planned),
      label + ' month ' + month.month + ' sites_short_planned must be a list'
    ).toBe(true);
  }
  expect(
    isFiniteNumber(baseline.demand_value),
    label + ' baseline demand value must be a number'
  ).toBe(true);
  expect(
    isFiniteNumber(baseline.total_spend),
    label + ' baseline total spend must be a number'
  ).toBe(true);
  const planDemand = review.months.reduce(
    (sum, month) => sum + month.demand_value,
    0
  );
  const planSpend = review.months.reduce(
    (sum, month) => sum + month.total_spend,
    0
  );
  expect(
    Math.round(baseline.demand_value * 100),
    label + " baseline demand value must be the plan's, to the cent"
  ).toBe(Math.round(planDemand * 100));
  expect(
    Math.round(baseline.total_spend * 100),
    label + " baseline total spend must be the plan's, to the cent"
  ).toBe(Math.round(planSpend * 100));
  expect(
    baseline.months_over_budget,
    label + ' baseline must count the review months over budget'
  ).toBe(review.months.filter((month) => month.over_budget).length);
  expect(
    baseline.months_short_planned,
    label + ' baseline must count the review months short with plan'
  ).toBe(
    review.months.filter((month) => month.sites_short_planned.length > 0)
      .length
  );
  return { planDemand, planSpend };
}

test('issue1949 e2e', async ({ page, request }) => {
  // The sign-in, the scenario reads, the run, the save, the two
  // comparisons and the delete get the room a slow gate stack can
  // need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // ------------------- The Scenario screen, before saving -------------------

  // Open #/scenario through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the view's own /api/ traffic.
  // The wait is armed before the hash changes.
  const listReadPromise = page.waitForResponse(isScenarioListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/scenario';
  });
  await page.waitForSelector('#view-scenario', { state: 'visible' });
  const listRead = await listReadPromise;
  expect(
    listRead.status(),
    'the GET /api/scenarios must answer 200'
  ).toBe(200);
  expect(
    await listRead.json(),
    'the fresh database must hold no saved scenario'
  ).toEqual([]);
  await settled(page);

  // The saved-scenarios control reads the empty state: the select
  // holds only its placeholder, Delete is disabled and the empty
  // prompt invites the run.
  expect(
    await savedSelectOptions(page),
    'the select must hold only the placeholder'
  ).toEqual([PLACEHOLDER_OPTION]);
  expect(
    await page.locator('[data-testid="scenario-delete"]').isDisabled(),
    'Delete must be disabled while nothing is selected'
  ).toBe(true);
  expect(
    await textOf(page, 'scenario-empty'),
    'the empty prompt must invite the run'
  ).toBe(
    'Set the levers and run the scenario to see how the reorder plan would change.'
  );

  // ------------------------------- The run ----------------------------------

  // Set the three levers and click Run: the simulate is armed before
  // the click.
  await page.fill(
    '[data-testid="scenario-service-level"]',
    LEVER_INPUTS.serviceLevel
  );
  await page.fill(
    '[data-testid="scenario-demand-change"]',
    LEVER_INPUTS.demandChange
  );
  await page.fill(
    '[data-testid="scenario-lead-time-change"]',
    LEVER_INPUTS.leadTimeChange
  );
  const simulatePromise = page.waitForResponse(isScenarioSimulate, {
    timeout: READ_TIMEOUT,
  });
  await page.click('[data-testid="scenario-run"]');
  const simulate = await simulatePromise;
  expect(
    simulate.status(),
    'the POST /api/scenarios/simulate must answer 200'
  ).toBe(200);
  const sentLevers = JSON.parse(simulate.request().postData());
  expect(sentLevers, 'the run must carry exactly the three levers').toEqual(
    LEVERS
  );

  // The answer: the summary echoes the sent levers, carries no
  // per-class mapping, and its counts and its two unit-delta totals
  // are the rows' figures.
  const answer = await simulate.json();
  expect(answer.summary.levers, 'the summary must echo the sent levers').toEqual(
    LEVERS
  );
  expect(
    answer.summary.service_level_by_class,
    'the run sent no per-class mapping'
  ).toBeNull();
  expect(
    Array.isArray(answer.item_sites) && answer.item_sites.length >= 1,
    'the answer must hold at least one item-site row'
  ).toBe(true);
  expect(
    answer.summary.item_sites,
    'the summary must count the rows'
  ).toBe(answer.item_sites.length);
  // Each of the three counts must be a number: a null would be
  // coerced to 0 and still add up to the row count.
  for (const name of [
    'reorder_point_up',
    'reorder_point_down',
    'reorder_point_unchanged',
  ]) {
    expect(
      isFiniteNumber(answer.summary[name]),
      'the summary ' + name + ' must be a number'
    ).toBe(true);
  }
  expect(
    answer.summary.reorder_point_up +
      answer.summary.reorder_point_down +
      answer.summary.reorder_point_unchanged,
    'the three counts must add up to the row count'
  ).toBe(answer.item_sites.length);
  expect(
    answer.summary.reorder_point_units_delta_total,
    "the reorder-point total must be the rows' deltas summed"
  ).toBe(
    answer.item_sites.reduce((sum, row) => sum + row.reorder_point_units_delta, 0)
  );
  expect(
    answer.summary.safety_stock_units_delta_total,
    "the safety-stock total must be the rows' deltas summed"
  ).toBe(
    answer.item_sites.reduce((sum, row) => sum + row.safety_stock_units_delta, 0)
  );

  await settled(page);

  // The summary reads the answer's figures the way the screen writes
  // them, and the table holds the header row and one row per answer
  // row, in order.
  expect(
    await textOf(page, 'scenario-dollar-impact'),
    'the safety-stock investment must read as money with cents'
  ).toBe(moneyWithCents(answer.summary.dollar_impact));
  expect(
    await textOf(page, 'scenario-pipeline-impact'),
    'the pipeline must read as money with cents'
  ).toBe(moneyWithCents(answer.summary.pipeline_dollar_impact));
  expect(
    await textOf(page, 'scenario-rp-total'),
    'the reorder-point total must read as a signed unit figure'
  ).toBe(signedUnits(answer.summary.reorder_point_units_delta_total));
  expect(
    await textOf(page, 'scenario-ss-total'),
    'the safety-stock total must read as a signed unit figure'
  ).toBe(signedUnits(answer.summary.safety_stock_units_delta_total));
  expect(
    await textOf(page, 'scenario-count-up'),
    "the up count must read the summary's"
  ).toBe(wholeUnits(answer.summary.reorder_point_up));
  expect(
    await textOf(page, 'scenario-count-down'),
    "the down count must read the summary's"
  ).toBe(wholeUnits(answer.summary.reorder_point_down));
  expect(
    await textOf(page, 'scenario-count-unchanged'),
    "the unchanged count must read the summary's"
  ).toBe(wholeUnits(answer.summary.reorder_point_unchanged));
  expect(
    await tableCells(page, 'scenario-table'),
    'the table must hold the header and one row per answer row, in order'
  ).toEqual([
    [
      'Item',
      'Site',
      'Baseline RPO (units)',
      'Scenario RPO (units)',
      'RPO change (units)',
    ],
    ...answer.item_sites.map((row) => [
      row.item_code,
      row.site_code,
      wholeUnits(row.baseline.reorder_point_units),
      wholeUnits(row.scenario.reorder_point_units),
      signedUnits(row.reorder_point_units_delta),
    ]),
  ]);

  // ------------------------------- The save ---------------------------------

  // Name the levers and click Save: the POST and the refreshed list
  // are armed before the click.
  await page.fill('[data-testid="scenario-name"]', SCENARIO_NAME);
  const savePromise = page.waitForResponse(isScenarioSave, {
    timeout: READ_TIMEOUT,
  });
  const listAfterSavePromise = page.waitForResponse(isScenarioListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.click('[data-testid="scenario-save"]');
  const save = await savePromise;
  expect(save.status(), 'the POST /api/scenarios must answer 201').toBe(201);
  expect(
    JSON.parse(save.request().postData()),
    'the save must carry exactly the name and the three levers'
  ).toEqual({ name: SCENARIO_NAME, ...LEVERS });
  const created = await save.json();
  expect(
    typeof created.id === 'string' && created.id !== '',
    'the answer must hold a new id'
  ).toBe(true);
  expect(created.name, 'the answer must hold the name').toBe(SCENARIO_NAME);
  expect(
    created.service_level,
    'the answer must hold the service level'
  ).toBe(LEVERS.service_level);
  expect(
    created.demand_multiplier,
    'the answer must hold the demand multiplier'
  ).toBe(LEVERS.demand_multiplier);
  expect(
    created.lead_time_multiplier,
    'the answer must hold the lead-time multiplier'
  ).toBe(LEVERS.lead_time_multiplier);
  expect(
    typeof created.created_at === 'string' &&
      created.created_at !== '' &&
      !Number.isNaN(Date.parse(created.created_at)),
    'the answer must hold a created_at timestamp'
  ).toBe(true);
  const listAfterSave = await listAfterSavePromise;
  expect(listAfterSave.status(), 'the refreshed list must answer 200').toBe(200);
  expect(
    await listAfterSave.json(),
    'the list must hold exactly the stored scenario'
  ).toEqual([created]);

  await settled(page);

  expect(
    await textOf(page, 'scenario-save-msg'),
    'the message must read Saved'
  ).toBe('Saved');
  expect(
    await savedSelectOptions(page),
    'the select must hold the placeholder and the new scenario'
  ).toEqual([
    PLACEHOLDER_OPTION,
    { value: created.id, text: SCENARIO_NAME },
  ]);
  expect(
    await savedSelectValue(page),
    'the select must hold the new scenario'
  ).toBe(created.id);
  expect(
    await page.locator('[data-testid="scenario-delete"]').isDisabled(),
    'Delete must be enabled while a scenario is selected'
  ).toBe(false);
  expect(
    await page.inputValue('[data-testid="scenario-service-level"]'),
    'the service level must still read 95'
  ).toBe(LEVER_INPUTS.serviceLevel);
  expect(
    await page.inputValue('[data-testid="scenario-demand-change"]'),
    'the demand change must still read 50'
  ).toBe(LEVER_INPUTS.demandChange);
  expect(
    await page.inputValue('[data-testid="scenario-lead-time-change"]'),
    'the lead-time change must still read 20'
  ).toBe(LEVER_INPUTS.leadTimeChange);

  // ----------------------------- The comparison -----------------------------

  // Open #/sop through the URL hash: the review read is armed before
  // the hash changes.
  const reviewPromise = page.waitForResponse(isSopReviewRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/sop';
  });
  await page.waitForSelector('#view-sop', { state: 'visible' });
  const review = await reviewPromise;
  expect(review.status(), 'the GET /api/sop/review must answer 200').toBe(200);
  const reviewBody = await review.json();
  await settled(page);

  // The Scenarios section shows its compare button and no table.
  expect(
    await textOf(page, 'sop-scenarios-show'),
    'the button must read Compare saved scenarios'
  ).toBe('Compare saved scenarios');
  expect(
    await page.locator('[data-testid="sop-scenarios-table"]').count(),
    'no table before a comparison'
  ).toBe(0);

  // Click the button: the comparison read is armed before the click.
  const comparePromise = page.waitForResponse(isSopScenariosRead, {
    timeout: READ_TIMEOUT,
  });
  await page.click('[data-testid="sop-scenarios-show"]');
  const compare = await comparePromise;
  expect(compare.status(), 'the GET /api/sop/scenarios must answer 200').toBe(
    200
  );
  expect(
    new URL(compare.url()).searchParams.get('months'),
    'the comparison must ask for the chosen horizon'
  ).toBe('3');
  const compareBody = await compare.json();
  expect(compareBody.horizon_months, 'the answer must name the horizon').toBe(
    3
  );
  const { planDemand } = expectBaselineIsPlan(
    compareBody.baseline,
    reviewBody,
    'the comparison '
  );
  expect(
    compareBody.scenarios_total,
    'the answer must count the one stored scenario'
  ).toBe(1);
  expect(compareBody.scenarios.length, 'the answer must hold one scenario').toBe(
    1
  );
  const entry = compareBody.scenarios[0];
  expect(entry.id, 'the scenario must be the stored one').toBe(created.id);
  expect(entry.name, 'the scenario must carry the stored name').toBe(
    SCENARIO_NAME
  );
  expect(
    entry.service_level,
    'the scenario must carry the stored service level'
  ).toBe(LEVERS.service_level);
  expect(
    entry.demand_multiplier,
    'the scenario must carry the stored demand multiplier'
  ).toBe(LEVERS.demand_multiplier);
  expect(
    entry.lead_time_multiplier,
    'the scenario must carry the stored lead-time multiplier'
  ).toBe(LEVERS.lead_time_multiplier);
  expect(entry.error, 'the scenario must have compared').toBeNull();
  expect(
    Math.round(entry.demand_value),
    "the scenario demand value must be the plan's times 1.5, to the dollar"
  ).toBe(Math.round(planDemand * 1.5));
  expect(
    Math.round(entry.demand_value_delta * 100),
    "the demand delta must be the scenario's figure less the plan's, to the cent"
  ).toBe(Math.round((entry.demand_value - compareBody.baseline.demand_value) * 100));
  expect(
    Math.round(entry.total_spend_delta * 100),
    "the spend delta must be the scenario's figure less the plan's, to the cent"
  ).toBe(
    Math.round((entry.total_spend - compareBody.baseline.total_spend) * 100)
  );

  await settled(page);

  expect(
    await textOf(page, 'sop-scenarios-heading'),
    'the heading must name the horizon'
  ).toBe('Over 3 months, compared with the plan');
  expect(
    await textOf(page, 'sop-scenarios-show'),
    'the button must read Refresh the comparison'
  ).toBe('Refresh the comparison');
  expect(
    await textOf(page, 'sop-scenarios-levers'),
    'the levers line must name the three levers'
  ).toBe(LEVERS_LINE);
  expect(
    await page.locator('[data-testid="sop-scenarios-more"]').count(),
    'one scenario is all stored, so no more note'
  ).toBe(0);
  expect(
    await page.locator('[data-testid="sop-scenarios-empty"]').count(),
    'a stored scenario means no empty note'
  ).toBe(0);
  expect(
    await tableCells(page, 'sop-scenarios-table'),
    'the table must hold the header, the Plan row and the scenario row'
  ).toEqual([
    [
      'Scenario',
      'Demand value',
      'Change',
      'Total spend',
      'Change',
      'Months over budget',
      'Months short with plan',
    ],
    [
      'Plan',
      wholeDollars(compareBody.baseline.demand_value),
      EM_DASH,
      wholeDollars(compareBody.baseline.total_spend),
      EM_DASH,
      wholeUnits(compareBody.baseline.months_over_budget),
      wholeUnits(compareBody.baseline.months_short_planned),
    ],
    [
      SCENARIO_NAME + LEVERS_LINE,
      wholeDollars(entry.demand_value),
      dollarChange(entry.demand_value_delta),
      wholeDollars(entry.total_spend),
      dollarChange(entry.total_spend_delta),
      wholeUnits(entry.months_over_budget),
      wholeUnits(entry.months_short_planned),
    ],
  ]);

  // ------------------------------- The delete --------------------------------

  // Back to #/scenario through the URL hash: the list read is armed
  // before the hash changes.
  const listBeforeDeletePromise = page.waitForResponse(isScenarioListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/scenario';
  });
  await page.waitForSelector('#view-scenario', { state: 'visible' });
  const listBeforeDelete = await listBeforeDeletePromise;
  expect(listBeforeDelete.status(), 'the list must answer 200').toBe(200);
  expect(
    await listBeforeDelete.json(),
    'the list must hold exactly the stored scenario'
  ).toEqual([created]);
  await settled(page);

  // Change the three lever fields first: they still hold the saved
  // levers from the save, so only the pick can put them back.
  await page.fill('[data-testid="scenario-service-level"]', '90');
  await page.fill('[data-testid="scenario-demand-change"]', '0');
  await page.fill('[data-testid="scenario-lead-time-change"]', '0');
  expect(
    await page.inputValue('[data-testid="scenario-service-level"]'),
    'the service level must read 90 before the pick'
  ).toBe('90');

  // Pick the scenario: the three lever fields read it back.
  await page.selectOption('[data-testid="scenario-saved-select"]', created.id);
  expect(
    await page.inputValue('[data-testid="scenario-service-level"]'),
    'the service level must read back 95'
  ).toBe(LEVER_INPUTS.serviceLevel);
  expect(
    await page.inputValue('[data-testid="scenario-demand-change"]'),
    'the demand change must read back 50'
  ).toBe(LEVER_INPUTS.demandChange);
  expect(
    await page.inputValue('[data-testid="scenario-lead-time-change"]'),
    'the lead-time change must read back 20'
  ).toBe(LEVER_INPUTS.leadTimeChange);

  // Click Delete: the DELETE and the refreshed list are armed before
  // the click.
  const deletePromise = page.waitForResponse(isScenarioDelete(created.id), {
    timeout: READ_TIMEOUT,
  });
  const listAfterDeletePromise = page.waitForResponse(isScenarioListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.click('[data-testid="scenario-delete"]');
  const deleteRead = await deletePromise;
  expect(deleteRead.status(), 'the DELETE must answer 204').toBe(204);
  const listAfterDelete = await listAfterDeletePromise;
  expect(listAfterDelete.status(), 'the refreshed list must answer 200').toBe(
    200
  );
  expect(await listAfterDelete.json(), 'the list must be empty again').toEqual(
    []
  );

  await settled(page);

  expect(
    await textOf(page, 'scenario-save-msg'),
    'the message must read Deleted'
  ).toBe('Deleted');
  expect(
    await savedSelectOptions(page),
    'the select must hold only the placeholder again'
  ).toEqual([PLACEHOLDER_OPTION]);
  expect(
    await page.locator('[data-testid="scenario-delete"]').isDisabled(),
    'Delete must be disabled again'
  ).toBe(true);

  // ------------------- The comparison after the delete ----------------------

  // Open #/sop once more: the review read is armed before the hash
  // changes.
  const secondReviewPromise = page.waitForResponse(isSopReviewRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/sop';
  });
  await page.waitForSelector('#view-sop', { state: 'visible' });
  const secondReview = await secondReviewPromise;
  expect(secondReview.status(), 'the review must answer 200 again').toBe(200);
  const secondReviewBody = await secondReview.json();
  await settled(page);

  // Read the comparison again on the button, with the same checks of
  // the read and the plan.
  const secondComparePromise = page.waitForResponse(isSopScenariosRead, {
    timeout: READ_TIMEOUT,
  });
  await page.click('[data-testid="sop-scenarios-show"]');
  const secondCompare = await secondComparePromise;
  expect(
    secondCompare.status(),
    'the comparison must answer 200 again'
  ).toBe(200);
  expect(
    new URL(secondCompare.url()).searchParams.get('months'),
    'the comparison must ask for the chosen horizon again'
  ).toBe('3');
  const secondCompareBody = await secondCompare.json();
  expect(
    secondCompareBody.horizon_months,
    'the answer must name the horizon again'
  ).toBe(3);
  expectBaselineIsPlan(
    secondCompareBody.baseline,
    secondReviewBody,
    'the comparison after the delete '
  );
  expect(
    secondCompareBody.scenarios_total,
    'the delete leaves no stored scenario'
  ).toBe(0);
  expect(secondCompareBody.scenarios, 'the delete leaves no scenarios').toEqual(
    []
  );
  expect(
    secondCompareBody.baseline,
    'deleting a scenario changes nothing in the plan'
  ).toEqual(compareBody.baseline);

  await settled(page);

  expect(
    await textOf(page, 'sop-scenarios-empty'),
    'the empty note must invite the save'
  ).toBe('No saved scenarios yet. Save one on the Scenario screen.');
  expect(
    await page
      .locator('[data-testid="sop-scenarios-empty"] a')
      .getAttribute('href'),
    "the note's link must point at the Scenario screen"
  ).toBe('#/scenario');
  expect(
    await page.locator('[data-testid="sop-scenarios-table"]').count(),
    'no table without scenarios'
  ).toBe(0);
  expect(
    await page.locator('[data-testid="sop-scenarios-levers"]').count(),
    'no levers line without scenarios'
  ).toBe(0);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
