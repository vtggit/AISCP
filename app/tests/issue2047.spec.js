// Proving spec for AIERP issue #2047 — while the Demand view's
// "Current overrides" panel (app/js/demand-overrides.js) has a save
// or a withdrawal out, the open form's Cancel and every Override and
// Withdraw button are disabled as well, and a click on one does
// nothing: the request cannot be called back, and its answer must
// land in the form that sent it.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): GET
// /api/forecast answers one row (item A at site S1, of the smooth
// class, its overridden_buckets following the stored rows) and the
// handler keeps the stored rows, with none at first; GET
// /api/forecast/by-key answers its detail with twelve 30-day forecast
// periods from 2026-10-10, each at a statistical 10, a period whose
// newest stored row is an override carrying that row's quantity as
// its effective_quantity and 30 override_days; GET
// /api/forecast/overrides answers the stored rows, newest first, each
// with applies true only when it is an override and the newest row of
// its period; GET /api/demand-signals answers []; and the two POSTs,
// /api/forecast/overrides and /api/forecast/overrides/withdrawals,
// are each held until the test releases them — the first save answers
// 422 with the detail "period_start must be the first day of a
// current forecast period" and stores nothing, the second save stores
// an override row and answers 201, and the withdrawal stores a
// withdrawal row and answers 201. Everything else answers 404. The
// sign-in goes through bootAs in app/tests/session.js, as an admin on
// #/demand at 1440x900, and every page error is recorded.
//
// Proves:
//   * the detail: .d-detail-title reads "A · S1", twelve enabled
//     Override buttons show and .d-overrides-note reads "No overrides
//     for this item-site.";
//   * the first save: the 2026-11-09 Override opens its form under
//     that period's row, and with 90 and "Promo week" typed, "Save"
//     — while out — leaves "Save" and "Cancel" disabled and none of
//     the twelve Override buttons enabled, and a forced click on
//     "Cancel" and a forced click on the 2026-12-09 Override change
//     nothing, the form still under 2026-11-09 with 90 and "Promo
//     week"; released, the form's error reads the refusal and the
//     form keeps 90 and "Promo week", and "Cancel", "Save" and the
//     twelve Override buttons are enabled;
//   * the second save: "Save" again sends exactly {item_code: "A",
//     site_code: "S1", period_start: "2026-11-09", quantity: 90,
//     reason: "Promo week"}, with no Override button enabled while it
//     is out; released, the form closes, one stored row shows for
//     2026-11-09 and its "Withdraw" button and the twelve Override
//     buttons are enabled;
//   * the withdrawal: the row's "Withdraw" opens its form, and with
//     "No longer needed" typed, "Withdraw" — while out — leaves the
//     send button and "Cancel" and the row's "Withdraw" disabled and
//     no Override button enabled, and a forced click on the "Cancel"
//     and a forced click on the 2026-12-09 Override change nothing,
//     the withdrawal form still open with "No longer needed" and no
//     override form; released, the withdrawal form closes, no stored
//     row shows, .d-overrides-note reads "No overrides for this
//     item-site." and the twelve Override buttons are enabled;
//   * the withdrawal's body is exactly {item_code: "A", site_code:
//     "S1", period_start: "2026-11-09", reason: "No longer needed"},
//     two saves were sent, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2047 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

const AS_OF = '2026-10-09';

// The twelve 30-day forecast periods from 2026-10-10.
const PERIODS = (() => {
  const periods = [];
  let start = Date.parse('2026-10-10T00:00:00Z');
  for (let i = 0; i < 12; i += 1) {
    periods.push({ start: isoDay(start), end: isoDay(start + 29 * DAY) });
    start += 30 * DAY;
  }
  return periods;
})();

// The period's end, from its start.
const periodEnd = (periodStart) => {
  const period = PERIODS.find((entry) => entry.start === periodStart);
  return period ? period.end : null;
};

// Twelve 30-day history buckets ending the day before the first
// forecast period, oldest first.
function historyBuckets(count) {
  const buckets = [];
  let end = Date.parse('2026-10-09T00:00:00Z');
  for (let i = 0; i < count; i += 1) {
    const start = end - 29 * DAY;
    buckets.unshift({
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity: 10,
    });
    end = start - DAY;
  }
  return buckets;
}

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. The handler
// keeps the stored rows — none at first — newest first, and the reads
// follow them: a save stores an override row, a withdrawal stores a
// withdrawal row. The two POSTs are each held until release() lets
// one go: the first save answers 422 with the refusal and stores
// nothing, the second save answers 201, and the withdrawal answers 201.
// Everything else answers 404.
async function mockApi(page) {
  const api = {
    saves: [],
    withdrawals: [],
  };
  const held = [];
  const stored = []; // the stored rows, newest first
  let nextId = 1;

  // The stored rows are newest first, so the first match is the
  // period's newest row.
  const newestRowFor = (periodStart) => {
    for (const row of stored) {
      if (row.period_start === periodStart) {
        return row;
      }
    }
    return null;
  };

  // The periods whose newest stored row is an override.
  const overriddenPeriods = () =>
    PERIODS.filter((period) => {
      const row = newestRowFor(period.start);
      return !!row && row.kind === 'override';
    });

  const backtest = { mae: 2.25, baseline_mae: 3.0, wape: 0.2, bias: -0.05 };

  // The one list row: item A at site S1, of the smooth class, its
  // overridden_buckets following the stored rows.
  const listAnswer = () => ({
    item_code: 'A',
    site_code: 'S1',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    total_forecast: 120,
    overridden_buckets: overriddenPeriods().length,
    backtest,
  });

  // The by-key detail: twelve 30-day forecast periods from 2026-10-10,
  // each at a statistical 10; a period whose newest stored row is an
  // override carries that row's quantity as its effective_quantity
  // and 30 override_days.
  const byKeyAnswer = () => {
    const forecast = PERIODS.map((period) => {
      const bucket = {
        bucket_start: period.start,
        bucket_end: period.end,
        quantity: 10,
        override_days: 0,
      };
      const row = newestRowFor(period.start);
      if (row && row.kind === 'override') {
        bucket.effective_quantity = row.quantity;
        bucket.override_days = 30;
      }
      return bucket;
    });
    return {
      item_code: 'A',
      site_code: 'S1',
      as_of: AS_OF,
      demand_class: 'smooth',
      method: 'ses',
      params: { alpha: 0.3 },
      history_buckets: 12,
      total_forecast: 120,
      overridden_buckets: overriddenPeriods().length,
      correction: null,
      forecast,
      backtest,
      arithmetic:
        'ses: forecast = final level 10.0, repeated for each of the 12 buckets (120.0 units)',
      history: historyBuckets(12),
    };
  };

  // The stored rows as the overrides read answers them: newest first,
  // each with applies true only when it is an override and the newest
  // row of its period.
  const storedAnswer = () =>
    stored.map((row) =>
      Object.assign({}, row, {
        applies: row.kind === 'override' && newestRowFor(row.period_start).id === row.id,
      }),
    );

  const hold = (route, kind, body) =>
    new Promise((resolve) => {
      held.push({ route, kind, body, resolve });
    });

  // Let the next held POST go: the first save is refused and stores
  // nothing, the second save stores an override row, and the
  // withdrawal stores a withdrawal row.
  const release = () => {
    const next = held.shift();
    if (!next) {
      return;
    }
    if (next.kind === 'save' && api.saves.length === 1) {
      next.route.fulfill({
        status: 422,
        json: { detail: 'period_start must be the first day of a current forecast period' },
      });
      next.resolve();
      return;
    }
    if (next.kind === 'save') {
      stored.unshift({
        id: nextId++,
        kind: 'override',
        item_code: next.body.item_code,
        site_code: next.body.site_code,
        period_start: next.body.period_start,
        period_end: periodEnd(next.body.period_start),
        quantity: next.body.quantity,
        reason: next.body.reason,
        created_by_name: 'ca-admin',
        created_at: '2026-12-10T09:00:00Z',
      });
    } else {
      stored.unshift({
        id: nextId++,
        kind: 'withdrawal',
        item_code: next.body.item_code,
        site_code: next.body.site_code,
        period_start: next.body.period_start,
        period_end: periodEnd(next.body.period_start),
        reason: next.body.reason,
        created_by_name: 'ca-admin',
        created_at: '2026-12-10T09:30:00Z',
      });
    }
    next.route.fulfill({ status: 201, json: storedAnswer()[0] });
    next.resolve();
  };

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname === '/api/forecast') {
      return route.fulfill({ status: 200, json: [listAnswer()] });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/by-key') {
      return route.fulfill({ status: 200, json: byKeyAnswer() });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/overrides') {
      return route.fulfill({ status: 200, json: storedAnswer() });
    }
    if (method === 'GET' && url.pathname === '/api/demand-signals') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'POST' && url.pathname === '/api/forecast/overrides') {
      const body = JSON.parse(request.postData() || 'null');
      api.saves.push(body);
      return hold(route, 'save', body);
    }
    if (method === 'POST' && url.pathname === '/api/forecast/overrides/withdrawals') {
      const body = JSON.parse(request.postData() || 'null');
      api.withdrawals.push(body);
      return hold(route, 'withdrawal', body);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  return { api, release };
}

// "The form under a period": the [data-testid="override-form"] in the
// table row right after the row whose Override button carries that
// data-period-start.
function formUnder(page, periodStart) {
  const periodRow = page.locator(
    'tr:has([data-testid="override-open"][data-period-start="' + periodStart + '"])',
  );
  return periodRow
    .locator('xpath=following-sibling::tr[1]')
    .locator('[data-testid="override-form"]');
}

test('issue2047 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const { api, release } = await mockApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // --- The detail ----------------------------------------------------
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(12);
  await expect(page.locator('.d-overrides-note')).toHaveText('No overrides for this item-site.');

  // --- The first save: out, refused, the form keeps what was typed ---
  await page.click('[data-testid="override-open"][data-period-start="2026-11-09"]');
  const form = formUnder(page, '2026-11-09');
  await expect(form).toHaveCount(1);
  await page.fill('[data-testid="override-quantity"]', '90');
  await page.fill('[data-testid="override-reason"]', 'Promo week');
  await expect(page.locator('[data-testid="override-save"]')).toBeEnabled();
  await page.click('[data-testid="override-save"]');
  await expect.poll(() => api.saves.length).toBe(1);

  // While the save is out: "Save" and "Cancel" are disabled, and no
  // Override button is enabled.
  await expect(form.locator('[data-testid="override-save"]')).toBeDisabled();
  await expect(form.locator('[data-testid="override-cancel"]')).toBeDisabled();
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(0);

  // A forced click on "Cancel" and a forced click on the 2026-12-09
  // Override change nothing: one form shows, under 2026-11-09, with
  // 90 and "Promo week".
  await form.locator('[data-testid="override-cancel"]').click({ force: true });
  await page.click('[data-testid="override-open"][data-period-start="2026-12-09"]', {
    force: true,
  });
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(1);
  await expect(form).toHaveCount(1);
  await expect(form.locator('[data-testid="override-quantity"]')).toHaveValue('90');
  await expect(form.locator('[data-testid="override-reason"]')).toHaveValue('Promo week');

  // Released: the refusal shows in the form, which keeps 90 and
  // "Promo week", and the buttons are live again.
  release();
  await expect(form.locator('[data-testid="override-error"]')).toHaveText(
    'period_start must be the first day of a current forecast period',
  );
  await expect(form.locator('[data-testid="override-quantity"]')).toHaveValue('90');
  await expect(form.locator('[data-testid="override-reason"]')).toHaveValue('Promo week');
  await expect(form.locator('[data-testid="override-cancel"]')).toBeEnabled();
  await expect(form.locator('[data-testid="override-save"]')).toBeEnabled();
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(12);

  // --- The second save: out, stored ----------------------------------
  await form.locator('[data-testid="override-save"]').click();
  await expect.poll(() => api.saves.length).toBe(2);
  expect(api.saves[1]).toEqual({
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-11-09',
    quantity: 90,
    reason: 'Promo week',
  });
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(0);

  // Released: the form closes, the stored row shows, and its
  // "Withdraw" button and the twelve Override buttons are enabled.
  release();
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);
  const storedRow = page.locator('[data-testid="override-row"]');
  await expect(storedRow).toHaveCount(1);
  await expect(storedRow).toHaveAttribute('data-period-start', '2026-11-09');
  await expect(storedRow.locator('[data-testid="override-withdraw"]')).toBeEnabled();
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(12);

  // --- The withdrawal: out, stored -----------------------------------
  await storedRow.locator('[data-testid="override-withdraw"]').click();
  await expect(page.locator('[data-testid="withdraw-form"]')).toHaveCount(1);
  await page.fill('[data-testid="withdraw-reason"]', 'No longer needed');
  await expect(page.locator('[data-testid="withdraw-save"]')).toBeEnabled();
  await page.click('[data-testid="withdraw-save"]');
  await expect.poll(() => api.withdrawals.length).toBe(1);

  // While the withdrawal is out: the send button, "Cancel" and the
  // row's "Withdraw" are disabled, and no Override button is enabled.
  await expect(page.locator('[data-testid="withdraw-save"]')).toBeDisabled();
  await expect(page.locator('[data-testid="withdraw-cancel"]')).toBeDisabled();
  await expect(page.locator('[data-testid="override-withdraw"]')).toBeDisabled();
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(12);
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(0);

  // A forced click on the "Cancel" and a forced click on the
  // 2026-12-09 Override change nothing: the withdrawal form shows
  // with "No longer needed", and no override form shows.
  await page.click('[data-testid="withdraw-cancel"]', { force: true });
  await page.click('[data-testid="override-open"][data-period-start="2026-12-09"]', {
    force: true,
  });
  await expect(page.locator('[data-testid="withdraw-form"]')).toHaveCount(1);
  await expect(page.locator('[data-testid="withdraw-reason"]')).toHaveValue('No longer needed');
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);

  // Released: the withdrawal form closes, no stored row shows, and
  // the twelve Override buttons are enabled.
  release();
  await expect(page.locator('[data-testid="withdraw-form"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(0);
  await expect(page.locator('.d-overrides-note')).toHaveText('No overrides for this item-site.');
  await expect(page.locator('[data-testid="override-open"]:not([disabled])')).toHaveCount(12);

  // --- The sent writes -----------------------------------------------
  expect(api.withdrawals).toEqual([
    {
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-11-09',
      reason: 'No longer needed',
    },
  ]);
  expect(api.saves.length).toBe(2);
  expect(pageErrors).toEqual([]);
});
