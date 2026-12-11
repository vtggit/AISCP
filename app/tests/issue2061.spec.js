// Proving spec for AIERP issue #2061 — the "couldn't load" line the
// failed reads share: Shared.loadErrorText(what, failure) in
// app/js/shared.js.
//
// The line reads "Couldn't load " (the apostrophe is U+2019), the
// thing that failed to load, ": " and the message when there is one
// — the message is the failure itself when it is a string, else its
// message when that is a string, else nothing — and ends in a full
// stop unless the line already ends in a full stop, a question mark,
// an exclamation mark or an ellipsis (U+2026), so a server detail
// that carries its own ending is not given a doubled full stop. The
// message is trimmed, an empty line is none, and nothing is escaped:
// the caller escapes what it inserts. The Overview's showError
// writes a failed region's .ov-error-msg through it (escaped) and the
// Work queue's renderLoadingOrError writes the .q-error-msg through
// it (escaped); their markup, role="alert" and Retry stay as they
// are, and the Released orders card keeps its own line.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route the way the other specs do: one
// handler registered before bootAs — a non-GET answers 404;
// /api/decisions/summary and /api/drift each answer what the pass
// sets next (a 500 whose body is the plain text "Internal Server
// Error" at first), their reads counted; /api/settings answers [];
// /api/erp-sources answers {"sources": [], "item_sites": []};
// /api/excess, /api/stockout and the three /api/<kind>/decisions
// lists answer []; every other path answers 404
// {"detail": "Not Found"}. The pass signs in through the
// development token card on #/overview at 1440x900 as the admin,
// reads the tiles' and the Reorder points card's failed lines,
// steers the summary to two 503s clicking the tiles' Retry between
// them, calls the line itself in the page with every shape of
// failure, opens the Work queue and reads its failed line, steers
// the drift list to a 503 clicking #q-retry, and — after a full
// reload with the session wiped — signs in as a NON-ADMIN (role
// 'user') through bootAs from app/tests/session.js, asserting the
// Overview and the Work queue still render — the queue's list
// carrying a null row among its rows, which the list render drops
// — while the admin-only decision controls are absent.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2061 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The first answer of the two steered endpoints: a 500 whose body is
// plain text, which the API layer reads as "Request failed (500)."
const PLAIN_500 = { status: 500, contentType: 'text/plain', body: 'Internal Server Error' };

// The summary the viewer pass's Overview renders.
const SUMMARY_ANSWER = {
  total: {
    accepted: { money: 1800, count: 3 },
    applied: { money: 700, count: 1 },
    outstanding: { money: 1100, count: 2 },
  },
};

// A Reorder point row the Work queue renders on the viewer pass,
// with the fields the API may list as null (item_description,
// decision, category): the row renders with them left out.
const DRIFT_ROW = {
  item_code: 'DR-001',
  site_code: 'WHOLESALE',
  item_description: null,
  decision: null,
  rank: 1,
  category: null,
  direction: 'below',
  current_reorder_point: 200,
  reorder_point_units: 220,
  units_gap: 20,
  mu_l: 10,
  sigma_l: 4,
  k: 1.28,
  safety_stock: 5,
  money_at_stake: 100,
};

test('issue2061 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const answers = {
    summary: { ...PLAIN_500 },
    drift: { ...PLAIN_500 },
  };
  const reads = { summary: 0, drift: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const path = url.pathname;
    if (path === '/api/decisions/summary') {
      reads.summary += 1;
      return route.fulfill(answers.summary);
    }
    if (path === '/api/drift') {
      reads.drift += 1;
      return route.fulfill(answers.drift);
    }
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: { sources: [], item_sites: [] } });
    }
    if (path === '/api/excess' || path === '/api/stockout') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (/^\/api\/(drift|excess|stockout)\/decisions$/.test(path)) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/overview', 'admin');

  /* ----------------- the Overview: the failed regions' lines ------------ */
  const tilesLine = page.locator('#ov-region-tiles .ov-error-msg');
  await expect(tilesLine).toHaveText(
    'Couldn\u2019t load the value tiles: Request failed (500).',
  );
  await expect(page.locator('#ov-region-card-drift .ov-error-msg')).toHaveText(
    'Couldn\u2019t load the Reorder points list card: Request failed (500).',
  );
  await expect(page.locator('#ov-region-tiles .ov-error[role="alert"]')).toHaveCount(1);
  await expect(page.locator('#ov-region-tiles .ov-retry')).toHaveCount(1);

  // The summary now carries a 503 detail: the tiles' Retry re-reads
  // it, and the line takes the server's sentence with its own full
  // stop, not a second one.
  answers.summary = { status: 503, json: { detail: 'The database is unavailable.' } };
  let summaryReadsBefore = reads.summary;
  await page.click('#ov-region-tiles .ov-retry');
  await expect.poll(() => reads.summary).toBeGreaterThan(summaryReadsBefore);
  await expect(tilesLine).toHaveText(
    'Couldn\u2019t load the value tiles: The database is unavailable.',
  );

  // The detail's own question mark ends the line: no full stop is
  // added after it.
  answers.summary = { status: 503, json: { detail: 'Is the database up?' } };
  summaryReadsBefore = reads.summary;
  await page.click('#ov-region-tiles .ov-retry');
  await expect.poll(() => reads.summary).toBeGreaterThan(summaryReadsBefore);
  await expect(tilesLine).toHaveText("Couldn\u2019t load the value tiles: Is the database up?");

  /* ----------------------- the line itself, in the page ----------------- */
  // Called in the page as Shared.loadErrorText('the work queue', …)
  // with every shape of failure the pass can hand it.
  const lines = await page.evaluate(() => {
    const failures = [
      { message: 'database unavailable' },
      'Request failed (500).',
      { message: ' spaced out ' },
      { message: 'Still waiting\u2026' },
      { message: 'Down!' },
      null,
      {},
      { message: '' },
      { message: ' ' },
      { message: 42 },
      '',
      undefined,
    ];
    return failures.map((failure) => Shared.loadErrorText('the work queue', failure));
  });
  expect(lines).toEqual([
    'Couldn\u2019t load the work queue: database unavailable.',
    'Couldn\u2019t load the work queue: Request failed (500).',
    'Couldn\u2019t load the work queue: spaced out.',
    'Couldn\u2019t load the work queue: Still waiting\u2026',
    'Couldn\u2019t load the work queue: Down!',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
    'Couldn\u2019t load the work queue.',
  ]);

  /* ------------------------------ the Work queue ------------------------- */
  const driftReadsBefore = reads.drift;
  await page.click('.nav-btn[data-view="queue"]');
  await expect.poll(() => reads.drift).toBeGreaterThan(driftReadsBefore);
  const queueLine = page.locator('#view-queue .q-error-msg');
  await expect(queueLine).toHaveText('Couldn\u2019t load the work queue: Request failed (500).');
  await expect(page.locator('#view-queue .q-error[role="alert"]')).toHaveCount(1);
  await expect(page.locator('#view-queue #q-retry')).toHaveCount(1);

  // The drift list now carries the 503 detail: #q-retry re-reads it,
  // and the line takes the server's sentence with its own full stop.
  answers.drift = { status: 503, json: { detail: 'The database is unavailable.' } };
  const queueReadsBefore = reads.drift;
  await page.click('#q-retry');
  await expect.poll(() => reads.drift).toBeGreaterThan(queueReadsBefore);
  await expect(queueLine).toHaveText(
    'Couldn\u2019t load the work queue: The database is unavailable.',
  );

  /* ------------- non-admin pass: reload, sign in as role 'user' ---------- */
  // The two steered endpoints now answer, and the session is wiped so
  // the full reload starts signed out: bootAs signs the non-admin in,
  // and the page still renders with the admin-only decision controls
  // absent.
  answers.summary = { status: 200, json: SUMMARY_ANSWER };
  // The drift list carries a null row among the real one: the
  // queue's list render drops the null entry and renders the row
  // it has — a null list element never crashes the render.
  answers.drift = { status: 200, json: [null, DRIFT_ROW] };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/overview', 'user');
  await expect(page.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expect(page.locator('#ov-region-tiles .ov-error')).toHaveCount(0);

  // The queue's list render on the null-carrying list: exactly the
  // one object row renders, no error line, and no page error.
  await page.click('.nav-btn[data-view="queue"]');
  await expect(page.locator('#view-queue .q-row')).toHaveCount(1);
  await expect(page.locator('#view-queue .q-error')).toHaveCount(0);
  await page.click('#view-queue .q-row');
  // The selected row's detail pane renders for the user; the
  // admin-only decision controls are absent.
  await expect(page.locator('#view-queue .q-decision')).toBeVisible();
  await expect(page.locator('#view-queue #q-accept')).toHaveCount(0);
  await expect(page.locator('#view-queue #q-dismiss')).toHaveCount(0);
  await expect(page.locator('#view-queue #q-snooze')).toHaveCount(0);

  // The page raises no error.
  expect(pageErrors).toEqual([]);
});
