// E2E proof for issue 1956.
//
// One test walks the purchasing budget journey on the real stack,
// against the freshly migrated database seeded by app/e2e/seed.sql:
// it signs in with signIn(page, 'admin'), starts the watch, and opens
// #/settings through the URL hash, arming the waits for the page's
// own GET /api/purchase-budgets and GET
// /api/purchase-budgets/proposals before the hash changes and waiting
// for #view-settings to be visible. On the fresh database the list
// answers 200 with [] and the proposals answer 200 with the record
// no saves — the record's saved, with_proposal, taken, below and
// above all at 0.
//
// The month is the first proposals entry with a total_spend above 0
// (the journey fails when there is none), and the amount is that
// total_spend divided by 3, rounded down. Once settled, the card
// ([data-testid="purchase-budgets"]) reads its empty note, its
// proposals note with the answer's margin as a percent to one
// decimal, a trailing .0 dropped, its "no budget saved yet" record
// line, and one proposals row per proposals month in order: each
// row's data-month is the month and its spans read the month's name,
// "Proposed " and the proposed budget in dollars, and "Spend " and
// the total spend in dollars.
//
// Clicking the month's row's Use button leaves the set form holding
// the month and the proposed budget as String() writes it, and sends
// no /api/ request at all. Filling the amount input with the amount
// and clicking Save PUTs {"amount": <amount>} to
// /api/purchase-budgets/<month>, armed before the click, answered
// 200 with an integer id above 0, the month, the amount, an
// updated_at timestamp and a non-empty updated_by; the list re-read
// answers 200 with exactly the stored row, and the proposals
// re-read answers 200 with the record exactly saved 1, with_proposal
// 1, taken 0, below 1, above 0 and the month's entry a budget of the
// amount. Once settled the card carries no empty note, its
// Month/Budget/Updated head, one stored row reading the month's
// name, the amount in dollars and "Updated <date> by <person>" — the
// date the first ten characters of the answer's updated_at — its
// Delete button, the record line "Budgets saved at the proposal: 0
// of 1 (1 below, 0 above)" and the proposals rows of the new answer.
//
// On #/aggregate the page's own GET /api/aggregate/spend answers
// 200: its months hold the month with its total_spend the
// proposals' to the cent, its budget the amount, its remaining the
// amount less its total spend to the cent and over_budget true, and
// every other month a null budget, a null remaining and over_budget
// false. The page's own GET /api/aggregate/deferrals answers 200
// with the spend request's query string exactly, its months holding
// the month alone: its overrun the month's total spend less the
// amount to the cent, its suggested_value the summed value of its
// suggested candidates to the cent, and its uncovered the overrun
// less that sum, or 0 when that is below, to the cent. Once settled
// the table in [data-testid="aggregate-spend"] holds six rows —
// Month then the spend's months in order, and Committed, Planned,
// Total, Budget and Remaining with each month's figure in dollars —
// the month's negative remaining marked ([data-testid=
// "aggregate-over-budget"]) in dollars with its aria-label and title
// "Over budget by $" and the absolute rounded figure, the note
// ([data-testid="aggregate-spend-note"]) carrying no "No purchasing
// budget set" line, and one deferrals block ([data-testid=
// "aggregate-deferrals"]) holding one section whose h3 reads
// "<month>: over by " and the overrun in dollars, whose summary
// reads "Defer " the suggested value in dollars " across <n>
// order(s)" ending " to cover it." when the uncovered is 0 and
// otherwise "; " the uncovered in dollars " cannot be covered
// without a stockout.", whose warning is present exactly when
// next_month_over_after is true and whose table is a header row
// beside one row per candidate in order — the item and site, the
// quantity in units, the value in dollars, the cover days to one
// decimal (an em dash when null) and Suggested / Would stock out /
// nothing.
//
// On #/sop the page's own GET /api/sop/review answers 200, its
// months holding the month with its total_spend and remaining the
// spend's to the cent, its budget the amount and over_budget true.
// Once settled the cells of [data-testid="sop-table"] read the
// review's months in order after the first row's first cell, each
// month's budget in dollars on the Budget row, and Over budget / No
// budget / Within budget on the Budget status row, with exactly one
// td.sop-cell-status.sop-flag cell reading "Over budget".
//
// The journey deletes the budget from #/settings: the list re-read
// answers 200 with exactly the stored row, and clicking the row's
// .purchase-budget-delete button sends DELETE
// /api/purchase-budgets/<month>, armed before the click, answered
// 204; the list answers 200 with [] and the proposals answer 200
// with the record no saves. Once settled the card reads its empty
// note, carries no stored row and its record line reads "No budget
// saved against a proposal yet."
//
// On #/aggregate after the delete the spend answers 200 with every
// month a null budget, a null remaining and over_budget false — the
// months still holding the month — the table's Budget and Remaining
// rows read an em dash for each month, there is no over-budget mark
// and no deferrals block, the note reads the "No purchasing budget
// set" line, and the page sent no deferrals read. On #/sop after the
// delete the review's month has a null budget, a null remaining and
// over_budget false, and the table's Budget and Budget status rows
// read the answer as before with no flagged cell.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;
// The em dash the screen paints where a figure is null.
const EM_DASH = '\u2014';
// The three-letter English month names (January is index 0).
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The no-saves measure of the proposals' record.
const NO_SAVES = { saved: 0, with_proposal: 0, taken: 0, below: 0, above: 0 };

// Whole dollars the way the journey reads them: Math.round to the
// whole dollar with en-US thousands separators and no cents, the
// minus before the dollar sign when negative (-$3,800), an em dash
// when the figure is not a finite number.
function dollars(value) {
  if (typeof value !== 'number' || !isFinite(value)) {
    return EM_DASH;
  }
  const rounded = Math.round(value);
  return (rounded < 0 ? '-$' : '$') + Math.abs(rounded).toLocaleString('en-US');
}

// Whole units the way the journey reads them: Math.round with en-US
// thousands separators, an em dash when the figure is not a finite
// number.
function units(value) {
  if (typeof value !== 'number' || !isFinite(value)) {
    return EM_DASH;
  }
  return Math.round(value).toLocaleString('en-US');
}

// "Dec 2026" from a "YYYY-MM" month; the raw text when it is not a
// parseable month.
function monthName(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month));
  if (!match) {
    return String(month);
  }
  return MONTH_NAMES[parseInt(match[2], 10) - 1] + ' ' + match[1];
}

// "5" for 0.05 and "12.5" for 0.125: the margin times 100 to one
// decimal, a trailing .0 dropped.
function marginPercent(margin) {
  const text = (margin * 100).toFixed(1);
  if (text.charAt(text.length - 2) === '.' && text.charAt(text.length - 1) === '0') {
    return text.slice(0, -2);
  }
  return text;
}

// The cents of a figure as an integer, or NaN when the figure is
// missing, null or not a number: only a finite number carries cents.
function cents(value) {
  if (typeof value !== 'number' || !isFinite(value)) {
    return NaN;
  }
  return Math.round(value * 100);
}

// Asserts two figures agree to the cent, and that both are finite
// numbers: a missing, null or non-numeric figure must fail the proof
// instead of comparing NaN to NaN (which toBe passes) or reading
// null as zero cents.
function expectCents(actual, expected, message) {
  expect(
    typeof actual === 'number' && isFinite(actual),
    message + ' — the actual figure must be a finite number, got ' + JSON.stringify(actual)
  ).toBe(true);
  expect(
    typeof expected === 'number' && isFinite(expected),
    message + ' — the expected figure must be a finite number, got ' + JSON.stringify(expected)
  ).toBe(true);
  expect(cents(actual), message).toBe(cents(expected));
}

// The cells of one table: for each tr in order, the trimmed text of
// its th and td cells in order.
function tableCells(table) {
  return table.locator('tr').evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('th, td')).map((cell) => (cell.textContent || '').trim())
    )
  );
}

// One of the page's /api/ requests, by its URL path.
function isApiRequest(request) {
  try {
    return new URL(request.url()).pathname.indexOf('/api/') === 0;
  } catch (error) {
    return false;
  }
}

// The page's own stored-budgets list read.
function isBudgetsListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/purchase-budgets'
  );
}

// The page's own proposals read.
function isProposalsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/purchase-budgets/proposals'
  );
}

// The page's own store of one month's budget.
function isBudgetStore(month) {
  return (response) =>
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/purchase-budgets/' + month;
}

// The page's own removal of one month's budget.
function isBudgetDelete(month) {
  return (response) =>
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname === '/api/purchase-budgets/' + month;
}

// The page's own aggregate spend read.
function isSpendRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/aggregate/spend'
  );
}

// The page's own deferrals read.
function isDeferralsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/aggregate/deferrals'
  );
}

// The page's own S&OP review read.
function isReviewRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/sop/review'
  );
}

// The month entry of a months list answer.
function monthOf(months, month, what) {
  const index = months.findIndex((entry) => entry && entry.month === month);
  expect(index, what + ' must hold ' + month).toBeGreaterThan(-1);
  return months[index];
}

test('issue1956 e2e', async ({ page, request }) => {
  // The journey signs in, opens five screens and stores, reads and
  // deletes a budget over the seed's heavy projection reads: the
  // waits and the settles get the room a slow gate stack can need.
  test.setTimeout(10 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  const card = page.locator('[data-testid="purchase-budgets"]');

  // ------------- The Settings screen before anything is stored -------------

  // Open #/settings through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the card's own /api/ traffic.
  // The waits are armed before the hash changes.
  const budgetsListPromise = page.waitForResponse(isBudgetsListRead, { timeout: READ_TIMEOUT });
  const proposalsPromise = page.waitForResponse(isProposalsRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/settings';
  });
  await page.waitForSelector('#view-settings', { state: 'visible' });
  const budgetsListRead = await budgetsListPromise;
  const proposalsRead = await proposalsPromise;

  expect(budgetsListRead.status(), 'the GET /api/purchase-budgets must answer 200').toBe(200);
  const budgetsList = await budgetsListRead.json();
  expect(budgetsList, 'the fresh database must hold no stored budget').toEqual([]);

  expect(proposalsRead.status(), 'the GET /api/purchase-budgets/proposals must answer 200').toBe(200);
  const proposals = await proposalsRead.json();
  expect(proposals.record, 'the record must be no saves').toEqual(NO_SAVES);

  // The month: the first proposals entry with a total_spend above 0.
  const monthEntry = proposals.months.find(
    (entry) => entry && typeof entry.total_spend === 'number' && entry.total_spend > 0
  );
  expect(monthEntry, 'the proposals must hold a month with a total_spend above 0').not.toBeNull();
  const month = monthEntry.month;
  // The amount: that total_spend divided by 3, rounded down.
  const amount = Math.floor(monthEntry.total_spend / 3);

  await settled(page);

  // The card before anything is stored: the empty note, the
  // proposals note with the margin as a percent, the no-saves record
  // line and the proposals rows.
  expect(
    (await card.locator('.purchase-budgets-empty').textContent()).trim(),
    'the card must read its empty note'
  ).toBe('No purchasing budget set.');
  expect(
    (await card.locator('[data-testid="purchase-budget-proposals-note"]').textContent()).trim(),
    'the note must spell the margin as a percent'
  ).toBe(
    "Proposed from the plan's committed and planned spend, plus " + marginPercent(proposals.margin) + '%.'
  );
  expect(
    (await card.locator('[data-testid="purchase-budget-proposals-record"]').textContent()).trim(),
    'the record line must read no saves'
  ).toBe('No budget saved against a proposal yet.');

  // The proposals rows: one per proposals month, in order.
  const expectProposalRows = async (proposalsAnswer) => {
    const rows = card.locator('[data-testid="purchase-budget-proposal"]');
    expect(
      await rows.count(),
      'one proposals row per proposals month'
    ).toBe(proposalsAnswer.months.length);
    for (let i = 0; i < proposalsAnswer.months.length; i += 1) {
      const entry = proposalsAnswer.months[i];
      const row = rows.nth(i);
      expect(await row.getAttribute('data-month'), 'the row must hold the month').toBe(entry.month);
      const spans = row.locator('span');
      expect(await spans.count(), 'the row must carry its three spans').toBe(3);
      expect(
        (await spans.nth(0).textContent()).trim(),
        'the month span must read the month'
      ).toBe(monthName(entry.month));
      expect(
        (await spans.nth(1).textContent()).trim(),
        'the proposed span must read the proposal'
      ).toBe('Proposed ' + dollars(entry.proposed_budget));
      expect(
        (await spans.nth(2).textContent()).trim(),
        'the spend span must read the total spend'
      ).toBe('Spend ' + dollars(entry.total_spend));
    }
  };
  await expectProposalRows(proposals);

  // ---------------------------------- Use ----------------------------------

  // From before the click until after the settle, count the page's
  // /api/ requests: the Use button sends none.
  let apiRequestsSinceUse = 0;
  const useRequestCounter = (apiRequest) => {
    if (isApiRequest(apiRequest)) {
      apiRequestsSinceUse += 1;
    }
  };
  page.on('request', useRequestCounter);
  await card
    .locator('[data-testid="purchase-budget-proposal"][data-month="' + month + '"]')
    .locator('[data-testid="purchase-budget-use"]')
    .click();
  await settled(page);
  page.off('request', useRequestCounter);
  expect(apiRequestsSinceUse, 'the Use click must send no /api/ request').toBe(0);

  // The set form holds the row's month and proposed budget.
  expect(
    await page.locator('[data-testid="purchase-budget-month"]').inputValue(),
    'the month input must hold the month'
  ).toBe(month);
  expect(
    await page.locator('[data-testid="purchase-budget-amount"]').inputValue(),
    'the amount input must hold the proposed budget'
  ).toBe(String(monthEntry.proposed_budget));

  // ---------------------------------- Save ----------------------------------

  // Fill the amount input with the amount; the PUT and the card's
  // two re-reads are armed before the click.
  await page.locator('[data-testid="purchase-budget-amount"]').fill(String(amount));
  const storePromise = page.waitForResponse(isBudgetStore(month), { timeout: READ_TIMEOUT });
  const budgetsRereadPromise = page.waitForResponse(isBudgetsListRead, { timeout: READ_TIMEOUT });
  const proposalsRereadPromise = page.waitForResponse(isProposalsRead, { timeout: READ_TIMEOUT });
  await page.click('[data-testid="purchase-budget-save"]');
  const store = await storePromise;
  const budgetsReread = await budgetsRereadPromise;
  const proposalsReread = await proposalsRereadPromise;

  expect(store.status(), 'the PUT must answer 200').toBe(200);
  expect(
    JSON.parse(store.request().postData()),
    'the PUT body must be exactly the amount'
  ).toEqual({ amount: amount });

  // The answer: the stored row, who stored it and when.
  const stored = await store.json();
  expect(
    Number.isInteger(stored.id) && stored.id > 0,
    'the answer must carry an integer id above 0'
  ).toBe(true);
  expect(stored.month, 'the answer must hold the month').toBe(month);
  expect(stored.amount, 'the answer must hold the amount').toBe(amount);
  expect(
    /^\d{4}-\d{2}-\d{2}/.test(stored.updated_at),
    'the answer must carry its updated_at timestamp'
  ).toBe(true);
  expect(
    typeof stored.updated_by === 'string' && stored.updated_by !== '',
    'the answer must carry a non-empty updated_by'
  ).toBe(true);

  expect(budgetsReread.status(), 'the list re-read must answer 200').toBe(200);
  expect(await budgetsReread.json(), 'the list must hold exactly the stored row').toEqual([stored]);

  expect(proposalsReread.status(), 'the proposals re-read must answer 200').toBe(200);
  const proposalsAfterSave = await proposalsReread.json();
  expect(
    proposalsAfterSave.record,
    'the record must count the save below the proposal'
  ).toEqual({ saved: 1, with_proposal: 1, taken: 0, below: 1, above: 0 });
  expect(
    monthOf(proposalsAfterSave.months, month, 'the re-read proposals').budget,
    "the month's entry must hold the budget"
  ).toBe(amount);

  await settled(page);

  // The card after the save: the head, the stored row and the
  // record line, beside the proposals of the new answer.
  expect(await card.locator('.purchase-budgets-empty').count(), 'the empty note must be gone').toBe(0);

  const headSpans = card.locator('[data-testid="purchase-budget-head"] span');
  expect(await headSpans.count(), 'the head must label the three columns').toBe(3);
  expect((await headSpans.nth(0).textContent()).trim(), 'the head must label the month column').toBe('Month');
  expect((await headSpans.nth(1).textContent()).trim(), 'the head must label the budget column').toBe('Budget');
  expect((await headSpans.nth(2).textContent()).trim(), 'the head must label the updated column').toBe('Updated');

  const budgetRow = card.locator('[data-testid="purchase-budget-row"]');
  expect(await budgetRow.count(), 'exactly one stored row').toBe(1);
  expect(await budgetRow.getAttribute('data-month'), 'the row must hold the month').toBe(month);
  const rowSpans = budgetRow.locator('span');
  expect(await rowSpans.count(), 'the row must carry its three spans').toBe(3);
  expect(
    (await rowSpans.nth(0).textContent()).trim(),
    'the month span must read the month'
  ).toBe(monthName(month));
  expect((await rowSpans.nth(1).textContent()).trim(), 'the amount span must read the amount').toBe(dollars(amount));
  expect(
    (await rowSpans.nth(2).textContent()).trim(),
    'the updated span must spell the answer'
  ).toBe('Updated ' + stored.updated_at.slice(0, 10) + ' by ' + stored.updated_by);
  expect(
    (await budgetRow.locator('.purchase-budget-delete').textContent()).trim(),
    'the row must carry its Delete button'
  ).toBe('Delete');
  expect(
    (await card.locator('[data-testid="purchase-budget-proposals-record"]').textContent()).trim(),
    'the record line must count the save'
  ).toBe('Budgets saved at the proposal: 0 of 1 (1 below, 0 above)');

  // The proposals rows read the new answer, as before.
  await expectProposalRows(proposalsAfterSave);

  // --------------------- The Aggregate planning screen ---------------------

  // Open #/aggregate through the URL hash: the waits for the
  // page's own spend and deferrals reads are armed before the hash
  // changes.
  const spendPromise = page.waitForResponse(isSpendRead, { timeout: READ_TIMEOUT });
  const deferralsPromise = page.waitForResponse(isDeferralsRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/aggregate';
  });
  await page.waitForSelector('#view-aggregate', { state: 'visible' });
  const spendRead = await spendPromise;
  const deferralsRead = await deferralsPromise;

  expect(spendRead.status(), 'the GET /api/aggregate/spend must answer 200').toBe(200);
  const spend = await spendRead.json();
  const spendMonth = monthOf(spend.months, month, 'the spend answer');
  expectCents(
    spendMonth.total_spend,
    monthEntry.total_spend,
    'the spend total must match the proposals to the cent'
  );
  expect(spendMonth.budget, 'the month must hold the budget').toBe(amount);
  expectCents(
    spendMonth.remaining,
    amount - monthEntry.total_spend,
    'the remaining must be the amount less the total spend, to the cent'
  );
  expect(spendMonth.over_budget, 'the month must be over budget').toBe(true);
  for (const entry of spend.months) {
    if (entry.month === month) {
      continue;
    }
    expect(entry.budget, 'every other month must hold no budget').toBeNull();
    expect(entry.remaining, 'every other month must hold no remaining').toBeNull();
    expect(entry.over_budget, 'every other month must be within budget').toBe(false);
  }

  expect(deferralsRead.status(), 'the GET /api/aggregate/deferrals must answer 200').toBe(200);
  expect(
    new URL(deferralsRead.url()).search,
    'the deferrals read must carry the spend request query string'
  ).toBe(new URL(spendRead.url()).search);
  const deferrals = await deferralsRead.json();
  expect(
    deferrals.months.map((entry) => entry.month),
    'the deferrals must hold the month alone'
  ).toEqual([month]);
  const deferralEntry = deferrals.months[0];
  const suggestedSum = deferralEntry.candidates.reduce(
    (sum, candidate) => (candidate.suggested === true ? sum + candidate.value : sum),
    0
  );
  expectCents(
    deferralEntry.overrun,
    spendMonth.total_spend - amount,
    'the overrun must be the total spend less the amount, to the cent'
  );
  expectCents(
    deferralEntry.suggested_value,
    suggestedSum,
    'the suggested value must sum the suggested candidates, to the cent'
  );
  expectCents(
    deferralEntry.uncovered,
    Math.max(0, deferralEntry.overrun - deferralEntry.suggested_value),
    'the uncovered must be the overrun less that sum, or 0 when below, to the cent'
  );

  await settled(page);

  // The spend table: six rows, the months in order and every figure
  // in dollars.
  const spendRows = await tableCells(page.locator('[data-testid="aggregate-spend"] table'));
  expect(spendRows.length, 'the spend table must hold six rows').toBe(6);
  expect(spendRows[0], 'the first row must read the months in order').toEqual([
    'Month',
    ...spend.months.map((entry) => entry.month),
  ]);
  expect(spendRows[1], 'the Committed row').toEqual([
    'Committed',
    ...spend.months.map((entry) => dollars(entry.committed_spend)),
  ]);
  expect(spendRows[2], 'the Planned row').toEqual([
    'Planned',
    ...spend.months.map((entry) => dollars(entry.planned_spend)),
  ]);
  expect(spendRows[3], 'the Total row').toEqual([
    'Total',
    ...spend.months.map((entry) => dollars(entry.total_spend)),
  ]);
  expect(spendRows[4], 'the Budget row').toEqual([
    'Budget',
    ...spend.months.map((entry) => dollars(entry.budget)),
  ]);
  expect(spendRows[5], 'the Remaining row').toEqual([
    'Remaining',
    ...spend.months.map((entry) => dollars(entry.remaining)),
  ]);

  // The month's remaining carries the over-budget mark.
  const overBudgetCell = page.locator('[data-testid="aggregate-over-budget"]');
  expect(await overBudgetCell.count(), 'exactly one over-budget mark').toBe(1);
  expect(
    (await overBudgetCell.textContent()).trim(),
    'the mark must read the remaining in dollars'
  ).toBe(dollars(spendMonth.remaining));
  const overBudgetNote =
    'Over budget by $' + Math.abs(Math.round(spendMonth.remaining)).toLocaleString('en-US');
  expect(await overBudgetCell.getAttribute('aria-label'), 'the mark must carry its accessible name').toBe(overBudgetNote);
  expect(await overBudgetCell.getAttribute('title'), 'the mark must carry its title').toBe(overBudgetNote);

  expect(
    (await page.locator('[data-testid="aggregate-spend-note"]').textContent()),
    'the note must carry no no-budget line'
  ).not.toContain('No purchasing budget set \u2014 an admin can set one in Settings.');

  // The deferrals block: one section for the over-budget month.
  const deferralsBlock = page.locator('[data-testid="aggregate-deferrals"]');
  expect(await deferralsBlock.count(), 'the deferrals block must be present').toBe(1);
  const deferralMonthSection = deferralsBlock.locator('[data-testid="aggregate-deferral-month"]');
  expect(await deferralMonthSection.count(), 'one section for the over-budget month').toBe(1);
  expect(
    (await deferralMonthSection.locator('h3').textContent()).trim(),
    'the heading must read the overrun'
  ).toBe(month + ': over by ' + dollars(deferralEntry.overrun));

  const suggestedCount = deferralEntry.candidates.filter(
    (candidate) => candidate.suggested === true
  ).length;
  let summary =
    'Defer ' +
    dollars(deferralEntry.suggested_value) +
    ' across ' +
    suggestedCount +
    ' ' +
    (suggestedCount === 1 ? 'order' : 'orders');
  if (deferralEntry.uncovered === 0) {
    summary += ' to cover it.';
  } else {
    summary += '; ' + dollars(deferralEntry.uncovered) + ' cannot be covered without a stockout.';
  }
  expect(
    (await deferralMonthSection.locator('[data-testid="aggregate-deferral-summary"]').textContent()).trim(),
    'the summary must spell the suggestion'
  ).toBe(summary);
  expect(
    await deferralMonthSection.locator('[data-testid="aggregate-deferral-warning"]').count(),
    'the warning must be present exactly when next_month_over_after is true'
  ).toBe(deferralEntry.next_month_over_after ? 1 : 0);

  // The candidates table: the header row and one row per candidate
  // in order.
  const candidateRows = await tableCells(deferralMonthSection.locator('table'));
  expect(candidateRows[0], 'the header row').toEqual([
    'Item \u00b7 site',
    'Quantity',
    'Value',
    'Cover if deferred (days)',
    'Status',
  ]);
  expect(candidateRows.length, 'one row per candidate').toBe(deferralEntry.candidates.length + 1);
  deferralEntry.candidates.forEach((candidate, index) => {
    const row = candidateRows[index + 1];
    expect(row[0], 'the item and site').toBe(candidate.item_code + ' \u00b7 ' + candidate.site_code);
    expect(row[1], 'the quantity in units').toBe(units(candidate.quantity));
    expect(row[2], 'the value in dollars').toBe(dollars(candidate.value));
    expect(
      row[3],
      'the cover days to one decimal, an em dash when null'
    ).toBe(candidate.cover_days_if_deferred === null ? EM_DASH : candidate.cover_days_if_deferred.toFixed(1));
    expect(row[4], 'the status').toBe(
      candidate.suggested === true
        ? 'Suggested'
        : candidate.would_stock_out === true
          ? 'Would stock out'
          : ''
    );
  });

  // ----------------------------- The S&OP review ----------------------------

  // Open #/sop through the URL hash: the wait for the page's own
  // review read is armed before the hash changes.
  const reviewPromise = page.waitForResponse(isReviewRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/sop';
  });
  await page.waitForSelector('#view-sop', { state: 'visible' });
  const reviewRead = await reviewPromise;
  expect(reviewRead.status(), 'the GET /api/sop/review must answer 200').toBe(200);
  const review = await reviewRead.json();
  const reviewMonth = monthOf(review.months, month, 'the review answer');
  expectCents(
    reviewMonth.total_spend,
    spendMonth.total_spend,
    'the review total spend must match the spend to the cent'
  );
  expectCents(
    reviewMonth.remaining,
    spendMonth.remaining,
    'the review remaining must match the spend to the cent'
  );
  expect(reviewMonth.budget, 'the review month must hold the budget').toBe(amount);
  expect(reviewMonth.over_budget, 'the review month must be over budget').toBe(true);

  await settled(page);

  // The review table: the months in order, the Budget row in dollars
  // and the Budget status row.
  const sopTable = page.locator('[data-testid="sop-table"]');
  const sopRows = await tableCells(sopTable);
  expect(
    sopRows[0].slice(1),
    'the first row must read the review months in order'
  ).toEqual(review.months.map((entry) => entry.month));
  const sopBudgetRow = sopRows.find((row) => row[0] === 'Budget');
  expect(sopBudgetRow, 'the table must hold a Budget row').not.toBeUndefined();
  expect(
    sopBudgetRow.slice(1),
    'the Budget row must read each month budget in dollars'
  ).toEqual(review.months.map((entry) => dollars(entry.budget)));
  const sopStatusRow = sopRows.find((row) => row[0] === 'Budget status');
  expect(sopStatusRow, 'the table must hold a Budget status row').not.toBeUndefined();
  expect(sopStatusRow.slice(1), 'the Budget status row').toEqual(
    review.months.map((entry) =>
      entry.over_budget === true ? 'Over budget' : entry.budget === null ? 'No budget' : 'Within budget'
    )
  );
  const sopFlags = sopTable.locator('td.sop-cell-status.sop-flag');
  expect(await sopFlags.count(), 'exactly one flagged budget status cell').toBe(1);
  expect((await sopFlags.textContent()).trim(), 'the flag must read Over budget').toBe('Over budget');

  // ---------------------------------- Delete ---------------------------------

  // Back to #/settings through the URL hash: the wait for the
  // page's own list read is armed before the hash changes.
  const budgetsReread2Promise = page.waitForResponse(isBudgetsListRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/settings';
  });
  const budgetsReread2 = await budgetsReread2Promise;
  expect(budgetsReread2.status(), 'the list re-read must answer 200').toBe(200);
  expect(await budgetsReread2.json(), 'the list must still hold exactly the stored row').toEqual([stored]);
  await settled(page);

  // The DELETE and the card's two re-reads are armed before the
  // click on the row's Delete.
  const deletePromise = page.waitForResponse(isBudgetDelete(month), { timeout: READ_TIMEOUT });
  const budgetsReread3Promise = page.waitForResponse(isBudgetsListRead, { timeout: READ_TIMEOUT });
  const proposalsReread2Promise = page.waitForResponse(isProposalsRead, { timeout: READ_TIMEOUT });
  await budgetRow.locator('.purchase-budget-delete').click();
  const deleteRead = await deletePromise;
  const budgetsReread3 = await budgetsReread3Promise;
  const proposalsReread2 = await proposalsReread2Promise;

  expect(deleteRead.status(), 'the DELETE must answer 204').toBe(204);
  expect(budgetsReread3.status(), 'the list re-read must answer 200').toBe(200);
  expect(await budgetsReread3.json(), 'the list must hold no budget again').toEqual([]);
  expect(proposalsReread2.status(), 'the proposals re-read must answer 200').toBe(200);
  const proposalsAfterDelete = await proposalsReread2.json();
  expect(proposalsAfterDelete.record, 'the record must be no saves again').toEqual(NO_SAVES);

  await settled(page);

  // The card after the delete: the empty note, no stored row, the
  // no-saves record line.
  expect(
    (await card.locator('.purchase-budgets-empty').textContent()).trim(),
    'the card must read its empty note again'
  ).toBe('No purchasing budget set.');
  expect(await card.locator('[data-testid="purchase-budget-row"]').count(), 'no stored row may remain').toBe(0);
  expect(
    (await card.locator('[data-testid="purchase-budget-proposals-record"]').textContent()).trim(),
    'the record line must read no saves again'
  ).toBe('No budget saved against a proposal yet.');

  // --------------- The Aggregate planning screen after the delete ------------

  // From before the hash changes, count the page's deferrals reads:
  // none may go out.
  let deferralsReads = 0;
  const deferralsCounter = (apiRequest) => {
    if (
      isApiRequest(apiRequest) &&
      new URL(apiRequest.url()).pathname === '/api/aggregate/deferrals'
    ) {
      deferralsReads += 1;
    }
  };
  page.on('request', deferralsCounter);
  const spendRereadPromise = page.waitForResponse(isSpendRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/aggregate';
  });
  await page.waitForSelector('#view-aggregate', { state: 'visible' });
  const spendReread = await spendRereadPromise;
  expect(spendReread.status(), 'the spend re-read must answer 200').toBe(200);
  const spendAfterDelete = await spendReread.json();
  monthOf(spendAfterDelete.months, month, 'the spend re-read');
  for (const entry of spendAfterDelete.months) {
    expect(entry.budget, 'every month must hold no budget').toBeNull();
    expect(entry.remaining, 'every month must hold no remaining').toBeNull();
    expect(entry.over_budget, 'every month must be within budget').toBe(false);
  }

  await settled(page);
  page.off('request', deferralsCounter);
  expect(deferralsReads, 'the page must send no deferrals read').toBe(0);

  // The table after the delete: the Budget and Remaining rows read
  // an em dash for each month, and neither the mark nor the block
  // is there.
  const spendRowsAfterDelete = await tableCells(page.locator('[data-testid="aggregate-spend"] table'));
  expect(
    spendRowsAfterDelete[4],
    'the Budget row must read an em dash for each month'
  ).toEqual(['Budget', ...spendAfterDelete.months.map(() => EM_DASH)]);
  expect(
    spendRowsAfterDelete[5],
    'the Remaining row must read an em dash for each month'
  ).toEqual(['Remaining', ...spendAfterDelete.months.map(() => EM_DASH)]);
  expect(await page.locator('[data-testid="aggregate-over-budget"]').count(), 'no over-budget mark may remain').toBe(0);
  expect(await page.locator('[data-testid="aggregate-deferrals"]').count(), 'no deferrals block may remain').toBe(0);
  expect(
    (await page.locator('[data-testid="aggregate-spend-note"]').textContent()),
    'the note must read the no-budget line'
  ).toContain('No purchasing budget set \u2014 an admin can set one in Settings.');

  // -------------------- The S&OP review after the delete --------------------

  const reviewRereadPromise = page.waitForResponse(isReviewRead, { timeout: READ_TIMEOUT });
  await page.evaluate(() => {
    location.hash = '#/sop';
  });
  await page.waitForSelector('#view-sop', { state: 'visible' });
  const reviewReread = await reviewRereadPromise;
  expect(reviewReread.status(), 'the review re-read must answer 200').toBe(200);
  const reviewAfterDelete = await reviewReread.json();
  const reviewMonthAfterDelete = monthOf(reviewAfterDelete.months, month, 'the review re-read');
  expect(reviewMonthAfterDelete.budget, 'the month must hold no budget').toBeNull();
  expect(reviewMonthAfterDelete.remaining, 'the month must hold no remaining').toBeNull();
  expect(reviewMonthAfterDelete.over_budget, 'the month must not be over budget').toBe(false);

  await settled(page);

  // The table after the delete: the Budget and Budget status rows
  // read the answer, as before, with no flagged cell.
  const sopRowsAfterDelete = await tableCells(sopTable);
  const sopBudgetRowAfterDelete = sopRowsAfterDelete.find((row) => row[0] === 'Budget');
  expect(
    sopBudgetRowAfterDelete.slice(1),
    'the Budget row must read the answer'
  ).toEqual(reviewAfterDelete.months.map((entry) => dollars(entry.budget)));
  const sopStatusRowAfterDelete = sopRowsAfterDelete.find((row) => row[0] === 'Budget status');
  expect(
    sopStatusRowAfterDelete.slice(1),
    'the Budget status row must read the answer'
  ).toEqual(
    reviewAfterDelete.months.map((entry) =>
      entry.over_budget === true ? 'Over budget' : entry.budget === null ? 'No budget' : 'Within budget'
    )
  );
  expect(
    await sopTable.locator('td.sop-cell-status.sop-flag').count(),
    'no budget status cell may be flagged'
  ).toBe(0);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error('watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n'));
  }
});
