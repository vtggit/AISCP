// Proving spec for AIERP issue #2099 — the "Demand signals" panel's
// (app/js/demand-signals.js) read in flight: from the click until
// the answer lands, the section shows skeleton rows, with no text,
// and is marked busy, in place of the list, a note or an earlier
// failure; settled, it is neither.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first): GET
// /api/forecast answers two smooth ses forecasts (BIG-0001 at WH-2
// and BIG-0002 at WH-3) and is counted, GET /api/forecast/by-key
// answers the asked row with twelve history buckets, twelve 30-day
// forecast buckets from 2026-10-10 and an arithmetic line, GET
// /api/forecast/overrides answers [], and GET /api/demand-signals is
// counted — it waits at the next hold the test queued, if there is
// one, then answers what the test set, at first one signal for
// BIG-0001 at WH-2, the reason "Holiday promotion". Everything else
// answers 404. The sign-in goes through bootAs in
// app/tests/session.js, as an admin on #/demand at 1440x900, and
// every page error is recorded.
//
// Proves:
//   * the list: two rows show and the detail reads "BIG-0001 · WH-2";
//   * on demand: the button reads "Show signals", no signals read was
//     sent and the section is settled;
//   * a held click on "Show signals": once the read is out, the
//     section is busy, the skeleton rows show — hidden from the
//     readers, at least three bars, the first visible, no text — and
//     no table, no empty note and no failure; released, the table
//     shows "Holiday promotion" and the section is settled;
//   * a held click on "Refresh signals": the section is being read;
//     released, the failure line reads "Couldn't load the demand
//     signals: The signal service is unavailable.", the Retry reads
//     "Retry" and the section is settled;
//   * a held click on the Retry: the section is being read; released,
//     the empty note reads "No demand signals for this item-site."
//     and the section is settled;
//   * the list was read exactly once, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2099 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

const DAY = 86400000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

// Twelve 30-day history buckets ending the day before the first
// forecast period.
function historyBuckets(quantities) {
  const starts = [];
  const ends = [];
  let end = Date.parse('2026-10-09T00:00:00Z');
  for (let i = 0; i < 12; i += 1) {
    ends.unshift(isoDay(end));
    const start = end - 29 * DAY;
    starts.unshift(isoDay(start));
    end = start - DAY;
  }
  const buckets = [];
  for (let i = 0; i < 12; i += 1) {
    buckets.push({
      bucket_start: starts[i],
      bucket_end: ends[i],
      quantity: quantities[i % quantities.length],
    });
  }
  return buckets;
}

// One smooth ses forecast: twelve 30-day forecast buckets of the
// bucket's quantity from 2026-10-10, none overridden, and its
// arithmetic line.
function forecastFor(itemCode, siteCode, bucketQuantity, historyQuantities) {
  const forecast = [];
  let start = Date.parse('2026-10-10T00:00:00Z');
  for (let i = 0; i < 12; i += 1) {
    forecast.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(start + 29 * DAY),
      quantity: bucketQuantity,
      override_days: 0,
    });
    start += 30 * DAY;
  }
  const total = bucketQuantity * 12;
  return {
    item_code: itemCode,
    site_code: siteCode,
    as_of: '2026-10-09',
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: total,
    total_effective_forecast: total,
    overridden_buckets: 0,
    forecast,
    backtest: { mae: 2.25, baseline_mae: 3.0, wape: 0.2, bias: -0.05 },
    arithmetic:
      'ses: forecast = final level ' +
      bucketQuantity +
      '.0, repeated for each of the 12 buckets (' +
      total +
      '.0 units)',
    history: historyBuckets(historyQuantities),
  };
}

const BIG_1 = forecastFor('BIG-0001', 'WH-2', 100, [100, 90, 110]);
const BIG_2 = forecastFor('BIG-0002', 'WH-3', 40, [40, 35, 45]);

// The two rows GET /api/forecast answers with: the details minus
// their history, the way the list carries them.
const BIG_1_ROW = (() => {
  const { history, ...rest } = BIG_1;
  return rest;
})();
const BIG_2_ROW = (() => {
  const { history, ...rest } = BIG_2;
  return rest;
})();

// The detail each by-key read answers, keyed "item/site".
const DETAILS = {
  'BIG-0001/WH-2': BIG_1,
  'BIG-0002/WH-3': BIG_2,
};

// The one signal the first read answers: BIG-0001 at WH-2, the
// holiday promotion.
const SIGNAL_ROW = {
  id: 7,
  item_code: 'BIG-0001',
  site_code: 'WH-2',
  kind: 'promotion',
  start_date: '2026-12-24',
  end_date: '2026-12-31',
  quantity: 500,
  reason: 'Holiday promotion',
  created_by_name: 'ca-admin',
};

// Mock every /api/* call with one handler, registered before bootAs's
// auth routes so the two auth paths answer their own way. GET
// /api/forecast answers the two forecasts and is counted; GET
// /api/forecast/by-key answers the asked row; GET
// /api/forecast/overrides answers []; GET /api/demand-signals is
// counted, waits at the next hold the test queued, if there is one,
// and then answers what the test set — at first, one signal for
// BIG-0001 at WH-2, the reason "Holiday promotion". Everything else
// answers 404.
async function mockApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: 0,
    overrideGets: 0,
    signalsGets: 0,
    signalsAnswer: { status: 200, body: [SIGNAL_ROW] },
    signalsHold: null,
  };
  const deepCopy = (value) => JSON.parse(JSON.stringify(value));
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (method === 'GET' && url.pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: deepCopy([BIG_1_ROW, BIG_2_ROW]) });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/by-key') {
      api.byKeyGets += 1;
      const key =
        url.searchParams.get('item_code') + '/' + url.searchParams.get('site_code');
      const detail = DETAILS[key] || null;
      if (!detail) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      return route.fulfill({ status: 200, json: deepCopy(detail) });
    }
    if (method === 'GET' && url.pathname === '/api/forecast/overrides') {
      api.overrideGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    if (method === 'GET' && url.pathname === '/api/demand-signals') {
      api.signalsGets += 1;
      const answer = api.signalsAnswer;
      const hold = api.signalsHold;
      api.signalsHold = null;
      if (hold) {
        await hold;
      }
      return route.fulfill({ status: answer.status, json: deepCopy(answer.body) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  // Queue the hold the next signals read waits at; answer with the
  // returned release().
  const queueHold = () => {
    let release;
    api.signalsHold = new Promise((resolve) => {
      release = resolve;
    });
    return release;
  };
  return { api, queueHold };
}

test('issue2099 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const { api, queueHold } = await mockApi(page);
  await bootAs(page, '/#/demand', 'admin');

  const section = page.locator('[data-testid="demand-signals"]');
  const loading = section.locator('[data-testid="demand-signals-loading"]');
  const showButton = page.locator('[data-testid="demand-signals-show"]');
  const retryButton = page.locator('[data-testid="demand-signals-retry"]');

  // The section being read: busy, the skeleton rows showing, and no
  // table, no empty note and no failure.
  const expectReading = async () => {
    await expect(section).toHaveAttribute('aria-busy', 'true');
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute('aria-hidden', 'true');
    const bars = loading.locator('.skel');
    expect(await bars.count()).toBeGreaterThanOrEqual(3);
    await expect(bars.first()).toBeVisible();
    await expect(loading).toHaveText('');
    await expect(section.locator('[data-testid="demand-signals-table"]')).toHaveCount(0);
    await expect(section.locator('[data-testid="demand-signals-empty"]')).toHaveCount(0);
    await expect(section.locator('[data-testid="demand-signals-error"]')).toHaveCount(0);
  };

  // The section settled: an answer has landed — not busy, no
  // skeleton rows.
  const expectSettled = async () => {
    await expect(section).not.toHaveAttribute('aria-busy', 'true');
    await expect(loading).toHaveCount(0);
  };

  // --- The list and the detail --------------------------------------
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');

  // --- On demand: no signals read until the click --------------------
  await expect(showButton).toHaveText('Show signals');
  expect(api.signalsGets).toBe(0);
  await expectSettled();

  // --- A held click on "Show signals": the section being read --------
  let release = queueHold();
  await showButton.click();
  await expect.poll(() => api.signalsGets).toBe(1);
  await expectReading();
  release();
  await expect(page.locator('[data-testid="demand-signals-table"]')).toContainText(
    'Holiday promotion',
  );
  await expectSettled();

  // --- A held click on "Refresh signals": the failure ----------------
  api.signalsAnswer = { status: 503, body: { detail: 'The signal service is unavailable.' } };
  await expect(showButton).toHaveText('Refresh signals');
  release = queueHold();
  await showButton.click();
  await expect.poll(() => api.signalsGets).toBe(2);
  await expectReading();
  release();
  await expect(page.locator('[data-testid="demand-signals-error"] .d-signals-msg')).toHaveText(
    'Couldn\u2019t load the demand signals: The signal service is unavailable.',
  );
  await expect(retryButton).toHaveText('Retry');
  await expectSettled();

  // --- A held click on the Retry: the empty note ---------------------
  api.signalsAnswer = { status: 200, body: [] };
  release = queueHold();
  await retryButton.click();
  await expect.poll(() => api.signalsGets).toBe(3);
  await expectReading();
  release();
  await expect(page.locator('[data-testid="demand-signals-empty"]')).toHaveText(
    'No demand signals for this item-site.',
  );
  await expectSettled();

  // --- The end --------------------------------------------------------
  expect(api.listGets).toBe(1);
  expect(pageErrors).toEqual([]);
});
