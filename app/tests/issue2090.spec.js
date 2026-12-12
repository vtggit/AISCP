// Proving spec for AIERP issue #2090 — the service-curve card's
// failed-read note and its Retry on the Settings view (#/settings,
// app/js/settings-curve.js).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs: the reads the test counts answer as listed, and every
// other call answers 404 {"detail": "Not Found"}. The counted reads:
// GET /api/settings, GET /api/erp-mappings and GET
// /api/purchase-budgets answer 200 []; GET
// /api/recommendations/intermittent-impact and GET
// /api/service-levels/reached answer 404 {"detail": "Not Found"};
// GET /api/service-levels/curve answers what the test sets, starting
// with 503 {"detail": "The service level service is
// unavailable."}. Signed in as an admin through bootAs from
// app/tests/session.js on #/settings at 1440x900, proves:
//   * the failed card: the note's .service-curve-error-msg reads the
//     "Couldn't load the service levels" line Shared.loadErrorText
//     writes from the failure, exactly; inside the note, the Retry
//     ([data-testid="service-curve-retry"]) reads "Retry" with
//     type="button" and the class btn-secondary; the note is a p
//     with the class service-curve-error and no role attribute,
//     #settings-root holds no [role="alert"], and no
//     [data-testid="service-curve-class"] shows;
//   * the Retry: each step sets the curve's next answer and clicks
//     the button; once the curve has been read once more, a 400 ms
//     settle leaves none of the other five reads gone out;
//   * the lines: the 503's JSON detail reads "Couldn't load the
//     service levels: The service level service is unavailable."; a
//     500 whose body is the plain text "Internal Server Error" reads
//     "Couldn't load the service levels: Request failed (500)."; a
//     200 whose body fails isCurvePayload reads "Couldn't load the
//     service levels.";
//   * the read: a 200 curve — by_class false, a holding rate of
//     0.25, class A with three item-sites and three points, class B
//     with none and class C with one item-site and three points —
//     shows its three class blocks, the mode line
//     ([data-testid="service-curve-mode"]) reads "One service level
//     for every class.", and the note is gone;
//   * a second pass in the same test after a full reload, signed in
//     as a NON-ADMIN (role "user") through bootAs with the spec's
//     one /api/** mock: the admin-only controls (the mappings and
//     budgets add forms) are absent while the page still renders,
//     the curve card among the cards;
//   * the page raised no error, in either pass.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2090 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass drives the note through three failed answers and
// a good one, with settles between the clicks; give slow CI runners
// room without weakening the assertions.
test.setTimeout(90000);

const MODE_SINGLE = 'One service level for every class.';
const RATE_LINE = 'Holding cost at 25% of unit cost a year.';
const MIDDLE_DOT = '\u00B7';

// The note's lines: Shared.loadErrorText's "Couldn't load" line for
// "the service levels", the failure's message joined where there is
// one and the full stop added only when the line does not end with
// one — the 503's detail, the 500's status line and the message-less
// line for the unusable 200 body, in the test's order.
const LINE_503 =
  'Couldn\u2019t load the service levels: The service level service is unavailable.';
const LINE_500 = 'Couldn\u2019t load the service levels: Request failed (500).';
const LINE_MALFORMED = 'Couldn\u2019t load the service levels.';

// One point of the 200 curve: the level inside (0, 1), the safety
// stock whole units, the value and the yearly holding cost dollars,
// the delta to the previous point's holding cost (null on the first
// point) and the current flag.
function curvePoint(level, units, value, holding, delta, current) {
  return {
    level,
    safety_stock_units: units,
    safety_stock_value: value,
    holding_cost: holding,
    holding_cost_delta: delta,
    current,
  };
}

// The 200 curve the last retry answers with: by_class false, the
// holding rate 0.25, class A with three item-sites at its current
// level 0.95 and three points, class B with none and class C with one
// item-site and three points.
const CURVE_BODY = {
  as_of: '2026-11-08',
  by_class: false,
  holding_rate: 0.25,
  classes: [
    {
      abc_class: 'A',
      item_sites: 3,
      current_level: 0.95,
      points: [
        curvePoint(0.9, 1282, 12815.52, 3203.88, null, false),
        curvePoint(0.95, 1645, 16448.54, 4112.13, 908.25, true),
        curvePoint(0.995, 2576, 25758.29, 6439.57, 2327.44, false),
      ],
    },
    { abc_class: 'B', item_sites: 0, current_level: 0.95, points: [] },
    {
      abc_class: 'C',
      item_sites: 1,
      current_level: 0.95,
      points: [
        curvePoint(0.9, 87, 902.1, 225.53, null, false),
        curvePoint(0.95, 111, 1148.35, 287.09, 61.56, true),
        curvePoint(0.995, 174, 1784.02, 446.01, 158.92, false),
      ],
    },
  ],
};

// Every /api/* call the one handler answers: the counted reads as the
// test names them, the curve the answer the test sets (a JSON body or
// the plain text body of the 500), and 404 {"detail": "Not Found"}
// for the rest. Registered before bootAs, whose auth routes answer
// the two /api/auth paths before it.
async function mockApi(page, api) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/settings') {
      api.counts.settings += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/erp-mappings') {
      api.counts.mappings += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/purchase-budgets') {
      api.counts.budgets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (
      request.method() === 'GET' &&
      url.pathname === '/api/recommendations/intermittent-impact'
    ) {
      api.counts.impact += 1;
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (request.method() === 'GET' && url.pathname === '/api/service-levels/reached') {
      api.counts.reached += 1;
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (request.method() === 'GET' && url.pathname === '/api/service-levels/curve') {
      api.counts.curve += 1;
      const answer = api.curve;
      if (typeof answer.body === 'string') {
        return route.fulfill({
          status: answer.status,
          contentType: 'text/plain',
          body: answer.body,
        });
      }
      return route.fulfill({ status: answer.status, json: answer.json });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

test('issue2090 freeform', async ({ page }) => {
  // Every page error, in either pass: the proof ends with none.
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = {
    counts: {
      settings: 0,
      mappings: 0,
      budgets: 0,
      impact: 0,
      reached: 0,
      curve: 0,
    },
    // The curve's first answer: the unavailable service.
    curve: { status: 503, json: { detail: 'The service level service is unavailable.' } },
  };

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, api);
  await bootAs(page, '/#/settings', 'admin');

  const note = page.locator('[data-testid="service-curve-error"]');
  const retry = note.locator('[data-testid="service-curve-retry"]');

  // --- the failed card: the note's line, its Retry, no alert --------
  // The curve's first read, answered 503, lands in the note.
  await expect.poll(() => api.counts.curve).toBe(1);
  await expect(note).toBeVisible();
  // The note: a p with the class service-curve-error and no role,
  // holding, in order, the line's span, a space and the Retry.
  const noteStructure = await note.evaluate((noteEl) => ({
    tag: noteEl.tagName.toLowerCase(),
    classes: noteEl.className,
    role: noteEl.getAttribute('role'),
    children: Array.from(noteEl.childNodes).map((node) =>
      node.nodeType === 3 ? node.textContent : node.tagName.toLowerCase(),
    ),
  }));
  expect(noteStructure).toEqual({
    tag: 'p',
    classes: 'service-curve-error',
    role: null,
    children: ['span', ' ', 'button'],
  });
  // The line the 503's detail gave it, exactly.
  expect(await note.locator('.service-curve-error-msg').textContent()).toBe(LINE_503);
  // The Retry, inside the note: "Retry", type="button", btn-secondary.
  await expect(retry).toHaveCount(1);
  await expect(retry).toHaveText('Retry');
  await expect(retry).toHaveAttribute('type', 'button');
  expect(await retry.getAttribute('class')).toContain('btn-secondary');
  // #settings-root holds no [role="alert"], and no class block shows.
  await expect(page.locator('#settings-root [role="alert"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="service-curve-class"]')).toHaveCount(0);

  // retryOnce: the caller set the curve's next answer; click the
  // note's Retry, wait until the curve has been read once more, and
  // after a 400 ms settle check none of the other five reads has gone
  // out; the note then reads the line exactly.
  const otherReads = ['settings', 'mappings', 'budgets', 'impact', 'reached'];
  async function retryOnce(line) {
    const before = Object.assign({}, api.counts);
    await retry.click();
    await expect.poll(() => api.counts.curve).toBe(before.curve + 1);
    await page.waitForTimeout(400);
    for (const name of otherReads) {
      expect(api.counts[name], name + ' after the retry').toBe(before[name]);
    }
    expect(await note.locator('.service-curve-error-msg').textContent()).toBe(line);
  }

  // --- a 500, the plain text body: the status' line ------------------
  api.curve = { status: 500, body: 'Internal Server Error' };
  await retryOnce(LINE_500);

  // --- a 200 the card cannot use: the line without a message ---------
  api.curve = { status: 200, json: { as_of: '2026-11-08', classes: 'none' } };
  await retryOnce(LINE_MALFORMED);

  // --- a 200 curve: the card's classes, the note gone -----------------
  api.curve = { status: 200, json: CURVE_BODY };
  const beforeGood = Object.assign({}, api.counts);
  await retry.click();
  await expect.poll(() => api.counts.curve).toBe(beforeGood.curve + 1);
  await page.waitForTimeout(400);
  for (const name of otherReads) {
    expect(api.counts[name], name + ' after the retry').toBe(beforeGood[name]);
  }
  // The note is gone, and the card shows its classes.
  await expect(note).toHaveCount(0);
  await expect(page.locator('[data-testid="service-curve-mode"]')).toHaveText(MODE_SINGLE);
  await expect(page.locator('[data-testid="service-curve-rate"]')).toHaveText(RATE_LINE);
  const classBlocks = page.locator('[data-testid="service-curve-class"]');
  await expect(classBlocks).toHaveCount(3);
  // Class A: three item-sites, three points; class B: none; class C:
  // one item-site, three points.
  await expect(classBlocks.nth(0).locator('.service-curve-class-title')).toHaveText(
    'Class A ' + MIDDLE_DOT + ' 3 item-sites ' + MIDDLE_DOT + ' now 95%',
  );
  expect(await classBlocks.nth(0).locator('[data-testid="service-curve-point"]').count()).toBe(3);
  await expect(classBlocks.nth(1).locator('.service-curve-class-title')).toHaveText(
    'Class B ' + MIDDLE_DOT + ' 0 item-sites ' + MIDDLE_DOT + ' now 95%',
  );
  expect(await classBlocks.nth(1).locator('[data-testid="service-curve-point"]').count()).toBe(0);
  await expect(classBlocks.nth(1).locator('[data-testid="service-curve-empty"]')).toHaveCount(1);
  await expect(classBlocks.nth(2).locator('.service-curve-class-title')).toHaveText(
    'Class C ' + MIDDLE_DOT + ' 1 item-sites ' + MIDDLE_DOT + ' now 95%',
  );
  expect(await classBlocks.nth(2).locator('[data-testid="service-curve-point"]').count()).toBe(3);

  // --- the non-admin pass: a full reload, signed in as role "user" ----
  // The admin pass's session is a different user's: clear the storage
  // and leave the document, so the reload boots the sign-in card
  // fresh, and boot as the user with the spec's one /api/** mock.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('about:blank');
  await bootAs(page, '/#/settings', 'user');

  // The page still renders: the settings root and the read-only
  // cards, the curve card with its classes — the curve still answers
  // the 200 the admin pass left set.
  await expect(page.locator('#settings-root')).toBeVisible();
  await expect(page.locator('[data-testid="service-curve"]')).toBeVisible();
  await expect(page.locator('[data-testid="service-curve-mode"]')).toHaveText(MODE_SINGLE);
  await expect(page.locator('[data-testid="service-curve-class"]')).toHaveCount(3);
  // The admin-only controls are absent: no add forms on the mappings
  // and budgets cards.
  await expect(page.locator('[data-testid="erp-mapping-form"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="purchase-budget-form"]')).toHaveCount(0);

  // The page raised no error, in either pass.
  expect(pageErrors).toEqual([]);
});
