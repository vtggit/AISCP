// Proving spec for AIERP issue #2290 — the Overview view's
// designed order in app/index.html and the panel modules.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked by one route handler registered before bootAs
// from app/tests/session.js: the three decision lists answer two
// undecided rows each, with money (Reorder points D1 and D2,
// Excess X1 and X2, Stockout risk Y1 and Y2, all at site S1); the
// decisions summary, Released orders, Value by class, Exceptions
// today and its proposals, Supply this week, Forecast overrides,
// the Work scorecard and Standing grants answer; every other call
// answers 404. An admin lands on #/overview at 1440 by 900.
//
// Proves: the children of .ov stand, in DOM order and drawn
// top to bottom, as the value tiles, the list cards, the
// attention region, the Released orders card, Value by class,
// Exceptions today, Supply this week, Forecast overrides, the
// Work scorecard and Standing grants; the attention region keeps
// its aria-label and heading, its note and its five rows in
// money order; a reset and the next activation build the same
// order; and without the six panel scripts .ov holds only the
// value tiles, the list cards, the attention region and the
// Released orders card, with the five rows. No page error
// occurs on either page.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2290 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

const EXPECTED_ORDER = [
  'ov-region-tiles',
  'ov-cards',
  'ov-attention',
  'ov-region-releases',
  'ov-region-abc',
  'ov-region-exceptions',
  'ov-region-supply',
  'ov-region-overrides',
  'ov-region-work',
  'ov-region-grants',
];

const BARE_ORDER = [
  'ov-region-tiles',
  'ov-cards',
  'ov-attention',
  'ov-region-releases',
];

const EXPECTED_ATTENTION = ['D1', 'X1', 'Y1', 'D2', 'X2'].map(
  (item) => item + ' \u00b7 S1',
);

function answerFor(path) {
  const summaryBucket = (base) => ({
    accepted: { money: base, count: 1 },
    applied: { money: 0, count: 0 },
    outstanding: { money: base, count: 1 },
    dismissed: { count: 0 },
  });
  switch (path) {
    case '/api/decisions/summary':
      return {
        drift: summaryBucket(100),
        excess: summaryBucket(200),
        stockout: summaryBucket(300),
        total: summaryBucket(1000),
      };
    case '/api/drift':
      return [
        { item_code: 'D1', site_code: 'S1', decision: null, money_at_stake: 5000 },
        { item_code: 'D2', site_code: 'S1', decision: null, money_at_stake: 2000 },
      ];
    case '/api/excess':
      return [
        { item_code: 'X1', site_code: 'S1', decision: null, money_tied_up: 4000 },
        { item_code: 'X2', site_code: 'S1', decision: null, money_tied_up: 1000 },
      ];
    case '/api/stockout':
      return [
        { item_code: 'Y1', site_code: 'S1', decision: null, money_at_risk: 3000 },
        { item_code: 'Y2', site_code: 'S1', decision: null, money_at_risk: 500 },
      ];
    case '/api/aggregate/releases':
      return {
        as_of: '2026-12-09',
        orders: [
          {
            order_nbr: 'PO000001',
            state: 'awaiting_approval',
            value: '1000.00',
            days_waiting: 1,
          },
        ],
        counts: { awaiting_approval: 1, late: 0, partly_received: 0, received: 0 },
      };
    case '/api/abc':
      return {
        total_annual_value: 1000,
        counts: { A: 1, B: 0, C: 0, unclassified: 0 },
        rows: [],
      };
    case '/api/exceptions':
      return {
        counts: { high: 1, medium: 0, acknowledged: 0 },
        rows: [],
      };
    case '/api/exceptions/proposals':
      return { acknowledged: 1, proposed: 0 };
    case '/api/supply-plan/summary':
      return {
        as_of: '2026-12-09',
        horizon_days: 7,
        line_count: 100,
        total_value: '1000.00',
        supplier_count: 1,
        transfer_count: 0,
        transfer_value: '0.00',
        transfers_in_flight: 0,
        transfers_awaiting_release: 0,
      };
    case '/api/forecast/overrides/proposals':
      return {
        overrides: 100,
        proposed: 1,
        taken: 0,
        same_direction: 0,
        without_proposal: 99,
      };
    case '/api/work/scorecard':
      return {
        processes: [
          {
            key: 'reorder_points',
            step: 'Reorder points',
            decisions: 10,
            with_proposal: 10,
            at_proposal: 1,
            without_proposal: 0,
          },
        ],
      };
    case '/api/standing-grants/record':
      return {
        processes: [
          {
            process: 'order_plan_release',
            runs: 10,
            sent_everything: 10,
            nothing_due: 0,
            rate: 1,
            latest: null,
          },
        ],
      };
    default:
      return null;
  }
}

function mockOverviewApi(page) {
  return page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const answer = answerFor(url.pathname);
    if (answer === null) {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    return route.fulfill({ status: 200, json: answer });
  });
}

function containerOrder(page) {
  return page.evaluate(() => {
    const container = document.querySelector('#view-overview .ov');
    return Array.from(container.children).map((child) => {
      if (child.id) {
        return child.id;
      }
      if (child.classList.contains('ov-attention')) {
        return 'ov-attention';
      }
      return child.className;
    });
  });
}

async function expectDrawnBelow(page, expectedOrder) {
  const boxes = await page.evaluate(() => {
    const container = document.querySelector('#view-overview .ov');
    return Array.from(container.children).map((child) => {
      const rect = child.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
  });
  expect(boxes).toHaveLength(expectedOrder.length);
  for (let i = 1; i < boxes.length; i++) {
    expect(boxes[i].top).toBeGreaterThanOrEqual(boxes[i - 1].bottom);
  }
}

async function expectAttention(page) {
  await expect
    .poll(async () =>
      page.evaluate(() => ({
        label: document
          .querySelector('.ov-attention')
          .getAttribute('aria-label'),
        heading: document.querySelector('.ov-attention h2').textContent,
        note: document.querySelector('.ov-attention-note').textContent,
        items: Array.from(
          document.querySelectorAll('#ov-attention-body .attn-row .attn-item'),
        ).map((item) => item.textContent),
      })),
    )
    .toEqual({
      label: 'Needs a decision, largest money first',
      heading: 'Needs a decision, largest money first',
      note: 'Top 5 across all lists',
      items: EXPECTED_ATTENTION,
    });
}

test('issue2290 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await mockOverviewApi(page);
  await bootAs(page, '/#/overview', 'admin');

  await expect.poll(() => containerOrder(page)).toEqual(EXPECTED_ORDER);
  await expectAttention(page);
  await expectDrawnBelow(page, EXPECTED_ORDER);
  expect(pageErrors).toEqual([]);

  await page.evaluate(() => {
    window.Overview.reset();
    window.Overview.activate();
  });
  await expect.poll(() => containerOrder(page)).toEqual(EXPECTED_ORDER);
  await expectAttention(page);
  await expectDrawnBelow(page, EXPECTED_ORDER);
  expect(pageErrors).toEqual([]);

  // Without the six panel scripts, the static regions keep
  // their markup order and the attention rows still render.
  const bare = await page.context().newPage();
  bare.setViewportSize({ width: 1440, height: 900 });
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/overview-abc.js', (route) => route.abort());
  await bare.route('**/js/overview-exceptions.js', (route) => route.abort());
  await bare.route('**/js/overview-supply.js', (route) => route.abort());
  await bare.route('**/js/overview-overrides.js', (route) => route.abort());
  await bare.route('**/js/overview-work.js', (route) => route.abort());
  await bare.route('**/js/overview-grants.js', (route) => route.abort());
  await mockOverviewApi(bare);
  await bootAs(bare, '/#/overview', 'admin');

  await expect.poll(() => containerOrder(bare)).toEqual(BARE_ORDER);
  await expectAttention(bare);
  await expectDrawnBelow(bare, BARE_ORDER);
  expect(bareErrors).toEqual([]);
  expect(pageErrors).toEqual([]);
});
