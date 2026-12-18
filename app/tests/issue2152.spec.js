// Proving spec for AIERP issue #2152 — the Buffers screen's
// (#/buffers) empty state. With nothing designated — no plan row and
// no unsized zone row — the table region holds the shared empty
// state, alone, filling it and centred in it: the test id
// buffers-empty, exactly the class empty-state, its heading "No
// buffers yet" and, as its sentence, the admin's — "An item-site
// appears here, with its zones and signals, once you add it below or
// designate it under Suggested buffers." — for an admin, the other —
// "An item-site appears here, with its zones and signals, once an
// admin chooses to buffer it." — otherwise; it holds no link. The
// region carries the class is-empty while it holds the state, and a
// chip that matches no row still shows the table with no row, never
// the state.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/auth/me answers the identity bootAs signed in as
// (the admin for the first four steps, the user for the last), so
// loadMe succeeds and the role-dependent copy and the Add buffer
// form are visible; GET /api/ddmrp/plan answers {"as_of", "rows": …,
// "summary"} with the rows the test sets next, and is counted, and
// GET /api/ddmrp/zones answers {"as_of", "rows": …} the same way —
// no rows in either at first; every other call answers 404
// {"detail": "Not Found"}, the three sections' reads among them.
//
// The pass signs in as an admin through bootAs from
// app/tests/session.js on #/buffers at 1440x900, and records every
// page error: it checks the state, shown alone in the table region
// with the admin's sentence, the region more than 200 px tall with
// the state filling it and its parts centred in it, and the Add
// buffer form starting below the region; then one sized row with no
// signal and no alert, ITEM-B at WH, which the table shows alone,
// the state gone and the region no longer is-empty; the Order
// signals chip matching no row, which leaves the table with no body
// row and no state; no rows again, with the chip still pressed,
// which shows the state again, with the admin's sentence; and a
// fresh sign-in as a user, whose state carries the other sentence
// and whose screen holds no Add buffer form. The page raises no
// error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2152 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs, signedInAs } = require('./session');

// The freeform pass walks several states in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The shared empty state's texts, as the view shows them.
const EMPTY_TITLE = 'No buffers yet';
const EMPTY_TEXT_ADMIN =
  'An item-site appears here, with its zones and signals, once you add it below or designate it under Suggested buffers.';
const EMPTY_TEXT_VIEWER =
  'An item-site appears here, with its zones and signals, once an admin chooses to buffer it.';

// The one sized row: ITEM-B at WH, no signal and no alert.
function sizedRow() {
  return {
    item_code: 'ITEM-B',
    site_code: 'WH',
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
    notes: [],
  };
}

test('issue2152 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The mock's state: the identity the auth read answers with —
  // bootAs's, the admin's now, the user's for the last step — the
  // plan and zone rows the reads answer, and the reads' counts.
  const ctrl = {
    me: signedInAs({ sub: 'ca-admin', username: 'ca-admin', roles: ['admin'] }),
    planRows: [],
    zoneRows: [],
    planGets: 0,
    zonesGets: 0,
  };

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes: GET /api/auth/me answers the identity
  // bootAs signed in as, GET /api/ddmrp/plan answers the plan's
  // rows and summary (each read counted), GET /api/ddmrp/zones the
  // zone rows, every other call 404 {"detail": "Not Found"}, the
  // three sections' reads among them.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/auth/me') {
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ctrl.me)),
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/plan') {
      ctrl.planGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-10-29',
          rows: JSON.parse(JSON.stringify(ctrl.planRows)),
          summary: { signals: 0, stocked_out: 0, critical: 0, low: 0 },
        },
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/ddmrp/zones') {
      ctrl.zonesGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-10-29',
          rows: JSON.parse(JSON.stringify(ctrl.zoneRows)),
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/buffers', 'admin');

  const region = page.locator('#buffers-root .bf-table-region');
  const table = page.locator('#buffers-root [data-testid="buffers-table"]');

  // The state, given the sentence it should read: it shows in the
  // table region, visible, with exactly the shared empty state's
  // class, its heading and its sentence exactly as given, and no
  // link; the region's children, each read as its test id or else
  // its first class, are only the state; the region carries
  // is-empty; there is no table, and the chips and Refresh are
  // visible. Polled until it holds.
  async function checkEmptyState(sentence) {
    const state = region.locator('[data-testid="buffers-empty"]');
    await expect(state).toBeVisible();
    await expect(state).toHaveClass('empty-state');
    await expect(state.locator('h2.empty-state-title')).toHaveText(EMPTY_TITLE);
    await expect(state.locator('p.empty-state-text')).toHaveText(sentence);
    await expect(state.locator('a')).toHaveCount(0);
    const regionChildren = () =>
      page.evaluate(() => {
        const el = document.querySelector('#buffers-root .bf-table-region');
        if (!el) {
          return null;
        }
        return Array.prototype.map.call(el.children, (child) => {
          const testId = child.getAttribute('data-testid');
          if (testId) {
            return testId;
          }
          const classes = String(child.className || '')
            .split(/\s+/)
            .filter(Boolean);
          return classes.length > 0 ? classes[0] : '';
        });
      });
    await expect.poll(regionChildren).toEqual(['buffers-empty']);
    await expect(region).toHaveClass('bf-table-region is-empty');
    await expect(table).toHaveCount(0);
    await expect(page.locator('#buffers-root [data-testid="buffers-filter"]')).toBeVisible();
    await expect(page.locator('#buffers-root [data-testid="buffers-refresh"]')).toBeVisible();
  }

  /* ---------------------- an admin, nothing designated ------------------- */
  // The plan has been read, and the state shows, with the
  // admin's sentence.
  await expect.poll(() => ctrl.planGets).toBe(1);
  await checkEmptyState(EMPTY_TEXT_ADMIN);
  expect(pageErrors).toEqual([]);

  // The region's content box is more than 200 px tall, and the
  // state's height is more than 90% of it; the state's parts, taken
  // together, are centred within 10% across the region and within
  // 10% down it.
  const fill = await page.evaluate(() => {
    const el = document.querySelector('#buffers-root .bf-table-region');
    const state = el.querySelector('[data-testid="buffers-empty"]');
    const regionRect = el.getBoundingClientRect();
    const stateRect = state.getBoundingClientRect();
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const part of state.querySelectorAll('.empty-state-title, .empty-state-text')) {
      const rect = part.getBoundingClientRect();
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
    return {
      regionHeight: regionRect.height,
      regionWidth: regionRect.width,
      stateHeight: stateRect.height,
      across: Math.abs((left + right) / 2 - (regionRect.left + regionRect.width / 2)),
      down: Math.abs((top + bottom) / 2 - (regionRect.top + regionRect.height / 2)),
    };
  });
  expect(fill.regionHeight).toBeGreaterThan(200);
  expect(fill.stateHeight).toBeGreaterThan(0.9 * fill.regionHeight);
  expect(fill.across).toBeLessThanOrEqual(0.1 * fill.regionWidth);
  expect(fill.down).toBeLessThanOrEqual(0.1 * fill.regionHeight);

  // The Add buffer form starts below the region.
  const below = await page.evaluate(() => {
    const el = document.querySelector('#buffers-root .bf-table-region');
    const form = document.querySelector('#buffers-root [data-testid="buffers-add"]');
    if (!el || !form) {
      return null;
    }
    return {
      regionBottom: el.getBoundingClientRect().bottom,
      formTop: form.getBoundingClientRect().top,
    };
  });
  expect(below.formTop).toBeGreaterThanOrEqual(below.regionBottom);
  expect(pageErrors).toEqual([]);

  /* ------------------------------ one designation ------------------------ */
  // The plan and the zones answer one sized row with no signal and
  // no alert, ITEM-B at WH, and Refresh reads them: the table shows
  // its one row, there is no state, and the region does not carry
  // is-empty.
  const row = sizedRow();
  ctrl.planRows = [row];
  ctrl.zoneRows = [row];
  await page.click('#buffers-root [data-testid="buffers-refresh"]');
  await expect.poll(() => ctrl.planGets).toBe(2);
  await expect.poll(() => ctrl.zonesGets).toBe(2);
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('#buffers-root [data-testid="buffers-empty"]')).toHaveCount(0);
  await expect(region).toHaveClass('bf-table-region');
  expect(pageErrors).toEqual([]);

  /* ------------------------ a chip that matches no row -------------------- */
  // The Order signals chip, clicked and pressed: the row carries no
  // signal, so the table stays, with no body row, and there is no
  // state.
  const signalsChip = page.locator(
    '#buffers-root [data-testid="buffers-filter"] [data-filter="signals"]',
  );
  await signalsChip.click();
  await expect(signalsChip).toHaveAttribute('aria-pressed', 'true');
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(0);
  await expect(page.locator('#buffers-root [data-testid="buffers-empty"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------------------ nothing designated again ---------------------- */
  // With the chip still pressed, the plan and the zones answer no
  // rows, and Refresh reads them: the state shows again, with the
  // admin's sentence.
  ctrl.planRows = [];
  ctrl.zoneRows = [];
  await page.click('#buffers-root [data-testid="buffers-refresh"]');
  await expect.poll(() => ctrl.planGets).toBe(3);
  await expect.poll(() => ctrl.zonesGets).toBe(3);
  await expect(signalsChip).toHaveAttribute('aria-pressed', 'true');
  await checkEmptyState(EMPTY_TEXT_ADMIN);
  expect(pageErrors).toEqual([]);

  /* ------------------------------- not an admin --------------------------- */
  // The session storage is cleared, and the test signs in through
  // bootAs as a user on /index.html#/buffers, a fresh load: the
  // plan is read again, and the state shows with the other
  // sentence. There is no Add buffer form.
  const planGetsBeforeUser = ctrl.planGets;
  ctrl.me = signedInAs({ sub: 'ca-user', username: 'ca-user', roles: ['user'] });
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  await bootAs(page, '/index.html#/buffers', 'user');
  await expect.poll(() => ctrl.planGets).toBe(planGetsBeforeUser + 1);
  await checkEmptyState(EMPTY_TEXT_VIEWER);
  await expect(page.locator('#buffers-root [data-testid="buffers-add"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
