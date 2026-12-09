// E2E proof for issue 1953.
//
// One test walks the order-minimum journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as the admin, starts the watch and opens #/suppliers through the
// URL hash, with the waits for the page's own GET
// /api/supplier-order-minimums and GET /api/suppliers armed before
// the hash changes. The minimums list answers 200 with [], the
// suppliers read answers 200 and holds the seed's supplier — SUP-E2E
// from acumatica, labelled E2E Supply Co by its name — and, once
// settled, the section reads "No order minimums are stored." and the
// supplier select reads "Choose a supplier", then "<label>
// (<source_system>)" for each supplier the read returned, in its
// order.
//
// The journey saves the minimum: it picks E2E Supply Co (acumatica)
// in the select, the amount input still empty, fills the amount with
// 10000 and clicks Save, with the waits for the PUT
// /api/supplier-order-minimums and the next list read armed before
// the click. The PUT body is exactly the pair and the amount; its 200
// answer holds an id above 0, the pair, the amount, an updated_at and
// a non-empty updated_by, and the list holds exactly that row. Once
// settled, the message reads "Saved the minimum for E2E Supply Co
// (acumatica): $10,000.00." and the table's two rows read the header
// and the stored row, the Updated cell the first ten characters of
// updated_at, " by " and updated_by.
//
// The Order plan: #/orders through the URL hash, the waits for the
// page's own GET /api/supply-plan and GET /api/supply-plan/top-ups
// armed before the hash changes. The plan answers 200 for the horizon
// its request asked for and holds the supplier's group below the
// minimum: the minimum is 10,000, the shortfall the minimum less the
// total, to the cent. The top-ups read answers 200 for the same
// horizon and holds the supplier's entry — the group's minimum, total
// and shortfall as the same strings, top_up_value the top-ups' values
// summed, reaches_minimum and still_short the arithmetic against the
// minimum, to the cent, a suggestion and its reason. Once settled, the
// screen reads the one minimum line, the one short badge and the one
// suggested-top-ups section: its suggestion line, one row per top-up
// and the outcome — the lookahead line while the entry has no
// top-ups, the reached line, or the remaining short.
//
// The inbox: #/exceptions through the URL hash, the wait for the
// page's own GET /api/exceptions armed before the hash changes. Once
// settled, the screen shows one row per inbox row, and the inbox
// holds the order_below_minimum:acumatica:SUP-E2E row — high when a
// line of the supplier's group in the plan is due now, else medium —
// whose detail spells the group's figures as money and names the
// group's first line. The screen row at the same place reads the
// severity (with it on the cell's data-severity), the title and the
// detail, and its Open link points at #/orders.
//
// The removal: #/suppliers again through the URL hash, the wait for
// the page's own GET /api/supplier-order-minimums armed before the
// hash changes; the list still holds exactly the stored row. The
// waits for the DELETE /api/supplier-order-minimums/<id> and the next
// list read are armed before the stored row's Remove is clicked: the
// DELETE answers 204, the list answers 200 with [], and once settled
// the message reads the removal, the empty line reads "No order
// minimums are stored." and no row remains.
//
// After the removal the Order plan still holds the supplier's group
// with no minimum and no shortfall, shows none of the minimum line,
// the short badge or the top-ups section, and the page sends no
// top-ups read; and the inbox again shows one row per inbox row,
// holds no row for the key, and no screen row names the signal.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The seed's supplier: the pair the journey stores and removes the
// minimum for.
const SOURCE_SYSTEM = 'acumatica';
const SUPPLIER_CODE = 'SUP-E2E';
const SUPPLIER_NAME = 'E2E Supply Co';
// The select's label for the pair, and the amount the journey stores.
const LABEL = SUPPLIER_NAME + ' (' + SOURCE_SYSTEM + ')';
const MIN_AMOUNT = 10000;
const MIN_CENTS = MIN_AMOUNT * 100;
// The inbox row's key and title.
const INBOX_KEY = 'order_below_minimum:' + SOURCE_SYSTEM + ':' + SUPPLIER_CODE;
const INBOX_TITLE = 'Order below supplier minimum';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;

// The page's own order-minimums list read.
function isMinimumsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/supplier-order-minimums'
  );
}

// The page's own suppliers read.
function isSuppliersRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/suppliers'
  );
}

// The journey's store of the minimum.
function isMinimumsPut(response) {
  return (
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/supplier-order-minimums'
  );
}

// The journey's removal of one minimum by id.
function isMinimumsDelete(response, id) {
  return (
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname === '/api/supplier-order-minimums/' + id
  );
}

// The page's own supply-plan read.
function isPlanRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/supply-plan'
  );
}

// The page's own top-ups read.
function isTopUpsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/supply-plan/top-ups'
  );
}

// The page's own exceptions inbox read.
function isExceptionsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/exceptions'
  );
}

// The horizon the response's own request asked for.
function horizonOf(response) {
  return Number(new URL(response.url()).searchParams.get('horizon_days'));
}

// A plan amount as whole cents: the plan serializes its money as
// dollars with up to two decimals ("1800.00").
function toCents(value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value).trim());
  expect(
    match,
    'the plan amount must be dollars with cents: ' + value
  ).not.toBeNull();
  const fraction = (match[2] || '').padEnd(2, '0');
  return parseInt(match[1], 10) * 100 + parseInt(fraction, 10);
}

// Whole cents the way the screens spell them: "$10,000.00".
function money(cents) {
  return (
    '$' +
    (cents / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

// A whole figure the way the screens spell it (30 -> "30").
function whole(value) {
  return Math.round(value).toLocaleString('en-US');
}

// The suppliers read's label of one entry: its name, else its vendor
// code, else its code — the first candidate that is present, where
// present means neither null, undefined nor the empty string (a
// numeric zero is present too), stringified; the empty string when
// nothing is present.
function labelOf(entry) {
  const candidates = [entry.name, entry.vendor_code, entry.supplier_code];
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) {
      continue;
    }
    if (typeof candidate === 'string' && candidate === '') {
      continue;
    }
    return String(candidate);
  }
  return '';
}

// The label the suggestion line shows for each suggestion token.
const SUGGESTION_LABELS = {
  wait: 'Wait',
  add_top_ups: 'Add the top-ups',
  order_anyway: 'Order anyway',
};

// The line the section's suggestion reads: "Suggested: ", the label,
// ". " and the reason — read trimmed, so an empty reason leaves no
// trailing space.
function suggestionLineText(suggestion, reason) {
  return (
    'Suggested: ' + SUGGESTION_LABELS[suggestion] + '. ' + reason
  ).trim();
}

// The answer's group of the seed's supplier: the entry of the
// answer's suppliers with its supplier_code and source_system.
function groupOf(suppliers) {
  const index = suppliers.findIndex(
    (group) =>
      group &&
      group.supplier_code === SUPPLIER_CODE &&
      group.source_system === SOURCE_SYSTEM
  );
  expect(
    index,
    'the answer must hold the supplier group ' +
      SUPPLIER_CODE +
      ' from ' +
      SOURCE_SYSTEM
  ).toBeGreaterThan(-1);
  return suppliers[index];
}

// The top-ups' entry of the seed's supplier: the same read of the
// answer's suppliers.
function topUpsEntryOf(suppliers) {
  const index = suppliers.findIndex(
    (entry) =>
      entry &&
      entry.supplier_code === SUPPLIER_CODE &&
      entry.source_system === SOURCE_SYSTEM
  );
  expect(
    index,
    'the top-ups must hold the supplier entry ' +
      SUPPLIER_CODE +
      ' from ' +
      SOURCE_SYSTEM
  ).toBeGreaterThan(-1);
  return suppliers[index];
}

// The cells of one table: for each tr in order, the trimmed text of
// its th and td cells in order.
async function tableCells(table) {
  const rows = table.locator('tr');
  const rowCount = await rows.count();
  const cells = [];
  for (let i = 0; i < rowCount; i += 1) {
    const rowCells = rows.nth(i).locator('th, td');
    const cellCount = await rowCells.count();
    const rowTexts = [];
    for (let j = 0; j < cellCount; j += 1) {
      rowTexts.push((await rowCells.nth(j).textContent()).trim());
    }
    cells.push(rowTexts);
  }
  return cells;
}

test('issue1953 e2e', async ({ page, request }) => {
  // The journey walks six screens and settles after each: the
  // sign-in, the two writes and the slow gate stack get the room for
  // it.
  test.setTimeout(4 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/ 5xx
  // lands in issues.
  const issues = watch(page);

  // The sign-in's own traffic — the overview's reads — goes quiet
  // before the first wait is armed, so the waits only see the screens
  // the journey opens.
  await settled(page);

  // ------------------- The Suppliers screen, nothing stored --------

  // Open #/suppliers through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the view's own /api/ traffic.
  // The waits are armed before the hash changes, so a fast answer
  // cannot slip past them.
  const minimumsReadPromise = page.waitForResponse(isMinimumsRead, {
    timeout: READ_TIMEOUT,
  });
  const suppliersReadPromise = page.waitForResponse(isSuppliersRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/suppliers';
  });
  await page.waitForSelector('#view-suppliers', { state: 'visible' });
  const minimumsRead = await minimumsReadPromise;
  expect(
    minimumsRead.status(),
    'the page GET /api/supplier-order-minimums must answer 200'
  ).toBe(200);
  expect(await minimumsRead.json(), 'no minimum may be stored yet').toEqual(
    []
  );
  const suppliersRead = await suppliersReadPromise;
  expect(
    suppliersRead.status(),
    'the page GET /api/suppliers must answer 200'
  ).toBe(200);
  const suppliers = await suppliersRead.json();
  const seedIndex = suppliers.findIndex(
    (entry) =>
      entry &&
      entry.supplier_code === SUPPLIER_CODE &&
      entry.source_system === SOURCE_SYSTEM
  );
  expect(
    seedIndex,
    'the suppliers read must hold the seed supplier ' + SUPPLIER_CODE
  ).toBeGreaterThan(-1);
  expect(
    suppliers[seedIndex].name,
    'the seed supplier must name E2E Supply Co'
  ).toBe(SUPPLIER_NAME);
  await settled(page);

  const section = page.locator('[data-testid="suppliers-minimums"]');
  expect(
    await section.count(),
    'the Suppliers screen must show the order-minimums section'
  ).toBe(1);
  expect(
    (
      await section
        .locator('[data-testid="suppliers-minimums-empty"]')
        .textContent()
    ).trim(),
    'the empty section must say nothing is stored'
  ).toBe('No order minimums are stored.');

  // The select: "Choose a supplier", then one option per supplier the
  // read returned, in its order, "<label> (<source_system>)".
  const select = page.locator('[data-testid="suppliers-minimum-supplier"]');
  expect(
    await select.count(),
    'an admin must get the save form with its select'
  ).toBe(1);
  const expectedOptions = [
    'Choose a supplier',
    ...suppliers.map(
      (entry) =>
        labelOf(entry) +
        ' (' +
        (typeof entry.source_system === 'string' ? entry.source_system : '') +
        ')'
    ),
  ];
  expect(
    await select.locator('option').allTextContents(),
    'the select must hold the suppliers read, in its order'
  ).toEqual(expectedOptions);
  expect(
    labelOf({ name: null, vendor_code: 0, supplier_code: 'ZZ-0' }),
    'a numeric-zero vendor code must not be dropped by the label'
  ).toBe('0');

  // ------------------------------ The save -------------------------

  const amountInput = page.locator('[data-testid="suppliers-minimum-amount"]');
  expect(
    await amountInput.inputValue(),
    'the amount input must start empty'
  ).toBe('');
  await select.selectOption({ label: LABEL });
  expect(
    await amountInput.inputValue(),
    'the amount input must stay empty with no stored minimum'
  ).toBe('');

  // The PUT and the list read it triggers are armed before the click,
  // so a fast answer cannot slip past either wait.
  await amountInput.fill(String(MIN_AMOUNT));
  const putPromise = page.waitForResponse(isMinimumsPut, {
    timeout: READ_TIMEOUT,
  });
  const listRereadPromise = page.waitForResponse(isMinimumsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.locator('[data-testid="suppliers-minimum-save"]').click();
  const put = await putPromise;
  expect(
    put.status(),
    'the page PUT /api/supplier-order-minimums must answer 200'
  ).toBe(200);
  expect(
    put.request().postDataJSON(),
    'the PUT body must be exactly the pair and the amount'
  ).toEqual({
    source_system: SOURCE_SYSTEM,
    supplier_code: SUPPLIER_CODE,
    amount: MIN_AMOUNT,
  });
  const stored = await put.json();
  expect(
    Number.isInteger(stored.id) && stored.id > 0,
    'the stored row must carry an integer id above 0'
  ).toBe(true);
  expect(stored.source_system, 'the stored row must hold the pair').toBe(
    SOURCE_SYSTEM
  );
  expect(stored.supplier_code, 'the stored row must hold the pair').toBe(
    SUPPLIER_CODE
  );
  expect(stored.amount, 'the stored row must hold the amount').toBe(
    MIN_AMOUNT
  );
  expect(
    typeof stored.updated_at === 'string' &&
      stored.updated_at.length >= 10,
    'the stored row must carry an updated_at timestamp'
  ).toBe(true);
  expect(
    typeof stored.updated_by === 'string' && stored.updated_by !== '',
    'the stored row must carry a non-empty updated_by'
  ).toBe(true);
  const listReread = await listRereadPromise;
  expect(
    listReread.status(),
    'the list re-read must answer 200'
  ).toBe(200);
  expect(
    await listReread.json(),
    'the list must hold exactly the stored row'
  ).toEqual([stored]);
  await settled(page);

  expect(
    (
      await page
        .locator('[data-testid="suppliers-minimum-message"]')
        .textContent()
    ).trim(),
    'the message must name the pair and the amount in dollars'
  ).toBe('Saved the minimum for ' + LABEL + ': $10,000.00.');
  expect(
    await tableCells(page.locator('[data-testid="suppliers-minimums-table"]')),
    'the table must read the header and the stored row'
  ).toEqual([
    ['Supplier', 'Source', 'Minimum', 'Updated', ''],
    [
      SUPPLIER_NAME,
      SOURCE_SYSTEM,
      '$10,000.00',
      stored.updated_at.slice(0, 10) + ' by ' + stored.updated_by,
      'Remove',
    ],
  ]);

  // ---------------------------- The Order plan ---------------------

  // #/orders through the URL hash, the waits for the plan and the
  // top-ups it may trigger armed before the hash changes.
  const planReadPromise = page.waitForResponse(isPlanRead, {
    timeout: READ_TIMEOUT,
  });
  const topUpsReadPromise = page.waitForResponse(isTopUpsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/orders';
  });
  await page.waitForSelector('#view-orders', { state: 'visible' });
  const planRead = await planReadPromise;
  expect(
    planRead.status(),
    'the page GET /api/supply-plan must answer 200'
  ).toBe(200);
  const plan = await planRead.json();
  expect(
    plan.horizon_days,
    'the plan must be for the horizon its request asked for'
  ).toBe(horizonOf(planRead));
  const group = groupOf(plan.suppliers);
  const totalCents = toCents(group.total_value);
  expect(
    totalCents,
    'the group must come to less than the stored minimum'
  ).toBeLessThan(MIN_CENTS);
  expect(
    toCents(group.minimum),
    'the group must carry the stored minimum'
  ).toBe(MIN_CENTS);
  const shortfallCents = toCents(group.shortfall);
  expect(
    shortfallCents,
    'the shortfall must be the minimum less the total, to the cent'
  ).toBe(MIN_CENTS - totalCents);

  const topUpsRead = await topUpsReadPromise;
  expect(
    topUpsRead.status(),
    'the page GET /api/supply-plan/top-ups must answer 200'
  ).toBe(200);
  expect(
    horizonOf(topUpsRead),
    'the top-ups read must ask for the plan horizon'
  ).toBe(plan.horizon_days);
  const topUps = await topUpsRead.json();
  const entry = topUpsEntryOf(topUps.suppliers);
  expect(
    entry.minimum,
    'the entry must hold the group minimum as the same string'
  ).toBe(group.minimum);
  expect(
    entry.total_value,
    'the entry must hold the group total as the same string'
  ).toBe(group.total_value);
  expect(
    entry.shortfall,
    'the entry must hold the group shortfall as the same string'
  ).toBe(group.shortfall);
  const topUpValueCents = entry.top_ups.reduce(
    (sum, topUp) => sum + toCents(topUp.value),
    0
  );
  expect(
    toCents(entry.top_up_value),
    'top_up_value must be the top-ups values summed, to the cent'
  ).toBe(topUpValueCents);
  const reaches = totalCents + topUpValueCents >= MIN_CENTS;
  expect(
    entry.reaches_minimum,
    'reaches_minimum must be the total plus the top-ups at the minimum'
  ).toBe(reaches);
  const stillShortCents = Math.max(
    MIN_CENTS - (totalCents + topUpValueCents),
    0
  );
  expect(
    toCents(entry.still_short),
    'still_short must be the minimum less the two, to the cent'
  ).toBe(stillShortCents);
  expect(
    ['wait', 'add_top_ups', 'order_anyway'],
    'the entry must carry a suggestion'
  ).toContain(entry.suggestion);
  expect(
    typeof entry.suggestion_reason,
    'the entry must carry a suggestion reason'
  ).toBe('string');
  await settled(page);

  const minimumLine = page.locator('[data-testid="orders-supplier-minimum"]');
  expect(
    await minimumLine.count(),
    'exactly one minimum line may show'
  ).toBe(1);
  expect(
    (await minimumLine.textContent()).trim(),
    'the minimum line must read the stored minimum in dollars'
  ).toBe('Supplier minimum $10,000.00');
  const shortBadge = page.locator('[data-testid="orders-supplier-short"]');
  expect(
    await shortBadge.count(),
    'exactly one short badge may show'
  ).toBe(1);
  expect(
    (await shortBadge.textContent()).trim(),
    'the short badge must read the shortfall in dollars'
  ).toBe('Below minimum by ' + money(shortfallCents));

  const topUpsSection = page.locator('[data-testid="orders-top-ups"]');
  expect(
    await topUpsSection.count(),
    'exactly one suggested-top-ups section may show'
  ).toBe(1);
  expect(
    await topUpsSection.textContent(),
    'the section must be headed Suggested top-ups'
  ).toContain('Suggested top-ups');
  const suggestionLine = topUpsSection.locator(
    '[data-testid="orders-top-ups-suggestion"]'
  );
  expect(
    await suggestionLine.count(),
    'the section must show its suggestion'
  ).toBe(1);
  // An empty reason reads the label with no trailing space; a
  // reason reads the label, ". " and the reason.
  expect(
    suggestionLineText('wait', ''),
    'an empty reason must not leave a trailing space'
  ).toBe('Suggested: Wait.');
  expect(
    suggestionLineText('add_top_ups', 'The reason.'),
    'the line must read the label and the reason'
  ).toBe('Suggested: Add the top-ups. The reason.');
  expect(
    (await suggestionLine.textContent()).trim(),
    'the suggestion must read its label and reason'
  ).toBe(suggestionLineText(entry.suggestion, entry.suggestion_reason));
  expect(
    await topUpsSection.locator('[data-testid="orders-top-up"]').count(),
    'the section must hold one row per top-up'
  ).toBe(entry.top_ups.length);
  let expectedOutcome;
  if (entry.top_ups.length === 0) {
    expectedOutcome =
      'Nothing due in the next ' +
      whole(topUps.lookahead_days) +
      ' days can top this order up.';
  } else if (entry.reaches_minimum === true) {
    expectedOutcome = 'Adding these reaches the minimum.';
  } else {
    expectedOutcome = 'Still short by ' + money(stillShortCents) + ' after these.';
  }
  expect(
    (
      await topUpsSection
        .locator('[data-testid="orders-top-ups-outcome"]')
        .textContent()
    ).trim(),
    'the outcome must read the entry'
  ).toBe(expectedOutcome);

  // ------------------------------ The inbox ------------------------

  // #/exceptions through the URL hash, the wait armed before the hash
  // changes.
  const exceptionsReadPromise = page.waitForResponse(isExceptionsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  await page.waitForSelector('#view-exceptions', { state: 'visible' });
  const exceptionsRead = await exceptionsReadPromise;
  expect(
    exceptionsRead.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  const inbox = await exceptionsRead.json();
  await settled(page);
  const screenRows = page.locator('[data-testid="exceptions-row"]');
  expect(
    await screenRows.count(),
    'the screen must show one row per inbox row'
  ).toBe(inbox.rows.length);
  const inboxIndex = inbox.rows.findIndex((row) => row.key === INBOX_KEY);
  expect(inboxIndex, 'the inbox must hold the row ' + INBOX_KEY).toBeGreaterThan(
    -1
  );
  const inboxRow = inbox.rows[inboxIndex];
  expect(inboxRow.kind, 'the row must be an order-below-minimum').toBe(
    'order_below_minimum'
  );
  expect(inboxRow.title, 'the row must carry its title').toBe(INBOX_TITLE);
  expect(inboxRow.view, 'the row must point at the Order plan').toBe(
    '#/orders'
  );
  expect(inboxRow.acknowledged, 'the row must not be acknowledged').toBe(
    false
  );
  const severity = group.lines.some((line) => line.due_in_days === 0)
    ? 'high'
    : 'medium';
  expect(
    inboxRow.severity,
    'the severity must be high only when a line is due now'
  ).toBe(severity);
  const firstLine = group.lines[0];
  // The detail names the supplier by its label — its name, else its
  // vendor code, else its code, the label of the suppliers read's
  // entry — and spells the group's figures and its first line.
  expect(
    inboxRow.detail.startsWith(
      'The order to ' + labelOf(suppliers[seedIndex]) + ' comes to '
    ),
    'the detail must name the supplier by its label'
  ).toBe(true);
  const expectedDetail =
    'The order to ' +
    labelOf(suppliers[seedIndex]) +
    ' comes to ' +
    money(totalCents) +
    ', ' +
    money(shortfallCents) +
    ' below its minimum of ' +
    money(toCents(group.minimum)) +
    '; ' +
    firstLine.item_code +
    ' at ' +
    firstLine.site_code +
    ' must be ordered by ' +
    firstLine.order_by +
    '.';
  expect(
    inboxRow.detail,
    'the detail must spell the group and its first line'
  ).toBe(expectedDetail);

  // The screen row at the same place: the severity, the title and the
  // detail, and the Open link at #/orders.
  const screenRow = screenRows.nth(inboxIndex);
  const screenCells = screenRow.locator('td');
  expect(
    (await screenCells.nth(0).textContent()).trim(),
    'the first cell must read the severity'
  ).toBe(severity === 'high' ? 'High' : 'Medium');
  expect(
    await screenCells.nth(0).getAttribute('data-severity'),
    'the first cell must carry the severity on data-severity'
  ).toBe(severity);
  expect(
    await screenCells.nth(1).textContent(),
    'the second cell must hold the title'
  ).toContain(INBOX_TITLE);
  expect(
    await screenCells.nth(3).textContent(),
    'the fourth cell must hold the detail'
  ).toContain(inboxRow.detail);
  expect(
    await screenRow
      .locator('[data-testid="exceptions-open"]')
      .getAttribute('href'),
    'the Open link must point at #/orders'
  ).toBe('#/orders');

  // ----------------------------- The removal -----------------------

  // #/suppliers again through the URL hash, the wait armed before the
  // hash changes.
  const listAgainPromise = page.waitForResponse(isMinimumsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/suppliers';
  });
  await page.waitForSelector('#view-suppliers', { state: 'visible' });
  const listAgain = await listAgainPromise;
  expect(listAgain.status(), 'the list re-read must answer 200').toBe(200);
  expect(
    await listAgain.json(),
    'the list must still hold exactly the stored row'
  ).toEqual([stored]);
  await settled(page);

  const storedRow = page.locator('[data-testid="suppliers-minimum-row"]');
  expect(await storedRow.count(), 'the table must hold the stored row').toBe(
    1
  );

  // The DELETE of the row id and the list read it trigger are armed
  // before the click, so a fast answer cannot slip past either wait.
  const deletePromise = page.waitForResponse(
    (response) => isMinimumsDelete(response, stored.id),
    { timeout: READ_TIMEOUT }
  );
  const listEmptyPromise = page.waitForResponse(isMinimumsRead, {
    timeout: READ_TIMEOUT,
  });
  await storedRow
    .locator('[data-testid="suppliers-minimum-remove"]')
    .click();
  const deleted = await deletePromise;
  expect(
    deleted.status(),
    'the page DELETE /api/supplier-order-minimums/<id> must answer 204'
  ).toBe(204);
  const listEmpty = await listEmptyPromise;
  expect(listEmpty.status(), 'the list re-read must answer 200').toBe(200);
  expect(await listEmpty.json(), 'the list must be empty again').toEqual([]);
  await settled(page);

  expect(
    (
      await page
        .locator('[data-testid="suppliers-minimum-message"]')
        .textContent()
    ).trim(),
    'the message must name the pair it removed'
  ).toBe('Removed the minimum for ' + LABEL + '.');
  expect(
    (
      await page
        .locator('[data-testid="suppliers-minimums-empty"]')
        .textContent()
    ).trim(),
    'the empty line must say nothing is stored'
  ).toBe('No order minimums are stored.');
  expect(
    await page.locator('[data-testid="suppliers-minimum-row"]').count(),
    'no minimum row may remain'
  ).toBe(0);

  // ------------------ The Order plan after the removal -------------

  // From before the hash changes, count the page's top-ups requests:
  // the plan without a short block must send none.
  let topUpsRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/supply-plan/top-ups') {
      topUpsRequests += 1;
    }
  });
  const planAgainPromise = page.waitForResponse(isPlanRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/orders';
  });
  await page.waitForSelector('#view-orders', { state: 'visible' });
  const planAgain = await planAgainPromise;
  expect(
    planAgain.status(),
    'the page GET /api/supply-plan must answer 200'
  ).toBe(200);
  const planAgainBody = await planAgain.json();
  const groupAfter = groupOf(planAgainBody.suppliers);
  expect(groupAfter.minimum == null, 'the group must carry no minimum').toBe(
    true
  );
  expect(
    groupAfter.shortfall == null,
    'the group must carry no shortfall'
  ).toBe(true);
  await settled(page);
  expect(
    await page.locator('[data-testid="orders-supplier-minimum"]').count(),
    'no minimum line may show'
  ).toBe(0);
  expect(
    await page.locator('[data-testid="orders-supplier-short"]').count(),
    'no short badge may show'
  ).toBe(0);
  expect(
    await page.locator('[data-testid="orders-top-ups"]').count(),
    'no top-ups section may show'
  ).toBe(0);
  expect(topUpsRequests, 'the page must send no top-ups read').toBe(0);

  // ------------------ The inbox after the removal ------------------

  // #/exceptions again, the same wait armed before the hash changes
  // and the same one-row-per-inbox-row check.
  const inboxAgainPromise = page.waitForResponse(isExceptionsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  await page.waitForSelector('#view-exceptions', { state: 'visible' });
  const inboxAgain = await inboxAgainPromise;
  expect(
    inboxAgain.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  const inboxAgainBody = await inboxAgain.json();
  await settled(page);
  const screenRowsAgain = page.locator('[data-testid="exceptions-row"]');
  expect(
    await screenRowsAgain.count(),
    'the screen must show one row per inbox row'
  ).toBe(inboxAgainBody.rows.length);
  expect(
    inboxAgainBody.rows.some((row) => row.key === INBOX_KEY),
    'no inbox row may hold the key ' + INBOX_KEY
  ).toBe(false);
  for (let i = 0; i < inboxAgainBody.rows.length; i += 1) {
    expect(
      await screenRowsAgain.nth(i).textContent(),
      'no screen row may name the below-minimum signal'
    ).not.toContain(INBOX_TITLE);
  }

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
