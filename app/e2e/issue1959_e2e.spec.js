// E2E proof for issue 1959.
//
// One test walks the DDMRP buffer journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch and, from then on, records the
// method and path of every /api/ request the page sends. It opens
// #/buffers through the URL hash, the waits on the page's own
// GET /api/ddmrp/plan, GET /api/ddmrp/adjustments and
// GET /api/ddmrp/candidates armed before the hash changes, and waits
// for #view-buffers to be visible.
//
// Before anything is stored the plan answers 200 with no rows, the
// adjustments 200 with none, and the candidates 200 with a row for
// the pair E2E-A at MAIN — the suggestion. The screen shows its
// empty state, headed "No buffers yet", holds no buffers table,
// reads "No planned adjustments." and spells the suggestions table
// from the candidates answer.
//
// The journey designates the pair: its Designate button sends PUT
// /api/ddmrp/buffers with exactly the pair, answered 200 naming the
// pair. The next plan answers 200 with the pair alone, status ok —
// the base row: no adjustment, the suggestion's lead time and demand
// class, the suggestion's adu as its base adu. The next candidates
// answer 200 without the pair, and the screen then holds no empty
// state, the buffers table reading the plan and the suggestions table
// the new answer.
//
// The inbox check — #/exceptions through the hash, the wait on the
// page's own GET /api/exceptions armed before the change — answers
// 200, and the screen holds one exceptions row per answer row. The
// plan row is critical, its on hand a one-decimal share of the top
// of red, and the answer holds the row keyed
// buffer_critical:E2E-A/MAIN: kind buffer_critical, severity medium,
// title "Buffer critical", the pair, view #/buffers, the plan's
// as-of, unacknowledged, its detail spelling the on hand and the
// share. The screen's row at the same place reads Medium with
// data-severity medium, contains the title and the detail, and its
// open link targets #/buffers.
//
// The journey then plans an adjustment: back on #/buffers (the wait
// on the page's own plan read armed before the hash changes) it
// fills the add form — the pair, the window from the plan's as-of
// through the day thirty days after it, factor 1.5, a note — and
// sends POST /api/ddmrp/adjustments, answered 201 with exactly the
// six fields. The next adjustments answer 200 with exactly the
// stored adjustment, and the next plan 200 with the pair alone:
// factor 1.5, the base adu_base, the adu the base adu_base times
// 1.5, the red and yellow the base zones times 1.5 and a raised top
// of red. The screen then reads the plan — the row's badge ×1.5 —
// and the adjustments section holds one stored line spelling the
// pair, the window, the factor and the note. The inbox check passes
// against the adjusted plan.
//
// The journey deletes the adjustment: back on #/buffers the Delete
// button opens the inline "Delete this adjustment?" with a Cancel,
// and after the settle the page has sent no request since the
// click. The confirm sends DELETE /api/ddmrp/adjustments/<id> with
// the stored id, answered 204; the next adjustments answer 200 with
// none, and the next plan 200 with the pair alone at factor 1, the
// base row's tops again. The screen reads the plan, "No planned
// adjustments." and no stored line.
//
// The journey then removes the buffer: the Remove button opens the
// inline "Stop buffering E2E-A / MAIN?" with a Cancel, and after the
// settle no request has gone out since the click. The confirm sends
// DELETE /api/ddmrp/buffers with the pair as query, answered 204;
// the next plan answers 200 with no rows and the next candidates 200
// with the pair again. The screen shows its empty state again, holds
// no table and spells the suggestions from the new answer.
//
// Finally the inbox, opened as before, answers 200 with no buffer_
// row for the pair, and no screen row reads "Buffer critical".
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The pair the journey buffers, at the seeded site.
const ITEM = 'E2E-A';
const SITE = 'MAIN';
const PAIR_TEXT = ITEM + ' / ' + SITE;
// The factor the journey plans, and the note the stored line reads.
const FACTOR = 1.5;
const NOTE = 'Raised for the e2e journey';
// The shared empty state's texts, as the screen shows them: its
// heading and its admin sentence. The adjustments section's own
// empty note is ADJUSTMENTS_EMPTY_TEXT, below.
const EMPTY_TITLE = 'No buffers yet';
const EMPTY_TEXT =
  'An item-site appears here, with its zones and signals, once you add it below or designate it under Suggested buffers.';
const ADJUSTMENTS_EMPTY_TEXT = 'No planned adjustments.';
// The characters the screen paints.
const EM_DASH = '\u2014';
const MIDDLE_DOT = '\u00b7';
const EN_DASH = '\u2013';
const TIMES = '\u00d7';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;

// The screen's zone and on-hand labels.
const ZONE_LABELS = { red: 'Red', yellow: 'Yellow', green: 'Green', over: 'Over' };
const ON_HAND_LABELS = {
  stocked_out: 'Stocked out',
  critical: 'Critical',
  low: 'Low',
  ok: 'OK',
};

// The page's own reads and writes, by method and path.
function isPlanRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/ddmrp/plan'
  );
}

function isAdjustmentsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/ddmrp/adjustments'
  );
}

function isCandidatesRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/ddmrp/candidates'
  );
}

function isBuffersPut(response) {
  return (
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/ddmrp/buffers'
  );
}

function isBuffersDelete(response) {
  return (
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname === '/api/ddmrp/buffers'
  );
}

function isAdjustmentsPost(response) {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/ddmrp/adjustments'
  );
}

function isAdjustmentDelete(adjustmentId) {
  return (response) =>
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname ===
      '/api/ddmrp/adjustments/' + encodeURIComponent(adjustmentId);
}

function isExceptionsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/exceptions'
  );
}

// The screen's spellings: units rounded with en-US thousands
// separators, dollars the same after a $, and the factor the way
// String() writes it after rounding to four decimals — 1.5 reads
// 1.5.
function units(value) {
  return Math.round(value).toLocaleString('en-US');
}

function dollars(value) {
  return '$' + Math.round(value).toLocaleString('en-US');
}

function factorText(value) {
  return String(Math.round(value * 1e4) / 1e4);
}

// The tops line under a plan row's zone bar, in units.
function topsText(row) {
  return (
    'TOR ' +
    units(row.top_of_red) +
    ' ' +
    MIDDLE_DOT +
    ' TOY ' +
    units(row.top_of_yellow) +
    ' ' +
    MIDDLE_DOT +
    ' TOG ' +
    units(row.top_of_green)
  );
}

// A table's cells: for each tr in order, the trimmed text of its th
// and td cells in order.
async function tableCells(table) {
  const rows = table.locator('tr');
  const rowCount = await rows.count();
  const cells = [];
  for (let i = 0; i < rowCount; i += 1) {
    const rowCells = rows.nth(i).locator('th, td');
    const cellCount = await rowCells.count();
    const rowTexts = [];
    for (let j = 0; j < cellCount; j += 1) {
      const text = await rowCells.nth(j).textContent();
      rowTexts.push(text === null || text === undefined ? '' : text.trim());
    }
    cells.push(rowTexts);
  }
  return cells;
}

// The pair's place in a candidates answer's rows (-1 without it).
function pairIndex(rows) {
  return rows.findIndex(
    (row) => row && row.item_code === ITEM && row.site_code === SITE
  );
}

// The ISO date plus the whole number of days, as YYYY-MM-DD.
function daysAfter(isoDate, days) {
  const date = new Date(isoDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// The buffers screen against a plan answer that holds one row: the
// filter buttons, the table's two rows and the body row's own
// marks.
async function expectBuffersTable(page, plan) {
  const row = plan.rows[0];
  const summary = plan.summary;
  const alerts = summary.stocked_out + summary.critical + summary.low;

  const chips = page.locator('[data-testid="buffers-filter"] button');
  expect(await chips.count(), 'the filter must hold its three buttons').toBe(3);
  expect((await chips.nth(0).textContent()).trim(), 'the first chip must read All').toBe(
    'All'
  );
  expect(
    (await chips.nth(1).textContent()).trim(),
    'the signals chip must count the summary signals'
  ).toBe('Order signals ' + summary.signals);
  expect(
    (await chips.nth(2).textContent()).trim(),
    'the alerts chip must count the summary alerts'
  ).toBe('On-hand alerts ' + alerts);

  const table = page.locator('[data-testid="buffers-table"]');
  const cells = await tableCells(table);
  expect(cells.length, 'the buffers table must hold two rows').toBe(2);
  expect(cells[0], 'the header row must name the seven columns').toEqual([
    'Item and Site',
    'Zones',
    'Net flow',
    'Zone',
    'Order',
    'On hand',
    'Priority',
  ]);
  expect(cells[1].length, 'the body row must hold seven cells').toBe(7);
  expect(cells[1][0], 'the body row must name the pair').toContain(PAIR_TEXT);
  expect(cells[1][1], 'the zones cell must spell the tops').toContain(topsText(row));
  expect(cells[1][2], 'the net flow must read in units').toBe(units(row.net_flow));
  expect(cells[1][3], 'the zone must read its label').toBe(
    ZONE_LABELS[row.planning_zone]
  );
  expect(cells[1][4], 'the order cell must read the signal, or the em dash').toBe(
    row.order_signal === true ? 'Order ' + units(row.suggested_order_units) : EM_DASH
  );
  expect(cells[1][5], 'the on hand must read the units and the status').toBe(
    units(row.on_hand) + ' ' + ON_HAND_LABELS[row.on_hand_status]
  );
  expect(cells[1][6], 'the priority must read the percentage, or the em dash').toBe(
    row.planning_priority_pct === null || row.planning_priority_pct === undefined
      ? EM_DASH
      : row.planning_priority_pct.toFixed(1) + '%'
  );

  const bodyRow = table.locator('tbody tr');
  expect(
    (await bodyRow.locator('.bf-pair').textContent()).trim(),
    'the pair span must read the pair'
  ).toBe(PAIR_TEXT);
  expect(
    (await bodyRow.locator('[data-testid="buffers-remove"]').textContent()).trim(),
    'the remove button must read Remove'
  ).toBe('Remove');
  expect(
    (await bodyRow.locator('.bf-tops').textContent()).trim(),
    'the tops must spell the three zone tops'
  ).toBe(topsText(row));
  const badge = bodyRow.locator('[data-testid="buffers-adjust-badge"]');
  if (row.adjustment_factor === 1) {
    expect(await badge.count(), 'no badge while the factor is 1').toBe(0);
  } else {
    expect(await badge.count(), 'the badge must appear while the factor is not 1').toBe(1);
    expect((await badge.textContent()).trim(), 'the badge must read the factor').toBe(
      TIMES + factorText(row.adjustment_factor)
    );
  }
}

// The suggestions table inside the candidates section against a
// candidates answer.
async function expectSuggestionsTable(page, candidates) {
  const table = page.locator('[data-testid="buffers-candidates"] table');
  expect(await table.count(), 'the suggestions section must hold its table').toBe(1);
  const cells = await tableCells(table);
  expect(
    cells.length,
    'the suggestions table must hold a header and one row per candidate'
  ).toBe(candidates.rows.length + 1);
  expect(
    cells[0],
    'the header row must name the five columns and the empty action column'
  ).toEqual(['Item and Site', 'Class', 'Annual value', 'Lead time', 'Reason', '']);
  for (let i = 0; i < candidates.rows.length; i += 1) {
    const entry = candidates.rows[i];
    const abcClass =
      typeof entry.abc_class === 'string' && entry.abc_class !== ''
        ? entry.abc_class
        : EM_DASH;
    const reason =
      typeof entry.reason === 'string' && entry.reason !== '' ? entry.reason : EM_DASH;
    // The lead time reads the dlt_days rounded, followed by " d" —
    // always the numeric read: a null or a non-numeric dlt_days is
    // never read as the em dash.
    const leadTime = String(Math.round(entry.dlt_days)) + ' d';
    expect(
      cells[i + 1][3],
      'candidate ' + i + ' lead time must read the dlt_days rounded, never an em dash'
    ).toBe(leadTime);
    expect(cells[i + 1], 'candidate ' + i + ' must read its entry').toEqual([
      entry.item_code + ' / ' + entry.site_code,
      abcClass,
      dollars(entry.annual_value),
      leadTime,
      reason,
      'Designate',
    ]);
  }
}

// The inbox against a plan answer that holds the pair's row: #/exceptions
// through the hash, the wait armed before the change, one screen row per
// answer row, the pair's buffer_critical row and its screen row.
async function inboxCheck(page, plan) {
  const exceptionsPromise = page.waitForResponse(isExceptionsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  const response = await exceptionsPromise;
  expect(response.status(), 'the inbox must answer 200').toBe(200);
  const answer = await response.json();
  await settled(page);

  const screenRows = page.locator('[data-testid="exceptions-row"]');
  expect(
    await screenRows.count(),
    'the screen must hold one exceptions row per answer row'
  ).toBe(answer.rows.length);

  const planRow = plan.rows[0];
  expect(planRow.on_hand_status, 'the plan row must be critical').toBe('critical');
  expect(
    planRow.on_hand_pct_of_red,
    'the plan row must carry its on hand as a one-decimal share of the top of red'
  ).toBe(Number((100 * planRow.on_hand / planRow.top_of_red).toFixed(1)));

  const key = 'buffer_critical:' + ITEM + '/' + SITE;
  const rowIndex = answer.rows.findIndex((row) => row && row.key === key);
  expect(rowIndex, 'the inbox must hold the pair buffer critical row').toBeGreaterThan(-1);
  const row = answer.rows[rowIndex];
  expect(row.kind, 'the row must be buffer critical').toBe('buffer_critical');
  expect(row.severity, 'the row must be medium severity').toBe('medium');
  expect(row.title, 'the row must read Buffer critical').toBe('Buffer critical');
  expect(row.item_code, 'the row must name the pair item').toBe(ITEM);
  expect(row.site_code, 'the row must name the pair site').toBe(SITE);
  expect(row.view, 'the row must open the buffers screen').toBe('#/buffers');
  expect(row.detected_on, 'the row must be detected on the plan as-of').toBe(plan.as_of);
  expect(row.acknowledged, 'the row must be unacknowledged').toBe(false);
  const detail =
    'on hand ' + planRow.on_hand + ' (' + planRow.on_hand_pct_of_red + '% of top of red)';
  expect(
    row.detail,
    'the detail must spell the on hand and its share of the top of red'
  ).toBe(detail);

  const screenRow = screenRows.nth(rowIndex);
  const cells = screenRow.locator('td');
  expect(
    (await cells.nth(0).textContent()).trim(),
    'the severity cell must read Medium'
  ).toBe('Medium');
  expect(
    await cells.nth(0).getAttribute('data-severity'),
    'the severity cell must carry medium'
  ).toBe('medium');
  expect(
    await cells.nth(1).textContent(),
    'the signal cell must contain Buffer critical'
  ).toContain('Buffer critical');
  expect(await cells.nth(3).textContent(), 'the detail cell must contain the detail').toContain(
    detail
  );
  expect(
    await screenRow.locator('[data-testid="exceptions-open"]').getAttribute('href'),
    'the open link must target the buffers screen'
  ).toBe('#/buffers?item=' + encodeURIComponent(ITEM) + '&site=' + encodeURIComponent(SITE));
}

test('issue1959 e2e', async ({ page, request }) => {
  // The journey walks designation, adjustment, delete and removal,
  // each with its own waits and settles; give it the room a slow
  // gate stack can need.
  test.setTimeout(10 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues, and every /api/ request the page sends is
  // recorded with its method and path.
  const issues = watch(page);
  const apiRequests = [];
  page.on('request', (req) => {
    let url;
    try {
      url = new URL(req.url());
    } catch (error) {
      return; // a non-URL is not api traffic
    }
    if (url.pathname.indexOf('/api/') === 0) {
      apiRequests.push({ method: req.method(), path: url.pathname });
    }
  });

  // ---------------- The Buffers screen, before anything is stored ----------------

  // The waits are armed before the hash changes, so a fast answer
  // cannot slip past them.
  const firstPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  const firstAdjustmentsPromise = page.waitForResponse(isAdjustmentsRead, {
    timeout: READ_TIMEOUT,
  });
  const firstCandidatesPromise = page.waitForResponse(isCandidatesRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/buffers';
  });
  await page.waitForSelector('#view-buffers', { state: 'visible' });

  const firstPlanResponse = await firstPlanPromise;
  expect(firstPlanResponse.status(), 'the first plan must answer 200').toBe(200);
  const firstPlan = await firstPlanResponse.json();
  expect(firstPlan.rows, 'the plan must hold no rows before a designation').toEqual([]);

  const firstAdjustmentsResponse = await firstAdjustmentsPromise;
  expect(
    firstAdjustmentsResponse.status(),
    'the first adjustments read must answer 200'
  ).toBe(200);
  expect(
    await firstAdjustmentsResponse.json(),
    'no adjustment may be stored yet'
  ).toEqual([]);

  const firstCandidatesResponse = await firstCandidatesPromise;
  expect(
    firstCandidatesResponse.status(),
    'the first candidates read must answer 200'
  ).toBe(200);
  const candidatesFirst = await firstCandidatesResponse.json();
  const suggestionIndex = pairIndex(candidatesFirst.rows);
  expect(
    suggestionIndex,
    'the candidates must hold a row for the pair'
  ).toBeGreaterThan(-1);
  const suggestion = candidatesFirst.rows[suggestionIndex];

  await settled(page);

  expect(
    (
      await page.locator('[data-testid="buffers-empty"] .empty-state-title').textContent()
    ).trim(),
    "the empty state's heading must read its title"
  ).toBe(EMPTY_TITLE);
  expect(
    (
      await page.locator('[data-testid="buffers-empty"] .empty-state-text').textContent()
    ).trim(),
    "the empty state's sentence must read its text"
  ).toBe(EMPTY_TEXT);
  expect(
    await page.locator('[data-testid="buffers-table"]').count(),
    'no buffers table before a designation'
  ).toBe(0);
  expect(
    (
      await page.locator('[data-testid="buffers-adjustments-empty"]').textContent()
    ).trim(),
    'the adjustments note must read No planned adjustments.'
  ).toBe(ADJUSTMENTS_EMPTY_TEXT);
  await expectSuggestionsTable(page, candidatesFirst);

  // -------------------------------- The designation ----------------------------

  // The waits are armed before the click.
  const putPromise = page.waitForResponse(isBuffersPut, { timeout: READ_TIMEOUT });
  const secondPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  const secondCandidatesPromise = page.waitForResponse(isCandidatesRead, {
    timeout: READ_TIMEOUT,
  });
  await page
    .locator(
      '[data-testid="buffers-designate"][data-item="' + ITEM + '"][data-site="' + SITE + '"]'
    )
    .click();
  const putResponse = await putPromise;
  expect(putResponse.status(), 'the designation must answer 200').toBe(200);
  expect(
    JSON.parse(putResponse.request().postData()),
    'the PUT body must be exactly the pair'
  ).toEqual({ item_code: ITEM, site_code: SITE });
  const putAnswer = await putResponse.json();
  expect(putAnswer.item_code, 'the answer must name the pair item').toBe(ITEM);
  expect(putAnswer.site_code, 'the answer must name the pair site').toBe(SITE);

  const secondPlanResponse = await secondPlanPromise;
  expect(
    secondPlanResponse.status(),
    'the plan after the designation must answer 200'
  ).toBe(200);
  const basePlan = await secondPlanResponse.json();
  expect(basePlan.rows, 'the plan must hold the pair alone').toHaveLength(1);
  const baseRow = basePlan.rows[0];
  expect(baseRow.item_code, 'the plan row must be the pair item').toBe(ITEM);
  expect(baseRow.site_code, 'the plan row must be the pair site').toBe(SITE);
  expect(baseRow.status, 'the plan row must be ok').toBe('ok');
  expect(baseRow.adjustment_factor, 'the base row must carry no adjustment').toBe(1);
  expect(
    baseRow.dlt_days,
    'the base row must carry the suggestion lead time'
  ).toBe(suggestion.dlt_days);
  expect(
    baseRow.demand_class,
    'the base row must carry the suggestion demand class'
  ).toBe(suggestion.demand_class);
  expect(baseRow.adu_base, 'the base row must carry the suggestion adu').toBeCloseTo(
    suggestion.adu,
    6
  );
  expect(baseRow.adu, 'the unadjusted adu must be the base adu').toBeCloseTo(
    baseRow.adu_base,
    6
  );

  const secondCandidatesResponse = await secondCandidatesPromise;
  expect(
    secondCandidatesResponse.status(),
    'the candidates after the designation must answer 200'
  ).toBe(200);
  const candidatesSecond = await secondCandidatesResponse.json();
  expect(
    pairIndex(candidatesSecond.rows),
    'the designated pair must leave the candidate pool'
  ).toBe(-1);

  await settled(page);

  expect(
    await page.locator('[data-testid="buffers-empty"]').count(),
    'no empty state once the pair is buffered'
  ).toBe(0);
  await expectBuffersTable(page, basePlan);
  await expectSuggestionsTable(page, candidatesSecond);

  // ---------------------------------- The inbox --------------------------------

  await inboxCheck(page, basePlan);

  // --------------------------------- The adjustment ----------------------------

  // Back to #/buffers through the hash: the plan read is armed before
  // the hash changes.
  const thirdPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/buffers';
  });
  const thirdPlanResponse = await thirdPlanPromise;
  expect(thirdPlanResponse.status(), 'the plan for the adjustment must answer 200').toBe(
    200
  );
  const adjustPlan = await thirdPlanResponse.json();
  expect(adjustPlan.rows, 'the plan must hold the pair alone').toHaveLength(1);
  expect(adjustPlan.rows[0].item_code, 'the plan row must be the pair item').toBe(ITEM);
  expect(adjustPlan.rows[0].site_code, 'the plan row must be the pair site').toBe(SITE);

  // The window: the plan's as-of through the day thirty days after it.
  const windowStart = adjustPlan.as_of;
  const windowEnd = daysAfter(adjustPlan.as_of, 30);

  // Each read the screen sends on showing it redraws the screen, and
  // the add form keeps what was typed only from its submit on: wait
  // until every read has answered, so none can land between the
  // typing and the click and blank the form.
  await settled(page);
  const addForm = page.locator('[data-testid="buffers-adjust-add"]');
  await addForm.locator('input[name="item_code"]').fill(ITEM);
  await addForm.locator('input[name="site_code"]').fill(SITE);
  await addForm.locator('input[name="start_on"]').fill(windowStart);
  await addForm.locator('input[name="end_on"]').fill(windowEnd);
  await addForm.locator('input[name="factor"]').fill(String(FACTOR));
  await addForm.locator('input[name="note"]').fill(NOTE);
  await expect(addForm.locator('input[name="item_code"]')).toHaveValue(ITEM);
  await expect(addForm.locator('input[name="site_code"]')).toHaveValue(SITE);
  await expect(addForm.locator('input[name="start_on"]')).toHaveValue(windowStart);
  await expect(addForm.locator('input[name="end_on"]')).toHaveValue(windowEnd);
  await expect(addForm.locator('input[name="factor"]')).toHaveValue(String(FACTOR));
  await expect(addForm.locator('input[name="note"]')).toHaveValue(NOTE);

  // The waits are armed before the click.
  const postPromise = page.waitForResponse(isAdjustmentsPost, { timeout: READ_TIMEOUT });
  const secondAdjustmentsPromise = page.waitForResponse(isAdjustmentsRead, {
    timeout: READ_TIMEOUT,
  });
  const fourthPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  await page.locator('[data-testid="buffers-adjust-submit"]').click();
  const postResponse = await postPromise;
  expect(postResponse.status(), 'the adjustment must answer 201').toBe(201);
  expect(
    JSON.parse(postResponse.request().postData()),
    'the POST body must be exactly the six fields'
  ).toEqual({
    item_code: ITEM,
    site_code: SITE,
    start_on: windowStart,
    end_on: windowEnd,
    factor: FACTOR,
    note: NOTE,
  });
  const stored = await postResponse.json();
  expect(stored.item_code, 'the stored adjustment must hold the pair item').toBe(ITEM);
  expect(stored.site_code, 'the stored adjustment must hold the pair site').toBe(SITE);
  expect(stored.start_on, 'the stored adjustment must hold the window start').toBe(
    windowStart
  );
  expect(stored.end_on, 'the stored adjustment must hold the window end').toBe(windowEnd);
  expect(stored.factor, 'the stored adjustment must hold the factor').toBe(FACTOR);
  expect(stored.note, 'the stored adjustment must hold the note').toBe(NOTE);

  const secondAdjustmentsResponse = await secondAdjustmentsPromise;
  expect(
    secondAdjustmentsResponse.status(),
    'the adjustments after the store must answer 200'
  ).toBe(200);
  const adjustmentsAnswer = await secondAdjustmentsResponse.json();
  expect(
    adjustmentsAnswer,
    'the adjustments list must hold exactly the stored adjustment'
  ).toHaveLength(1);
  const listed = adjustmentsAnswer[0];
  for (const field of ['id', 'item_code', 'site_code', 'start_on', 'end_on', 'factor', 'note']) {
    expect(
      listed[field],
      'the listed adjustment must match the stored one in ' + field
    ).toBe(stored[field]);
  }

  const fourthPlanResponse = await fourthPlanPromise;
  expect(
    fourthPlanResponse.status(),
    'the plan after the adjustment must answer 200'
  ).toBe(200);
  const adjustedPlan = await fourthPlanResponse.json();
  expect(adjustedPlan.rows, 'the plan must hold the pair alone').toHaveLength(1);
  expect(adjustedPlan.rows[0].item_code, 'the plan row must be the pair item').toBe(ITEM);
  expect(adjustedPlan.rows[0].site_code, 'the plan row must be the pair site').toBe(SITE);
  const adjustedRow = adjustedPlan.rows[0];
  expect(adjustedRow.adjustment_factor, 'the adjusted row must carry the factor').toBe(
    FACTOR
  );
  expect(
    adjustedRow.adu_base,
    'the adjusted adu_base must stay the base row\'s'
  ).toBeCloseTo(baseRow.adu_base, 6);
  expect(
    adjustedRow.adu,
    'the adjusted adu must be the base adu_base times the factor'
  ).toBeCloseTo(baseRow.adu_base * FACTOR, 6);
  expect(
    adjustedRow.red,
    'the adjusted red must be the base red times the factor'
  ).toBeCloseTo(baseRow.red * FACTOR, 4);
  expect(
    adjustedRow.yellow,
    'the adjusted yellow must be the base yellow times the factor'
  ).toBeCloseTo(baseRow.yellow * FACTOR, 4);
  expect(
    adjustedRow.top_of_red > baseRow.top_of_red,
    'the top of red must rise with the factor'
  ).toBe(true);

  await settled(page);

  // The buffers table reads the plan, so the row's badge reads ×1.5.
  await expectBuffersTable(page, adjustedPlan);
  const adjustmentsSection = page.locator('[data-testid="buffers-adjustments"]');
  expect(
    await adjustmentsSection.locator('[data-testid="buffers-adjustments-empty"]').count(),
    'no empty note with a stored adjustment'
  ).toBe(0);
  const storedLine = adjustmentsSection.locator('li.bf-adjust-line:not([data-testid])');
  expect(await storedLine.count(), 'exactly one stored line').toBe(1);
  expect((await storedLine.locator('.bf-pair').textContent()).trim(), 'the line must name the pair').toBe(
    PAIR_TEXT
  );
  expect(
    (await storedLine.locator('.bf-adjust-window').textContent()).trim(),
    'the line must spell the window'
  ).toBe(windowStart + ' ' + EN_DASH + ' ' + windowEnd);
  expect(
    (await storedLine.locator('.bf-adjust-factor').textContent()).trim(),
    'the line must read the factor'
  ).toBe(TIMES + factorText(FACTOR));
  expect(
    (await storedLine.locator('.bf-adjust-note').textContent()).trim(),
    'the line must read the note'
  ).toBe(NOTE);

  // ------------------------------ The inbox, adjusted ---------------------------

  await inboxCheck(page, adjustedPlan);

  // ------------------------------ The adjustment's delete ------------------------

  // Back to #/buffers through the hash, with the same wait armed
  // before the change.
  const fifthPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/buffers';
  });
  const fifthPlanResponse = await fifthPlanPromise;
  expect(fifthPlanResponse.status(), 'the plan for the delete must answer 200').toBe(200);
  await settled(page);

  const line = page
    .locator('[data-testid="buffers-adjustments"]')
    .locator('li.bf-adjust-line:not([data-testid])');
  expect(await line.count(), 'the stored line must be back after the reload').toBe(1);
  const beforeDeleteClick = apiRequests.length;
  await line.locator('[data-testid="buffers-adjust-delete"]').click();
  expect(
    (await line.locator('.bf-confirm-msg').textContent()).trim(),
    'the confirm must ask the question'
  ).toBe('Delete this adjustment?');
  expect(
    (
      await line.locator('[data-testid="buffers-adjust-delete-cancel"]').textContent()
    ).trim(),
    'the cancel must read Cancel'
  ).toBe('Cancel');
  await settled(page);
  expect(
    apiRequests.slice(beforeDeleteClick),
    'opening the confirm must send no request'
  ).toEqual([]);

  // The waits are armed before the confirm click.
  const deleteAdjustmentPromise = page.waitForResponse(isAdjustmentDelete(stored.id), {
    timeout: READ_TIMEOUT,
  });
  const thirdAdjustmentsPromise = page.waitForResponse(isAdjustmentsRead, {
    timeout: READ_TIMEOUT,
  });
  const sixthPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  await line.locator('[data-testid="buffers-adjust-delete-confirm"]').click();
  const deleteAdjustmentResponse = await deleteAdjustmentPromise;
  expect(
    deleteAdjustmentResponse.status(),
    'the adjustment delete must answer 204'
  ).toBe(204);
  const thirdAdjustmentsResponse = await thirdAdjustmentsPromise;
  expect(
    thirdAdjustmentsResponse.status(),
    'the adjustments after the delete must answer 200'
  ).toBe(200);
  expect(await thirdAdjustmentsResponse.json(), 'no adjustment may be stored').toEqual([]);
  const sixthPlanResponse = await sixthPlanPromise;
  expect(sixthPlanResponse.status(), 'the plan after the delete must answer 200').toBe(200);
  const restoredPlan = await sixthPlanResponse.json();
  expect(restoredPlan.rows, 'the plan must hold the pair alone').toHaveLength(1);
  expect(restoredPlan.rows[0].item_code, 'the plan row must be the pair item').toBe(ITEM);
  expect(restoredPlan.rows[0].site_code, 'the plan row must be the pair site').toBe(SITE);
  const restoredRow = restoredPlan.rows[0];
  expect(restoredRow.adjustment_factor, 'the restored row must carry no adjustment').toBe(1);
  expect(
    restoredRow.top_of_red,
    'the restored top of red must be the base row\'s'
  ).toBe(baseRow.top_of_red);
  expect(
    restoredRow.top_of_yellow,
    'the restored top of yellow must be the base row\'s'
  ).toBe(baseRow.top_of_yellow);
  expect(
    restoredRow.top_of_green,
    'the restored top of green must be the base row\'s'
  ).toBe(baseRow.top_of_green);

  await settled(page);

  await expectBuffersTable(page, restoredPlan);
  expect(
    (
      await page.locator('[data-testid="buffers-adjustments-empty"]').textContent()
    ).trim(),
    'the empty note is back'
  ).toBe(ADJUSTMENTS_EMPTY_TEXT);
  expect(
    await page
      .locator('[data-testid="buffers-adjustments"]')
      .locator('li.bf-adjust-line:not([data-testid])')
      .count(),
    'no stored line'
  ).toBe(0);

  // ---------------------------------- The removal -------------------------------

  const bodyRow = page.locator('[data-testid="buffers-table"] tbody tr');
  const beforeRemoveClick = apiRequests.length;
  await bodyRow.locator('[data-testid="buffers-remove"]').click();
  expect(
    (await bodyRow.locator('.bf-confirm-msg').textContent()).trim(),
    'the confirm must ask the question'
  ).toBe('Stop buffering ' + PAIR_TEXT + '?');
  expect(
    (
      await bodyRow.locator('[data-testid="buffers-remove-cancel"]').textContent()
    ).trim(),
    'the cancel must read Cancel'
  ).toBe('Cancel');
  await settled(page);
  expect(
    apiRequests.slice(beforeRemoveClick),
    'opening the remove confirm must send no request'
  ).toEqual([]);

  // The waits are armed before the confirm click.
  const deleteBufferPromise = page.waitForResponse(isBuffersDelete, {
    timeout: READ_TIMEOUT,
  });
  const seventhPlanPromise = page.waitForResponse(isPlanRead, { timeout: READ_TIMEOUT });
  const thirdCandidatesPromise = page.waitForResponse(isCandidatesRead, {
    timeout: READ_TIMEOUT,
  });
  await bodyRow.locator('[data-testid="buffers-remove-confirm"]').click();
  const deleteBufferResponse = await deleteBufferPromise;
  expect(deleteBufferResponse.status(), 'the buffer removal must answer 204').toBe(204);
  const deleteUrl = new URL(deleteBufferResponse.url());
  expect(
    deleteUrl.searchParams.get('item_code'),
    'the DELETE query must carry the pair item'
  ).toBe(ITEM);
  expect(
    deleteUrl.searchParams.get('site_code'),
    'the DELETE query must carry the pair site'
  ).toBe(SITE);
  const seventhPlanResponse = await seventhPlanPromise;
  expect(
    seventhPlanResponse.status(),
    'the plan after the removal must answer 200'
  ).toBe(200);
  expect((await seventhPlanResponse.json()).rows, 'the plan must hold no rows').toEqual([]);
  const thirdCandidatesResponse = await thirdCandidatesPromise;
  expect(
    thirdCandidatesResponse.status(),
    'the candidates after the removal must answer 200'
  ).toBe(200);
  const candidatesThird = await thirdCandidatesResponse.json();
  expect(
    pairIndex(candidatesThird.rows),
    'the pair must be a candidate again'
  ).toBeGreaterThan(-1);

  await settled(page);

  expect(
    (
      await page.locator('[data-testid="buffers-empty"] .empty-state-title').textContent()
    ).trim(),
    "the empty state's heading must read its title again"
  ).toBe(EMPTY_TITLE);
  expect(
    (
      await page.locator('[data-testid="buffers-empty"] .empty-state-text').textContent()
    ).trim(),
    "the empty state's sentence must read its text again"
  ).toBe(EMPTY_TEXT);
  expect(
    await page.locator('[data-testid="buffers-table"]').count(),
    'no buffers table after the removal'
  ).toBe(0);
  await expectSuggestionsTable(page, candidatesThird);

  // ---------------------------- The inbox after the removal ----------------------

  const finalExceptionsPromise = page.waitForResponse(isExceptionsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  const finalExceptionsResponse = await finalExceptionsPromise;
  expect(
    finalExceptionsResponse.status(),
    'the inbox after the removal must answer 200'
  ).toBe(200);
  const finalExceptions = await finalExceptionsResponse.json();
  await settled(page);

  for (const row of finalExceptions.rows) {
    if (row && typeof row.kind === 'string' && row.kind.indexOf('buffer_') === 0) {
      expect(
        row.item_code === ITEM && row.site_code === SITE,
        'no buffer_ row may hold the pair anymore'
      ).toBe(false);
    }
  }
  const finalScreenRows = page.locator('[data-testid="exceptions-row"]');
  const finalRowCount = await finalScreenRows.count();
  expect(finalRowCount, 'the screen must show one row per inbox row').toBe(
    finalExceptions.rows.length
  );
  for (let i = 0; i < finalRowCount; i += 1) {
    expect(
      (await finalScreenRows.nth(i).textContent()) || '',
      'no screen row may read Buffer critical'
    ).not.toContain('Buffer critical');
  }

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
