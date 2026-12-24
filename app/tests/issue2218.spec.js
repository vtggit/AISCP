// Proving spec for AIERP issue #2218 — an accepted excess decision
// whose row carries decision_applied exactly true reads as applied,
// with the sentence about the ERP no longer buying the item in the
// detail pane, and a new decision starts as not applied.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE catch-all page.route handler registered
// before bootAs: a planner signs in through bootAs from
// app/tests/session.js on #/queue at 1440x900, reads the eight
// excess rows and the other two lists, and then an admin on a
// second page replaces the applied stop by a dispose and that by a
// stop again, after which a page.reload() reads the lists again.
// The mocked decision POST answers the stored decision without a
// decision_applied field. Every page error is recorded.
//
// Proves:
//   * the eight excess rows, in list and in detail: the applied
//     stop reads "Applied · Stop replenishing" in the applied look
//     and carries the sentence only in its detail, directly below
//     the Decision head, styled as the Why block's text; a stop
//     with decision_applied false, a reduce, a stop without the
//     field and a stop with the text "no" all read as accepted with
//     their action, and the dismissed, snoozed and undecided rows
//     read as before, with no sentence;
//   * the other two lists by their own rules: a reorder point whose
//     ERP point matches reads "Applied" and one that does not reads
//     "Accepted", a stockout risk reads "Accepted · Raise order",
//     none of them looking at decision_applied, and none carrying
//     the sentence;
//   * the admin's two re-decisions each post exactly one request
//     with the right body and leave the badge accepted and the
//     sentence gone, and after the next load the server's applied
//     stop reads as applied again with the sentence back.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2218 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

const NOTE_TEXT =
  'The ERP no longer buys this item for this site. The stock that is left keeps it on this list.';

function excessRow(item, rank, decision, applied) {
  const row = {
    item_code: item,
    site_code: 'S1',
    rank: rank,
    category: 'excess',
    on_hand_units: 500,
    justified_units: 100,
    excess_units: 400,
    months_of_cover: 6.24,
    money_tied_up: 1200.4,
    arithmetic: 'Excess = 500 - 100 = 400 units',
    decision: decision,
  };
  if (applied !== undefined) {
    row.decision_applied = applied;
  }
  return row;
}

function accepted(action) {
  return {
    item_code: 'placeholder',
    site_code: 'S1',
    decision: 'accepted',
    action: action,
    reason: null,
    snooze_until: null,
    decided_by: 'planner1',
    decided_at: '2026-12-09T07:00:00Z',
  };
}

// The eight excess rows, in list order: an applied stop, a stop
// with decision_applied false, a reduce, a stop without the field,
// a stop with the text "no", a dismissed row, a snoozed row and an
// undecided row. Each decision names its own row once built.
function buildExcessRows() {
  const defs = [
    ['E1', 1, accepted('stop_replenishing'), true],
    ['E2', 2, accepted('stop_replenishing'), false],
    ['E3', 3, accepted('reduce'), false],
    ['E4', 4, accepted('stop_replenishing'), undefined],
    ['E5', 5, accepted('stop_replenishing'), 'no'],
    [
      'E6',
      6,
      {
        item_code: 'E6',
        site_code: 'S1',
        decision: 'dismissed',
        action: null,
        reason: 'seasonal stock',
        snooze_until: null,
        decided_by: 'planner1',
        decided_at: '2026-12-09T07:00:00Z',
      },
      false,
    ],
    [
      'E7',
      7,
      {
        item_code: 'E7',
        site_code: 'S1',
        decision: 'snoozed',
        action: null,
        reason: null,
        snooze_until: '2027-01-01',
        decided_by: 'planner1',
        decided_at: '2026-12-09T07:00:00Z',
      },
      false,
    ],
    ['E8', 8, null, false],
  ];
  return defs.map(([item, rank, decision, applied]) => {
    if (decision) {
      decision.item_code = item;
    }
    return excessRow(item, rank, decision, applied);
  });
}

// The reorder points: D1's ERP point matches the recommendation
// within one unit, D2's does not. Both carry a decision_applied
// value that points the wrong way, which their rule ignores.
function buildDriftRows() {
  return [
    {
      item_code: 'D1',
      site_code: 'S1',
      rank: 1,
      category: 'drift',
      direction: 'under',
      units_gap: -1,
      current_reorder_point: 100,
      reorder_point_units: 101,
      mu_l: 80,
      sigma_l: 10,
      k: 1,
      safety_stock: 20,
      money_at_stake: 1000,
      arithmetic: 'ROP = 80 + 20 = 100 units',
      decision: { decision: 'accepted', action: null },
      decision_applied: false,
    },
    {
      item_code: 'D2',
      site_code: 'S1',
      rank: 2,
      category: 'drift',
      direction: 'under',
      units_gap: -100,
      current_reorder_point: 100,
      reorder_point_units: 200,
      mu_l: 160,
      sigma_l: 10,
      k: 1,
      safety_stock: 20,
      money_at_stake: 2000,
      arithmetic: 'ROP = 160 + 20 = 180 units',
      decision: { decision: 'accepted', action: null },
      decision_applied: true,
    },
  ];
}

// One stockout risk, accepted with raise_order, carrying a
// decision_applied true that its rule ignores.
function buildStockoutRows() {
  return [
    {
      item_code: 'Y1',
      site_code: 'S1',
      rank: 1,
      category: 'stockout',
      on_hand_units: 10,
      open_supply_units: 0,
      p_stockout: 0.85,
      lead_time_days: 14,
      days_of_cover: 3.1,
      expected_units_short: 60,
      money_at_risk: 700,
      arithmetic: 'P(stockout) = 0.85',
      decision: { decision: 'accepted', action: 'raise_order' },
      decision_applied: true,
    },
  ];
}

const EXPECTED_EXCESS = [
  { item: 'E1', text: 'Applied · Stop replenishing', cls: 'q-badge-applied', note: true },
  { item: 'E2', text: 'Accepted · Stop replenishing', cls: 'q-badge-accepted', note: false },
  { item: 'E3', text: 'Accepted · Reduce', cls: 'q-badge-accepted', note: false },
  { item: 'E4', text: 'Accepted · Stop replenishing', cls: 'q-badge-accepted', note: false },
  { item: 'E5', text: 'Accepted · Stop replenishing', cls: 'q-badge-accepted', note: false },
  { item: 'E6', text: 'Dismissed', cls: 'q-badge-dismissed', note: false },
  { item: 'E7', text: 'Snoozed', cls: 'q-badge-snoozed', note: false },
  { item: 'E8', text: 'Undecided', cls: 'q-badge-undecided', note: false },
];

// Every /api/* call the queue makes: the three lists, the selected
// row's history (empty until a decision is posted), the decision
// POSTs — answered with the stored decision and no decision_applied
// field, while the next list answer for that row carries the
// server's applied reading — an empty feed status, 404 for the
// rest. The sign-in routes come from bootAs, registered after this
// catch-all so they answer before it.
async function mockQueueApi(page) {
  const lists = {
    drift: buildDriftRows(),
    excess: buildExcessRows(),
    stockout: buildStockoutRows(),
  };
  const histories = { drift: {}, excess: {}, stockout: {} };
  const posts = [];
  const listGets = { drift: 0, excess: 0, stockout: 0 };
  const kindByDecisionsPath = {
    '/api/drift/decisions': 'drift',
    '/api/excess/decisions': 'excess',
    '/api/stockout/decisions': 'stockout',
  };

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (path === '/api/feed/status') {
      return route.fulfill({
        status: 200,
        json: { synced_at: null, data_through: null },
      });
    }
    if (path === '/api/settings' || path === '/api/erp-sources') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      const kind = path.slice('/api/'.length);
      listGets[kind] += 1;
      return route.fulfill({ status: 200, json: lists[kind] });
    }
    if (kindByDecisionsPath[path]) {
      const kind = kindByDecisionsPath[path];
      if (request.method() === 'POST') {
        const body = JSON.parse(request.postData() || '{}');
        const entry = {
          item_code: body.item_code,
          site_code: body.site_code,
          decision: body.decision,
          action: body.action || null,
          reason: body.reason || null,
          snooze_until: body.snooze_until || null,
          decided_by: 'ca-admin',
          decided_at: '2026-12-09T07:00:00Z',
        };
        (histories[kind][body.item_code] =
          histories[kind][body.item_code] || []).unshift(entry);
        posts.push({ kind, body });
        const row = lists[kind].find(
          (candidate) =>
            candidate.item_code === body.item_code &&
            candidate.site_code === body.site_code,
        );
        if (row) {
          row.decision = { ...entry };
          row.decision_applied =
            body.decision === 'accepted' && body.action === 'stop_replenishing';
        }
        return route.fulfill({ status: 201, json: entry });
      }
      const item = url.searchParams.get('item_code');
      return route.fulfill({ status: 200, json: histories[kind][item] || [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return { posts, listGets };
}

async function expectListBadge(page, item, text, cls) {
  const badge = page.locator(
    '.q-row[data-item="' + item + '"][data-site="S1"] .badge',
  );
  await expect(badge).toHaveText(text);
  await expect(badge).toHaveClass('badge ' + cls);
}

async function expectDetailBadge(page, text, cls) {
  const badge = page.locator('.q-decision-head .badge');
  await expect(badge).toHaveText(text);
  await expect(badge).toHaveClass('badge ' + cls);
}

async function expectNoNote(page) {
  await expect(page.locator('[data-testid="queue-applied-note"]')).toHaveCount(0);
}

async function selectRow(page, item) {
  await page.click('.q-row[data-item="' + item + '"][data-site="S1"]');
  await expect(
    page.locator('.q-row[data-item="' + item + '"][data-site="S1"]'),
  ).toHaveAttribute('aria-current', 'true');
}

test('issue2218 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // --- a planner reads the excess list --------------------------------
  await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'planner');
  await page.click('.q-tab[data-kind="excess"]');
  await page.click('.q-chip[data-filter="all"]');
  await expect(page.locator('.q-row')).toHaveCount(8);

  for (const expected of EXPECTED_EXCESS) {
    await expectListBadge(page, expected.item, expected.text, expected.cls);
    await selectRow(page, expected.item);
    await expectDetailBadge(page, expected.text, expected.cls);
    if (expected.note) {
      const note = page.locator(
        '.q-decision-head + p[data-testid="queue-applied-note"]',
      );
      await expect(note).toHaveText(NOTE_TEXT);
      await expect(note).toHaveClass('q-decision-note');
      // The sentence wears the Why block text's look.
      const styles = await page.evaluate(() => {
        const pick = (element) => {
          const computed = getComputedStyle(element);
          return {
            margin: computed.margin,
            fontSize: computed.fontSize,
            lineHeight: computed.lineHeight,
            color: computed.color,
          };
        };
        return {
          note: pick(document.querySelector('[data-testid="queue-applied-note"]')),
          why: pick(document.querySelector('.q-why-text')),
        };
      });
      expect(styles.note).toEqual(styles.why);
      expect(styles.note.margin).toBe('0px');
      expect(styles.note.fontSize).toBe('14px');
    } else {
      await expectNoNote(page);
    }
  }

  // --- the other two lists, by their own rules ------------------------
  await page.click('.q-tab[data-kind="drift"]');
  await expect(page.locator('.q-row')).toHaveCount(2);
  await expectListBadge(page, 'D1', 'Applied', 'q-badge-applied');
  await expectListBadge(page, 'D2', 'Accepted', 'q-badge-accepted');
  await selectRow(page, 'D1');
  await expectDetailBadge(page, 'Applied', 'q-badge-applied');
  await expectNoNote(page);
  await selectRow(page, 'D2');
  await expectDetailBadge(page, 'Accepted', 'q-badge-accepted');
  await expectNoNote(page);

  await page.click('.q-tab[data-kind="stockout"]');
  await expect(page.locator('.q-row')).toHaveCount(1);
  await expectListBadge(page, 'Y1', 'Accepted · Raise order', 'q-badge-accepted');
  await selectRow(page, 'Y1');
  await expectDetailBadge(page, 'Accepted · Raise order', 'q-badge-accepted');
  await expectNoNote(page);

  // --- an admin re-decides the applied stop ---------------------------
  const adminPage = await page.context().newPage();
  const adminErrors = [];
  adminPage.on('pageerror', (error) => adminErrors.push(error.message));
  adminPage.setViewportSize({ width: 1440, height: 900 });
  const adminApi = await mockQueueApi(adminPage);
  await bootAs(adminPage, '/#/queue', 'admin');
  await adminPage.click('.q-tab[data-kind="excess"]');
  await adminPage.click('.q-chip[data-filter="all"]');
  await expect(adminPage.locator('.q-row')).toHaveCount(8);
  await expectListBadge(adminPage, 'E1', 'Applied · Stop replenishing', 'q-badge-applied');
  await selectRow(adminPage, 'E1');
  await expectDetailBadge(adminPage, 'Applied · Stop replenishing', 'q-badge-applied');
  await expect(
    adminPage.locator('[data-testid="queue-applied-note"]'),
  ).toHaveText(NOTE_TEXT);

  async function decideWithAction(action, postCount) {
    await adminPage.click('button[data-action="' + action + '"]');
    await adminPage.click('#q-accept');
    await expect.poll(() => adminApi.posts.length).toBe(postCount);
    expect(adminApi.posts[postCount - 1].body).toEqual({
      item_code: 'E1',
      site_code: 'S1',
      decision: 'accepted',
      action: action,
    });
  }

  await decideWithAction('dispose', 1);
  await expectListBadge(adminPage, 'E1', 'Accepted · Dispose', 'q-badge-accepted');
  await expectDetailBadge(adminPage, 'Accepted · Dispose', 'q-badge-accepted');
  await expectNoNote(adminPage);

  await decideWithAction('stop_replenishing', 2);
  await expectListBadge(
    adminPage,
    'E1',
    'Accepted · Stop replenishing',
    'q-badge-accepted',
  );
  await expectDetailBadge(
    adminPage,
    'Accepted · Stop replenishing',
    'q-badge-accepted',
  );
  await expectNoNote(adminPage);

  // --- the next load says what the ERP shows ---------------------------
  const readsBeforeReload = { ...adminApi.listGets };
  await adminPage.reload();
  await expect.poll(() => adminApi.listGets.drift).toBeGreaterThan(
    readsBeforeReload.drift,
  );
  await expect.poll(() => adminApi.listGets.excess).toBeGreaterThan(
    readsBeforeReload.excess,
  );
  await expect.poll(() => adminApi.listGets.stockout).toBeGreaterThan(
    readsBeforeReload.stockout,
  );
  await adminPage.click('.q-tab[data-kind="excess"]');
  await adminPage.click('.q-chip[data-filter="all"]');
  await expect(adminPage.locator('.q-row')).toHaveCount(8);
  await expectListBadge(adminPage, 'E1', 'Applied · Stop replenishing', 'q-badge-applied');
  await selectRow(adminPage, 'E1');
  await expectDetailBadge(adminPage, 'Applied · Stop replenishing', 'q-badge-applied');
  await expect(
    adminPage.locator('.q-decision-head + p[data-testid="queue-applied-note"]'),
  ).toHaveText(NOTE_TEXT);

  expect(pageErrors).toEqual([]);
  expect(adminErrors).toEqual([]);
});
