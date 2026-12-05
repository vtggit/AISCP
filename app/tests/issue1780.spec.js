// Proving spec for AIERP issue #1780 — the shared sign-in session
// (app/tests/session.js) the proving specs import for the API
// answers they mock and the sign-in walk.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route, the way the other specs do. The
// pass proves the module's values — DEV_CONFIG holds the
// development config and it and its algorithms are frozen, PAGES is
// '/#' + view for each NAV_VIEWS entry in order and is frozen,
// signedInAs() and signedInAs({ username: 'viewer1', roles:
// ['user'], sub: 'u2', groups: ['g'] }) give the signed-in answers
// (changing one answer's user does not change the next) and
// authAnswer gives the two auth answers, with a given me too, and
// null for /api/demand — then its sign-in: with every /api/**
// request answered through authAnswer and 404 otherwise, signIn
// leaves #user-name reading "planner1". It proves bootAs in pages
// whose /api/** requests answer 404 unless a later route answers
// them: bootAs(page, '/#/demand', 'admin') lands #user-name reading
// "ca-admin" with the Demand navigation button the current one
// (aria-current="page"), and bootAs(page, '/#/overview', 'user')
// lands "ca-user" with the Overview button the current one.
//
// The pass ends as a NON-ADMIN (role 'user') after a full reload:
// the token arrives in the URL hash as
// #access_token=...&state=ca-boot with that state stored first by
// page.addInitScript, /api/auth/config and /api/auth/me are mocked
// for that user, the IdP's auth and token endpoints carry the PKCE
// round-trip (the hash is no longer a token delivery path, so the
// production boot completes through it), and the admin-only
// controls are absent while the page still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1780 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { NAV_VIEWS } = require('./nav_order');
const {
  DEV_CONFIG,
  PAGES,
  signedInAs,
  authAnswer,
  signIn,
  bootAs,
} = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The production config the viewer pass answers /api/auth/config
// with: the development config with authMode flipped.
const PROD_CONFIG = { ...DEV_CONFIG, authMode: 'production' };

// The non-admin's answer options and the answer built from them:
// role 'user', the identity requirement's audience.
const VIEWER_OPTIONS = {
  username: 'viewer1',
  roles: ['user'],
  sub: 'u2',
  groups: ['g'],
};

test('issue1780 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // --- DEV_CONFIG: the development config, frozen -------------------
  expect(DEV_CONFIG).toEqual({
    authEnabled: true,
    authMode: 'development',
    issuer: 'http://idp.test/realms/r',
    clientId: 'aierp-app',
    audience: 'aierp-app',
    jwksUrl: 'http://idp.test/realms/r/protocol/openid-connect/certs',
    algorithms: ['RS256'],
  });
  expect(Object.isFrozen(DEV_CONFIG)).toBe(true);
  expect(Object.isFrozen(DEV_CONFIG.algorithms)).toBe(true);

  // --- PAGES: one hash route per nav view, in nav order, frozen -----
  expect(PAGES).toEqual(NAV_VIEWS.map((view) => '/#/' + view));
  expect(PAGES.slice(0, 2)).toEqual(['/#/overview', '/#/exceptions']);
  expect(Object.isFrozen(PAGES)).toBe(true);

  // --- signedInAs: the /api/auth/me answer for a signed-in user -----
  expect(signedInAs()).toEqual({
    authenticated: true,
    user: { sub: 'u1', username: 'planner1', roles: ['admin'], groups: [] },
  });
  expect(signedInAs(VIEWER_OPTIONS)).toEqual({
    authenticated: true,
    user: { sub: 'u2', username: 'viewer1', roles: ['user'], groups: ['g'] },
  });
  // Changing one answer's user does not change the next: the answers
  // hold objects and arrays of their own ...
  const firstAnswer = signedInAs();
  const secondAnswer = signedInAs(VIEWER_OPTIONS);
  firstAnswer.user.username = 'changed';
  firstAnswer.user.roles.push('auditor');
  secondAnswer.user.sub = 'changed';
  secondAnswer.user.groups.push('h');
  expect(signedInAs()).toEqual({
    authenticated: true,
    user: { sub: 'u1', username: 'planner1', roles: ['admin'], groups: [] },
  });
  expect(signedInAs(VIEWER_OPTIONS)).toEqual({
    authenticated: true,
    user: { sub: 'u2', username: 'viewer1', roles: ['user'], groups: ['g'] },
  });
  // ... and an answer never keeps the caller's own array.
  const callerRoles = ['user'];
  const borrowedAnswer = signedInAs({ roles: callerRoles });
  callerRoles.push('mutated');
  expect(borrowedAnswer.user.roles).toEqual(['user']);
  // null roles or groups are treated as unspecified and take the
  // defaults instead of crashing the answer.
  expect(signedInAs({ roles: null, groups: null })).toEqual({
    authenticated: true,
    user: { sub: 'u1', username: 'planner1', roles: ['admin'], groups: [] },
  });

  // --- authAnswer: the two auth answers and null elsewhere ----------
  expect(authAnswer('/api/auth/config')).toEqual({
    status: 200,
    json: DEV_CONFIG,
  });
  expect(authAnswer('/api/auth/me')).toEqual({
    status: 200,
    json: signedInAs(),
  });
  expect(authAnswer('/api/auth/me', signedInAs(VIEWER_OPTIONS))).toEqual({
    status: 200,
    json: signedInAs(VIEWER_OPTIONS),
  });
  expect(authAnswer('/api/demand')).toBeNull();

  // --- signIn: every /api/** answered through authAnswer ------------
  // ... and 404 otherwise.
  page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api/**', (route) => {
    const answer = authAnswer(new URL(route.request().url()).pathname);
    if (answer) {
      return route.fulfill({ status: answer.status, json: answer.json });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.goto('/');
  await signIn(page);
  await expect(page.locator('#user-name')).toHaveText('planner1');

  // --- bootAs: the admin lands on the Demand view --------------------
  // The page's /api/** requests answer 404 unless a later route
  // answers them; bootAs's own two auth routes answer first.
  const adminPage = await page.context().newPage();
  adminPage.setViewportSize({ width: 1440, height: 900 });
  const adminErrors = [];
  adminPage.on('pageerror', (error) => adminErrors.push(error.message));
  await adminPage.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await bootAs(adminPage, '/#/demand', 'admin');
  await expect(adminPage.locator('#user-name')).toHaveText('ca-admin');
  await expect(adminPage.locator('.nav-btn[data-view="demand"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(adminErrors).toEqual([]);
  await adminPage.close();

  // --- bootAs: the user lands on the Overview view -------------------
  const userPage = await page.context().newPage();
  userPage.setViewportSize({ width: 1440, height: 900 });
  const userErrors = [];
  userPage.on('pageerror', (error) => userErrors.push(error.message));
  await userPage.route('**/api/**', (route) =>
    route.fulfill({ status: 404, json: { detail: 'Not found.' } }),
  );
  await bootAs(userPage, '/#/overview', 'user');
  await expect(userPage.locator('#user-name')).toHaveText('ca-user');
  await expect(userPage.locator('.nav-btn[data-view="overview"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(userErrors).toEqual([]);
  await userPage.close();

  // --- viewer pass: NON-ADMIN, production boot, full reload ----------
  // The state the identity requirement names is stored first, and
  // the dev token of the first pass is dropped so the production
  // boot really starts from the IdP.
  await page.addInitScript(() =>
    sessionStorage.setItem('aicrm_oidc_state', 'ca-boot'),
  );
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  await page.unroute('**/api/**');
  const meRequests = [];
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/config') {
      return route.fulfill({ status: 200, json: PROD_CONFIG });
    }
    if (url.pathname === '/api/auth/me') {
      meRequests.push(route.request());
      return route.fulfill({ status: 200, json: signedInAs(VIEWER_OPTIONS) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not found.' } });
  });
  await page.route(/protocol\/openid-connect\/token/, (route) =>
    route.fulfill({
      status: 200,
      json: { access_token: 'ca-pkce-token', token_type: 'Bearer' },
    }),
  );
  const appOrigin = new URL(page.url()).origin;
  await page.route(/protocol\/openid-connect\/auth/, (route) => {
    const state = new URL(route.request().url()).searchParams.get('state') || '';
    const backToApp =
      appOrigin + '/?code=ca-pkce-code&state=' + encodeURIComponent(state);
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body:
        '<!doctype html><html><body><script>window.location.replace(' +
        JSON.stringify(backToApp) +
        ');</script></body></html>',
    });
  });

  // A full reload through a distinct path carrying the token hash, as
  // the identity requirement calls for.
  await page.goto('/index.html#access_token=ca-viewer-token&state=ca-boot');

  // The PKCE round-trip completes and the shell renders for the
  // non-admin user, signed in through /api/auth/me ...
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('viewer1');
  expect(page.url()).not.toContain('access_token');
  expect(await page.evaluate(() => window.sessionStorage.getItem('aicrm_oidc_state'))).toBe(
    'ca-boot',
  );
  expect(await page.evaluate(() => window.sessionStorage.getItem('aierp_token'))).toBe(
    'ca-pkce-token',
  );
  expect(meRequests.length).toBeGreaterThan(0);
  const lastMeHeaders = await meRequests[meRequests.length - 1].headers();
  expect(lastMeHeaders.authorization).toBe('Bearer ca-pkce-token');

  // ... and the admin-only controls are absent while the page still
  // renders: nothing carries the admin-only marker and the shell's
  // navigation shows the Overview view as the current one.
  await expect(page.locator('[data-admin-only]')).toHaveCount(0);
  await expect(page.locator('.nav-btn[data-view="overview"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(pageErrors).toEqual([]);
});
