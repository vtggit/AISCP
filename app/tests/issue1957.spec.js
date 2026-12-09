// Proving spec for AIERP issue #1957 — the S&OP review view's
// whole-dollar formatter (#/sop, app/js/sop.js): a negative figure
// has its minus before the dollar sign, as in -$91,853, and a
// figure that rounds to zero reads $0. The formatter serves the
// review's month table and, through the panel host, the frozen
// figures of a past sign-off, so the proof checks both.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the review, for whatever
// horizon is asked — four months, 2026-11 over budget with a
// negative remaining, 2026-12 within budget with a remaining that
// rounds to zero, 2027-01 over budget with a negative remaining
// that rounds to zero, and 2027-02 with no budget at all; the
// stored sign-offs list — the one 2026-10 sign-off, id 7; its
// frozen figures — two months, 2026-09 over budget with a negative
// remaining and 2026-10 with a positive one; and everything else a
// 404. The sign-in goes through bootAs in app/tests/session.js, as
// an admin, on #/sop at 1440x900, and every page error is recorded.
//
// Proves:
//   * the month table's rows, found by their label cell, read in
//     month order — Remaining: -$91,853, $0, $0, an em dash;
//     Budget: $5,000,000, $4,000,000, $100, an em dash; Total
//     spend: $5,091,853, $4,000,000, $100, $4,681,500; Budget
//     status: Over budget, Within budget, Over budget, No budget;
//   * after Show sign-offs and the sign-off's View figures, the
//     frozen figures' table reads, in month order — Remaining:
//     -$500, $1,234,568; Budget: $4,000,000, $5,000,000;
//   * the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1957 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

const EM_DASH = '\u2014';

// One month of the review answer: the review's usual unit and
// value fields, plus the month's own money figures.
function month(month, totalSpend, budget, remaining, overBudget) {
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
    total_spend: totalSpend,
    budget: budget,
    remaining: remaining,
    over_budget: overBudget,
  };
}

// The review answer, whatever horizon is asked: review month
// 2026-11, no sign-off yet, four months in the answer's order. A
// fresh copy per call.
function reviewAnswer() {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: null,
    months: [
      month('2026-11', 5091852.87, 5000000, -91852.87, true),
      month('2026-12', 3999999.6, 4000000, 0.4, false),
      month('2027-01', 100.4, 100, -0.4, true),
      month('2027-02', 4681500, null, null, false),
    ],
  };
}

// The one stored sign-off: 2026-10, id 7, by "Pat Admin" on
// 2026-10-05 with the note "Agreed". A fresh copy per call.
function signoff7() {
  return {
    id: 7,
    month: '2026-10',
    actor: 'ca-admin',
    actor_name: 'Pat Admin',
    created_at: '2026-10-05T14:30:00Z',
    note: 'Agreed',
  };
}

// Sign-off 7's frozen figures: the sign-off with two months, 2026-09
// over budget with a negative remaining and 2026-10 with a positive
// one, and no forecast accuracy. A fresh copy per call.
function signoff7Figures() {
  return Object.assign({}, signoff7(), {
    figures: {
      forecast: null,
      months: [
        month('2026-09', 4500000, 4000000, -500, true),
        month('2026-10', 3765432.5, 5000000, 1234567.5, false),
      ],
    },
  });
}

// Mock every /api/* call the app makes: the review, for whatever
// horizon is asked; the stored sign-offs list; the frozen figures of
// sign-off 7; and everything else — a 404.
async function mockSopApi(page) {
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (pathName === '/api/sop/review' && method === 'GET') {
      return route.fulfill({ status: 200, json: reviewAnswer() });
    }
    if (pathName === '/api/sop/signoffs' && method === 'GET') {
      return route.fulfill({ status: 200, json: [signoff7()] });
    }
    if (pathName === '/api/sop/signoffs/7' && method === 'GET') {
      return route.fulfill({ status: 200, json: signoff7Figures() });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
}

test('issue1957 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.setViewportSize({ width: 1440, height: 900 });
  await mockSopApi(page);
  await bootAs(page, '/#/sop', 'admin');

  // -- the month table: the money rows in month order ----------------
  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();
  const table = page.locator('[data-testid="sop-table"]');
  const rowCells = (label) =>
    table
      .locator('tbody tr')
      .filter({
        has: page.locator('th.sop-row-label', {
          hasText: new RegExp('^' + label + '$'),
        }),
      })
      .locator('td');
  await expect(rowCells('Remaining')).toHaveText([
    '-$91,853',
    '$0',
    '$0',
    EM_DASH,
  ]);
  await expect(rowCells('Budget')).toHaveText([
    '$5,000,000',
    '$4,000,000',
    '$100',
    EM_DASH,
  ]);
  await expect(rowCells('Total spend')).toHaveText([
    '$5,091,853',
    '$4,000,000',
    '$100',
    '$4,681,500',
  ]);
  await expect(rowCells('Budget status')).toHaveText([
    'Over budget',
    'Within budget',
    'Over budget',
    'No budget',
  ]);

  // -- the frozen figures of the one sign-off ------------------------
  await page.locator('[data-testid="sop-history-show"]').click();
  const historyTable = page.locator('[data-testid="sop-history-table"]');
  await expect(historyTable).toBeVisible();
  await historyTable.locator('[data-testid="sop-history-view"]').click();
  const figuresTable = page.locator('[data-testid="sop-history-figures-table"]');
  await expect(figuresTable).toBeVisible();
  const figuresRowCells = (label) =>
    figuresTable
      .locator('tbody tr')
      .filter({
        has: page.locator('th.sop-row-label', {
          hasText: new RegExp('^' + label + '$'),
        }),
      })
      .locator('td');
  await expect(figuresRowCells('Remaining')).toHaveText(['-$500', '$1,234,568']);
  await expect(figuresRowCells('Budget')).toHaveText([
    '$4,000,000',
    '$5,000,000',
  ]);

  // -- no page error ---------------------------------------------------
  expect(pageErrors).toEqual([]);
});
