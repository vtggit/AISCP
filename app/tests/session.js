// The shared sign-in session for the proving specs — AIERP issue
// #1780.
//
// The proving specs in app/tests mock the API the same way: the
// development /api/auth/config answer, a signed-in /api/auth/me
// answer, and the walk through the development token card (fill the
// token, click Sign in, wait for the shell). Before this module each
// spec copied the answers into its own file and walked the card by
// hand; the truth now lives here, the way the navigation lists live
// in nav_order.js. It is a plain CommonJS module the specs import
// with require('./session'); it talks to no server — the page and
// its routes are what the specs pass in.

const { NAV_VIEWS } = require('./nav_order');
const { expect } = require('@playwright/test');

// DEV_CONFIG: the development /api/auth/config answer the proving
// specs mock — the same object the specs used to copy into each
// file — frozen, its algorithms array too, so a route answer can
// hand it to route.fulfill and no spec can mutate the shared truth.
const DEV_CONFIG = Object.freeze({
  authEnabled: true,
  authMode: 'development',
  issuer: 'http://idp.test/realms/r',
  clientId: 'aierp-app',
  audience: 'aierp-app',
  jwksUrl: 'http://idp.test/realms/r/protocol/openid-connect/certs',
  algorithms: Object.freeze(['RS256']),
});

// PAGES: the hash route of each view in NAV_VIEWS ('/#/overview',
// '/#/exceptions', ...), in the nav order, frozen: the address a
// spec loads to land a page on that view.
const PAGES = Object.freeze(NAV_VIEWS.map((view) => '/#/' + view));

// signedInAs: the GET /api/auth/me answer for a signed-in user,
// { authenticated: true, user: { sub, username, roles, groups } },
// defaulting to the development admin (username 'planner1', roles
// ['admin'], sub 'u1', no groups); null roles or groups are treated
// as unspecified and take the defaults. Each call returns a new
// object with arrays of its own, so one answer can never leak into
// another.
function signedInAs(options) {
  const {
    username = 'planner1',
    roles = ['admin'],
    sub = 'u1',
    groups = [],
  } = options || {};
  return {
    authenticated: true,
    user: {
      sub,
      username,
      roles: (roles || ['admin']).slice(),
      groups: (groups || []).slice(),
    },
  };
}

// authAnswer: the page.route answer for the two auth paths — the
// development config for /api/auth/config, the signed-in answer for
// /api/auth/me (me defaults to signedInAs()) — and null for any
// other path, so a route handler falls through to its own answer
// (usually a 404).
function authAnswer(pathname, me) {
  if (pathname === '/api/auth/config') {
    return { status: 200, json: DEV_CONFIG };
  }
  if (pathname === '/api/auth/me') {
    return { status: 200, json: me === undefined ? signedInAs() : me };
  }
  return null;
}

// signIn: sign a page in through the development token card — wait
// for the sign-in form, fill the token (default 'dev-admin-token'),
// click Sign in, then wait until the app shows and #user-name reads
// the signed-in username (default 'planner1').
async function signIn(page, options) {
  const { token = 'dev-admin-token', username = 'planner1' } = options || {};
  await expect(page.locator('#signin-form')).toBeVisible();
  await page.fill('#token-input', token);
  await page.click('#signin-button');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText(username);
}

// bootAs: sign a page in as a user whose one role is role and land
// it on path. It registers the two auth routes after the caller's
// own /api/** mocks (Playwright answers the last-registered match
// first, so they answer before the caller's), with the development
// config and signedInAs({ sub: 'ca-<role>', username: 'ca-<role>',
// roles: [role] }), goes to path, and signs in with the token
// 'dev-<role>-token'. When path names a view (#/<view>) that is not
// the one shown, it opens that view.
async function bootAs(page, path, role) {
  const me = signedInAs({
    sub: 'ca-' + role,
    username: 'ca-' + role,
    roles: [role],
  });
  await page.route('**/api/auth/config', (route) =>
    route.fulfill({ status: 200, json: DEV_CONFIG }),
  );
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, json: me }),
  );
  await page.goto(path);
  await signIn(page, {
    token: 'dev-' + role + '-token',
    username: 'ca-' + role,
  });
  const hashIndex = path.indexOf('#');
  const fragment = hashIndex === -1 ? '' : path.slice(hashIndex);
  const named = /^#\/([a-z0-9]+)$/.exec(fragment.split('?')[0]);
  if (named) {
    const view = named[1];
    const shown = await page.evaluate(() => {
      const section = document.querySelector('.view.is-active');
      return section ? section.getAttribute('data-view') : null;
    });
    if (shown !== view) {
      await page.click('.nav-btn[data-view="' + view + '"]');
    }
  }
}

module.exports = { DEV_CONFIG, PAGES, signedInAs, authAnswer, signIn, bootAs };
