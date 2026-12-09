// E2E proof for issue 1935.
//
// One test walks the reorder-point journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch, opens #/overview through the URL
// hash and waits for the view and the page's traffic to settle.
// Through the page's own window.Api.get it reads the drift decisions'
// acceptance answer (/api/drift/decisions/acceptance), the parameter
// writeback record (/api/parameter-writeback/record) and the drift
// list (/api/drift?limit=1000&include_decided=true): on the seed
// nothing is decided — the acceptance answer holds 0 accepted and 0
// dismissed with raise and lower at 0 accepted and 0 dismissed each,
// the record's reorder_points.pushed is 0 and no drift row carries a
// decision. The Reorder points card then spells "No reorder-point
// decisions measured yet." with no direction line and no pushes
// block, and its "to decide" figure counts the drift rows that carry
// no decision.
//
// The journey opens #/queue?kind=drift&item=E2E-B&site=MAIN through
// the URL hash and waits for the page's own GET /api/drift and the
// E2E-B/MAIN decisions history read: each answers 200, the history
// starts as an empty list, and the drift list holds E2E-A and E2E-B
// at MAIN, each with no reorder point set and no decision, E2E-B's
// money at stake above 0. The Reorder points tab counts the undecided
// drift rows, the selected row is E2E-B and reads Undecided, and the
// Accept button is enabled reading "Accept new reorder point".
//
// The journey accepts: the click sends POST /api/drift/decisions with
// a body of exactly the item, the site and the decision accepted,
// answered 201, and the answered decision snapshots the row as it
// stood — the recommended units the row's recommended point, no
// current reorder point, the money at stake to the cent. The next
// history read holds one entry with that decision's id, the row then
// reads Accepted with one history entry, and the tab counts one less
// than at first.
//
// Finally the journey returns to #/overview through the URL hash,
// without a reload, and waits for the page's own re-read of
// /api/drift/decisions/acceptance, armed before the hash changes: it
// answers 200 and counts the decision — 1 accepted and 0 dismissed,
// and, with no reorder point in the ERP, accepting is a raise, 1
// raise and 0 lower. The card spells "Recommendation accepted in 1
// of 1 decided rows (100%), 100% of the money at stake" and
// "Raises 1 of 1", counts one less to decide than before the
// decision, and still shows no pushes block; the record read back
// through the page's own API still holds reorder_points.pushed 0 —
// accepting recorded a decision, it pushed nothing to an ERP.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The row the journey decides, at the seeded site.
const ITEM = 'E2E-B';
const SITE = 'MAIN';
// The other drift row the seed lists alongside it.
const OTHER_ITEM = 'E2E-A';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;

// The queue's drift list read, the page's own /api/ traffic.
function isDriftListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/drift'
  );
}

// The drift history read of the item at the site: the decisions list
// read, item and site as query parameters.
function isDriftHistoryRead(response) {
  const url = new URL(response.url());
  return (
    response.request().method() === 'GET' &&
    url.pathname === '/api/drift/decisions' &&
    url.searchParams.get('item_code') === ITEM &&
    url.searchParams.get('site_code') === SITE
  );
}

// The overview's drift acceptance read, the page's own /api/ traffic.
function isAcceptanceRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/drift/decisions/acceptance'
  );
}

// The journey's decision write.
function isDecisionPost(response) {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/drift/decisions'
  );
}

// One row of a drift list answer: the row the item holds at the site.
function rowOf(list, item) {
  const index = list.findIndex(
    (row) => row && row.item_code === item && row.site_code === SITE
  );
  expect(
    index,
    'the drift list must hold ' + item + ' at ' + SITE
  ).toBeGreaterThan(-1);
  return list[index];
}

// The rows of a drift list answer no decision has been made on: the
// objects whose decision is null.
function undecidedCount(list) {
  return list.filter(
    (row) => !!row && typeof row === 'object' && row.decision === null
  ).length;
}

// The Reorder points card's "to decide" figure, as the card spells
// it: "<N> to decide", N whole with the thousands grouping the app
// spells through toLocaleString: a first group of at most three
// digits, then three-digit groups.
async function toDecideCount(page) {
  const text = (
    await page
      .locator('#ov-region-card-drift .ov-card-to-decide')
      .textContent()
  ).trim();
  const match = /^(\d{1,3}(?:,\d{3})*) to decide$/.exec(text);
  expect(
    match,
    'the Reorder points card must spell "<N> to decide", got ' +
      JSON.stringify(text)
  ).not.toBeNull();
  return Number(match[1].replace(/,/g, ''));
}

test('issue1935 e2e', async ({ page, request }) => {
  // The sign-in, the overview loads, the queue's reads, the decision
  // and the final read-backs get the room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // ------------------------- The Overview before -------------------------

  // Open #/overview through the URL hash. The fresh-load shell may
  // already sit on it — its figures then loaded the moment the
  // sign-in showed the shell — in which case the hash is a no-op and
  // the figures stand from that first load; settled covers both
  // cases.
  await page.evaluate(() => {
    location.hash = '#/overview';
  });
  await page.waitForSelector('#view-overview', { state: 'visible' });
  await settled(page);

  // The answers, read through the page's own API layer: on the seed
  // nothing is decided.
  const acceptanceBefore = await page.evaluate(() =>
    Api.get('/api/drift/decisions/acceptance')
  );
  expect(
    acceptanceBefore.accepted.count,
    'nothing is accepted on the seed'
  ).toBe(0);
  expect(
    acceptanceBefore.dismissed.count,
    'nothing is dismissed on the seed'
  ).toBe(0);
  expect(
    acceptanceBefore.raise,
    'no raise is decided on the seed'
  ).toEqual({ accepted: 0, dismissed: 0 });
  expect(
    acceptanceBefore.lower,
    'no lower is decided on the seed'
  ).toEqual({ accepted: 0, dismissed: 0 });

  const recordBefore = await page.evaluate(() =>
    Api.get('/api/parameter-writeback/record')
  );
  expect(
    recordBefore.reorder_points.pushed,
    'nothing has been pushed to an ERP on the seed'
  ).toBe(0);

  const driftAnswer = await page.evaluate(() =>
    Api.get('/api/drift?limit=1000&include_decided=true')
  );
  expect(Array.isArray(driftAnswer), 'the drift answer must be a list').toBe(
    true
  );
  expect(
    driftAnswer.every(
      (row) => !!row && typeof row === 'object' && row.decision === null
    ),
    'the seed holds no decided drift row'
  ).toBe(true);

  // The Reorder points card: the unmeasured acceptance line, no
  // direction line, no pushes block, and the undecided count.
  const card = page.locator('#ov-region-card-drift');
  expect(
    (
      await card
        .locator('[data-testid="ov-drift-acceptance-line"]')
        .textContent()
    ).trim(),
    'the acceptance line must spell that nothing is measured yet'
  ).toBe('No reorder-point decisions measured yet.');
  expect(
    await card
      .locator('[data-testid="ov-drift-acceptance-direction"]')
      .count(),
    'no direction line while nothing is decided'
  ).toBe(0);
  expect(
    await card.locator('[data-testid="ov-drift-pushes"]').count(),
    'no pushes block while nothing is pushed'
  ).toBe(0);
  expect(
    await toDecideCount(page),
    'the card counts the drift rows that carry no decision'
  ).toBe(undecidedCount(driftAnswer));

  // ---------------------------- The Work queue ---------------------------

  // Open the queue on the Reorder points tab with E2E-B selected
  // through the URL hash: the hash changes, nothing navigates, so no
  // load state covers the view's own /api/ traffic. Both waits are
  // armed before the hash changes, so a fast answer cannot slip past
  // either.
  const driftReadPromise = page.waitForResponse(isDriftListRead, {
    timeout: READ_TIMEOUT,
  });
  const historyReadPromise = page.waitForResponse(isDriftHistoryRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/queue?kind=drift&item=E2E-B&site=MAIN';
  });
  const driftRead = await driftReadPromise;
  const historyRead = await historyReadPromise;
  expect(
    driftRead.status(),
    'GET /api/drift must answer 200'
  ).toBe(200);
  expect(
    historyRead.status(),
    'the E2E-B history read must answer 200'
  ).toBe(200);
  const driftList = await driftRead.json();
  const historyBefore = await historyRead.json();
  expect(
    historyBefore,
    'the history of ' + ITEM + ' must start empty'
  ).toEqual([]);
  await settled(page);

  // The drift list follows the seed: both rows at MAIN with no
  // reorder point set and no decision, E2E-B's money at stake above 0.
  const rowA = rowOf(driftList, OTHER_ITEM);
  expect(
    rowA.category,
    'the ' + OTHER_ITEM + ' row must have no reorder point'
  ).toBe('no_reorder_point');
  expect(
    rowA.decision,
    'the ' + OTHER_ITEM + ' row must have no decision'
  ).toBeNull();
  const rowB = rowOf(driftList, ITEM);
  expect(
    rowB.category,
    'the ' + ITEM + ' row must have no reorder point'
  ).toBe('no_reorder_point');
  expect(
    rowB.decision,
    'the ' + ITEM + ' row must have no decision'
  ).toBeNull();
  expect(
    typeof rowB.money_at_stake === 'number',
    'the ' + ITEM + ' row must carry a money at stake'
  ).toBe(true);
  expect(
    rowB.money_at_stake,
    'the money at stake of the ' + ITEM + ' row must be above 0'
  ).toBeGreaterThan(0);

  // The tab counts the rows of the list whose decision is null.
  const tabCountLocator = page.locator('.q-tab[data-kind="drift"] .q-tab-count');
  expect(
    (await tabCountLocator.textContent()).trim(),
    'the drift tab must count the undecided drift rows'
  ).toBe(String(undecidedCount(driftList)));

  // The URL selected E2E-B: the selected row contains it and reads
  // Undecided, and the Accept button is enabled for a reorder-point
  // row.
  const selected = page.locator('.q-row[aria-current="true"]');
  expect(await selected.count(), 'exactly one row may be selected').toBe(1);
  expect(
    await selected.textContent(),
    'the selected row must contain ' + ITEM
  ).toContain(ITEM);
  expect(
    (await selected.locator('.q-row-badge').textContent()).trim(),
    'the selected row must read Undecided'
  ).toBe('Undecided');

  const accept = page.locator('#q-accept');
  await expect(
    accept,
    'the Accept button must be enabled for a reorder-point row'
  ).toBeEnabled();
  expect(
    (await accept.textContent()).trim(),
    'the Accept button must read "Accept new reorder point"'
  ).toBe('Accept new reorder point');

  // ------------------------------- Accept --------------------------------

  // The journey accepts: the click sends the POST, whose success
  // re-reads the row's history; both waits are armed with the click.
  const postPromise = page.waitForResponse(isDecisionPost, {
    timeout: READ_TIMEOUT,
  });
  const nextHistoryPromise = page.waitForResponse(isDriftHistoryRead, {
    timeout: READ_TIMEOUT,
  });
  await accept.click();
  const post = await postPromise;
  expect(
    post.status(),
    'the POST /api/drift/decisions must answer 201'
  ).toBe(201);
  expect(
    JSON.parse(post.request().postData()),
    'the body must be exactly the item, the site and the decision'
  ).toEqual({
    item_code: ITEM,
    site_code: SITE,
    decision: 'accepted',
  });

  // The answered decision snapshots the row as it stood.
  const decision = await post.json();
  // Its id is what the history entry below must equal; pinned to a
  // real value so that equality cannot pass with both sides
  // undefined.
  expect(
    typeof decision.id === 'string' && decision.id.length > 0,
    'the answered decision must carry its id'
  ).toBe(true);
  expect(
    decision.decision,
    'the answered decision must be accepted'
  ).toBe('accepted');
  expect(
    decision.recommended_reorder_point_units,
    'the answered decision must snapshot the row recommended point'
  ).toBe(rowB.reorder_point_units);
  expect(
    decision.current_reorder_point,
    'the answered decision must snapshot no current reorder point'
  ).toBeNull();
  expect(
    typeof decision.money_at_stake === 'number' &&
      Math.abs(decision.money_at_stake - rowB.money_at_stake) < 0.005,
    'the answered decision must snapshot the money at stake of the row to the cent'
  ).toBe(true);

  const historyAfter = await (await nextHistoryPromise).json();
  expect(
    historyAfter,
    'the next history read must hold one entry'
  ).toHaveLength(1);
  expect(
    historyAfter[0].id,
    'the history entry must be the answered decision'
  ).toBe(decision.id);

  // The screen paints the decision once the page has read it, so the
  // journey waits for the page's traffic to settle before it reads
  // the screen.
  await settled(page);

  expect(
    (await selected.locator('.q-row-badge').textContent()).trim(),
    'the accepted row must read Accepted'
  ).toBe('Accepted');
  expect(
    await page.locator('.q-history-item').count(),
    'the history block must hold one entry'
  ).toBe(1);
  expect(
    (await tabCountLocator.textContent()).trim(),
    'the drift tab must count one less than at first'
  ).toBe(String(undecidedCount(driftList) - 1));

  // ------------------------- The Overview after --------------------------

  // Back to #/overview through the URL hash, without a reload: the
  // decision marked the figures stale, so the Reorder points card
  // re-reads its acceptance answer — armed before the hash changes.
  const acceptanceReadPromise = page.waitForResponse(isAcceptanceRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/overview';
  });
  await page.waitForSelector('#view-overview', { state: 'visible' });
  const acceptanceRead = await acceptanceReadPromise;
  expect(
    acceptanceRead.status(),
    'the acceptance re-read must answer 200'
  ).toBe(200);
  const acceptanceAfter = await acceptanceRead.json();
  expect(
    acceptanceAfter.accepted.count,
    'the acceptance answer must count the accepted decision'
  ).toBe(1);
  expect(
    acceptanceAfter.dismissed.count,
    'the acceptance answer must hold no dismissal'
  ).toBe(0);
  // E2E-B has no reorder point, so accepting the recommendation
  // raises it.
  expect(
    acceptanceAfter.raise,
    'the accepted decision must count as a raise'
  ).toEqual({ accepted: 1, dismissed: 0 });
  expect(
    acceptanceAfter.lower,
    'no lower is decided'
  ).toEqual({ accepted: 0, dismissed: 0 });

  await settled(page);

  expect(
    (
      await card
        .locator('[data-testid="ov-drift-acceptance-line"]')
        .textContent()
    ).trim(),
    'the acceptance line must spell the measured acceptance'
  ).toBe(
    'Recommendation accepted in 1 of 1 decided rows (100%), 100% of the money at stake'
  );
  expect(
    (
      await card
        .locator('[data-testid="ov-drift-acceptance-direction"]')
        .textContent()
    ).trim(),
    'the direction line must spell the raise'
  ).toBe('Raises 1 of 1');
  expect(
    await toDecideCount(page),
    'the card must count one less to decide than before the decision'
  ).toBe(undecidedCount(driftAnswer) - 1);
  expect(
    await card.locator('[data-testid="ov-drift-pushes"]').count(),
    'still no pushes block: accepting pushed nothing'
  ).toBe(0);

  // Accepting records a decision; it pushes nothing to an ERP.
  const recordAfter = await page.evaluate(() =>
    Api.get('/api/parameter-writeback/record')
  );
  expect(
    recordAfter.reorder_points.pushed,
    'the record must still hold no pushed reorder point'
  ).toBe(0);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
