// Proving spec for AIERP issue #2034 — the Overview view's
// (app/js/overview.js) latest-read rule: only a region's latest
// read counts.
//
// The view's loadRegion numbers every read it starts — readCount,
// one per call — and keeps the number in latestRead, by the
// region's id: an answer draws, and a failure shows its error,
// only while the read is still the region's latest. The count
// never restarts across a sign-out, so a read started before the
// sign-out settles with a number no region of the next session
// holds, and draws nothing.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE handler (page.route, registered before
// bootAs's auth routes, the way bootAs requires): a call that is
// not a GET answers 404, and each GET belongs to the generation
// the controller holds when it arrives, starting at 1. The test
// holds a generation — its answers wait until the test releases
// them — and marks one failing — its answers are then 500. The
// twelve Overview paths answer generation g as the criterion
// names them — the decisions summary at base 100 / 200 / 300 /
// 1000, the three lists empty, the one released order PO00000<g>
// awaiting approval g days, and the abc, exceptions, measure,
// supply, overrides, work and grants answers each scaled by g —
// and every other path answers 404.
//
// The pass signs in as an admin through bootAs on #/overview at
// 1440x900, records every page error, and walks the steps: the
// boot's reads (generation 1) draw with no region's snapshot
// null; a newer read that answers first (generation 2 held,
// generation 3 drawn, generation 2 released) leaves the snapshot
// unchanged; an older read that fails last (generation 4 held and
// failing, generation 5 drawn, generation 4 released) leaves the
// snapshot unchanged with no alert in the view; a sign-out
// (generation 6 held, signed out, generation 6 released) leaves
// the snapshot unchanged; and the next session (generation 7 held
// across a sign-in and a sign-out, generation 8 held, generation
// 7 released, generation 8 released) leaves the snapshot
// unchanged until generation 8 draws. The page raises no error.
//
// The identity pass, a second pass in the same test after a full
// reload, signs in a non-admin (role 'user') through bootAs with
// the same mocks: the admin-only control is absent while the page
// still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2034 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs, signIn } = require('./session');

// The twelve Overview paths: the tiles' and the three list
// cards' shared summary read, the three lists, the Released
// orders card, and the six panels' own reads (the exceptions
// panel's list and measure).
const OVERVIEW_PATHS = [
  '/api/decisions/summary',
  '/api/drift',
  '/api/excess',
  '/api/stockout',
  '/api/aggregate/releases',
  '/api/abc',
  '/api/exceptions',
  '/api/exceptions/proposals',
  '/api/supply-plan/summary',
  '/api/forecast/overrides/proposals',
  '/api/work/scorecard',
  '/api/standing-grants/record',
];

// The twelve regions the snapshot covers, in the criterion's
// order.
const REGION_IDS = [
  'ov-region-tiles',
  'ov-region-card-drift',
  'ov-region-card-excess',
  'ov-region-card-stockout',
  'ov-region-releases',
  'ov-region-abc',
  'ov-region-exceptions',
  'ov-region-supply',
  'ov-region-overrides',
  'ov-region-work',
  'ov-region-grants',
  'ov-attention-body',
];

// The generation g's answer for the Overview's paths; null for a
// path none of the twelve names (the 404).
function answerFor(path, g) {
  const summaryBucket = (base) => ({
    accepted: { money: base * g, count: g },
    applied: { money: 0, count: 0 },
    outstanding: { money: base * g, count: g },
    dismissed: { count: 0 },
  });
  switch (path) {
    case '/api/decisions/summary':
      return {
        drift: summaryBucket(100),
        excess: summaryBucket(200),
        stockout: summaryBucket(300),
        total: summaryBucket(1000),
      };
    case '/api/drift':
    case '/api/excess':
    case '/api/stockout':
      return [];
    case '/api/aggregate/releases':
      return {
        as_of: '2026-12-09',
        orders: [
          {
            order_nbr: 'PO00000' + g,
            state: 'awaiting_approval',
            value: (1000 * g).toFixed(2),
            days_waiting: g,
          },
        ],
        counts: { awaiting_approval: 1, late: 0, partly_received: 0, received: 0 },
      };
    case '/api/abc':
      return {
        total_annual_value: 1000 * g,
        counts: { A: g, B: 0, C: 0, unclassified: 0 },
        rows: [],
      };
    case '/api/exceptions':
      return {
        counts: { high: g, medium: 0, acknowledged: 0 },
        rows: [],
      };
    case '/api/exceptions/proposals':
      return { acknowledged: g, proposed: 0 };
    case '/api/supply-plan/summary':
      return {
        as_of: '2026-12-09',
        horizon_days: 7,
        line_count: 100 * g,
        total_value: (1000 * g).toFixed(2),
        supplier_count: g,
        transfer_count: 0,
        transfer_value: '0.00',
        transfers_in_flight: 0,
        transfers_awaiting_release: 0,
      };
    case '/api/forecast/overrides/proposals':
      return {
        overrides: 100 * g,
        proposed: g,
        taken: 0,
        same_direction: 0,
        without_proposal: 99 * g,
      };
    case '/api/work/scorecard':
      return {
        processes: [
          {
            key: 'reorder_points',
            step: 'Reorder points',
            decisions: 10 * g,
            with_proposal: 10 * g,
            at_proposal: g,
            without_proposal: 0,
          },
        ],
      };
    case '/api/standing-grants/record':
      return {
        processes: [
          {
            process: 'order_plan_release',
            runs: 10 * g,
            sent_everything: 10 * g,
            nothing_due: 0,
            rate: 1,
            latest: null,
          },
        ],
      };
    default:
      return null;
  }
}

test('issue2034 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  // The controller: the generation each arriving GET belongs to,
  // the held generations (their answers wait for a release), the
  // failing ones (their answers are 500), each generation's
  // unsettled answers and the paths it has read.
  const ctrl = {
    gen: 1,
    held: new Set(),
    failing: new Set(),
    pending: {},
    seen: {},
  };

  // Every /api/* call, one handler, registered before bootAs's own
  // auth routes: a call that is not a GET answers 404, and each
  // GET belongs to the generation ctrl holds when it arrives.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const gen = ctrl.gen;
    const path = url.pathname;
    (ctrl.seen[gen] = ctrl.seen[gen] || new Set()).add(path);
    const settle = () => {
      const answer = answerFor(path, gen);
      if (ctrl.failing.has(gen)) {
        route.fulfill({ status: 500, json: { detail: 'Internal Server Error' } });
      } else if (answer === null) {
        route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      } else {
        route.fulfill({ status: 200, json: answer });
      }
    };
    if (ctrl.held.has(gen)) {
      (ctrl.pending[gen] = ctrl.pending[gen] || []).push(settle);
    } else {
      settle();
    }
  });

  await bootAs(page, '/#/overview', 'admin');

  // Reads out: every one of the twelve paths has been read in the
  // generation.
  const readsOut = (gen) =>
    OVERVIEW_PATHS.every((path) => ctrl.seen[gen] && ctrl.seen[gen].has(path));

  // Release: release a held generation, wait until each of its
  // calls has been answered, then wait 400 ms.
  const release = async (gen) => {
    ctrl.held.delete(gen);
    (ctrl.pending[gen] || []).forEach((settle) => settle());
    ctrl.pending[gen] = [];
    await page.waitForTimeout(400);
  };

  // Snapshot: the outerHTML of each of the twelve regions, or null
  // for a region that is not in the page.
  const snapshot = () =>
    page.evaluate(
      (ids) =>
        ids.map((id) => {
          const el = document.getElementById(id);
          return el ? el.outerHTML : null;
        }),
      REGION_IDS,
    );

  // Drawn: the tiles hold the generation's accepted money and no
  // skeleton stands anywhere in the view.
  const drawn = async (g) => {
    await expect(page.locator('#ov-region-tiles')).toContainText('$' + g + ',000');
    await expect(page.locator('#view-overview .skel')).toHaveCount(0);
  };

  // Again: invalidate the figures, step through the Work queue,
  // back to the Overview — the regions re-read.
  const again = async () => {
    await page.evaluate(() => window.Overview.invalidate());
    await page.evaluate(() => {
      location.hash = '#/queue';
    });
    await expect(page.locator('#view-queue')).toBeVisible();
    await page.evaluate(() => {
      location.hash = '#/overview';
    });
    await expect(page.locator('#view-overview')).toBeVisible();
  };

  // Sign out: press Sign out, wait for the sign-in form.
  const signOut = async () => {
    await page.click('#signout-button');
    await expect(page.locator('#signin-form')).toBeVisible();
  };

  // --- the boot's reads (generation 1) ------------------------------
  await drawn(1);
  const first = await snapshot();
  first.forEach((html) => expect(html).not.toBeNull());

  // --- a newer read answers first -----------------------------------
  ctrl.gen = 2;
  ctrl.held.add(2);
  await again();
  await expect.poll(() => readsOut(2)).toBe(true);
  ctrl.gen = 3;
  await again();
  await drawn(3);
  let snap = await snapshot();
  await release(2);
  expect(await snapshot()).toEqual(snap);

  // --- an older read fails last -------------------------------------
  ctrl.gen = 4;
  ctrl.held.add(4);
  ctrl.failing.add(4);
  await again();
  await expect.poll(() => readsOut(4)).toBe(true);
  ctrl.gen = 5;
  await again();
  await drawn(5);
  snap = await snapshot();
  await release(4);
  expect(await snapshot()).toEqual(snap);
  await expect(page.locator('#view-overview [role="alert"]')).toHaveCount(0);

  // --- sign-out ------------------------------------------------------
  ctrl.gen = 6;
  ctrl.held.add(6);
  await again();
  await expect.poll(() => readsOut(6)).toBe(true);
  await signOut();
  snap = await snapshot();
  await release(6);
  expect(await snapshot()).toEqual(snap);

  // --- the next session ----------------------------------------------
  ctrl.gen = 7;
  ctrl.held.add(7);
  await signIn(page, { token: 'dev-admin-token', username: 'ca-admin' });
  await expect.poll(() => readsOut(7)).toBe(true);
  await signOut();
  ctrl.gen = 8;
  ctrl.held.add(8);
  await signIn(page, { token: 'dev-admin-token', username: 'ca-admin' });
  await expect.poll(() => readsOut(8)).toBe(true);
  snap = await snapshot();
  await release(7);
  expect(await snapshot()).toEqual(snap);
  await release(8);
  await drawn(8);
  expect(errors).toEqual([]);

  // --- the identity pass: a full reload, a non-admin ------------------
  // Signed out, the session token is gone, so the whole document
  // reloads to the sign-in screen; the mock's generation starts
  // over at 1 and nothing is held, so the viewer's reads draw at
  // once.
  await signOut();
  await page.reload();
  ctrl.gen = 1;
  ctrl.held.clear();
  ctrl.failing.clear();
  ctrl.pending = {};
  ctrl.seen = {};
  await bootAs(page, '/#/overview', 'user');
  await drawn(1);
  // The admin-only control is absent ...
  await expect(page.locator('[data-admin-only]')).toHaveCount(0);
  // ... and the page still renders.
  await expect(page.locator('#view-overview')).toBeVisible();
  expect(errors).toEqual([]);
});
