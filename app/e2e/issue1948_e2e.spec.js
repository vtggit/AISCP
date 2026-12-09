// E2E proof for issue 1948.
//
// One test walks the S&OP sign-off journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch and opens #/sop through the URL
// hash, with waits armed before the hash changes for the page's own
// GET /api/sop/review (whose months query parameter must be 3) and
// GET /api/sop/signoffs/proposals reads. Both answer 200: the review
// holds a YYYY-MM review month its as_of starts with, a 3-month
// horizon the first of which is the review month, and null
// latest_signoff, since_signoff and signoff_proposal; the proposals
// answer is exactly the all-zero body. The status card reads that
// review — its line, "Not signed off yet", no note, no proposal, the
// record line "No sign-off compared with a proposal yet." and the
// "Sign off <month>" button — and the screen carries no drift block.
// The Sign-offs section's list read (armed before its Show
// sign-offs click) answers 200 with []; settled, the section reads
// "No sign-offs yet." and its button "Refresh sign-offs".
//
// The first sign-off, with a note: the panel opens on its button,
// holds its "This records that <month> was reviewed..." sentence and
// gets the note. Confirming sends the POST /api/sop/signoffs — armed
// with the next review, proposals and list reads — which answers 201
// with the month, the 3-month horizon and the note exactly, a
// positive whole id, the review month, the note, a non-empty actor,
// a created_at timestamp and figures equal to the review the journey
// read. The review read again answers 200 with the stored row
// without its figures as latest_signoff, a since_signoff against
// that row — its months the review's months in order, every delta
// 0, null only where the review's own value is null —
// signoff_proposal null and every other field as before. The
// proposals answer is exactly the one-sign-off body, the month
// without a proposal; the list answer is exactly the stored row
// without its figures. Settled, the panel is gone, the status card
// and the drift block read the new review and the list reads the one
// row. The row's View figures sends GET /api/sop/signoffs/<id> —
// 200, the POST's answer: the figures title names the sign-off, its
// month table holds the same cells as the live review's, it carries
// no drift block and Close hides it.
//
// The second sign-off, without a note: the panel opens again and
// Confirm, with the same four waits armed, sends the month and the
// 3-month horizon exactly: 201, a null note, an id above the first
// and figures equal to the review read after the first sign-off, its
// drift included. The review read again holds the second row as
// latest_signoff with a drift-less since_signoff against it and
// signoff_proposal null; the proposals answer stands as after the
// first sign-off; the list is exactly the two rows without their
// figures, the second first. Settled, the panel is gone, the status
// card has no note line and the list's first row reads an em dash
// for its note. The second row's stored figures carry a
// since_signoff; its View figures — the list's first — shows the
// same month table as the live review, no drift block and Close
// hides it, the same checks as the first.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The note the journey stores with the first sign-off.
const NOTE = 'Reviewed in the e2e journey';
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;
// The glyphs the screen spells with.
const EM_DASH = '\u2014';
const MIDDLE_DOT = '\u00b7';

// The drift table's rows in the screen's order: the row label beside
// the since_signoff delta field and the review month field it diffs.
const DRIFT_ROWS = [
  ['Demand units', 'demand_units_delta', 'demand_units'],
  ['From demand signals', 'signal_units_delta', 'signal_units'],
  ['Demand value', 'demand_value_delta', 'demand_value'],
  ['Open supply value', 'supply_value_delta', 'supply_value'],
  ['Planned receipts value', 'planned_receipts_value_delta', 'planned_receipts_value'],
  ['Total spend', 'total_spend_delta', 'total_spend'],
  ['Budget', 'budget_delta', 'budget'],
];

// "The date of" a timestamp: its part before the T.
function dateOf(timestamp) {
  return String(timestamp).split('T')[0];
}

// "The signer" of a row: its actor_name, or its actor when that is
// null or blank — the way the screen names the signer.
function signer(row) {
  const name = row.actor_name;
  return typeof name === 'string' && name !== '' ? name : row.actor;
}

// The stored row without its figures: the shape the list read and
// the review's latest_signoff answer.
function withoutFigures(row) {
  return {
    id: row.id,
    month: row.month,
    note: row.note,
    actor: row.actor,
    actor_name: row.actor_name,
    created_at: row.created_at,
  };
}

// A review with the fields the comparison names stripped: the
// "every other field" check runs on all the rest, whatever they are.
function withoutFields(review, fields) {
  const rest = {};
  for (const key of Object.keys(review)) {
    if (fields.indexOf(key) === -1) {
      rest[key] = review[key];
    }
  }
  return rest;
}

// A table's cells: for each tr in order, the trimmed text of its th
// and td cells in order.
async function tableCells(table) {
  return table.locator('tr').evaluateAll((rows) =>
    rows.map((row) =>
      Array.prototype.slice
        .call(row.querySelectorAll('th, td'))
        .map((cell) => cell.textContent.trim())
    )
  );
}

// The journey's drift invariant: the since months are the review's
// months in order and every delta is 0 — null only where the
// review's own value for that month is null.
function expectNoDrift(since, reviewMonths) {
  expect(
    since.months.map((entry) => entry.month),
    'the since months must be the review months in order'
  ).toEqual(reviewMonths.map((month) => month.month));
  for (const entry of since.months) {
    const current = reviewMonths.find((month) => month.month === entry.month);
    expect(
      current,
      'the review must carry the since month ' + entry.month
    ).toBeDefined();
    for (const [label, deltaField, valueField] of DRIFT_ROWS) {
      const delta = entry[deltaField];
      if (current[valueField] === null || current[valueField] === undefined) {
        expect(
          delta,
          label + ' must be a null delta where the review value is null'
        ).toBeNull();
      } else {
        expect(
          delta,
          label + ' must be a 0 delta while nothing has moved'
        ).toBe(0);
      }
    }
  }
}

// The status card's reading of one review answer: the status line,
// the sign-off line and its note, the absent proposal, the record
// line and the open button.
async function expectStatusCard(page, review) {
  const month = review.review_month;
  const status = page.locator('[data-testid="sop-status"]');
  const signoff = page.locator('[data-testid="sop-signoff"]');
  const note = page.locator('[data-testid="sop-signoff-note"]');
  const proposal = page.locator('[data-testid="sop-signoff-proposal"]');
  const record = page.locator('[data-testid="sop-signoff-record"]');
  const open = page.locator('[data-testid="sop-signoff-open"]');

  expect(
    (await status.textContent()).trim(),
    'the status line must name the review month and its as of'
  ).toBe('Review month ' + month + ' ' + MIDDLE_DOT + ' as of ' + review.as_of);

  const row = review.latest_signoff;
  if (row === null) {
    expect(
      (await signoff.textContent()).trim(),
      'an unsigned month must read Not signed off yet'
    ).toBe('Not signed off yet');
    expect(await note.count(), 'an unsigned month must carry no note').toBe(0);
    expect(
      (await open.textContent()).trim(),
      'the open button must offer the first sign-off'
    ).toBe('Sign off ' + month);
  } else {
    expect(
      (await signoff.textContent()).trim(),
      'the sign-off line must name the signer and the date'
    ).toBe('Signed off by ' + signer(row) + ' on ' + dateOf(row.created_at));
    if (row.note === null) {
      expect(await note.count(), 'a null note must leave no note line').toBe(0);
    } else {
      expect(await note.count(), 'the note must have its line').toBe(1);
      expect(
        (await note.textContent()).trim(),
        'the note line must read the note'
      ).toBe(row.note);
    }
    expect(
      (await open.textContent()).trim(),
      'a signed month must offer the sign-off again'
    ).toBe('Sign off ' + month + ' again');
  }
  expect(await proposal.count(), 'this journey never renders a proposal').toBe(0);
  expect(
    (await record.textContent()).trim(),
    'the record line must stand at no comparison'
  ).toBe('No sign-off compared with a proposal yet.');
}

// The drift block's reading of one review answer: absent with a null
// since_signoff, else its base sentence and its delta table — a 0
// delta reading No change, a null one the em dash.
async function expectSinceBlock(page, review) {
  const block = page.locator('[data-testid="sop-since"]');
  const since = review.since_signoff;
  if (since === null) {
    expect(
      await block.count(),
      'a null since_signoff must leave no drift block'
    ).toBe(0);
    return;
  }
  expect(await block.count(), 'the drift block must be on the page').toBe(1);
  expect(
    (await block.locator('[data-testid="sop-since-base"]').textContent()).trim(),
    'the drift base must name the signed month, signer and date'
  ).toBe(
    'Compared with the sign-off of ' +
      since.signed_month +
      ' by ' +
      since.signed_by +
      ' on ' +
      dateOf(since.signed_at)
  );
  const cells = await tableCells(block.locator('[data-testid="sop-since-table"]'));
  expect(cells[0], 'the drift table must open with the months row').toEqual(
    [''].concat(since.months.map((entry) => entry.month))
  );
  for (let i = 0; i < DRIFT_ROWS.length; i++) {
    const expected = [DRIFT_ROWS[i][0]];
    for (const entry of since.months) {
      const delta = entry[DRIFT_ROWS[i][1]];
      expected.push(delta === 0 ? 'No change' : EM_DASH);
    }
    expect(cells[i + 1], DRIFT_ROWS[i][0] + ' must read its deltas').toEqual(expected);
  }
}

// The Sign-offs list's reading of its rows, newest first: the header
// and one row per sign-off, its note an em dash when null.
async function expectHistoryTable(page, rows) {
  const cells = await tableCells(page.locator('[data-testid="sop-history-table"]'));
  const expected = [['Month', 'Signed by', 'Date', 'Note', '']];
  for (const row of rows) {
    expected.push([
      row.month,
      signer(row),
      dateOf(row.created_at),
      row.note === null ? EM_DASH : row.note,
      'View figures',
    ]);
  }
  expect(cells, 'the list must read its rows').toEqual(expected);
}

// A sign-off's stored figures on screen: the title naming the
// sign-off, the month table holding the same cells as the live
// review's and no drift block inside.
async function expectFrozenFigures(figuresBlock, row, liveTable) {
  expect(await figuresBlock.count(), 'the figures must be on the page').toBe(1);
  expect(
    (await figuresBlock.locator('.sop-history-figures-title').textContent()).trim(),
    'the figures title must name the sign-off'
  ).toBe('Figures as signed on ' + dateOf(row.created_at) + ' by ' + signer(row));
  const frozenTable = figuresBlock.locator('[data-testid="sop-history-figures-table"]');
  expect(await frozenTable.count(), 'the figures must hold their month table').toBe(1);
  const frozen = await tableCells(frozenTable);
  expect(frozen.length, 'the frozen month table must have rows').toBeGreaterThan(1);
  expect(
    frozen,
    'the frozen figures must hold the live review month table'
  ).toEqual(await tableCells(liveTable));
  expect(
    await figuresBlock.locator('[data-testid="sop-since"]').count(),
    'the frozen figures must carry no drift block'
  ).toBe(0);
}

// The page's own review read, whatever horizon it asks for.
function isReviewRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/review'
  );
}

// The page's own sign-off-proposals read.
function isProposalsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/signoffs/proposals'
  );
}

// The page's own sign-offs list read (the one row's detail read has
// a longer path).
function isSignoffsListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/signoffs'
  );
}

// The page's own sign-off detail read of one stored row.
function isSignoffDetailRead(id) {
  return (response) =>
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/signoffs/' + id;
}

// The page's own sign-off write.
function isSignoffPost(response) {
  return (
    response.request().method() === 'POST' &&
    new URL(response.url()).pathname === '/api/sop/signoffs'
  );
}

// The proposals answer while one month is signed without a stored
// proposal.
function oneUnsignedMonth(reviewMonth) {
  return {
    signoffs: 1,
    proposed: 0,
    not_proposed: 0,
    without_proposal: 1,
    months: [{ month: reviewMonth, proposed: null }],
  };
}

test('issue1948 e2e', async ({ page, request }) => {
  // The sign-in, the review loads, the two sign-offs and the figures
  // reads get the room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // --------------------- The review before the sign-off ---------------------

  // Open #/sop through the URL hash: the waits for the page's own
  // review and proposals reads are armed before the hash changes.
  const firstReviewPromise = page.waitForResponse(isReviewRead, {
    timeout: READ_TIMEOUT,
  });
  const firstProposalsPromise = page.waitForResponse(isProposalsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/sop';
  });
  await page.waitForSelector('#view-sop', { state: 'visible' });
  const firstReviewRead = await firstReviewPromise;
  expect(
    firstReviewRead.status(),
    'the GET /api/sop/review must answer 200'
  ).toBe(200);
  expect(
    new URL(firstReviewRead.url()).searchParams.get('months'),
    'the review read must ask for the 3-month horizon'
  ).toBe('3');
  const firstProposalsRead = await firstProposalsPromise;
  expect(
    firstProposalsRead.status(),
    'the GET /api/sop/signoffs/proposals must answer 200'
  ).toBe(200);
  await settled(page);

  const firstReview = await firstReviewRead.json();
  expect(
    firstReview.review_month,
    'the review month must be a YYYY-MM month'
  ).toMatch(/^\d{4}-\d{2}$/);
  expect(
    String(firstReview.as_of).startsWith(firstReview.review_month),
    'the as of must start with the review month'
  ).toBe(true);
  expect(firstReview.horizon_months, 'the horizon must be 3 months').toBe(3);
  expect(firstReview.months, 'the review must hold 3 months').toHaveLength(3);
  expect(
    firstReview.months[0].month,
    'the first month must be the review month'
  ).toBe(firstReview.review_month);
  expect(firstReview.latest_signoff, 'no sign-off is stored yet').toBeNull();
  expect(firstReview.since_signoff, 'no sign-off is stored yet').toBeNull();
  expect(firstReview.signoff_proposal, 'no sign-off is stored yet').toBeNull();

  expect(
    await firstProposalsRead.json(),
    'the proposals must be exactly the all-zero body'
  ).toEqual({
    signoffs: 0,
    proposed: 0,
    not_proposed: 0,
    without_proposal: 0,
    months: [],
  });

  await expectStatusCard(page, firstReview);
  await expectSinceBlock(page, firstReview);

  // The Sign-offs list, asked for through the section's own button:
  // the read is armed before the click.
  const firstListPromise = page.waitForResponse(isSignoffsListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.locator('[data-testid="sop-history-show"]').click();
  const firstListRead = await firstListPromise;
  expect(firstListRead.status(), 'the GET /api/sop/signoffs must answer 200').toBe(200);
  expect(await firstListRead.json(), 'no sign-offs are stored yet').toEqual([]);
  await settled(page);
  expect(
    (await page.locator('[data-testid="sop-history-empty"]').textContent()).trim(),
    'the empty list must read its note'
  ).toBe('No sign-offs yet.');
  expect(
    (await page.locator('[data-testid="sop-history-show"]').textContent()).trim(),
    'a loaded list must offer the refresh'
  ).toBe('Refresh sign-offs');

  // --------------------- The first sign-off, with a note ---------------------

  // The panel opens on the open button, with its sentence.
  await page.locator('[data-testid="sop-signoff-open"]').click();
  const panel = page.locator('[data-testid="sop-signoff-panel"]');
  expect(await panel.count(), 'the panel must show').toBe(1);
  expect(await panel.textContent(), 'the panel must hold its sentence').toContain(
    'This records that ' +
      firstReview.review_month +
      " was reviewed and stores today's figures. It changes nothing in the plan or the ERP."
  );
  await page.locator('[data-testid="sop-signoff-text"]').fill(NOTE);

  // Confirming sends the write and the three re-reads: all four
  // waits are armed before the click.
  const firstPostPromise = page.waitForResponse(isSignoffPost, {
    timeout: READ_TIMEOUT,
  });
  const secondReviewPromise = page.waitForResponse(isReviewRead, {
    timeout: READ_TIMEOUT,
  });
  const secondProposalsPromise = page.waitForResponse(isProposalsRead, {
    timeout: READ_TIMEOUT,
  });
  const secondListPromise = page.waitForResponse(isSignoffsListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.locator('[data-testid="sop-signoff-confirm"]').click();

  const firstPost = await firstPostPromise;
  expect(firstPost.status(), 'the POST /api/sop/signoffs must answer 201').toBe(201);
  expect(
    JSON.parse(firstPost.request().postData()),
    'the POST body must be exactly the month, the horizon and the note'
  ).toEqual({
    month: firstReview.review_month,
    months: 3,
    note: NOTE,
  });

  const storedFirst = await firstPost.json();
  expect(
    Number.isInteger(storedFirst.id) && storedFirst.id > 0,
    'the stored row must carry a positive whole id'
  ).toBe(true);
  expect(storedFirst.month, 'the stored row must sign the review month').toBe(
    firstReview.review_month
  );
  expect(storedFirst.note, 'the stored row must carry the note').toBe(NOTE);
  expect(
    typeof storedFirst.actor === 'string' && storedFirst.actor !== '',
    'the stored row must carry a non-empty actor'
  ).toBe(true);
  expect(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(storedFirst.created_at),
    'the stored row must carry its created_at timestamp'
  ).toBe(true);
  expect(
    storedFirst.figures,
    'the stored figures must be the review the journey read'
  ).toEqual(firstReview);
  const firstRow = withoutFigures(storedFirst);

  const secondReviewRead = await secondReviewPromise;
  expect(secondReviewRead.status(), 'the review read again must answer 200').toBe(200);
  const secondReview = await secondReviewRead.json();
  expect(
    secondReview.latest_signoff,
    'the latest sign-off must be the stored row without its figures'
  ).toEqual(firstRow);
  expect(secondReview.since_signoff, 'the drift must run against the stored row').not.toBeNull();
  expect(secondReview.since_signoff.signoff_id, 'the drift must name the row').toBe(
    storedFirst.id
  );
  expect(secondReview.since_signoff.signed_month, 'the drift must sign the month').toBe(
    storedFirst.month
  );
  expect(
    secondReview.since_signoff.signed_at,
    'the drift must carry the row date'
  ).toBe(storedFirst.created_at);
  expect(secondReview.since_signoff.signed_by, 'the drift must name the signer').toBe(
    signer(firstRow)
  );
  expect(
    secondReview.since_signoff.signed_as_of,
    'the drift must be signed as of the review the journey read'
  ).toBe(firstReview.as_of);
  expectNoDrift(secondReview.since_signoff, firstReview.months);
  expect(secondReview.signoff_proposal, 'a signed month must carry no proposal').toBeNull();
  expect(
    withoutFields(secondReview, ['latest_signoff', 'since_signoff', 'signoff_proposal']),
    'every other field must stand as before'
  ).toEqual(
    withoutFields(firstReview, ['latest_signoff', 'since_signoff', 'signoff_proposal'])
  );

  const secondProposalsRead = await secondProposalsPromise;
  expect(secondProposalsRead.status(), 'the proposals read must answer 200').toBe(200);
  expect(
    await secondProposalsRead.json(),
    'the proposals must be exactly the one-sign-off body'
  ).toEqual(oneUnsignedMonth(firstReview.review_month));

  const secondListRead = await secondListPromise;
  expect(secondListRead.status(), 'the list read must answer 200').toBe(200);
  expect(
    await secondListRead.json(),
    'the list must be exactly the stored row without its figures'
  ).toEqual([firstRow]);

  await settled(page);
  expect(await panel.count(), 'the panel must be gone').toBe(0);
  await expectStatusCard(page, secondReview);
  await expectSinceBlock(page, secondReview);
  await expectHistoryTable(page, [firstRow]);

  // -------------------------- Its stored figures --------------------------

  // The row's View figures sends the detail read: armed before the
  // click.
  const firstFiguresPromise = page.waitForResponse(isSignoffDetailRead(storedFirst.id), {
    timeout: READ_TIMEOUT,
  });
  await page.locator('[data-testid="sop-history-view"]').click();
  const firstFiguresRead = await firstFiguresPromise;
  expect(
    firstFiguresRead.status(),
    'the GET /api/sop/signoffs/<id> must answer 200'
  ).toBe(200);
  expect(
    await firstFiguresRead.json(),
    'the detail must be the POST answer'
  ).toEqual(storedFirst);
  await settled(page);

  const firstFiguresBlock = page.locator('[data-testid="sop-history-figures"]');
  await expectFrozenFigures(
    firstFiguresBlock,
    firstRow,
    page.locator('[data-testid="sop-table"]')
  );
  await page.locator('[data-testid="sop-history-close"]').click();
  expect(await firstFiguresBlock.count(), 'Close must hide the figures').toBe(0);

  // ------------------- The second sign-off, without a note -------------------

  // The panel opens again on the open button.
  await page.locator('[data-testid="sop-signoff-open"]').click();
  expect(await panel.count(), 'the panel must show again').toBe(1);

  // The same four waits armed before the confirm click.
  const secondPostPromise = page.waitForResponse(isSignoffPost, {
    timeout: READ_TIMEOUT,
  });
  const thirdReviewPromise = page.waitForResponse(isReviewRead, {
    timeout: READ_TIMEOUT,
  });
  const thirdProposalsPromise = page.waitForResponse(isProposalsRead, {
    timeout: READ_TIMEOUT,
  });
  const thirdListPromise = page.waitForResponse(isSignoffsListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.locator('[data-testid="sop-signoff-confirm"]').click();

  const secondPost = await secondPostPromise;
  expect(secondPost.status(), 'the POST /api/sop/signoffs must answer 201').toBe(201);
  expect(
    JSON.parse(secondPost.request().postData()),
    'the POST body must be exactly the month and the horizon'
  ).toEqual({ month: firstReview.review_month, months: 3 });

  const storedSecond = await secondPost.json();
  expect(storedSecond.note, 'the second sign-off must store a null note').toBeNull();
  expect(
    Number.isInteger(storedSecond.id) && storedSecond.id > storedFirst.id,
    'the second id must be above the first'
  ).toBe(true);
  expect(
    storedSecond.figures.since_signoff,
    'the second stored figures must carry a since_signoff'
  ).not.toBeNull();
  expect(
    storedSecond.figures,
    'the second stored figures must be the review read after the first sign-off, its drift included'
  ).toEqual(secondReview);
  const secondRow = withoutFigures(storedSecond);

  const thirdReviewRead = await thirdReviewPromise;
  expect(thirdReviewRead.status(), 'the review read again must answer 200').toBe(200);
  const thirdReview = await thirdReviewRead.json();
  expect(
    thirdReview.latest_signoff,
    'the latest sign-off must be the second stored row without its figures'
  ).toEqual(secondRow);
  expect(
    thirdReview.since_signoff,
    'the drift must run against the second row'
  ).not.toBeNull();
  expect(thirdReview.since_signoff.signoff_id, 'the drift must name the second row').toBe(
    storedSecond.id
  );
  expect(thirdReview.since_signoff.signed_month, 'the drift must sign the month').toBe(
    storedSecond.month
  );
  expect(
    thirdReview.since_signoff.signed_at,
    'the drift must carry the second row date'
  ).toBe(storedSecond.created_at);
  expect(thirdReview.since_signoff.signed_by, 'the drift must name the signer').toBe(
    signer(secondRow)
  );
  expect(
    thirdReview.since_signoff.signed_as_of,
    'the drift must be signed as of the review read after the first sign-off'
  ).toBe(secondReview.as_of);
  expectNoDrift(thirdReview.since_signoff, secondReview.months);
  expect(thirdReview.signoff_proposal, 'a signed month must carry no proposal').toBeNull();
  expect(
    withoutFields(thirdReview, ['latest_signoff', 'since_signoff', 'signoff_proposal']),
    'every other field must stand as before'
  ).toEqual(
    withoutFields(secondReview, ['latest_signoff', 'since_signoff', 'signoff_proposal'])
  );

  const thirdProposalsRead = await thirdProposalsPromise;
  expect(thirdProposalsRead.status(), 'the proposals read must answer 200').toBe(200);
  expect(
    await thirdProposalsRead.json(),
    'the proposals must stand as after the first sign-off'
  ).toEqual(oneUnsignedMonth(firstReview.review_month));

  const thirdListRead = await thirdListPromise;
  expect(thirdListRead.status(), 'the list read must answer 200').toBe(200);
  expect(
    await thirdListRead.json(),
    'the list must be exactly the two rows without their figures, the second first'
  ).toEqual([secondRow, firstRow]);

  await settled(page);
  expect(await panel.count(), 'the panel must be gone').toBe(0);
  await expectStatusCard(page, thirdReview);
  await expectSinceBlock(page, thirdReview);
  await expectHistoryTable(page, [secondRow, firstRow]);

  // The second row's stored figures — the list's first View figures.
  const secondFiguresPromise = page.waitForResponse(isSignoffDetailRead(storedSecond.id), {
    timeout: READ_TIMEOUT,
  });
  const viewButtons = page.locator('[data-testid="sop-history-view"]');
  expect(await viewButtons.count(), 'the list must hold the two View figures').toBe(2);
  await viewButtons.first().click();
  const secondFiguresRead = await secondFiguresPromise;
  expect(
    secondFiguresRead.status(),
    'the GET /api/sop/signoffs/<id> must answer 200'
  ).toBe(200);
  expect(
    await secondFiguresRead.json(),
    'the detail must be the second POST answer'
  ).toEqual(storedSecond);
  await settled(page);

  const secondFiguresBlock = page.locator('[data-testid="sop-history-figures"]');
  await expectFrozenFigures(
    secondFiguresBlock,
    secondRow,
    page.locator('[data-testid="sop-table"]')
  );
  await page.locator('[data-testid="sop-history-close"]').click();
  expect(await secondFiguresBlock.count(), 'Close must hide the figures').toBe(0);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
