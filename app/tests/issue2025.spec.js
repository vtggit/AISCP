// Proving spec for AIERP issue #2025 — the Work queue's snooze due
// date and the Aggregate release's month options count from the UTC
// calendar, the server's own, whatever timezone the browser's clock
// runs in.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with one page.route handler per page, registered before
// the shared sign-in (app/tests/session.js) registers the two auth
// routes that answer before it. Each page has a browser context of its
// own — the baseURL, its timezoneId and 1440x900 — and its clock is
// fixed with page.clock.setFixedTime before bootAs signs it in as an
// admin; the test records every page error:
//   * east of UTC — Asia/Kolkata at 2026-12-09T20:30:00Z, 02:00 on
//     Dec 10 there (the page's own new Date().getDate() reads 10):
//     on #/queue, snoozing D1 on the reorder points tab for 90 days,
//     X1 on the excess tab for 7 days and Y1 on the stockout tab for
//     30 days, each through its tab, its row, Snooze, the days button
//     and Snooze row, posts exactly three decisions, one per
//     decisions route, with due dates counted from the UTC date,
//     Dec 9 — 2027-03-09, 2026-12-16 and 2027-01-08;
//   * west of UTC — America/Denver at 2027-01-01T03:00:00Z, 20:00 on
//     Dec 31 there (the page reads month 11 and day 31): on
//     #/aggregate, the projection, spend, deferrals and scenarios
//     reads answer, and "With planned orders" chosen, the release's
//     month select offers exactly 2027-01, 2027-02 and 2027-03 with
//     2027-01 chosen; "Preview release" sends {month: '2027-01'} once
//     and its summary shows.
// The pages raise no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2025 freeform"): the merge gate builds its junit nodeids from
// the Playwright test title, and a describe() block would join the
// titles with a "›" the contract nodeid does not carry, so the proof
// would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

// The queue page's rows, all at site S1: the two undecided
// reorder-point rows D1 and D2, the undecided excess row X1 and the
// undecided stockout row Y1.
const DRIFT_ROWS = [
  {
    rank: 1,
    category: 'drift',
    item_code: 'D1',
    site_code: 'S1',
    as_of: '2026-12-09',
    direction: 'under',
    units_gap: -150,
    money_at_stake: 1000.0,
    unit_cost: 10.0,
    notes: [],
    reorder_point: 210.0,
    reorder_point_units: 210,
    safety_stock: 80.1,
    arithmetic: 'ROP = d·LT + k·σ_L = 130 + 1.645 × 48.7 = 210.1 → 210 units',
    current_reorder_point: 60,
    mu_l: 130,
    sigma_l: 48.7,
    k: 1.645,
    decision: null,
    decision_lapsed: false,
  },
  {
    rank: 2,
    category: 'drift',
    item_code: 'D2',
    site_code: 'S1',
    as_of: '2026-12-09',
    direction: 'under',
    units_gap: -80,
    money_at_stake: 400.0,
    unit_cost: 8.0,
    notes: [],
    reorder_point: 120.0,
    reorder_point_units: 120,
    safety_stock: 40.0,
    arithmetic: 'ROP = d·LT + k·σ_L = 80 + 1.645 × 24.3 = 120.0 → 120 units',
    current_reorder_point: 40,
    mu_l: 80,
    sigma_l: 24.3,
    k: 1.645,
    decision: null,
    decision_lapsed: false,
  },
];

const EXCESS_ROWS = [
  {
    rank: 1,
    category: 'excess',
    item_code: 'X1',
    site_code: 'S1',
    as_of: '2026-12-09',
    dead_reason: null,
    on_hand_units: 220,
    justified_units: 180,
    excess_units: 40,
    months_of_cover: 12.9,
    money_tied_up: 270.0,
    notes: [],
    arithmetic: 'cover = 220 ÷ 17.1 per day = 12.9 months > justified 180',
    decision: null,
    decision_lapsed: false,
  },
];

const STOCKOUT_ROWS = [
  {
    rank: 1,
    category: 'at_risk',
    item_code: 'Y1',
    site_code: 'S1',
    as_of: '2026-12-09',
    on_hand_units: 60,
    open_supply_units: 20,
    open_supply_due_by: null,
    unit_cost: 10.0,
    lead_time_days: 19.0,
    lead_time_demand: 40,
    p_stockout: 0.67,
    days_of_cover: 4.0,
    projected_stockout_on: '2026-12-14',
    recommended_reorder_point_units: null,
    expected_units_short: 12,
    money_at_risk: 420.0,
    notes: [],
    arithmetic: 'cover = (60 + 20) ÷ 5.0 per day = 16 days < lead time 19',
    decision: null,
    decision_lapsed: false,
  },
];

// The aggregate page's answers: the projection with no groups, the
// spend with one over-budget month (the "What to defer" read's
// trigger), the deferrals for that month, no saved scenarios and the
// release preview with no groups.
const SPEND_ANSWER = {
  months: [
    {
      month: '2027-01',
      committed_spend: '1500.00',
      planned_spend: '600.00',
      total_spend: '2100.00',
      budget: '1000.00',
      remaining: '-1100.00',
      over_budget: true,
    },
  ],
  item_sites_without_unit_cost: 0,
};

const DEFERRALS_ANSWER = {
  months: [
    {
      month: '2027-01',
      overrun: '1100.00',
      suggested_value: '400.00',
      uncovered: '700.00',
      candidates: [
        {
          item_code: 'A1',
          site_code: 'S1',
          quantity: 40,
          value: '400.00',
          cover_days_if_deferred: 12.5,
          suggested: true,
        },
      ],
    },
  ],
};

const RELEASE_PREVIEW = {
  month: '2027-01',
  groups: [],
  unreleasable: [],
  total_value: '0.00',
  acumatica_available: true,
};

// The queue page's one /api/* handler: the three lists with the
// proof's rows, the settings and decisions lists empty, the decisions
// routes recording their POST body and answering 201, and 404 for
// anything else.
async function mockQueueApi(page, posted) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/drift') {
      return route.fulfill({ status: 200, json: DRIFT_ROWS });
    }
    if (path === '/api/excess') {
      return route.fulfill({ status: 200, json: EXCESS_ROWS });
    }
    if (path === '/api/stockout') {
      return route.fulfill({ status: 200, json: STOCKOUT_ROWS });
    }
    const decisions = /^\/api\/(drift|excess|stockout)\/decisions$/.exec(path);
    if (decisions) {
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        posted.push({ kind: decisions[1], body });
        return route.fulfill({
          status: 201,
          json: { ...body, decided_by: 'ca-admin', decided_at: '2026-12-09T20:30:00+00:00' },
        });
      }
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: { sources: [], item_sites: [] } });
    }
    if (path === '/api/feed/status') {
      return route.fulfill({
        status: 200,
        json: {
          synced_at: '2026-12-09T20:00:00Z',
          oldest_synced_at: null,
          data_through: '2026-12-09',
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The aggregate page's one /api/* handler: the projection, spend,
// deferrals and scenarios reads answered and counted, the release
// route recording its body and answering the preview with no groups,
// and 404 for anything else.
async function mockAggregateApi(page, { gets, releasePosts }) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/aggregate/projection') {
      gets.projection += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/scenarios') {
      gets.scenarios += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/aggregate/spend') {
      gets.spend += 1;
      return route.fulfill({ status: 200, json: SPEND_ANSWER });
    }
    if (path === '/api/aggregate/deferrals') {
      gets.deferrals += 1;
      return route.fulfill({ status: 200, json: DEFERRALS_ANSWER });
    }
    if (path === '/api/aggregate/release' && request.method() === 'POST') {
      releasePosts.push(request.postDataJSON());
      return route.fulfill({ status: 200, json: RELEASE_PREVIEW });
    }
    if (path === '/api/feed/status') {
      return route.fulfill({
        status: 200,
        json: {
          synced_at: '2027-01-01T02:00:00Z',
          oldest_synced_at: null,
          data_through: '2026-12-31',
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// One snooze, through its tab, its row, Snooze, the days button and
// Snooze row.
async function snoozeRow(page, kind, item, days) {
  await page.click('.q-tab[data-kind="' + kind + '"]');
  await page.click('.q-row[data-item="' + item + '"]');
  await page.click('#q-snooze');
  await page.click('.q-snooze-options .q-option[data-days="' + days + '"]');
  await page.click('#q-snooze-confirm');
}

test('issue2025 freeform', async ({ browser, baseURL }) => {
  // --- east of UTC: the snooze due dates -------------------------------
  {
    const context = await browser.newContext({
      baseURL,
      timezoneId: 'Asia/Kolkata',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const posted = [];

    await page.clock.setFixedTime('2026-12-09T20:30:00Z');
    await mockQueueApi(page, posted);
    await bootAs(page, '/#/queue', 'admin');

    // 02:00 on Dec 10 in Kolkata: the browser's own local date is a
    // day ahead of the server's UTC date.
    expect(await page.evaluate(() => new Date().getDate())).toBe(10);

    // The reorder points tab opens with the two undecided drift rows.
    await expect(page.locator('.q-row')).toHaveCount(2);

    // Each snooze through its tab, its row, Snooze, the days button
    // and Snooze row.
    await snoozeRow(page, 'drift', 'D1', 90);
    await expect.poll(() => posted.length).toBe(1);
    await snoozeRow(page, 'excess', 'X1', 7);
    await expect.poll(() => posted.length).toBe(2);
    await snoozeRow(page, 'stockout', 'Y1', 30);
    await expect.poll(() => posted.length).toBe(3);

    // Exactly three posts, one per decisions route: each due date the
    // UTC date Dec 9 plus the snooze, never the local date Dec 10.
    expect(posted).toEqual([
      {
        kind: 'drift',
        body: {
          item_code: 'D1',
          site_code: 'S1',
          decision: 'snoozed',
          snooze_until: '2027-03-09',
        },
      },
      {
        kind: 'excess',
        body: {
          item_code: 'X1',
          site_code: 'S1',
          decision: 'snoozed',
          snooze_until: '2026-12-16',
        },
      },
      {
        kind: 'stockout',
        body: {
          item_code: 'Y1',
          site_code: 'S1',
          decision: 'snoozed',
          snooze_until: '2027-01-08',
        },
      },
    ]);
    expect(pageErrors).toEqual([]);
    await context.close();
  }

  // --- west of UTC: the release months ---------------------------------
  {
    const context = await browser.newContext({
      baseURL,
      timezoneId: 'America/Denver',
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const gets = { projection: 0, spend: 0, deferrals: 0, scenarios: 0 };
    const releasePosts = [];

    await page.clock.setFixedTime('2027-01-01T03:00:00Z');
    await mockAggregateApi(page, { gets, releasePosts });
    await bootAs(page, '/#/aggregate', 'admin');

    // 20:00 on Dec 31 in Denver: the browser's own local month and day
    // trail the server's UTC month by a full month.
    expect(await page.evaluate(() => new Date().getMonth())).toBe(11);
    expect(await page.evaluate(() => new Date().getDate())).toBe(31);

    // The four reads answered: the projection (no groups), the spend
    // (an over-budget month), the deferrals it pulls in and the
    // scenarios (none saved).
    await expect.poll(() => gets.projection).toBe(1);
    await expect.poll(() => gets.spend).toBe(1);
    await expect.poll(() => gets.deferrals).toBe(1);
    await expect.poll(() => gets.scenarios).toBe(1);
    await expect(page.locator('[data-testid="aggregate-empty"]')).toBeVisible();

    // "With planned orders": the release panel, its month select the
    // UTC months — 2027-01, 2027-02 and 2027-03, 2027-01 chosen —
    // never the local month's 2026-12.
    await page.selectOption('[data-testid="aggregate-plan-toggle"]', 'planned');
    const monthSelect = page.locator('[data-testid="aggregate-release-month"]');
    await expect(monthSelect).toBeVisible();
    expect(
      await monthSelect
        .locator('option')
        .evaluateAll((options) => options.map((option) => option.value)),
    ).toEqual(['2027-01', '2027-02', '2027-03']);
    await expect(monthSelect).toHaveValue('2027-01');

    // Preview release: exactly one request, the month alone, and its
    // summary shows.
    await page.click('[data-testid="aggregate-release-preview"]');
    await expect.poll(() => releasePosts.length).toBe(1);
    expect(releasePosts[0]).toEqual({ month: '2027-01' });
    await expect(page.locator('[data-testid="aggregate-release-summary"]')).toBeVisible();

    expect(pageErrors).toEqual([]);
    await context.close();
  }
});
