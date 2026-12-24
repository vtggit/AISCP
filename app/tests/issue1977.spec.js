// Proving spec for AIERP issue #1977 — the Work queue's decision
// history moves out of the view (app/js/queue.js) into a panel of its
// own (app/js/queue-history.js), registered on window.QueuePanels as
// "history" and drawn at the foot of the Decision block.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with page.route. The lists hold four undecided Reorder
// point rows (D1 to D4, site S1), one undecided Excess row (X1/S1) and
// one undecided Stockout row (X1/S1). The histories, newest first:
// excess X1 an accepted reduce by planner1, an accepted mystery, a
// null, a dismissed with a markup-bearing reason, a snooze dated
// "yesterday" and a reopened with no date; stockout X1 an accepted
// expedite by planner3; D1 a dismissed with reason "old"; D2 a
// snooze; D3 and D4 empty. The test can hold the next read of a row
// (a held read answers what the history held when the read arrived),
// make a row's reads answer 500, and hold the next decision post (a
// post adds its decision to the row's history, newest first, with
// planner1 and 2026-12-09T07:00:00Z, and answers 201 with the entry).
// No settings, no ERP sources, an empty feed status, 404 for the rest.
//
// The freeform pass, signed in through app/tests/session.js's bootAs
// as an admin on #/queue?kind=excess&item=X1&site=S1 at 1440x900,
// proves, in order:
//   * the section: X1's Decision block ends with the history — the
//     "History" title and its five lines, the markup-bearing reason
//     escaped (no b element inside), one read out;
//   * the row switch: the Reorder points tab selects D1 with its one
//     entry; with D2's read held D2 shows no history, and once it
//     lands D2's one entry shows;
//   * a decision: Accept posts exactly the row's codes and
//     decision "accepted"; D2's history is read a second time and the
//     accepted entry shows above the snoozed one;
//   * the same row again: with D2's next read held, re-selecting D2
//     sends a third read while both entries stay on screen, in flight
//     and after it lands;
//   * only the newest read: D3 selected with its read held, Accept —
//     the re-read shows the accepted entry, and the held read landing
//     with the empty history it read leaves it showing;
//   * moved on: D4 read once, Accept held, D1 selected showing its
//     entry; the post landing leaves the tab count at 1, re-reads
//     neither D4 nor D1, and D1's entry stays;
//   * a failed read: with D2's reads failing, D2 shows no history and
//     its badge reads "Accepted"; answering again shows both entries;
//     failing again and re-selecting leaves the history gone;
//   * a form open: with D1's read held, D1 selected, Dismiss pressed
//     and a reason typed — the read landing shows no history and the
//     reason stays; Cancel shows D1's entry;
//   * another tab, the same item and site: the Excess tab then X1's
//     row show X1's five entries; the hash still reads the page's
//     opening address and setting it to that again moves nothing;
//     with the stockout read held, the stockout hash selects the
//     Stockout risk tab and X1 with no history, and once it lands the
//     accepted expedite entry shows;
//   * the panel: window.QueuePanels.history's keys are the seven
//     functions in order, and a second load of the script leaves the
//     same object in place;
//   * the sources: app/index.html loads js/queue-history.js after
//     js/queue-draftpo.js and before js/queue.js; with comments
//     removed, app/js/queue.js names none of the moved code and holds
//     the five-panel PANEL_NAMES and the history's placement line;
//   * without the module: a second page that aborts its request for
//     js/queue-history.js still decides (D1's Accept posts and the
//     badge reads "Accepted"), D2 can be selected with no history and
//     no history read out, window.QueuePanels.history does not exist,
//     and no page error is raised.
//
// The test is TOP-LEVEL and its title is the full proof name ("issue
// 1977 freeform"): the merge gate builds its junit nodeids from the
// Playwright test title, and a describe() block would join the titles
// with a "›" the contract nodeid does not carry, so the proof would
// read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass holds reads and posts and waits out stale
// answers; give slow CI runners room without weakening the
// assertions.
test.setTimeout(90000);

// --- the mocked lists ----------------------------------------------------
// Four undecided Reorder point rows at S1, one undecided Excess row and
// one undecided Stockout row, both X1/S1. The ERP points sit far enough
// from the recommended ones that an accepted row reads "Accepted", not
// "Applied".
function driftRow(item, rank, current, recommended, money) {
  return {
    rank: rank,
    category: 'drift',
    direction: current >= recommended ? 'over' : 'under',
    units_gap: current - recommended,
    money_at_stake: money,
    unit_cost: 10.0,
    notes: [],
    money_basis: 'unit_cost',
    reorder_point: recommended,
    reorder_point_units: recommended,
    safety_stock: 20.0,
    arithmetic:
      'ROP = d\u00b7LT + k\u00b7\u03c3_L = 60 + 1.28 \u00d7 20 = 85.6 \u2192 ' +
      recommended +
      ' units',
    current_reorder_point: current,
    mu_l: 60,
    sigma_l: 20,
    k: 1.28,
    item_description: null,
    item_code: item,
    site_code: 'S1',
    as_of: '2026-12-08',
    decision: null,
    decision_lapsed: false,
  };
}

const EXCESS_X1 = {
  category: 'excess',
  on_hand_units: 1200,
  justified_units: 800,
  excess_units: 400,
  months_of_cover: 6.2,
  money_tied_up: 48000.0,
  arithmetic: 'cover 1200 \u2212 justified 800 = 400 units',
  item_description: null,
  item_code: 'X1',
  site_code: 'S1',
  as_of: '2026-12-08',
  decision: null,
  decision_lapsed: false,
};

const STOCKOUT_X1 = {
  category: 'stockout',
  on_hand_units: 20,
  open_supply_units: 10,
  p_stockout: 0.42,
  lead_time_days: 14.0,
  days_of_cover: 3.1,
  expected_units_short: 60,
  money_at_risk: 5400.0,
  arithmetic: 'P(stockout) = \u03a6((20 + 10 \u2212 90) / 25) = 42%',
  item_description: null,
  item_code: 'X1',
  site_code: 'S1',
  as_of: '2026-12-08',
  decision: null,
  decision_lapsed: false,
};

// --- the seeded histories, newest first ----------------------------------
// By kind, item and site. The excess X1 list carries a null element the
// section must drop, a reason that carries markup the section must
// escape, a non-ISO date and a dateless entry.
const SEED_HISTORIES = {
  drift: {
    D1: [
      {
        decision: 'dismissed',
        action: null,
        reason: 'old',
        snooze_until: null,
        decided_by: 'planner2',
        decided_at: '2026-11-20T10:00:00Z',
      },
    ],
    D2: [
      {
        decision: 'snoozed',
        action: null,
        reason: null,
        snooze_until: '2026-12-31',
        decided_by: null,
        decided_at: '2026-11-21T10:00:00Z',
      },
    ],
    D3: [],
    D4: [],
  },
  excess: {
    X1: [
      {
        decision: 'accepted',
        action: 'reduce',
        reason: null,
        snooze_until: null,
        decided_by: 'planner1',
        decided_at: '2026-12-01T14:05:33Z',
      },
      {
        decision: 'accepted',
        action: 'mystery',
        reason: null,
        snooze_until: null,
        decided_by: null,
        decided_at: '2026-11-30 09:10:00',
      },
      null,
      {
        decision: 'dismissed',
        action: null,
        reason: '<b>bulk</b> buy',
        snooze_until: null,
        decided_by: 'planner2',
        decided_at: '2026-11-29T08:00:00Z',
      },
      {
        decision: 'snoozed',
        action: null,
        reason: null,
        snooze_until: '2026-12-20',
        decided_by: null,
        decided_at: 'yesterday',
      },
      {
        decision: 'reopened',
        action: null,
        reason: null,
        snooze_until: null,
        decided_by: null,
        decided_at: null,
      },
    ],
  },
  stockout: {
    X1: [
      {
        decision: 'accepted',
        action: 'expedite',
        reason: null,
        snooze_until: null,
        decided_by: 'planner3',
        decided_at: '2026-12-02T11:30:00Z',
      },
    ],
  },
};

// The excess X1 history's five rendered lines, newest first — the null
// element dropped, the reason's markup escaped to text.
const X1_LINES = [
  '2026-12-01 14:05 UTC Accepted \u00b7 Reduce by planner1',
  '2026-11-30 09:10 UTC Accepted \u00b7 mystery',
  '2026-11-29 08:00 UTC Dismissed by planner2 (reason: <b>bulk</b> buy)',
  'yesterday Snoozed (until 2026-12-20)',
  'reopened',
];

// --- the mock -------------------------------------------------------------
// Every /api/* call the queue (and the shell around it) makes, with the
// test's levers: hold the next read of a row (a held read answers what
// the history held when the read arrived), make a row's reads answer
// 500, and hold the next decision post (a post adds its decision to the
// row's history, newest first, with planner1 and
// 2026-12-09T07:00:00Z, and answers 201 with the entry). No settings,
// no ERP sources, an empty feed status, 404 for the rest. The sign-in
// routes come from bootAs, registered after this catch-all so they
// answer before it.
async function mockQueueApi(page) {
  const histories = JSON.parse(JSON.stringify(SEED_HISTORIES));
  const lists = {
    drift: [
      driftRow('D1', 1, 100, 140, 1600.0),
      driftRow('D2', 2, 200, 160, 800.0),
      driftRow('D3', 3, 90, 120, 600.0),
      driftRow('D4', 4, 300, 250, 1200.0),
    ],
    excess: [JSON.parse(JSON.stringify(EXCESS_X1))],
    stockout: [JSON.parse(JSON.stringify(STOCKOUT_X1))],
  };
  const reads = [];
  const posts = [];
  const holdNextReads = new Set(); // keys whose next read is held
  const pendingReads = new Map(); // key -> { route, snapshot } once the read arrives
  const failReads = new Set(); // keys whose reads answer 500
  const heldPost = { route: null, entry: null };
  let holdNextPost = false;

  const key = (kind, item, site) => kind + '|' + item + '|' + site;
  const kindByDecisionsPath = {
    '/api/drift/decisions': 'drift',
    '/api/excess/decisions': 'excess',
    '/api/stockout/decisions': 'stockout',
  };

  const api = {
    reads,
    posts,
    // Hold the row's next history read.
    holdRead(kind, item, site) {
      holdNextReads.add(key(kind, item, site));
    },
    // Land the held read with the history held when it arrived. The read
    // can still be on its way to the mock when the test gets here: it is
    // waited for, so it is never left held for good.
    async releaseRead(kind, item, site) {
      const k = key(kind, item, site);
      await expect.poll(() => pendingReads.has(k)).toBe(true);
      const pending = pendingReads.get(k);
      pendingReads.delete(k);
      await pending.route.fulfill({ status: 200, json: pending.snapshot });
    },
    // Answer the row's reads 500 (fail true) or with the history (false).
    setFailReads(kind, item, site, fail) {
      const k = key(kind, item, site);
      if (fail) {
        failReads.add(k);
      } else {
        failReads.delete(k);
      }
    },
    // Hold the next decision post until releasePost lands it.
    holdNextPost() {
      holdNextPost = true;
    },
    // The post too is waited for, so it lands here and not on its own.
    async releasePost() {
      await expect.poll(() => heldPost.route !== null).toBe(true);
      await heldPost.route.fulfill({ status: 201, json: heldPost.entry });
    },
  };

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/feed/status') {
      return route.fulfill({ status: 200, json: { synced_at: null, data_through: null } });
    }
    if (path === '/api/settings' || path === '/api/erp-sources') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      return route.fulfill({ status: 200, json: lists[path.slice('/api/'.length)] });
    }
    if (kindByDecisionsPath[path]) {
      const kind = kindByDecisionsPath[path];
      if (request.method() === 'POST') {
        const body = JSON.parse(request.postData() || '{}');
        const item = body.item_code;
        const site = body.site_code;
        const entry = {
          id: 'dec-' + kind + '-' + item + '-' + (posts.length + 1),
          item_code: item,
          site_code: site,
          decision: body.decision,
          action: body.action || null,
          reason: body.reason || null,
          snooze_until: body.snooze_until || null,
          decided_by: 'planner1',
          decided_at: '2026-12-09T07:00:00Z',
        };
        if (!histories[kind]) {
          histories[kind] = {};
        }
        if (!histories[kind][item]) {
          histories[kind][item] = [];
        }
        histories[kind][item].unshift(entry);
        posts.push({ kind, item, site, body });
        if (holdNextPost) {
          holdNextPost = false;
          heldPost.route = route;
          heldPost.entry = entry;
          return undefined;
        }
        return route.fulfill({ status: 201, json: entry });
      }
      const item = url.searchParams.get('item_code');
      const site = url.searchParams.get('site_code');
      reads.push({ kind, item, site });
      const k = key(kind, item, site);
      if (failReads.has(k)) {
        return route.fulfill({ status: 500, json: { detail: 'History unavailable' } });
      }
      if (holdNextReads.has(k)) {
        holdNextReads.delete(k);
        pendingReads.set(k, {
          route: route,
          snapshot: ((histories[kind] || {})[item] || []).slice(),
        });
        return undefined;
      }
      return route.fulfill({ status: 200, json: (histories[kind] || {})[item] || [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return api;
}

test('issue1977 freeform', async ({ page, context }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });

  const api = await mockQueueApi(page);
  await bootAs(page, '#/queue?kind=excess&item=X1&site=S1', 'admin');

  // --- the section: X1's Decision block ends with the history -----------
  await expect(page.locator('.q-row[data-item="X1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-detail-title')).toHaveText('X1');
  await expect(page.locator('.q-history .q-history-title')).toHaveText('History');
  const x1Items = page.locator('.q-history-item');
  await expect(x1Items).toHaveCount(5);
  for (let i = 0; i < X1_LINES.length; i++) {
    await expect(x1Items.nth(i)).toHaveText(X1_LINES[i]);
  }
  // The reason's markup renders as escaped text, not as a b element.
  await expect(page.locator('.q-history b')).toHaveCount(0);
  const decisionEndsWithHistory = await page.evaluate(() => {
    const section = document.querySelector('.q-decision');
    return (
      !!section &&
      !!section.lastElementChild &&
      section.lastElementChild.classList.contains('q-history')
    );
  });
  expect(decisionEndsWithHistory).toBe(true);
  // One read went out: the selected row's own, on the excess path.
  expect(api.reads).toEqual([{ kind: 'excess', item: 'X1', site: 'S1' }]);

  // --- row switch: the Reorder points tab, D1 then D2 --------------------
  await page.click('.q-tab[data-kind="drift"]');
  await expect(page.locator('.q-row[data-item="D1"]')).toHaveAttribute('aria-current', 'true');
  const d1Items = page.locator('.q-history-item');
  await expect(d1Items).toHaveCount(1);
  await expect(d1Items.nth(0)).toHaveText(
    '2026-11-20 10:00 UTC Dismissed by planner2 (reason: old)',
  );

  api.holdRead('drift', 'D2', 'S1');
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-row[data-item="D2"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-history')).toHaveCount(0);
  await api.releaseRead('drift', 'D2', 'S1');
  const d2Items = page.locator('.q-history-item');
  await expect(d2Items).toHaveCount(1);
  await expect(d2Items.nth(0)).toHaveText('2026-11-21 10:00 UTC Snoozed (until 2026-12-31)');

  // --- a decision: Accept posts the row's codes and re-reads D2 ----------
  await page.click('#q-accept');
  await expect.poll(() => api.posts.length).toBe(1);
  expect(api.posts[0].body).toEqual({
    item_code: 'D2',
    site_code: 'S1',
    decision: 'accepted',
  });
  // D2's history was read a second time and shows the accepted entry
  // above the snoozed one.
  const d2AfterAccept = page.locator('.q-history-item');
  await expect(d2AfterAccept).toHaveCount(2);
  await expect(d2AfterAccept.nth(0)).toHaveText('2026-12-09 07:00 UTC Accepted by planner1');
  await expect(d2AfterAccept.nth(1)).toHaveText(
    '2026-11-21 10:00 UTC Snoozed (until 2026-12-31)',
  );
  await expect(page.locator('.q-row[data-item="D2"] .badge')).toHaveText('Accepted');
  expect(api.reads).toEqual([
    { kind: 'excess', item: 'X1', site: 'S1' },
    { kind: 'drift', item: 'D1', site: 'S1' },
    { kind: 'drift', item: 'D2', site: 'S1' },
    { kind: 'drift', item: 'D2', site: 'S1' },
  ]);

  // --- the same row again: a third read, both entries stay ---------------
  api.holdRead('drift', 'D2', 'S1');
  await page.click('.q-row[data-item="D2"]');
  // The third read is out; the history held for the same row on the
  // same path stays on screen while it is out.
  await expect(page.locator('.q-history-item')).toHaveCount(2);
  await expect.poll(() => api.reads.length).toBe(5);
  await api.releaseRead('drift', 'D2', 'S1');
  // ... and after it lands.
  await expect(page.locator('.q-history-item')).toHaveCount(2);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-12-09 07:00 UTC Accepted by planner1',
  );

  // --- only the newest read: D3's held read loses to its re-read ---------
  api.holdRead('drift', 'D3', 'S1');
  await page.click('.q-row[data-item="D3"]');
  await expect(page.locator('.q-history')).toHaveCount(0);
  await page.click('#q-accept');
  await expect.poll(() => api.posts.length).toBe(2);
  // The re-read (not held) shows the accepted entry.
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-12-09 07:00 UTC Accepted by planner1',
  );
  // The held read then lands with the empty history it read, and the
  // accepted entry still shows.
  await api.releaseRead('drift', 'D3', 'S1');
  await page.waitForTimeout(1000);
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-12-09 07:00 UTC Accepted by planner1',
  );

  // --- moved on: D4 decided while D1 is selected --------------------------
  await page.click('.q-row[data-item="D4"]');
  await expect(page.locator('.q-history')).toHaveCount(0);
  api.holdNextPost();
  await page.click('#q-accept');
  await expect(page.locator('#q-accept')).toBeDisabled();
  await page.click('.q-row[data-item="D1"]');
  await expect(page.locator('.q-row[data-item="D1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-11-20 10:00 UTC Dismissed by planner2 (reason: old)',
  );
  await api.releasePost();
  // The post lands: the tab count reads 1, D4 and D1 are not read
  // again, and D1's entry still shows.
  await expect(page.locator('.q-tab[data-kind="drift"]')).toHaveText('Reorder points 1');
  await expect(page.locator('.q-row[data-item="D4"] .badge')).toHaveText('Accepted');
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-11-20 10:00 UTC Dismissed by planner2 (reason: old)',
  );
  expect(api.reads).toEqual([
    { kind: 'excess', item: 'X1', site: 'S1' },
    { kind: 'drift', item: 'D1', site: 'S1' },
    { kind: 'drift', item: 'D2', site: 'S1' },
    { kind: 'drift', item: 'D2', site: 'S1' },
    { kind: 'drift', item: 'D2', site: 'S1' },
    { kind: 'drift', item: 'D3', site: 'S1' },
    { kind: 'drift', item: 'D3', site: 'S1' },
    { kind: 'drift', item: 'D4', site: 'S1' },
    { kind: 'drift', item: 'D1', site: 'S1' },
  ]);

  // --- a failed read: D2's history goes, comes back, goes again ----------
  api.setFailReads('drift', 'D2', 'S1', true);
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-history')).toHaveCount(0);
  await expect(page.locator('.q-row[data-item="D2"] .badge')).toHaveText('Accepted');
  api.setFailReads('drift', 'D2', 'S1', false);
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-history-item')).toHaveCount(2);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-12-09 07:00 UTC Accepted by planner1',
  );
  await expect(page.locator('.q-history-item').nth(1)).toHaveText(
    '2026-11-21 10:00 UTC Snoozed (until 2026-12-31)',
  );
  api.setFailReads('drift', 'D2', 'S1', true);
  await page.click('.q-row[data-item="D2"]');
  await expect(page.locator('.q-history')).toHaveCount(0);
  api.setFailReads('drift', 'D2', 'S1', false);

  // --- a form open: the landed read must not paint over the form ---------
  api.holdRead('drift', 'D1', 'S1');
  await page.click('.q-row[data-item="D1"]');
  await expect(page.locator('.q-history')).toHaveCount(0);
  await page.click('#q-dismiss');
  await expect(page.locator('#q-reason')).toBeVisible();
  await page.fill('#q-reason', 'keep this reason');
  // The read then lands: no history shows (the view re-renders only
  // while its mode is 'none'), and the reason still reads.
  await api.releaseRead('drift', 'D1', 'S1');
  await page.waitForTimeout(1000);
  await expect(page.locator('.q-history')).toHaveCount(0);
  await expect(page.locator('#q-reason')).toHaveValue('keep this reason');
  // Cancel shows D1's entry.
  await page.click('#q-dismiss-cancel');
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-11-20 10:00 UTC Dismissed by planner2 (reason: old)',
  );

  // --- another tab, the same item and site --------------------------------
  await page.click('.q-tab[data-kind="excess"]');
  await page.click('.q-row[data-item="X1"]');
  const excessItems = page.locator('.q-history-item');
  await expect(excessItems).toHaveCount(5);
  for (let i = 0; i < X1_LINES.length; i++) {
    await expect(excessItems.nth(i)).toHaveText(X1_LINES[i]);
  }
  // The queue writes neither its tab nor its row into the URL: the hash
  // still reads the page's opening address, and setting it to that
  // again moves nothing.
  expect(await page.evaluate(() => window.location.hash)).toBe(
    '#/queue?kind=excess&item=X1&site=S1',
  );
  const readsBefore = api.reads.length;
  await page.evaluate(() => {
    window.location.hash = '#/queue?kind=excess&item=X1&site=S1';
  });
  await page.waitForTimeout(300);
  expect(api.reads.length).toBe(readsBefore);
  await expect(page.locator('.q-row[data-item="X1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-history-item')).toHaveCount(5);

  // With the stockout read held, the stockout hash selects the Stockout
  // risk tab and X1, and no history shows; once it lands, the accepted
  // expedite entry shows.
  api.holdRead('stockout', 'X1', 'S1');
  await page.evaluate(() => {
    window.location.hash = '#/queue?kind=stockout&item=X1&site=S1';
  });
  await expect(page.locator('.q-tab[data-kind="stockout"]')).toHaveClass(/is-on/);
  await expect(page.locator('.q-row[data-item="X1"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.q-history')).toHaveCount(0);
  await api.releaseRead('stockout', 'X1', 'S1');
  await expect(page.locator('.q-history-item')).toHaveCount(1);
  await expect(page.locator('.q-history-item').nth(0)).toHaveText(
    '2026-12-02 11:30 UTC Accepted \u00b7 Expedite by planner3',
  );

  // --- the panel: seven functions in order, one object on re-load --------
  expect(await page.evaluate(() => Object.keys(window.QueuePanels.history))).toEqual([
    'attach',
    'render',
    'load',
    'clear',
    'reset',
    'click',
    'input',
  ]);
  await page.evaluate(() => {
    window.__issue1977Panel = window.QueuePanels.history;
  });
  await page.addScriptTag({ url: 'js/queue-history.js' });
  expect(
    await page.evaluate(() => window.QueuePanels.history === window.__issue1977Panel),
  ).toBe(true);

  // --- the sources ---------------------------------------------------------
  const appRoot = path.join(__dirname, '..');
  const indexHtml = fs.readFileSync(path.join(appRoot, 'index.html'), 'utf8');
  const draftPoAt = indexHtml.indexOf('js/queue-draftpo.js');
  const historyAt = indexHtml.indexOf('js/queue-history.js');
  const queueAt = indexHtml.indexOf('js/queue.js');
  expect(draftPoAt).toBeGreaterThan(-1);
  expect(historyAt).toBeGreaterThan(-1);
  expect(queueAt).toBeGreaterThan(-1);
  expect(draftPoAt).toBeLessThan(historyAt);
  expect(historyAt).toBeLessThan(queueAt);

  const queueSource = fs.readFileSync(path.join(appRoot, 'js', 'queue.js'), 'utf8');
  const stripped = queueSource.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const name of [
    'renderHistory',
    'loadHistory',
    'historyItemHtml',
    'formatDecidedAt',
    'historyFor',
    'historyLoading',
    'state.history',
  ]) {
    expect(stripped.includes(name)).toBe(false);
  }
  expect(stripped).toContain("var PANEL_NAMES = ['remedy', 'reorder', 'draftPo', 'history', 'figures', 'why'];");
  expect(stripped).toContain("parts.push(panelHtml('history'));");

  // The page raised no error.
  expect(pageErrors).toEqual([]);

  // --- without the module: a second page that aborts the script -----------
  const page2 = await context.newPage();
  const page2Errors = [];
  page2.on('pageerror', (error) => page2Errors.push(error.message));
  await page2.route('**/js/queue-history.js', (route) => route.abort());
  const api2 = await mockQueueApi(page2);
  await bootAs(page2, '#/queue', 'admin');

  // D1 is selected, and Accept posts D1's decision: the badge reads
  // "Accepted".
  await expect(page2.locator('.q-row[data-item="D1"]')).toHaveAttribute('aria-current', 'true');
  await page2.click('#q-accept');
  await expect.poll(() => api2.posts.length).toBe(1);
  expect(api2.posts[0].body).toEqual({
    item_code: 'D1',
    site_code: 'S1',
    decision: 'accepted',
  });
  await expect(page2.locator('.q-row[data-item="D1"] .badge')).toHaveText('Accepted');

  // D2 can be selected; no history shows and no history read went out.
  await page2.click('.q-row[data-item="D2"]');
  await expect(page2.locator('.q-row[data-item="D2"]')).toHaveAttribute('aria-current', 'true');
  await expect(page2.locator('.q-history')).toHaveCount(0);
  expect(api2.reads).toEqual([]);

  // window.QueuePanels.history does not exist, and the page raises no
  // error.
  expect(await page2.evaluate(() => !window.QueuePanels.history)).toBe(true);
  expect(page2Errors).toEqual([]);
});
