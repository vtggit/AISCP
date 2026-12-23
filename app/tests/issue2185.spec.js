// Proving spec for AIERP issue #2185 — the Exceptions view's card
// layout at 1000px and below. At that width the table is a stack of
// cards: each row a three-column grid of the severity and signal,
// the codes, the detail, the date and status, then the Open link
// and the actions, with the column heads clipped to a pixel but
// still in the page, and every link and button at least 44px high.
// Above 1000px the table stands as before, one row to a line with
// its heads in sight.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/exceptions answers four rows (a 36-character
// code with an answered signal, a row without codes and without a
// link, an acknowledged and snoozed row with a long name, and a
// detail holding HTML), GET /api/erp-sources names two ERPs, and
// the PUT /api/exceptions/ack the Acknowledge button already sends
// is recorded. Every measurement is taken in one page.evaluate
// call and repeated with expect.poll, because a later answer may
// draw the screen again; a snapshot returns null for anything not
// on the screen yet, since an error thrown inside it would end
// the repeating.
//
// The pass signs in as an admin through bootAs from
// app/tests/session.js, then as a non-admin (role 'user') after a
// full reload, where the admin-only controls are absent while the
// page still renders.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2185 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

const LONG_CODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const HTML_DETAIL = '<b>stockout</b> & <script>alert(1)</script>';

const ROWS = [
  {
    kind: 'buffer_stocked_out',
    severity: 'high',
    key: 'buffer_stocked_out:' + LONG_CODE + '/WHOLESALE',
    item_code: LONG_CODE,
    site_code: 'WHOLESALE',
    title: 'Buffer stocked out',
    detail: 'on hand 0 (0% of top of red)',
    view: '#/buffers',
    detected_on: '2026-12-18',
    acknowledged: false,
    acknowledged_by_name: null,
    snooze_until: null,
    new: true,
    proposal: {
      reason: 'Reorder raised to cover the buffer',
      recorded_at: '2026-12-18T09:30',
      recorded_by_name: 'Sam Planner',
    },
  },
  {
    kind: 'forecast_bias',
    severity: 'medium',
    key: 'forecast_bias:NO-CODES',
    item_code: null,
    site_code: null,
    title: 'Forecast bias',
    detail: 'bias 12% over the window',
    view: null,
    detected_on: '2026-12-19',
    acknowledged: false,
    acknowledged_by_name: null,
    snooze_until: null,
    new: false,
  },
  {
    kind: 'stockout_likely',
    severity: 'high',
    key: 'stockout_likely:LONG-NAME-ITEM/MAIN',
    item_code: 'LONG-NAME-ITEM',
    site_code: 'MAIN',
    title: 'Stockout likely',
    detail: 'projected stockout 2026-12-24, 82% chance',
    view: '#/queue?kind=stockout',
    detected_on: '2026-12-20',
    acknowledged: true,
    acknowledged_by_name: 'Alexandra Konstantinopolous-Vandenberg',
    snooze_until: '2026-12-27',
    new: false,
  },
  {
    kind: 'erp_push_failed',
    severity: 'medium',
    key: 'erp_push_failed:HTML-1/WH-1',
    item_code: 'HTML-1',
    site_code: 'WH-1',
    title: 'ERP push failed',
    detail: HTML_DETAIL,
    view: '#/queue',
    detected_on: '2026-12-21',
    acknowledged: false,
    acknowledged_by_name: null,
    snooze_until: null,
    new: false,
  },
];

const SOURCES = {
  sources: [
    { source_system: 'acumatica', item_sites: 1, last_synced_at: '2026-12-18T07:00:00Z' },
    { source_system: 'odoo', item_sites: 1, last_synced_at: '2026-12-18T07:30:00Z' },
  ],
  item_sites: [
    { item_code: LONG_CODE, site_code: 'WHOLESALE', source_system: 'acumatica' },
    { item_code: 'LONG-NAME-ITEM', site_code: 'MAIN', source_system: 'odoo' },
  ],
};

const EXPECTED_HEADERS = [
  'Severity',
  'Signal',
  'Item and Site',
  'Detail',
  'Detected',
  'Status',
  'Open',
  'Actions',
];

// One evaluate that finds and measures everything the card check
// needs. Anything not on the screen yet returns null, so the
// expect.poll repetition keeps going instead of dying on a throw.
const CARD_SNAPSHOT = () => {
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const css = (el, prop, pseudo) => getComputedStyle(el, pseudo || null).getPropertyValue(prop);
  const root = document.querySelector('#exceptions-root');
  const table = root ? root.querySelector('.ex-table') : null;
  const thead = table ? table.querySelector('thead') : null;
  const tbody = table ? table.querySelector('tbody') : null;
  const scroll = root ? root.querySelector('.ex-scroll') : null;
  if (!root || !table || !thead || !tbody || !scroll) return null;
  const rows = Array.from(tbody.querySelectorAll('tr'));
  if (rows.length !== 4) return null;
  const classes = ['ex-sev', 'ex-signal', 'ex-pair', 'ex-detail', 'ex-detected', 'ex-status', 'ex-open', 'ex-actions'];
  const rowData = [];
  for (const row of rows) {
    const cells = {};
    for (const cls of classes) {
      const el = row.querySelector('td.' + cls);
      if (!el) continue;
      cells[cls] = {
        rect: rectOf(el),
        display: css(el, 'display'),
        padding: css(el, 'padding'),
        fontWeight: css(el, 'font-weight'),
        fontSize: css(el, 'font-size'),
        color: css(el, 'color'),
        overflowWrap: css(el, 'overflow-wrap'),
        text: (el.textContent || '').trim(),
      };
    }
    if (!cells['ex-sev'] || !cells['ex-signal'] || !cells['ex-pair'] || !cells['ex-detail'] ||
        !cells['ex-detected'] || !cells['ex-status'] || !cells['ex-open'] || !cells['ex-actions']) {
      return null;
    }
    const leafRects = [];
    Array.from(row.querySelectorAll('*')).forEach((el) => {
      for (const child of el.childNodes) {
        if (child.nodeType === 3 && (child.textContent || '').trim()) {
          leafRects.push(rectOf(el));
          break;
        }
      }
    });
    const proposal = row.querySelector('td.ex-detail .ex-proposal');
    rowData.push({
      rect: rectOf(row),
      display: css(row, 'display'),
      gridTemplateColumns: css(row, 'grid-template-columns'),
      rowGap: css(row, 'row-gap'),
      columnGap: css(row, 'column-gap'),
      padding: css(row, 'padding'),
      cells,
      leafRects,
      detectedBefore: css(row.querySelector('td.ex-detected'), 'content', '::before'),
      proposalText: proposal ? (proposal.textContent || '').trim() : null,
      htmlElementCount: Array.from(row.querySelectorAll('td.ex-detail b, td.ex-detail script')).length,
      controls: Array.from(row.querySelectorAll('a.ex-open-link, button.ex-action')).map((el) => ({
        rect: rectOf(el),
        minHeight: css(el, 'min-height'),
      })),
    });
  }
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    table: { display: css(table, 'display'), minWidth: css(table, 'min-width'), rect: rectOf(table) },
    tbody: { display: css(tbody, 'display'), minWidth: css(tbody, 'min-width') },
    thead: {
      rect: rectOf(thead),
      overflow: css(thead, 'overflow'),
      clip: css(thead, 'clip'),
      clipPath: css(thead, 'clip-path'),
    },
    headers: Array.from(thead.querySelectorAll('th')).map((th) => (th.textContent || '').trim()),
    scroll: { scrollWidth: scroll.scrollWidth, clientWidth: scroll.clientWidth },
    doc: {
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
    },
    rows: rowData,
  };
};

const near = (a, b, tol) => Math.abs(a - b) <= (tol === undefined ? 2 : tol);
const visible = (cell) => cell.rect.width > 0 && cell.rect.height > 0;

function cardGoal(snap, width, requireLongBreak) {
  if (!snap || snap.viewport.width !== width) return false;
  if (snap.table.display !== 'block' || snap.table.minWidth !== '0px') return false;
  if (snap.tbody.display !== 'block' || snap.tbody.minWidth !== '0px') return false;
  if (snap.thead.rect.width > 1.5 || snap.thead.rect.height > 1.5) return false;
  if (snap.thead.overflow !== 'hidden') return false;
  if (!snap.thead.clip.includes('rect') && !snap.thead.clipPath.includes('inset')) return false;
  if (JSON.stringify(snap.headers) !== JSON.stringify(EXPECTED_HEADERS)) return false;
  if (snap.doc.scrollWidth > width + 1 || snap.doc.bodyScrollWidth > width + 1) return false;
  if (snap.scroll.scrollWidth > snap.scroll.clientWidth + 1) return false;
  if (snap.table.rect.left < -1 || snap.table.rect.right > width + 1) return false;
  if (snap.rows.length !== 4) return false;
  for (let i = 0; i < snap.rows.length; i += 1) {
    const row = snap.rows[i];
    const c = row.cells;
    if (row.display !== 'grid') return false;
    const tracks = row.gridTemplateColumns.split(/\s+/).map((track) => parseFloat(track));
    if (tracks.length !== 3 || !tracks.every((track) => Number.isFinite(track) && track >= 0)) return false;
    // The computed template reports the resolved track sizes, not
    // the template text, so assert its fingerprint: `auto auto
    // minmax(0, 1fr)` gives a first track as wide as the column-1
    // cells, a second track of nothing — signal and status span
    // columns 2 to the end, so no cell occupies column 2 alone —
    // and a third track taking the rest of the row's content box,
    // as wide as the actions cell alone in column 3.
    // How wide the third track is next to the first depends on the font
    // the page is drawn in, so the two are not compared.
    if (!(tracks[0] > 0) || tracks[1] > 0.5) return false;
    if (!near(tracks[0], c['ex-sev'].rect.width, 1) || !near(tracks[0], c['ex-detected'].rect.width, 1)) return false;
    if (visible(c['ex-open']) && !near(tracks[0], c['ex-open'].rect.width, 1)) return false;
    if (visible(c['ex-actions']) && !near(tracks[2], c['ex-actions'].rect.width, 1)) return false;
    if (!near(tracks[0] + tracks[1] + tracks[2] + 16, row.rect.width - 24, 1)) return false;
    if (row.rowGap !== '4px' || row.columnGap !== '8px') return false;
    if (!row.padding.includes('12px')) return false;
    for (const cls of Object.keys(c)) {
      if (!c[cls].padding.includes('0px')) return false;
    }
    // No text closer than 8px to the sides of its card.
    for (const cls of Object.keys(c)) {
      if (!visible(c[cls])) continue;
      if (c[cls].rect.left < row.rect.left + 8 - 1) return false;
      if (c[cls].rect.right > row.rect.right - 8 + 1) return false;
    }
    for (const leaf of row.leafRects) {
      if (leaf.left < row.rect.left + 8 - 1) return false;
      if (leaf.right > row.rect.right - 8 + 1) return false;
    }
    // The lines: severity with signal, codes, detail, date with
    // status, then Open with the actions at the right.
    if (!near(c['ex-sev'].rect.top, c['ex-signal'].rect.top)) return false;
    if (c['ex-sev'].fontWeight !== '600' || c['ex-signal'].fontWeight !== '600') return false;
    if (c['ex-pair'].rect.top <= c['ex-sev'].rect.top || c['ex-pair'].rect.top < c['ex-sev'].rect.bottom - 1) return false;
    if (c['ex-pair'].overflowWrap !== 'anywhere') return false;
    if (c['ex-detail'].rect.top <= c['ex-pair'].rect.top || c['ex-detail'].rect.top < c['ex-pair'].rect.bottom - 1) return false;
    if (!near(c['ex-detected'].rect.top, c['ex-status'].rect.top)) return false;
    if (c['ex-detected'].rect.top < c['ex-detail'].rect.bottom - 1) return false;
    if (c['ex-status'].fontSize !== '12px' || c['ex-status'].color !== 'rgb(74, 88, 101)') return false;
    if (row.detectedBefore !== '"Detected "') return false;
    // Left to right on each paired line: severity before signal,
    // date before status, and Open before the actions. Each cell
    // after the first starts one column gap after the cell before
    // it, the first starts at the card's padding, and the span
    // ends at the card's padding on the right.
    if (!(c['ex-sev'].rect.left < c['ex-signal'].rect.left)) return false;
    if (!near(c['ex-sev'].rect.right, c['ex-signal'].rect.left - 8, 1)) return false;
    if (!near(c['ex-sev'].rect.left, row.rect.left + 12, 1)) return false;
    if (!near(c['ex-signal'].rect.right, row.rect.right - 12, 1)) return false;
    if (!(c['ex-detected'].rect.left < c['ex-status'].rect.left)) return false;
    if (!near(c['ex-detected'].rect.right, c['ex-status'].rect.left - 8, 1)) return false;
    if (!near(c['ex-detected'].rect.left, row.rect.left + 12, 1)) return false;
    if (!near(c['ex-status'].rect.right, row.rect.right - 12, 1)) return false;
    if (!near(c['ex-pair'].rect.left, row.rect.left + 12, 1) || !near(c['ex-pair'].rect.right, row.rect.right - 12, 1)) return false;
    if (!near(c['ex-detail'].rect.left, row.rect.left + 12, 1) || !near(c['ex-detail'].rect.right, row.rect.right - 12, 1)) return false;
    if (visible(c['ex-open']) && !near(c['ex-open'].rect.left, row.rect.left + 12, 1)) return false;
    if (visible(c['ex-actions']) && !near(c['ex-actions'].rect.left, row.rect.left + 12 + tracks[0] + 8 + tracks[1] + 8, 1)) return false;
    if (visible(c['ex-open']) && visible(c['ex-actions'])) {
      if (!near(c['ex-open'].rect.top, c['ex-actions'].rect.top)) return false;
      if (c['ex-open'].rect.top < c['ex-status'].rect.bottom - 1) return false;
      if (!(c['ex-open'].rect.left < c['ex-actions'].rect.left && c['ex-open'].rect.right < c['ex-actions'].rect.left)) return false;
      if (!near(c['ex-actions'].rect.left - c['ex-open'].rect.right, tracks[1] + 16, 1)) return false;
    }
    if (visible(c['ex-actions']) && !near(c['ex-actions'].rect.right, row.rect.right - 12)) return false;
    if (row.controls.length === 0) return false;
    for (const control of row.controls) {
      if (control.minHeight !== '44px' || control.rect.height < 43.99) return false;
    }
    if (i === 0) {
      if (!row.proposalText || !row.proposalText.includes('Answered by: Reorder raised')) return false;
      if (!c['ex-pair'].text.includes(LONG_CODE)) return false;
      if (requireLongBreak && c['ex-pair'].rect.height <= 18) return false;
    }
    if (i === 1) {
      if (c['ex-open'].display !== 'none' || visible(c['ex-open'])) return false;
      if (c['ex-pair'].text !== '\u2014') return false;
    }
    if (i === 2) {
      if (!c['ex-status'].text.includes('Acknowledged by Alexandra Konstantinopolous-Vandenberg')) return false;
      if (!c['ex-status'].text.includes('snoozed until 2026-12-27')) return false;
    }
    if (i === 3) {
      if (!c['ex-detail'].text.includes(HTML_DETAIL)) return false;
      if (row.htmlElementCount !== 0) return false;
    }
  }
  return true;
}

const WIDE_SNAPSHOT = () => {
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const css = (el, prop) => getComputedStyle(el).getPropertyValue(prop);
  const root = document.querySelector('#exceptions-root');
  const table = root ? root.querySelector('.ex-table') : null;
  const thead = table ? table.querySelector('thead') : null;
  const tbody = table ? table.querySelector('tbody') : null;
  if (!root || !table || !thead || !tbody) return null;
  const rows = Array.from(tbody.querySelectorAll('tr'));
  if (rows.length !== 4) return null;
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    tableDisplay: css(table, 'display'),
    theadHeight: rectOf(thead).height,
    headers: Array.from(thead.querySelectorAll('th')).map((th) => ({
      text: (th.textContent || '').trim(),
      rect: rectOf(th),
    })),
    docScrollWidth: document.documentElement.scrollWidth,
    rows: rows.map((row) => ({
      display: css(row, 'display'),
      cells: Array.from(row.querySelectorAll('td')).map((td) => rectOf(td)),
    })),
  };
};

function wideGoal(snap, width) {
  if (!snap || snap.viewport.width !== width) return false;
  if (snap.tableDisplay !== 'table') return false;
  if (snap.theadHeight < 20) return false;
  if (snap.docScrollWidth > width + 1) return false;
  if (JSON.stringify(snap.headers.map((h) => h.text)) !== JSON.stringify(EXPECTED_HEADERS)) return false;
  for (const head of snap.headers) {
    if (head.rect.height < 20 || head.rect.width < 20) return false;
  }
  if (snap.rows.length !== 4) return false;
  for (const row of snap.rows) {
    if (row.display !== 'table-row' || row.cells.length !== 8) return false;
    const tops = row.cells.map((cell) => cell.top);
    if (Math.max.apply(null, tops) - Math.min.apply(null, tops) > 2) return false;
    for (const cell of row.cells) {
      if (cell.width <= 0 || cell.height <= 0) return false;
    }
  }
  return true;
}

const VIEWER_SNAPSHOT = () => {
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  };
  const css = (el, prop) => getComputedStyle(el).getPropertyValue(prop);
  const root = document.querySelector('#exceptions-root');
  const table = root ? root.querySelector('.ex-table') : null;
  const thead = table ? table.querySelector('thead') : null;
  const tbody = table ? table.querySelector('tbody') : null;
  if (!root || !table || !thead || !tbody) return null;
  const rows = Array.from(tbody.querySelectorAll('tr'));
  if (rows.length !== 4) return null;
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    tableDisplay: css(table, 'display'),
    theadRect: rectOf(thead),
    headers: Array.from(thead.querySelectorAll('th')).map((th) => (th.textContent || '').trim()),
    actionCells: tbody.querySelectorAll('td.ex-actions').length,
    actionButtons: root.querySelectorAll(
      '[data-testid="exceptions-ack"], [data-testid="exceptions-snooze"], [data-testid="exceptions-clear"]',
    ).length,
    rowHeights: rows.map((row) => rectOf(row).height),
    openLinkHeights: Array.from(root.querySelectorAll('a.ex-open-link')).map((link) => rectOf(link).height),
  };
};

function viewerGoal(snap) {
  if (!snap || snap.viewport.width !== 390) return false;
  if (snap.tableDisplay !== 'block') return false;
  if (snap.theadRect.width > 1.5 || snap.theadRect.height > 1.5) return false;
  if (JSON.stringify(snap.headers) !== JSON.stringify(EXPECTED_HEADERS.slice(0, 7))) return false;
  if (snap.actionCells !== 0 || snap.actionButtons !== 0) return false;
  if (snap.openLinkHeights.length !== 3) return false;
  // The row without a link has no last line at all: it takes no
  // height for it, unlike the rows whose last line holds a link.
  if (snap.rowHeights.length !== 4) return false;
  const others = [snap.rowHeights[0], snap.rowHeights[2], snap.rowHeights[3]];
  if (!(snap.rowHeights[1] <= Math.min.apply(null, others) - 40)) return false;
  return snap.openLinkHeights.every((height) => height >= 43.99);
}

test('issue2185 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  expect(LONG_CODE).toHaveLength(36);

  const ctrl = { ackRequests: [] };

  // Every /api/* call through one handler, registered before
  // bootAs: the two auth routes bootAs adds answer the sign-in
  // before it. The Acknowledge PUT is recorded exactly as sent.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          counts: { high: 2, medium: 2, acknowledged: 1, new: 1 },
          rows: JSON.parse(JSON.stringify(ROWS)),
          sources_failed: [],
        },
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/erp-sources') {
      return route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(SOURCES)) });
    }
    if (request.method() === 'PUT' && url.pathname === '/api/exceptions/ack') {
      let body = null;
      try {
        body = JSON.parse(request.postData() || 'null');
      } catch (error) {
        body = null;
      }
      ctrl.ackRequests.push({ method: request.method(), path: url.pathname, body });
      return route.fulfill({ status: 200, json: {} });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await bootAs(page, '/#/exceptions', 'admin');

  // The cards, at each narrow width: the lines, the side clearance,
  // the targets, the date's word and the clipped heads, measured
  // in one evaluate and repeated until they hold.
  const narrowViewports = [
    { width: 390, height: 844 },
    { width: 320, height: 700 },
    { width: 768, height: 1024 },
    { width: 1000, height: 800 },
  ];
  for (const viewport of narrowViewports) {
    await page.setViewportSize(viewport);
    let snap = null;
    await expect.poll(async () => {
      snap = await page.evaluate(CARD_SNAPSHOT);
      return cardGoal(snap, viewport.width, viewport.width === 320);
    }, { timeout: 15000 }).toBe(true);
    await expect.poll(() => page.getByRole('columnheader').count()).toBe(8);
  }

  // Acknowledge on a card still sends the key of its row, in the
  // field the handler already uses and no other.
  await page.setViewportSize({ width: 390, height: 844 });
  let cardSnap = null;
  await expect.poll(async () => {
    cardSnap = await page.evaluate(CARD_SNAPSHOT);
    return cardGoal(cardSnap, 390, false);
  }, { timeout: 15000 }).toBe(true);
  const ackBefore = ctrl.ackRequests.length;
  await page
    .locator('[data-testid="exceptions-row"]')
    .first()
    .locator('[data-testid="exceptions-ack"]')
    .click();
  await expect.poll(() => ctrl.ackRequests.length).toBe(ackBefore + 1);
  const ack = ctrl.ackRequests[ackBefore];
  expect(ack.method).toBe('PUT');
  expect(ack.path).toBe('/api/exceptions/ack');
  expect(ack.body).toEqual({ key: ROWS[0].key });
  await expect(page.locator('[data-testid="exceptions-row"]')).toHaveCount(4);

  // Above 1000px, each row is one line of a table with its heads
  // in sight, as before.
  for (const viewport of [
    { width: 1001, height: 800 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    let snap = null;
    await expect.poll(async () => {
      snap = await page.evaluate(WIDE_SNAPSHOT);
      return wideGoal(snap, viewport.width);
    }, { timeout: 15000 }).toBe(true);
  }

  // Non-admin: the admin-only controls are absent while the page
  // still renders its cards.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/exceptions', 'user');
  let viewerSnap = null;
  await expect.poll(async () => {
    viewerSnap = await page.evaluate(VIEWER_SNAPSHOT);
    return viewerGoal(viewerSnap);
  }, { timeout: 15000 }).toBe(true);
  await expect(page.locator('[data-testid="exceptions-row"]')).toHaveCount(4);
  await expect(page.locator('[data-testid="exceptions-ack"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-snooze"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-clear"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="exceptions-admin-note"]')).toHaveText(
    'Only an admin can acknowledge exceptions.',
  );
  expect(pageErrors).toEqual([]);
});
