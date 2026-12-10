// Proving spec for AIERP issue #2040 — the Buffers view's
// "Planned adjustments" panel: while an adjustment's add or delete
// is out, the add form's six fields, its "Add adjustment" button,
// every line's Delete and every proposal's Use carry disabled, and
// a Use that still arrives types nothing in — a refusal then shows
// against the values that were sent, and a success clears only
// those.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes: the plan — two buffers, ITEM-A at
// WHOLESALE and ITEM-B at WH, the zones sizing both; the suggested
// buffers — one row, CAND-X at MAIN; the planned adjustments — one
// stored row, id 1, for every buffer, a factor of 1.5 from
// 2026-11-01 to 2026-11-30, with no note; the proposals — two
// lines, ITEM-A at WHOLESALE from 2026-12-01 to 2026-12-31, a
// factor of 1.2 against a forecast of 12 a day and an ADU of 10 a
// day with no existing factor, and ITEM-B at WH from 2027-01-01 to
// 2027-01-31, a factor of 0.8 against a forecast of 4 a day and an
// ADU of 5 a day with an existing factor of 1.5; the record — 3
// saved, 2 with a proposal, 1 taken, 1 below and 0 above; and the
// performance — one row, ITEM-A at WHOLESALE. A POST records its
// body and is held until the test answers it, as is the DELETE for
// id 1; a 404 for everything else. The sign-in goes through bootAs
// in app/tests/session.js, as an admin, at 1440x900, and every page
// error is recorded.
//
// Proves:
//   * the first Use types ITEM-A's values into the form — ITEM-A,
//     WHOLESALE, 2026-12-01, 2026-12-31, "1.2" and "Proposed from
//     the forecast: 12.0/day against 10.0/day";
//   * "Add adjustment" posts the six fields exactly, and while the
//     POST is out the six fields, "Add adjustment", both Use
//     buttons and the Delete are disabled;
//   * with the POST still out, a Use whose disabled attribute is
//     removed in the page and clicked types nothing in: the fields
//     keep ITEM-A's values and stay disabled;
//   * a 409 answer shows the server's detail in the form's error,
//     the fields keep ITEM-A's values, and the fields,
//     "Add adjustment", both Use buttons and the Delete are
//     enabled;
//   * the Delete's confirm sends the DELETE, which is held: while
//     it is out the six fields, "Add adjustment" and both Use
//     buttons are disabled;
//   * the DELETE's 204 answer, once the sections are read again,
//     leaves the six fields enabled with ITEM-A's values and both
//     Use buttons enabled; the second Use then types ITEM-B's
//     values;
//   * "Add adjustment" posts ITEM-B, and its 201 answer, once the
//     sections are read again, leaves the six fields empty and
//     enabled and both Use buttons enabled;
//   * the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2040 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// The add form's six fields, in the form's order.
const FIELD_NAMES = ['item_code', 'site_code', 'start_on', 'end_on', 'factor', 'note'];

// ITEM-A's values: the first proposal typed into the form.
const ITEM_A_VALUES = [
  'ITEM-A',
  'WHOLESALE',
  '2026-12-01',
  '2026-12-31',
  '1.2',
  'Proposed from the forecast: 12.0/day against 10.0/day',
];

// ITEM-B's values: the second proposal typed into the form.
const ITEM_B_VALUES = [
  'ITEM-B',
  'WH',
  '2027-01-01',
  '2027-01-31',
  '0.8',
  'Proposed from the forecast: 4.0/day against 5.0/day',
];

// The plan's two buffers, in the answer's order, shaped as in
// issue1925: ITEM-A at WHOLESALE in the red zone, its adjustment
// factor 1, and ITEM-B at WH over the top of green, its adjustment
// factor 1.5.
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
const CANDIDATES_ROWS = [
  {
    item_code: 'CAND-X',
    site_code: 'MAIN',
    abc_class: 'A',
    annual_value: 18500,
    dlt_days: 21,
    reason: 'A item with a lead time of a week or more',
  },
];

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

// The two proposals: ITEM-A at WHOLESALE from 2026-12-01 to
// 2026-12-31, a factor of 1.2 against a forecast of 12 a day and an
// ADU of 10 a day, with no existing factor; and ITEM-B at WH from
// 2027-01-01 to 2027-01-31, a factor of 0.8 against a forecast of 4
// a day and an ADU of 5 a day, with an existing factor of 1.5.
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
  {
    item_code: 'ITEM-B',
    site_code: 'WH',
    start_on: '2027-01-01',
    end_on: '2027-01-31',
    factor: 0.8,
    forecast_daily: 4,
    adu_base: 5,
    existing_factor: 1.5,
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

// Mock every /api/* call with ONE route handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
// The adjustments' list read answers the one stored row as a bare
// list; a POST records its body and is held until the test answers
// it, as is the DELETE for id 1. Records the read count and the
// held routes, so the spec can inspect and answer them.
async function mockAdjustmentsApi(page) {
  const api = {
    adjustmentGets: 0,
    posts: [],
    heldPosts: [],
    heldDeletes: [],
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
        return route.fulfill({ status: 200, json: { rows: deepCopy(CANDIDATES_ROWS) } });
      }
      if (pathname === '/api/ddmrp/adjustments') {
        api.adjustmentGets += 1;
        return route.fulfill({ status: 200, json: [deepCopy(STORED_ADJUSTMENT)] });
      }
      if (pathname === '/api/ddmrp/adjustments/proposals') {
        return route.fulfill({ status: 200, json: { proposals: deepCopy(PROPOSALS) } });
      }
      if (pathname === '/api/ddmrp/adjustments/record') {
        return route.fulfill({ status: 200, json: Object.assign({}, RECORD) });
      }
      if (pathname === '/api/ddmrp/performance') {
        return route.fulfill({ status: 200, json: { rows: [deepCopy(PERFORMANCE_ROW)] } });
      }
    }
    if (method === 'POST' && pathname === '/api/ddmrp/adjustments') {
      api.posts.push(request.postDataJSON());
      api.heldPosts.push(route);
      return; // held: the test answers it (the in-flight state)
    }
    if (method === 'DELETE' && pathname === '/api/ddmrp/adjustments/1') {
      api.heldDeletes.push(route);
      return; // held: the test answers it (the in-flight state)
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return api;
}

test('issue2040 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  await page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockAdjustmentsApi(page);
  await bootAs(page, '/#/buffers', 'admin');

  const section = page.locator('[data-testid="buffers-adjustments"]');
  const form = section.locator('[data-testid="buffers-adjust-add"]');
  const addButton = section.locator('[data-testid="buffers-adjust-submit"]');
  const useButtons = section.locator('[data-testid="buffers-adjust-use"]');
  const deleteButton = section.locator('[data-testid="buffers-adjust-delete"]');

  const field = (name) => form.locator('input[name="' + name + '"]');
  const sixFields = () => Promise.all(FIELD_NAMES.map((name) => field(name).inputValue()));
  const expectFieldsState = async (stateName) => {
    for (const name of FIELD_NAMES) {
      if (stateName === 'disabled') {
        await expect(field(name)).toBeDisabled();
      } else {
        await expect(field(name)).toBeEnabled();
      }
    }
  };

  // Wait until two Use buttons and one Delete show.
  await expect(useButtons).toHaveCount(2);
  await expect(deleteButton).toHaveCount(1);
  await expect(useButtons.first()).toBeVisible();
  await expect(useButtons.nth(1)).toBeVisible();
  await expect(deleteButton).toBeVisible();

  // The first Use types ITEM-A's values into the six fields.
  await useButtons.first().click();
  expect(await sixFields()).toEqual(ITEM_A_VALUES);

  // "Add adjustment" posts the six fields exactly.
  await addButton.click();
  await expect.poll(() => api.posts.length).toBe(1);
  expect(api.posts[0]).toEqual({
    item_code: 'ITEM-A',
    site_code: 'WHOLESALE',
    start_on: '2026-12-01',
    end_on: '2026-12-31',
    factor: 1.2,
    note: 'Proposed from the forecast: 12.0/day against 10.0/day',
  });

  // While the POST is out, the six fields, "Add adjustment", both
  // Use buttons and the Delete are disabled.
  await expectFieldsState('disabled');
  await expect(addButton).toBeDisabled();
  await expect(useButtons.first()).toBeDisabled();
  await expect(useButtons.nth(1)).toBeDisabled();
  await expect(deleteButton).toBeDisabled();

  // In the page, the second Use's disabled attribute is removed and
  // the button is clicked: with the POST still out it types nothing
  // in.
  await page.evaluate(() => {
    const buttons = document.querySelectorAll('[data-testid="buffers-adjust-use"]');
    buttons[1].removeAttribute('disabled');
    buttons[1].click();
  });
  expect(await sixFields()).toEqual(ITEM_A_VALUES);
  await expectFieldsState('disabled');

  // The POST is answered 409 with its detail.
  api.heldPosts[0].fulfill({
    status: 409,
    json: { detail: 'The window overlaps adjustment 1.' },
  });
  await expect(section.locator('[data-testid="buffers-adjust-error"]')).toHaveText(
    'The window overlaps adjustment 1.',
  );
  expect(await sixFields()).toEqual(ITEM_A_VALUES);

  // They, "Add adjustment", both Use buttons and the Delete are
  // enabled.
  await expectFieldsState('enabled');
  await expect(addButton).toBeEnabled();
  await expect(useButtons.first()).toBeEnabled();
  await expect(useButtons.nth(1)).toBeEnabled();
  await expect(deleteButton).toBeEnabled();

  // The Delete is clicked, then its confirm: the DELETE goes out
  // and is held until answered.
  await deleteButton.click();
  await section.locator('[data-testid="buffers-adjust-delete-confirm"]').click();
  await expect.poll(() => api.heldDeletes.length).toBe(1);

  // While the DELETE is out, the six fields, "Add adjustment" and
  // both Use buttons are disabled.
  await expectFieldsState('disabled');
  await expect(addButton).toBeDisabled();
  await expect(useButtons.first()).toBeDisabled();
  await expect(useButtons.nth(1)).toBeDisabled();

  // It is answered 204.
  api.heldDeletes[0].fulfill({ status: 204 });
  await expect.poll(() => api.adjustmentGets).toBe(2);

  // Once the sections are read again, the six fields are enabled and
  // read ITEM-A's values, and both Use buttons are enabled.
  await expectFieldsState('enabled');
  expect(await sixFields()).toEqual(ITEM_A_VALUES);
  await expect(useButtons.first()).toBeEnabled();
  await expect(useButtons.nth(1)).toBeEnabled();

  // The second Use types ITEM-B's values.
  await useButtons.nth(1).click();
  expect(await sixFields()).toEqual(ITEM_B_VALUES);

  // "Add adjustment" posts ITEM-B.
  await addButton.click();
  await expect.poll(() => api.posts.length).toBe(2);
  expect(api.posts[1].item_code).toBe('ITEM-B');

  // It is answered 201 with its body and id 2.
  api.heldPosts[1].fulfill({ status: 201, json: Object.assign({ id: 2 }, api.posts[1]) });
  await expect.poll(() => api.adjustmentGets).toBe(3);

  // Once the sections are read again, the six fields are empty and
  // enabled, and both Use buttons are enabled.
  for (const name of FIELD_NAMES) {
    await expect(field(name)).toBeEnabled();
    expect(await field(name).inputValue(), name).toBe('');
  }
  await expect(useButtons.first()).toBeEnabled();
  await expect(useButtons.nth(1)).toBeEnabled();

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
