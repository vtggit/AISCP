// Proving spec for AIERP issue #2100 — the item's history read on the
// Guidance view (#/guidance).
//
// While the read of an item is out, the item's list
// ([data-testid="guidance-versions"]) holds the skeleton rows
// ([data-testid="guidance-versions-skeleton"], three bars, no text)
// and carries aria-busy="true"; once the answer is in, after a
// failure, or while the list is closed, it has no aria-busy. A failed
// read — a rejection or a 200 historyValid refuses — shows
// Shared.loadErrorText's line for "the history",
// "Couldn't load the history: <message>." with the read's own
// message when there is one, in
// [data-testid="guidance-history-error"] inside an element of the
// list with role="alert", with a Retry button
// ([data-testid="guidance-history-retry"]) that sends the request
// again, as a close and open again does. An answer that arrives
// after the list was closed is discarded.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**') handler,
// registered before bootAs's auth routes: the admin signs in
// through bootAs in app/tests/session.js on #/guidance at 1440x900.
// GET /api/guidance answers a publication and two active design
// items in one area, SHOP-D-1 and SHOP-D-2, and is counted. GET
// /api/guidance/items/<key> is counted per key: the handler waits at
// the next hold the test has queued, if there is one, then answers
// what the test set, at first a 200 history for SHOP-D-1 with
// current true and two versions. Every call not listed answers 404
// {"detail": "Not Found"}. The page's errors are recorded for the
// whole pass.
//
// After the pass, the test runs it over as a non-admin: the session
// wiped, the page reloaded, and bootAs signing the user in as
// 'user' — the view still renders and carries no admin-only
// control.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2100 freeform"): the merge gate builds its junit nodeids from
// the Playwright test title, and a describe() block would join the
// titles with a "›" the contract nodeid does not carry, so the proof
// would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The pass holds the history read in flight at three points; give
// slow CI runners room without weakening the assertions.
test.setTimeout(90000);

function deepCopy(value) {
  return JSON.parse(JSON.stringify(value));
}

// The publication the mock answers with.
const PUBLICATION = {
  id: 9,
  source: 'commit-9',
  published_at: '2026-12-01T08:30:00+00:00',
  published_by: 'admin',
  item_count: 2,
};

// The two active design items, in one area, in the order the mock
// answers them.
const ITEMS = [
  {
    key: 'SHOP-D-1',
    hash: 'caddbcd58d',
    stamp: 'SHOP-D-1@caddbcd58d',
    type: 'design',
    scope: 'SHOP',
    area: 'stack',
    area_title: 'Software stack',
    title: 'One database product',
    statement: 'Every service stores its data in PostgreSQL.',
    status: 'active',
    decided_by: 'github:ceo',
    decided_on: '2026-11-01',
    decided_under: null,
    decided_ref: null,
    authority: null,
    since: '2026-11-10T09:00:00+00:00',
  },
  {
    key: 'SHOP-D-2',
    hash: '9d2e4b6f1a',
    stamp: 'SHOP-D-2@9d2e4b6f1a',
    type: 'design',
    scope: 'SHOP',
    area: 'stack',
    area_title: 'Software stack',
    title: 'One database product, pinned',
    statement: 'Every service stores its data in PostgreSQL 14.',
    status: 'active',
    decided_by: 'github:ceo',
    decided_on: '2026-10-15',
    decided_under: null,
    decided_ref: null,
    authority: null,
    since: '2026-10-15T09:00:00+00:00',
  },
];

function publicationRef(source, publishedAt) {
  return {
    publication_id: 1,
    source: source,
    published_at: publishedAt,
    published_by: 'admin',
  };
}

// The 200 history the mock answers for SHOP-D-1 at first: current
// true and two versions, the newest first.
const HISTORY = {
  key: 'SHOP-D-1',
  current: true,
  versions: [
    {
      hash: 'caddbcd58d',
      stamp: 'SHOP-D-1@caddbcd58d',
      type: 'design',
      scope: 'SHOP',
      area: 'stack',
      area_title: 'Software stack',
      title: 'One database product',
      statement: 'Every service stores its data in PostgreSQL.',
      status: 'active',
      decided_by: 'github:ceo',
      decided_on: '2026-11-01',
      decided_under: null,
      decided_ref: null,
      authority: null,
      current: true,
      first: publicationRef('commit-3', '2026-11-10T09:00:00+00:00'),
      last: publicationRef('commit-4', '2026-12-01T08:30:00+00:00'),
    },
    {
      hash: '40ff75ae8d',
      stamp: 'SHOP-D-1@40ff75ae8d',
      type: 'design',
      scope: 'SHOP',
      area: 'stack',
      area_title: 'Software stack',
      title: 'One database product',
      statement: 'Every service stores its data in PostgreSQL 15.',
      status: 'retired',
      decided_by: 'github:ceo',
      decided_on: '2026-11-05',
      decided_under: null,
      decided_ref: null,
      authority: null,
      current: false,
      first: publicationRef('commit-2', '2026-11-05T10:00:00+00:00'),
      last: publicationRef('commit-2', '2026-11-05T10:00:00+00:00'),
    },
  ],
};

// Mock every /api/* call with one handler, registered before bootAs
// so the two auth routes bootAs adds answer the sign-in before it.
// GET /api/guidance answers the publication and the two items and is
// counted. GET /api/guidance/items/<key> is counted per key, waits at
// the next hold the test has queued (ctrl.holdNext, opened through
// openHold) if there is one, then answers what the test set
// (ctrl.answer). Every call not listed answers 404
// {"detail": "Not Found"}.
async function mockGuidanceApi(page) {
  const ctrl = {
    gets: 0,
    historyGets: { 'SHOP-D-1': 0, 'SHOP-D-2': 0 },
    answer: { status: 200, json: deepCopy(HISTORY) },
    holdNext: false,
    heldRoute: null,
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    if (request.method() === 'GET' && pathname === '/api/guidance') {
      ctrl.gets += 1;
      return route.fulfill({
        status: 200,
        json: { publication: deepCopy(PUBLICATION), items: deepCopy(ITEMS) },
      });
    }
    const historyMatch = /^\/api\/guidance\/items\/([^/]+)$/.exec(pathname);
    if (request.method() === 'GET' && historyMatch) {
      const key = decodeURIComponent(historyMatch[1]);
      ctrl.historyGets[key] = (ctrl.historyGets[key] || 0) + 1;
      if (ctrl.holdNext) {
        ctrl.holdNext = false;
        ctrl.heldRoute = route;
        return; // held: the test opens the hold
      }
      return route.fulfill(ctrl.answer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue2100 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockGuidanceApi(page);
  await bootAs(page, '/#/guidance', 'admin');

  // Open the hold the test queued: the held read answers what the
  // test set.
  const openHold = () => {
    ctrl.heldRoute.fulfill(ctrl.answer);
    ctrl.heldRoute = null;
  };

  const items = page.locator('[data-testid="guidance-item"]');
  const d1 = page.locator('[data-testid="guidance-item"][data-key="SHOP-D-1"]');
  const d2 = page.locator('[data-testid="guidance-item"][data-key="SHOP-D-2"]');
  const d1Button = d1.locator('[data-testid="guidance-history"]');
  const d2Button = d2.locator('[data-testid="guidance-history"]');
  const d1List = d1.locator('[data-testid="guidance-versions"]');
  const d1Skeleton = d1List.locator('[data-testid="guidance-versions-skeleton"]');
  const d1Bars = d1Skeleton.locator('.skel');
  const d1Rows = d1List.locator('[data-testid="guidance-version"]');
  const d1Line = d1List.locator('[data-testid="guidance-history-error"]');
  const d1Retry = d1List.locator('[data-testid="guidance-history-retry"]');
  const d1Alert = d1List.locator('[role="alert"]');

  // Once both items show.
  await expect(items).toHaveCount(2);
  expect(pageErrors).toEqual([]);

  /* ------- the list being read: the skeleton, aria-busy ---------- */
  ctrl.holdNext = true;
  await d1Button.click(); // open: the read goes out and is held
  await expect.poll(() => ctrl.historyGets['SHOP-D-1']).toBe(1);
  await expect(d1Button).toHaveAttribute('aria-expanded', 'true');
  await expect(d1List).toHaveAttribute('aria-busy', 'true');
  await expect(d1Skeleton).toBeVisible();
  await expect(d1Skeleton).toHaveAttribute('aria-hidden', 'true');
  await expect(d1Bars).toHaveCount(3);
  await expect(d1Bars.first()).toBeVisible();
  await expect(d1List).toHaveText('');
  await expect(d1Rows).toHaveCount(0);
  await expect(d1Line).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* --------- the settled list: the rows, no skeleton ------------- */
  openHold();
  await expect(d1Rows).toHaveCount(2);
  await expect(d1Skeleton).toHaveCount(0);
  await expect(d1List).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ------- the failed read: the 503, the line and the Retry ------ */
  await d1Button.click(); // close, no request
  await expect(d1Button).toHaveAttribute('aria-expanded', 'false');
  ctrl.answer = {
    status: 503,
    json: { detail: 'The history store is unavailable.' },
  };
  await d1Button.click(); // open: the 503
  await expect.poll(() => ctrl.historyGets['SHOP-D-1']).toBe(2);
  // The line sits in an element of the list with role="alert", with
  // the Retry in it.
  await expect(d1Alert).toHaveCount(1);
  await expect(d1Alert.locator('[data-testid="guidance-history-error"]')).toHaveText(
    'Couldn\u2019t load the history: The history store is unavailable.',
  );
  await expect(d1Line).toHaveText(
    'Couldn\u2019t load the history: The history store is unavailable.',
  );
  await expect(d1Retry).toHaveText('Retry');
  await expect(d1Retry).toHaveClass(/btn-secondary/);
  await expect(d1Rows).toHaveCount(0);
  await expect(d1Skeleton).toHaveCount(0);
  await expect(d1List).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ------------- the Retry: the read again, held ----------------- */
  ctrl.answer = { status: 200, json: deepCopy(HISTORY) };
  ctrl.holdNext = true;
  await d1Retry.click();
  await expect.poll(() => ctrl.historyGets['SHOP-D-1']).toBe(3);
  await expect(d1Button).toHaveAttribute('aria-expanded', 'true');
  await expect(d1List).toHaveAttribute('aria-busy', 'true');
  await expect(d1Skeleton).toBeVisible();
  await expect(d1Rows).toHaveCount(0);
  expect(pageErrors).toEqual([]);
  openHold();
  await expect(d1Rows).toHaveCount(2);
  await expect(d1Skeleton).toHaveCount(0);
  await expect(d1List).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ---------- the refused answer: the 200 that is not a --------- */
  await d1Button.click(); // close, no request
  await expect(d1Button).toHaveAttribute('aria-expanded', 'false');
  ctrl.answer = { status: 200, json: { key: 'SHOP-D-1', versions: 'none' } };
  await d1Button.click(); // open: the refused answer
  await expect.poll(() => ctrl.historyGets['SHOP-D-1']).toBe(4);
  await expect(d1Line).toHaveText('Couldn\u2019t load the history.');
  await expect(d1Rows).toHaveCount(0);
  await expect(d1Skeleton).toHaveCount(0);
  await expect(d1List).not.toHaveAttribute('aria-busy', 'true');
  expect(pageErrors).toEqual([]);

  /* ---------- a stale answer: the Retry's read, closed first ----- */
  ctrl.answer = { status: 200, json: deepCopy(HISTORY) };
  ctrl.holdNext = true;
  await d1Retry.click();
  await expect.poll(() => ctrl.historyGets['SHOP-D-1']).toBe(5);
  await d1Button.click(); // close while the answer is still out
  await expect(d1Button).toHaveAttribute('aria-expanded', 'false');
  openHold();
  await page.waitForTimeout(300);
  // The answer arrived after the close: it is discarded — the button
  // is closed, the list hidden, no row.
  await expect(d1Button).toHaveAttribute('aria-expanded', 'false');
  await expect(d1List).toBeHidden();
  await expect(d1Rows).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ----------------------------- at the end ---------------------- */
  // SHOP-D-2 was never opened, and its history was never read.
  await expect(d2Button).toHaveAttribute('aria-expanded', 'false');
  expect(ctrl.historyGets['SHOP-D-2']).toBe(0);
  // The guidance list went out exactly once.
  expect(ctrl.gets).toBe(1);
  expect(pageErrors).toEqual([]);

  /* ------------ non-admin pass: reload, sign in as 'user' --------- */
  // The session is wiped so the full reload starts signed out: bootAs
  // signs the non-admin in, the view still renders, and the admin-only
  // controls are absent while it does.
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/guidance', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(items).toHaveCount(2);
  await expect(d1Button).toBeVisible();
  await expect(d2Button).toBeVisible();
  await expect(page.locator('#guidance-root [data-admin-only]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
