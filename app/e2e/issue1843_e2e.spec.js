// E2E proof for issue 1843.
//
// One test walks the Work queue journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch, opens
// #/queue?kind=excess&item=E2E-B&site=MAIN through the URL hash and
// waits for the page's own GET /api/drift, GET /api/excess,
// GET /api/stockout and the GET /api/excess/decisions history read
// for E2E-B at MAIN. It checks that each answer is 200 and that the
// lists follow the seed — the stockout list holds E2E-A at MAIN,
// category likely; the excess list holds E2E-B at MAIN, category
// excess, and E2E-C at MAIN, category dead, dead_reason
// never_moved; the drift list holds E2E-A and E2E-B at MAIN, each
// category no_reorder_point — and that the stockout row and both
// excess rows have no decision yet, with E2E-B's history an empty
// list. Each of the three tabs counts the rows of its list whose
// decision is null.
//
// The journey then accepts E2E-B: the selected row reads Undecided
// and the Accept button stays disabled reading "Accept: choose an
// action" until the Reduce action is pressed, which enables it as
// "Accept: Reduce". The click sends POST /api/excess/decisions,
// whose body is exactly the item, the site, the decision accepted
// and the action reduce, answered 201; the next history read holds
// one entry with that decision's id, the row's badge reads
// "Accepted · Reduce", the history block holds one entry and the
// excess tab counts one less than at first.
//
// It dismisses E2E-C: the row click re-reads that row's history,
// still empty, and the Dismiss button opens the reason field; the
// confirm sends POST /api/excess/decisions, whose body is exactly
// the item, the site, the decision dismissed and the reason "Kept
// as a strategic spare", answered 201; the next history read holds
// one entry with that decision's id, the badge reads Dismissed, the
// excess tab counts two less and the stockout tab counts as at
// first.
//
// Finally it reads /api/excess?limit=1000&include_decided=true
// through the page's own window.Api.get: E2E-B's decision is the
// accepted reduce, E2E-C's the dismissal with its reason. It also
// fails if the watch recorded anything — a page error, a failed
// /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The two rows the journey decides, at the seeded site.
const SITE = 'MAIN';
const ACCEPT_ITEM = 'E2E-B';
const DISMISS_ITEM = 'E2E-C';
// The reason the journey dismisses with.
const REASON = 'Kept as a strategic spare';
// The middle dot the accepted badge spells between the decision and
// the action.
const MIDDLE_DOT = '\u00b7';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;

// One of the queue's three list reads, by its pathname.
function isListRead(pathname) {
  return (response) =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === pathname;
}

// The excess history read of one item at the site: the kind's
// decisions list read, item and site as query parameters.
function isHistoryRead(item) {
  return (response) => {
    const url = new URL(response.url());
    return (
      response.request().method() === 'GET' &&
      url.pathname === '/api/excess/decisions' &&
      url.searchParams.get('item_code') === item &&
      url.searchParams.get('site_code') === SITE
    );
  };
}

// The journey's decision writes.
function isDecisionPost() {
  return (response) =>
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/excess/decisions';
}

// One row of a list answer: the row the item holds at the site.
function rowOf(list, item) {
  const index = list.findIndex(
    (row) => row && row.item_code === item && row.site_code === SITE
  );
  expect(
    index,
    'the list must hold ' + item + ' at ' + SITE
  ).toBeGreaterThan(-1);
  return list[index];
}

// The rows of a list answer no decision has been made on.
function undecidedCount(list) {
  return list.filter((row) => row && row.decision == null).length;
}

// The tab's count, as the tab bar spells it: the text must be a
// plain number — an empty or mangled count fails, never silently
// coerces to zero.
async function tabCount(page, kind) {
  const text = (
    await page
      .locator('.q-tab[data-kind="' + kind + '"] .q-tab-count')
      .textContent()
  ).trim();
  expect(
    /^\d+$/.test(text),
    'the ' + kind + ' tab count must be a number, got ' + JSON.stringify(text)
  ).toBe(true);
  return Number(text);
}

// The selected row, as the list pane marks it.
function selectedRow(page) {
  return page.locator('.q-row[aria-current="true"]');
}

test('issue1843 e2e', async ({ page, request }) => {
  // The sign-in, the list loads, the two decisions and the final
  // read-back get the room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // Open the queue on the excess tab with E2E-B selected through the
  // URL hash: the hash changes, nothing navigates, so no load state
  // covers the view's own /api/ traffic. All four waits are armed
  // before the hash changes, so a fast answer cannot slip past any
  // of them.
  const driftReadPromise = page.waitForResponse(isListRead('/api/drift'), {
    timeout: READ_TIMEOUT,
  });
  const excessReadPromise = page.waitForResponse(isListRead('/api/excess'), {
    timeout: READ_TIMEOUT,
  });
  const stockoutReadPromise = page.waitForResponse(
    isListRead('/api/stockout'),
    { timeout: READ_TIMEOUT }
  );
  const historyReadPromise = page.waitForResponse(isHistoryRead(ACCEPT_ITEM), {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/queue?kind=excess&item=E2E-B&site=MAIN';
  });
  const reads = [
    await driftReadPromise,
    await excessReadPromise,
    await stockoutReadPromise,
    await historyReadPromise,
  ];
  for (const read of reads) {
    expect(
      read.status(),
      read.request().method() + ' ' + new URL(read.url()).pathname + ' must answer 200'
    ).toBe(200);
  }
  const driftList = await reads[0].json();
  const excessList = await reads[1].json();
  const stockoutList = await reads[2].json();
  const firstHistory = await reads[3].json();
  await settled(page);

  // The lists follow the seed, and no decision has been made yet.
  const stockoutA = rowOf(stockoutList, 'E2E-A');
  expect(stockoutA.category, 'the stockout row must be likely').toBe('likely');
  expect(
    stockoutA.decision,
    'the stockout row must have no decision'
  ).toBeNull();

  const excessB = rowOf(excessList, ACCEPT_ITEM);
  expect(excessB.category, 'the excess row must be excess').toBe('excess');
  expect(excessB.decision, 'the excess row must have no decision').toBeNull();

  const excessC = rowOf(excessList, DISMISS_ITEM);
  expect(excessC.category, 'the dead row must be dead').toBe('dead');
  expect(
    excessC.dead_reason,
    'the dead row must never have moved'
  ).toBe('never_moved');
  expect(excessC.decision, 'the dead row must have no decision').toBeNull();

  expect(rowOf(driftList, 'E2E-A').category, 'the drift row must have no reorder point').toBe(
    'no_reorder_point'
  );
  expect(rowOf(driftList, ACCEPT_ITEM).category, 'the drift row must have no reorder point').toBe(
    'no_reorder_point'
  );

  expect(
    firstHistory,
    'the history of ' + ACCEPT_ITEM + ' must start empty'
  ).toEqual([]);

  // The three tabs count the rows of their lists whose decision is
  // null.
  const initialCounts = {
    drift: await tabCount(page, 'drift'),
    excess: await tabCount(page, 'excess'),
    stockout: await tabCount(page, 'stockout'),
  };
  expect(initialCounts.drift, 'the drift tab must count the undecided drift rows').toBe(
    undecidedCount(driftList)
  );
  expect(initialCounts.excess, 'the excess tab must count the undecided excess rows').toBe(
    undecidedCount(excessList)
  );
  expect(initialCounts.stockout, 'the stockout tab must count the undecided stockout rows').toBe(
    undecidedCount(stockoutList)
  );

  // The URL selected E2E-B: the selected row contains it and reads
  // Undecided.
  const selected = selectedRow(page);
  expect(await selected.count(), 'exactly one row may be selected').toBe(1);
  expect(
    await selected.textContent(),
    'the selected row must contain ' + ACCEPT_ITEM
  ).toContain(ACCEPT_ITEM);
  expect(
    (await selected.locator('.q-row-badge').textContent()).trim(),
    'the selected row must read Undecided'
  ).toBe('Undecided');

  // No action pressed: the Accept button is disabled and reads
  // "Accept: choose an action".
  const accept = page.locator('#q-accept');
  await expect(
    accept,
    'the Accept button must be disabled with no action pressed'
  ).toBeDisabled();
  expect(
    (await accept.textContent()).trim(),
    'the Accept button must read "Accept: choose an action"'
  ).toBe('Accept: choose an action');

  // Pressing the Reduce action enables the button as "Accept:
  // Reduce".
  await page.click('.q-option[data-action="reduce"]');
  await expect(
    accept,
    'the Accept button must be enabled once an action is pressed'
  ).toBeEnabled();
  expect(
    (await accept.textContent()).trim(),
    'the Accept button must read "Accept: Reduce"'
  ).toBe('Accept: Reduce');

  // The journey accepts: the click sends the POST, whose success
  // re-reads the row's history; both waits are armed before the
  // click, so a fast answer cannot slip past either.
  const acceptPostPromise = page.waitForResponse(isDecisionPost(), {
    timeout: READ_TIMEOUT,
  });
  const acceptHistoryPromise = page.waitForResponse(isHistoryRead(ACCEPT_ITEM), {
    timeout: READ_TIMEOUT,
  });
  await accept.click();
  const acceptPost = await acceptPostPromise;
  expect(
    acceptPost.status(),
    'the POST /api/excess/decisions must answer 201'
  ).toBe(201);
  expect(
    JSON.parse(acceptPost.request().postData()),
    'the accept body must be exactly the item, the site, the decision and the action'
  ).toEqual({
    item_code: ACCEPT_ITEM,
    site_code: SITE,
    decision: 'accepted',
    action: 'reduce',
  });
  const accepted = await acceptPost.json();
  expect(
    accepted.decision,
    'the answered decision must be accepted'
  ).toBe('accepted');
  expect(accepted.action, 'the answered decision must carry the reduce action').toBe(
    'reduce'
  );
  expect(
    accepted.id,
    'the answered decision must carry its id'
  ).toEqual(expect.any(String));
  const acceptHistory = await (await acceptHistoryPromise).json();
  expect(acceptHistory, 'the next history read must hold one entry').toHaveLength(1);
  expect(
    acceptHistory[0].id,
    'the history entry must be the answered decision'
  ).toBe(accepted.id);

  // The screen paints the history once the page has read it, so the
  // journey waits for the page's traffic to settle before it reads
  // the screen.
  await settled(page);

  // The screen shows the decision: the selected row still holds
  // E2E-B, its badge, the one history entry and the excess tab one
  // less than at first.
  expect(
    await selected.textContent(),
    'the selected row must still contain ' + ACCEPT_ITEM
  ).toContain(ACCEPT_ITEM);
  expect(
    (await selected.locator('.q-row-badge').textContent()).trim(),
    'the accepted row must read "Accepted · Reduce"'
  ).toBe('Accepted ' + MIDDLE_DOT + ' Reduce');
  await expect(
    page.locator('.q-history-item'),
    'the history block must hold one entry'
  ).toHaveCount(1);
  expect(
    await tabCount(page, 'excess'),
    'the excess tab must count one less than at first'
  ).toBe(initialCounts.excess - 1);

  // The journey dismisses the dead row: its row click re-reads its
  // history, still empty, and the selected row is then E2E-C.
  const rowC = page.locator('.q-row', { hasText: DISMISS_ITEM });
  expect(await rowC.count(), 'exactly one list row may hold ' + DISMISS_ITEM).toBe(1);
  const rowHistoryPromise = page.waitForResponse(isHistoryRead(DISMISS_ITEM), {
    timeout: READ_TIMEOUT,
  });
  await rowC.click();
  const rowHistory = await rowHistoryPromise;
  expect(
    rowHistory.status(),
    'the row history read must answer 200'
  ).toBe(200);
  expect(
    await rowHistory.json(),
    'the history of ' + DISMISS_ITEM + ' must be empty'
  ).toEqual([]);
  expect(
    await selected.textContent(),
    'the selected row must contain ' + DISMISS_ITEM
  ).toContain(DISMISS_ITEM);

  // Dismiss with a reason: the Dismiss button opens the reason
  // field, whose confirm sends the POST; the next history read is
  // armed with it.
  await page.click('#q-dismiss');
  await page.fill('#q-reason', REASON);
  const dismissPostPromise = page.waitForResponse(isDecisionPost(), {
    timeout: READ_TIMEOUT,
  });
  const dismissHistoryPromise = page.waitForResponse(isHistoryRead(DISMISS_ITEM), {
    timeout: READ_TIMEOUT,
  });
  await page.click('#q-dismiss-confirm');
  const dismissPost = await dismissPostPromise;
  expect(
    dismissPost.status(),
    'the POST /api/excess/decisions must answer 201'
  ).toBe(201);
  expect(
    JSON.parse(dismissPost.request().postData()),
    'the dismiss body must be exactly the item, the site, the decision and the reason'
  ).toEqual({
    item_code: DISMISS_ITEM,
    site_code: SITE,
    decision: 'dismissed',
    reason: REASON,
  });
  const dismissed = await dismissPost.json();
  expect(
    dismissed.decision,
    'the answered decision must be dismissed'
  ).toBe('dismissed');
  expect(dismissed.reason, 'the answered decision must carry the reason').toBe(
    REASON
  );
  expect(
    dismissed.id,
    'the answered decision must carry its id'
  ).toEqual(expect.any(String));
  const dismissHistory = await (await dismissHistoryPromise).json();
  expect(dismissHistory, 'the next history read must hold one entry').toHaveLength(1);
  expect(
    dismissHistory[0].id,
    'the history entry must be the answered decision'
  ).toBe(dismissed.id);

  // The screen paints the history once the page has read it, so the
  // journey waits for the page's traffic to settle before it reads
  // the screen.
  await settled(page);

  // The screen shows the dismissal: the selected row still holds
  // E2E-C, its badge, the one history entry, the excess tab two
  // less than at first, the stockout tab as at first.
  expect(
    await selected.textContent(),
    'the selected row must still contain ' + DISMISS_ITEM
  ).toContain(DISMISS_ITEM);
  expect(
    (await selected.locator('.q-row-badge').textContent()).trim(),
    'the dismissed row must read Dismissed'
  ).toBe('Dismissed');
  await expect(
    page.locator('.q-history-item'),
    'the history block must hold one entry'
  ).toHaveCount(1);
  expect(
    await tabCount(page, 'excess'),
    'the excess tab must count two less than at first'
  ).toBe(initialCounts.excess - 2);
  expect(
    await tabCount(page, 'stockout'),
    'the stockout tab must count as at first'
  ).toBe(initialCounts.stockout);

  // The decisions read back through the page's own API: E2E-B
  // accepted with the reduce action, E2E-C dismissed with its
  // reason.
  const readback = await page.evaluate(() =>
    Api.get('/api/excess?limit=1000&include_decided=true')
  );
  const readBackB = rowOf(readback, ACCEPT_ITEM);
  expect(
    readBackB.decision,
    'the read-back must carry the decision of ' + ACCEPT_ITEM
  ).not.toBeNull();
  expect(
    readBackB.decision.decision,
    'the read-back decision of ' + ACCEPT_ITEM + ' must be accepted'
  ).toBe('accepted');
  expect(
    readBackB.decision.action,
    'the read-back decision of ' + ACCEPT_ITEM + ' must carry the reduce action'
  ).toBe('reduce');
  const readBackC = rowOf(readback, DISMISS_ITEM);
  expect(
    readBackC.decision,
    'the read-back must carry the decision of ' + DISMISS_ITEM
  ).not.toBeNull();
  expect(
    readBackC.decision.decision,
    'the read-back decision of ' + DISMISS_ITEM + ' must be dismissed'
  ).toBe('dismissed');
  expect(
    readBackC.decision.reason,
    'the read-back decision of ' + DISMISS_ITEM + ' must carry the reason'
  ).toBe(REASON);

  await settled(page);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
