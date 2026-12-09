// Proving spec for AIERP issue #2003 — the admin test the eleven
// views and cards read the who-am-I answer with:
// global.Shared.isAdmin in app/js/shared.js, bound through
// window.Shared.isAdmin(me) instead of the copies each of them
// used to carry.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own routes (session.js): the S&OP
// review answers review month 2026-11 with no sign-off and two
// months, the sign-offs, the settings and the ERP code mappings
// each answer an empty list (Settings shows its cards only after
// its own list read succeeds), the feed status answers empty, and
// everything else answers 404. After bootAs the test's own route
// answers GET /api/auth/me with an answer the test can change,
// starting as signedInAs's admin answer.
//
// The pass, as an admin through bootAs on #/sop at 1440x900:
// "Sign off 2026-11" shows; window.Shared.isAdmin answers true for
// an authenticated answer whose roles are ['admin'] or
// ['planner', 'admin'] and false for a truthy non-boolean
// authenticated, a missing or null user, roles that are the string
// 'admin' or an array without 'admin' exactly, and the whole
// answers null, undefined, 'admin' and ['admin']; with the test
// wrapped in a recorder of its results, opening Buffers,
// Exceptions, Suppliers, Push to ERP, the Work queue, Settings,
// Aggregate, Demand and the S&OP review in turn with their nav
// buttons records at least one call per view (Settings at least
// three), every result true, and "Sign off 2026-11" shows again;
// with the answer's authenticated removed the Overview and then
// the S&OP review are opened and the review's call answers false
// — the sign-off status shows, the sign-off control does not;
// with authenticated 1 the ERP code mappings card in Settings
// reads "Only an admin can change this." with no mapping form and
// at least three recorded calls, all false, and with the admin
// answer again the Overview and then Settings are opened and the
// mapping form shows; and the sources: with comments removed none
// of the eleven files holds indexOf('admin') or .authenticated,
// each calls Shared.isAdmin(me) through window or global, and
// shared.js holds global.Shared.isAdmin = function (me) with
// me.authenticated === true. The page raises no error.
//
// Then the same page, after a full reload, signs in as the
// 'user' role through bootAs: the sign-off control is absent
// while the review still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2003 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry,
// so the proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs, signedInAs } = require('./session');

// The freeform pass opens a view after another; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// One month of the review answer: the review's usual unit and
// value fields, plus the month's own money figures.
function month(month, totalSpend, budget, remaining, overBudget) {
  return {
    month: month,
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
    total_spend: totalSpend,
    budget: budget,
    remaining: remaining,
    over_budget: overBudget,
  };
}

// The review answer, whatever horizon is asked: review month
// 2026-11, no sign-off yet, two months. A fresh copy per call.
function reviewAnswer() {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: null,
    months: [
      month('2026-11', 5091852.87, 5000000, -91852.87, true),
      month('2026-12', 3999999.6, 4000000, 0.4, false),
    ],
  };
}

// Mock every /api/* call the app makes: the S&OP review, the
// stored sign-offs, the settings list and the ERP code mappings —
// each the empty list of its kind — the empty feed status, and
// everything else — a 404.
async function mockApi(page) {
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (method === 'GET' && pathName === '/api/sop/review') {
      return route.fulfill({ status: 200, json: reviewAnswer() });
    }
    if (method === 'GET' && pathName === '/api/sop/signoffs') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && pathName === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && pathName === '/api/erp-mappings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && pathName === '/api/feed/status') {
      return route.fulfill({
        status: 200,
        json: { synced_at: null, data_through: null },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
}

test('issue2003 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/sop', 'admin');

  // The test's own who-am-I route, registered after bootAs's own
  // so it answers before them, with an answer the test can change
  // — starting as signedInAs's admin answer.
  let meAnswer = signedInAs();
  await page.route('**/api/auth/me', (route) => {
    if (route.request().method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    return route.fulfill({ status: 200, json: meAnswer });
  });

  // -- the S&OP review -------------------------------------------------
  const signoffOpen = page.locator('[data-testid="sop-signoff-open"]');
  await expect(signoffOpen).toBeVisible();
  await expect(signoffOpen).toHaveText('Sign off 2026-11');

  // -- the test ---------------------------------------------------------
  const answers = await page.evaluate(() => {
    const answersTrue = [
      { authenticated: true, user: { roles: ['admin'] } },
      { authenticated: true, user: { roles: ['planner', 'admin'] } },
    ];
    const answersFalse = [
      { authenticated: 1, user: { roles: ['admin'] } },
      { authenticated: 'true', user: { roles: ['admin'] } },
      { authenticated: false, user: { roles: ['admin'] } },
      { user: { roles: ['admin'] } },
      { authenticated: true },
      { authenticated: true, user: null },
      { authenticated: true, user: { roles: 'admin' } },
      { authenticated: true, user: { roles: ['Admin'] } },
      { authenticated: true, user: { roles: ['administrator'] } },
      { authenticated: true, user: { roles: [] } },
      null,
      undefined,
      'admin',
      ['admin'],
    ];
    return {
      trueResults: answersTrue.map((me) => window.Shared.isAdmin(me)),
      falseResults: answersFalse.map((me) => window.Shared.isAdmin(me)),
    };
  });
  expect(answers.trueResults).toEqual([true, true]);
  expect(answers.falseResults).toEqual(new Array(14).fill(false));

  // -- the wiring ---------------------------------------------------------
  await page.evaluate(() => {
    const original = window.Shared.isAdmin;
    window.__isAdminResults = [];
    window.Shared.isAdmin = function (me) {
      const result = original(me);
      window.__isAdminResults.push(result);
      return result;
    };
  });

  const viewOrder = [
    'buffers',
    'exceptions',
    'suppliers',
    'writeback',
    'queue',
    'settings',
    'aggregate',
    'demand',
    'sop',
  ];
  for (const view of viewOrder) {
    const before = await page.evaluate(() => window.__isAdminResults.length);
    await page.click('.nav-btn[data-view="' + view + '"]');
    await expect(page.locator('.view.is-active')).toHaveAttribute(
      'data-view',
      view,
    );
    const minimum = view === 'settings' ? 3 : 1;
    await expect
      .poll(() => page.evaluate(() => window.__isAdminResults.length))
      .toBeGreaterThanOrEqual(before + minimum);
  }

  const recorded = await page.evaluate(() => window.__isAdminResults);
  expect(recorded.length).toBeGreaterThanOrEqual(11);
  expect(recorded.every((result) => result === true)).toBe(true);
  await expect(signoffOpen).toBeVisible();
  await expect(signoffOpen).toHaveText('Sign off 2026-11');

  // -- no authenticated -----------------------------------------------------
  delete meAnswer.authenticated;

  await page.click('.nav-btn[data-view="overview"]');
  await expect(page.locator('.view.is-active')).toHaveAttribute(
    'data-view',
    'overview',
  );
  await page.click('.nav-btn[data-view="sop"]');
  await expect(page.locator('.view.is-active')).toHaveAttribute(
    'data-view',
    'sop',
  );
  await expect
    .poll(async () => {
      const results = await page.evaluate(() => window.__isAdminResults);
      return results.length > 0 ? results[results.length - 1] : null;
    })
    .toBe(false);
  await expect(page.locator('[data-testid="sop-signoff"]')).toBeVisible();
  await expect(signoffOpen).toHaveCount(0);

  // -- authenticated 1 ---------------------------------------------------------
  meAnswer.authenticated = 1;

  const settingsStart = await page.evaluate(() => window.__isAdminResults.length);
  await page.click('.nav-btn[data-view="settings"]');
  await expect(page.locator('.view.is-active')).toHaveAttribute(
    'data-view',
    'settings',
  );
  await expect
    .poll(() =>
      page.evaluate(
        (start) => window.__isAdminResults.length - start,
        settingsStart,
      ),
    )
    .toBeGreaterThanOrEqual(3);
  await expect(page.locator('[data-testid="erp-mappings"]')).toContainText(
    'Only an admin can change this.',
  );
  await expect(page.locator('[data-testid="erp-mapping-form"]')).toHaveCount(0);
  const settingsResults = await page.evaluate(
    (start) => window.__isAdminResults.slice(start),
    settingsStart,
  );
  expect(settingsResults.length).toBeGreaterThanOrEqual(3);
  expect(settingsResults.every((result) => result === false)).toBe(true);

  // With the admin answer again the Overview and then Settings are
  // opened, and the mapping form shows.
  meAnswer = signedInAs();
  await page.click('.nav-btn[data-view="overview"]');
  await expect(page.locator('.view.is-active')).toHaveAttribute(
    'data-view',
    'overview',
  );
  await page.click('.nav-btn[data-view="settings"]');
  await expect(page.locator('.view.is-active')).toHaveAttribute(
    'data-view',
    'settings',
  );
  await expect(page.locator('[data-testid="erp-mapping-form"]')).toBeVisible();

  // -- the sources ---------------------------------------------------------
  const appDir = path.join(__dirname, '..');
  const eleven = [
    'buffers.js',
    'exceptions.js',
    'writeback.js',
    'queue.js',
    'suppliers-minimums.js',
    'settings-budgets.js',
    'settings-impact.js',
    'settings-mappings.js',
    'aggregate-release.js',
    'demand.js',
    'sop.js',
  ];
  for (const file of eleven) {
    const source = fs.readFileSync(path.join(appDir, 'js', file), 'utf8');
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    expect(code, file + ' still holds the old role test').not.toContain(
      "indexOf('admin')",
    );
    expect(code, file + ' still reads .authenticated').not.toContain(
      '.authenticated',
    );
    expect(
      /(?:window|global)\.Shared\.isAdmin\(me\)/.test(code),
      file + ' does not call Shared.isAdmin(me)',
    ).toBe(true);
  }
  const shared = fs.readFileSync(path.join(appDir, 'js', 'shared.js'), 'utf8');
  expect(shared).toContain('global.Shared.isAdmin = function (me)');
  expect(shared).toContain('me.authenticated === true');

  // -- the same page, a full reload and the 'user' role ---------------------
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/sop', 'user');

  // The admin-only control is absent while the review still renders.
  await expect(page.locator('[data-testid="sop-status"]')).toContainText(
    'Review month 2026-11',
  );
  await expect(page.locator('[data-testid="sop-signoff"]')).toBeVisible();
  await expect(signoffOpen).toHaveCount(0);

  expect(pageErrors).toEqual([]);
});
