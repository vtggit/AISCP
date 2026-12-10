// Proving spec for AIERP issue #2037 — the Buffers screen's two
// admin forms keep their typed values across rebuilds: the Add
// buffer form's two codes live in the view's state
// (app/js/buffers.js), copied in by the view's root input listener
// from the first keystroke on, so every rebuild re-types them —
// the add's own included and a failed add's — and a successful add
// clears them; the Planned adjustments add form's six-field draft
// (app/js/buffers-adjustments.js) follows each keystroke the same
// way, so a rebuild before the save keeps what was typed.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the plan — two buffers, ITEM-A at WHOLESALE
// in the red zone with an adjustment factor of 1, and ITEM-B at WH
// over the top of green with an adjustment factor of 1.5, the zones
// sizing both, shaped as in app/tests/issue1925.spec.js; the
// suggested buffers — one row, CAND-X at MAIN; the planned
// adjustments — one stored row, id 1, for every buffer, a factor of
// 1.5 from 2026-11-01 to 2026-11-30, with no note; the proposals —
// one line, ITEM-A at WHOLESALE from 2026-12-01 to 2026-12-31, a
// factor of 1.2 against a forecast of 12 a day and an ADU of 10 a
// day, with no existing factor; the record — 3 saved, 2 with a
// proposal, 1 taken, 1 below and 0 above; the performance — one
// row, ITEM-A at WHOLESALE; and PUT /api/ddmrp/buffers, which
// records its body and answers 404 with the detail "item site not
// found" for the site S9, and 200 with its body otherwise. A 404
// for everything else. The sign-in goes through bootAs in
// app/tests/session.js, as an admin, at 1440x900, and every page
// error is recorded.
//
// Proves:
//   * the Plan adjustment form's six fields and the Add buffer
//     form's two codes, all typed with page.fill, survive every
//     rebuild that follows — the stored adjustment's Delete and its
//     Cancel, the "Order signals" chip (aria-pressed "true"), the
//     "All" chip, and the failed add, whose error line reads "item
//     site not found" and whose PUT's body is { "item_code":
//     "ITEM-9", "site_code": "S9" };
//   * with the Add buffer's site changed to WHOLESALE, a second PUT
//     goes out, the error line is gone, the Add buffer's fields are
//     empty, and the Plan adjustment form's item and note still
//     read ITEM-A and "Promo week";
//   * ITEM-Z typed into the Plan adjustment form's item survives
//     the "On-hand alerts" chip (aria-pressed "true"), and the Add
//     buffer's item is still empty; the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2037 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// The plan's two buffers, in the answer's order: ITEM-A at
// WHOLESALE in the red zone, its adjustment factor 1 (no badge),
// and ITEM-B at WH over the top of green, its adjustment factor
// 1.5 — shaped as in app/tests/issue1925.spec.js.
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

// The one stored adjustment: id 1, for every buffer, a factor of
// 1.5 from 2026-11-01 to 2026-11-30, with no note.
const STORED_ADJUSTMENT = {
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

// The one performance row: ITEM-A at WHOLESALE over 90 observed
// days, 40% in red, 30% in yellow, 20% in green, 10% over, 5.0%
// stocked out.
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

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// PUT /api/ddmrp/buffers records its body and answers 404 with the
// detail "item site not found" for the site S9, 200 with its body
// otherwise; every other path answers 404.
async function mockBuffersApi(page) {
  const api = { puts: [] };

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
          json: deepCopy([STORED_ADJUSTMENT]),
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
    }
    if (method === 'PUT' && pathname === '/api/ddmrp/buffers') {
      const body = request.postDataJSON();
      api.puts.push(body);
      if (body.site_code === 'S9') {
        return route.fulfill({
          status: 404,
          json: { detail: 'item site not found' },
        });
      }
      return route.fulfill({ status: 200, json: body });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

test('issue2037 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockBuffersApi(page);
  page.setViewportSize({ width: 1440, height: 900 });
  await bootAs(page, '/#/buffers', 'admin');

  const addForm = page.locator('[data-testid="buffers-add"]');
  const adjustForm = page.locator('[data-testid="buffers-adjust-add"]');
  const section = page.locator('[data-testid="buffers-adjustments"]');
  const addError = page.locator('[data-testid="buffers-add-error"]');
  const chip = (filter) => page.locator('.bf-chip[data-filter="' + filter + '"]');
  const typed = {
    adjustItem: adjustForm.locator('input[name="item_code"]'),
    adjustSite: adjustForm.locator('input[name="site_code"]'),
    adjustStart: adjustForm.locator('input[name="start_on"]'),
    adjustEnd: adjustForm.locator('input[name="end_on"]'),
    adjustFactor: adjustForm.locator('input[name="factor"]'),
    adjustNote: adjustForm.locator('input[name="note"]'),
    addItem: addForm.locator('input[name="item_code"]'),
    addSite: addForm.locator('input[name="site_code"]'),
  };

  // All eight fields read as typed: the Plan adjustment form's six,
  // then the Add buffer form's two.
  const expectAllEightTyped = async () => {
    await expect(typed.adjustItem).toHaveValue('ITEM-A');
    await expect(typed.adjustSite).toHaveValue('WHOLESALE');
    await expect(typed.adjustStart).toHaveValue('2026-12-01');
    await expect(typed.adjustEnd).toHaveValue('2026-12-31');
    await expect(typed.adjustFactor).toHaveValue('1.4');
    await expect(typed.adjustNote).toHaveValue('Promo week');
    await expect(typed.addItem).toHaveValue('ITEM-9');
    await expect(typed.addSite).toHaveValue('S9');
  };

  // Once the plan's table shows, the admin's two forms are up.
  await expect(page.locator('[data-testid="buffers-table"]')).toBeVisible();
  await expect(addForm).toBeVisible();
  await expect(adjustForm).toBeVisible();

  // The Plan adjustment form's six fields, typed ...
  await typed.adjustItem.fill('ITEM-A');
  await typed.adjustSite.fill('WHOLESALE');
  await typed.adjustStart.fill('2026-12-01');
  await typed.adjustEnd.fill('2026-12-31');
  await typed.adjustFactor.fill('1.4');
  await typed.adjustNote.fill('Promo week');
  // ... then the Add buffer form's two codes.
  await typed.addItem.fill('ITEM-9');
  await typed.addSite.fill('S9');

  // The stored adjustment's Delete opens its confirm ...
  await section.locator('[data-testid="buffers-adjust-delete"]').click();
  await expect(section.locator('.bf-confirm-msg')).toHaveText(
    'Delete this adjustment?',
  );
  // ... and all eight fields read as typed.
  await expectAllEightTyped();
  // Its Cancel closes the confirm.
  await section.locator('[data-testid="buffers-adjust-delete-cancel"]').click();
  await expect(section.locator('.bf-confirm-msg')).toHaveCount(0);

  // The "Order signals" chip is pressed and reads aria-pressed
  // "true", and all eight fields read as typed.
  await chip('signals').click();
  await expect(chip('signals')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectAllEightTyped();
  // The "All" chip is pressed again.
  await chip('all').click();
  await expect(chip('all')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // "Add buffer" is submitted: one PUT with the typed pair, and the
  // 404's detail shows in the error line.
  await addForm.locator('[data-testid="buffers-add-submit"]').click();
  await expect.poll(() => api.puts).toHaveLength(1);
  expect(api.puts[0]).toEqual({ item_code: 'ITEM-9', site_code: 'S9' });
  await expect(addError).toHaveText('item site not found');
  // The failed add's rebuild keeps every typed field.
  await expectAllEightTyped();

  // The Add buffer's site changed to WHOLESALE and the form
  // submitted: a second PUT goes out, the error line is gone, and
  // the Add buffer's fields are empty.
  await typed.addSite.fill('WHOLESALE');
  await addForm.locator('[data-testid="buffers-add-submit"]').click();
  await expect.poll(() => api.puts).toHaveLength(2);
  expect(api.puts[1]).toEqual({ item_code: 'ITEM-9', site_code: 'WHOLESALE' });
  await expect(addError).toHaveCount(0);
  await expect(typed.addItem).toHaveValue('');
  await expect(typed.addSite).toHaveValue('');
  // The Plan adjustment form's item and note still read as typed.
  await expect(typed.adjustItem).toHaveValue('ITEM-A');
  await expect(typed.adjustNote).toHaveValue('Promo week');

  // ITEM-Z typed into the Plan adjustment form's item, and the
  // "On-hand alerts" chip pressed ...
  await typed.adjustItem.fill('ITEM-Z');
  await chip('alerts').click();
  await expect(chip('alerts')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // ... the Plan adjustment's item reads ITEM-Z, and the Add
  // buffer's item is still empty.
  await expect(typed.adjustItem).toHaveValue('ITEM-Z');
  await expect(typed.addItem).toHaveValue('');

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
