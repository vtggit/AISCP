// Proving spec for AIERP issue #2322 — the S&OP review's numeric
// heads and figure cells align right, while row labels, word rows
// and named text columns stay at the left. The review by month and
// the changes since the sign-off share the month-table rendering;
// the scenarios comparison and the demand signals have their own
// tables.
//
// Every /api/* call is mocked with page.route, registered before
// bootAs's auth routes, and sign-in goes through bootAs in
// app/tests/session.js as an admin at 1440 by 900. The review
// answers two months — the first within its budget, the second over
// it, with sites short — and changes in both months since a
// sign-off; the scenarios answer carries the plan, one scenario
// with figures and one with a broken lever; the demand signals
// answer carries two signals.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

const WORD_ROWS = ['Short as is', 'Short with plan', 'Budget status'];

function sopMonth(month, overBudget, sitesAsIs, sitesPlanned) {
  return {
    month,
    demand_units: overBudget ? 260000 : 214900,
    demand_value: overBudget ? 3650000 : 3036650,
    signal_units: overBudget ? 900 : 500,
    supply_units: overBudget ? 190000 : 176000,
    planned_receipts_units: overBudget ? 44000 : 39500,
    projected_on_hand_units: overBudget ? 6000 : 8900,
    planned_on_hand_units: overBudget ? 31000 : 48400,
    sites_short_as_is: sitesAsIs,
    sites_short_planned: sitesPlanned,
    committed_spend: overBudget ? 5200000 : 3980000,
    planned_spend: overBudget ? 900000 : 701500,
    total_spend: overBudget ? 2500000 : 4681500,
    budget: 2000000,
    remaining: overBudget ? -500000 : 531850,
    over_budget: overBudget,
  };
}

function sinceMonth(month, sign) {
  return {
    month,
    demand_units_delta: 100 * sign,
    signal_units_delta: 10 * sign,
    demand_value_delta: 1000 * sign,
    supply_value_delta: 2000 * sign,
    planned_receipts_value_delta: 500 * sign,
    total_spend_delta: 300 * sign,
    budget_delta: 50 * sign,
  };
}

function reviewAnswer() {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: null,
    months: [
      sopMonth('2026-11', false, ['S1'], []),
      sopMonth('2026-12', true, ['S1', 'S2'], ['S2']),
    ],
    since_signoff: {
      signed_month: '2026-10',
      signed_by: 'planner1',
      signed_at: '2026-10-31T12:00:00Z',
      months: [sinceMonth('2026-11', 1), sinceMonth('2026-12', -1)],
    },
    item_sites_without_unit_cost: 0,
  };
}

function scenariosAnswer(months) {
  return {
    horizon_months: months,
    baseline: {
      demand_value: 100000,
      total_spend: 120000,
      months_over_budget: 0,
      months_short_planned: 1,
    },
    scenarios: [
      {
        name: 'Peak season',
        service_level: 0.95,
        demand_multiplier: 1.5,
        lead_time_multiplier: null,
        demand_value: 150000,
        demand_value_delta: 50000,
        total_spend: 150000,
        total_spend_delta: 30000,
        months_over_budget: 1,
        months_short_planned: 2,
        error: null,
      },
      {
        name: 'Broken lever',
        service_level: null,
        demand_multiplier: null,
        lead_time_multiplier: null,
        error: 'service level out of range',
      },
    ],
    scenarios_total: 2,
  };
}

function signalRows() {
  return [
    {
      id: 2,
      kind: 'deal',
      item_code: 'ITEM-B',
      site_code: '154',
      start_date: '2027-01-05',
      end_date: '2027-01-20',
      quantity: 2500,
      reason: 'Big order',
      created_by_name: 'Pat Admin',
    },
    {
      id: 3,
      kind: 'promotion',
      item_code: 'ITEM-A',
      site_code: '159',
      start_date: '2026-12-01',
      end_date: '2026-12-30',
      quantity: 300,
      reason: 'Holiday',
      created_by_name: 'Kim Planner',
    },
  ];
}

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const ok = (json) => route.fulfill({ status: 200, json });
    if (path === '/api/sop/review') return ok(reviewAnswer());
    if (path === '/api/forecast/accuracy/signals') {
      return ok({ compared_buckets: 0, value_added: null });
    }
    if (path === '/api/sop/signoffs/proposals') return ok({});
    if (path === '/api/sop/scenarios') {
      return ok(scenariosAnswer(Number(url.searchParams.get('months')) || 3));
    }
    if (path === '/api/demand-signals') return ok(signalRows());
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
}

async function expectMonthTableAlignment(page, testId, wordLabels) {
  const problems = await page.evaluate(
    ([testId, wordLabels]) => {
      const table = document.querySelector('[data-testid="' + testId + '"]');
      if (!table) return ['missing table ' + testId];
      const family = (function () {
        const raw = getComputedStyle(document.documentElement).getPropertyValue('--font-figures');
        return raw.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      })();
      const align = (el) => getComputedStyle(el).textAlign;
      const font = (el) => getComputedStyle(el).fontFamily;
      const problems = [];
      const heads = Array.from(table.querySelectorAll('thead th'));
      if (heads.length < 2) problems.push(testId + ': fewer than two head cells');
      heads.forEach((th) => {
        if (th.classList.contains('sop-corner') || !th.textContent.trim()) return;
        if (!th.classList.contains('sop-th-num')) {
          problems.push(testId + ' month head "' + th.textContent.trim() + '" lacks sop-th-num');
        }
        if (align(th) !== 'right') {
          problems.push(testId + ' month head "' + th.textContent.trim() + '" aligns ' + align(th));
        }
      });
      Array.from(table.querySelectorAll('tbody th.sop-group')).forEach((th) => {
        if (align(th) !== 'left') problems.push(testId + ' group label aligns ' + align(th));
      });
      Array.from(table.querySelectorAll('tbody tr')).forEach((row) => {
        const labelEl = row.querySelector('th.sop-row-label');
        if (!labelEl) return;
        const label = labelEl.textContent.trim();
        if (align(labelEl) !== 'left') {
          problems.push(testId + ' row label "' + label + '" aligns ' + align(labelEl));
        }
        const cells = Array.from(row.querySelectorAll('td'));
        if (cells.length === 0) return;
        cells.forEach((td, index) => {
          if (wordLabels.indexOf(label) !== -1) {
            if (align(td) === 'right') {
              problems.push(testId + ' word row "' + label + '" cell ' + index + ' aligns right');
            }
          } else {
            if (align(td) !== 'right') {
              problems.push(testId + ' figure row "' + label + '" cell ' + index + ' aligns ' + align(td));
            }
            if (font(td).indexOf(family) === -1) {
              problems.push(testId + ' figure row "' + label + '" cell ' + index + ' font ' + font(td));
            }
          }
        });
      });
      return problems;
    },
    [testId, wordLabels],
  );
  expect(problems, testId).toEqual([]);
}

async function expectFigureTableAlignment(page, testId, figureHeads) {
  const problems = await page.evaluate(
    ([testId, figureHeads]) => {
      const table = document.querySelector('[data-testid="' + testId + '"]');
      if (!table) return ['missing table ' + testId];
      const family = (function () {
        const raw = getComputedStyle(document.documentElement).getPropertyValue('--font-figures');
        return raw.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      })();
      const align = (el) => getComputedStyle(el).textAlign;
      const font = (el) => getComputedStyle(el).fontFamily;
      const problems = [];
      const heads = Array.from(table.querySelectorAll('thead th'));
      heads.forEach((th) => {
        const text = th.textContent.trim();
        if (figureHeads.indexOf(text) !== -1) {
          if (!th.classList.contains('sop-th-num')) {
            problems.push(testId + ' figure head "' + text + '" lacks sop-th-num');
          }
          if (align(th) !== 'right') {
            problems.push(testId + ' figure head "' + text + '" aligns ' + align(th));
          }
        } else {
          if (th.classList.contains('sop-th-num')) {
            problems.push(testId + ' text head "' + text + '" carries sop-th-num');
          }
          if (align(th) !== 'left') {
            problems.push(testId + ' text head "' + text + '" aligns ' + align(th));
          }
        }
      });
      Array.from(table.querySelectorAll('tbody tr')).forEach((row) => {
        const cells = Array.from(row.querySelectorAll('td'));
        cells.forEach((td, index) => {
          const colspan = Number(td.getAttribute('colspan') || '1');
          if (colspan > 1) {
            if (align(td) === 'right') {
              problems.push(testId + ' spanning cell aligns right: ' + td.textContent.trim());
            }
            return;
          }
          const head = heads[index] ? heads[index].textContent.trim() : '';
          if (figureHeads.indexOf(head) !== -1) {
            if (align(td) !== 'right') {
              problems.push(testId + ' cell under "' + head + '" aligns ' + align(td));
            }
            if (font(td).indexOf(family) === -1) {
              problems.push(testId + ' cell under "' + head + '" font ' + font(td));
            }
          } else if (align(td) === 'right') {
            problems.push(testId + ' cell under "' + head + '" aligns right');
          }
        });
      });
      return problems;
    },
    [testId, figureHeads],
  );
  expect(problems, testId).toEqual([]);
}

test('issue2322 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/sop', 'admin');

  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();
  await expect(page.locator('[data-testid="sop-since-table"]')).toBeVisible();

  // The two-month review: the first month within budget, the second
  // over it, and sites short in word rows.
  const budgetStatus = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-testid="sop-table"] tbody tr'));
    const row = rows.find((tr) => {
      const label = tr.querySelector('th.sop-row-label');
      return label && label.textContent.trim() === 'Budget status';
    });
    return row ? Array.from(row.querySelectorAll('td')).map((td) => td.textContent.trim()) : null;
  });
  expect(budgetStatus).toEqual(['Within budget', 'Over budget']);

  const monthHeads = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="sop-table"] thead th'))
      .map((th) => th.textContent.trim())
      .filter(Boolean),
  );
  expect(monthHeads).toEqual(['2026-11', '2026-12']);

  await expectMonthTableAlignment(page, 'sop-table', WORD_ROWS);
  await expectMonthTableAlignment(page, 'sop-since-table', []);

  await page.getByRole('button', { name: 'Compare saved scenarios' }).click();
  await expect(page.locator('[data-testid="sop-scenarios-table"]')).toBeVisible();
  await expectFigureTableAlignment(page, 'sop-scenarios-table', [
    'Demand value',
    'Change',
    'Total spend',
    'Months over budget',
    'Months short with plan',
  ]);

  await page.getByRole('button', { name: 'Show demand signals' }).click();
  await expect(page.locator('[data-testid="sop-signals-table"]')).toBeVisible();
  await expectFigureTableAlignment(page, 'sop-signals-table', ['Units']);

  expect(pageErrors).toEqual([]);
});
