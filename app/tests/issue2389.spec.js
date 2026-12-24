// Proving spec for AIERP issue #2389 — the two problem lines end
// with one short next-step sentence, fitted to the reason the line
// gives and naming only what the screen has at that moment.
//
// On the Demand screen (#/demand) the proposed corrections line
// ([data-testid="demand-realised-corrections"]) ends, when following
// the corrections would have made the forecast worse
// (value_added < 0), with a quiet next-step sentence pointing at
// the detail pane's proposed corrections, row by row. On the S&OP
// screen (#/sop) the status card's proposal line
// ([data-testid="sop-signoff-proposal"]) ends, when the month is
// not proposed for sign-off, with one next-step sentence: for a
// moved figure it names that figure and month and the review below,
// for the no-common-figure fallback it names only the current
// review figures — and, for a person who can sign off (an admin,
// while the button is on screen), that button's own label for the
// current month. A better, unchanged or proposed result reads
// exactly as before, and neither advice sentence is a warning: no
// alert role and no risk or accent colour on the advice itself.
//
// Every /api/* call is mocked with page.route, registered before
// bootAs's auth routes, and sign-in goes through bootAs in
// app/tests/session.js. The test is TOP-LEVEL and its title is the
// full proof name ("issue2389 freeform"), so the gate's nodeid
// carries no describe() prefix.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// --color-ink-3 (#4A5865), --color-risk (#8A3B05) and --color-accent
// (#1D4ED8) from app/css/tokens.css, as computed styles.
const INK_3_RGB = 'rgb(74, 88, 101)';
const RISK_RGB = 'rgb(138, 59, 5)';
const ACCENT_RGB = 'rgb(29, 78, 216)';

const AS_OF = '2026-10-09';

function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.UTC(2026, 9, 9);
  for (let i = 0; i < count; i += 1) {
    ends.unshift(new Date(end).toISOString().slice(0, 10));
    const start = end - 29 * 86400000;
    starts.unshift(new Date(start).toISOString().slice(0, 10));
    end = start - 86400000;
  }
  return starts.map((bucket_start, index) => ({
    bucket_start,
    bucket_end: ends[index],
    quantity: quantities[index % quantities.length],
  }));
}

// One detail answer, carrying a usable proposed correction so the
// detail pane the advice points at really shows one.
const DETAIL_A = {
  item_code: 'A',
  site_code: 'S1',
  as_of: AS_OF,
  demand_class: 'lumpy',
  method: 'mean',
  params: {},
  history_buckets: 12,
  total_forecast: 36,
  total_effective_forecast: 36,
  overridden_buckets: 0,
  forecast: [
    { bucket_start: '2026-10-10', bucket_end: '2026-11-08', quantity: 20, override_days: 0 },
    { bucket_start: '2026-11-09', bucket_end: '2026-12-08', quantity: 16, override_days: 0 },
  ],
  backtest: { mae: 2.0, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
  arithmetic: 'mean: forecast = 18.0, repeated for each of the 2 buckets (36.0 units)',
  history: historyBuckets(12, [3, 0, 4, 1]),
  correction: {
    reason: 'Forecast over actual, so each period is proposed lower.',
    periods: [
      {
        period_start: '2026-10-10',
        period_end: '2026-11-08',
        quantity: 20,
        proposed_quantity: 12,
      },
    ],
  },
};

const ROWS = [
  Object.assign({}, DETAIL_A, { history: undefined }),
].filter((row) => {
  delete row.history;
  return true;
});

const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 976,
  overall: { forecast_total: 5000, actual_total: 4600, wape: 0.27, bias: -0.04 },
  by_horizon: [],
  item_sites: [
    {
      item_code: 'A',
      site_code: 'S1',
      compared_buckets: 500,
      forecast_total: 240,
      actual_total: 215.5,
      wape: 0.12,
      bias: 0.05,
      overridden_buckets: 0,
      value_added: null,
    },
  ],
};

const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 6051,
  overall: { forecast_total: 30000, actual_total: 28000, wape: 0.42, bias: 0.06 },
  by_horizon: [],
  item_sites: [],
};

const ACCURACY_SIGNALS = {
  as_of: AS_OF,
  compared_buckets: 1200,
  before_wape: 0.2,
  after_wape: 0.04,
  value_added: 0.16,
};

function correctionsAnswer(beforeWape, afterWape, valueAdded) {
  return {
    as_of: AS_OF,
    compared_buckets: 1200,
    before_wape: beforeWape,
    after_wape: afterWape,
    value_added: valueAdded,
  };
}

async function mockDemandApi(page, corrections) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/forecast' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ROWS)) });
    }
    if (url.pathname === '/api/forecast/by-key' && request.method() === 'GET') {
      if (url.searchParams.get('item_code') === 'A' && url.searchParams.get('site_code') === 'S1') {
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(DETAIL_A)) });
      }
      return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
    }
    if (url.pathname === '/api/forecast/overrides' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/forecast/accuracy' && request.method() === 'GET') {
      if (url.searchParams.get('bucket_index') === '1') {
        return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_AHEAD)) });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_ALL)) });
    }
    if (url.pathname === '/api/forecast/accuracy/signals' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_SIGNALS)) });
    }
    if (url.pathname === '/api/forecast/accuracy/corrections' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: corrections });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The spans inside a line, in order, as [text, computed colour].
function lineSpans(page, testId) {
  return page
    .locator(`[data-testid="${testId}"]`)
    .evaluate((el) =>
      Array.from(el.querySelectorAll('span')).map((span) => [
        span.textContent,
        getComputedStyle(span).color,
      ]),
    );
}

function expectOneSentence(text) {
  expect(text.endsWith('.')).toBe(true);
  expect((text.match(/\./g) || []).length).toBe(1);
}

async function openDemandPage(context, corrections, role, pageErrors) {
  const fresh = await context.newPage();
  fresh.on('pageerror', (error) => pageErrors.push(String(error)));
  fresh.setViewportSize({ width: 1440, height: 900 });
  await mockDemandApi(fresh, corrections);
  await bootAs(fresh, '/#/demand', role);
  await expect(fresh.locator('[data-testid="demand-realised-corrections"]')).toBeVisible();
  return fresh;
}

// --- S&OP fixtures -----------------------------------------------------

function sopMonth(month, overrides) {
  return Object.assign(
    {
      month,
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
      total_spend: 4681500,
      budget: null,
      remaining: null,
      over_budget: false,
    },
    overrides || {},
  );
}

function sopBase(options) {
  const opts = options || {};
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: opts.latestSignoff || null,
    item_sites_without_unit_cost: 0,
    forecast: {
      as_of: '2026-11-02',
      compared_buckets: 42,
      wape: 0.445,
      bias: 0.023,
      effective_wape: null,
      effective_bias: null,
      value_added: null,
      overridden_buckets: 0,
      next_month_wape: 0.291,
      next_month_bias: null,
    },
    months: [
      sopMonth('2026-11', { signal_units: 1500 }),
      sopMonth('2026-12', { signal_units: 0 }),
    ],
    since_signoff: 'sinceSignoff' in opts ? opts.sinceSignoff : null,
  };
}

async function mockSopApi(page, answer) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/sop/review' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(answer)) });
    }
    if (url.pathname === '/api/forecast/accuracy/signals' && request.method() === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ACCURACY_SIGNALS)) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

async function openSopPage(context, answer, role, pageErrors) {
  const fresh = await context.newPage();
  fresh.on('pageerror', (error) => pageErrors.push(String(error)));
  fresh.setViewportSize({ width: 1440, height: 900 });
  await mockSopApi(fresh, answer);
  await bootAs(fresh, '/#/sop', role);
  await expect(fresh.locator('[data-testid="sop-status"]')).toBeVisible();
  await expect(fresh.locator('[data-testid="sop-signoff-proposal"]')).toBeVisible();
  return fresh;
}

test('issue2389 freeform', async ({ page }) => {
  const context = page.context();
  const pageErrors = [];

  // --- Demand: worse — the line ends with the next-step sentence ----
  let fresh = await openDemandPage(context, correctionsAnswer(0.1, 0.35, -0.25), 'admin', pageErrors);
  let line = fresh.locator('[data-testid="demand-realised-corrections"]');
  await expect(line).toHaveText(
    'Proposed corrections: 1,200 periods with a proposal, 10.0% error as forecast, ' +
      '35.0% if corrected, 25.0 points worse. ' +
      'Check proposed corrections row by row in the detail pane before relying on them.',
  );
  expect(await line.getAttribute('role')).toBe(null);
  let spans = await lineSpans(fresh, 'demand-realised-corrections');
  expect(spans).toHaveLength(2);
  expect(spans[0]).toEqual(['25.0 points worse.', RISK_RGB]);
  expectOneSentence(spans[1][0]);
  expect(spans[1][1]).toBe(INK_3_RGB);
  expect(spans[1][1]).not.toBe(RISK_RGB);
  expect(spans[1][1]).not.toBe(ACCENT_RGB);
  // The advice points at the detail pane, which really shows a
  // proposed correction for the chosen row.
  await expect(fresh.locator('[data-testid="demand-correction"] h3')).toHaveText(
    'Proposed correction',
  );
  await expect(fresh.locator('[data-testid="demand-row"]')).toHaveCount(1);
  await fresh.close();

  // --- Demand: better and unchanged read exactly as before ---------
  fresh = await openDemandPage(context, correctionsAnswer(0.25, 0.1, 0.15), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="demand-realised-corrections"]')).toHaveText(
    'Proposed corrections: 1,200 periods with a proposal, 25.0% error as forecast, ' +
      '10.0% if corrected, 15.0 points better.',
  );
  expect(await lineSpans(fresh, 'demand-realised-corrections')).toHaveLength(1);
  await fresh.close();

  fresh = await openDemandPage(context, correctionsAnswer(0.2, 0.2, 0), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="demand-realised-corrections"]')).toHaveText(
    'Proposed corrections: 1,200 periods with a proposal, 20.0% error as forecast, ' +
      '20.0% if corrected, no change.',
  );
  expect(await lineSpans(fresh, 'demand-realised-corrections')).toHaveLength(1);
  await fresh.close();

  // --- S&OP: a moved figure, for an admin ---------------------------
  const movedProposal = {
    proposed: false,
    max_change: 0.05,
    largest_change: 0.0909,
    largest_field: 'supply_value',
    largest_month: '2026-12',
    since_month: '2026-10',
  };
  fresh = await openSopPage(context,
    Object.assign(sopBase(), { signoff_proposal: movedProposal }), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveText('Sign off 2026-11');
  await expect(fresh.locator('[data-testid="sop-signoff-proposal"]')).toHaveText(
    'Not proposed: Open supply value for 2026-12 moved 9.1% since the 2026-10 sign-off ' +
      '(the limit is 5.0%). ' +
      'Check the Open supply value figure for 2026-12 in the review below, ' +
      'then use "Sign off 2026-11" only if it still looks right.',
  );
  expect(await fresh.locator('[data-testid="sop-signoff-proposal"]').getAttribute('role')).toBe(
    null,
  );
  spans = await lineSpans(fresh, 'sop-signoff-proposal');
  expect(spans).toHaveLength(1);
  expectOneSentence(spans[0][0]);
  expect(spans[0][1]).toBe(INK_3_RGB);
  expect(spans[0][1]).not.toBe(RISK_RGB);
  expect(spans[0][1]).not.toBe(ACCENT_RGB);
  // The review table the advice names is on the page.
  await expect(fresh.locator('[data-testid="sop-table"]')).toHaveCount(1);
  // With the sign-off panel open, the "Sign off 2026-11" button
  // itself is off the page, so the advice drops the sign-off
  // action and leaves only the figure check.
  await fresh.click('[data-testid="sop-signoff-open"]');
  await expect(fresh.locator('[data-testid="sop-signoff-panel"]')).toBeVisible();
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  await expect.poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).toBe(
    'Check the Open supply value figure for 2026-12 in the review below.',
  );
  expect((await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).not.toContain('Sign off');
  await fresh.close();

  // --- S&OP: a moved figure, for a non-admin — no sign-off action ---
  fresh = await openSopPage(context,
    Object.assign(sopBase(), { signoff_proposal: movedProposal }), 'user', pageErrors);
  await expect.poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).toBe(
    'Check the Open supply value figure for 2026-12 in the review below.',
  );
  expect((await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).not.toContain('Sign off');
  spans = await lineSpans(fresh, 'sop-signoff-proposal');
  expect(spans).toHaveLength(1);
  expectOneSentence(spans[0][0]);
  expect(spans[0][1]).toBe(INK_3_RGB);
  expect(spans[0][1]).not.toBe(RISK_RGB);
  expect(spans[0][1]).not.toBe(ACCENT_RGB);
  expect(await fresh.locator('[data-testid="sop-signoff-proposal"]').getAttribute('role')).toBe(
    null,
  );
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  await fresh.close();

  // --- S&OP: a moved figure after the month was already signed ------
  fresh = await openSopPage(context,
    Object.assign(
      sopBase({
        latestSignoff: {
          actor_name: 'Pat Admin',
          created_at: '2026-10-05T09:00:00+00:00',
          note: null,
        },
      }),
      { signoff_proposal: movedProposal },
    ), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveText(
    'Sign off 2026-11 again',
  );
  await expect.poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).toBe(
    'Check the Open supply value figure for 2026-12 in the review below, ' +
      'then use "Sign off 2026-11 again" only if it still looks right.',
  );
  await fresh.close();

  // --- S&OP: no common figure, for an admin, with no comparison -----
  const nothingProposal = {
    proposed: false,
    max_change: 0.05,
    largest_change: null,
    largest_field: null,
    largest_month: null,
    since_month: '2026-10',
  };
  fresh = await openSopPage(context,
    Object.assign(sopBase({ sinceSignoff: null }), { signoff_proposal: nothingProposal }), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveText('Sign off 2026-11');
  await expect(fresh.locator('[data-testid="sop-since"]')).toHaveCount(0);
  await expect
    .poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0])
    .toBe(
      'Check the current review figures below, ' +
        'then use "Sign off 2026-11" only if they still look right.',
    );
  const nothingText = (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0];
  expectOneSentence(nothingText);
  const nothingLower = nothingText.toLowerCase();
  for (const word of ['since', 'compared', 'comparison', 'history', 'scenario', 'sign-offs']) {
    expect(nothingLower).not.toContain(word);
  }
  expect(nothingText).toContain('current review figures');
  await expect(fresh.locator('[data-testid="sop-table"]')).toHaveCount(1);
  // With the sign-off panel open, the "Sign off 2026-11" button
  // itself is off the page, so the advice drops the sign-off
  // action and leaves only the current review figures check.
  await fresh.click('[data-testid="sop-signoff-open"]');
  await expect(fresh.locator('[data-testid="sop-signoff-panel"]')).toBeVisible();
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  await expect.poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).toBe(
    'Check the current review figures below.',
  );
  expect((await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).not.toContain('Sign off');
  await fresh.close();

  // --- S&OP: no common figure, for a non-admin ----------------------
  fresh = await openSopPage(context,
    Object.assign(sopBase({ sinceSignoff: null }), { signoff_proposal: nothingProposal }), 'user', pageErrors);
  await expect.poll(async () => (await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).toBe(
    'Check the current review figures below.',
  );
  expect((await lineSpans(fresh, 'sop-signoff-proposal'))[0][0]).not.toContain('Sign off');
  spans = await lineSpans(fresh, 'sop-signoff-proposal');
  expect(spans).toHaveLength(1);
  expectOneSentence(spans[0][0]);
  expect(spans[0][1]).toBe(INK_3_RGB);
  expect(spans[0][1]).not.toBe(RISK_RGB);
  expect(spans[0][1]).not.toBe(ACCENT_RGB);
  expect(await fresh.locator('[data-testid="sop-signoff-proposal"]').getAttribute('role')).toBe(
    null,
  );
  await expect(fresh.locator('[data-testid="sop-signoff-open"]')).toHaveCount(0);
  await fresh.close();

  // --- S&OP: proposed reads exactly as before -----------------------
  fresh = await openSopPage(context,
    Object.assign(sopBase(), {
      signoff_proposal: {
        proposed: true,
        max_change: 0.05,
        largest_change: 0.0196,
        largest_field: 'demand_value',
        largest_month: '2026-12',
        since_month: '2026-10',
      },
    }), 'admin', pageErrors);
  await expect(fresh.locator('[data-testid="sop-signoff-proposal"]')).toHaveText(
    'Proposed: sign off 2026-11. Since the 2026-10 sign-off, no value figure moved ' +
      'more than 2.0% (the limit is 5.0%).',
  );
  expect(await lineSpans(fresh, 'sop-signoff-proposal')).toHaveLength(0);
  await fresh.close();

  expect(pageErrors).toEqual([]);
});
