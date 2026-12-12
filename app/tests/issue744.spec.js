// Proving spec for AIERP issue #744 — the "Buffers" screen
// (#/buffers): a planner screen wired like the others — the "Buffers"
// nav button (after "Push to ERP", before "Decision log"), the
// #view-buffers section with #buffers-root, and the view registered in
// the shell (title "Buffers", subtitle "Demand-driven buffers: where
// each one stands and what to order").
//
// The screen fetches GET /api/ddmrp/plan and GET /api/ddmrp/zones
// through app/js/api.js on activation and when the Refresh button
// ([data-testid="buffers-refresh"], a real <button>) is pressed. A
// request-sequence guard renders only the newest answers, and a
// skeleton shows while a fetch is out. Whether the viewer is an admin
// is read from GET /api/auth/me's roles, exactly as the Push to ERP
// view does; an unknown or missing role fails closed.
//
// The summary chips ([data-testid="buffers-filter"]) read "All",
// "Order signals <n>" and "On-hand alerts <n>"; the alert count is the
// plan summary's stocked_out plus critical plus low. Choosing a chip
// filters the table client-side, with no new request.
//
// The table ([data-testid="buffers-table"]) scrolls within its own
// region, one row per plan row in the answer's order: Item and Site,
// Zones (a horizontal bar of red, amber and green segments whose
// widths are proportional to the red, yellow and green zones, a
// marker where the net flow sits against the top of green — capped at
// the bar's end — and the "TOR <n> · TOY <n> · TOG <n>" tops below),
// Net flow (whole units), Zone (a "Red"/"Yellow"/"Green"/"Over"
// badge), Order ("Order <n>" on a signal, an em dash without), On hand
// (whole units, a "Stocked out"/"Critical"/"Low"/"OK" badge) and
// Priority ("<pct>%" of the top of green, an em dash without).
//
// The zone rows whose status is not "ok" are listed below the table
// ([data-testid="buffers-unsized"]) as "<item> / <site>: no demand"
// or "<item> / <site>: no lead time". A note reads "Qualified demand:
// no open sales-order demand in the feed yet — net flow is on hand
// plus open supply." whenever any plan row carries the feed's
// no-open-demand note.
//
// Admin designation controls: the "Add buffer" form
// ([data-testid="buffers-add"]) with item and site code inputs sends
// PUT /api/ddmrp/buffers; each row and each unsized line has a
// "Remove" button ([data-testid="buffers-remove"]) that, after the
// inline confirm reading "Stop buffering <item> / <site>?", sends the
// DELETE with the pair as query parameters. Both refetch afterwards.
// A 404 shows the server's detail inline; any other failure shows
// "The change could not be saved." A non-admin sees no form and no
// Remove buttons.
//
// With no designations the screen reads "No buffers yet. An admin
// chooses which item-sites to buffer."; a failed load shows the
// "Couldn't load the buffers" line Shared.loadErrorText writes,
// carrying the failed read's message where there is one (the plan's
// failure when the plan read failed, the zones' otherwise), with
// Retry. Every API value is rendered as text, never as markup; at
// 390x844 the page does not scroll sideways.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route. The mocked plan has two rows and a
// summary of {signals: 1, stocked_out: 0, critical: 1, low: 0}:
// ITEM-A / WHOLESALE (zones 125/200/300, tops 125/325/625, net flow
// 100, red, order signal with 525 suggested, on hand 50 critical,
// priority 16.0) and ITEM-B / WH (net flow 700, over, no signal, on
// hand 700 ok, priority 112.0). The mocked zones add one "no_demand"
// row: ITEM-C / MAIN.
//
// The pass runs as an ADMIN signed in through the development token
// card at 1440x900, and it ends as a NON-ADMIN (role 'user') after a
// full reload: the token arrives in the URL hash as
// #access_token=..., /api/auth/config and /api/auth/me are mocked for
// that user, the IdP's auth and token endpoints carry the PKCE
// round-trip, no buffers fetch goes out before the view is activated,
// the screen then renders for the viewer, and the admin-only
// controls — the Add buffer form and the Remove buttons — are absent
// while the page renders on.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue744 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { NAV_VIEWS } = require('./nav_order');

// CodeAgent terminal-state hook (frontend_recipe.build_terminal_state_hook)
// CodeAgent#751: once this proof's own assertions pass, nothing on the page may still
// show a loading placeholder. A render path that never reaches its terminal state
// (data, an empty note, an error) is a defect the proof did not ask about. Elements
// under [data-loading-ok] are exempt. Generated by the engine at write time -- edit
// the generator, not this block.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus || page.isClosed()) return;
  const stuck = await page.evaluate((markers) => Array.from(document.querySelectorAll('body *')).filter((el) => {
    if (el.children.length || el.closest('[data-loading-ok]')) return false;
    const t = (el.textContent || '').trim();
    if (!t || !markers.some((m) => t === m || t.startsWith(m))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).map((el) => {
    const p = el.closest('[data-panel]');
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    return (p && p.getAttribute('data-panel')) || (el.tagName.toLowerCase() + (cls ? '.' + cls : ''));
  }), ["Loading data\u2026", "Loading data...", "Loading\u2026", "Loading..."]).catch(() => []);
  test.expect(stuck, `element(s) still showing a loading placeholder after the proof: ${stuck.join(', ')} -- every render path must reach a terminal state (data, an empty note or an error), or declare data-loading-ok`).toEqual([]);
});


// The freeform pass runs several sub-scenarios in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

const DEV_CONFIG = {
  authEnabled: true,
  authMode: 'development',
  issuer: 'http://idp.test/realms/r',
  clientId: 'aierp-app',
  audience: 'aierp-app',
  jwksUrl: 'http://idp.test/realms/r/protocol/openid-connect/certs',
  algorithms: ['RS256'],
};

const PROD_CONFIG = {
  authEnabled: true,
  authMode: 'production',
  issuer: 'http://idp.test/realms/r',
  clientId: 'aierp-app',
  audience: 'aierp-app',
  jwksUrl: 'http://idp.test/realms/r/protocol/openid-connect/certs',
  algorithms: ['RS256'],
};

// The admin: the only audience for the designation controls.
const ADMIN_ME = {
  authenticated: true,
  user: { sub: 'u-admin', username: 'admin1', roles: ['admin'], groups: [] },
};

// The viewer: a signed-in non-admin user (role 'user'), the screen's
// audience for the read-only pass.
const VIEWER_ME = {
  authenticated: true,
  user: { sub: 'v1', username: 'viewer1', roles: ['user'], groups: [] },
};

// The Overview view activates on sign-in (the default view); its
// answers stay minimal so the page renders clean while the Buffers
// screen is under test.
const SUMMARY = {
  total: {
    accepted: { money: 0, count: 0 },
    applied: { money: 0, count: 0 },
    outstanding: { money: 0, count: 0 },
  },
  drift: {},
  excess: {},
  stockout: {},
};

// The Overview's Released orders card answer: nothing released.
const RELEASES_EMPTY = {
  as_of: '2026-10-24',
  orders: [],
  counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
};

// The Work queue's settings answer: the defaults.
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

// The plan's "ok" zone row shape, minus the plan-only fields: one
// designated item-site's buffer zones.
function zoneOkRow(itemCode, siteCode) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    status: 'ok',
    adu: 4,
    adu_window_days: 30,
    dlt_days: 20,
    dlt_source: 'observed',
    demand_class: 'smooth',
    cv: 0.4,
    order_cycle_days: 30,
    lead_time_category: 'medium',
    lead_time_factor: 1.25,
    variability_category: 'low',
    variability_factor: 1.1,
    red_base: 100,
    red_safety: 25,
    red: 125,
    yellow: 200,
    green: 300,
    top_of_red: 125,
    top_of_yellow: 325,
    top_of_green: 625,
    arithmetic: 'red: 4*20*1.25*1.1=110 ceil; yellow: 4*20=80 ceil; green: max(4*30, 100, 0)',
  };
}

// The mocked plan: two rows in the server's order (by planning
// priority ascending), summary {signals: 1, stocked_out: 0, critical:
// 1, low: 0}.
function planPayloadBase() {
  return {
    as_of: '2026-10-29',
    rows: [
      Object.assign(zoneOkRow('ITEM-A', 'WHOLESALE'), {
        on_hand: 50,
        open_supply: 50,
        qualified_demand: 0,
        net_flow: 100,
        planning_zone: 'red',
        order_signal: true,
        suggested_order_units: 525,
        planning_priority_pct: 16.0,
        on_hand_status: 'critical',
        on_hand_pct_of_red: 40.0,
        notes: ['no open sales-order demand in the feed'],
      }),
      Object.assign(zoneOkRow('ITEM-B', 'WH'), {
        on_hand: 700,
        open_supply: 0,
        qualified_demand: 0,
        net_flow: 700,
        planning_zone: 'over',
        order_signal: false,
        suggested_order_units: 0,
        planning_priority_pct: 112.0,
        on_hand_status: 'ok',
        on_hand_pct_of_red: 560.0,
        notes: ['no open sales-order demand in the feed'],
      }),
    ],
    summary: { signals: 1, stocked_out: 0, critical: 1, low: 0 },
  };
}

// The empty plan answer: nothing designated.
function planPayloadEmpty() {
  return {
    as_of: '2026-10-29',
    rows: [],
    summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 },
  };
}

// The mocked zones: the plan's two "ok" rows plus one "no_demand"
// row, ITEM-C / MAIN.
function zonesPayloadBase() {
  return {
    as_of: '2026-10-29',
    rows: [
      zoneOkRow('ITEM-A', 'WHOLESALE'),
      zoneOkRow('ITEM-B', 'WH'),
      {
        item_code: 'ITEM-C',
        site_code: 'MAIN',
        status: 'no_demand',
        adu: 0,
        adu_window_days: 30,
        dlt_days: 20,
        dlt_source: 'master',
        demand_class: null,
        cv: null,
        order_cycle_days: null,
        lead_time_category: null,
        lead_time_factor: null,
        variability_category: null,
        variability_factor: null,
        red_base: null,
        red_safety: null,
        red: null,
        yellow: null,
        green: null,
        top_of_red: null,
        top_of_yellow: null,
        top_of_green: null,
        arithmetic: null,
      },
    ],
  };
}

// The empty zones answer: nothing designated.
function zonesPayloadEmpty() {
  return { as_of: '2026-10-29', rows: [] };
}

// Mock every /api/* call the app makes. The handler reads ctrl on
// every request, so the test can steer the plan and zones answers
// (ctrl.planAnswer / ctrl.zonesAnswer, either a payload or a
// { status, json } failure), steer the add (ctrl.putNext, the
// one-shot failure) and the remove (ctrl.deleteNext), and steer the
// sign-in (ctrl.config / ctrl.me) when the pass switches from the
// admin to the non-admin viewer. Every plan and zones request is
// counted (ctrl.planGets, ctrl.zonesGets), every PUT body is recorded
// in ctrl.putBodies and every DELETE query pair in ctrl.deleteCalls.
async function mockBuffersApi(page) {
  const ctrl = {
    config: DEV_CONFIG,
    me: ADMIN_ME,
    planAnswer: null,
    planNext: null,
    zonesAnswer: null,
    zonesNext: null,
    putNext: null,
    deleteNext: null,
    planGets: 0,
    zonesGets: 0,
    putBodies: [],
    deleteCalls: [],
    meRequests: [],
    summaryGets: 0,
  };
  const appOrigin = { value: null };

  const answerOrFulfill = (route, answer, fallback) => {
    if (answer && typeof answer === 'object' && !Array.isArray(answer) && 'status' in answer) {
      return route.fulfill({ status: answer.status, json: answer.json });
    }
    return route.fulfill({ status: 200, json: answer || fallback });
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (appOrigin.value === null) {
      appOrigin.value = url.origin;
    }
    const path = url.pathname;
    if (path === '/api/auth/config') {
      return route.fulfill({ status: 200, json: ctrl.config });
    }
    if (path === '/api/auth/me') {
      ctrl.meRequests.push(request);
      return route.fulfill({ status: 200, json: ctrl.me });
    }
    if (path === '/api/ddmrp/plan') {
      ctrl.planGets += 1;
      if (ctrl.planNext) {
        const next = ctrl.planNext;
        ctrl.planNext = null;
        return route.fulfill(next);
      }
      return answerOrFulfill(route, ctrl.planAnswer, planPayloadBase());
    }
    if (path === '/api/ddmrp/zones') {
      ctrl.zonesGets += 1;
      if (ctrl.zonesNext) {
        const next = ctrl.zonesNext;
        ctrl.zonesNext = null;
        return route.fulfill(next);
      }
      return answerOrFulfill(route, ctrl.zonesAnswer, zonesPayloadBase());
    }
    if (path === '/api/ddmrp/buffers' && request.method() === 'PUT') {
      let body = null;
      try {
        body = request.postDataJSON();
      } catch (error) {
        // An unparsable body: the recorded null is the failure's proof.
      }
      ctrl.putBodies.push(body);
      if (ctrl.putNext) {
        const next = ctrl.putNext;
        ctrl.putNext = null;
        return route.fulfill(next);
      }
      return route.fulfill({
        status: 200,
        json: {
          item_code: body ? body.item_code : null,
          site_code: body ? body.site_code : null,
          designated_by: 'u-admin',
          designated_by_name: 'Admin User',
          designated_at: '2026-10-29T10:00:00Z',
          note: null,
        },
      });
    }
    if (path === '/api/ddmrp/buffers' && request.method() === 'DELETE') {
      ctrl.deleteCalls.push({
        item_code: url.searchParams.get('item_code'),
        site_code: url.searchParams.get('site_code'),
      });
      if (ctrl.deleteNext) {
        const next = ctrl.deleteNext;
        ctrl.deleteNext = null;
        return route.fulfill(next);
      }
      return route.fulfill({ status: 204 });
    }
    if (path === '/api/aggregate/releases') {
      return route.fulfill({ status: 200, json: RELEASES_EMPTY });
    }
    if (path === '/api/decisions/summary') {
      ctrl.summaryGets += 1;
      return route.fulfill({ status: 200, json: SUMMARY });
    }
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, json: SETTINGS_ENTRIES });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return { ctrl, appOrigin, handler };
}

test('issue744 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // --- admin pass: development sign-in --------------------------------
  page.setViewportSize({ width: 1440, height: 900 });
  const { ctrl, appOrigin, handler } = await mockBuffersApi(page);

  const chips = page.locator('[data-testid="buffers-filter"]');
  const note = page.locator('[data-testid="buffers-note"]');
  const table = page.locator('[data-testid="buffers-table"]');
  const rows = page.locator('[data-testid="buffers-table"] tbody tr');
  const refresh = page.locator('[data-testid="buffers-refresh"]');
  const unsized = page.locator('[data-testid="buffers-unsized"]');
  const addForm = page.locator('[data-testid="buffers-add"]');
  const addError = page.locator('[data-testid="buffers-add-error"]');
  const removeConfirm = page.locator('[data-testid="buffers-remove-confirm"]');
  const removeCancel = page.locator('[data-testid="buffers-remove-cancel"]');

  await page.goto('/');

  // No buffers request before the sign-in (Auth.bootstrap) completes.
  await expect(page.locator('#signin-form')).toBeVisible();
  expect(ctrl.planGets).toBe(0);
  expect(ctrl.zonesGets).toBe(0);

  // Sign in through the development token card as the admin.
  await page.fill('#token-input', 'dev-admin-token');
  await page.click('#signin-button');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('admin1');
  // The buffers view is not active yet (the default view is): no
  // buffers request.
  expect(ctrl.planGets).toBe(0);
  expect(ctrl.zonesGets).toBe(0);
  expect(pageErrors).toEqual([]);

  // The nav is wired like the other screens: the "Buffers" button
  // after "Push to ERP", before "Decision log", the view section with
  // #buffers-root, and the hash #/buffers on navigation.
  await expect(page.locator('.nav-btn[data-view="buffers"]')).toHaveCount(1);
  await expect(page.locator('.nav-btn[data-view="buffers"]')).toHaveText('Buffers');
  const navViews = await page
    .locator('.nav .nav-btn')
    .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-view')));
  expect(navViews).toEqual(NAV_VIEWS);
  const buffersIndex = navViews.indexOf('buffers');
  expect(navViews[buffersIndex - 1]).toBe('writeback');
  expect(navViews[buffersIndex + 1]).toBe('log');
  await expect(page.locator('#view-buffers.view[data-view="buffers"]')).toHaveCount(1);
  await expect(page.locator('#view-buffers > #buffers-root')).toHaveCount(1);

  await page.click('.nav-btn[data-view="buffers"]');
  await expect(page).toHaveURL(/#\/buffers$/);
  await expect(page.locator('#view-buffers')).toBeVisible();
  await expect(page.locator('.nav-btn[data-view="buffers"]')).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.locator('#page-title')).toHaveText('Buffers');
  await expect(page.locator('#page-subtitle')).toHaveText(
    'Demand-driven buffers: where each one stands and what to order',
  );

  // Activation fetches both lists exactly once, and the answers
  // render.
  await expect.poll(() => ctrl.planGets).toBe(1);
  await expect.poll(() => ctrl.zonesGets).toBe(1);
  await expect(table).toBeVisible();
  expect(pageErrors).toEqual([]);

  // The chips read "All", "Order signals 1" (the summary's signals
  // count) and "On-hand alerts 1" (0 + 1 + 0).
  await expect(chips.locator('button').nth(0)).toHaveText('All');
  await expect(chips.locator('button').nth(1)).toHaveText('Order signals 1');
  await expect(chips.locator('button').nth(2)).toHaveText('On-hand alerts 1');

  // The filter bar is a toolbar of its own: it must not inherit the
  // zone bar's 14px pill height and overflow hidden (the class-
  // collision fix), so the chips and the Refresh button keep their
  // full size.
  const toolbarStyle = await chips.evaluate((element) => {
    const style = window.getComputedStyle(element.parentElement);
    return { height: style.height, overflow: style.overflow };
  });
  expect(toolbarStyle.overflow).not.toBe('hidden');
  expect(parseFloat(toolbarStyle.height)).toBeGreaterThan(14);

  // The qualified-demand note: every plan row carries the feed's
  // no-open-demand note.
  await expect(note).toHaveText(
    'Qualified demand: no open sales-order demand in the feed yet \u2014 net flow is on hand plus open supply.',
  );

  // One row per plan row, in the answer's order.
  await expect(rows).toHaveCount(2);
  const rowA = rows.nth(0);
  const rowB = rows.nth(1);
  await expect(rowA.locator('.bf-pair')).toHaveText('ITEM-A / WHOLESALE');
  await expect(rowB.locator('.bf-pair')).toHaveText('ITEM-B / WH');

  // ITEM-A / WHOLESALE: Order 525, the "Red" and "Critical" badges,
  // 16.0% of the top of green, and the tops label.
  await expect(rowA.locator('td').nth(4)).toHaveText('Order 525');
  await expect(rowA.locator('td').nth(3)).toHaveText('Red');
  await expect(rowA.locator('td').nth(5)).toContainText('50');
  await expect(rowA.locator('td').nth(5)).toContainText('Critical');
  await expect(rowA.locator('td').nth(6)).toHaveText('16.0%');
  await expect(rowA.locator('td').nth(2)).toHaveText('100');
  await expect(rowA.locator('.bf-tops')).toHaveText(
    'TOR 125 \u00b7 TOY 325 \u00b7 TOG 625',
  );

  // The bar's three segments keep the 125:200:300 ratio within 2 px.
  const segWidths = await rowA
    .locator('[data-testid="buffers-bar"] .bf-bar-seg')
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().width),
    );
  expect(segWidths.length).toBe(3);
  const barTotal = segWidths[0] + segWidths[1] + segWidths[2];
  expect(barTotal).toBeGreaterThan(0);
  expect(Math.abs(segWidths[0] - (barTotal * 125) / 625)).toBeLessThanOrEqual(2);
  expect(Math.abs(segWidths[1] - (barTotal * 200) / 625)).toBeLessThanOrEqual(2);
  expect(Math.abs(segWidths[2] - (barTotal * 300) / 625)).toBeLessThanOrEqual(2);

  // ITEM-B / WH: an em dash for the order and the "Over" badge.
  await expect(rowB.locator('td').nth(4)).toHaveText('\u2014');
  await expect(rowB.locator('td').nth(3)).toHaveText('Over');

  // The unsized buffer is listed below the table: ITEM-C / MAIN with
  // its no-demand reason.
  await expect(unsized).toBeVisible();
  await expect(unsized).toContainText('ITEM-C / MAIN: no demand');

  // The "Order signals" filter keeps only ITEM-A, with no new
  // request; "On-hand alerts" keeps the critical row; "All" restores
  // both.
  const planGetsBeforeFilter = ctrl.planGets;
  const zonesGetsBeforeFilter = ctrl.zonesGets;
  await chips.locator('button[data-filter="signals"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('.bf-pair')).toHaveText('ITEM-A / WHOLESALE');
  expect(ctrl.planGets).toBe(planGetsBeforeFilter);
  expect(ctrl.zonesGets).toBe(zonesGetsBeforeFilter);
  await chips.locator('button[data-filter="alerts"]').click();
  await expect(rows).toHaveCount(1);
  await expect(rows.nth(0).locator('.bf-pair')).toHaveText('ITEM-A / WHOLESALE');
  await chips.locator('button[data-filter="all"]').click();
  await expect(rows).toHaveCount(2);
  expect(ctrl.planGets).toBe(planGetsBeforeFilter);
  expect(ctrl.zonesGets).toBe(zonesGetsBeforeFilter);

  // The admin answer from /api/auth/me may land after the plan: the
  // Add buffer form shows only once the roles are known.
  await expect(addForm).toBeVisible();
  await expect(rowA.locator('[data-testid="buffers-remove"]')).toBeVisible();

  // --- the add flow: one PUT with the typed pair ----------------------
  await addForm.locator('input[name="item_code"]').fill('ITEM-D');
  await addForm.locator('input[name="site_code"]').fill('MAIN');
  const planGetsBeforeAdd = ctrl.planGets;
  const zonesGetsBeforeAdd = ctrl.zonesGets;
  await addForm.locator('[data-testid="buffers-add-submit"]').click();
  await expect.poll(() => ctrl.putBodies.length).toBe(1);
  expect(ctrl.putBodies[0]).toEqual({ item_code: 'ITEM-D', site_code: 'MAIN' });
  // Both lists are fetched again after the stored designation changed.
  await expect.poll(() => ctrl.planGets).toBe(planGetsBeforeAdd + 1);
  await expect.poll(() => ctrl.zonesGets).toBe(zonesGetsBeforeAdd + 1);
  expect(pageErrors).toEqual([]);

  // A 404 on the add shows the server's detail inline, with no
  // refetch.
  await addForm.locator('input[name="item_code"]').fill('ITEM-X');
  await addForm.locator('input[name="site_code"]').fill('NOWHERE');
  ctrl.putNext = { status: 404, json: { detail: 'item site not found' } };
  await addForm.locator('[data-testid="buffers-add-submit"]').click();
  await expect(addError).toHaveText('item site not found');
  expect(ctrl.putBodies.length).toBe(2);
  expect(ctrl.planGets).toBe(planGetsBeforeAdd + 1);

  // Any other failure on the add shows the generic message.
  await addForm.locator('input[name="item_code"]').fill('ITEM-Y');
  await addForm.locator('input[name="site_code"]').fill('WH');
  ctrl.putNext = { status: 500, json: { detail: 'boom' } };
  await addForm.locator('[data-testid="buffers-add-submit"]').click();
  await expect(addError).toHaveText('The change could not be saved.');
  expect(ctrl.putBodies.length).toBe(3);
  expect(pageErrors).toEqual([]);

  // --- the remove flow: confirm, then one DELETE ----------------------
  const deleteCallsBeforeRemove = ctrl.deleteCalls.length;
  await rows.nth(0).locator('[data-testid="buffers-remove"]').click();
  await expect(page.locator('.bf-confirm-msg')).toHaveText(
    'Stop buffering ITEM-A / WHOLESALE?',
  );
  expect(ctrl.deleteCalls).toHaveLength(deleteCallsBeforeRemove);
  await removeConfirm.click();
  await expect.poll(() => ctrl.deleteCalls.length).toBe(deleteCallsBeforeRemove + 1);
  expect(ctrl.deleteCalls[deleteCallsBeforeRemove]).toEqual({
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
  });
  // Both lists are fetched again after the removal.
  await expect.poll(() => ctrl.planGets).toBe(planGetsBeforeAdd + 2);
  await expect.poll(() => ctrl.zonesGets).toBe(zonesGetsBeforeAdd + 2);

  // A 404 on the remove shows the server's detail in the confirm,
  // which stays open until cancelled.
  const unsizedLine = unsized.locator('.bf-unsized-line').first();
  await expect(unsizedLine).toContainText('ITEM-C / MAIN: no demand');
  await unsizedLine.locator('[data-testid="buffers-remove"]').click();
  await expect(page.locator('.bf-confirm-msg')).toHaveText('Stop buffering ITEM-C / MAIN?');
  ctrl.deleteNext = {
    status: 404,
    json: { detail: 'no DDMRP buffer designation for item site' },
  };
  await removeConfirm.click();
  await expect(page.locator('[data-testid="buffers-remove-error"]')).toHaveText(
    'no DDMRP buffer designation for item site',
  );
  expect(ctrl.deleteCalls.length).toBe(deleteCallsBeforeRemove + 2);
  expect(ctrl.deleteCalls[deleteCallsBeforeRemove + 1]).toEqual({
    item_code: 'ITEM-C',
    site_code: 'MAIN',
  });
  await removeCancel.click();
  await expect(page.locator('.bf-confirm-msg')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- empty answers show the no-buffers note -------------------------
  ctrl.planAnswer = planPayloadEmpty();
  ctrl.zonesAnswer = zonesPayloadEmpty();
  await refresh.click();
  await expect(page.locator('[data-testid="buffers-empty"]')).toHaveText(
    'No buffers yet. An admin chooses which item-sites to buffer.',
  );
  await expect(table).toHaveCount(0);
  await expect(unsized).toHaveCount(0);
  // No plan row carries the feed's note: the qualified-demand note is
  // absent, not just hidden.
  await expect(note).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Rows that carry only other notes do not raise the qualified-demand
  // note: it matches the feed's no-open-demand note text.
  const otherNotesPlan = planPayloadBase();
  otherNotesPlan.rows[0].notes = ['no on-hand record; treated as 0'];
  otherNotesPlan.rows[1].notes = [];
  ctrl.planAnswer = otherNotesPlan;
  ctrl.zonesAnswer = null;
  await refresh.click();
  await expect(rows).toHaveCount(2);
  await expect(note).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  ctrl.planAnswer = null;

  // --- a 503 shows the load error with a Retry ------------------------
  ctrl.planAnswer = { status: 503, json: { detail: 'upstream unavailable' } };
  ctrl.zonesAnswer = { status: 503, json: { detail: 'upstream unavailable' } };
  await refresh.click();
  await expect(page.locator('[data-testid="buffers-error"]')).toBeVisible();
  await expect(page.locator('[data-testid="buffers-error"] p')).toHaveText(
    'Couldn\u2019t load the buffers: upstream unavailable.',
  );
  ctrl.planAnswer = null;
  ctrl.zonesAnswer = null;
  await page.click('[data-testid="buffers-retry"]');
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(2);
  expect(pageErrors).toEqual([]);

  // --- a hostile item code: text, never markup ------------------------
  const hostilePlan = planPayloadBase();
  hostilePlan.rows[0].item_code = '<img src=x onerror=window.__pwned=1>';
  ctrl.planAnswer = hostilePlan;
  await refresh.click();
  const hostileCell = rows.nth(0).locator('.bf-pair');
  // The pair cell holds "item / site": the hostile code must sit in
  // that text exactly as typed, never parsed into an element.
  await expect(hostileCell).toHaveText('<img src=x onerror=window.__pwned=1> / WHOLESALE');
  await expect(page.locator('#buffers-root img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  ctrl.planAnswer = null;
  expect(pageErrors).toEqual([]);

  // --- 390x844: the page does not scroll sideways ---------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#view-buffers')).toBeVisible();
  await expect(refresh).toBeVisible();
  const narrowScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(narrowScrollWidth).toBeLessThanOrEqual(390);
  expect(pageErrors).toEqual([]);

  // --- viewer pass: NON-ADMIN, production boot, full reload -----------
  // The token arrives in the URL hash the way the identity requirement
  // describes; since the hash is no longer a token delivery path the
  // production boot completes through the PKCE round-trip, so the IdP's
  // auth and token endpoints carry the viewer through it.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  const planGetsBeforeViewer = ctrl.planGets;
  const zonesGetsBeforeViewer = ctrl.zonesGets;
  const meCountBeforeViewer = ctrl.meRequests.length;
  const summaryGetsBeforeViewer = ctrl.summaryGets;
  await page.unroute('**/api/**');
  ctrl.config = PROD_CONFIG;
  ctrl.me = VIEWER_ME;
  await page.route('**/api/**', handler);
  await page.route(/protocol\/openid-connect\/token/, (route) => {
    return route.fulfill({
      status: 200,
      json: { access_token: 'pkce-viewer-token', token_type: 'Bearer' },
    });
  });
  await page.route(/protocol\/openid-connect\/auth/, (route) => {
    const state = new URL(route.request().url()).searchParams.get('state') || '';
    const backToApp =
      appOrigin.value + '/?code=fake-pkce-code&state=' + encodeURIComponent(state);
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
  await page.goto('/index.html#access_token=viewer-token-abc');

  // The PKCE round-trip completes and the shell renders for the
  // non-admin user, signed in through /api/auth/me ...
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#user-name')).toHaveText('viewer1');
  expect(page.url()).not.toContain('access_token');
  expect(await page.evaluate(() => window.sessionStorage.getItem('aierp_token'))).toBe(
    'pkce-viewer-token',
  );
  await expect.poll(() => ctrl.meRequests.length).toBeGreaterThan(meCountBeforeViewer);
  const viewerMe = ctrl.meRequests[ctrl.meRequests.length - 1];
  expect(viewerMe.headers()['authorization']).toBe('Bearer pkce-viewer-token');

  // ... and no buffers fetch went out before the view is activated:
  // the Overview view (the default) loads on its own ...
  await expect.poll(() => ctrl.summaryGets).toBeGreaterThan(summaryGetsBeforeViewer);
  // ... and the Buffers screen has not asked for its data yet.
  expect(ctrl.planGets).toBe(planGetsBeforeViewer);
  expect(ctrl.zonesGets).toBe(zonesGetsBeforeViewer);

  // Activating the view for the viewer: the screen renders ...
  await page.click('.nav-btn[data-view="buffers"]');
  expect(page.url()).toContain('#/buffers');
  await expect(page.locator('#view-buffers')).toBeVisible();
  await expect.poll(() => ctrl.planGets).toBe(planGetsBeforeViewer + 1);
  await expect.poll(() => ctrl.zonesGets).toBe(zonesGetsBeforeViewer + 1);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(2);
  await expect(chips.locator('button').nth(1)).toHaveText('Order signals 1');

  // ... and the admin-only controls are absent — no Add buffer form,
  // no Remove buttons — while the page still renders.
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
