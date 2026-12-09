// E2E proof for issue 1944.
//
// One test walks the acknowledgement journey on the real stack,
// against the freshly migrated database seeded by app/e2e/seed.sql:
// it signs in as an admin, starts the watch, opens #/overview
// through the URL hash, waits for the view and for the page's
// traffic to settle, and reads the exceptions list and its
// proposals measure through the page's own window.Api.get. The
// measure's counts are whole numbers, its by_kind an object, and it
// holds what the journeys before this one recorded — the earlier
// exceptions journey's stockout acknowledgement, without a
// proposal, among them. The list holds the row
// stockout_likely:E2E-A/MAIN once: high, for E2E-A at MAIN,
// unacknowledged, with a non-empty detail. The "Exceptions today"
// card (#ov-region-exceptions) reads the two answers: the counts
// line from the list's counts, each number rounded with thousands
// separators, the unacknowledged rows in the answer's order (at
// most three), each "<title> — <item_code> / <site_code>: <detail>",
// and the measure line.
//
// The journey acknowledges the row on #/exceptions: the page's own
// GET /api/exceptions, armed before the hash changes, answers 200
// with the row unacknowledged; the row shows once, with one
// Acknowledge and no Clear. The click's PUT /api/exceptions/ack,
// whose body is exactly the row's key, answers 200 with the key
// and a null snooze_until, and the refetched list answers 200 with
// the row acknowledged, one Clear in for the Acknowledge.
//
// Back on #/overview, without a reload, the page's own GET
// /api/exceptions and GET /api/exceptions/proposals, armed before
// the hash changes, answer 200: the list is the first with one more
// acknowledged, the measure the first with one more acknowledgement
// of the stockout kind, without a proposal, and the card no longer
// lists the row.
//
// The journey clears the row: the page's own GET /api/exceptions
// answers 200, the row still has its Clear button, and the click's
// DELETE /api/exceptions/ack — the key as its query parameter —
// answers 204; the refetched list answers 200 with the row
// unacknowledged, the Acknowledge button back. Back on #/overview,
// the list's counts are the first ones and the row is not
// acknowledged; the measure is the one after the acknowledgement,
// unchanged — clearing removes the acknowledgement, not the record
// that it was made — and the card lists the row again.
//
// It also fails if watch recorded anything — a page error, a failed
// /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The row the journey works on, by its stable identity.
const ROW_KEY = 'stockout_likely:E2E-A/MAIN';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;
// The middle dot the counts line spells between its three figures,
// and the em dash the top rows spell before their item and site.
const MIDDLE_DOT = '\u00b7';
const EM_DASH = '\u2014';

// The page's own exceptions list read, whatever its query.
function isListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/exceptions'
  );
}

// The page's own proposals measure read.
function isMeasureRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/exceptions/proposals'
  );
}

// The page's own acknowledgement write.
function isAckPut(response) {
  return (
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/exceptions/ack'
  );
}

// The page's own acknowledgement clear.
function isAckDelete(response) {
  return (
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname === '/api/exceptions/ack'
  );
}

// The screen's whole-figure spelling: rounded, with en-US thousands
// separators.
function whole(value) {
  return Math.round(value).toLocaleString('en-US');
}

// The card's counts line from the list's counts.
function countsLine(counts) {
  return (
    whole(counts.high) +
    ' high ' +
    MIDDLE_DOT +
    ' ' +
    whole(counts.medium) +
    ' medium ' +
    MIDDLE_DOT +
    ' ' +
    whole(counts.acknowledged) +
    ' acknowledged'
  );
}

// One top row's text: "<title> — <item_code> / <site_code>:
// <detail>", the " — <item_code> / <site_code>" part left out when
// both codes are null.
function rowText(row) {
  const title = row.title == null ? '' : String(row.title);
  const detail = row.detail == null ? '' : String(row.detail);
  const itemCode = row.item_code;
  const siteCode = row.site_code;
  if (itemCode == null && siteCode == null) {
    return title + ': ' + detail;
  }
  return (
    title +
    ' ' +
    EM_DASH +
    ' ' +
    (itemCode == null ? '' : String(itemCode)) +
    ' / ' +
    (siteCode == null ? '' : String(siteCode)) +
    ': ' +
    detail
  );
}

// The rows the card lists from a list answer: the unacknowledged
// ones, in the answer's order, at most three.
function cardRows(list) {
  const top = [];
  for (const row of list.rows) {
    if (!row || typeof row !== 'object' || row.acknowledged) {
      continue;
    }
    top.push(rowText(row));
    if (top.length >= 3) {
      break;
    }
  }
  return top;
}

// The card's measure line from a measure answer.
function measureLine(measure) {
  if (measure.acknowledged <= 0) {
    return 'No acknowledgements measured yet.';
  }
  const pct = Math.round((100 * measure.proposed) / measure.acknowledged);
  return (
    'AISCP had proposed the answer for ' +
    whole(measure.proposed) +
    ' of ' +
    whole(measure.acknowledged) +
    ' acknowledgements (' +
    whole(pct) +
    '%)'
  );
}

// The target row's place on the exceptions screen: the rows that
// hold an element carrying the row's key.
function targetRow(page) {
  return page.locator('[data-testid="exceptions-row"]', {
    has: page.locator('[data-key="' + ROW_KEY + '"]'),
  });
}

// A list answer's one target row: its absence, or a second copy,
// fails.
function targetOf(list) {
  const rows = list.rows.filter((row) => row && row.key === ROW_KEY);
  expect(rows.length, 'the list must hold the target row once').toBe(1);
  return rows[0];
}

// The card's spell-back of a list answer and a measure answer: the
// counts line, the listed rows (or the nothing-waiting line), and
// the measure line. Answers the listed rows' texts.
async function checkCard(page, list, measure) {
  const card = page.locator('#ov-region-exceptions');
  expect(await card.count(), 'the "Exceptions today" card must stand').toBe(
    1
  );
  expect(await card.isVisible(), 'the card must be visible').toBe(true);
  expect(
    (await card.locator('.ov-exceptions-counts').first().textContent()).trim(),
    'the counts line must read the list counts'
  ).toBe(countsLine(list.counts));

  const top = cardRows(list);
  const items = card.locator('.ov-exceptions-top li');

  // The measure line stands whether anything is waiting or not, so it
  // is checked before the waiting rows: an acknowledgement that leaves
  // nothing waiting still changes it.
  const measureEl = card.locator('[data-testid="ov-exceptions-measure"]');
  expect(await measureEl.count(), 'the measure line must stand').toBe(1);
  expect(
    (await measureEl.first().textContent()).trim(),
    'the measure line must read the measure'
  ).toBe(measureLine(measure));

  if (top.length === 0) {
    expect(
      await card.locator('.ov-exceptions-top').count(),
      'nothing waiting leaves no top list'
    ).toBe(0);
    expect(
      (await card.locator('.ov-exceptions-none').first().textContent()).trim(),
      'the card must read Nothing waiting.'
    ).toBe('Nothing waiting.');
    return top;
  }
  expect(await items.count(), 'one list entry per listed row').toBe(
    top.length
  );
  for (let i = 0; i < top.length; i += 1) {
    expect(
      (await items.nth(i).textContent()).trim(),
      'the listed row ' + (i + 1) + ' must read its title, item, site and detail'
    ).toBe(top[i]);
  }

  return top;
}

test('issue1944 e2e', async ({ page, request }) => {
  // The journey walks the heavy Overview three times; give it the
  // room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // ---------------------- The Overview before ----------------------

  // Open #/overview through the URL hash. The fresh-load shell may
  // already sit on it — its figures then loaded the moment the
  // sign-in showed the shell — in which case the hash is a no-op;
  // settled covers both cases.
  await page.evaluate(() => {
    location.hash = '#/overview';
  });
  await page.waitForSelector('#view-overview', { state: 'visible' });
  await settled(page);

  // The two answers, read through the page's own API layer.
  const list1 = await page.evaluate(() => Api.get('/api/exceptions'));
  const measure1 = await page.evaluate(() =>
    Api.get('/api/exceptions/proposals')
  );

  // The measure: whole-number counts and an object by_kind, and it
  // holds what the journeys before this one recorded — the earlier
  // exceptions journey's stockout acknowledgement, without a
  // proposal, among them.
  for (const field of [
    'acknowledged',
    'proposed',
    'without_proposal',
    'snoozed',
    'snoozed_proposed',
  ]) {
    expect(
      Number.isInteger(measure1[field]),
      'the measure ' + field + ' must be a whole number'
    ).toBe(true);
  }
  expect(
    measure1.by_kind !== null &&
      typeof measure1.by_kind === 'object' &&
      !Array.isArray(measure1.by_kind),
    'the measure by_kind must be an object'
  ).toBe(true);
  expect(
    measure1.acknowledged,
    'the measure must hold what the journeys before this one recorded'
  ).toBeGreaterThanOrEqual(1);
  expect(
    measure1.without_proposal,
    'the earlier journey acknowledged without a proposal'
  ).toBeGreaterThanOrEqual(1);
  expect(
    measure1.by_kind.stockout_likely,
    'the measure must hold the stockout acknowledgement among them'
  ).toBeDefined();
  expect(
    measure1.by_kind.stockout_likely.acknowledged,
    'the stockout kind must count the earlier acknowledgement'
  ).toBeGreaterThanOrEqual(1);

  // The list: nothing acknowledged yet, and it holds the target row
  // once — high, for E2E-A at MAIN, unacknowledged, with a detail.
  expect(
    list1.counts.acknowledged,
    'nothing is acknowledged yet'
  ).toBe(0);
  const target1 = targetOf(list1);
  expect(target1.kind, 'the row must be stockout_likely').toBe(
    'stockout_likely'
  );
  expect(target1.severity, 'the row must be high').toBe('high');
  expect(target1.item_code, 'the row must be for E2E-A').toBe('E2E-A');
  expect(target1.site_code, 'the row must be at MAIN').toBe('MAIN');
  expect(
    target1.acknowledged,
    'the row must be unacknowledged'
  ).toBe(false);
  expect(
    typeof target1.detail === 'string' && target1.detail.length > 0,
    'the row must carry a non-empty detail'
  ).toBe(true);

  // The card reads what the list and the measure give, and the row
  // is among the rows it lists.
  const listedBefore = await checkCard(page, list1, measure1);
  expect(
    listedBefore.includes(rowText(target1)),
    'the row must be among the rows the card lists'
  ).toBe(true);

  // ------------------------- Acknowledge ---------------------------

  // Open #/exceptions through the URL hash; the page's own list
  // read is armed before the hash changes.
  const inboxRead1 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  const inboxResponse1 = await inboxRead1;
  expect(
    inboxResponse1.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  const inbox1 = await inboxResponse1.json();
  await settled(page);

  // The inbox answers the row unacknowledged, and the screen shows
  // it once, with one Acknowledge and no Clear.
  expect(
    targetOf(inbox1).acknowledged,
    'the inbox must answer the row unacknowledged'
  ).toBe(false);
  const row1 = targetRow(page);
  expect(await row1.count(), 'the target row must show once').toBe(1);
  expect(
    await row1.locator('[data-testid="exceptions-ack"]').count(),
    'the row must have one Acknowledge'
  ).toBe(1);
  expect(
    await row1.locator('[data-testid="exceptions-clear"]').count(),
    'the row must have no Clear'
  ).toBe(0);

  // The click sends the PUT, whose success refetches the list; both
  // waits are armed before the click, so a fast answer cannot slip
  // past either.
  const ackPut = page.waitForResponse(isAckPut, { timeout: READ_TIMEOUT });
  const inboxRead2 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  await row1.locator('[data-testid="exceptions-ack"]').click();
  const putResponse = await ackPut;
  expect(
    putResponse.status(),
    'the PUT /api/exceptions/ack must answer 200'
  ).toBe(200);
  expect(
    JSON.parse(putResponse.request().postData()),
    'the acknowledge body must be exactly the row key'
  ).toEqual({ key: ROW_KEY });
  const putBody = await putResponse.json();
  expect(putBody.key, 'the answer must carry the row key').toBe(ROW_KEY);
  expect(
    putBody.snooze_until,
    'the answer must carry a null snooze_until'
  ).toBeNull();
  const inboxResponse2 = await inboxRead2;
  expect(inboxResponse2.status(), 'the refetch must answer 200').toBe(200);
  const inbox2 = await inboxResponse2.json();
  await settled(page);

  // The refetch answers the row acknowledged, and the screen shows
  // it with one Clear.
  expect(
    targetOf(inbox2).acknowledged,
    'the refetch must answer the row acknowledged'
  ).toBe(true);
  const row2 = targetRow(page);
  expect(
    await row2.count(),
    'the target row must still show once'
  ).toBe(1);
  expect(
    await row2.locator('[data-testid="exceptions-clear"]').count(),
    'the row must have one Clear'
  ).toBe(1);

  // -------------------- The Overview after -------------------------

  // Open #/overview through the URL hash, without a reload; the
  // page's own list and measure reads are armed before the hash
  // changes.
  const overviewRead1 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  const overviewMeasure1 = page.waitForResponse(isMeasureRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/overview';
  });
  const overviewListResponse1 = await overviewRead1;
  const overviewMeasureResponse1 = await overviewMeasure1;
  expect(
    overviewListResponse1.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  expect(
    overviewMeasureResponse1.status(),
    'the page GET /api/exceptions/proposals must answer 200'
  ).toBe(200);
  const list2 = await overviewListResponse1.json();
  const measure2 = await overviewMeasureResponse1.json();

  // The list: the row acknowledged, the counts the first ones with
  // one more acknowledged.
  expect(
    targetOf(list2).acknowledged,
    'the list must hold the row acknowledged'
  ).toBe(true);
  expect(
    list2.counts.high,
    'the high count must be the first one'
  ).toBe(list1.counts.high);
  expect(
    list2.counts.medium,
    'the medium count must be the first one'
  ).toBe(list1.counts.medium);
  expect(
    list2.counts.new,
    'the new count must be the first one'
  ).toBe(list1.counts.new);
  expect(
    list2.counts.acknowledged,
    'one more acknowledged than the first list'
  ).toBe(list1.counts.acknowledged + 1);

  // The measure: the first one with one more acknowledgement of the
  // stockout kind, without a proposal.
  expect(
    measure2.acknowledged,
    'one more acknowledgement than the first measure'
  ).toBe(measure1.acknowledged + 1);
  expect(
    measure2.without_proposal,
    'the new acknowledgement has no proposal'
  ).toBe(measure1.without_proposal + 1);
  expect(
    measure2.proposed,
    'the proposed count must be the first one'
  ).toBe(measure1.proposed);
  expect(
    measure2.snoozed,
    'the snoozed count must be the first one'
  ).toBe(measure1.snoozed);
  expect(
    measure2.snoozed_proposed,
    'the snoozed-proposed count must be the first one'
  ).toBe(measure1.snoozed_proposed);
  expect(
    Object.keys(measure2.by_kind).sort(),
    'the kinds must be the first ones'
  ).toEqual(Object.keys(measure1.by_kind).sort());
  expect(
    measure2.by_kind.stockout_likely.acknowledged,
    'one more stockout acknowledgement, counting from 0 when the kind was not there'
  ).toBe(
    (measure1.by_kind.stockout_likely
      ? measure1.by_kind.stockout_likely.acknowledged
      : 0) + 1
  );
  expect(
    measure2.by_kind.stockout_likely.proposed,
    'the stockout proposed count must be the first one'
  ).toBe(
    measure1.by_kind.stockout_likely
      ? measure1.by_kind.stockout_likely.proposed
      : 0
  );
  for (const kind of Object.keys(measure1.by_kind)) {
    if (kind === 'stockout_likely') {
      continue;
    }
    expect(
      measure2.by_kind[kind],
      'every other kind must be the first one'
    ).toEqual(measure1.by_kind[kind]);
  }

  // Once settled, the card no longer lists the row, and it reads
  // what the new list and the new measure give.
  await settled(page);
  const listedAfter = await checkCard(page, list2, measure2);
  expect(
    listedAfter.includes(rowText(targetOf(list2))),
    'the row must no longer be among the rows the card lists'
  ).toBe(false);

  // ---------------------------- Clear ------------------------------

  // Open #/exceptions through the URL hash; the page's own list
  // read is armed before the hash changes.
  const inboxRead3 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/exceptions';
  });
  const inboxResponse3 = await inboxRead3;
  expect(
    inboxResponse3.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  await settled(page);

  // The row still has its Clear button.
  const row3 = targetRow(page);
  expect(await row3.count(), 'the target row must show once').toBe(1);
  expect(
    await row3.locator('[data-testid="exceptions-clear"]').count(),
    'the row must still have its Clear button'
  ).toBe(1);

  // The click sends the DELETE, whose success refetches the list;
  // both waits are armed before the click.
  const ackDelete = page.waitForResponse(isAckDelete, {
    timeout: READ_TIMEOUT,
  });
  const inboxRead4 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  await row3.locator('[data-testid="exceptions-clear"]').click();
  const deleteResponse = await ackDelete;
  expect(
    deleteResponse.status(),
    'the DELETE /api/exceptions/ack must answer 204'
  ).toBe(204);
  expect(
    new URL(deleteResponse.request().url()).searchParams.get('key'),
    'the delete key query must be the row key'
  ).toBe(ROW_KEY);
  const inboxResponse4 = await inboxRead4;
  expect(inboxResponse4.status(), 'the refetch must answer 200').toBe(200);
  const inbox4 = await inboxResponse4.json();
  await settled(page);

  // The refetch answers the row unacknowledged, and the screen
  // shows it with its Acknowledge button again.
  expect(
    targetOf(inbox4).acknowledged,
    'the refetch must answer the row unacknowledged'
  ).toBe(false);
  const row4 = targetRow(page);
  expect(
    await row4.count(),
    'the target row must still show once'
  ).toBe(1);
  expect(
    await row4.locator('[data-testid="exceptions-ack"]').count(),
    'the row must have its Acknowledge button again'
  ).toBe(1);

  // ------------------- The Overview after the clear ----------------

  // Open #/overview through the URL hash, the same two reads armed
  // before the hash changes.
  const overviewRead2 = page.waitForResponse(isListRead, {
    timeout: READ_TIMEOUT,
  });
  const overviewMeasure2 = page.waitForResponse(isMeasureRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/overview';
  });
  const overviewListResponse2 = await overviewRead2;
  const overviewMeasureResponse2 = await overviewMeasure2;
  expect(
    overviewListResponse2.status(),
    'the page GET /api/exceptions must answer 200'
  ).toBe(200);
  expect(
    overviewMeasureResponse2.status(),
    'the page GET /api/exceptions/proposals must answer 200'
  ).toBe(200);
  const list3 = await overviewListResponse2.json();
  const measure3 = await overviewMeasureResponse2.json();

  // The list's counts are the first ones, and the row is not
  // acknowledged. Clearing the acknowledgement removes it, not the
  // record that it was made: the measure is the one after the
  // acknowledgement, unchanged.
  expect(list3.counts, 'the counts must be the first ones').toEqual(
    list1.counts
  );
  expect(
    targetOf(list3).acknowledged,
    'the row must not be acknowledged'
  ).toBe(false);
  expect(
    measure3,
    'the measure must be the one after the acknowledgement, unchanged'
  ).toEqual(measure2);

  // Once settled, the card reads what the new list and that measure
  // give, and the row is among the rows it lists again.
  await settled(page);
  const listedCleared = await checkCard(page, list3, measure3);
  expect(
    listedCleared.includes(rowText(targetOf(list3))),
    'the row must be among the rows the card lists again'
  ).toBe(true);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
