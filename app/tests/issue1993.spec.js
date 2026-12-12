// Proving spec for AIERP issue #1993 — the stamp lookup leaves the
// Guidance view (#/guidance) and becomes a panel of its own, the
// module app/js/guidance-lookup.js, registered on
// window.GuidancePanels under the name "lookup" and loaded before
// app/js/guidance.js.
//
// The view lists its panels in PANEL_NAMES (exactly ['lookup']); at
// boot it attaches each panel whose script loaded, handing it one
// host object — the view's render, str, dateOf, statementHtml,
// historyValid and itemsOf, plus find (answers state.find), setFind
// (sets it) and data (answers state.data). A panel has attach,
// render (its block, or nothing) and reset (the sign-out), and may
// have findChanged (the find text or the answer changed), reloading
// (a re-read of the guidance starts) and click (a button the view
// does not handle itself was pressed; true when the button was the
// panel's own). The panels' blocks render in the view's panel order,
// above the item sections, in place of "No item matches." when
// nothing matches; a panel whose script did not load is absent, and
// the screen works without it.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own routes (session.js): the guidance
// answers publication 7 from commit-7 with two active design items
// — SHOP-D-1, stamp SHOP-D-1@caddbcd58d, "One database product", and
// SHOP-B-1, stamp SHOP-B-1@1111111111, in an area of its own, whose
// statement quotes the stamp SHOP-N-1@0000000001; the stamps answer
// SHOP-D-1@40ff75ae8d (an earlier, superseded SHOP-D-1, its
// statement bolding PostgreSQL 15, one version),
// SHOP-N-1@0000000001 (the current SHOP-N-1, one version) and
// SHOP-R-1@0282fa9675 (a withdrawn SHOP-R-1, current and superseded
// both false, two versions — the usual pair commit-2 on 2026-11-05
// and commit-3 on 2026-11-08, plus commit-1 on 2026-11-01 to
// commit-2 on 2026-11-05), and 404 for every other stamp; the test
// can make every stamp answer 500, and can hold the next stamp read
// to answer it later with any answer. Everything else answers 404,
// and every request that is not a GET is recorded.
//
// The pass, as an admin through bootAs on #/guidance at 1440x900:
// the panel's registered object keys read attach, render, reset,
// findChanged, reloading and click, in that order, and both items
// show with no lookup block; the stamp an item carries sends no
// read; an earlier version sends one read to
// /api/guidance/stamps/SHOP-D-1%4040ff75ae8d and its block shows
// the heading, the title, the statement with a strong reading
// "PostgreSQL 15", the state line, the one version row and the
// "Show the item as it is now" button, in place of the items and
// the note — the same find with a space after it sends no second
// read, and the button puts SHOP-D-1 in the find with the block
// gone and no read; the current version's block has its heading, no
// state line and no button, with SHOP-B-1 (whose statement quotes
// the stamp) after it; the withdrawn item's block has its heading,
// the state line and its two version rows in the answer's order,
// with no button; a stamp never held reads "AISCP has never held
// the stamp ..." with no "No item matches."; with the stamps
// answering 500 the block reads "The stamp could not be looked
// up.", and with them answering again "Try again" sends exactly one
// more read, whose 404's note shows, and the find "database"
// removes the block; a Refresh while a read is out clears the
// in-flight block, reads the guidance again and sends one more read
// of the stamp whose answer shows the heading, the held read's 404
// does not change it, and another Refresh reads the guidance again
// but sends no stamp read; a sign-out while a read is out (a direct
// window.Guidance.reset()) removes the block, the held read's 200
// does not bring it back, and window.Guidance.activate() after the
// hash is replaced (no hashchange) with ?find=<stamp> re-applies
// the find, shows the heading, and sends exactly one more read; a
// second page that aborts js/guidance-lookup.js has no
// window.GuidancePanels.lookup — both items show, the never-held
// reads show "No item matches." or the quoting item, a Refresh
// keeps the item, and no stamp read went out; and the sources:
// index.html loads js/guidance-lookup.js before js/guidance.js, and
// guidance.js without its comments names none of the five constants
// and eight functions the panel took with it, nor /api/guidance/
// stamps/ nor "lookup.", its PANEL_NAMES exactly ['lookup']. No
// request other than a GET goes out, and no page error is raised on
// either page.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1993 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// CodeAgent terminal-state hook (frontend_recipe.build_terminal_state_hook)
// CodeAgent#750: once this proof's own assertions pass, nothing on the page may still
// show a loading placeholder. A render path that never reaches its terminal state
// (data, an empty note, or an error) is a defect the proof did not ask about. Elements
// under [data-loading-ok] are exempt. Generated by the engine at write time -- edit
// the generator, not this block.
test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus || page.isClosed()) return;
  const stuck = await page.evaluate((markers) => Array.from(document.querySelectorAll('body *')).filter((el) => {
    if (el.children.length || el.closest('[data-loading-ok]')) return false;
    const t = (el.textContent || '').trim();
    if (!t || !markers.some((m) => t === m || t.startsWith(m))) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }).map((el) => {
    const p = el.closest('[data-panel]');
    const cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    return (p && p.getAttribute('data-panel')) || (el.tagName.toLowerCase() + (cls ? '.' + cls : ''));
  }), ["Loading data\u2026", "Loading data...", "Loading\u2026", "Loading..."]).catch(() => []);
  test.expect(stuck, `element(s) still showing a loading placeholder after the proof: ${stuck.join(', ')} -- every render path must reach a terminal state (data, an empty note or an error), or declare data-loading-ok`).toEqual([]);
});

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The publication the guidance mock answers with: publication 7, from
// commit-7.
const PUBLICATION = {
  id: 7,
  source: 'commit-7',
  published_at: '2026-11-12T08:30:00+00:00',
  published_by: 'admin',
  item_count: 2,
};

// The two active design items of the answer.
const ITEM_D1 = {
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
};

// In an area of its own, its statement quotes SHOP-N-1@0000000001.
const ITEM_B1 = {
  key: 'SHOP-B-1',
  hash: '1111111111',
  stamp: 'SHOP-B-1@1111111111',
  type: 'design',
  scope: 'SHOP',
  area: 'boundary',
  area_title: 'The boundary',
  title: 'The quoted stamp',
  statement: 'Before the change the item held the stamp SHOP-N-1@0000000001.',
  status: 'active',
  decided_by: 'github:ceo',
  decided_on: '2026-11-01',
  decided_under: null,
  decided_ref: null,
  authority: null,
  since: '2026-11-10T09:00:00+00:00',
};

// A version's first and last publications, which differ; the usual
// pair is commit-2 on 2026-11-05 and commit-3 on 2026-11-08, and
// SHOP-R-1's second version runs from commit-1 on 2026-11-01 to
// commit-2 on 2026-11-05.
function publicationRef(id, source, at) {
  return { publication_id: id, source: source, published_at: at, published_by: 'admin' };
}

const USUAL_FIRST = publicationRef(2, 'commit-2', '2026-11-05T10:00:00+00:00');
const USUAL_LAST = publicationRef(3, 'commit-3', '2026-11-08T12:00:00+00:00');
const OLDER_FIRST = publicationRef(1, 'commit-1', '2026-11-01T09:00:00+00:00');
const OLDER_LAST = publicationRef(2, 'commit-2', '2026-11-05T10:00:00+00:00');

function stampVersion(stamp, first, last, statement) {
  return {
    stamp: stamp,
    status: 'active',
    current: null,
    statement: statement,
    decided_by: 'github:ceo',
    decided_on: '2026-11-01',
    first: first,
    last: last,
  };
}

// The stamps the mock answers; every other stamp answers 404.
const STAMPS = {
  'SHOP-D-1@40ff75ae8d': {
    stamp: 'SHOP-D-1@40ff75ae8d',
    key: 'SHOP-D-1',
    hash: '40ff75ae8d',
    type: 'design',
    title: 'One database product',
    statement: 'Every service stores its data in **PostgreSQL 15**.',
    current: false,
    superseded: true,
    versions: [
      stampVersion(
        'SHOP-D-1@40ff75ae8d',
        USUAL_FIRST,
        USUAL_LAST,
        'Every service stores its data in **PostgreSQL 15**.',
      ),
    ],
  },
  'SHOP-N-1@0000000001': {
    stamp: 'SHOP-N-1@0000000001',
    key: 'SHOP-N-1',
    hash: '0000000001',
    type: 'direction',
    title: 'T',
    statement: 'S.',
    current: true,
    superseded: false,
    versions: [stampVersion('SHOP-N-1@0000000001', USUAL_FIRST, USUAL_LAST, 'S.')],
  },
  'SHOP-R-1@0282fa9675': {
    stamp: 'SHOP-R-1@0282fa9675',
    key: 'SHOP-R-1',
    hash: '0282fa9675',
    type: 'roadmap',
    title: 'T',
    statement: 'S.',
    current: false,
    superseded: false,
    versions: [
      stampVersion('SHOP-R-1@0282fa9675', USUAL_FIRST, USUAL_LAST, 'S.'),
      stampVersion('SHOP-R-1@0282fa9675', OLDER_FIRST, OLDER_LAST, 'S.'),
    ],
  },
};

// Every /api/* call the app makes, mocked in one handler that reads
// ctrl on every request: the guidance answers publication 7 with the
// two items; a stamp read answers from STAMPS (or ctrl.stampStatus,
// or is held for the test when ctrl.stampHoldNext is set, to answer
// later through ctrl.stampHeldRoute with any answer); everything
// else 404s. Every guidance read and stamp read is counted, the
// stamp reads' paths recorded, and every non-GET method kept for the
// read-only check. Register before bootAs's own auth routes, so
// those answer first.
async function mockApi(page) {
  const ctrl = {
    gets: 0,
    stampGets: 0,
    stampPaths: [],
    stampStatus: 200,
    stampHoldNext: false,
    stampHeldRoute: null,
    nonGets: [],
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() !== 'GET') {
      ctrl.nonGets.push(request.method() + ' ' + path);
    }
    if (path === '/api/guidance') {
      ctrl.gets += 1;
      return route.fulfill({
        status: 200,
        json: {
          publication: PUBLICATION,
          items: JSON.parse(JSON.stringify([ITEM_D1, ITEM_B1])),
        },
      });
    }
    if (path.startsWith('/api/guidance/stamps/')) {
      ctrl.stampGets += 1;
      ctrl.stampPaths.push(path);
      const stamp = decodeURIComponent(path.slice('/api/guidance/stamps/'.length));
      if (ctrl.stampHoldNext) {
        ctrl.stampHoldNext = false;
        ctrl.stampHeldRoute = route;
        return; // held: the test answers it later, with any answer
      }
      if (ctrl.stampStatus !== 200) {
        return route.fulfill({ status: ctrl.stampStatus, json: { detail: 'unavailable' } });
      }
      const payload = STAMPS[stamp];
      if (!payload) {
        return route.fulfill({ status: 404, json: { detail: 'Unknown guidance stamp' } });
      }
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(payload)) });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue1993 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockApi(page);
  await bootAs(page, '/#/guidance', 'admin');

  const items = page.locator('[data-testid="guidance-item"]');
  const findInput = page.locator('[data-testid="guidance-find"]');
  const lookup = page.locator('[data-testid="guidance-lookup"]');
  const nomatch = page.locator('[data-testid="guidance-nomatch"]');

  // --- the panel --------------------------------------------------------
  // The panel registers on window.GuidancePanels under its name, its
  // object's keys in the contract's order.
  const panelKeys = await page.evaluate(() =>
    window.GuidancePanels && window.GuidancePanels.lookup
      ? Object.keys(window.GuidancePanels.lookup)
      : null,
  );
  expect(panelKeys).toEqual(['attach', 'render', 'reset', 'findChanged', 'reloading', 'click']);

  // Both items show, and no lookup block does.
  await expect(items).toHaveCount(2);
  await expect(items.nth(0)).toHaveAttribute('data-key', 'SHOP-D-1');
  await expect(items.nth(1)).toHaveAttribute('data-key', 'SHOP-B-1');
  await expect(lookup).toHaveCount(0);
  expect(ctrl.stampGets).toBe(0);

  // --- an item's own stamp ----------------------------------------------
  // The stamp an item of the answer carries: one item shows, no stamp
  // read goes out, no block.
  await findInput.fill('SHOP-D-1@caddbcd58d');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-key', 'SHOP-D-1');
  await expect(lookup).toHaveCount(0);
  await expect(nomatch).toHaveCount(0);
  expect(ctrl.stampGets).toBe(0);

  // --- a superseded stamp -------------------------------------------------
  await findInput.fill('SHOP-D-1@40ff75ae8d');
  await expect.poll(() => ctrl.stampGets).toBe(1);
  expect(ctrl.stampPaths[0]).toBe('/api/guidance/stamps/SHOP-D-1%4040ff75ae8d');
  await expect(lookup).toHaveCount(1);
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-D-1@40ff75ae8d is an earlier version of SHOP-D-1.',
  );
  await expect(lookup.locator('.g-lookup-title')).toHaveText('One database product');
  await expect(lookup.locator('.g-lookup-statement strong')).toHaveText('PostgreSQL 15');
  await expect(lookup.locator('[data-testid="guidance-lookup-state"]')).toHaveText(
    'The item reads differently now.',
  );
  await expect(lookup.locator('[data-testid="guidance-lookup-version"]')).toHaveCount(1);
  await expect(lookup.locator('[data-testid="guidance-lookup-version"]')).toHaveText(
    'In AISCP from 2026-11-05 (commit-2) to 2026-11-08 (commit-3).',
  );
  await expect(lookup.locator('[data-testid="guidance-lookup-current"]')).toHaveText(
    'Show the item as it is now',
  );
  // No item and no "No item matches." show.
  await expect(items).toHaveCount(0);
  await expect(nomatch).toHaveCount(0);

  // The same find with a space after it sends no second read.
  await findInput.fill('SHOP-D-1@40ff75ae8d ');
  await expect(lookup).toHaveCount(1);
  expect(ctrl.stampGets).toBe(1);

  // --- show the item as it is now -----------------------------------------
  await lookup.locator('[data-testid="guidance-lookup-current"]').click();
  await expect(findInput).toHaveValue('SHOP-D-1');
  await expect(lookup).toHaveCount(0);
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-key', 'SHOP-D-1');
  expect(ctrl.stampGets).toBe(1);

  // --- the current version ---------------------------------------------------
  await findInput.fill('SHOP-N-1@0000000001');
  await expect.poll(() => ctrl.stampGets).toBe(2);
  await expect(lookup).toHaveCount(1);
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-N-1@0000000001 is the current version of SHOP-N-1.',
  );
  await expect(lookup.locator('[data-testid="guidance-lookup-state"]')).toHaveCount(0);
  await expect(lookup.locator('[data-testid="guidance-lookup-current"]')).toHaveCount(0);
  // SHOP-B-1 shows, after the block — its statement quotes the stamp.
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-key', 'SHOP-B-1');
  const itemFollowsBlock = await page.evaluate(() => {
    const block = document.querySelector('[data-testid="guidance-lookup"]');
    const item = document.querySelector('[data-testid="guidance-item"]');
    return !!block && !!item && (block.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  expect(itemFollowsBlock).toBe(true);

  // --- a withdrawn item --------------------------------------------------------
  await findInput.fill('SHOP-R-1@0282fa9675');
  await expect.poll(() => ctrl.stampGets).toBe(3);
  await expect(lookup).toHaveCount(1);
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-R-1@0282fa9675 is an earlier version of SHOP-R-1.',
  );
  await expect(lookup.locator('[data-testid="guidance-lookup-state"]')).toHaveText(
    'The item is no longer published.',
  );
  // The two version rows read their two periods in the answer's order.
  const withdrawnRows = lookup.locator('[data-testid="guidance-lookup-version"]');
  await expect(withdrawnRows).toHaveCount(2);
  await expect(withdrawnRows.nth(0)).toHaveText(
    'In AISCP from 2026-11-05 (commit-2) to 2026-11-08 (commit-3).',
  );
  await expect(withdrawnRows.nth(1)).toHaveText(
    'In AISCP from 2026-11-01 (commit-1) to 2026-11-05 (commit-2).',
  );
  await expect(lookup.locator('[data-testid="guidance-lookup-current"]')).toHaveCount(0);

  // --- a stamp never held --------------------------------------------------------
  await findInput.fill('SHOP-B-9@0000000000');
  await expect.poll(() => ctrl.stampGets).toBe(4);
  await expect(lookup).toHaveCount(1);
  await expect(lookup.locator('.g-lookup-note')).toHaveText(
    'AISCP has never held the stamp SHOP-B-9@0000000000.',
  );
  await expect(nomatch).toHaveCount(0);

  // --- a failure ---------------------------------------------------------------------
  ctrl.stampStatus = 500;
  await findInput.fill('SHOP-B-8@0000000000');
  await expect.poll(() => ctrl.stampGets).toBe(5);
  await expect(lookup.locator('.g-lookup-error')).toHaveText('Couldn\u2019t load the stamp: unavailable.');
  await expect(lookup.locator('[data-testid="guidance-lookup-retry"]')).toHaveText('Retry');
  // With the stamps answering again, the Retry sends exactly one more
  // read, and the 404's note shows.
  ctrl.stampStatus = 200;
  await lookup.locator('[data-testid="guidance-lookup-retry"]').click();
  await expect.poll(() => ctrl.stampGets).toBe(6);
  expect(ctrl.stampPaths[5]).toBe('/api/guidance/stamps/SHOP-B-8%400000000000');
  await expect(lookup.locator('.g-lookup-note')).toHaveText(
    'AISCP has never held the stamp SHOP-B-8@0000000000.',
  );
  // The find "database" then removes the block.
  await findInput.fill('database');
  await expect(lookup).toHaveCount(0);
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-key', 'SHOP-D-1');

  // --- a Refresh while a read is out --------------------------------------------------
  ctrl.stampHoldNext = true;
  await findInput.fill('SHOP-N-1@0000000001');
  await expect.poll(() => ctrl.stampGets).toBe(7);
  await expect(lookup.locator('.g-lookup-loading')).toHaveText(
    'Looking up SHOP-N-1@0000000001...',
  );
  const refreshGets = ctrl.gets;
  await page.click('[data-testid="guidance-refresh"]');
  // The Refresh reads the guidance again and sends one more read of
  // the stamp, whose answer shows the heading.
  await expect.poll(() => ctrl.gets).toBe(refreshGets + 1);
  await expect.poll(() => ctrl.stampGets).toBe(8);
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-N-1@0000000001 is the current version of SHOP-N-1.',
  );
  // The held read then answers 404, and the heading stays.
  await ctrl.stampHeldRoute.fulfill({ status: 404, json: { detail: 'Unknown guidance stamp' } });
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-N-1@0000000001 is the current version of SHOP-N-1.',
  );
  // Another Refresh reads the guidance again but sends no stamp read,
  // and the heading stays.
  await page.click('[data-testid="guidance-refresh"]');
  await expect.poll(() => ctrl.gets).toBe(refreshGets + 2);
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-N-1@0000000001 is the current version of SHOP-N-1.',
  );
  expect(ctrl.stampGets).toBe(8);

  // --- a sign-out while a read is out ----------------------------------------------------
  ctrl.stampHoldNext = true;
  await findInput.fill('SHOP-R-1@0282fa9675');
  await expect.poll(() => ctrl.stampGets).toBe(9);
  await expect(lookup.locator('.g-lookup-loading')).toHaveText(
    'Looking up SHOP-R-1@0282fa9675...',
  );
  await page.evaluate(() => window.Guidance.reset());
  await expect(lookup).toHaveCount(0);
  // The held read then answers 200, and still no block shows.
  await ctrl.stampHeldRoute.fulfill({
    status: 200,
    json: JSON.parse(JSON.stringify(STAMPS['SHOP-R-1@0282fa9675'])),
  });
  await expect(lookup).toHaveCount(0);
  // The hash is replaced, so no hashchange fires; the view's own
  // activation re-applies the find.
  const stampGetsAfterReset = ctrl.stampGets;
  await page.evaluate(() => {
    history.replaceState(null, '', '#/guidance?find=SHOP-R-1%400282fa9675');
  });
  await page.evaluate(() => window.Guidance.activate());
  await expect(findInput).toHaveValue('SHOP-R-1@0282fa9675');
  await expect(lookup.locator('.g-lookup-head')).toHaveText(
    'SHOP-R-1@0282fa9675 is an earlier version of SHOP-R-1.',
  );
  // Exactly one more read went out.
  expect(ctrl.stampGets).toBe(stampGetsAfterReset + 1);
  expect(ctrl.nonGets).toEqual([]);
  expect(pageErrors).toEqual([]);

  // --- without the module ---------------------------------------------------------------
  // The second page never gets the panel's script.
  const barePage = await page.context().newPage();
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(String(error)));
  barePage.setViewportSize({ width: 1440, height: 900 });
  await barePage.route('**/js/guidance-lookup.js', (route) => route.abort());
  const bareCtrl = await mockApi(barePage);
  await bootAs(barePage, '/#/guidance', 'admin');

  const bareItems = barePage.locator('[data-testid="guidance-item"]');
  const bareFind = barePage.locator('[data-testid="guidance-find"]');
  const bareLookup = barePage.locator('[data-testid="guidance-lookup"]');

  // No panel on the registry.
  const barePanel = await barePage.evaluate(
    () => (window.GuidancePanels && window.GuidancePanels.lookup) || null,
  );
  expect(barePanel).toBeNull();

  // Both items show, and no block does.
  await expect(bareItems).toHaveCount(2);
  await expect(bareLookup).toHaveCount(0);

  // The never-looked-up stamp: "No item matches.", no block, no read.
  await bareFind.fill('SHOP-D-1@40ff75ae8d');
  await expect(barePage.locator('[data-testid="guidance-nomatch"]')).toHaveCount(1);
  await expect(bareLookup).toHaveCount(0);

  // The quoted stamp: SHOP-B-1 shows.
  await bareFind.fill('SHOP-N-1@0000000001');
  await expect(bareItems).toHaveCount(1);
  await expect(bareItems.first()).toHaveAttribute('data-key', 'SHOP-B-1');

  // Refresh reads the guidance again, and SHOP-B-1 still shows.
  const bareGets = bareCtrl.gets;
  await barePage.click('[data-testid="guidance-refresh"]');
  await expect.poll(() => bareCtrl.gets).toBe(bareGets + 1);
  await expect(bareItems).toHaveCount(1);
  await expect(bareItems.first()).toHaveAttribute('data-key', 'SHOP-B-1');
  expect(bareCtrl.stampGets).toBe(0);
  await expect(bareLookup).toHaveCount(0);
  expect(bareErrors).toEqual([]);

  // --- the sources -----------------------------------------------------------------------
  const appDir = path.join(__dirname, '..');

  // index.html loads the panel's script before the view's.
  const indexHtml = fs.readFileSync(path.join(appDir, 'index.html'), 'utf8');
  const lookupScript = indexHtml.indexOf('js/guidance-lookup.js');
  const guidanceScript = indexHtml.indexOf('js/guidance.js');
  expect(lookupScript).toBeGreaterThanOrEqual(0);
  expect(guidanceScript).toBeGreaterThan(lookupScript);

  // guidance.js, with its comments removed, names none of the five
  // constants and eight functions the panel took with it, nor
  // /api/guidance/stamps/ nor "lookup.", and its PANEL_NAMES is
  // exactly ['lookup'].
  const guidanceSource = fs.readFileSync(path.join(appDir, 'js', 'guidance.js'), 'utf8');
  const codeOnly = guidanceSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const removedNames = [
    'STAMP_PATTERN',
    'LOOKUP_FAILED',
    'LOOKUP_CURRENT_BUTTON',
    'STATE_SUPERSEDED',
    'STATE_WITHDRAWN',
    'stampOfFind',
    'answerCarriesStamp',
    'clearLookup',
    'sendLookupRequest',
    'maybeLookup',
    'showCurrentItem',
    'lookupVersionLine',
    'lookupBlockHtml',
  ];
  for (const name of removedNames) {
    expect(codeOnly, name + ' still named in app/js/guidance.js').not.toContain(name);
  }
  expect(codeOnly).not.toContain('/api/guidance/stamps/');
  expect(codeOnly).not.toContain('lookup.');
  expect(/var\s+PANEL_NAMES\s*=\s*\[\s*'lookup'\s*\]/.test(codeOnly)).toBe(true);
});
