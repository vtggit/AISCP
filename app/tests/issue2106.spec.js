// Proving spec for AIERP issue #2106 — the Work queue's list empty
// state.
//
// The gate serves the static app with no backend, so every /api/* call
// is mocked with one page.route handler, registered before bootAs: an
// admin signs in through bootAs in app/tests/session.js on #/queue at
// 1440x900, and every page error is recorded. Any call not listed
// answers 404 {"detail": "Not Found"}, and so does any call other than
// a GET. GET /api/drift, /api/excess and /api/stockout answer the rows
// the test set for that list, and are counted — at first every list is
// empty. GET /api/erp-sources answers what the test set — at first
// {"sources": [], "item_sites": []}. GET /api/settings and the three
// …/decisions lists answer a 200 [].
//
// Proves:
//   * every list empty, under To decide (its chip pressed): Reorder
//     points shows its own state — its heading and sentence, no link —
//     and the state's parts, taken together, are centred within 10%
//     across the list body and within 10% of the room's height (the
//     room being the space from the bottom of the column header to the
//     bottom of the list body, more than 200 px tall); Excess and dead
//     stock, then Stockout risk, show their own states, and so does
//     Stockout risk under Decided and under All;
//   * the helper, called in the page with its markup parsed in a
//     <template>: hostile text in the heading, the sentence, the
//     link's href and label, and the test id each reads back as the
//     same text, the markup holds one element — the state — and no
//     injected b, i, img or script; with no link and no test id the
//     state has two children and no data-testid; level 3 makes an h3
//     and level 2 an h2; a link with an empty label, or with an empty
//     href, is not drawn;
//   * rows from two ERPs — excess two rows, E1 and E2 at S1, both
//     accepted; stockout one row, Y1 at S1, undecided; ERP sources two
//     ERPs, Acumatica holding E1, E2 and Y1, and Odoo one other
//     item-site; after a reload, once the lists are read again and the
//     ERP select shows, Reorder points shows its own state; Excess
//     under To decide shows "Nothing to decide", with the link to
//     #/log; under All and under Decided it shows two rows; Stockout
//     under Decided shows "No decisions yet"; under To decide it shows
//     one row;
//   * the ERP filter — with Odoo chosen, Stockout under To decide and
//     under All, and Excess under All, show "No rows from this ERP";
//     Reorder points still shows its own state; with All ERPs chosen
//     again, Excess under All shows two rows;
//   * the link — under To decide, Excess shows "Nothing to decide"
//     again; a window marker set just before the click survives the
//     view switch to the Decision log at #/log, and the page raises no
//     error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2106 freeform"): the merge gate builds its junit nodeids from
// the Playwright test title, and a describe() block would join the
// titles with a "›" the contract nodeid does not carry, so the proof
// would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// One accepted Excess row: E1 or E2 at S1, an accepted decision.
function excessRow(code) {
  return {
    item_code: code,
    site_code: 'S1',
    as_of: '2026-12-12',
    category: 'excess',
    rank: code === 'E1' ? 1 : 2,
    on_hand_units: 500,
    justified_units: 200,
    excess_units: 300,
    months_of_cover: 14.2,
    money_tied_up: 15000.0,
    dead_reason: null,
    decision: {
      id: 'dec-' + code.toLowerCase(),
      item_code: code,
      site_code: 'S1',
      decision: 'accepted',
      decided_by: 'ca-admin',
      decided_at: '2026-12-12T08:00:00+00:00',
      reason: null,
      snooze_until: null,
    },
    decision_lapsed: false,
  };
}

// The one Stockout row: Y1 at S1, no decision.
function stockoutRow(code) {
  return {
    item_code: code,
    site_code: 'S1',
    as_of: '2026-12-12',
    category: 'at_risk',
    rank: 1,
    p_stockout: 0.67,
    lead_time_days: 12.0,
    on_hand_units: 20,
    open_supply_units: 0,
    days_of_cover: 5.5,
    expected_units_short: 18,
    money_at_risk: 2160.0,
    decision: null,
    decision_lapsed: false,
  };
}

// The "rows from two ERPs" ERP sources answer: Acumatica holds E1, E2
// and Y1; Odoo holds one other item-site (O1 at S2).
const SOURCES_TWO_ERPS = {
  sources: [
    { source_system: 'acumatica', item_sites: 3, last_synced_at: '2026-12-12T07:00:00Z' },
    { source_system: 'odoo', item_sites: 1, last_synced_at: '2026-12-12T07:30:00Z' },
  ],
  item_sites: [
    { item_code: 'E1', site_code: 'S1', source_system: 'acumatica' },
    { item_code: 'E2', site_code: 'S1', source_system: 'acumatica' },
    { item_code: 'Y1', site_code: 'S1', source_system: 'acumatica' },
    { item_code: 'O1', site_code: 'S2', source_system: 'odoo' },
  ],
};

// The states the pass checks, by their heading and sentence (and link,
// when the state has one).
const DRIFT_STATE = {
  title: 'No reorder points to review',
  text: 'Item-sites whose reorder point differs from the recommended one appear here after a sync, largest money at stake first.',
};
const EXCESS_STATE = {
  title: 'No excess or dead stock',
  text: 'Item-sites holding more stock than their demand justifies, or stock with no recent demand, appear here after a sync, largest money tied up first.',
};
const STOCKOUT_STATE = {
  title: 'No stockout risk',
  text: 'Item-sites likelier to run out within their lead time than their service level allows appear here after a sync, largest money at risk first.',
};
const ERP_STATE = {
  title: 'No rows from this ERP',
  text: 'None of the rows in this list come from this ERP; choose All ERPs to see every row.',
};
const NOTHING_TO_DECIDE = {
  title: 'Nothing to decide',
  text: 'Every row in this list has a decision; rows a later sync finds appear here.',
  link: { href: '#/log', label: 'Open the Decision log' },
};
const NO_DECISIONS_YET = {
  title: 'No decisions yet',
  text: 'Rows accepted, dismissed or snoozed in this list appear here.',
};

// Mock every /api/* call the queue (and the shell around it) makes
// with one handler. The three list endpoints answer the rows the test
// set, and are counted; /api/erp-sources answers what the test set;
// /api/settings and the three …/decisions lists answer a 200 [];
// anything else — and any non-GET — answers 404.
async function mockQueueApi(page) {
  const state = {
    drift: [],
    excess: [],
    stockout: [],
    sources: { sources: [], item_sites: [] },
    listGets: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const path = new URL(request.url()).pathname;
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      const kind = path.slice('/api/'.length);
      state.listGets.push(kind);
      return route.fulfill({ status: 200, json: state[kind] });
    }
    if (path === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: state.sources });
    }
    if (
      path === '/api/settings' ||
      path === '/api/drift/decisions' ||
      path === '/api/excess/decisions' ||
      path === '/api/stockout/decisions'
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return state;
}

// The state the list pane shows while no row is visible: the state is
// visible, carries exactly the class empty-state, its heading and
// sentence read exactly the expected texts, it holds one
// empty-state-link anchor with the expected href and text when it has
// a link — and no anchor otherwise — the list body carries the class
// is-empty, holds its .q-row-head and no .q-row, and the old note is
// gone from the view.
async function expectEmptyState(page, expected) {
  const body = page.locator('.q-list-body');
  const stateEl = body.locator('[data-testid="queue-empty"]');
  await expect(stateEl).toBeVisible();
  expect(await stateEl.getAttribute('class')).toBe('empty-state');
  await expect(stateEl.locator('h2.empty-state-title')).toHaveText(expected.title);
  await expect(stateEl.locator('p.empty-state-text')).toHaveText(expected.text);
  const anchor = stateEl.locator('a');
  if (expected.link) {
    await expect(anchor).toHaveCount(1);
    await expect(anchor).toHaveClass('empty-state-link');
    expect(await anchor.getAttribute('href')).toBe(expected.link.href);
    await expect(anchor).toHaveText(expected.link.label);
  } else {
    expect(await anchor.count()).toBe(0);
  }
  await expect(body).toHaveClass('q-list-body is-empty');
  await expect(body.locator('.q-row-head')).toHaveCount(1);
  expect(await body.locator('.q-row').count()).toBe(0);
  expect(await page.locator('.q-list-empty').count()).toBe(0);
  expect(await page.locator('#view-queue').textContent()).not.toContain('Nothing here');
}

// A list showing rows: that many .q-row, no empty state, and no
// is-empty list body.
async function expectRows(page, count) {
  const body = page.locator('.q-list-body');
  await expect(body.locator('.q-row')).toHaveCount(count);
  expect(await body.locator('[data-testid="queue-empty"]').count()).toBe(0);
  expect(await page.locator('.q-list-body.is-empty').count()).toBe(0);
}

test('issue2106 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });
  const api = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  const erpFilter = page.locator('[data-testid="queue-erp-filter"]');
  const tab = (kind) => page.locator('.q-tab[data-kind="' + kind + '"]');
  const chip = (filter) => page.locator('.q-chip[data-filter="' + filter + '"]');

  // --- every list empty, under To decide ------------------------------
  await expect(chip('open')).toHaveClass(/is-on/);
  await expect(tab('drift')).toHaveClass(/is-on/);
  await expect.poll(() => api.listGets.length).toBe(3);
  await expectEmptyState(page, DRIFT_STATE);

  // The centring: the "room" is the space from the bottom of the
  // column header to the bottom of the list body — more than 200 px
  // tall — and the state's parts, taken together, are centred within
  // 10% across the list body and within 10% of the room's height.
  const geom = await page.evaluate(() => {
    const body = document.querySelector('.q-list-body');
    const head = document.querySelector('.q-row-head');
    const parts = Array.from(
      document.querySelectorAll('.q-list-body [data-testid="queue-empty"] > *'),
    ).map((el) => el.getBoundingClientRect());
    const bodyBox = body.getBoundingClientRect();
    const headBox = head.getBoundingClientRect();
    const left = Math.min(...parts.map((box) => box.left));
    const right = Math.max(...parts.map((box) => box.right));
    const top = Math.min(...parts.map((box) => box.top));
    const bottom = Math.max(...parts.map((box) => box.bottom));
    return {
      bodyCx: bodyBox.left + bodyBox.width / 2,
      bodyW: bodyBox.width,
      roomTop: headBox.bottom,
      roomBottom: bodyBox.bottom,
      stateCx: (left + right) / 2,
      stateCy: (top + bottom) / 2,
    };
  });
  const roomHeight = geom.roomBottom - geom.roomTop;
  expect(roomHeight).toBeGreaterThan(200);
  expect(Math.abs(geom.stateCx - geom.bodyCx)).toBeLessThanOrEqual(0.1 * geom.bodyW);
  expect(Math.abs(geom.stateCy - (geom.roomTop + roomHeight / 2))).toBeLessThanOrEqual(
    0.1 * roomHeight,
  );

  // Excess and dead stock, then Stockout risk, show their own states.
  await tab('excess').click();
  await expectEmptyState(page, EXCESS_STATE);
  await tab('stockout').click();
  await expectEmptyState(page, STOCKOUT_STATE);
  // So does Stockout risk under Decided and under All.
  await chip('decided').click();
  await expectEmptyState(page, STOCKOUT_STATE);
  await chip('all').click();
  await expectEmptyState(page, STOCKOUT_STATE);

  // --- the helper, called in the page ---------------------------------
  // Hostile text in every value the helper takes: it must reach the
  // markup as text — window.__pwned2106 stays undefined.
  const hostile = {
    title: '<b>Hostile title</b>',
    text: '<i>Hostile sentence</i>',
    link: {
      href: '#/log?x=<img src=x onerror=window.__pwned2106=1>',
      label: '<img src=x onerror=window.__pwned2106=1>Open the Decision log',
    },
    testid: 'queue-empty<img src=x onerror=window.__pwned2106=1>',
  };
  const helper = await page.evaluate((payload) => {
    // Parse the helper's markup in a <template> and read it back:
    // what the state holds, and what it does not.
    const read = (state) => {
      const tpl = document.createElement('template');
      tpl.innerHTML = window.Shared.emptyStateHtml(state);
      const div = tpl.content.firstElementChild;
      const heading = div ? div.querySelector('.empty-state-title') : null;
      const sentence = div ? div.querySelector('.empty-state-text') : null;
      const anchor = div ? div.querySelector('a.empty-state-link') : null;
      return {
        elementCount: tpl.content.children.length,
        injected: tpl.content.querySelectorAll('b, i, img, script').length,
        divClass: div ? div.getAttribute('class') : null,
        testid: div ? div.getAttribute('data-testid') : null,
        childCount: div ? div.children.length : null,
        headingTag: heading ? heading.tagName : null,
        headingClass: heading ? heading.className : null,
        headingText: heading ? heading.textContent : null,
        sentenceText: sentence ? sentence.textContent : null,
        anchorCount: div ? div.querySelectorAll('a').length : null,
        anchorClass: anchor ? anchor.getAttribute('class') : null,
        anchorHref: anchor ? anchor.getAttribute('href') : null,
        anchorText: anchor ? anchor.textContent : null,
      };
    };
    return {
      full: read(payload),
      bare: read({ title: 'T', text: 'S' }),
      level3: read({ title: 'T', text: 'S', level: 3 }),
      level2: read({ title: 'T', text: 'S', level: 2 }),
      emptyLabel: read({ title: 'T', text: 'S', link: { href: '#/log', label: '' } }),
      emptyHref: read({ title: 'T', text: 'S', link: { href: '', label: 'L' } }),
    };
  }, hostile);
  // The markup holds one element — the state — and no injected b, i,
  // img or script; every hostile value reads back as the same text.
  expect(helper.full.elementCount).toBe(1);
  expect(helper.full.injected).toBe(0);
  expect(helper.full.divClass).toBe('empty-state');
  expect(helper.full.testid).toBe(hostile.testid);
  expect(helper.full.headingTag).toBe('H2');
  expect(helper.full.headingClass).toBe('empty-state-title');
  expect(helper.full.headingText).toBe(hostile.title);
  expect(helper.full.sentenceText).toBe(hostile.text);
  expect(helper.full.anchorCount).toBe(1);
  expect(helper.full.anchorClass).toBe('empty-state-link');
  expect(helper.full.anchorHref).toBe(hostile.link.href);
  expect(helper.full.anchorText).toBe(hostile.link.label);
  // With no link and no test id: two children, no data-testid, no
  // anchor.
  expect(helper.bare.childCount).toBe(2);
  expect(helper.bare.testid).toBeNull();
  expect(helper.bare.anchorCount).toBe(0);
  // level 3 makes an h3 (with the same class), level 2 an h2.
  expect(helper.level3.headingTag).toBe('H3');
  expect(helper.level3.headingClass).toBe('empty-state-title');
  expect(helper.level2.headingTag).toBe('H2');
  // A link with an empty label, or with an empty href, is not drawn.
  expect(helper.emptyLabel.anchorCount).toBe(0);
  expect(helper.emptyHref.anchorCount).toBe(0);
  expect(await page.evaluate(() => window.__pwned2106)).toBeUndefined();

  // --- rows from two ERPs ---------------------------------------------
  api.excess = [excessRow('E1'), excessRow('E2')];
  api.stockout = [stockoutRow('Y1')];
  api.sources = SOURCES_TWO_ERPS;
  const getsBefore = api.listGets.length;
  await page.reload();
  // Once the lists have been read again and the ERP select shows…
  await expect.poll(() => api.listGets.length).toBe(getsBefore + 3);
  await expect(erpFilter).toBeVisible();
  // …Reorder points shows its own state (its list is still empty).
  await expectEmptyState(page, DRIFT_STATE);
  // Excess under To decide shows "Nothing to decide", with the link.
  await tab('excess').click();
  await expectEmptyState(page, NOTHING_TO_DECIDE);
  // Under All and under Decided it shows two rows.
  await chip('all').click();
  await expectRows(page, 2);
  await chip('decided').click();
  await expectRows(page, 2);
  // Stockout under Decided shows "No decisions yet".
  await tab('stockout').click();
  await expectEmptyState(page, NO_DECISIONS_YET);
  // Under To decide it shows one row.
  await chip('open').click();
  await expectRows(page, 1);

  // --- the ERP filter ---------------------------------------------------
  await erpFilter.selectOption('odoo');
  // Three slices show "No rows from this ERP": Stockout under To
  // decide and under All, and Excess under All.
  await expectEmptyState(page, ERP_STATE);
  await chip('all').click();
  await expectEmptyState(page, ERP_STATE);
  await tab('excess').click();
  await expectEmptyState(page, ERP_STATE);
  // Reorder points still shows its own state.
  await tab('drift').click();
  await expectEmptyState(page, DRIFT_STATE);
  // With All ERPs chosen again, Excess under All shows two rows.
  await erpFilter.selectOption('all');
  await tab('excess').click();
  await expectRows(page, 2);

  // --- the link ---------------------------------------------------------
  // Under To decide, Excess shows "Nothing to decide" again.
  await chip('open').click();
  await expectEmptyState(page, NOTHING_TO_DECIDE);
  // A full page load would clear every window property: the marker set
  // here must still be set after the click, proving the view switch
  // was a hash navigation, not a reload.
  await page.evaluate(() => {
    window.__issue2106_no_reload = 'marker-set-before-click';
  });
  await page.locator('.q-list-body [data-testid="queue-empty"] a.empty-state-link').click();
  // The Decision log at #/log, and the marker still set.
  await expect(page.locator('#view-log')).toBeVisible();
  await expect(page.locator('#view-log .log-empty')).toBeVisible();
  expect(await page.evaluate(() => window.location.hash)).toBe('#/log');
  expect(await page.evaluate(() => window.__issue2106_no_reload)).toBe(
    'marker-set-before-click',
  );
  // The page raised no error.
  expect(pageErrors).toEqual([]);
});
