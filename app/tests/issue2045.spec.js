// Proving spec for AIERP issue #2045 — the HTTP layer's error
// message for a failed answer: a string detail into error.message as
// it is, any other detail as one line of text — a validation list as
// <field>: <message> entries (the field the last loc string beyond
// the request scopes body, query, path, header and cookie, a leading
// pydantic "Value error, " dropped, the entries joined with "; "),
// an object's message, anything else as its JSON — and "Request
// failed (<status>)." where there is no detail or the text gives
// nothing (app/js/api.js).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): the Buffers
// view's reads, answered as in app/tests/issue1925.spec.js — the
// plan, the zones, the suggested buffers, the one stored adjustment
// (id 1, all buffers, 2026-11-01 to 2026-11-30, factor 1.5), the
// proposals, the record and the performance; the eight probe paths
// GET /api/probe/1 to /api/probe/8, answering in turn the 404 string
// detail, the 422 factor entry, the 422 two-entry list, the 422
// lines entry, the 409 overlap object, the 409 code object, the 422
// message-less list and the 500 empty body; and POST
// /api/ddmrp/adjustments, answering the 422 factor entry the first
// time and the 409 overlap object after that. Everything else
// answers 404. Three probe paths of their own — /api/probe/false,
// /api/probe/zero and /api/probe/empty — are registered after
// bootAs, answering 422 with a falsy detail, false, 0 and the empty
// string, so they win over the catch-all (Playwright answers the
// last-registered match first). The sign-in goes through bootAs in
// app/tests/session.js, as an admin on #/buffers at 1440x900, and
// every page error is recorded.
//
// Proves:
//   * the eight probes, through window.Api.request in the page,
//     reject with the eight messages in order: "item site not
//     found", "factor: Input should be greater than 0", "start_on:
//     Field required; end_on must be on or after start_on", "lines:
//     Input should be a valid dictionary", the overlap message,
//     '{"code":"x","extra":1}', '[{"loc":["body"]}]' and "Request
//     failed (500).";
//   * the falsy details, through window.Api.request in the page:
//     false and 0 each read their JSON, "false" and "0", and the
//     empty string reads "Request failed (422).";
//   * in the Plan adjustment form, start 2026-11-20, end 2026-12-10
//     and factor 1.4 submitted, the error line reads "factor: Input
//     should be greater than 0"; submitted again, it reads the
//     overlap message;
//   * the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2045 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The plan's two buffers, in the answer's order: ITEM-A at
// WHOLESALE in the red zone, its adjustment factor 1 (no badge), and
// ITEM-B at WH over the top of green, its adjustment factor 1.5.
const PLAN_ROWS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    red: 10,
    yellow: 20,
    green: 30,
    top_of_red: 10,
    top_of_yellow: 30,
    top_of_green: 60,
    net_flow: 5,
    planning_zone: 'red',
    order_signal: false,
    suggested_order_units: null,
    on_hand: 4,
    on_hand_status: 'low',
    planning_priority_pct: 8.3,
    adjustment_factor: 1,
  },
  {
    item_code: 'ITEM-B',
    site_code: 'WH',
    red: 5,
    yellow: 10,
    green: 15,
    top_of_red: 5,
    top_of_yellow: 15,
    top_of_green: 30,
    net_flow: 35,
    planning_zone: 'over',
    order_signal: false,
    suggested_order_units: null,
    on_hand: 35,
    on_hand_status: 'ok',
    planning_priority_pct: 116.7,
    adjustment_factor: 1.5,
  },
];

// The zones: the two plan buffers, both sized.
const ZONES = {
  rows: [
    {
      item_code: 'ITEM-A',
      site_code: 'WHOLESALE',
      status: 'ok',
      red: 10,
      yellow: 20,
      green: 30,
      top_of_red: 10,
      top_of_yellow: 30,
      top_of_green: 60,
    },
    {
      item_code: 'ITEM-B',
      site_code: 'WH',
      status: 'ok',
      red: 5,
      yellow: 10,
      green: 15,
      top_of_red: 5,
      top_of_yellow: 15,
      top_of_green: 30,
    },
  ],
};

// The suggested buffers: one row, CAND-X at MAIN.
const CANDIDATES = {
  rows: [
    {
      item_code: 'CAND-X',
      site_code: 'MAIN',
      abc_class: 'A',
      annual_value: 18500,
      dlt_days: 21,
      reason: 'A item with a lead time of a week or more',
    },
  ],
};

// The one stored adjustment: id 1, every buffer, a factor of 1.5
// from 2026-11-01 to 2026-11-30, with no note (the list read answers
// the rows as a bare list).
const FIRST_ADJUSTMENT = {
  id: 1,
  item_code: null,
  site_code: null,
  start_on: '2026-11-01',
  end_on: '2026-11-30',
  factor: 1.5,
  note: null,
};

// The one proposal: ITEM-A at WHOLESALE from 2026-12-01 to
// 2026-12-31, a factor of 1.2 against a forecast of 12 a day and an
// ADU of 10 a day, with no existing factor.
const PROPOSALS = [
  {
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    start_on: '2026-12-01',
    end_on: '2026-12-31',
    factor: 1.2,
    forecast_daily: 12,
    adu_base: 10,
    existing_factor: null,
  },
];

// The record: 3 saved, 2 with a proposal, 1 taken, 1 below and 0
// above.
const RECORD = { saved: 3, with_proposal: 2, taken: 1, below: 1, above: 0 };

// The one performance row: ITEM-A at WHOLESALE.
const PERFORMANCE_ROW = {
  item_code: 'ITEM-A',
  site_code: 'WHOLESALE',
  days_observed: 90,
  red_pct: 40,
  yellow_pct: 30,
  green_pct: 20,
  over_pct: 10,
  stocked_out_pct: 5.0,
};

// The factor entry: a factor outside (0, 10].
const FACTOR_ENTRY = {
  loc: ['body', 'factor'],
  msg: 'Input should be greater than 0',
  type: 'greater_than',
};

// The two-entry list: start_on missing, then the end-on value error
// with pydantic's "Value error, " prefix.
const WINDOW_ENTRIES = [
  { loc: ['body', 'start_on'], msg: 'Field required', type: 'missing' },
  {
    loc: ['body'],
    msg: 'Value error, end_on must be on or after start_on',
    type: 'value_error',
  },
];

// The lines entry: a lines item that is not a dictionary, its loc
// reaching the item by index.
const LINES_ENTRY = {
  loc: ['body', 'lines', 0],
  msg: 'Input should be a valid dictionary',
  type: 'dict_type',
};

// The overlap object: the 409 of an overlapping same-scope window,
// the stored all-buffers adjustment id 1 behind it.
const OVERLAP_DETAIL = {
  code: 'ddmrp_adjustment_overlap',
  message:
    'the window overlaps a stored adjustment of the same scope; start_on and end_on are inclusive, so a shared boundary date overlaps',
  scope: 'all_buffers',
  item_code: null,
  site_code: null,
  overlapping_id: 1,
  overlapping_start_on: '2026-11-01',
  overlapping_end_on: '2026-11-30',
};

const OVERLAP_MESSAGE = OVERLAP_DETAIL.message;

// The eight probes, GET /api/probe/1 to /api/probe/8: the answer
// (status and body) and the message the page's Api.request must
// reject with, in order.
const PROBES = [
  {
    status: 404,
    body: { detail: 'item site not found' },
    message: 'item site not found',
  },
  {
    status: 422,
    body: { detail: [FACTOR_ENTRY] },
    message: 'factor: Input should be greater than 0',
  },
  {
    status: 422,
    body: { detail: WINDOW_ENTRIES },
    message: 'start_on: Field required; end_on must be on or after start_on',
  },
  {
    status: 422,
    body: { detail: [LINES_ENTRY] },
    message: 'lines: Input should be a valid dictionary',
  },
  {
    status: 409,
    body: { detail: OVERLAP_DETAIL },
    message: OVERLAP_MESSAGE,
  },
  {
    status: 409,
    body: { detail: { code: 'x', extra: 1 } },
    message: '{"code":"x","extra":1}',
  },
  {
    status: 422,
    body: { detail: [{ loc: ['body'] }] },
    message: '[{"loc":["body"]}]',
  },
  {
    status: 500,
    body: {},
    message: 'Request failed (500).',
  },
];

// The falsy details, three probe paths of their own — /api/probe/
// false, /api/probe/zero and /api/probe/empty, answered 422 by
// routes registered after bootAs: a detail that is not null but
// falsy still goes through detailText (false and 0 read their
// JSON), and a string that is falsy reads as it did before — the
// generic no-detail message.
const FALSY_PROBES = [
  { path: '/api/probe/false', detail: false, message: 'false' },
  { path: '/api/probe/zero', detail: 0, message: '0' },
  { path: '/api/probe/empty', detail: '', message: 'Request failed (422).' },
];

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way:
// the Buffers view's reads as in issue1925, the eight probes, and
// the adjustment save — the 422 factor entry the first time, the 409
// overlap object after that. Records the save count, so the spec can
// inspect it.
async function mockApi(page) {
  const api = {
    adjustmentPosts: 0,
  };

  const deepCopy = (value) => JSON.parse(JSON.stringify(value));

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'GET') {
      if (pathname === '/api/ddmrp/plan') {
        return route.fulfill({ status: 200, json: { rows: deepCopy(PLAN_ROWS) } });
      }
      if (pathname === '/api/ddmrp/zones') {
        return route.fulfill({ status: 200, json: deepCopy(ZONES) });
      }
      if (pathname === '/api/ddmrp/candidates') {
        return route.fulfill({
          status: 200,
          json: { rows: deepCopy(CANDIDATES.rows) },
        });
      }
      if (pathname === '/api/ddmrp/adjustments') {
        return route.fulfill({
          status: 200,
          json: [deepCopy(FIRST_ADJUSTMENT)],
        });
      }
      if (pathname === '/api/ddmrp/adjustments/proposals') {
        return route.fulfill({
          status: 200,
          json: { proposals: deepCopy(PROPOSALS) },
        });
      }
      if (pathname === '/api/ddmrp/adjustments/record') {
        return route.fulfill({ status: 200, json: Object.assign({}, RECORD) });
      }
      if (pathname === '/api/ddmrp/performance') {
        return route.fulfill({
          status: 200,
          json: { rows: [deepCopy(PERFORMANCE_ROW)] },
        });
      }
      const probe = /^\/api\/probe\/([1-8])$/.exec(pathname);
      if (probe) {
        const answer = PROBES[Number(probe[1]) - 1];
        return route.fulfill({
          status: answer.status,
          json: deepCopy(answer.body),
        });
      }
    }
    if (method === 'POST' && pathname === '/api/ddmrp/adjustments') {
      api.adjustmentPosts += 1;
      const first = api.adjustmentPosts === 1;
      return route.fulfill({
        status: first ? 422 : 409,
        json: { detail: deepCopy(first ? [FACTOR_ENTRY] : OVERLAP_DETAIL) },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

// The view re-renders its root from scratch as every read lands,
// and a re-render mid-click can replace the form under the click:
// wait for quiet in the view's root (quietMs with no mutation) —
// once quiet, no read is left out the door, so no re-render can
// follow.
const domSettled = (page) =>
  page.evaluate(
    (quietMs) =>
      new Promise((resolve) => {
        const root = document.getElementById('buffers-root');
        let timer = null;
        let observer = null;
        const arm = () => {
          if (timer !== null) {
            clearTimeout(timer);
          }
          timer = setTimeout(() => {
            if (observer) {
              observer.disconnect();
            }
            resolve();
          }, quietMs);
        };
        observer = new MutationObserver(arm);
        observer.observe(root, { childList: true, subtree: true, characterData: true });
        arm();
      }),
    400,
  );

test('issue2045 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockApi(page);
  await bootAs(page, '/#/buffers', 'admin');

  // --- The eight probes, through window.Api.request in the page ------
  for (let index = 1; index <= PROBES.length; index += 1) {
    const outcome = await page.evaluate((number) => {
      return window.Api.request('/api/probe/' + number).then(
        () => ({ rejected: false }),
        (error) => ({ rejected: true, message: String(error && error.message) }),
      );
    }, index);
    expect(outcome.rejected, 'probe ' + index).toBe(true);
    expect(outcome.message, 'probe ' + index).toBe(PROBES[index - 1].message);
  }

  // --- The falsy details, through window.Api.request in the page ----
  for (const falsy of FALSY_PROBES) {
    const detail = falsy.detail;
    await page.route('**' + falsy.path, (route) =>
      route.fulfill({ status: 422, json: { detail: detail } }),
    );
    const outcome = await page.evaluate((path) => {
      return window.Api.request(path).then(
        () => ({ rejected: false }),
        (error) => ({ rejected: true, message: String(error && error.message) }),
      );
    }, falsy.path);
    expect(outcome.rejected, falsy.path).toBe(true);
    expect(outcome.message, falsy.path).toBe(falsy.message);
  }

  // --- The Plan adjustment form ---------------------------------------
  const form = page.locator('[data-testid="buffers-adjust-add"]');
  await expect(form).toBeVisible();

  // The sections render their rows as their reads land; wait for the
  // plan's rows and the sections' one row each, then for the root's
  // quiet, so the submit's click meets a settled form.
  await expect(page.locator('[data-testid="buffers-table"] tr').filter({ hasText: 'ITEM-A' })).toHaveCount(1);
  const section = page.locator('[data-testid="buffers-adjustments"]');
  await expect(
    section.locator('> ul.bf-adjust-list').first().locator('li.bf-adjust-line'),
  ).toHaveCount(1);
  await expect(section.locator('[data-testid="buffers-adjust-proposal"]')).toHaveCount(1);
  await expect(section.locator('[data-testid="buffers-adjust-record"]')).toHaveCount(1);
  await expect(
    page
      .locator('[data-testid="buffers-performance"] tr')
      .filter({ hasText: 'ITEM-A / WHOLESALE' }),
  ).toHaveCount(1);
  await domSettled(page);

  await form.locator('input[name="start_on"]').fill('2026-11-20');
  await form.locator('input[name="end_on"]').fill('2026-12-10');
  await form.locator('input[name="factor"]').fill('1.4');

  const errorLine = page.locator('[data-testid="buffers-adjust-error"]');

  const submit = form.locator('[data-testid="buffers-adjust-submit"]');

  await submit.click();
  await expect(errorLine).toHaveText('factor: Input should be greater than 0');

  await submit.click();
  await expect(errorLine).toHaveText(OVERLAP_MESSAGE);

  // The two submits went out, the first 422 and the second 409.
  expect(api.adjustmentPosts).toBe(2);

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
