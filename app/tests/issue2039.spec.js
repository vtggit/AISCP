// Proving spec for AIERP issue #2039 — the Buffers view keeps the
// admin's place across its rebuilds: the scroll region's top and the
// table region's sideways are read from the old elements before each
// rebuild, except while the table region shows the skeleton (a
// reload's skeleton is shorter than the table, and the browser would
// cut the region's scroll to fit it), and put back on the new ones
// after it; a pressed chip is the one deliberate move, back to the
// region's top; the focus is followed by its name — the tag, the
// data-testid, the nearest ancestor's data-testid and the
// data-filter, data-key, data-id, data-index, data-item, data-site
// and name attributes, compared value by value — with a text field's
// caret; and sign-out forgets the place, so the next session opens
// at the top.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the plan — twelve rows, ITEM-A to ITEM-L at
// site WH, the first six with an order signal; the zones — their
// twelve, each sized and status "ok"; the candidates — one row,
// CAND-X at MAIN, and CAND-Y from its second read on; the
// performance — ITEM-A at WH, and ITEM-B from its second read on;
// the stored adjustments — one, id 1, for every buffer, a factor of
// 1.5 from 2026-11-01 to 2026-11-30; the proposals — one, ITEM-A at
// WH from 2026-12-01 to 2026-12-31, a factor of 1.2, a forecast of
// 12 a day against an ADU of 10 a day; and the record. A 404 for
// everything else. The second candidates read, the second
// performance read and the third plan read are each held until the
// test releases them. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, at 1440x600, and every page
// error is recorded.
//
// Proves:
//   * the Use button, scrolled into view (the region's top more than
//     100), types the proposal into the adjustment form, and its
//     rebuild keeps the region's scroll and the button's focus;
//   * a refresh's rebuilds — the held candidates' release included —
//     keep the region's scroll and the seventh row's Remove focus;
//   * the note field, typed to "Promo" with the caret two characters
//     back, keeps the focus, the caret and the scroll across the
//     held performance's release, so typing "X" reads "ProXmo";
//   * a refresh scrolled to the bottom, its table region on the
//     skeleton while the plan read is held, comes back at the
//     bottom once the twelve rows are back;
//   * a pressed chip shows its rows from the region's top (0) and
//     keeps the focus;
//   * at 600x900 the table region's sideways scroll survives the
//     stored adjustment's Delete and its Cancel;
//   * sign-out, the region at its bottom (more than 400), signs in
//     again with the region at its top once the twelve rows are
//     back;
//   * after a full reload as a non-admin (role 'user'), the page
//     still renders its twelve rows with the admin-only controls
//     absent; the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2039 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs, signIn } = require('./session');

test.setTimeout(90000);

const deepCopy = (value) => JSON.parse(JSON.stringify(value));

// The plan: twelve rows, ITEM-A to ITEM-L at site WH, the first six
// with an order signal.
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];
const PLAN_ROWS = LETTERS.map((letter, index) => ({
  item_code: 'ITEM-' + letter,
  site_code: 'WH',
  red: 10,
  yellow: 20,
  green: 30,
  top_of_red: 10,
  top_of_yellow: 30,
  top_of_green: 60,
  net_flow: 12 + index,
  planning_zone: index % 3 === 2 ? 'yellow' : 'green',
  order_signal: index < 6,
  suggested_order_units: index < 6 ? 24 : null,
  on_hand: 48 - index,
  on_hand_status: index === 11 ? 'low' : 'ok',
  planning_priority_pct: 20 + index,
  adjustment_factor: 1,
}));

// The zones: the twelve plan buffers, each sized and "ok".
const ZONE_ROWS = PLAN_ROWS.map((row) => ({
  item_code: row.item_code,
  site_code: row.site_code,
  status: 'ok',
  red: row.red,
  yellow: row.yellow,
  green: row.green,
  top_of_red: row.top_of_red,
  top_of_yellow: row.top_of_yellow,
  top_of_green: row.top_of_green,
}));

// The candidates: CAND-X at MAIN at first, CAND-Y from the second
// read on.
const CANDIDATE_X = {
  item_code: 'CAND-X',
  site_code: 'MAIN',
  abc_class: 'A',
  annual_value: 18500,
  dlt_days: 21,
  reason: 'A item with a lead time of a week or more',
};
const CANDIDATE_Y = {
  item_code: 'CAND-Y',
  site_code: 'MAIN',
  abc_class: 'B',
  annual_value: 9200,
  dlt_days: 14,
  reason: 'B item with a lead time of a week or more',
};

// The performance: ITEM-A at WH at first, ITEM-B from the second
// read on.
const PERFORMANCE_A = {
  item_code: 'ITEM-A',
  site_code: 'WH',
  days_observed: 90,
  red_pct: 40,
  yellow_pct: 30,
  green_pct: 20,
  over_pct: 10,
  stocked_out_pct: 5.0,
};
const PERFORMANCE_B = {
  item_code: 'ITEM-B',
  site_code: 'WH',
  days_observed: 90,
  red_pct: 25,
  yellow_pct: 35,
  green_pct: 30,
  over_pct: 10,
  stocked_out_pct: 2.5,
};

// The one stored adjustment: id 1, every buffer, 2026-11-01 to
// 2026-11-30, a factor of 1.5.
const STORED_ADJUSTMENT = {
  id: 1,
  item_code: null,
  site_code: null,
  start_on: '2026-11-01',
  end_on: '2026-11-30',
  factor: 1.5,
  note: null,
};

// The one proposal: ITEM-A at WH, 2026-12-01 to 2026-12-31, a
// factor of 1.2, a forecast of 12 a day against an ADU of 10 a day.
const PROPOSAL = {
  item_code: 'ITEM-A',
  site_code: 'WH',
  start_on: '2026-12-01',
  end_on: '2026-12-31',
  factor: 1.2,
  forecast_daily: 12,
  adu_base: 10,
  existing_factor: null,
};

// The record for the stored adjustments.
const RECORD = { saved: 1, with_proposal: 1, taken: 0, below: 0, above: 0 };

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// The second candidates read, the second performance read and the
// third plan read are held until the test releases them; records the
// held routes, so the spec can answer them.
async function mockBuffersApi(page) {
  const api = {
    heldPlan: null,
    heldCandidates: null,
    heldPerformance: null,
  };

  const handler = (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const method = request.method();
    if (method === 'GET') {
      if (pathname === '/api/ddmrp/plan') {
        api.planGets = (api.planGets || 0) + 1;
        if (api.planGets === 3) {
          api.heldPlan = route;
          return; // held: the test answers it
        }
        return route.fulfill({ status: 200, json: { rows: deepCopy(PLAN_ROWS) } });
      }
      if (pathname === '/api/ddmrp/zones') {
        return route.fulfill({ status: 200, json: { rows: deepCopy(ZONE_ROWS) } });
      }
      if (pathname === '/api/ddmrp/candidates') {
        api.candidatesGets = (api.candidatesGets || 0) + 1;
        if (api.candidatesGets === 2) {
          api.heldCandidates = route;
          return; // held: the test answers it
        }
        const rows =
          api.candidatesGets === 1 ? [CANDIDATE_X] : [CANDIDATE_X, CANDIDATE_Y];
        return route.fulfill({ status: 200, json: { rows: deepCopy(rows) } });
      }
      if (pathname === '/api/ddmrp/performance') {
        api.performanceGets = (api.performanceGets || 0) + 1;
        if (api.performanceGets === 2) {
          api.heldPerformance = route;
          return; // held: the test answers it
        }
        const rows =
          api.performanceGets === 1 ? [PERFORMANCE_A] : [PERFORMANCE_A, PERFORMANCE_B];
        return route.fulfill({ status: 200, json: { rows: deepCopy(rows) } });
      }
      if (pathname === '/api/ddmrp/adjustments') {
        return route.fulfill({ status: 200, json: [deepCopy(STORED_ADJUSTMENT)] });
      }
      if (pathname === '/api/ddmrp/adjustments/proposals') {
        return route.fulfill({ status: 200, json: { proposals: [deepCopy(PROPOSAL)] } });
      }
      if (pathname === '/api/ddmrp/adjustments/record') {
        return route.fulfill({ status: 200, json: Object.assign({}, RECORD) });
      }
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

test('issue2039 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockBuffersApi(page);
  await page.setViewportSize({ width: 1440, height: 600 });
  await bootAs(page, '/#/buffers', 'admin');

  const region = page.locator('#buffers-root .bf-scroll');
  const tableRegion = page.locator('#buffers-root .bf-table-region');
  const removes = page.locator('[data-testid="buffers-remove"]');
  const regionTop = () => region.evaluate((el) => el.scrollTop);
  const regionLeft = () => tableRegion.evaluate((el) => el.scrollLeft);

  // A scroll "is kept": it reads within 1 of its value before.
  const expectKept = async (read, before) => {
    await expect
      .poll(async () => Math.abs((await read()) - before) <= 1, { timeout: 5000 })
      .toBeTruthy();
  };

  // Scrolls a control into view. After a load or a Refresh the reads
  // the test does not hold (the adjustments, the proposals and the
  // record) can still land, and each rebuilds the view: a control
  // taken away in the middle of its scroll is found again.
  const scrollTo = (locator) =>
    expect(async () => {
      await locator.scrollIntoViewIfNeeded({ timeout: 2000 });
    }).toPass({ timeout: 10000 });

  // The first load: the twelve rows' Remove buttons, the one Use,
  // the one Designate and the one performance bar, and the region
  // can scroll more than 400 pixels.
  await expect(removes).toHaveCount(12);
  await expect(page.locator('[data-testid="buffers-adjust-use"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="buffers-designate"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="buffers-perf-bar"]')).toHaveCount(1);
  await expect
    .poll(() => region.evaluate((el) => el.scrollHeight - el.clientHeight))
    .toBeGreaterThan(400);

  // The Use button, scrolled into view (the region's top more than
  // 100), is clicked: the adjustment form's item reads ITEM-A, the
  // region's scroll is kept, and the button has the focus.
  const useButton = page.locator('[data-testid="buffers-adjust-use"]');
  await scrollTo(useButton);
  const useTop = await regionTop();
  expect(useTop).toBeGreaterThan(100);
  await useButton.click();
  await expect(
    page.locator('[data-testid="buffers-adjust-add"] input[name="item_code"]'),
  ).toHaveValue('ITEM-A');
  await expectKept(regionTop, useTop);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement ===
          document.querySelector('[data-testid="buffers-adjust-use"]'),
      ),
    )
    .toBeTruthy();

  // Refresh: once the twelve rows are back and the candidates read
  // is held, the seventh row's Remove is scrolled into view and
  // focused.
  await page.click('[data-testid="buffers-refresh"]');
  await expect(removes).toHaveCount(12);
  await expect.poll(() => api.heldCandidates, { timeout: 5000 }).toBeTruthy();
  const removeSeven = removes.nth(6);
  await scrollTo(removeSeven);
  await removeSeven.focus();
  const sevenTop = await regionTop();

  // The candidates read released: two Designate buttons show, the
  // seventh row's Remove has the focus, and the region's scroll is
  // kept.
  api.heldCandidates.fulfill({
    status: 200,
    json: { rows: deepCopy([CANDIDATE_X, CANDIDATE_Y]) },
  });
  await expect(page.locator('[data-testid="buffers-designate"]')).toHaveCount(2);
  await expectKept(regionTop, sevenTop);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const all = document.querySelectorAll('[data-testid="buffers-remove"]');
        return document.activeElement === all[6];
      }),
    )
    .toBeTruthy();

  // The note field, scrolled into view, typed to "Promo" with the
  // caret moved two characters left.
  const note = page.locator('[data-testid="buffers-adjust-add"] input[name="note"]');
  await scrollTo(note);
  await note.fill('Promo');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  const noteTop = await regionTop();

  // The performance read released: two performance bars show, the
  // note field has the focus, the region's scroll is kept, and
  // typing "X" makes the field read "ProXmo".
  await expect.poll(() => api.heldPerformance, { timeout: 5000 }).toBeTruthy();
  api.heldPerformance.fulfill({
    status: 200,
    json: { rows: deepCopy([PERFORMANCE_A, PERFORMANCE_B]) },
  });
  await expect(page.locator('[data-testid="buffers-perf-bar"]')).toHaveCount(2);
  await expectKept(regionTop, noteTop);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement ===
          document.querySelector('[data-testid="buffers-adjust-add"] input[name="note"]'),
      ),
    )
    .toBeTruthy();
  await page.keyboard.type('X');
  await expect(note).toHaveValue('ProXmo');

  // The region scrolled to its bottom (more than 400) and Refresh
  // clicked: while the plan read is held, the table region shows the
  // skeleton; the read released, the region's scroll is kept.
  await region.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const bottomTop = await regionTop();
  expect(bottomTop).toBeGreaterThan(400);
  await page.click('[data-testid="buffers-refresh"]');
  await expect(tableRegion.locator('.bf-skel-wrap')).toBeVisible();
  await expect.poll(() => api.heldPlan, { timeout: 5000 }).toBeTruthy();
  api.heldPlan.fulfill({ status: 200, json: { rows: deepCopy(PLAN_ROWS) } });
  await expect(removes).toHaveCount(12);
  await expectKept(regionTop, bottomTop);

  // The signals chip: six rows, the region at its top (0), and the
  // chip has the focus.
  const signalsChip = page.locator('[data-testid="buffers-filter"] [data-filter="signals"]');
  await signalsChip.click();
  await expect(removes).toHaveCount(6);
  expect(await regionTop()).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement ===
          document.querySelector('[data-testid="buffers-filter"] [data-filter="signals"]'),
      ),
    )
    .toBeTruthy();

  // The region scrolled to 200 and the all chip: twelve rows, the
  // region at its top, and that chip has the focus.
  await region.evaluate((el) => {
    el.scrollTop = 200;
  });
  const allChip = page.locator('[data-testid="buffers-filter"] [data-filter="all"]');
  await allChip.click();
  await expect(removes).toHaveCount(12);
  expect(await regionTop()).toBe(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement ===
          document.querySelector('[data-testid="buffers-filter"] [data-filter="all"]'),
      ),
    )
    .toBeTruthy();

  // At 600x900 the table region can scroll sideways more than 100
  // pixels; scrolled to its far right, the stored adjustment's
  // Delete opens its confirm and its Cancel closes it, the sideways
  // scroll kept after each.
  await page.setViewportSize({ width: 600, height: 900 });
  await expect
    .poll(() => tableRegion.evaluate((el) => el.scrollWidth - el.clientWidth))
    .toBeGreaterThan(100);
  await tableRegion.evaluate((el) => {
    el.scrollLeft = el.scrollWidth - el.clientWidth;
  });
  const farLeft = await regionLeft();
  await page.click('[data-testid="buffers-adjust-delete"]');
  await expect(page.locator('[data-testid="buffers-adjust-delete-confirm"]')).toBeVisible();
  await expectKept(regionLeft, farLeft);
  await page.click('[data-testid="buffers-adjust-delete-cancel"]');
  await expect(page.locator('[data-testid="buffers-adjust-delete-confirm"]')).toHaveCount(0);
  await expectKept(regionLeft, farLeft);

  // At 1440x600 the region is scrolled to its bottom (more than
  // 400) and sign-out: once the sign-in form shows, the sign-in
  // again, the Buffers view if it is not the one shown, and once
  // the twelve rows are back the region is at its top.
  await page.setViewportSize({ width: 1440, height: 600 });
  await region.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const signOutTop = await regionTop();
  expect(signOutTop).toBeGreaterThan(400);
  await page.click('#signout-button');
  await expect(page.locator('#signin-form')).toBeVisible();
  await signIn(page, { token: 'dev-admin-token', username: 'ca-admin' });
  const shown = await page.evaluate(() => {
    const section = document.querySelector('.view.is-active');
    return section ? section.getAttribute('data-view') : null;
  });
  if (shown !== 'buffers') {
    await page.click('.nav-btn[data-view="buffers"]');
  }
  await expect(removes).toHaveCount(12);
  expect(await regionTop()).toBe(0);

  // A full reload as a non-admin (role 'user'): the signed-in
  // session is wiped so the reload starts signed out, and the page
  // still renders its twelve rows with the admin-only controls
  // absent.
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  await page.reload();
  await bootAs(page, '/#/buffers', 'user');
  await expect(page.locator('[data-testid="buffers-table"]')).toBeVisible();
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(12);
  await expect(page.locator('[data-testid="buffers-add"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-remove"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-designate"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-adjust-use"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="buffers-adjust-delete"]')).toHaveCount(0);

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
