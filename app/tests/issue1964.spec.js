// Proving spec for AIERP issue #1964 — the Demand view's "Current
// overrides" section, with the admin's override and withdrawal forms,
// moves out of the view (app/js/demand.js) into a panel of its own,
// app/js/demand-overrides.js, loaded before the view and registered on
// window.DemandPanels under the name "overrides" as an object with the
// nine functions attach, render, load, reset, closeForms, click,
// input, periodAction and periodForm. The view keeps the
// admin decision — GET /api/auth/me once per view load, only a user
// whose roles include "admin" sees the panel's controls — and hands
// the panels more of the host (isBucket, overrideDays,
// closeOpenForms); the "Forecast periods" table's "Action" column and
// the row under it come from the registered panels that have a
// periodAction(bucket) (and periodForm(bucket)), and
// panelHtml('overrides', detail) renders after "Proposed correction",
// where "Current overrides" used to render. The view works without
// the module whose script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires), and the mock records each
// by-key read, each overrides read with its query, and each save and
// withdrawal body: the list holds one forecast row, item A at site
// S1 with as_of 2026-10-09; its by-key detail has no correction,
// twelve history buckets and three forecast periods — 2026-10-10 to
// 2026-11-08 at a statistical 100, overridden to 120; 2026-11-09 to
// 2026-12-08 at 50; 2026-12-09 to 2027-01-07 at 60. The stored
// overrides answer holds a superseded row for the first period at
// 110, the first period's current row — id 11, 120, "Trade show", by
// "Pat Admin" at 2026-10-01 09:30 UTC — and a row for the completed
// period 2026-09-10 to 2026-10-09, id 12, at 80. A save answers 201
// with the stored row, and from then on the second period is
// overridden to 75 and the stored rows include its row — id 13, 75,
// "Promo week" — while a save for the third period answers 422 with
// the detail "Quantity too large for this period."; a withdrawal
// answers 201, and from then on the first period is back to 100 and
// its row no longer applies. The demand signals read answers an empty
// list, and everything else gets a 404. The sign-in goes through
// bootAs in app/tests/session.js, on #/demand at 1440x900, and every
// page error is recorded.
//
// Proves:
//   * as an admin, with the module: window.DemandPanels.overrides has
//     the nine functions; "Current overrides" comes right after
//     "Proposed correction" and right before "Demand signals", lists
//     the completed period's row then the first period's row — only
//     the first period's row has a "Withdraw" button, and it reads
//     "2026-10-10 – 2026-11-08", "120", "Trade show" and "Pat Admin
//     · 2026-10-01 09:30 UTC" — and one overrides read has gone out,
//     for A at S1 with limit 200; the periods table has the headers
//     "Period", "Statistical", "Effective", "Coverage" and "Action"
//     and an "Override" button in each of its three rows; the first
//     period's "Override" opens the form in the row right under the
//     first period's row, with the quantity "120" and "Save"
//     disabled; with the "Add signal" form also open, the override
//     form's "Cancel" closes both and nothing is sent; the second
//     period's form opens with "50", and with "75" and
//     " Promo week " typed, "Save" sends
//     {item_code: "A", site_code: "S1", period_start:
//     "2026-11-09", quantity: 75, reason: "Promo week"} — the form
//     closes, the detail and the overrides are read again once each,
//     the new row is listed third, and the focus is on the second
//     period's "Override" button; the third period's form, with
//     "5000" and "Big order" typed, shows "Quantity too large for
//     this period." after "Save", stays open with what was typed,
//     and its "Cancel" closes it; the first period's row's
//     "Withdraw" opens its form with the send button disabled, and
//     with " No longer needed " typed it sends {item_code: "A",
//     site_code: "S1", period_start: "2026-10-10", reason:
//     "No longer needed"} — the form closes, the overrides are read
//     again, the first period's row leaves the list, and the focus
//     is on the periods table; the page raises no error;
//   * as a user without the admin role: a second page signs in with
//     the role "user" — the two rows are listed, the periods table
//     has no "Action" header, there is no "Override" button and no
//     "Withdraw" button, and the page raises no error;
//   * without the module: a third page, as an admin, aborts its
//     request for js/demand-overrides.js — A's detail shows
//     "Demand signals" and its three periods, the periods table has
//     no "Action" header and no "Override" button, "Current
//     overrides" is absent, there is no window.DemandPanels.overrides
//     and no overrides read goes out; the page raises no error;
//   * the view's source, read from disk, declares none of the 19
//     functions the module takes over, names none of
//     OVERRIDES_LOADING, OVERRIDES_NONE, OVERRIDES_NOT_AVAILABLE and
//     overridesSeq, neither declares nor assigns any of the 11
//     fields the module keeps on the view's state, and lists
//     'overrides' in PANEL_NAMES before 'signals' and 'empirical';
//     app/index.html loads js/demand-overrides.js before js/demand.js
//     — the placement checks allow other elements and sections around
//     these, so a later change to this view need not edit the proof.
//
// Code inside page.evaluate uses only values written inside that
// callback or passed to it as plain data.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1964 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass boots three pages and drives two forms through
// their refusals; give slow CI runners room without weakening the
// assertions.
test.setTimeout(120000);

const EM_DASH = '\u2014';
const AS_OF = '2026-10-09';

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day buckets ending on 2026-10-09, oldest first.
function historyBuckets(count, quantities) {
  const starts = [];
  const ends = [];
  let end = Date.UTC(2026, 9, 9);
  for (let i = 0; i < count; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * 86400000;
    starts.unshift(isoDay(start));
    end = start - 86400000;
  }
  const buckets = [];
  for (let i = 0; i < count; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// The by-key detail for A at S1: no correction, twelve history
// buckets and three forecast periods — the first at a statistical
// 100, overridden to 120; the second at 50; the third at 60.
const DETAIL_BASE = {
  item_code: 'A',
  site_code: 'S1',
  as_of: AS_OF,
  demand_class: 'smooth',
  method: 'ses',
  params: { alpha: 0.3 },
  history_buckets: 12,
  total_forecast: 210,
  total_effective_forecast: 210,
  overridden_buckets: 1,
  correction: null,
  forecast: [
    {
      bucket_start: '2026-10-10',
      bucket_end: '2026-11-08',
      quantity: 100,
      effective_quantity: 120,
      override_days: 30,
    },
    {
      bucket_start: '2026-11-09',
      bucket_end: '2026-12-08',
      quantity: 50,
      override_days: 0,
    },
    {
      bucket_start: '2026-12-09',
      bucket_end: '2027-01-07',
      quantity: 60,
      override_days: 0,
    },
  ],
  backtest: { mae: 2.5, baseline_mae: 3.0, wape: 0.2, bias: -0.05 },
  arithmetic:
    'ses: forecast = final level 70.0, repeated for each of the 3 buckets (210.0 units)',
  history: historyBuckets(12, [10, 12, 9, 11]),
};

// The stored overrides: a superseded row for the first period at
// 110, the first period's current row — id 11, 120, "Trade show", by
// "Pat Admin" at 2026-10-01 09:30 UTC — and a row for the completed
// period 2026-09-10 to 2026-10-09, id 12, at 80.
const OVERRIDES_INITIAL = [
  {
    id: 10,
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-10-10',
    period_end: '2026-11-08',
    quantity: 110,
    reason: 'Earlier call',
    applies: false,
    created_by_name: 'Pat Admin',
    created_at: '2026-09-25T08:00:00Z',
  },
  {
    id: 11,
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-10-10',
    period_end: '2026-11-08',
    quantity: 120,
    reason: 'Trade show',
    applies: true,
    created_by_name: 'Pat Admin',
    created_at: '2026-10-01T09:30:00Z',
  },
  {
    id: 12,
    item_code: 'A',
    site_code: 'S1',
    period_start: '2026-09-10',
    period_end: '2026-10-09',
    quantity: 80,
    reason: 'Autumn',
    applies: true,
    created_by_name: 'Pat Admin',
    created_at: '2026-08-12T09:00:00Z',
  },
];

// The one forecast row, item A at site S1.
const ROWS = [
  {
    item_code: 'A',
    site_code: 'S1',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    total_forecast: 210,
    overridden_buckets: 1,
    backtest: { mae: 2.5, baseline_mae: 3.0, wape: 0.2, bias: -0.05 },
  },
];

// The by-key answer for A at S1, with the state the saves and the
// withdrawal moved it to.
function detailFor(item, site, api) {
  if (item !== 'A' || site !== 'S1') {
    return null;
  }
  const detail = JSON.parse(JSON.stringify(DETAIL_BASE));
  if (api.secondPeriodSaved) {
    detail.forecast[1].effective_quantity = 75;
    detail.forecast[1].override_days = 30;
  }
  if (api.firstPeriodWithdrawn) {
    detail.forecast[0].effective_quantity = 100;
    detail.forecast[0].override_days = 0;
  }
  return detail;
}

// The stored rows, with the state the saves and the withdrawal moved
// them to: a save adds the second period's row — id 13, 75,
// "Promo week" — and a withdrawal stops the first period's row from
// applying.
function storedOverrides(api) {
  const rows = JSON.parse(JSON.stringify(OVERRIDES_INITIAL));
  if (api.secondPeriodSaved) {
    rows.push({
      id: 13,
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-11-09',
      period_end: '2026-12-08',
      quantity: 75,
      reason: 'Promo week',
      applies: true,
      created_by_name: 'Pat Admin',
      created_at: '2026-10-05T10:00:00Z',
    });
  }
  if (api.firstPeriodWithdrawn) {
    rows.forEach((row) => {
      if (row.id === 11) {
        row.applies = false;
      }
    });
  }
  return rows;
}

// The /api/** mocks for one page: the list, the by-key detail, the
// stored overrides — read and written — and the demand signals read,
// a 404 for anything else. api records each by-key read, each
// overrides read with its query, and each save and withdrawal body,
// and the pass steers the stored state through its flags. The caller
// registers this before bootAs's auth routes.
async function mockDemandApi(page) {
  const api = {
    byKeyReads: [],
    overrideReads: [],
    saves: [],
    withdrawals: [],
    secondPeriodSaved: false,
    firstPeriodWithdrawn: false,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method();
    if (pathname === '/api/forecast' && method === 'GET') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ROWS)) });
    }
    if (pathname === '/api/forecast/by-key' && method === 'GET') {
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      api.byKeyReads.push({
        item,
        site,
        includeCorrection: url.searchParams.get('include_correction'),
      });
      const detail = detailFor(item, site, api);
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: detail });
    }
    if (pathname === '/api/forecast/overrides' && method === 'GET') {
      api.overrideReads.push({
        item: url.searchParams.get('item_code'),
        site: url.searchParams.get('site_code'),
        limit: url.searchParams.get('limit'),
      });
      return route.fulfill({ status: 200, json: storedOverrides(api) });
    }
    if (pathname === '/api/forecast/overrides' && method === 'POST') {
      const body = JSON.parse(request.postData());
      api.saves.push(body);
      if (body.period_start === '2026-12-09') {
        return route.fulfill({
          status: 422,
          json: { detail: 'Quantity too large for this period.' },
        });
      }
      api.secondPeriodSaved = true;
      return route.fulfill({
        status: 201,
        json: Object.assign({}, body, { id: 13, applies: true }),
      });
    }
    if (pathname === '/api/forecast/overrides/withdrawals' && method === 'POST') {
      const body = JSON.parse(request.postData());
      api.withdrawals.push(body);
      api.firstPeriodWithdrawn = true;
      return route.fulfill({ status: 201, json: body });
    }
    if (pathname === '/api/demand-signals' && method === 'GET') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The detail pane's section headings, in the pane's order.
function detailHeadings(page) {
  return () =>
    page.evaluate(() => {
      const inner = document.querySelector('.d-detail-inner');
      if (!inner) {
        return null;
      }
      return Array.from(inner.querySelectorAll(':scope > section')).map((section) => {
        const heading = section.querySelector('h3');
        return heading ? heading.textContent : null;
      });
    });
}

test('issue1964 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  // --- As an admin, with the module --------------------------------------
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  // The module registered itself on window.DemandPanels under the
  // name "overrides" with the nine functions the view calls through.
  const registered = await page.evaluate(() => {
    const panel = window.DemandPanels && window.DemandPanels.overrides;
    if (!panel) {
      return null;
    }
    return [
      'attach',
      'render',
      'load',
      'reset',
      'closeForms',
      'click',
      'input',
      'periodAction',
      'periodForm',
    ].map((name) => typeof panel[name] === 'function');
  });
  expect(registered).toEqual([true, true, true, true, true, true, true, true, true]);

  // A is the first row, so it is chosen when the view opens.
  await expect(page.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // The section: its place, and its rows — the completed period's row
  // first, then the first period's row.
  const headings = await detailHeadings(page)();
  expect(headings).not.toBeNull();
  const overridesIndex = headings.indexOf('Current overrides');
  expect(overridesIndex).toBeGreaterThan(0);
  expect(headings[overridesIndex - 1]).toBe('Proposed correction');
  expect(headings[overridesIndex + 1]).toBe('Demand signals');
  await expect(page.locator('[data-testid="demand-correction-none"]')).toHaveText(
    'No correction proposed.',
  );

  const overrideRows = page.locator('[data-testid="override-row"]');
  await expect(overrideRows).toHaveCount(2);
  await expect(overrideRows.first()).toHaveAttribute('data-period-start', '2026-09-10');
  const firstPeriodRow = page.locator(
    '[data-testid="override-row"][data-period-start="2026-10-10"]',
  );
  await expect(firstPeriodRow.locator('.d-ovr-dates')).toHaveText(
    '2026-10-10 \u2013 2026-11-08',
  );
  await expect(firstPeriodRow.locator('.d-ovr-qty')).toHaveText('120');
  await expect(firstPeriodRow.locator('.d-ovr-reason')).toHaveText('Trade show');
  await expect(firstPeriodRow.locator('.d-ovr-who')).toHaveText(
    'Pat Admin \u00b7 2026-10-01 09:30 UTC',
  );

  // Only the first period's row has a "Withdraw" button: the
  // completed period's row has none.
  await expect(page.locator('[data-testid="override-withdraw"]')).toHaveCount(1);
  await expect(
    page
      .locator('[data-testid="override-row"][data-period-start="2026-09-10"]')
      .locator('[data-testid="override-withdraw"]'),
  ).toHaveCount(0);
  await expect(firstPeriodRow.locator('[data-testid="override-withdraw"]')).toHaveCount(1);

  // One overrides read has gone out, for A at S1 with limit 200.
  expect(api.overrideReads).toEqual([{ item: 'A', site: 'S1', limit: '200' }]);

  // The periods table: the "Action" header and an "Override" button
  // in each of its three rows.
  const headers = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="demand-periods"] thead th')).map(
      (th) => th.textContent,
    ),
  );
  expect(headers).toEqual(['Period', 'Statistical', 'Effective', 'Coverage', 'Action']);
  await expect(page.locator('[data-testid="demand-period"]')).toHaveCount(3);
  await expect(
    page.locator('[data-testid="demand-period"] [data-testid="override-open"]'),
  ).toHaveCount(3);

  // The form: the first period's "Override" opens it in the row right
  // under the first period's row, with the quantity "120" and
  // "Save" disabled.
  await page.click(
    '[data-testid="demand-period"][data-period-start="2026-10-10"] [data-testid="override-open"]',
  );
  const form = page.locator('[data-testid="override-form"]');
  await expect(form).toHaveCount(1);
  const formUnderPeriodRow = await page.evaluate(() => {
    const period = document.querySelector(
      '[data-testid="demand-period"][data-period-start="2026-10-10"]',
    );
    const next = period ? period.nextElementSibling : null;
    return !!next && next.querySelector('[data-testid="override-form"]') !== null;
  });
  expect(formUnderPeriodRow).toBe(true);
  await expect(page.locator('[data-testid="override-quantity"]')).toHaveValue('120');
  await expect(page.locator('[data-testid="override-save"]')).toBeDisabled();

  // Cancel: with the "Add signal" form also open, the override
  // form's "Cancel" closes both, and nothing is sent.
  await page.click('[data-testid="demand-signal-add"]');
  await expect(page.locator('[data-testid="demand-signal-form"]')).toBeVisible();
  await page.click('[data-testid="override-cancel"]');
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signal-form"]')).toHaveCount(0);
  expect(api.saves).toEqual([]);
  expect(api.withdrawals).toEqual([]);

  // A save: the second period's form opens with "50"; "75" and
  // " Promo week " typed, "Save" sends the trimmed body.
  await page.click(
    '[data-testid="demand-period"][data-period-start="2026-11-09"] [data-testid="override-open"]',
  );
  await expect(page.locator('[data-testid="override-quantity"]')).toHaveValue('50');
  await page.fill('[data-testid="override-quantity"]', '75');
  await page.fill('[data-testid="override-reason"]', ' Promo week ');
  await expect(page.locator('[data-testid="override-save"]')).toBeEnabled();
  await page.click('[data-testid="override-save"]');

  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);
  expect(api.saves).toEqual([
    {
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-11-09',
      quantity: 75,
      reason: 'Promo week',
    },
  ]);
  // The detail and the overrides are read again, once each.
  await expect.poll(() => api.byKeyReads.length).toBe(2);
  await expect.poll(() => api.overrideReads.length).toBe(2);
  // The new row is listed third, and the periods table shows the
  // override.
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(3);
  await expect(
    page.locator('[data-testid="override-row"]').nth(2),
  ).toHaveAttribute('data-period-start', '2026-11-09');
  const secondPeriodRow = page.locator(
    '[data-testid="demand-period"][data-period-start="2026-11-09"]',
  );
  await expect(secondPeriodRow.locator('.d-p-eff')).toHaveText('75');
  await expect(secondPeriodRow.locator('.d-p-cov')).toHaveText('Overridden');
  // The focus is on the second period's "Override" button.
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active && active.getAttribute('data-testid') === 'override-open'
          ? active.getAttribute('data-period-start')
          : null;
      }),
    )
    .toBe('2026-11-09');

  // A refusal: the third period's form, with "5000" and "Big order"
  // typed, shows the server's message after "Save" and stays open
  // with what was typed; its "Cancel" closes it.
  await page.click(
    '[data-testid="demand-period"][data-period-start="2026-12-09"] [data-testid="override-open"]',
  );
  await page.fill('[data-testid="override-quantity"]', '5000');
  await page.fill('[data-testid="override-reason"]', 'Big order');
  await page.click('[data-testid="override-save"]');
  await expect(page.locator('[data-testid="override-error"]')).toHaveText(
    'Quantity too large for this period.',
  );
  await expect(page.locator('[data-testid="override-form"]')).toBeVisible();
  await expect(page.locator('[data-testid="override-quantity"]')).toHaveValue('5000');
  await expect(page.locator('[data-testid="override-reason"]')).toHaveValue('Big order');
  expect(api.saves).toEqual([
    {
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-11-09',
      quantity: 75,
      reason: 'Promo week',
    },
    {
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-12-09',
      quantity: 5000,
      reason: 'Big order',
    },
  ]);
  await page.click('[data-testid="override-cancel"]');
  await expect(page.locator('[data-testid="override-form"]')).toHaveCount(0);

  // A withdrawal: the first period's row's "Withdraw" opens its form
  // with the send button disabled; " No longer needed " typed, it
  // sends the trimmed body.
  await page.click(
    '[data-testid="override-row"][data-period-start="2026-10-10"] [data-testid="override-withdraw"]',
  );
  await expect(page.locator('[data-testid="withdraw-form"]')).toBeVisible();
  await expect(page.locator('[data-testid="withdraw-save"]')).toBeDisabled();
  await page.fill('[data-testid="withdraw-reason"]', ' No longer needed ');
  await expect(page.locator('[data-testid="withdraw-save"]')).toBeEnabled();
  await page.click('[data-testid="withdraw-save"]');

  await expect(page.locator('[data-testid="withdraw-form"]')).toHaveCount(0);
  expect(api.withdrawals).toEqual([
    {
      item_code: 'A',
      site_code: 'S1',
      period_start: '2026-10-10',
      reason: 'No longer needed',
    },
  ]);
  // The overrides are read again, and the first period's row leaves
  // the list.
  await expect.poll(() => api.overrideReads.length).toBe(3);
  await expect(
    page.locator('[data-testid="override-row"][data-period-start="2026-10-10"]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-testid="override-row"]')).toHaveCount(2);
  // The first period is back to 100.
  const firstPeriodAfter = page.locator(
    '[data-testid="demand-period"][data-period-start="2026-10-10"]',
  );
  await expect(firstPeriodAfter.locator('.d-p-stat')).toHaveText('100');
  await expect(firstPeriodAfter.locator('.d-p-eff')).toHaveText(EM_DASH);
  // The focus is on the periods table.
  await expect
    .poll(async () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active ? active.getAttribute('data-testid') : null;
      }),
    )
    .toBe('demand-periods');
  expect(pageErrors).toEqual([]);

  // --- As a user without the admin role ------------------------------------
  const userPage = await page.context().newPage();
  const userErrors = [];
  userPage.on('pageerror', (error) => userErrors.push(String(error)));
  const userApi = await mockDemandApi(userPage);
  await bootAs(userPage, '/#/demand', 'user');
  await expect(userPage.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // The two rows are listed, but the view is read-only: no "Action"
  // header, no "Override" button, no "Withdraw" button.
  await expect(userPage.locator('[data-testid="override-row"]')).toHaveCount(2);
  const userHeaders = await userPage.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="demand-periods"] thead th')).map(
      (th) => th.textContent,
    ),
  );
  expect(userHeaders).toEqual(['Period', 'Statistical', 'Effective', 'Coverage']);
  await expect(userPage.locator('[data-testid="override-open"]')).toHaveCount(0);
  await expect(userPage.locator('[data-testid="override-withdraw"]')).toHaveCount(0);
  expect(userApi.overrideReads).toHaveLength(1);
  expect(userErrors).toEqual([]);

  // --- Without the module ----------------------------------------------------
  // A third page, as an admin, aborts its request for
  // js/demand-overrides.js.
  const barePage = await page.context().newPage();
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  const bareApi = await mockDemandApi(barePage);
  await barePage.route('**/js/demand-overrides.js', (route) => route.abort());
  await bootAs(barePage, '/#/demand', 'admin');
  await expect(barePage.locator('.d-detail-title')).toHaveText('A \u00b7 S1');

  // A's detail shows "Demand signals" and its three periods.
  await expect(barePage.locator('[data-testid="demand-signals"]')).toBeVisible();
  await expect(barePage.locator('[data-testid="demand-period"]')).toHaveCount(3);
  // The periods table has no "Action" header and no "Override"
  // button.
  const bareHeaders = await barePage.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="demand-periods"] thead th')).map(
      (th) => th.textContent,
    ),
  );
  expect(bareHeaders).toEqual(['Period', 'Statistical', 'Effective', 'Coverage']);
  await expect(barePage.locator('[data-testid="override-open"]')).toHaveCount(0);
  // "Current overrides" is absent.
  await expect(barePage.locator('[data-testid="demand-overrides"]')).toHaveCount(0);
  const bareHeadings = await detailHeadings(barePage)();
  expect(bareHeadings).not.toBeNull();
  expect(bareHeadings).not.toContain('Current overrides');
  // There is no window.DemandPanels.overrides, and no overrides read
  // went out.
  const barePanel = await barePage.evaluate(
    () => !!(window.DemandPanels && window.DemandPanels.overrides),
  );
  expect(barePanel).toBe(false);
  expect(bareApi.overrideReads).toEqual([]);
  expect(bareErrors).toEqual([]);

  // --- The view's source -------------------------------------------------------
  // The view on disk declares none of the 19 functions the module
  // takes over ...
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'demand.js'), 'utf8');
  const movedFunctions = [
    'initialQuantityFor',
    'bucketForPeriod',
    'parseQuantity',
    'overrideDraftValid',
    'withdrawDraftValid',
    'overrideSendDisabled',
    'withdrawSendDisabled',
    'overrideButtonHtml',
    'overrideFormRowHtml',
    'appliesRows',
    'whenText',
    'overrideRowHtml',
    'withdrawFormHtml',
    'renderOverrides',
    'startOverridesLoad',
    'openOverrideForm',
    'openWithdrawForm',
    'submitOverride',
    'submitWithdraw',
  ];
  for (const name of movedFunctions) {
    expect(new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource), name).toBe(false);
  }
  // ... and it names none of the constants or the sequence the module
  // takes with them.
  for (const name of [
    'OVERRIDES_LOADING',
    'OVERRIDES_NONE',
    'OVERRIDES_NOT_AVAILABLE',
    'overridesSeq',
  ]) {
    expect(viewSource.includes(name), name).toBe(false);
  }
  // ... and it neither declares nor assigns any of the fields the
  // module keeps on the view's state: no line starts with the
  // field's name and a colon, and no state.<field> = appears.
  const fields = [
    'overrides',
    'overridesLoading',
    'overridesError',
    'openOverride',
    'overrideDraft',
    'overrideError',
    'sendingOverride',
    'openWithdraw',
    'withdrawDraft',
    'withdrawError',
    'sendingWithdraw',
  ];
  const viewLines = viewSource.split('\n');
  for (const field of fields) {
    expect(
      viewLines.some((line) => new RegExp('^\\s*' + field + ':').test(line)),
      field + ' declared on the state',
    ).toBe(false);
    expect(
      new RegExp('state\\.' + field + '(?=\\s*=)').test(viewSource),
      field + ' assigned',
    ).toBe(false);
  }
  // The panel order lists 'overrides' before 'signals' and
  // 'empirical'.
  const panelNames = /PANEL_NAMES\s*=\s*\[([^\]]*)\]/.exec(viewSource);
  expect(panelNames).not.toBeNull();
  const names = panelNames[1].split(',').map((entry) => entry.trim().replace(/^['"]|['"]$/g, ''));
  expect(names.indexOf('overrides')).toBeGreaterThanOrEqual(0);
  expect(names.indexOf('overrides')).toBeLessThan(names.indexOf('signals'));
  expect(names.indexOf('overrides')).toBeLessThan(names.indexOf('empirical'));

  // The page loads the module's script before the view's script
  // (other scripts may sit between them).
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const moduleScript = html.indexOf('js/demand-overrides.js');
  const viewScript = html.indexOf('js/demand.js');
  expect(moduleScript).toBeGreaterThanOrEqual(0);
  expect(viewScript).toBeGreaterThanOrEqual(0);
  expect(moduleScript).toBeLessThan(viewScript);
});
