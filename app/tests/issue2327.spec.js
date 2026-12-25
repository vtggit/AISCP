// Proving spec for AIERP issue #2327 — the S&OP review's cell
// fonts (#/sop): figure cells read in the figures font and word
// cells in the UI font.
//
// Every /api/* call is mocked with page.route, registered before
// bootAs's auth routes, and sign-in goes through bootAs in
// app/tests/session.js as an admin at 1440 by 900. The review
// answers two months — the first within its budget, the second
// over it, with sites short — and changes in both months since a
// sign-off; the scenarios answer carries the plan, one scenario
// with figures and one with a broken lever, opened with "Compare
// saved scenarios"; the demand signals answer carries two signals,
// opened with "Show demand signals". Anything not named answers
// 404.
//
// For every cell the proof reads the computed font-family of the
// leaf text holder — the deepest element holding a piece of the
// cell's text, so a signal's item is read on its link, not on
// its cell — and checks it against the --font-figures or
// --font-ui value the page carries.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2327 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

const WORD_ROWS = ['Short as is', 'Short with plan', 'Budget status'];
const SINCE_ROWS = [
  'Demand units',
  'From demand signals',
  'Demand value',
  'Open supply value',
  'Planned receipts value',
  'Total spend',
  'Budget',
];
const SCENARIO_HEADS = [
  'Scenario',
  'Demand value',
  'Change',
  'Total spend',
  'Change',
  'Months over budget',
  'Months short with plan',
];
const SIGNAL_HEADS = [
  'Item',
  'Site',
  'Kind',
  'From',
  'To',
  'Units',
  'Reason',
  'Added by',
];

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

function normalizeFontFamily(value) {
  return String(value || '')
    .replace(/['"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function tokenFonts(page) {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      figures: root.getPropertyValue('--font-figures').trim(),
      ui: root.getPropertyValue('--font-ui').trim(),
    };
  });
}

// The leaf text holders of a cell: every element that directly
// holds a non-empty piece of text, deepest holders included. A
// cell whose text sits in a child element (a signal's item in its
// link, a scenario's levers under its name) yields that child,
// not only the cell itself.
const LEAF_HOLDERS =
  'function leafHolders(element) {' +
  '  const holders = [];' +
  '  function visit(el) {' +
  '    for (const node of el.childNodes) {' +
  '      if (node.nodeType === 3) {' +
  '        const text = node.textContent.trim().replace(/\\s+/g, " ");' +
  '        if (text) {' +
  '          holders.push({' +
  '            text,' +
  '            tag: el.tagName.toLowerCase(),' +
  '            className: el.getAttribute("class") || "",' +
  '            fontFamily: getComputedStyle(el).fontFamily,' +
  '          });' +
  '        }' +
  '      }' +
  '    }' +
  '    for (const child of Array.from(el.children)) visit(child);' +
  '  }' +
  '  visit(element);' +
  '  return holders;' +
  '}';

// A month table (the review, then the changes since the sign-off):
// its month heads and, per data row, the label and every cell's
// leaf holders. Group rows carry no cells and are left out.
async function readMonthTable(page, testId) {
  return page.evaluate(
    ([testId, leafHoldersSource]) => {
      const leafHolders = new Function('return (' + leafHoldersSource + ')')();
      const table = document.querySelector('[data-testid="' + testId + '"]');
      if (!table) return null;
      const heads = Array.from(table.querySelectorAll('thead th'))
        .map((th) => th.textContent.trim())
        .filter(Boolean);
      const rows = [];
      Array.from(table.querySelectorAll('tbody tr')).forEach((row) => {
        const labelEl = row.querySelector('th.sop-row-label');
        if (!labelEl) return;
        rows.push({
          label: labelEl.textContent.trim(),
          cells: Array.from(row.querySelectorAll('td')).map((td) => ({
            text: td.textContent.trim(),
            className: td.getAttribute('class') || '',
            leaves: leafHolders(td),
          })),
        });
      });
      return { heads, rows };
    },
    [testId, LEAF_HOLDERS],
  );
}

// A headed table (the scenarios, then the demand signals): its
// heads and, per row, every cell's head, text and leaf holders.
async function readHeadedTable(page, testId) {
  return page.evaluate(
    ([testId, leafHoldersSource]) => {
      const leafHolders = new Function('return (' + leafHoldersSource + ')')();
      const table = document.querySelector('[data-testid="' + testId + '"]');
      if (!table) return null;
      const heads = Array.from(table.querySelectorAll('thead th')).map((th) =>
        th.textContent.trim(),
      );
      const rows = Array.from(table.querySelectorAll('tbody tr')).map((row) =>
        Array.from(row.querySelectorAll('td')).map((td, index) => ({
          head: heads[index] || '',
          text: td.textContent.trim(),
          className: td.getAttribute('class') || '',
          colspan: Number(td.getAttribute('colspan') || '1'),
          leaves: leafHolders(td),
        })),
      );
      return { heads, rows };
    },
    [testId, LEAF_HOLDERS],
  );
}

function expectLeavesInFont(leaves, expectedFont, where) {
  expect(leaves, where + ' has leaf text').not.toHaveLength(0);
  for (const leaf of leaves) {
    expect(
      normalizeFontFamily(leaf.fontFamily),
      where + ' leaf "' + leaf.text + '" (' + leaf.tag + '.' + leaf.className + ')',
    ).toBe(normalizeFontFamily(expectedFont));
  }
}

test('issue2327 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/sop', 'admin');

  const fonts = await tokenFonts(page);
  expect(normalizeFontFamily(fonts.figures)).not.toBe('');
  expect(normalizeFontFamily(fonts.ui)).not.toBe('');
  expect(normalizeFontFamily(fonts.figures)).not.toBe(normalizeFontFamily(fonts.ui));

  // The two-month review: the second month over its budget, with
  // sites short in both word rows.
  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();
  const review = await readMonthTable(page, 'sop-table');
  expect(review, 'sop-table').not.toBeNull();
  expect(review.heads).toEqual(['2026-11', '2026-12']);
  const reviewRow = (label) => review.rows.find((row) => row.label === label);
  expect(reviewRow('Budget status').cells.map((cell) => cell.text)).toEqual([
    'Within budget',
    'Over budget',
  ]);
  expect(reviewRow('Short as is').cells.map((cell) => cell.text)).toEqual([
    'S1',
    'S1, S2',
  ]);
  expect(reviewRow('Short with plan').cells.map((cell) => cell.text)).toEqual([
    '—',
    'S2',
  ]);
  for (const row of review.rows) {
    expect(row.cells, row.label).toHaveLength(2);
    const expected = WORD_ROWS.includes(row.label) ? fonts.ui : fonts.figures;
    row.cells.forEach((cell, index) => {
      expectLeavesInFont(cell.leaves, expected, 'sop-table "' + row.label + '" month ' + index);
    });
  }

  // The changes since the sign-off, in both months: every row is
  // a figure row.
  await expect(page.locator('[data-testid="sop-since-table"]')).toBeVisible();
  const since = await readMonthTable(page, 'sop-since-table');
  expect(since, 'sop-since-table').not.toBeNull();
  expect(since.heads).toEqual(['2026-11', '2026-12']);
  expect(since.rows.map((row) => row.label)).toEqual(SINCE_ROWS);
  for (const row of since.rows) {
    expect(row.cells, row.label).toHaveLength(2);
    row.cells.forEach((cell, index) => {
      expectLeavesInFont(
        cell.leaves,
        fonts.figures,
        'sop-since-table "' + row.label + '" month ' + index,
      );
    });
  }

  // The scenarios comparison, opened with "Compare saved
  // scenarios": the plan, one scenario with figures, one with a
  // broken lever.
  await page.getByRole('button', { name: 'Compare saved scenarios' }).click();
  await expect(page.locator('[data-testid="sop-scenarios-table"]')).toBeVisible();
  const scenarios = await readHeadedTable(page, 'sop-scenarios-table');
  expect(scenarios, 'sop-scenarios-table').not.toBeNull();
  expect(scenarios.heads).toEqual(SCENARIO_HEADS);
  expect(scenarios.rows).toHaveLength(3);

  const [planRow, figureRow, brokenRow] = scenarios.rows;
  expect(planRow[0].text).toBe('Plan');
  expectLeavesInFont(planRow[0].leaves, fonts.ui, 'scenarios Plan name');
  planRow.slice(1).forEach((cell) => {
    expectLeavesInFont(cell.leaves, fonts.figures, 'scenarios Plan "' + cell.head + '"');
  });

  expect(figureRow[0].leaves[0].text).toBe('Peak season');
  expectLeavesInFont(figureRow[0].leaves, fonts.ui, 'scenarios "Peak season" name');
  expect(figureRow.slice(1).map((cell) => cell.text)).toEqual([
    '$150,000',
    '+$50,000',
    '$150,000',
    '+$30,000',
    '1',
    '2',
  ]);
  figureRow.slice(1).forEach((cell) => {
    expectLeavesInFont(cell.leaves, fonts.figures, 'scenarios "Peak season" "' + cell.head + '"');
  });

  expect(brokenRow[0].leaves[0].text).toBe('Broken lever');
  expectLeavesInFont(brokenRow[0].leaves, fonts.ui, 'scenarios "Broken lever" name');
  expect(brokenRow).toHaveLength(2);
  expect(brokenRow[1].colspan).toBe(6);
  expect(brokenRow[1].text).toBe('Could not be compared: service level out of range');
  expectLeavesInFont(brokenRow[1].leaves, fonts.ui, 'scenarios broken-lever error');

  // The demand signals, opened with "Show demand signals".
  await page.getByRole('button', { name: 'Show demand signals' }).click();
  await expect(page.locator('[data-testid="sop-signals-table"]')).toBeVisible();
  const signals = await readHeadedTable(page, 'sop-signals-table');
  expect(signals, 'sop-signals-table').not.toBeNull();
  expect(signals.heads).toEqual(SIGNAL_HEADS);
  expect(signals.rows).toHaveLength(2);
  expect(signals.rows.map((row) => row[0].text)).toEqual(['ITEM-A', 'ITEM-B']);
  for (const row of signals.rows) {
    expect(row).toHaveLength(SIGNAL_HEADS.length);
    row.forEach((cell) => {
      const expected = cell.head === 'Units' ? fonts.figures : fonts.ui;
      expectLeavesInFont(
        cell.leaves,
        expected,
        'signals "' + cell.head + '" "' + cell.text + '"',
      );
    });
    // The item's text is held by its link, not by the cell: the
    // leaf holder checked above is the link itself.
    expect(row[0].leaves[0].tag).toBe('a');
  }

  expect(pageErrors).toEqual([]);
});
