// Proving spec for AIERP issue #2079 — the "Standing grants" section
// on the Releases screen (#/releases): its failed reads.
//
// A failed grants read or runs read — and a successful answer that
// is not a list — shows the "Couldn't load the standing grants" line
// Shared.loadErrorText (app/js/shared.js) writes, with the read's
// own message when there is one (a malformed answer carries none),
// in [data-testid="releases-grants-error"] with role="alert" and a
// Retry button ([data-testid="releases-grants-retry"]) right after
// the line that sends the three reads again; when both reads fail
// the grants read's line is the one that shows, and the Retry is
// disabled while a read is still out.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/aggregate/releases answers
// that nothing has been released yet, as of 2026-11-08 — no orders,
// every count 0 — and is counted; GET /api/standing-grants and GET
// /api/standing-grants/runs, whatever its query, each answer what
// the pass sets next for them, and are counted; the grants read
// starts with a 503 {"detail": "The database is unavailable."}, the
// runs read with a 200 [], and the failed runs read below is a 500
// {"detail": "The run log is unavailable."}; while the pass holds
// one of them its answer waits until the pass sends it. GET
// /api/settings answers 200 []. Every other call answers 404
// {"detail": "Not Found"}. Each Retry click waits until one new
// grants read, one new runs read and one new settings read have
// arrived, settles 400 ms, then proves it read nothing else — each
// of the three counts grew by exactly one and the releases count did
// not change.
//
// The pass runs as an ADMIN signed in through bootAs on #/releases
// at 1440x900, and records every page error: with the releases
// empty note showing, the section's button reads "Show standing
// grants" and none of the three reads has gone out; the click sends
// one of each read, and the 503 shows the line with role="alert",
// its enabled Retry (type="button", class btn-secondary) and the
// runs' "No runs yet." empty note, the button now "Refresh standing
// grants"; the Retry steers the grants read to a plain-text 500
// ("Request failed (500).") and to a 200 {"rows": []} (the line
// without a message); the runs read then fails (the runs line, the
// grants' "No standing grant yet." note), and a 200 {"runs": []}
// runs answer shows the line without a message; with both failing
// and the runs read answering first the runs line shows and the
// Retry is disabled until the held grants 503 is sent — then the
// grants line shows and the Retry is enabled — and with the grants
// read answering first the grants line shows while the runs read is
// held, the Retry re-enables when it is sent and the grants line
// stays; both 200 [] then show both empty notes with neither the
// line nor a Retry; the 503 set again, the button's click brings
// the line and its Retry back; and the page raises no error.
//
// It ends as a NON-ADMIN (role 'user') after a full reload with the
// session wiped: bootAs signs that user in, the screen still
// renders, and the admin-only create form stays out after the reads
// land.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2079 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass steers the section's failed reads in one test,
// then boots a second time for the non-admin; give slow CI runners
// room without weakening the assertions.
test.setTimeout(90000);

// The failed reads' first answers: a 503 whose detail carries its
// own full stop, which the API layer hands to the line as its
// message; a 500 whose body is plain text, so the API layer's
// message is "Request failed (500)."; the failed runs read, a 500
// whose detail carries its own full stop.
const DB_DOWN = { status: 503, json: { detail: 'The database is unavailable.' } };
const PLAIN_500 = {
  status: 500,
  contentType: 'text/plain',
  body: 'Internal Server Error',
};
const RUNS_DOWN = { status: 500, json: { detail: 'The run log is unavailable.' } };

// The releases answer: nothing has been released yet, as of
// 2026-11-08 — no orders, every count 0.
const RELEASES_EMPTY = {
  as_of: '2026-11-08',
  orders: [],
  counts: {
    awaiting_approval: 0,
    late: 0,
    partly_received: 0,
    received: 0,
  },
};

test('issue2079 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes, which answer the sign-in before it: the
  // releases read (counted) answers the empty answer, the grants
  // and runs reads (counted) answer what the pass sets next for
  // them — held while the pass holds one of them — and the settings
  // read (counted) answers 200 []. Everything else answers 404.
  const ctrl = {
    grantsAnswer: { ...DB_DOWN },
    grantsHold: false,
    runsAnswer: { status: 200, json: [] },
    runsHold: false,
    heldRoute: null,
    heldAnswer: null,
    grantsGets: 0,
    runsGets: 0,
    settingsGets: 0,
    releasesGets: 0,
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/aggregate/releases') {
      ctrl.releasesGets += 1;
      return route.fulfill({ status: 200, json: RELEASES_EMPTY });
    }
    if (url.pathname === '/api/standing-grants') {
      ctrl.grantsGets += 1;
      if (ctrl.grantsHold) {
        ctrl.grantsHold = false;
        ctrl.heldRoute = route;
        ctrl.heldAnswer = ctrl.grantsAnswer;
        return undefined; // held: the pass sends the answer
      }
      return route.fulfill(ctrl.grantsAnswer);
    }
    if (url.pathname === '/api/standing-grants/runs') {
      ctrl.runsGets += 1;
      if (ctrl.runsHold) {
        ctrl.runsHold = false;
        ctrl.heldRoute = route;
        ctrl.heldAnswer = ctrl.runsAnswer;
        return undefined;
      }
      return route.fulfill(ctrl.runsAnswer);
    }
    if (url.pathname === '/api/settings') {
      ctrl.settingsGets += 1;
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/releases', 'admin');

  const releasesEmpty = page.locator('[data-testid="releases-empty"]');
  const showButton = page.locator('[data-testid="releases-grants-show"]');
  const errorLine = page.locator('[data-testid="releases-grants-error"]');
  const retryButton = page.locator('[data-testid="releases-grants-retry"]');
  const grantsEmpty = page.locator('[data-testid="releases-grants-empty"]');
  const runsEmpty = page.locator('[data-testid="releases-grant-runs-empty"]');
  const createForm = page.locator('[data-testid="releases-grant-form"]');

  // The three reads' counters as one snapshot.
  const reads = () => ({
    grants: ctrl.grantsGets,
    runs: ctrl.runsGets,
    settings: ctrl.settingsGets,
    releases: ctrl.releasesGets,
  });

  // Wait until one new grants read, one new runs read and one new
  // settings read have arrived.
  async function waitOneOfEach(before) {
    await expect.poll(() => ctrl.grantsGets).toBe(before.grants + 1);
    await expect.poll(() => ctrl.runsGets).toBe(before.runs + 1);
    await expect.poll(() => ctrl.settingsGets).toBe(before.settings + 1);
  }

  // "It reads nothing else": after a 400 ms settle, each of the
  // three counts has grown by exactly one and the releases count has
  // not changed.
  async function readNothingElse(before) {
    await page.waitForTimeout(400);
    expect(ctrl.grantsGets).toBe(before.grants + 1);
    expect(ctrl.runsGets).toBe(before.runs + 1);
    expect(ctrl.settingsGets).toBe(before.settings + 1);
    expect(ctrl.releasesGets).toBe(before.releases);
  }

  // A Retry click: wait until one new grants read, one new runs
  // read and one new settings read have arrived, then prove it read
  // nothing else.
  async function clickRetry() {
    const before = reads();
    await retryButton.click();
    await waitOneOfEach(before);
    await readNothingElse(before);
  }

  // Send the held read's answer.
  async function sendHeld() {
    await expect.poll(() => ctrl.heldRoute !== null).toBeTruthy();
    const heldRoute = ctrl.heldRoute;
    const heldAnswer = ctrl.heldAnswer;
    ctrl.heldRoute = null;
    ctrl.heldAnswer = null;
    heldRoute.fulfill(heldAnswer);
  }

  // --- the empty releases, the section, no read yet ------------------
  await expect(releasesEmpty).toBeVisible();
  await expect(showButton).toHaveText('Show standing grants');
  expect(ctrl.grantsGets).toBe(0);
  expect(ctrl.runsGets).toBe(0);
  expect(ctrl.settingsGets).toBe(0);

  // --- the click: one of each read, the 503 line and its Retry ------
  const firstClick = reads();
  await showButton.click();
  await waitOneOfEach(firstClick);
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The database is unavailable.',
  );
  await expect(errorLine).toHaveAttribute('role', 'alert');
  await expect(retryButton).toHaveText('Retry');
  await expect(retryButton).toHaveAttribute('type', 'button');
  await expect(retryButton).toHaveClass(/btn-secondary/);
  await expect(retryButton).toBeEnabled();
  await expect(runsEmpty).toHaveText('No runs yet.');
  await expect(showButton).toHaveText('Refresh standing grants');

  // --- a plain-text 500: the line with the status -------------------
  ctrl.grantsAnswer = { ...PLAIN_500 };
  await clickRetry();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: Request failed (500).',
  );

  // --- a 200 that is not a list: the line without a message ---------
  ctrl.grantsAnswer = { status: 200, json: { rows: [] } };
  await clickRetry();
  await expect(errorLine).toHaveText('Couldn\u2019t load the standing grants.');

  // --- the failed runs read: the runs line, the grants' note --------
  ctrl.grantsAnswer = { status: 200, json: [] };
  ctrl.runsAnswer = { ...RUNS_DOWN };
  await clickRetry();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The run log is unavailable.',
  );
  await expect(grantsEmpty).toHaveText('No standing grant yet.');

  // --- a 200 runs answer that is not a list: no message -------------
  ctrl.runsAnswer = { status: 200, json: { runs: [] } };
  await clickRetry();
  await expect(errorLine).toHaveText('Couldn\u2019t load the standing grants.');

  // --- both fail, the runs read answers first -----------------------
  // The grants read is held; its 503 waits until the pass sends it.
  ctrl.grantsAnswer = { ...DB_DOWN };
  ctrl.grantsHold = true;
  ctrl.runsAnswer = { ...RUNS_DOWN };
  await clickRetry();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The run log is unavailable.',
  );
  await expect(retryButton).toBeDisabled();
  // The held grants answer arrives: the grants line takes over, and
  // the Retry re-enables.
  await sendHeld();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The database is unavailable.',
  );
  await expect(retryButton).toBeEnabled();

  // --- both fail, the grants read answers first ---------------------
  // The same two answers; the runs read is held this time.
  ctrl.runsHold = true;
  await clickRetry();
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The database is unavailable.',
  );
  await expect(retryButton).toBeDisabled();
  await sendHeld();
  await expect(retryButton).toBeEnabled();
  await page.waitForTimeout(400);
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The database is unavailable.',
  );

  // --- both 200 []: the empty notes, no line, no Retry --------------
  ctrl.grantsAnswer = { status: 200, json: [] };
  ctrl.runsAnswer = { status: 200, json: [] };
  await clickRetry();
  await expect(grantsEmpty).toHaveText('No standing grant yet.');
  await expect(runsEmpty).toHaveText('No runs yet.');
  await expect(errorLine).toHaveCount(0);
  await expect(retryButton).toHaveCount(0);

  // --- the 503 again: the button's click, the line and Retry back ---
  ctrl.grantsAnswer = { ...DB_DOWN };
  const lastClick = reads();
  await showButton.click();
  await waitOneOfEach(lastClick);
  await expect(errorLine).toHaveText(
    'Couldn\u2019t load the standing grants: The database is unavailable.',
  );
  await expect(retryButton).toHaveCount(1);
  await expect(retryButton).toBeEnabled();
  expect(pageErrors).toEqual([]);

  // --- the viewer pass: a full reload, the 'user' role --------------
  // The session is wiped, so the reload starts signed out: bootAs
  // signs the non-admin in, the screen still renders, and the
  // admin-only create form stays out after the reads land.
  ctrl.grantsAnswer = { status: 200, json: [] };
  ctrl.runsAnswer = { status: 200, json: [] };
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/releases', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('#view-releases')).toBeVisible();
  await expect(releasesEmpty).toBeVisible();
  await expect(showButton).toHaveText('Show standing grants');
  const viewerClick = reads();
  await showButton.click();
  await waitOneOfEach(viewerClick);
  await expect(grantsEmpty).toHaveText('No standing grant yet.');
  await expect(runsEmpty).toHaveText('No runs yet.');
  await expect(createForm).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
