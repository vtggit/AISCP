// Proving spec for AIERP issue #2031 — the "Standing grants"
// section's runs table (app/js/releases-grants.js) counting a run's
// left_out the way the exceptions inbox counts it: an entry that is
// an object whose reason is the string "release_error" is a failed
// release group, every other entry a held-back one. The runs' Held
// back column reads the number of held-back entries (an em dash
// when there are none); a released run that left out at least one
// failed release group badges "Partly released", in the risk tokens
// the way a failed run's badge does, every other badge unchanged;
// and the runs' Reason column reads the run's own reason, without
// one "<n> order(s) failed to release" with at least one failed
// release group, else an em dash.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE handler (page.route, registered before
// bootAs's auth routes, the way bootAs requires): the releases —
// as_of 2026-10-25, every count 0, one open order, PO004103 —; the
// transfer audit — an empty list —; the grants — two, in force,
// neither revoked: id 2, an order-plan grant of 5,000 per document
// and 20,000 per day with a data age of 26 hours, created on
// 2026-11-12 by admin1, and id 1, a transfer grant of 1,500 and
// 9,000 with 12 hours, created on 2026-11-02 by admin1 —; the runs
// — five, in the answer's order: a released order-plan run started
// at 2026-11-14T18:40 with two documents worth "1563.50" and three
// entries left out (one held back over the daily limit, two release
// errors), a failed order-plan run started at 2026-11-14T06:00
// with the reason "every release group failed: ReadTimeout: timed
// out", two documents worth "1292.50" and the two release-error
// entries left out, a released transfer run started at
// 2026-11-13T06:00 with one document worth "300.00" and one
// release-error entry left out, a released order-plan run started
// at 2026-11-12T18:40 with one document worth 640 and one entry
// left out over the daily limit, and a nothing-due transfer run
// started at 2026-11-12T06:00 —; the settings — the
// erp.standing_grants_enabled entry, value true —; a 404 for any
// call that is not a GET or any other path. The runs read's calls
// are counted. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/releases, and every page
// error is recorded.
//
// Proves, at 1440x900: once the releases table shows, "Show
// standing grants" sends the runs read once and the runs table
// shows five rows, in the answer's order, each row's cells reading
// exactly as the criterion names them, the partly released runs'
// outcome badges carrying the failed class and every other badge's
// class as it stood — and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2031 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The em dash the screen renders for an absent figure.
const EM_DASH = '\u2014';

// The releases answer: as_of 2026-10-25, every count 0, and one
// open order — PO004103, the standing grants' proving spec's
// releasesPayload() first order, the same object.
function releasesAnswer() {
  return {
    as_of: '2026-10-25',
    orders: [
      {
        order_nbr: 'PO004103',
        state: 'open',
        month: '2026-10',
        site_code: 'WHOLESALE',
        supplier_code: 'ELEEASTCOM',
        warehouse_code: 'WHOLESALE',
        vendor_code: 'AAVENDOR',
        supplier_name: 'Goto Vendor Inc',
        released_at: '2026-10-20T09:30:00Z',
        actor: 'planner1',
        value: '66931.41',
        status: 'Open',
        hold: false,
        promised_on: '2026-11-05',
        days_waiting: null,
        days_late: null,
        lines: [],
      },
    ],
    counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
  };
}

// The grants' answer: two grants in force, neither revoked.
const GRANTS_ANSWER = [
  {
    id: 2,
    process: 'order_plan_release',
    max_document_value: 5000,
    max_daily_value: 20000,
    max_data_age_hours: 26,
    created_at: '2026-11-12T09:15:00+00:00',
    created_by: 'admin1',
    revoked_at: null,
    revoked_by: null,
    in_force: true,
  },
  {
    id: 1,
    process: 'transfer_release',
    max_document_value: 1500,
    max_daily_value: 9000,
    max_data_age_hours: 12,
    created_at: '2026-11-02T14:00:00+00:00',
    created_by: 'admin1',
    revoked_at: null,
    revoked_by: null,
    in_force: true,
  },
];

// The runs' answer, in the answer's order: the partly released
// order-plan run, the failed order-plan run, the partly released
// transfer run, the released order-plan run and the nothing-due
// transfer run (each the shape the criterion states, string and
// number values mixed the way the route can serve them).
function runsAnswer() {
  return [
    {
      id: 41,
      process: 'order_plan_release',
      grant_id: 2,
      started_at: '2026-11-14T18:40:00+00:00',
      outcome: 'released',
      reason: null,
      documents: 2,
      value: '1563.50',
      left_out: [
        {
          site_code: 'RETAIL',
          supplier_code: 'ELEEASTCOM',
          value: '5200.00',
          reason: 'daily_limit',
        },
        {
          site_code: 'WHOLESALE',
          supplier_code: 'AAVENDOR',
          value: '880.00',
          reason: 'release_error',
        },
        {
          site_code: 'RETAIL',
          supplier_code: 'CONPERIPH',
          value: '412.50',
          reason: 'release_error',
        },
      ],
    },
    {
      id: 42,
      process: 'order_plan_release',
      grant_id: 2,
      started_at: '2026-11-14T06:00:00+00:00',
      outcome: 'failed',
      reason: 'every release group failed: ReadTimeout: timed out',
      documents: 2,
      value: '1292.50',
      left_out: [
        {
          site_code: 'WHOLESALE',
          supplier_code: 'AAVENDOR',
          value: '880.00',
          reason: 'release_error',
        },
        {
          site_code: 'RETAIL',
          supplier_code: 'CONPERIPH',
          value: '412.50',
          reason: 'release_error',
        },
      ],
    },
    {
      id: 43,
      process: 'transfer_release',
      grant_id: 1,
      started_at: '2026-11-13T06:00:00+00:00',
      outcome: 'released',
      reason: null,
      documents: 1,
      value: '300.00',
      left_out: [
        {
          from_site: 'WHOLESALE',
          to_site: 'RETAIL',
          value: '120.00',
          reason: 'release_error',
        },
      ],
    },
    {
      id: 44,
      process: 'order_plan_release',
      grant_id: 2,
      started_at: '2026-11-12T18:40:00+00:00',
      outcome: 'released',
      reason: null,
      documents: 1,
      value: 640,
      left_out: [
        {
          site_code: 'RETAIL',
          supplier_code: 'ELEEASTCOM',
          value: 5200,
          reason: 'daily_limit',
        },
      ],
    },
    {
      id: 45,
      process: 'transfer_release',
      grant_id: 1,
      started_at: '2026-11-12T06:00:00+00:00',
      outcome: 'nothing_due',
      reason: null,
      documents: 0,
      value: 0,
      left_out: [],
    },
  ];
}

// The settings read's answer: the erp.standing_grants_enabled entry
// (value true) the switch line reads — the standing grants' proving
// spec's SETTINGS_ANSWER, the same object.
const SETTINGS_ANSWER = [
  {
    key: 'erp.standing_grants_enabled',
    scope: 'erp',
    type: 'boolean',
    allowed: null,
    min: null,
    max: null,
    default: true,
    description: 'Whether the standing grants are enabled.',
    value: true,
    source: 'default',
    editable: true,
    updated_by: null,
    updated_by_name: null,
  },
];

// Mock every /api/* call the app makes with ONE handler, registered
// before bootAs's auth routes (Playwright answers the
// last-registered match first, so the auth routes answer before
// it): a call that is not a GET, or any other path, answers 404.
// The runs read's calls are counted.
async function mockApi(page) {
  const counts = { runsGets: 0 };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/aggregate/releases') {
      return route.fulfill({ status: 200, json: releasesAnswer() });
    }
    if (url.pathname === '/api/supply-plan/transfers/release/audit') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/standing-grants') {
      return route.fulfill({ status: 200, json: GRANTS_ANSWER.map((row) => ({ ...row })) });
    }
    if (url.pathname === '/api/standing-grants/runs') {
      counts.runsGets += 1;
      return route.fulfill({ status: 200, json: runsAnswer() });
    }
    if (url.pathname === '/api/settings') {
      return route.fulfill({ status: 200, json: SETTINGS_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return counts;
}

test('issue2031 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const releasesTable = page.locator('[data-testid="releases-table"]');
  const showButton = page.locator('[data-testid="releases-grants-show"]');
  const runsTable = page.locator('[data-testid="releases-grant-runs"]');
  const runRows = page.locator('[data-testid="releases-grant-run"]');
  const runOutcome = (index) =>
    runRows.nth(index).locator('[data-testid="releases-grant-run-outcome"]');

  // A run row's cells as flat text, in the row's order.
  const runCells = (index) => runRows.nth(index).locator('td').allTextContents();

  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  const counts = await mockApi(page);
  await bootAs(page, '/#/releases', 'admin');

  // Once the releases table shows, "Show standing grants" ...
  await expect(releasesTable).toBeVisible();
  await showButton.click();

  // ... the runs read goes out once, and the runs table shows five
  // rows, in the answer's order.
  await expect(runsTable).toBeVisible();
  await expect(runRows).toHaveCount(5);
  expect(counts.runsGets).toBe(1);

  // The runs table's rows, in the answer's order: each row's cells
  // read exactly as the criterion names them, with the outcome
  // badge's class (the partly released runs' badge in the risk
  // tokens, the way a failed run's).
  const EXPECTED_RUN_ROWS = [
    {
      cells: [
        '2026-11-14 18:40',
        'Order plan',
        'Partly released',
        '2 order(s), $1,563.50',
        '1',
        '2 order(s) failed to release',
      ],
      outcomeClass: 'rl-grant-outcome rl-grant-outcome--failed',
    },
    {
      cells: [
        '2026-11-14 06:00',
        'Order plan',
        'Failed',
        'Tried 2 order(s), $1,292.50',
        EM_DASH,
        'every release group failed: ReadTimeout: timed out',
      ],
      outcomeClass: 'rl-grant-outcome rl-grant-outcome--failed',
    },
    {
      cells: [
        '2026-11-13 06:00',
        'Transfers',
        'Partly released',
        '1 order(s), $300.00',
        EM_DASH,
        '1 order(s) failed to release',
      ],
      outcomeClass: 'rl-grant-outcome rl-grant-outcome--failed',
    },
    {
      cells: [
        '2026-11-12 18:40',
        'Order plan',
        'Released',
        '1 order(s), $640.00',
        '1',
        EM_DASH,
      ],
      outcomeClass: 'rl-grant-outcome rl-grant-outcome--neutral',
    },
    {
      cells: [
        '2026-11-12 06:00',
        'Transfers',
        'Nothing due',
        EM_DASH,
        EM_DASH,
        EM_DASH,
      ],
      outcomeClass: 'rl-grant-outcome rl-grant-outcome--neutral',
    },
  ];
  for (let index = 0; index < EXPECTED_RUN_ROWS.length; index += 1) {
    expect(await runCells(index)).toEqual(EXPECTED_RUN_ROWS[index].cells);
    await expect(runOutcome(index)).toHaveClass(EXPECTED_RUN_ROWS[index].outcomeClass);
  }

  // The page raises no error.
  expect(errors).toEqual([]);
});
