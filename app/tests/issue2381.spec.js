// Proving spec for issue #2381 — a search box and arrow-key stepping
// in the Work queue (#/queue).
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first). Proves,
// signed in as an admin:
//   * typing in the search box narrows the drawn list, as each
//     character lands, to rows whose item, site or item description
//     contains the text (case-insensitively) together with the
//     decision chip and ERP filter already in force, with no list
//     re-read and the focus and caret left where typing put them;
//   * typing never moves the selection or the detail pane, even
//     when the selected row drops out of the list, and a search
//     with no match says so;
//   * the search text survives a tab switch and an ERP-filter
//     change and applies to the newly shown list;
//   * Up and Down on a list row step to the previous or next drawn
//     row and open it, keeping it in sight, while Up and Down in
//     the search box, or held with a modifier key, leave the
//     selection alone;
//   * a new search shows its list from the top, and a link that
//     names a row clears a search that hides the row, and only then;
//   * on a tab where the search matches nothing, the row opened is
//     one the chip and the ERP filter leave;
//   * the stepped row stays whole in sight, in the window and below
//     the list's header, in low and narrow windows too, and a held
//     key steps no faster than the browser draws.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2381 freeform"): a describe() block would join the titles
// with a "›" the contract nodeid does not carry.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// CodeAgent terminal-state hook: once this proof's own assertions
// pass, nothing on the page may still show a loading placeholder.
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

test.setTimeout(90000);

const DECIDED = {
  id: 'dec-bolt',
  item_code: 'BOLT-9',
  site_code: 'ATL',
  decision: 'accepted',
  action: 'raise_order',
  decided_by: 'planner1',
  decided_at: '2026-11-04T10:15:00Z',
  reason: null,
  snooze_until: null,
};

function driftRow(item, site, description, rank, decision) {
  return {
    item_code: item,
    site_code: site,
    item_description: description,
    as_of: '2026-11-04',
    category: 'drift',
    rank,
    current_reorder_point: 50,
    reorder_point_units: 60,
    money_at_stake: 1000 + rank,
    decision: decision || null,
    decision_lapsed: false,
    notes: [],
    arithmetic: 'ROP = 50 -> 60 units',
  };
}

function excessRow(item, site, description, rank, decision) {
  return {
    item_code: item,
    site_code: site,
    item_description: description,
    as_of: '2026-11-04',
    category: 'excess',
    rank,
    on_hand_units: 500,
    justified_units: 200,
    excess_units: 300,
    months_of_cover: 14.2,
    money_tied_up: 5000 + rank,
    decision: decision || null,
    decision_lapsed: false,
  };
}

const FILLERS = Array.from({ length: 15 }, (_, i) =>
  driftRow('FILLER-' + String(i + 1).padStart(2, '0'), 'ATL', 'Filler stock', 10 + i),
);

const DRIFT_ROWS = [
  driftRow('WIDGET-1', 'ATL', 'Blue widget', 1),
  driftRow('GADGET-2', 'ATL', 'Red gadget', 2),
  driftRow('WIDGET-3', 'DAL', 'Green widget spare', 3),
  ...FILLERS,
  driftRow('BOLT-9', 'ATL', 'Steel bolt', 20, DECIDED),
];

const EXCESS_ROWS = [
  excessRow('WIDGET-1', 'ATL', 'Blue widget excess', 1),
  excessRow('CABLE-5', 'SEA', 'Power cable', 2),
  excessRow(
    'WIDGET-3',
    'DAL',
    'Green widget',
    3,
    { ...DECIDED, id: 'dec-w3', item_code: 'WIDGET-3', site_code: 'DAL', action: 'reduce' },
  ),
];

const STOCKOUT_ROWS = [
  {
    item_code: 'WIDGET-1',
    site_code: 'ATL',
    item_description: 'Blue widget risk',
    as_of: '2026-11-04',
    category: 'at_risk',
    rank: 1,
    p_stockout: 0.67,
    money_at_risk: 2160.0,
    decision: null,
    decision_lapsed: false,
  },
];

const SOURCES_TWO = {
  sources: [
    { source_system: 'acumatica', item_sites: 4, last_synced_at: '2026-11-05T07:00:00Z' },
    { source_system: 'odoo', item_sites: 2, last_synced_at: '2026-11-05T07:30:00Z' },
  ],
  item_sites: [
    { item_code: 'WIDGET-1', site_code: 'ATL', source_system: 'acumatica' },
    { item_code: 'GADGET-2', site_code: 'ATL', source_system: 'acumatica' },
    { item_code: 'BOLT-9', site_code: 'ATL', source_system: 'acumatica' },
    { item_code: 'WIDGET-3', site_code: 'DAL', source_system: 'odoo' },
    { item_code: 'CABLE-5', site_code: 'SEA', source_system: 'odoo' },
  ],
};

async function mockQueueApi(page) {
  const ctrl = { listGets: [] };
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      ctrl.listGets.push(path);
      const rows =
        path === '/api/drift' ? DRIFT_ROWS : path === '/api/excess' ? EXCESS_ROWS : STOCKOUT_ROWS;
      return route.fulfill({ status: 200, json: rows });
    }
    if (path === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (path === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: SOURCES_TWO });
    }
    if (path.startsWith('/api/drift/decisions') || path.startsWith('/api/excess/decisions') || path.startsWith('/api/stockout/decisions')) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return { ctrl };
}

function searchBox(page) {
  return page.getByTestId('queue-search');
}

function rowLocator(page, item, site) {
  return page.locator('.q-row[data-item="' + item + '"][data-site="' + site + '"]');
}

async function visibleItems(page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.q-row')).map(
      (el) => el.getAttribute('data-item') + '@' + el.getAttribute('data-site'),
    ),
  );
}

async function expectVisibleItems(page, expected) {
  await expect.poll(() => visibleItems(page)).toEqual(expected);
}

// Tried again while a redraw is under way: a panel's late answer
// draws the rows anew.
async function expectInListBody(page, locator) {
  await expect(async () => {
    const rowBox = await locator.boundingBox();
    const bodyBox = await page.locator('.q-list-body').boundingBox();
    expect(rowBox).not.toBeNull();
    expect(bodyBox).not.toBeNull();
    expect(rowBox.y).toBeGreaterThanOrEqual(bodyBox.y - 1);
    expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(bodyBox.y + bodyBox.height + 1);
  }).toPass({ timeout: 5000 });
}

// The whole of the selected row is what the window shows at its
// place: nothing covers it and nothing cuts it off.
async function expectSelectedRowInSight(page, note) {
  const seen = await page.evaluate(() => {
    const row = document.querySelector('.q-list-body .q-row.is-selected');
    const box = row.getBoundingClientRect();
    return [box.top + 2, box.top + box.height / 2, box.bottom - 2].map((y) => {
      const hit = document.elementFromPoint(box.left + 40, y);
      return !!hit && row.contains(hit);
    });
  });
  expect(seen, note).toEqual([true, true, true]);
}

test('issue2381 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  const { ctrl } = await mockQueueApi(page);
  await bootAs(page, '/#/queue', 'admin');

  const search = searchBox(page);
  const detailTitle = page.locator('.q-detail-title');
  const erpFilter = page.getByTestId('queue-erp-filter');

  // The queue opens on To decide, with every undecided drift row
  // drawn and the first one selected.
  await expect(page.locator('.q-row')).toHaveCount(18);
  await expect(search).toBeVisible();
  await expect(search).toHaveValue('');
  await expect(detailTitle).toHaveText('WIDGET-1');
  await expect.poll(() => ctrl.listGets.length).toBe(3);

  // Typing narrows the list as characters land, without stealing
  // the focus or the caret, and without a re-read.
  await search.click();
  await page.keyboard.type('wid', { delay: 30 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('wid');
  const caret = await page.evaluate(() => {
    const el = document.activeElement;
    return { id: el.id, start: el.selectionStart, end: el.selectionEnd };
  });
  expect(caret).toEqual({ id: 'q-search', start: 3, end: 3 });
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'WIDGET-3@DAL']);
  await page.keyboard.type('get', { delay: 30 });
  await expect(search).toHaveValue('widget');
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'WIDGET-3@DAL']);
  expect(ctrl.listGets).toHaveLength(3);

  // A site matches, and a description matches — and in both cases
  // the selection and detail pane stay on WIDGET-1, the first of
  // which hides it entirely.
  await search.fill('dal');
  await expectVisibleItems(page, ['WIDGET-3@DAL']);
  await expect(detailTitle).toHaveText('WIDGET-1');
  await expect(page.locator('.q-row.is-selected')).toHaveCount(0);
  await search.fill('blue');
  await expectVisibleItems(page, ['WIDGET-1@ATL']);
  await expect(detailTitle).toHaveText('WIDGET-1');

  // The search composes with the decision chip: "steel" matches a
  // decided row only, so under To decide the screen says no row
  // matches, and under Decided the row appears.
  await search.fill('steel');
  await expect(page.locator('.q-row')).toHaveCount(0);
  const empty = page.getByTestId('queue-empty');
  await expect(empty).toBeVisible();
  await expect(empty).toContainText('No matching rows');
  await expect(empty).toContainText('steel');
  await page.locator('.q-chip[data-filter="decided"]').click();
  await expect(search).toHaveValue('steel');
  await expectVisibleItems(page, ['BOLT-9@ATL']);
  await page.locator('.q-chip[data-filter="open"]').click();
  await expect(page.locator('.q-row')).toHaveCount(0);
  await search.fill('');
  await expect(page.locator('.q-row')).toHaveCount(18);
  expect(ctrl.listGets).toHaveLength(3);

  // The search survives a tab switch and applies to the new tab.
  await search.fill('widget');
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'WIDGET-3@DAL']);
  await page.locator('.q-tab[data-kind="excess"]').click();
  await expect(search).toHaveValue('widget');
  await expectVisibleItems(page, ['WIDGET-1@ATL']);
  await expect(detailTitle).toHaveText('WIDGET-1');
  await search.fill('cable');
  await expectVisibleItems(page, ['CABLE-5@SEA']);
  await page.locator('.q-tab[data-kind="drift"]').click();
  await expect(search).toHaveValue('cable');
  await expect(page.locator('.q-row')).toHaveCount(0);
  await expect(empty).toContainText('No matching rows');
  await search.fill('');
  await expect(page.locator('.q-row')).toHaveCount(18);

  // The search survives an ERP-filter change and applies with it.
  await search.fill('widget');
  await expect(erpFilter).toBeVisible();
  await erpFilter.selectOption('odoo');
  await expect(search).toHaveValue('widget');
  await expectVisibleItems(page, ['WIDGET-3@DAL']);
  await erpFilter.selectOption('acumatica');
  await expectVisibleItems(page, ['WIDGET-1@ATL']);
  await erpFilter.selectOption('all');
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'WIDGET-3@DAL']);
  await search.fill('');

  // Arrow keys step rows from a focused row, opening each as a
  // click would, and stop at either end.
  await rowLocator(page, 'WIDGET-1', 'ATL').click();
  await expect(rowLocator(page, 'WIDGET-1', 'ATL')).toBeFocused();
  await expect(detailTitle).toHaveText('WIDGET-1');
  await page.keyboard.press('ArrowDown');
  await expect(detailTitle).toHaveText('GADGET-2');
  await expect(rowLocator(page, 'GADGET-2', 'ATL')).toBeFocused();
  await expect(rowLocator(page, 'GADGET-2', 'ATL')).toHaveClass(/is-selected/);
  await page.keyboard.press('ArrowDown');
  await expect(detailTitle).toHaveText('WIDGET-3');
  await page.keyboard.press('ArrowUp');
  await expect(detailTitle).toHaveText('GADGET-2');
  await rowLocator(page, 'WIDGET-1', 'ATL').click();
  await page.keyboard.press('ArrowUp');
  await expect(detailTitle).toHaveText('WIDGET-1');
  await rowLocator(page, 'FILLER-15', 'ATL').click();
  await expect(detailTitle).toHaveText('FILLER-15');
  await page.keyboard.press('ArrowDown');
  await expect(detailTitle).toHaveText('FILLER-15');
  await page.keyboard.press('ArrowUp');
  await expect(detailTitle).toHaveText('FILLER-14');
  await expectInListBody(page, rowLocator(page, 'FILLER-14', 'ATL'));
  expect(ctrl.listGets).toHaveLength(3);

  // In the search box, Up and Down keep their native behaviour
  // and never move the selection.
  await search.fill('widget');
  await expect(search).toBeFocused();
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'WIDGET-3@DAL']);
  await expect(detailTitle).toHaveText('FILLER-14');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await expect(search).toHaveValue('widget');
  await expect(detailTitle).toHaveText('FILLER-14');

  // With a search in force, arrows step among the drawn rows only.
  await rowLocator(page, 'WIDGET-1', 'ATL').click();
  await page.keyboard.press('ArrowDown');
  await expect(detailTitle).toHaveText('WIDGET-3');
  await page.keyboard.press('ArrowUp');
  await expect(detailTitle).toHaveText('WIDGET-1');
  await search.fill('');
  await expect(page.locator('.q-row')).toHaveCount(18);
  await expect(detailTitle).toHaveText('WIDGET-1');

  // A new search shows its list from the top, wherever the list
  // stood before. Each look finds the list and reads it in one step:
  // a panel's late answer draws it anew, and a list found before
  // that is no longer on the page.
  const listNow = (toItsEnd) =>
    page.evaluate((end) => {
      const el = document.querySelector('.q-list-body');
      if (end) el.scrollTop = el.scrollHeight;
      return { top: el.scrollTop, room: el.scrollHeight - el.clientHeight };
    }, toItsEnd);
  expect((await listNow(true)).top).toBeGreaterThan(0);
  await search.fill('filler');
  await expect(page.locator('.q-row')).toHaveCount(15);
  const newList = await listNow(false);
  expect(newList.room).toBeGreaterThan(0);
  expect(newList.top).toBe(0);

  // A link that names a row keeps a search that finds the row, and
  // clears one that hides it; the chip and the ERP filter stay.
  const chip = page.locator('.q-chip[data-filter="open"]');
  const follow = (item, site) =>
    page.evaluate(
      ([itemCode, siteCode]) => {
        window.location.hash = '#/queue?kind=drift&item=' + itemCode + '&site=' + siteCode;
      },
      [item, site],
    );
  await erpFilter.selectOption('acumatica');
  await search.fill('gad');
  await follow('GADGET-2', 'ATL');
  await expect(detailTitle).toHaveText('GADGET-2');
  await expect(search).toHaveValue('gad');
  await follow('WIDGET-1', 'ATL');
  await expect(detailTitle).toHaveText('WIDGET-1');
  await expect(search).toHaveValue('');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await expect(erpFilter).toHaveValue('acumatica');
  await expectVisibleItems(page, ['WIDGET-1@ATL', 'GADGET-2@ATL']);
  await expect(rowLocator(page, 'WIDGET-1', 'ATL')).toHaveClass(/is-selected/);

  // On a tab where the search matches nothing, the row opened is the
  // first one the ERP filter leaves, not the tab's first row.
  await search.fill('gadget');
  await erpFilter.selectOption('odoo');
  await page.locator('.q-tab[data-kind="excess"]').click();
  await expect(empty).toContainText('No matching rows');
  await expect(detailTitle).toHaveText('CABLE-5');
  await page.locator('.q-tab[data-kind="drift"]').click();
  await erpFilter.selectOption('all');
  await search.fill('');
  await expect(page.locator('.q-row')).toHaveCount(18);

  // The repeats of a held key that come before a step is drawn are
  // dropped; the next one after it steps again.
  await rowLocator(page, 'WIDGET-1', 'ATL').click();
  const repeats = (count) =>
    page.evaluate((times) => {
      for (let n = 0; n < times; n += 1) {
        document.activeElement.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'ArrowDown',
            repeat: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    }, count);
  await repeats(5);
  await expect(detailTitle).toHaveText('GADGET-2');
  await page.waitForTimeout(100);
  await repeats(1);
  await expect(detailTitle).toHaveText('WIDGET-3');

  // The stepped row stays in sight: a low laptop window, and windows
  // where the panes stack and the page itself scrolls, opened there.
  for (const [width, height] of [[1093, 500], [900, 700], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await page.goto('about:blank');
    await page.goto('/#/queue');
    await expect(page.locator('.q-row')).toHaveCount(18);
    // On a phone the search box has a line of the bar to itself.
    if (width === 390) {
      expect((await search.boundingBox()).width).toBeGreaterThan(300);
    }
    await rowLocator(page, 'WIDGET-1', 'ATL').click();
    for (let step = 1; step <= 6; step += 1) {
      await page.keyboard.press('ArrowDown');
      await expectSelectedRowInSight(page, width + 'x' + height + ', ' + step + ' down');
    }
    for (let step = 1; step <= 6; step += 1) {
      await page.keyboard.press('ArrowUp');
      await expectSelectedRowInSight(page, width + 'x' + height + ', ' + step + ' up');
    }
    await expect(detailTitle).toHaveText('WIDGET-1');
    expect(
      await page.evaluate(
        () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
      ),
    ).toBe(true);
  }

  // With a modifier key held, Up and Down are not the list's.
  for (const modifier of ['Alt', 'Control', 'Shift']) {
    await page.keyboard.press(modifier + '+ArrowDown');
  }
  await expect(detailTitle).toHaveText('WIDGET-1');
  expect(pageErrors).toEqual([]);
});
