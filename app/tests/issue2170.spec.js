// Proving spec for AIERP issue #2170 — the Exceptions screen's ERP
// source read: the rows' source tags and the toolbar's ERP filter.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE page.route handler registered before
// bootAs: an admin signs in through bootAs from app/tests/session.js
// on #/exceptions at 1440x900, and every page error is recorded.
// The handler counts the list's reads of GET /api/exceptions and
// the screen's reads of GET /api/erp-sources, answers the list with
// the eight rows the test set, and answers the sources with what
// the test set — holding an answer in flight while the test says so
// (ctrl.holdSources; release through ctrl.heldSources). Any other
// call answers 404 {"detail": "Not Found"}.
//
// The rows: ITEM-A at MAIN (new) and ITEM-B at MAIN, both held by
// acumatica; ITEM-B at WHOLESALE, held by odoo; ITEM-B with no
// site; a new row with no codes; an item-site the sources do not
// list; one listed with a null source; and one whose source code is
// <img src=x onerror=window.__pwned=1>.
//
// Proves:
//   * with the sources' answer held back, the list shows — with no
//     tag and no filter; once it arrives, each row has its expected
//     tag or none, the hostile code shows as text and no img is on
//     the screen, and the filter's options are in the answer's
//     order;
//   * the filter — "Odoo" and "Acumatica" each show their own rows;
//     "Acumatica" also with "New only" ticked and with a Signal
//     chosen; "Odoo" with that Signal leaves nothing and shows the
//     "No exceptions match these filters." note; no choice sends a
//     request; after an Acknowledge the list is read again, the
//     sources are not, and the choice stays; Refresh reads the
//     sources again; a chosen ERP that is still named stays chosen,
//     one that is no longer named goes back to "All ERPs" with
//     every row shown; after a 503, and after an answer that names
//     one ERP, there is no tag, no filter and no alert, and every
//     row shows;
//   * an older sources answer that arrives after a newer one changes
//     nothing, and neither does one that arrives after
//     window.Exceptions.reset();
//   * Shared.erpSourceIndex answers null for undefined, null, a
//     string, an array, {}, a sources that is not a list and a list
//     with one usable source; with two it gives their labels and
//     finds an item-site by item and site — each of two pairs whose
//     codes carry a NUL or a backslash, that a plain join would make
//     share a key;
//   * at 390x844 the page does not scroll sideways and the filter
//     lies inside it; the page raises no error, and
//     window.__pwned is undefined.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2170 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// The hostile source code of the last row: it must reach the page as
// text only.
const HOSTILE = '<img src=x onerror=window.__pwned=1>';

// One row of the list answer.
function exRow(kind, severity, key, item, site, extra) {
  return Object.assign(
    {
      kind: kind,
      severity: severity,
      key: key,
      item_code: item,
      site_code: site,
      title: null,
      detail: null,
      view: null,
      detected_on: '2026-12-18',
      first_seen_on: '2026-12-16',
      new: false,
      snooze_until: null,
      acknowledged: false,
      acknowledged_by_name: null,
      acknowledged_at: null,
    },
    extra || {},
  );
}

// The list answer: the eight rows, in the answer's order.
const LIST_ANSWER = {
  as_of: '2026-12-18',
  counts: { high: 2, medium: 6, acknowledged: 0, new: 2 },
  rows: [
    exRow('stockout_likely', 'high', 'stockout_likely:ITEM-A/MAIN', 'ITEM-A', 'MAIN', {
      new: true,
      view: '#/queue?kind=stockout',
      detail: 'projected stockout 2026-12-21, 82% chance',
    }),
    exRow('stockout_at_risk', 'medium', 'stockout_at_risk:ITEM-B/MAIN', 'ITEM-B', 'MAIN', {
      view: '#/queue?kind=stockout',
      detail: 'projected stockout 2026-12-26, 55% chance',
    }),
    exRow('buffer_stocked_out', 'high', 'buffer_stocked_out:ITEM-B/WHOLESALE', 'ITEM-B', 'WHOLESALE', {
      view: '#/buffers',
      detail: 'on hand 0 (0% of top of red)',
    }),
    exRow('forecast_bias', 'medium', 'forecast_bias:ITEM-B', 'ITEM-B', null, {
      view: '#/demand',
      detail: 'forecast 20% above actuals over 8 weeks',
    }),
    exRow('expedite_late', 'medium', 'expedite_late:2001/7', null, null, {
      new: true,
      view: '#/expedite',
      detail: '12 units, 3 days late',
    }),
    exRow('release_failed', 'medium', 'release_failed:ITEM-C/MAIN', 'ITEM-C', 'MAIN', {
      view: '#/releases',
      detail: 'release 4411 failed at the ERP',
    }),
    exRow('transfer_failed', 'medium', 'transfer_failed:ITEM-D/MAIN', 'ITEM-D', 'MAIN', {
      view: '#/releases',
      detail: 'transfer 88 to MAIN failed',
    }),
    exRow('erp_push_failed', 'medium', 'erp_push_failed:ITEM-E/MAIN', 'ITEM-E', 'MAIN', {
      view: '#/writeback',
      detail: 'the ERP push failed twice',
    }),
  ],
  sources_failed: [],
};

// The sources answers. SOURCES_TWO names two ERPs — acumatica first,
// then odoo — and lists ITEM-A and ITEM-B at MAIN (acumatica), ITEM-B
// at WHOLESALE (odoo), ITEM-D at MAIN with a null source and ITEM-E
// at MAIN with the hostile code; it does not list ITEM-C at MAIN.
// SOURCES_TWO_REV names the same two ERPs in the other order.
// SOURCES_ONE names one ERP.
const ITEM_SITES = [
  { item_code: 'ITEM-A', site_code: 'MAIN', source_system: 'acumatica' },
  { item_code: 'ITEM-B', site_code: 'MAIN', source_system: 'acumatica' },
  { item_code: 'ITEM-B', site_code: 'WHOLESALE', source_system: 'odoo' },
  { item_code: 'ITEM-D', site_code: 'MAIN', source_system: null },
  { item_code: 'ITEM-E', site_code: 'MAIN', source_system: HOSTILE },
];

const SOURCES_TWO = {
  sources: [
    { source_system: 'acumatica', item_sites: 3, last_synced_at: '2026-12-18T07:00:00Z' },
    { source_system: 'odoo', item_sites: 2, last_synced_at: '2026-12-18T07:30:00Z' },
  ],
  item_sites: ITEM_SITES,
};

const SOURCES_TWO_REV = {
  sources: [
    { source_system: 'odoo', item_sites: 2, last_synced_at: '2026-12-18T07:30:00Z' },
    { source_system: 'acumatica', item_sites: 3, last_synced_at: '2026-12-18T07:00:00Z' },
  ],
  item_sites: ITEM_SITES,
};

const SOURCES_ONE = {
  sources: [
    { source_system: 'acumatica', item_sites: 3, last_synced_at: '2026-12-18T07:00:00Z' },
  ],
  item_sites: ITEM_SITES.slice(0, 2),
};

// Mock every /api/* call the screen (and the shell around it) makes
// with one handler, registered before bootAs: the two auth routes
// bootAs adds answer the sign-in before it. GET /api/exceptions
// answers the rows the test set and is counted; GET /api/erp-sources
// answers what the test set, with its status, and is held in flight
// while ctrl.holdSources is set; the Acknowledge's PUT answers 200;
// anything else answers 404.
async function mockExceptionsApi(page) {
  const ctrl = {
    listGets: 0,
    sourcesGets: 0,
    requests: [],
    listAnswer: LIST_ANSWER,
    sourcesAnswer: SOURCES_TWO,
    sourcesStatus: 200,
    holdSources: false,
    heldSources: [],
  };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    ctrl.requests.push({ method: request.method(), path });
    if (request.method() === 'GET' && path === '/api/exceptions') {
      ctrl.listGets += 1;
      return route.fulfill({ status: 200, json: ctrl.listAnswer });
    }
    if (request.method() === 'GET' && path === '/api/erp-sources') {
      ctrl.sourcesGets += 1;
      if (ctrl.holdSources) {
        ctrl.heldSources.push(route);
        return; // held: the test answers it, when it answers it
      }
      if (ctrl.sourcesStatus !== 200) {
        return route.fulfill({
          status: ctrl.sourcesStatus,
          json: { detail: 'upstream unavailable' },
        });
      }
      return route.fulfill({ status: 200, json: ctrl.sourcesAnswer });
    }
    if (request.method() === 'PUT' && path === '/api/exceptions/ack') {
      return route.fulfill({
        status: 200,
        json: {
          key: null,
          acknowledged_by: 'ca-admin',
          acknowledged_by_name: 'Admin',
          acknowledged_at: '2026-12-18T10:00:00Z',
          snooze_until: null,
          note: null,
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

test('issue2170 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });
  const ctrl = await mockExceptionsApi(page);
  // Hold every sources answer in flight from the first read on.
  ctrl.holdSources = true;
  await bootAs(page, '/#/exceptions', 'admin');

  const table = page.locator('[data-testid="exceptions-table"]');
  const rows = page.locator('[data-testid="exceptions-row"]');
  const tags = page.locator('[data-testid="exceptions-erp-tag"]');
  const erpFilter = page.locator('[data-testid="exceptions-erp-filter"]');
  const kindFilter = page.locator('[data-testid="exceptions-kind-filter"]');
  const newOnly = page.locator('[data-testid="exceptions-new-only"]');
  const refresh = page.locator('[data-testid="exceptions-refresh"]');
  const filterEmpty = page.locator('[data-testid="exceptions-filter-empty"]');
  const alerts = page.locator('#exceptions-root [role="alert"]');
  const pair = (index) => rows.nth(index).locator('td.ex-pair');

  /* -------- the sources' answer held back: the list shows ---------- */
  // The activation read the list and the sources; the list did not
  // wait for the sources' answer, which is still in flight.
  await expect.poll(() => ctrl.listGets).toBe(1);
  await expect.poll(() => ctrl.sourcesGets).toBe(1);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(8);
  await expect(tags).toHaveCount(0);
  await expect(erpFilter).toHaveCount(0);

  /* ------------------- the answer arrives: the tags ----------------- */
  ctrl.heldSources.pop().fulfill({ status: 200, json: SOURCES_TWO });
  // From here on the sources answers flow, unless a phase holds them.
  ctrl.holdSources = false;
  // Four rows carry a tag: the two acumatica rows, the odoo row and
  // the hostile row.
  await expect(tags).toHaveCount(4);
  await expect(pair(0)).toHaveText('ITEM-A / MAIN Acumatica');
  await expect(rows.nth(0).locator('[data-testid="exceptions-erp-tag"]')).toHaveText('Acumatica');
  await expect(pair(1)).toHaveText('ITEM-B / MAIN Acumatica');
  await expect(rows.nth(1).locator('[data-testid="exceptions-erp-tag"]')).toHaveText('Acumatica');
  await expect(pair(2)).toHaveText('ITEM-B / WHOLESALE Odoo');
  await expect(rows.nth(2).locator('[data-testid="exceptions-erp-tag"]')).toHaveText('Odoo');
  // Every other row's cell stays as it is: no site, no codes, an
  // item-site the sources do not list, one listed with a null source.
  for (const index of [3, 4, 5, 6]) {
    await expect(rows.nth(index).locator('[data-testid="exceptions-erp-tag"]')).toHaveCount(0);
  }
  await expect(pair(3)).toHaveText('ITEM-B / \u2014');
  await expect(pair(4)).toHaveText('\u2014');
  await expect(pair(5)).toHaveText('ITEM-C / MAIN');
  await expect(pair(6)).toHaveText('ITEM-D / MAIN');
  // The hostile code shows as text, and no img is on the screen.
  await expect(pair(7)).toHaveText('ITEM-E / MAIN ' + HOSTILE);
  await expect(rows.nth(7).locator('[data-testid="exceptions-erp-tag"]')).toHaveText(HOSTILE);
  await expect(page.locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();

  // The filter: "All ERPs" first, then each ERP's label in the
  // answer's order.
  await expect(erpFilter).toBeVisible();
  expect(await erpFilter.getAttribute('aria-label')).toBe('ERP filter');
  await expect(erpFilter.locator('option')).toHaveText(['All ERPs', 'Acumatica', 'Odoo']);
  await expect(erpFilter).toHaveValue('');

  /* --------------------------- the filter --------------------------- */
  await erpFilter.selectOption('odoo');
  // Odoo shows only its own row.
  await expect(rows).toHaveCount(1);
  await expect(pair(0)).toHaveText('ITEM-B / WHOLESALE Odoo');
  // No choice sends a request.
  const requestsBeforeChoices = ctrl.requests.length;
  await erpFilter.selectOption('acumatica');
  // Acumatica shows its own two rows.
  await expect(rows).toHaveCount(2);
  await expect(pair(0)).toHaveText('ITEM-A / MAIN Acumatica');
  await expect(pair(1)).toHaveText('ITEM-B / MAIN Acumatica');
  // ... with "New only" ticked, only the new one...
  await newOnly.check();
  await expect(rows).toHaveCount(1);
  await expect(pair(0)).toHaveText('ITEM-A / MAIN Acumatica');
  // ... and with a Signal chosen, still only it.
  await kindFilter.selectOption('stockout_likely');
  await expect(rows).toHaveCount(1);
  await expect(pair(0)).toHaveText('ITEM-A / MAIN Acumatica');
  await newOnly.uncheck();
  await expect(rows).toHaveCount(1);
  // Odoo with that Signal leaves nothing: the note.
  await erpFilter.selectOption('odoo');
  await expect(rows).toHaveCount(0);
  await expect(filterEmpty).toHaveText('No exceptions match these filters.');
  // Back to All ERPs and All signals: every row again.
  await erpFilter.selectOption('');
  await kindFilter.selectOption('');
  await expect(rows).toHaveCount(8);
  expect(ctrl.requests.length).toBe(requestsBeforeChoices);

  /* ------- Acknowledge: the list re-reads, the sources do not ------- */
  await erpFilter.selectOption('acumatica');
  await expect(rows).toHaveCount(2);
  const listBeforeAck = ctrl.listGets;
  const sourcesBeforeAck = ctrl.sourcesGets;
  await rows.nth(1).locator('[data-testid="exceptions-ack"]').click();
  await expect.poll(() => ctrl.listGets).toBe(listBeforeAck + 1);
  expect(ctrl.sourcesGets).toBe(sourcesBeforeAck);
  // The choice stays through the refetch.
  await expect(rows).toHaveCount(2);
  await expect(erpFilter).toHaveValue('acumatica');

  /* ---------------- Refresh reads the sources again ----------------- */
  const listBeforeRefresh = ctrl.listGets;
  const sourcesBeforeRefresh = ctrl.sourcesGets;
  await refresh.click();
  await expect.poll(() => ctrl.listGets).toBe(listBeforeRefresh + 1);
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesBeforeRefresh + 1);

  /* -------- a chosen ERP that is still named stays chosen ----------- */
  // The next sources answer names the same two ERPs, in the other
  // order — the choice must stay through it.
  ctrl.sourcesAnswer = SOURCES_TWO_REV;
  await erpFilter.selectOption('odoo');
  await expect(rows).toHaveCount(1);
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesBeforeRefresh + 2);
  await expect(erpFilter.locator('option')).toHaveText([
    'All ERPs',
    'Odoo',
    'Acumatica',
  ]);
  await expect(rows).toHaveCount(1);
  await expect(erpFilter).toHaveValue('odoo');

  /* ---- one no longer named goes back to "All ERPs", rows shown ----- */
  ctrl.sourcesAnswer = SOURCES_ONE;
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesBeforeRefresh + 3);
  await expect(erpFilter).toHaveCount(0);
  await expect(tags).toHaveCount(0);
  await expect(rows).toHaveCount(8);

  /* --------------------- a 503: no tag, no filter ------------------- */
  ctrl.sourcesStatus = 503;
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesBeforeRefresh + 4);
  await expect(alerts).toHaveCount(0);
  await expect(erpFilter).toHaveCount(0);
  await expect(tags).toHaveCount(0);
  await expect(rows).toHaveCount(8);
  expect(pageErrors).toEqual([]);

  /* ------- an older answer that arrives after a newer one ----------- */
  ctrl.sourcesStatus = 200;
  ctrl.holdSources = true;
  const sourcesStaleBase = ctrl.sourcesGets;
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesStaleBase + 1);
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesStaleBase + 2);
  // The newer read answers first, with Acumatica first...
  ctrl.heldSources.pop().fulfill({ status: 200, json: SOURCES_TWO });
  await expect(erpFilter.locator('option')).toHaveText(['All ERPs', 'Acumatica', 'Odoo']);
  await expect(tags).toHaveCount(4);
  const tagsBeforeStale = await tags.allTextContents();
  // ...then the older one, with Odoo first: it changes nothing.
  ctrl.heldSources.pop().fulfill({ status: 200, json: SOURCES_TWO_REV });
  await page.waitForTimeout(150);
  await expect(erpFilter.locator('option')).toHaveText(['All ERPs', 'Acumatica', 'Odoo']);
  await expect(tags).toHaveCount(4);
  expect(await tags.allTextContents()).toEqual(tagsBeforeStale);
  expect(pageErrors).toEqual([]);

  /* ------- a small screen: no sideways scroll, the filter inside ---- */
  page.setViewportSize({ width: 390, height: 844 });
  await expect(erpFilter).toBeVisible();
  const fit = await page.evaluate(() => {
    const filter = document.querySelector('[data-testid="exceptions-erp-filter"]');
    const box = filter ? filter.getBoundingClientRect() : null;
    return {
      docScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
      box,
    };
  });
  expect(fit.box).not.toBeNull();
  expect(fit.docScrollWidth).toBeLessThanOrEqual(390);
  expect(fit.bodyScrollWidth).toBeLessThanOrEqual(390);
  expect(fit.box.left).toBeGreaterThanOrEqual(0);
  expect(fit.box.right).toBeLessThanOrEqual(390);
  expect(fit.box.top).toBeGreaterThanOrEqual(0);
  expect(fit.box.bottom).toBeLessThanOrEqual(844);

  /* --------- an answer that arrives after a reset: nothing ---------- */
  ctrl.holdSources = true;
  ctrl.sourcesAnswer = SOURCES_TWO;
  await refresh.click();
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesStaleBase + 3);
  await page.evaluate(() => window.Exceptions.reset());
  ctrl.heldSources.pop().fulfill({ status: 200, json: SOURCES_TWO });
  await page.waitForTimeout(150);
  await expect(tags).toHaveCount(0);
  await expect(erpFilter).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ------------------- the view, activated again -------------------- */
  ctrl.holdSources = false;
  const listBeforeActivate = ctrl.listGets;
  const sourcesBeforeActivate = ctrl.sourcesGets;
  await page.evaluate(() => window.Exceptions.activate());
  await expect.poll(() => ctrl.listGets).toBe(listBeforeActivate + 1);
  await expect.poll(() => ctrl.sourcesGets).toBe(sourcesBeforeActivate + 1);
  await expect(table).toBeVisible();
  await expect(rows).toHaveCount(8);
  await expect(tags).toHaveCount(4);
  await expect(erpFilter).toBeVisible();

  /* --------------- Shared.erpSourceIndex, called in the page -------- */
  const helper = await page.evaluate((hostile) => {
    const S = window.Shared;
    const two = {
      sources: [
        { source_system: 'acumatica' },
        { source_system: 'odoo' },
      ],
      item_sites: [
        { item_code: 'ITEM-A', site_code: 'MAIN', source_system: 'acumatica' },
        { item_code: 'ITEM-B', site_code: 'MAIN', source_system: 'odoo' },
        { item_code: 'ITEM-D', site_code: 'MAIN', source_system: null },
        { item_code: 'ITEM-E', site_code: 'MAIN', source_system: hostile },
      ],
    };
    const index = S.erpSourceIndex(two);
    // Two pairs whose codes carry a NUL, and two whose codes carry a
    // backslash: on a plain join the NUL pairs would share a key, so
    // each must still find its own source and nothing else's.
    const collision = S.erpSourceIndex({
      sources: [
        { source_system: 'acumatica' },
        { source_system: 'odoo' },
      ],
      item_sites: [
        { item_code: 'A\u0000B', site_code: 'C', source_system: 'acumatica' },
        { item_code: 'A', site_code: 'B\u0000C', source_system: 'odoo' },
        { item_code: 'A\\', site_code: 'B', source_system: 'acumatica' },
        { item_code: 'A', site_code: '\\B', source_system: 'odoo' },
      ],
    });
    return {
      nulls: [
        S.erpSourceIndex(undefined),
        S.erpSourceIndex(null),
        S.erpSourceIndex('two sources'),
        S.erpSourceIndex([two]),
        S.erpSourceIndex({}),
        S.erpSourceIndex({ sources: 'not a list' }),
        S.erpSourceIndex({ sources: [{ source_system: 'acumatica' }] }),
      ],
      sources: index.sources,
      found: index.sourceOf('ITEM-A', 'MAIN'),
      foundOdoo: index.sourceOf('ITEM-B', 'MAIN'),
      missing: index.sourceOf('ITEM-C', 'MAIN'),
      listedNull: index.sourceOf('ITEM-D', 'MAIN'),
      listedHostile: index.sourceOf('ITEM-E', 'MAIN'),
      badArg: index.sourceOf('ITEM-A', null),
      nulPairA: collision.sourceOf('A\u0000B', 'C'),
      nulPairB: collision.sourceOf('A', 'B\u0000C'),
      backslashPairA: collision.sourceOf('A\\', 'B'),
      backslashPairB: collision.sourceOf('A', '\\B'),
      labels:
        S.erpLabel('acumatica') + '|' + S.erpLabel('odoo') + '|' + S.erpLabel('netsuite'),
    };
  }, HOSTILE);
  expect(helper.nulls).toEqual([null, null, null, null, null, null, null]);
  expect(helper.sources).toEqual([
    { code: 'acumatica', label: 'Acumatica' },
    { code: 'odoo', label: 'Odoo' },
  ]);
  expect(helper.found).toBe('acumatica');
  expect(helper.foundOdoo).toBe('odoo');
  expect(helper.missing).toBeNull();
  expect(helper.listedNull).toBeNull();
  expect(helper.listedHostile).toBe(HOSTILE);
  expect(helper.badArg).toBeNull();
  expect(helper.nulPairA).toBe('acumatica');
  expect(helper.nulPairB).toBe('odoo');
  expect(helper.backslashPairA).toBe('acumatica');
  expect(helper.backslashPairB).toBe('odoo');
  expect(helper.labels).toBe('Acumatica|Odoo|netsuite');

  /* -------------------------------- the end ------------------------- */
  expect(pageErrors).toEqual([]);
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
});
