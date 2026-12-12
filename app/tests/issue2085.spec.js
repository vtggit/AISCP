// Proving spec for AIERP issue #2085 — the Demand view's failed
// accuracy lines: when one of the four accuracy reads fails, its
// line shows the line Shared.loadErrorText writes for it, with a
// Retry of its own that restarts only that line's read.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before the
// sign-in's auth routes the way bootAs requires; every call the mock
// does not list answers 404 {"detail": "Not Found"}. Proves, signed
// in through bootAs in app/tests/session.js as an admin on #/demand
// at 1440x900, with every page error recorded:
//   * the list holds two smooth ses forecasts — BIG-0001 at WH-2 and
//     BIG-0002 at WH-3 — and the by-key read answers the asked row
//     with 12 history buckets, 12 forecast buckets and an arithmetic
//     line;
//   * the four accuracy reads — the one-period-ahead read is the one
//     with bucket_index=1 — each go out once with the list load, and
//     the mock counts each; they start with 503s, the all-horizons
//     read answering 300 ms after the one-period-ahead read, and the
//     test steers every answer;
//   * a failed line has role="alert", its .d-realised-msg reads the
//     line exactly, and its Retry, inside it, reads "Retry" with
//     type="button" and the class btn-secondary;
//   * once all four reads have been answered, and 400 ms later: the
//     summary is the failed line reading "Couldn't load the realised
//     accuracy: The accuracy service is unavailable." with
//     [data-testid="demand-realised-retry"]; the signals line is the
//     failed line reading "Couldn't load the demand signal accuracy:
//     The signal accuracy service is unavailable." with
//     [data-testid="demand-realised-signals-retry"]; the corrections
//     line is the failed line reading "Couldn't load the proposed
//     correction accuracy: The correction accuracy service is
//     unavailable." with [data-testid=
//     "demand-realised-corrections-retry"]; the three lines stand
//     next to each other, in that order; the detail section's
//     .d-realised-note is the failed line with the summary's text
//     and [data-testid="demand-realised-detail-retry"]; both
//     "Realised error" cells read an em dash;
//   * each Retry sends only its line's read: after each click the
//     test waits until each read the Retry sends has gone out once
//     more, and 400 ms later each of those has gone out exactly once
//     more and no other read has gone out, the list's included — the
//     summary's and the detail section's Retry send the two accuracy
//     reads only, the signals Retry the signals read only and the
//     corrections Retry the corrections read only;
//   * a 500 whose body is the plain text "Internal Server Error"
//     reads "Couldn't load …: Request failed (500).", an answer that
//     is not an object — a 200 [] — reads "Couldn't load …." with no
//     failure, and the first failure's line stays — the summary's
//     Retry keeps the one-period-ahead read's line while the
//     all-horizons read answers its own 503;
//   * once both accuracy reads answer validly, the summary reads the
//     full sentence without role="alert", neither the summary's nor
//     the detail section's Retry is left, the detail section's facts
//     show "25%" and the two cells read "25%" and an em dash; the
//     signals and corrections lines each recover through their Retry
//     and read their sentences without a Retry, the summary still
//     reading as before;
//   * a hostile 1e308 — finite, but x 100 overflows to Infinity —
//     steered through a reload's list load as the bias and the
//     overrides' value_added: the summary's biases read an em dash,
//     not "Infinity%", its Overrides tail is absent, and the detail
//     section's Bias fact and "Overrides' effect" fact read a bare
//     em dash, without the direction's class;
//   * the lines' sequence guards are independent: the signals read
//     held 600 ms behind in the mock lands after the summary's Retry
//     has started a newer read of the realised line, and it still
//     settles the signals line — the summary's read failing on the
//     summary and the detail section meanwhile;
//   * the page raises no error;
//   * and the pass ends as a NON-ADMIN (role 'user') after a full
//     reload, signed in through bootAs: the page still renders while
//     the screen's admin-only controls are absent — and a reloaded
//     view whose failed read carries a detail with markup renders
//     the line as plain text, no element born from it.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2085 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

const EM_DASH = '\u2014';
const AS_OF = '2026-10-09';

const SUMMARY_FAILED =
  'Couldn\u2019t load the realised accuracy: The accuracy service is unavailable.';
const SIGNALS_FAILED =
  'Couldn\u2019t load the demand signal accuracy: The signal accuracy service is unavailable.';
const CORRECTIONS_FAILED =
  'Couldn\u2019t load the proposed correction accuracy: The correction accuracy service is unavailable.';
const REALISED_500 = 'Couldn\u2019t load the realised accuracy: Request failed (500).';
const SIGNALS_500 =
  'Couldn\u2019t load the demand signal accuracy: Request failed (500).';
const REALISED_NOT_OBJECT = 'Couldn\u2019t load the realised accuracy.';
const CORRECTIONS_NOT_OBJECT = 'Couldn\u2019t load the proposed correction accuracy.';
const SUMMARY_FULL =
  'Realised accuracy. One period ahead: 25% error, -4% bias, 2 periods compared. All horizons: 42% error, +6% bias, 5 periods compared.';
// The detail section's overrides' effect fact's label.
const OVERRIDES_EFFECT = 'Overrides\u2019 effect';

// The valid answers the test steers the reads to.
const AHEAD_VALID = {
  compared_buckets: 2,
  overall: { wape: 0.25, bias: -0.04 },
  by_horizon: [],
  item_sites: [
    {
      item_code: 'BIG-0001',
      site_code: 'WH-2',
      forecast_total: 100,
      actual_total: 80,
      wape: 0.25,
      bias: -0.04,
      compared_buckets: 2,
    },
  ],
};
const ALL_VALID = {
  compared_buckets: 5,
  overall: { wape: 0.42, bias: 0.06 },
  by_horizon: [],
  item_sites: [],
};
const SIGNALS_VALID = {
  compared_buckets: 3,
  before_wape: 0.2,
  after_wape: 0.15,
  value_added: 0.05,
};
const CORRECTIONS_VALID = {
  compared_buckets: 4,
  before_wape: 0.3,
  after_wape: 0.25,
  value_added: 0.05,
};

function isoDay(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

// count 30-day history buckets ending on 2026-10-09, oldest first;
// the quantities repeat.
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

// 12 buckets of 30 days starting the day after 2026-10-09. No
// override covers any bucket: the effective quantity is the
// statistical one and override_days is 0.
function forecastBuckets(quantities) {
  const buckets = [];
  let start = Date.UTC(2026, 9, 10);
  for (let i = 0; i < quantities.length; i += 1) {
    const end = start + 29 * 86400000;
    buckets.push({
      bucket_start: isoDay(start),
      bucket_end: isoDay(end),
      quantity: quantities[i],
      effective_quantity: quantities[i],
      override_days: 0,
    });
    start = end + 86400000;
  }
  return buckets;
}

// The two smooth ses forecasts, BIG-0001 at WH-2 and BIG-0002 at
// WH-3, in the order the API returns them: each row is its own
// by-key answer, with 12 history buckets, 12 forecast buckets and an
// arithmetic line.
const ROWS = [
  {
    item_code: 'BIG-0001',
    site_code: 'WH-2',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 240,
    total_effective_forecast: 240,
    overridden_buckets: 0,
    forecast: forecastBuckets(new Array(12).fill(20)),
    backtest: { mae: 3.25, baseline_mae: 4.5, wape: 0.25, bias: -0.1 },
    arithmetic:
      'ses: forecast = final level 20.0, repeated for each of the 12 buckets (240.0 units)',
    history: historyBuckets(12, [19, 21, 20, 18]),
  },
  {
    item_code: 'BIG-0002',
    site_code: 'WH-3',
    as_of: AS_OF,
    demand_class: 'smooth',
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 120,
    total_effective_forecast: 120,
    overridden_buckets: 0,
    forecast: forecastBuckets(new Array(12).fill(10)),
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
    arithmetic:
      'ses: forecast = final level 10.0, repeated for each of the 12 buckets (120.0 units)',
    history: historyBuckets(12, [9, 11, 10, 12]),
  },
];

// The one /api/** handler, registered before bootAs's auth routes:
// the list, the by-key read and the four accuracy reads — each
// accuracy read counting its requests and its answered ones — a 404
// for anything else. The accuracy reads answer what the test steers
// their answer handles to; the all-horizons read starts 300 ms
// behind the others.
async function mockDemandApi(page) {
  const api = {
    listGets: 0,
    byKeyGets: 0,
    aheadGets: 0,
    aheadAnswered: 0,
    allGets: 0,
    allAnswered: 0,
    signalsGets: 0,
    signalsAnswered: 0,
    correctionsGets: 0,
    correctionsAnswered: 0,
    aheadAnswer: {
      status: 503,
      json: { detail: 'The accuracy service is unavailable.' },
    },
    allAnswer: {
      status: 503,
      json: { detail: 'The all-horizons accuracy service is unavailable.' },
      delayMs: 300,
    },
    signalsAnswer: {
      status: 503,
      json: { detail: 'The signal accuracy service is unavailable.' },
    },
    correctionsAnswer: {
      status: 503,
      json: { detail: 'The correction accuracy service is unavailable.' },
    },
  };

  // A steered answer: a delay when it carries one, then the JSON or
  // the plain-text body.
  async function answer(route, answer) {
    if (answer.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, answer.delayMs));
    }
    if (answer.json !== undefined) {
      await route.fulfill({ status: answer.status, json: answer.json });
    } else {
      await route.fulfill({
        status: answer.status,
        contentType: 'text/plain',
        body: answer.body,
      });
    }
  }

  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const pathname = url.pathname;
    if (pathname === '/api/forecast') {
      api.listGets += 1;
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(ROWS)) });
    }
    if (pathname === '/api/forecast/by-key') {
      api.byKeyGets += 1;
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      const row = ROWS.find(
        (candidate) => candidate.item_code === item && candidate.site_code === site,
      );
      if (!row) {
        return route.fulfill({ status: 404, json: { detail: 'forecast not found' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(row)) });
    }
    if (pathname === '/api/forecast/accuracy') {
      // The one-period-ahead read is the one with bucket_index=1.
      if (url.searchParams.get('bucket_index') === '1') {
        api.aheadGets += 1;
        await answer(route, api.aheadAnswer);
        api.aheadAnswered += 1;
      } else {
        api.allGets += 1;
        await answer(route, api.allAnswer);
        api.allAnswered += 1;
      }
      return undefined;
    }
    if (pathname === '/api/forecast/accuracy/signals') {
      api.signalsGets += 1;
      await answer(route, api.signalsAnswer);
      api.signalsAnswered += 1;
      return undefined;
    }
    if (pathname === '/api/forecast/accuracy/corrections') {
      api.correctionsGets += 1;
      await answer(route, api.correctionsAnswer);
      api.correctionsAnswered += 1;
      return undefined;
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

// The five read counters, as one snapshot.
function counts(api) {
  return {
    list: api.listGets,
    ahead: api.aheadGets,
    all: api.allGets,
    signals: api.signalsGets,
    corrections: api.correctionsGets,
  };
}

// After a Retry click: wait until each read the Retry sends has gone
// out once more, then settle 400 ms and hold each of those at exactly
// once more while no other read — the list's included — has gone
// out.
async function onlyReadsWentOut(page, api, before, reads) {
  for (const read of reads) {
    await expect.poll(() => api[read + 'Gets']).toBe(before[read] + 1);
  }
  await page.waitForTimeout(400);
  for (const name of ['list', 'ahead', 'all', 'signals', 'corrections']) {
    expect(api[name + 'Gets'], name).toBe(before[name] + (reads.includes(name) ? 1 : 0));
  }
}

// A failed line: the paragraph carries role="alert", its
// .d-realised-msg reads the line exactly, and its Retry, inside it,
// reads "Retry" with type="button" and the class btn-secondary.
async function expectFailedLine(paragraph, line, retryTestId) {
  await expect(paragraph).toHaveAttribute('role', 'alert');
  await expect(paragraph.locator('.d-realised-msg')).toHaveText(line);
  const retry = paragraph.locator(`[data-testid="${retryTestId}"]`);
  await expect(retry).toHaveText('Retry');
  await expect(retry).toHaveAttribute('type', 'button');
  await expect(retry).toHaveClass(/btn-secondary/);
}

test('issue2085 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockDemandApi(page);
  await bootAs(page, '/#/demand', 'admin');

  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);

  // --- all four reads answered their 503s -----------------------------
  // The four accuracy reads each went out once with the list load;
  // the all-horizons read answers 300 ms after the others.
  await expect.poll(() => api.aheadGets).toBe(1);
  await expect.poll(() => api.allGets).toBe(1);
  await expect.poll(() => api.signalsGets).toBe(1);
  await expect.poll(() => api.correctionsGets).toBe(1);
  await expect.poll(() => api.aheadAnswered).toBe(1);
  await expect.poll(() => api.allAnswered).toBe(1);
  await expect.poll(() => api.signalsAnswered).toBe(1);
  await expect.poll(() => api.correctionsAnswered).toBe(1);
  // Once all four reads have been answered, and 400 ms later:
  await page.waitForTimeout(400);

  // The summary is the failed line with its Retry — the
  // one-period-ahead read's failure, the first one, staying the
  // line's.
  const summary = page.locator('[data-testid="demand-realised"]');
  await expectFailedLine(summary, SUMMARY_FAILED, 'demand-realised-retry');

  // The signals line and the corrections line are their failed
  // lines with their own Retries.
  const signals = page.locator('[data-testid="demand-realised-signals"]');
  await expectFailedLine(signals, SIGNALS_FAILED, 'demand-realised-signals-retry');
  const corrections = page.locator('[data-testid="demand-realised-corrections"]');
  await expectFailedLine(corrections, CORRECTIONS_FAILED, 'demand-realised-corrections-retry');

  // The three lines stand next to each other, in that order.
  expect(
    await page.evaluate(() => {
      const summaryLine = document.querySelector('[data-testid="demand-realised"]');
      const signalsLine = document.querySelector('[data-testid="demand-realised-signals"]');
      const correctionsLine = document.querySelector(
        '[data-testid="demand-realised-corrections"]',
      );
      return (
        !!summaryLine &&
        !!signalsLine &&
        !!correctionsLine &&
        summaryLine.nextElementSibling === signalsLine &&
        signalsLine.nextElementSibling === correctionsLine
      );
    }),
  ).toBe(true);

  // The detail section's note is the failed line with the summary's
  // text and its own Retry.
  const detailNote = page.locator('[data-testid="demand-realised-detail"] .d-realised-note');
  await expectFailedLine(detailNote, SUMMARY_FAILED, 'demand-realised-detail-retry');

  // Both "Realised error" cells read an em dash.
  expect(
    await page
      .locator('.d-row .d-realised')
      .evaluateAll((els) => els.map((el) => el.textContent)),
  ).toEqual([EM_DASH, EM_DASH]);

  // --- the summary's Retry; both accuracy reads answer 500s -----------
  api.aheadAnswer = { status: 500, body: 'Internal Server Error' };
  api.allAnswer = { status: 500, body: 'Internal Server Error' };
  let before = counts(api);
  await page.click('[data-testid="demand-realised-retry"]');
  await onlyReadsWentOut(page, api, before, ['ahead', 'all']);
  await expect(
    page.locator('[data-testid="demand-realised"] .d-realised-msg'),
  ).toHaveText(REALISED_500);
  await expect(
    page.locator('[data-testid="demand-realised-detail"] .d-realised-msg'),
  ).toHaveText(REALISED_500);
  // The signals line keeps its line.
  await expect(
    page.locator('[data-testid="demand-realised-signals"] .d-realised-msg'),
  ).toHaveText(SIGNALS_FAILED);

  // --- the lines' sequence guards are independent --------------------
  // The signals read is held 600 ms behind in the mock; the summary's
  // Retry starts a newer read of the realised line before it lands.
  // The signals response must still settle the signals line — one
  // line's newer read never makes the other line's response stale —
  // while the summary's read fails on the summary and the detail
  // section.
  api.signalsAnswer = {
    status: 503,
    json: { detail: 'The signal accuracy service is unavailable.' },
    delayMs: 600,
  };
  before = counts(api);
  await page.click('[data-testid="demand-realised-signals-retry"]');
  await page.click('[data-testid="demand-realised-retry"]');
  await expect.poll(() => api.signalsGets).toBe(before.signals + 1);
  await expect.poll(() => api.aheadGets).toBe(before.ahead + 1);
  await expect.poll(() => api.allGets).toBe(before.all + 1);
  await expect.poll(() => api.signalsAnswered).toBe(before.signals + 1);
  await page.waitForTimeout(400);
  expect(api.aheadGets).toBe(before.ahead + 1);
  expect(api.allGets).toBe(before.all + 1);
  expect(api.signalsGets).toBe(before.signals + 1);
  expect(api.correctionsGets).toBe(before.corrections);
  expect(api.listGets).toBe(before.list);
  // The signals read's response settled its own line, and the
  // summary's read failed on the summary and the detail section.
  await expect(
    page.locator('[data-testid="demand-realised-signals"] .d-realised-msg'),
  ).toHaveText(SIGNALS_FAILED);
  await expect(
    page.locator('[data-testid="demand-realised"] .d-realised-msg'),
  ).toHaveText(REALISED_500);
  await expect(
    page.locator('[data-testid="demand-realised-detail"] .d-realised-msg'),
  ).toHaveText(REALISED_500);

  // --- the detail's Retry; one read valid, one a 200 [] ---------------
  api.aheadAnswer = { status: 200, json: AHEAD_VALID };
  api.allAnswer = { status: 200, json: [] };
  before = counts(api);
  await page.click('[data-testid="demand-realised-detail-retry"]');
  await onlyReadsWentOut(page, api, before, ['ahead', 'all']);
  // The all-horizons answer is not an object: both lines read the
  // line with no failure.
  await expect(
    page.locator('[data-testid="demand-realised"] .d-realised-msg'),
  ).toHaveText(REALISED_NOT_OBJECT);
  await expect(
    page.locator('[data-testid="demand-realised-detail"] .d-realised-msg'),
  ).toHaveText(REALISED_NOT_OBJECT);

  // --- the summary's Retry; both accuracy reads answer validly --------
  api.allAnswer = { status: 200, json: ALL_VALID };
  before = counts(api);
  await page.click('[data-testid="demand-realised-retry"]');
  await onlyReadsWentOut(page, api, before, ['ahead', 'all']);
  // The summary reads the full line, without role="alert"; neither
  // the summary's nor the detail section's Retry is left.
  await expect(summary).toHaveText(SUMMARY_FULL);
  expect(await summary.getAttribute('role')).toBeNull();
  await expect(page.locator('[data-testid="demand-realised-retry"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-realised-detail-retry"]')).toHaveCount(0);
  // The detail section's facts show "25%".
  const facts = await page
    .locator('[data-testid="demand-realised-detail"] .d-fact')
    .evaluateAll((els) =>
      els.map((el) => [el.querySelector('dt').textContent, el.querySelector('dd').textContent]),
    );
  expect(facts).toContainEqual(['Error', '25%']);
  // The two cells read "25%" and an em dash.
  expect(
    await page
      .locator('.d-row .d-realised')
      .evaluateAll((els) => els.map((el) => el.textContent)),
  ).toEqual(['25%', EM_DASH]);

  // --- hostile overflow: a 1e308 whose x 100 is Infinity --------------
  // 1e308 is finite, but x 100 overflows to Infinity: the bias reads
  // an em dash — not "Infinity%" — and the overrides' effect reads a
  // bare em dash, with no direction wording, the summary's tail
  // absent.
  api.aheadAnswer = {
    status: 200,
    json: Object.assign({}, AHEAD_VALID, {
      overall: Object.assign({}, AHEAD_VALID.overall, { bias: 1e308 }),
      item_sites: [
        Object.assign({}, AHEAD_VALID.item_sites[0], {
          bias: 1e308,
          overridden_buckets: 2,
          effective_total: 120,
          effective_wape: 0.2,
          value_added: 1e308,
        }),
      ],
    }),
  };
  api.allAnswer = {
    status: 200,
    json: Object.assign({}, ALL_VALID, {
      overall: Object.assign({}, ALL_VALID.overall, {
        bias: 1e308,
        overridden_buckets: 3,
        value_added: 1e308,
      }),
    }),
  };
  before = counts(api);
  // The list has no Retry of its own once it has succeeded, so the
  // hostile answers are steered through a reload's list load: the
  // list and all four accuracy reads go out once more.
  await page.reload();
  await onlyReadsWentOut(page, api, before, [
    'list',
    'ahead',
    'all',
    'signals',
    'corrections',
  ]);
  // The summary's biases read an em dash, and its Overrides tail is
  // absent.
  await expect(summary).toHaveText(
    'Realised accuracy. One period ahead: 25% error, ' + EM_DASH +
      ' bias, 2 periods compared. All horizons: 42% error, ' + EM_DASH +
      ' bias, 5 periods compared.',
  );
  // The detail section's Bias fact and "Overrides' effect" fact read
  // a bare em dash, without the direction's class.
  // The facts stand once the by-key read and the accuracy reads
  // have settled: the five base facts plus the three override facts.
  await expect(page.locator('.d-detail-title')).toHaveText('BIG-0001 \u00b7 WH-2');
  await expect(page.locator('[data-testid="demand-realised-detail"] .d-fact')).toHaveCount(8);
  const overflowFacts = await page
    .locator('[data-testid="demand-realised-detail"] .d-fact')
    .evaluateAll((els) =>
      els.map((el) => [
        el.querySelector('dt').textContent,
        el.querySelector('dd').textContent,
        el.querySelector('dd').className,
      ]),
    );
  expect(overflowFacts).toContainEqual(['Bias', EM_DASH, '']);
  expect(overflowFacts).toContainEqual([OVERRIDES_EFFECT, EM_DASH, '']);
  expect(overflowFacts.map((fact) => fact.join(' ')).join('\n')).not.toMatch(
    /points (better|worse)/,
  );
  // The valid answers come back through another reload's list load,
  // and the summary reads as before.
  api.aheadAnswer = { status: 200, json: AHEAD_VALID };
  api.allAnswer = { status: 200, json: ALL_VALID };
  before = counts(api);
  await page.reload();
  await onlyReadsWentOut(page, api, before, [
    'list',
    'ahead',
    'all',
    'signals',
    'corrections',
  ]);
  await expect(summary).toHaveText(SUMMARY_FULL);

  // --- the signals Retry; the signals read answers a 500 --------------
  api.signalsAnswer = { status: 500, body: 'Internal Server Error' };
  before = counts(api);
  await page.click('[data-testid="demand-realised-signals-retry"]');
  await onlyReadsWentOut(page, api, before, ['signals']);
  await expect(
    page.locator('[data-testid="demand-realised-signals"] .d-realised-msg'),
  ).toHaveText(SIGNALS_500);

  // --- the signals Retry again; its valid answer ----------------------
  api.signalsAnswer = { status: 200, json: SIGNALS_VALID };
  before = counts(api);
  await page.click('[data-testid="demand-realised-signals-retry"]');
  await onlyReadsWentOut(page, api, before, ['signals']);
  // The line shows its measures and has no Retry; the summary still
  // reads as before.
  await expect(page.locator('[data-testid="demand-realised-signals"]')).toHaveText(
    /^Demand signals: 3 periods with a signal, /,
  );
  await expect(page.locator('[data-testid="demand-realised-signals-retry"]')).toHaveCount(0);
  await expect(summary).toHaveText(SUMMARY_FULL);

  // --- the corrections Retry; a 200 [] --------------------------------
  api.correctionsAnswer = { status: 200, json: [] };
  before = counts(api);
  await page.click('[data-testid="demand-realised-corrections-retry"]');
  await onlyReadsWentOut(page, api, before, ['corrections']);
  await expect(
    page.locator('[data-testid="demand-realised-corrections"] .d-realised-msg'),
  ).toHaveText(CORRECTIONS_NOT_OBJECT);

  // --- the corrections Retry again; its valid answer ------------------
  api.correctionsAnswer = { status: 200, json: CORRECTIONS_VALID };
  before = counts(api);
  await page.click('[data-testid="demand-realised-corrections-retry"]');
  await onlyReadsWentOut(page, api, before, ['corrections']);
  await expect(page.locator('[data-testid="demand-realised-corrections"]')).toHaveText(
    /^Proposed corrections: 4 periods with a proposal, /,
  );
  await expect(page.locator('[data-testid="demand-realised-corrections-retry"]')).toHaveCount(0);

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- viewer pass: NON-ADMIN after a full reload ---------------------
  // The admin's token is forgotten and the document reloaded, so the
  // development token card shows again; bootAs signs in the user role
  // and lands on #/demand.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.goto('/index.html');
  await bootAs(page, '/#/demand', 'user');

  // The page still renders: the two rows and the summary line, which
  // reads its valid line again from the steered answers.
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(2);
  await expect(summary).toHaveText(SUMMARY_FULL);
  // The screen's admin-only controls are absent while the page
  // renders on.
  await expect(page.locator('[data-testid="override-open"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="demand-signal-add"]')).toHaveCount(0);

  // --- a hostile error detail is escaped, not injected ---------------
  // The reloaded view's summary read fails with a detail carrying
  // markup: the line renders it as plain text, and no element is
  // born from it.
  api.aheadAnswer = {
    status: 500,
    json: { detail: '<img src=x onerror="window.__pwned=1">' },
  };
  await page.reload();
  await expect(
    page.locator('[data-testid="demand-realised"] .d-realised-msg'),
  ).toHaveText('Couldn\u2019t load the realised accuracy: <img src=x onerror="window.__pwned=1">.');
  expect(await page.locator('#demand-root img').count()).toBe(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  // The page raised no error.
  expect(pageErrors).toEqual([]);
});
