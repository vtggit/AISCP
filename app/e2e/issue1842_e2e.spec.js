// E2E proof for issue 1842.
//
// One test walks the exceptions journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch, opens #/exceptions through the
// URL hash and waits for the page's own GET /api/exceptions
// response. It checks that the answer follows the seed — it holds
// the row keyed stockout_likely:E2E-A/MAIN, high, for E2E-A at MAIN,
// unacknowledged — and that the screen spells each inbox back: the
// summary from the counts, one row per inbox row, and the target
// row at its place with its severity, signal, item and site, detail,
// detected date, open link and status. It acknowledges the row —
// the click sends PUT /api/exceptions/ack with a body of exactly the
// row's key, which answers 200 — and checks the next inbox shows it
// acknowledged by a named user with one more acknowledged count and
// the clear button in for the acknowledge; it clears the row (the
// DELETE /api/exceptions/ack with the key as the query parameter
// answers 204) and checks the inbox is back to the first counts with
// the acknowledge button again. It also fails if watch recorded
// anything — a page error, a failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The row the journey works on, by its stable identity.
const ROW_KEY = 'stockout_likely:E2E-A/MAIN';

// The middle dot the summary spells between its three figures.
const MIDDLE_DOT = '\u00b7';

// The exceptions list read, the page's own /api/ traffic.
function isListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/exceptions'
  );
}

// The target row's place in an inbox: its index, and the row at it.
function targetOf(inbox) {
  const index = inbox.rows.findIndex((row) => row.key === ROW_KEY);
  expect(index, 'the inbox must hold the target row').toBeGreaterThan(-1);
  return { index, row: inbox.rows[index] };
}

// The screen's spell-back of one inbox: the summary from its counts,
// one row per inbox row, and the target row's cells at its place —
// its severity, signal, item and site, detail, detected date, open
// link and status.
async function checkScreen(page, inbox) {
  const counts = inbox.counts;
  const expectedSummary =
    counts.high +
    ' high ' +
    MIDDLE_DOT +
    ' ' +
    counts.medium +
    ' medium ' +
    MIDDLE_DOT +
    ' ' +
    counts.acknowledged +
    ' acknowledged';
  expect(
    (await page.locator('[data-testid="exceptions-summary"]').textContent()).trim(),
    'the summary must spell the inbox counts'
  ).toBe(expectedSummary);

  const rows = page.locator('[data-testid="exceptions-row"]');
  expect(
    await rows.count(),
    'the screen must show one row per inbox row'
  ).toBe(inbox.rows.length);

  // The target row's place among them is its place in the inbox.
  const { index, row } = targetOf(inbox);
  const cells = rows.nth(index).locator('td');

  expect(
    (await cells.nth(0).textContent()).trim(),
    'the target row must read High'
  ).toBe('High');
  expect(
    await cells.nth(0).getAttribute('data-severity'),
    'the target row must carry data-severity high'
  ).toBe('high');
  expect(
    (await cells.nth(1).textContent()).trim(),
    'the target row must name Stockout likely'
  ).toContain('Stockout likely');
  expect(
    (await cells.nth(2).textContent()).trim(),
    'the target row must name E2E-A at MAIN'
  ).toBe('E2E-A / MAIN');
  expect(
    (await cells.nth(3).textContent()).trim(),
    'the target row must carry its detail'
  ).toContain(row.detail);
  expect(
    (await cells.nth(4).textContent()).trim(),
    'the target row must read its detected date'
  ).toBe(String(row.detected_on));
  const open = rows.nth(index).locator('[data-testid="exceptions-open"]');
  expect(
    await open.count(),
    'the target row must offer its open link'
  ).toBe(1);
  expect(
    await open.getAttribute('href'),
    'the open link must point at the row view'
  ).toBe(
    row.view +
      '&item=' +
      encodeURIComponent(row.item_code) +
      '&site=' +
      encodeURIComponent(row.site_code)
  );

  const statusText = (await cells.nth(5).textContent()).trim();
  if (row.acknowledged === true) {
    expect(
      statusText,
      'the acknowledged row must read Acknowledged by its name'
    ).toBe('Acknowledged by ' + row.acknowledged_by_name);
  } else {
    expect(
      statusText,
      'the unacknowledged row must read New'
    ).toBe('New');
  }
}

// The target row's Actions buttons as the screen shows them: the
// counts of its acknowledge and clear buttons.
async function actionButtons(page, inbox) {
  const { index } = targetOf(inbox);
  const row = page.locator('[data-testid="exceptions-row"]').nth(index);
  return {
    ack: await row.locator('[data-testid="exceptions-ack"]').count(),
    clear: await row.locator('[data-testid="exceptions-clear"]').count(),
  };
}

test('issue1842 e2e', async ({ page, request }) => {
  // The sign-in, the three list reads and the two actions get the
  // room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // Open #/exceptions through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the view's own /api/ traffic.
  // The wait is armed before the hash changes, so a fast answer
  // cannot slip past it.
  const firstReadPromise = page.waitForResponse(isListRead, {
    timeout: 30 * 1000,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  const firstRead = await firstReadPromise;
  expect(
    firstRead.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  const inbox1 = await firstRead.json();
  await settled(page);

  // The inbox follows the seed: it holds the target row, high, for
  // E2E-A at MAIN, unacknowledged.
  const target1 = targetOf(inbox1).row;
  expect(target1.kind, 'the row must be stockout_likely').toBe(
    'stockout_likely'
  );
  expect(target1.severity, 'the row must be high').toBe('high');
  expect(target1.item_code, 'the row must be for E2E-A').toBe('E2E-A');
  expect(target1.site_code, 'the row must be at MAIN').toBe('MAIN');
  expect(
    target1.acknowledged,
    'the row must start unacknowledged'
  ).toBe(false);

  // The screen shows the inbox, and the row has the acknowledge
  // button and no clear button.
  await checkScreen(page, inbox1);
  expect(await actionButtons(page, inbox1)).toEqual({ ack: 1, clear: 0 });

  // Acknowledge: the click sends the PUT, whose success refetches
  // the list; both waits are armed before the click, so a fast
  // answer cannot slip past either.
  const ackWritePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      new URL(response.url()).pathname === '/api/exceptions/ack',
    { timeout: 30 * 1000 }
  );
  const ackReadPromise = page.waitForResponse(isListRead, {
    timeout: 30 * 1000,
  });
  const firstRow = page
    .locator('[data-testid="exceptions-row"]')
    .nth(targetOf(inbox1).index);
  await firstRow.locator('[data-testid="exceptions-ack"]').click();
  const ackWrite = await ackWritePromise;
  expect(
    ackWrite.status(),
    'the PUT /api/exceptions/ack must answer 200'
  ).toBe(200);
  expect(
    JSON.parse(ackWrite.request().postData()),
    'the acknowledge body must be exactly the row key'
  ).toEqual({ key: ROW_KEY });
  const ackRead = await ackReadPromise;
  expect(ackRead.status(), 'the refetch must answer 200').toBe(200);
  const inbox2 = await ackRead.json();
  await settled(page);

  // The next inbox: the row is acknowledged by a non-empty name, one
  // more acknowledged than the first inbox.
  const target2 = targetOf(inbox2).row;
  expect(target2.acknowledged, 'the row must be acknowledged').toBe(true);
  expect(
    typeof target2.acknowledged_by_name,
    'the acknowledged_by_name must be a string'
  ).toBe('string');
  expect(
    target2.acknowledged_by_name.length,
    'the acknowledged_by_name must be non-empty'
  ).toBeGreaterThan(0);
  expect(
    inbox2.counts.acknowledged,
    'the acknowledged count must be one more than the first inbox'
  ).toBe(inbox1.counts.acknowledged + 1);

  // The screen shows that inbox, and the row has the clear button
  // and no acknowledge button.
  await checkScreen(page, inbox2);
  expect(await actionButtons(page, inbox2)).toEqual({ ack: 0, clear: 1 });

  // Clear: the click sends the DELETE with the key as the query
  // parameter, whose success refetches the list; both waits are
  // armed before the click.
  const clearWritePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname === '/api/exceptions/ack',
    { timeout: 30 * 1000 }
  );
  const clearReadPromise = page.waitForResponse(isListRead, {
    timeout: 30 * 1000,
  });
  const ackedRow = page
    .locator('[data-testid="exceptions-row"]')
    .nth(targetOf(inbox2).index);
  await ackedRow.locator('[data-testid="exceptions-clear"]').click();
  const clearWrite = await clearWritePromise;
  expect(
    clearWrite.status(),
    'the DELETE /api/exceptions/ack must answer 204'
  ).toBe(204);
  expect(
    new URL(clearWrite.request().url()).searchParams.get('key'),
    'the delete key query must be the row key'
  ).toBe(ROW_KEY);
  const clearRead = await clearReadPromise;
  expect(clearRead.status(), 'the refetch must answer 200').toBe(200);
  const inbox3 = await clearRead.json();
  await settled(page);

  // The next inbox: the row is unacknowledged again, the counts back
  // to the first inbox's.
  const target3 = targetOf(inbox3).row;
  expect(
    target3.acknowledged,
    'the row must be unacknowledged again'
  ).toBe(false);
  expect(
    inbox3.counts,
    'the counts must equal the first inbox counts'
  ).toEqual(inbox1.counts);

  // The screen shows that inbox, and the row has its acknowledge
  // button again.
  await checkScreen(page, inbox3);
  expect(await actionButtons(page, inbox3)).toEqual({ ack: 1, clear: 0 });

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
