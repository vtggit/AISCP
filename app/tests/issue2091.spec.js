// Proving spec for AIERP issue #2091 — the Buffers view's failed
// list (#/buffers, app/js/buffers.js): once both reads have answered
// and either failed, the table region shows the failed list —
// [data-testid="buffers-error"], a role="alert" whose
// .bf-error-msg reads the "Couldn't load the buffers" line
// Shared.loadErrorText writes from LOAD_WHAT, with the failed read's
// message where there is one — carrying the plan's failure when the
// plan read failed and the zones' otherwise, with its Retry
// ([data-testid="buffers-retry"]).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs: the reads the test counts answer as the test names them,
// and every other call answers 404 {"detail": "Not Found"}. The
// counted reads: GET /api/ddmrp/plan and GET /api/ddmrp/zones answer
// what the test sets, each after the delay the test sets (none
// unless a step says so); GET /api/ddmrp/candidates, GET
// /api/ddmrp/adjustments, GET /api/ddmrp/adjustments/proposals, GET
// /api/ddmrp/adjustments/record and GET /api/ddmrp/performance
// answer 404 {"detail": "Not Found"}. The working plan and zones
// list two buffered item-sites, ITEM-A at WHOLESALE and ITEM-B at
// WH. Signed in as an admin through bootAs from app/tests/session.js
// on #/buffers at 1440x900, the plan starting with 503 {"detail":
// "The plan service is unavailable."} and the zones with the
// working list, proves:
//   * the failed list: the alert's .bf-error-msg reads the line
//     exactly, and the Retry inside it reads "Retry" with
//     type="button" and the class btn-secondary;
//   * the Retry: each step sets the two answers and clicks the
//     button; once the plan and the zones have each been read once
//     more, a 400 ms settle past the step's longest delay leaves
//     none of the other five reads gone out;
//   * the lines: the plan's 503 detail reads "Couldn't load the
//     buffers: The plan service is unavailable."; the zones' 503
//     detail reads "Couldn't load the buffers: The zone service is
//     unavailable."; both 503s read the plan's line whether the
//     zones answer 300 ms after the plan or the plan 300 ms after
//     the zones; a 500 whose body is the plain text "Internal Server
//     Error" reads "Couldn't load the buffers: Request failed
//     (500)."; a 200 the view cannot use reads "Couldn't load the
//     buffers.";
//   * the read: both working — the main table
//     ([data-testid="buffers-table"]) shows its two rows and the
//     alert is gone;
//   * a second pass in the same test after a full reload, signed in
//     as a NON-ADMIN (role "user") through bootAs with the spec's
//     one /api/** mock: the admin-only controls (the Add buffer form
//     and the Remove buttons) are absent while the page still
//     renders;
//   * the page raised no error, in either pass.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2091 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass drives the failed list through six failed pairs
// of answers and one good one, with settles between the clicks; give
// slow CI runners room without weakening the assertions.
test.setTimeout(90000);

// The failed list's lines: Shared.loadErrorText's "Couldn't load"
// line for "the buffers", the failed read's message joined where
// there is one and the full stop added only when the line does not
// end with one — the plan's 503 detail, the zones' 503 detail, the
// 500's status line and the message-less line for the unusable 200
// body, in the test's order.
const LINE_PLAN_503 =
  'Couldn\u2019t load the buffers: The plan service is unavailable.';
const LINE_ZONES_503 =
  'Couldn\u2019t load the buffers: The zone service is unavailable.';
const LINE_500 = 'Couldn\u2019t load the buffers: Request failed (500).';
const LINE_UNUSABLE = 'Couldn\u2019t load the buffers.';

// One buffered item-site's working answer: the buffer zones and the
// plan's row for it.
function workingRow(itemCode, siteCode) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    status: 'ok',
    red: 125,
    yellow: 200,
    green: 300,
    top_of_red: 125,
    top_of_yellow: 325,
    top_of_green: 625,
    net_flow: 100,
    planning_zone: 'red',
    order_signal: false,
    suggested_order_units: 0,
    on_hand: 300,
    on_hand_status: 'ok',
    planning_priority_pct: 16.0,
  };
}

// The working plan: the two buffered item-sites, ITEM-A at WHOLESALE
// and ITEM-B at WH.
function workingPlan() {
  return {
    as_of: '2026-10-29',
    rows: [workingRow('ITEM-A', 'WHOLESALE'), workingRow('ITEM-B', 'WH')],
    summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 },
  };
}

// The working zones: the two buffered item-sites, both "ok".
function workingZones() {
  return {
    as_of: '2026-10-29',
    rows: [workingRow('ITEM-A', 'WHOLESALE'), workingRow('ITEM-B', 'WH')],
  };
}

// Every /api/* call the one handler answers: the counted reads as the
// test names them — the plan and the zones the answers the test sets
// (a JSON body or the plain text body of the 500), each after the
// delay the test sets, the other five their 404 — and 404 {"detail":
// "Not Found"} for the rest. Registered before bootAs, whose auth
// routes answer the two /api/auth paths before it.
async function mockApi(page, api) {
  const answer = async (route, chosen) => {
    if (chosen.delay) {
      await new Promise((resolve) => setTimeout(resolve, chosen.delay));
    }
    if (typeof chosen.body === 'string') {
      return route.fulfill({
        status: chosen.status,
        contentType: 'text/plain',
        body: chosen.body,
      });
    }
    return route.fulfill({ status: chosen.status, json: chosen.json });
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/plan') {
      api.counts.plan += 1;
      return answer(route, api.plan);
    }
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/zones') {
      api.counts.zones += 1;
      return answer(route, api.zones);
    }
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/candidates') {
      api.counts.candidates += 1;
    } else if (request.method() === 'GET' && url.pathname === '/api/ddmrp/adjustments') {
      api.counts.adjustments += 1;
    } else if (
      request.method() === 'GET' &&
      url.pathname === '/api/ddmrp/adjustments/proposals'
    ) {
      api.counts.proposals += 1;
    } else if (request.method() === 'GET' && url.pathname === '/api/ddmrp/adjustments/record') {
      api.counts.record += 1;
    } else if (request.method() === 'GET' && url.pathname === '/api/ddmrp/performance') {
      api.counts.performance += 1;
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

test('issue2091 freeform', async ({ page }) => {
  // Every page error, in either pass: the proof ends with none.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = {
    counts: {
      plan: 0,
      zones: 0,
      candidates: 0,
      adjustments: 0,
      proposals: 0,
      record: 0,
      performance: 0,
    },
    // The plan's first answer: the unavailable service; the zones'
    // first answer: the working list.
    plan: { status: 503, json: { detail: 'The plan service is unavailable.' } },
    zones: { status: 200, json: workingZones() },
  };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/buffers', 'admin');

  const alert = page.locator('[data-testid="buffers-error"]');
  const line = alert.locator('.bf-error-msg');
  const retry = alert.locator('[data-testid="buffers-retry"]');
  const table = page.locator('[data-testid="buffers-table"]');
  const rows = page.locator('[data-testid="buffers-table"] tbody tr');

  // --- the failed list: the line, its Retry, the alert --------------
  // The first load: the plan answers its 503, the zones their
  // working list; the plan's failure carries the line.
  await expect.poll(() => api.counts.plan).toBe(1);
  await expect.poll(() => api.counts.zones).toBe(1);
  await expect(alert).toBeVisible();
  await expect(alert).toHaveAttribute('role', 'alert');
  expect(await line.textContent()).toBe(LINE_PLAN_503);
  // The Retry, inside the alert: "Retry", type="button",
  // btn-secondary.
  await expect(retry).toHaveCount(1);
  await expect(retry).toHaveText('Retry');
  await expect(retry).toHaveAttribute('type', 'button');
  expect(await retry.getAttribute('class')).toContain('btn-secondary');
  // The failed load never draws the table.
  await expect(table).toHaveCount(0);
  // The panels' five reads each went out once on activation, each
  // answered its 404.
  const otherReads = ['candidates', 'adjustments', 'proposals', 'record', 'performance'];
  for (const name of otherReads) {
    await expect.poll(() => api.counts[name]).toBe(1);
  }

  // retryOnce: the caller set the two answers (with their delays);
  // click the alert's Retry, wait until the plan and the zones have
  // each been read once more, and after a 400 ms settle past the
  // step's longest delay check none of the other five reads has gone
  // out; the line then reads exactly.
  async function retryOnce(expectedLine, longestDelay) {
    const before = Object.assign({}, api.counts);
    await retry.click();
    await expect.poll(() => api.counts.plan).toBe(before.plan + 1);
    await expect.poll(() => api.counts.zones).toBe(before.zones + 1);
    await page.waitForTimeout(400 + longestDelay);
    for (const name of otherReads) {
      expect(api.counts[name], name + ' after the retry').toBe(before[name]);
    }
    expect(await line.textContent()).toBe(expectedLine);
  }

  // --- the zones' failure: the plan works, the zones answer 503 -----
  api.plan = { status: 200, json: workingPlan() };
  api.zones = { status: 503, json: { detail: 'The zone service is unavailable.' } };
  await retryOnce(LINE_ZONES_503, 0);

  // --- both fail: the zones 300 ms after the plan -------------------
  api.plan = { status: 503, json: { detail: 'The plan service is unavailable.' } };
  api.zones = { status: 503, json: { detail: 'The zone service is unavailable.' }, delay: 300 };
  await retryOnce(LINE_PLAN_503, 300);

  // --- both fail: the plan 300 ms after the zones -------------------
  api.plan = { status: 503, json: { detail: 'The plan service is unavailable.' }, delay: 300 };
  api.zones = { status: 503, json: { detail: 'The zone service is unavailable.' } };
  await retryOnce(LINE_PLAN_503, 300);

  // --- a 500, the plain text body: the status' line ------------------
  api.plan = { status: 500, body: 'Internal Server Error' };
  api.zones = { status: 200, json: workingZones() };
  await retryOnce(LINE_500, 0);

  // --- a 200 the view cannot use: the line without a message ---------
  api.plan = { status: 200, json: { as_of: '2026-10-29', rows: 'none' } };
  api.zones = { status: 503, json: { detail: 'The zone service is unavailable.' } };
  await retryOnce(LINE_UNUSABLE, 0);

  // --- both work: the table's two rows, the alert gone ---------------
  api.plan = { status: 200, json: workingPlan() };
  api.zones = { status: 200, json: workingZones() };
  const beforeGood = Object.assign({}, api.counts);
  await retry.click();
  await expect.poll(() => api.counts.plan).toBe(beforeGood.plan + 1);
  await expect.poll(() => api.counts.zones).toBe(beforeGood.zones + 1);
  await page.waitForTimeout(400);
  for (const name of otherReads) {
    expect(api.counts[name], name + ' after the retry').toBe(beforeGood[name]);
  }
  // The table shows the two buffered item-sites, and the alert is
  // gone.
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).locator('.bf-pair')).toHaveText('ITEM-A / WHOLESALE');
  await expect(rows.nth(1).locator('.bf-pair')).toHaveText('ITEM-B / WH');
  await expect(alert).toHaveCount(0);

  // --- the non-admin pass: a full reload, signed in as role "user" ----
  // The admin pass's session is a different user's: clear the storage
  // and leave the document, so the reload boots the sign-in card
  // fresh, and boot as the user with the spec's one /api/** mock.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('about:blank');
  await bootAs(page, '/#/buffers', 'user');

  // The page still renders: the table shows the two buffered
  // item-sites the working answers still carry, and the alert is
  // absent.
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(alert).toHaveCount(0);
  // The admin-only controls are absent: no Add buffer form, no
  // Remove buttons.
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);

  // The page raised no error, in either pass.
  expect(pageErrors).toEqual([]);
});
