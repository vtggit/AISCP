// Proving spec for AIERP issue #1940 — a successful write, made on
// any view, marks the Overview's figures stale through the API layer
// (app/js/api.js), so the Overview's next visit re-requests its
// regions — and the Work queue no longer calls Overview.invalidate()
// itself.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires), and the mock records each
// request's method and path: the decisions summary, the settings, the
// Overview drift rows, the forecast rows and their by-key details and
// the two accuracy answers, each the way
// app/tests/issue1601.spec.js mocks them; the drift list holds
// DR-0001 to DR-0003, all undecided, the excess and stockout lists
// are empty, and the released orders answer holds no order;
// GET /api/forecast/overrides/proposals answers overrides 0, proposed
// 0, taken 0, same_direction 0 and without_proposal 0, and once the
// test switches it, overrides 1 and without_proposal 1 with the other
// three still 0; POST /api/forecast/overrides answers 201 with its
// body plus id: 1 and applies: true, or 422
// {"detail": "quantity too large"}, as the test steers it, and a GET
// there answers []; POST /api/drift/decisions answers 201 with its
// body, and a GET there answers []; /api/layer-check/<status>
// answers that status — a 204 with no body, below 400 {"ok": true},
// otherwise {"detail": "layer check <status>"}; and a 404 for
// everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, on #/overview at 1440x900, and
// every page error is recorded.
//
// The Overview's loads are counted by two of its reads:
// GET /api/forecast/overrides/proposals, which only its overrides
// card sends, goes out once per load; GET /api/decisions/summary,
// which only the Overview sends, goes out several times per load,
// since the value tiles and each list card read it for their own
// region — every load must send it as many times as the first load
// did, whatever that number is. A view switch is a hash change, then a
// wait until the view's section shows. A count check waits until the
// counts reach the number, waits 500 ms more, and checks them again.
//
// Proves, in order:
//   * first load: the Overview has loaded once; the drift card's
//     to-decide label (.ov-card-to-decide) reads "3 to decide"; the
//     overrides line ([data-testid="ov-overrides-line"]) reads "No
//     proposed corrections measured yet.", with no note
//     ([data-testid="ov-overrides-note"]); no write has been sent;
//   * reads only: #/demand shows the admin's Override buttons; back
//     on #/overview the Overview has still loaded once, and no write
//     has been sent;
//   * refused write: on #/demand the first Override button opens the
//     form, quantity 500 and reason "Promotion" are typed, and Save
//     is pressed while the POST answers 422 — the form's error reads
//     "quantity too large", and that POST is the only write so far;
//     back on #/overview the Overview has still loaded once, and the
//     card has no note;
//   * saved write: back on #/demand the form is still open with 500
//     typed; with the POST answering 201 and the proposals answer
//     switched, Save closes the form, and the second POST's body
//     holds quantity 500 and reason "Promotion"; back on #/overview
//     the note reads "Without a proposed correction: 1 of 1", and the
//     Overview has loaded twice;
//   * no write: a round trip to #/demand and back leaves it at two
//     loads;
//   * work-queue decision: on
//     #/queue?kind=drift&item=DR-0001&site=WH-2, #q-accept reads
//     "Accept new reorder point"; pressing it sends exactly
//     {"item_code": "DR-0001", "site_code": "WH-2",
//     "decision": "accepted"}, the drift list's next answer holds
//     DR-0001 as decided, and back on #/overview the drift card reads
//     "2 to decide", and the Overview has loaded three times;
//   * the layer itself: six calls go out, each with
//     window.Api.request('/api/layer-check/<status>', { method })
//     while #/demand shows, each followed by a switch to
//     #/overview — PUT 200, DELETE 204 and PATCH 200 resolve, and
//     each adds exactly one load; POST 500 and POST 409 reject with
//     an error whose status is that status, and GET 200 resolves, and
//     none of these three adds a load;
//   * the queue's source: app/js/queue.js, read from disk with its
//     // line comments and its /* */ blocks removed, does not contain
//     Overview.invalidate; and no page error has been raised.
//
// Code inside page.evaluate uses only values written inside that
// callback or passed to it as plain data.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1940 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(120000);

// The two reads the pass counts: the overrides card's read goes out
// once per Overview load; the summary's read goes out several times
// per load — the value tiles and each list card read it for their own
// region.
const PROPOSALS_PATH = '/api/forecast/overrides/proposals';
const SUMMARY_PATH = '/api/decisions/summary';

// A small known summary: accepted 3400 = 1200 + 800 + 1400; applied
// 1000 (29% of accepted); outstanding 2400 = 1200 + 800 + 400.
const SUMMARY = {
  drift: {
    accepted: { money: 1200, count: 1 },
    applied: { money: 0, count: 0 },
    outstanding: { money: 1200, count: 1 },
    dismissed: { count: 0 },
  },
  excess: {
    accepted: { money: 800, count: 1 },
    applied: { money: 0, count: 0 },
    outstanding: { money: 800, count: 0 },
    dismissed: { count: 0 },
  },
  stockout: {
    accepted: { money: 1400, count: 1 },
    applied: { money: 1000, count: 1 },
    outstanding: { money: 400, count: 0 },
    dismissed: { count: 0 },
  },
  total: {
    accepted: { money: 3400, count: 3 },
    applied: { money: 1000, count: 1 },
    outstanding: { money: 2400, count: 2 },
    dismissed: { count: 0 },
  },
};

// The Settings answers for the shell and the queue: one system
// setting (read-only) and one personal one.
const SETTINGS_ENTRIES = [
  {
    key: 'decisions.require_action_choice',
    scope: 'system',
    type: 'boolean',
    allowed: null,
    default: true,
    description: 'Accept on an excess or stockout row stays disabled until an action is chosen.',
    value: true,
    source: 'default',
    editable: false,
    updated_by: null,
    updated_by_name: null,
    updated_at: null,
  },
  {
    key: 'queue.default_filter',
    scope: 'user',
    type: 'enum',
    allowed: ['to_decide', 'decided', 'all'],
    default: 'to_decide',
    description: 'The filter the Work queue opens with.',
    value: 'to_decide',
    source: 'default',
    editable: true,
    updated_by: null,
    updated_by_name: null,
    updated_at: null,
  },
];

// The Overview drift rows in the API's shape: DR-0001 to DR-0003,
// all undecided — until the pass names the decided ones, which carry
// a decision.
function driftRows(decidedCodes) {
  decidedCodes = decidedCodes || [];
  const rows = [];
  for (let i = 1; i <= 3; i += 1) {
    const itemCode = 'DR-' + String(i).padStart(4, '0');
    rows.push({
      rank: i,
      item_code: itemCode,
      site_code: 'WH-' + ((i % 3) + 1),
      as_of: '2026-10-09',
      notes: [],
      decision:
        decidedCodes.indexOf(itemCode) !== -1
          ? { decision: 'accepted', decided_by: 'planner1' }
          : null,
      decision_lapsed: false,
      category: 'drift',
      direction: 'under',
      units_gap: -120,
      money_at_stake: 9600 - i,
      unit_cost: 4.5,
      reorder_point: 950,
      reorder_point_units: 950,
      safety_stock: 210,
      arithmetic: 'ROP = d·LT + k·σ_L = 700 + 1.645 × 127.6 = 950.0 → 950 units',
      current_reorder_point: 830,
    });
  }
  return rows;
}

// The demand view's constants, the way issue1601 pins them.
const AS_OF = '2026-10-09';
const CLASSES = ['smooth', 'erratic', 'intermittent', 'lumpy'];

// The realised-accuracy responses the two /api/forecast/accuracy
// requests the view sends with the list load answer with.
const ACCURACY_AHEAD = {
  as_of: AS_OF,
  compared_buckets: 42,
  overall: { forecast_total: 1000, actual_total: 900, wape: 0.11, bias: 0.02 },
  by_horizon: [
    { bucket_index: 1, compared_buckets: 42, forecast_total: 1000, actual_total: 900, wape: 0.11, bias: 0.02 },
  ],
  item_sites: [
    { item_code: 'BIG-0001', site_code: 'WH-2', method: 'ses', compared_buckets: 42, forecast_total: 1000, actual_total: 900, wape: 0.11, bias: 0.02 },
  ],
};
const ACCURACY_ALL = {
  as_of: AS_OF,
  compared_buckets: 504,
  overall: { forecast_total: 12000, actual_total: 10800, wape: 0.11, bias: 0.02 },
  by_horizon: [
    { bucket_index: 1, compared_buckets: 42, forecast_total: 1000, actual_total: 900, wape: 0.11, bias: 0.02 },
    { bucket_index: 2, compared_buckets: 462, forecast_total: 11000, actual_total: 9900, wape: 0.11, bias: 0.02 },
  ],
  item_sites: [
    { item_code: 'BIG-0001', site_code: 'WH-2', method: 'ses', compared_buckets: 504, forecast_total: 12000, actual_total: 10800, wape: 0.11, bias: 0.02 },
  ],
};

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day buckets ending on 2026-10-09, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.UTC(2026, 9, 9);
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
  }
  const buckets = [];
  for (let i = 0; i < count; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// 12 buckets of 30 days starting the day after 2026-10-09. No
// override covers any bucket: the effective quantity is the
// statistical one and override_days is 0.
function forecastBuckets(quantities) {
  const buckets = [];
  let start = Date.UTC(2026, 9, 10);
  for (let i = 0; i < quantities.length; i += 1) {
    const end = start + 29 * 86400000;
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity: quantities[i],
      effective_quantity: quantities[i],
      override_days: 0,
    });
    start = end + 86400000;
  }
  return buckets;
}

// One row per item-site, in the order the API returns them: no
// overrides, a backtest on every row, and the demand classes
// cycling, so the chips and the class filter have their counts.
function forecastRows(count) {
  const rows = [];
  for (let i = 1; i <= count; i += 1) {
    rows.push({
      item_code: 'BIG-' + String(i).padStart(4, '0'),
      site_code: 'WH-' + ((i % 3) + 1),
      as_of: AS_OF,
      demand_class: CLASSES[i % 4],
      method: 'ses',
      params: { alpha: 0.3 },
      history_buckets: 12,
      total_forecast: 3000 - (i % 97),
      total_effective_forecast: 3000 - (i % 97),
      overridden_buckets: 0,
      backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.11, bias: 0.02 },
    });
  }
  return rows;
}

// The list rows carry no buckets; the by-key detail adds them back.
function detailsFor(rows) {
  const details = {};
  rows.forEach((row) => {
    details[row.item_code + '|' + row.site_code] = Object.assign({}, row, {
      history: historyBuckets(12, [5, 6, 5, 6]),
      forecast: forecastBuckets(new Array(12).fill(10)),
      arithmetic:
        'ses: level = 0.3 \u00d7 quantity + 0.7 \u00d7 level; forecast = final level, repeated for each of the 12 buckets',
    });
  });
  return details;
}

// Mock every /api/* call the shell, the Overview, the Demand view and
// the Work queue make; the mock records each request's method and
// path — with the body for a write — in ctrl.requests, and the pass
// steers the answers through ctrl on every request.
async function mockApi(page) {
  const ctrl = {
    driftAnswer: driftRows(),
    excessAnswer: [],
    stockoutAnswer: [],
    forecastAnswer: forecastRows(3),
    forecastDetails: detailsFor(forecastRows(3)),
    proposals: { overrides: 0, proposed: 0, taken: 0, same_direction: 0, without_proposal: 0 },
    overridePost: 201,
    requests: [],
  };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    const entry = { method, path: pathName };
    const rawBody = request.postData();
    if (rawBody) {
      try {
        entry.body = JSON.parse(rawBody);
      } catch (error) {
        entry.body = null;
      }
    }
    ctrl.requests.push(entry);
    if (pathName === '/api/decisions/summary') {
      return route.fulfill({ status: 200, json: SUMMARY });
    }
    if (pathName === '/api/settings') {
      return route.fulfill({ status: 200, json: SETTINGS_ENTRIES });
    }
    if (pathName === '/api/drift') {
      return route.fulfill({ status: 200, json: ctrl.driftAnswer });
    }
    if (pathName === '/api/excess') {
      return route.fulfill({ status: 200, json: ctrl.excessAnswer });
    }
    if (pathName === '/api/stockout') {
      return route.fulfill({ status: 200, json: ctrl.stockoutAnswer });
    }
    if (pathName === '/api/aggregate/releases') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: AS_OF,
          orders: [],
          counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
        },
      });
    }
    if (pathName === '/api/forecast') {
      return route.fulfill({ status: 200, json: ctrl.forecastAnswer });
    }
    if (pathName === '/api/forecast/by-key') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      const detail = ctrl.forecastDetails[item + '|' + site];
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: detail });
    }
    if (pathName === '/api/forecast/accuracy') {
      const isAhead = url.searchParams.get('bucket_index') === '1';
      return route.fulfill({ status: 200, json: isAhead ? ACCURACY_AHEAD : ACCURACY_ALL });
    }
    if (pathName === '/api/forecast/overrides/proposals') {
      return route.fulfill({ status: 200, json: ctrl.proposals });
    }
    if (pathName === '/api/forecast/overrides') {
      if (method === 'POST') {
        if (ctrl.overridePost === 422) {
          return route.fulfill({ status: 422, json: { detail: 'quantity too large' } });
        }
        const body = entry.body || {};
        return route.fulfill({
          status: 201,
          json: Object.assign({}, body, { id: 1, applies: true }),
        });
      }
      return route.fulfill({ status: 200, json: [] });
    }
    if (pathName === '/api/drift/decisions') {
      if (method === 'POST') {
        return route.fulfill({ status: 201, json: entry.body });
      }
      return route.fulfill({ status: 200, json: [] });
    }
    const layerCheck = /^\/api\/layer-check\/(\d+)$/.exec(pathName);
    if (layerCheck) {
      const status = parseInt(layerCheck[1], 10);
      if (status < 400) {
        if (status === 204) {
          return route.fulfill({ status: 204, body: '' });
        }
        return route.fulfill({ status, json: { ok: true } });
      }
      return route.fulfill({ status, json: { detail: 'layer check ' + status } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return ctrl;
}

// The writes so far: every recorded request whose method is not GET.
function writesSoFar(ctrl) {
  return ctrl.requests.filter((request) => request.method !== 'GET');
}

function countGets(ctrl, pathName) {
  return ctrl.requests.filter(
    (request) => request.method === 'GET' && request.path === pathName,
  ).length;
}

test('issue1940 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  let firstLoadSummaryGets = 0;

  // The count check: wait until both counts reach the number, wait
  // 500 ms more, and check them again. Every load sends the summary's
  // read as many times as the first load did.
  const settleLoads = async (loads) => {
    await expect.poll(() => countGets(ctrl, PROPOSALS_PATH)).toBe(loads);
    await expect
      .poll(() => countGets(ctrl, SUMMARY_PATH))
      .toBe(loads * firstLoadSummaryGets);
    await page.waitForTimeout(500);
    expect(countGets(ctrl, PROPOSALS_PATH)).toBe(loads);
    expect(countGets(ctrl, SUMMARY_PATH)).toBe(loads * firstLoadSummaryGets);
  };

  // A view switch: a hash change, then a wait until the view's
  // section shows.
  const showView = async (hash) => {
    await page.evaluate((next) => {
      window.location.hash = next;
    }, hash);
    const view = hash.slice(2).split('?')[0];
    await expect(page.locator('#view-' + view)).toBeVisible();
  };

  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockApi(page);
  await bootAs(page, '/#/overview', 'admin');

  // --- First load ------------------------------------------------------
  // The Overview has loaded once: the overrides card's read went out
  // once, and the summary's read went out several times — the value
  // tiles and each list card read it for their own region. Take the
  // first load's number as the yardstick for every later load.
  await expect.poll(() => countGets(ctrl, PROPOSALS_PATH)).toBe(1);
  await page.waitForTimeout(500);
  firstLoadSummaryGets = countGets(ctrl, SUMMARY_PATH);
  expect(firstLoadSummaryGets).toBeGreaterThan(0);

  // The drift card's to-decide label reads the count of its own list
  // read's undecided rows.
  const driftCard = page.locator('#ov-region-card-drift');
  await expect(driftCard.locator('.ov-card-to-decide')).toHaveText('3 to decide');

  // The overrides card's line reads the empty answer's words, with no
  // note.
  await expect(page.locator('[data-testid="ov-overrides-line"]')).toHaveText(
    'No proposed corrections measured yet.',
  );
  await expect(page.locator('[data-testid="ov-overrides-note"]')).toHaveCount(0);

  // No write has been sent.
  expect(writesSoFar(ctrl)).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- Reads only ------------------------------------------------------
  await showView('#/demand');
  // The first row is chosen when the view opens; its detail holds the
  // period table, and the admin sees an Override button on every row.
  await expect(page.locator('[data-testid="override-open"]').first()).toBeVisible();

  await showView('#/overview');
  await settleLoads(1);
  expect(writesSoFar(ctrl)).toEqual([]);

  // --- Refused write ---------------------------------------------------
  await showView('#/demand');
  await page.locator('[data-testid="override-open"]').first().click();
  await expect(page.locator('[data-testid="override-form"]')).toBeVisible();
  await page.fill('[data-testid="override-quantity"]', '500');
  await page.fill('[data-testid="override-reason"]', 'Promotion');
  ctrl.overridePost = 422;
  await page.click('[data-testid="override-save"]');
  await expect(page.locator('[data-testid="override-error"]')).toHaveText('quantity too large');
  // That POST is the only write so far.
  const refusedWrites = writesSoFar(ctrl);
  expect(refusedWrites).toHaveLength(1);
  expect(refusedWrites[0].method).toBe('POST');
  expect(refusedWrites[0].path).toBe('/api/forecast/overrides');

  await showView('#/overview');
  await settleLoads(1);
  // A refused write leaves the figures as they are: the card has no
  // note.
  await expect(page.locator('[data-testid="ov-overrides-note"]')).toHaveCount(0);

  // --- Saved write -----------------------------------------------------
  await showView('#/demand');
  // The form is still open with what was typed.
  await expect(page.locator('[data-testid="override-form"]')).toBeVisible();
  await expect(page.locator('[data-testid="override-quantity"]')).toHaveValue('500');
  ctrl.overridePost = 201;
  ctrl.proposals = { overrides: 1, proposed: 0, taken: 0, same_direction: 0, without_proposal: 1 };
  await page.click('[data-testid="override-save"]');
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);
  const overridePosts = writesSoFar(ctrl).filter(
    (write) => write.path === '/api/forecast/overrides',
  );
  expect(overridePosts).toHaveLength(2);
  expect(overridePosts[1].body.quantity).toBe(500);
  expect(overridePosts[1].body.reason).toBe('Promotion');

  await showView('#/overview');
  await expect(page.locator('[data-testid="ov-overrides-note"]')).toHaveText(
    'Without a proposed correction: 1 of 1',
  );
  await settleLoads(2);

  // --- No write --------------------------------------------------------
  // A round trip to #/demand and back leaves it at two loads.
  await showView('#/demand');
  await showView('#/overview');
  await settleLoads(2);

  // --- Work-queue decision ----------------------------------------------
  await showView('#/queue?kind=drift&item=DR-0001&site=WH-2');
  await expect(page.locator('#q-accept')).toHaveText('Accept new reorder point');
  await page.click('#q-accept');
  await expect
    .poll(() =>
      writesSoFar(ctrl).filter((write) => write.path === '/api/drift/decisions').length,
    )
    .toBe(1);
  const decisionPosts = writesSoFar(ctrl).filter(
    (write) => write.path === '/api/drift/decisions',
  );
  expect(decisionPosts[0].body).toEqual({
    item_code: 'DR-0001',
    site_code: 'WH-2',
    decision: 'accepted',
  });
  // The recorded decision lands on the row: its badge reads
  // "Accepted" — the write's answer is fully processed, so the
  // Overview's figures are already stale.
  await expect(page.locator('.q-row[data-item="DR-0001"] .q-row-badge .badge')).toHaveText(
    'Accepted',
  );
  // The drift list's next answer holds DR-0001 as decided.
  ctrl.driftAnswer = driftRows(['DR-0001']);

  await showView('#/overview');
  await expect(driftCard.locator('.ov-card-to-decide')).toHaveText('2 to decide');
  await settleLoads(3);

  // --- The layer itself --------------------------------------------------
  // Six calls go out, each with
  // window.Api.request('/api/layer-check/<status>', { method }) while
  // #/demand shows, each followed by a switch to #/overview: the
  // writes that resolve add exactly one load each; the writes that
  // reject, and the read that resolves, add none.
  const layerChecks = [
    { method: 'PUT', status: 200, rejects: false, loads: 4 },
    { method: 'DELETE', status: 204, rejects: false, loads: 5 },
    { method: 'PATCH', status: 200, rejects: false, loads: 6 },
    { method: 'POST', status: 500, rejects: true, loads: 6 },
    { method: 'POST', status: 409, rejects: true, loads: 6 },
    { method: 'GET', status: 200, rejects: false, loads: 6 },
  ];
  for (const check of layerChecks) {
    await showView('#/demand');
    const outcome = await page.evaluate((call) => {
      return window.Api.request('/api/layer-check/' + call.status, {
        method: call.method,
      }).then(
        () => ({ rejected: false }),
        (error) => ({ rejected: true, status: error && error.status }),
      );
    }, { method: check.method, status: check.status });
    expect(outcome.rejected).toBe(check.rejects);
    if (check.rejects) {
      expect(outcome.status).toBe(check.status);
    }
    await showView('#/overview');
    await settleLoads(check.loads);
  }

  // --- The queue's source ------------------------------------------------
  // The Work queue no longer calls the Overview's invalidate itself —
  // the API layer marks the figures stale for every view.
  const queueSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'queue.js'), 'utf8');
  const queueCode = queueSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  expect(queueCode).not.toContain('Overview.invalidate');

  // No page error has been raised.
  expect(pageErrors).toEqual([]);
});
