// Proving spec for AIERP issue #1960 — the contract the proving
// specs' mock answers must keep (app/tests/contract.js): a CommonJS
// module that talks to no server, reads and parses
// backend/openapi.json once, the first time it needs it, and checks
// each mock answer against the operation of the request.
// operationFor(method, pathname) finds the first path of the
// description, in the file's order, that has an operation for the
// method (in any case) whose template matches the pathname;
// problemsWith(method, pathname, answer) gives one line per way the
// answer does not fit, [] when it fits; and fulfill(route, answer),
// for a page.route handler, answers a fitting answer with the very
// object it was given and, when it does not fit, throws an Error
// before it answers, so the page never sees the answer.
//
// The freeform test checks the module against the Buffers screen's
// (app/js/buffers.js) own answers — the plan, the zones, the
// candidates, the adjustments and the adjustments' proposals and
// record, every other request a 404: each answer fits, the named
// miscalibrated answers give exactly their named lines, the named
// pathnames find their named templates, and a stand-in route is
// answered with the very object it is given, or the throw's message
// carries its first line, the first 20 problems and how many are
// left. It then routes the real Buffers screen's **/api/** through
// fulfill, signs in as an admin through bootAs on #/buffers at
// 1440x900, and reads the screen's two empty states, the four GETs
// the page asked for, and no page error.
//
// The second test is marked test.fail(), so it passes only when its
// body fails: the plan's answer lacks three fields of the summary,
// so the throw inside the route's handler fails the test. With a
// fulfill that answered instead, the body would pass, and so the
// suite.
//
// The tests are TOP-LEVEL and their titles are the full proof names
// ("issue1960 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');
const { operationFor, problemsWith, fulfill } = require('./contract');

const AS_OF = '2026-12-08';
const record = { saved: 0, with_proposal: 0, taken: 0, below: 0, above: 0 };
const adjustment = {
  id: 'adj-1',
  item_code: 'E2E-A',
  site_code: 'MAIN',
  start_on: '2026-12-08',
  end_on: '2027-01-07',
  factor: 1.5,
  note: null,
  created_by: 'u1',
  created_by_name: null,
  created_at: '2026-12-08T10:00:00Z',
};
const snapshot = {
  as_of: AS_OF,
  origin: 'live',
  item_sites: 3,
  rows: 36,
  created_at: '2026-12-08T02:00:00.123456+00:00',
};
const notFound = { status: 404, json: { detail: 'Not Found' } };

// without: the object without one key.
function without(object, key) {
  const copy = Object.assign({}, object);
  delete copy[key];
  return copy;
}

// The Buffers screen's answers, each {json: ...} for a GET of its
// path; any other request gets not found.
const BUFFERS_ANSWERS = {
  '/api/ddmrp/plan': {
    json: { as_of: AS_OF, rows: [], summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 } },
  },
  '/api/ddmrp/zones': { json: { as_of: AS_OF, rows: [] } },
  '/api/ddmrp/candidates': { json: { as_of: AS_OF, rows: [] } },
  '/api/ddmrp/adjustments': { json: [] },
  '/api/ddmrp/adjustments/proposals': {
    json: { as_of: AS_OF, threshold: 0.2, periods: 3, proposals: [] },
  },
  '/api/ddmrp/adjustments/record': { json: record },
  '/api/ddmrp/performance': { json: { from: null, to: null, rows: [] } },
};

function buffersAnswer(method, pathname) {
  if (method === 'GET' && Object.prototype.hasOwnProperty.call(BUFFERS_ANSWERS, pathname)) {
    return BUFFERS_ANSWERS[pathname];
  }
  return notFound;
}

test('issue1960 freeform', async ({ page }) => {
  // -- problemsWith: each of these answers fits ----------------------
  const fitting = [
    ['GET', '/api/ddmrp/adjustments/record', { json: record }],
    ['GET', '/api/ddmrp/adjustments', { json: [adjustment] }],
    ['GET', '/api/forecast/snapshots', { json: [snapshot] }],
    ['DELETE', '/api/ddmrp/adjustments/adj-1', { status: 204 }],
    ['GET', '/api/no-such-path', notFound],
    [
      'GET',
      '/api/sop/review',
      { status: 503, json: { detail: 'The database is busy; try again shortly.' } },
    ],
    [
      'POST',
      '/api/ddmrp/adjustments',
      {
        status: 422,
        json: {
          detail: [
            {
              loc: ['body', 'factor'],
              msg: 'Input should be greater than 0',
              type: 'greater_than',
            },
          ],
        },
      },
    ],
    ['POST', '/api/ddmrp/adjustments', { status: 422, json: { detail: 'factor must be above 0' } }],
    // the ctx of a validation error is an object whose schema lists
    // neither properties nor additionalProperties: its unlisted keys
    // are allowed, so the answer fits
    [
      'POST',
      '/api/ddmrp/adjustments',
      {
        status: 422,
        json: {
          detail: [
            {
              loc: ['body', 'factor'],
              msg: 'Input should be greater than 0',
              type: 'greater_than',
              ctx: { reason: 'factor must be above 0', extra: 3 },
            },
          ],
        },
      },
    ],
    // the health answer is an object whose schema lists no properties
    // and allows additional ones: any keys fit
    ['GET', '/api/health', { json: { status: 'ok', anything: 'goes', else: [1, 2] } }],
    [
      'GET',
      '/api/drift/export.csv',
      { body: 'item_code,site_code\n', headers: { 'content-type': 'text/csv' } },
    ],
  ];
  for (const [method, pathname, answer] of fitting) {
    expect(problemsWith(method, pathname, answer), method + ' ' + pathname).toEqual([]);
  }

  // -- problemsWith: exactly these lines, no more ---------------------
  const mismatching = [
    [
      'the record, its saved set to 1.5',
      'GET',
      '/api/ddmrp/adjustments/record',
      { json: Object.assign({}, record, { saved: 1.5 }) },
      ['saved: 1.5 is not a whole number'],
    ],
    [
      'the record and a total of 0',
      'GET',
      '/api/ddmrp/adjustments/record',
      { json: Object.assign({}, record, { total: 0 }) },
      ['total: not in DdmrpAdjustmentRecord'],
    ],
    [
      'the record without above',
      'GET',
      '/api/ddmrp/adjustments/record',
      { json: without(record, 'above') },
      ['above: missing (DdmrpAdjustmentRecord requires it)'],
    ],
    [
      'the plan, its summary without low',
      'GET',
      '/api/ddmrp/plan',
      {
        json: {
          as_of: AS_OF,
          rows: [],
          summary: { signals: 0, stocked_out: 0, critical: 0 },
        },
      },
      ['summary.low: missing (DdmrpPlanSummary requires it)'],
    ],
    [
      'the adjustment, its start_on 2026/12/08, its note 5 and its created_at without the T',
      'GET',
      '/api/ddmrp/adjustments',
      {
        json: [
          Object.assign({}, adjustment, {
            start_on: '2026/12/08',
            note: 5,
            created_at: '2026-12-08 10:00:00',
          }),
        ],
      },
      [
        '[0].start_on: "2026/12/08" is not a date (YYYY-MM-DD)',
        '[0].note: 5 is not a string or null',
        '[0].created_at: "2026-12-08 10:00:00" is not a date-time (YYYY-MM-DDTHH:MM:SS)',
      ],
    ],
    [
      'the adjustment, its end_on 2026-02-30',
      'GET',
      '/api/ddmrp/adjustments',
      { json: [Object.assign({}, adjustment, { end_on: '2026-02-30' })] },
      ['[0].end_on: "2026-02-30" is not a date (YYYY-MM-DD)'],
    ],
    [
      'the performance, its from 2026/12/01',
      'GET',
      '/api/ddmrp/performance',
      { json: { from: '2026/12/01', to: null, rows: [] } },
      ['from: "2026/12/01" is not a date (YYYY-MM-DD)'],
    ],
    [
      'the snapshot, its origin nightly',
      'GET',
      '/api/forecast/snapshots',
      { json: [Object.assign({}, snapshot, { origin: 'nightly' })] },
      ['[0].origin: "nightly" is not one of "live", "backfill"'],
    ],
    [
      'the delete, status 204 and json {}',
      'DELETE',
      '/api/ddmrp/adjustments/adj-1',
      { status: 204, json: {} },
      ['a 204 answer of DELETE /api/ddmrp/adjustments/{adjustment_id} has no body'],
    ],
    [
      'the sign-off post, status 200 and json {}',
      'POST',
      '/api/sop/signoffs',
      { status: 200, json: {} },
      ['POST /api/sop/signoffs answers 201, 422 in the API, not 200'],
    ],
    [
      'the unknown path, json {}',
      'GET',
      '/api/no-such-path',
      { json: {} },
      [
        'GET /api/no-such-path is not in the API: only an error answer, {"detail": ...}, fits it',
      ],
    ],
    [
      'the review, status 500 and the error body with a second key',
      'GET',
      '/api/sop/review',
      { status: 500, json: { detail: 'boom', code: 7 } },
      ['an error answer of the API is {"detail": ...}, not {"detail":"boom","code":7}'],
    ],
    [
      'the review, status 500 and no json',
      'GET',
      '/api/sop/review',
      { status: 500 },
      ['an error answer of the API is {"detail": ...}; the mock has no json'],
    ],
    [
      'the adjustment post, status 422 and a json the envelope does not fit',
      'POST',
      '/api/ddmrp/adjustments',
      { status: 422, json: { message: 'factor must be above 0' } },
      [
        'a 422 answer is {"detail": ...} or fits HTTPValidationError',
        'message: not in HTTPValidationError',
      ],
    ],
  ];
  for (const [label, method, pathname, answer, lines] of mismatching) {
    expect(problemsWith(method, pathname, answer), label).toEqual(lines);
  }

  // -- operationFor finds these templates ------------------------------
  const templates = [
    ['GET', '/api/sop/signoffs/proposals', '/api/sop/signoffs/proposals'],
    ['GET', '/api/sop/signoffs/7', '/api/sop/signoffs/{signoff_id}'],
    ['GET', '/api/ddmrp/adjustments/record', '/api/ddmrp/adjustments/record'],
    ['DELETE', '/api/ddmrp/adjustments/record', '/api/ddmrp/adjustments/{adjustment_id}'],
    ['PATCH', '/api/ddmrp/plan', null],
    ['DELETE', '/api/ddmrp/adjustments/', null],
  ];
  for (const [method, pathname, template] of templates) {
    const found = operationFor(method, pathname);
    if (template === null) {
      expect(found, method + ' ' + pathname).toBeNull();
      continue;
    }
    expect(found, method + ' ' + pathname).not.toBeNull();
    expect(found.template).toBe(template);
    expect(found.operation).toBeTruthy();
  }

  // -- fulfill with a stand-in route ------------------------------------
  // The stand-in's request has the method and URL given, and its
  // fulfill records each answer it is given.
  const given = [];
  const standIn = { method: 'GET', url: '' };
  const route = {
    request: () => ({
      method: () => standIn.method,
      url: () => standIn.url,
    }),
    fulfill: (answer) => {
      given.push(answer);
      return 'answered';
    },
  };

  standIn.url = 'http://127.0.0.1:8080/api/ddmrp/adjustments/record?as_of=2026-12-08';
  const recordAnswer = { json: record };
  fulfill(route, recordAnswer);
  expect(given).toHaveLength(1);
  expect(given[0]).toBe(recordAnswer);

  standIn.url = 'http://127.0.0.1:8080/api/ddmrp/adjustments/record';
  let thrown = null;
  try {
    fulfill(route, { json: Object.assign({}, record, { total: 0 }) });
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  expect(thrown.message).toBe(
    'The mock of GET /api/ddmrp/adjustments/record does not fit backend/openapi.json:\n' +
      ' - total: not in DdmrpAdjustmentRecord',
  );

  standIn.url = 'http://127.0.0.1:8080/api/ddmrp/adjustments';
  const many = [];
  for (let i = 0; i < 23; i += 1) {
    many.push(Object.assign({}, adjustment, { id: 'adj-' + i, extra: i }));
  }
  thrown = null;
  try {
    fulfill(route, { json: many });
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(Error);
  const messageLines = [
    'The mock of GET /api/ddmrp/adjustments does not fit backend/openapi.json:',
  ];
  for (let i = 0; i < 20; i += 1) {
    messageLines.push(' - [' + i + '].extra: not in DdmrpAdjustment');
  }
  messageLines.push(' - and 3 more');
  expect(thrown.message).toBe(messageLines.join('\n'));
  // neither answer that did not fit was ever answered
  expect(given).toHaveLength(1);

  // -- the Buffers screen -----------------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const asked = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) {
      asked.push(request.method() + ' ' + url.pathname);
    }
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    return fulfill(route, buffersAnswer(request.method(), url.pathname));
  });
  await bootAs(page, '/#/buffers', 'admin');

  await expect(page.locator('[data-testid="buffers-empty"]')).toHaveText(
    'No buffers yet. An admin chooses which item-sites to buffer.',
  );
  await expect(page.locator('[data-testid="buffers-adjustments-empty"]')).toHaveText(
    'No planned adjustments.',
  );
  for (const call of [
    'GET /api/ddmrp/plan',
    'GET /api/ddmrp/zones',
    'GET /api/ddmrp/candidates',
    'GET /api/ddmrp/adjustments',
  ]) {
    expect(asked, call + ' was asked').toContain(call);
  }
  expect(pageErrors).toEqual([]);
});

// Marked test.fail(), so it passes only when its body fails: the
// plan answer lacks three fields of the summary, so the throw
// inside the route handler must fail it.
test.fail('issue1960 a mock that does not fit fails the spec', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const answer =
      request.method() === 'GET' && url.pathname === '/api/ddmrp/plan'
        ? { json: { as_of: AS_OF, rows: [], summary: { signals: 0 } } }
        : buffersAnswer(request.method(), url.pathname);
    return fulfill(route, answer);
  });
  await bootAs(page, '/#/buffers', 'admin');
  await page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/ddmrp/plan',
  );
  await expect(page.locator('#view-buffers')).toBeVisible();
});
