// Proving spec for AIERP issue #2318 — figure columns sit at the
// right of their tables. The figure heads carry a numeric head
// class (op-th-num, ex-th-num, wb-th-num) and the cells under them
// compute text-align: right, with the figure itself in the
// --font-figures font; the text heads and cells stay at the left.
// The notes under a plan quantity move with the quantity.
//
// Every /api/* call is mocked with one page.route handler,
// registered before bootAs's auth routes, and sign-in goes through
// bootAs in app/tests/session.js. The pass runs on a fresh page at
// 1440x900 per segment: the Order plan as an admin (two supplier
// blocks, one short of its minimum, two top-ups, and two transfer
// suggestions opened with their button), Expedite as an admin
// (three lines), and Push to ERP as an admin (three preview rows,
// two history rows). The viewer pass runs Push to ERP as a
// non-admin on a fresh page: the same tables render with the same
// alignments, but the admin-only Push control is absent.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(120000);

function planLine(itemCode, siteCode, extra) {
  return Object.assign(
    {
      item_code: itemCode,
      site_code: siteCode,
      due_in_days: 3,
      order_by: '2026-11-10',
      arrives_on: '2026-11-15',
      quantity: 10,
      adjustments: [],
      short_of_need: false,
      unit_cost: 10,
      value: 100,
      arithmetic: 'raw 10',
      supplier_code: null,
      source_system: null,
    },
    extra || {},
  );
}

function supplyPlan() {
  return {
    as_of: '2026-11-08',
    horizon_days: 7,
    line_count: 2,
    total_value: 2200,
    suppliers: [
      {
        supplier_code: 'S-A',
        source_system: 'acumatica',
        vendor_code: 'V-A',
        name: 'Alpha Fasteners',
        line_count: 1,
        total_value: '1800.00',
        minimum: '2500.00',
        shortfall: '700.00',
        lines: [
          planLine('X', '159', {
            due_in_days: 10,
            quantity: 180,
            value: '1800.00',
            adjustments: ['raised_to_minimum'],
            supplier_code: 'S-A',
            source_system: 'acumatica',
          }),
        ],
      },
      {
        supplier_code: 'S-B',
        source_system: 'odoo',
        vendor_code: 'V-B',
        name: 'Beta Components',
        line_count: 1,
        total_value: '400.00',
        minimum: '100.00',
        shortfall: '0.00',
        lines: [
          planLine('C1', 'WHOLESALE', {
            quantity: 40,
            value: '400.00',
            supplier_code: 'S-B',
            source_system: 'odoo',
          }),
        ],
      },
    ],
  };
}

function topUpsAnswer() {
  return {
    as_of: '2026-11-08',
    lookahead_days: 30,
    suppliers: [
      {
        supplier_code: 'S-A',
        source_system: 'acumatica',
        reaches_minimum: true,
        top_ups: [
          {
            item_code: 'X',
            site_code: '159',
            due_in_days: 10,
            order_by: '2026-10-10',
            quantity: 4,
            value: '400.00',
            holding_cost: '2.74',
          },
          {
            item_code: 'Z',
            site_code: '159',
            due_in_days: 20,
            order_by: '2026-10-20',
            quantity: 9,
            value: '450.00',
            holding_cost: '6.16',
          },
        ],
      },
    ],
  };
}

function transfersAnswer() {
  return {
    as_of: '2026-11-08',
    suggestion_count: 2,
    total_value: '65714.45',
    suggestions: [
      {
        item_code: 'ITEM-T',
        source_system: 'acumatica',
        from_site: '154',
        to_site: '159',
        quantity: 10,
        value: '65714.45',
        arithmetic: 'site 159 needs 280; site 154 holds 10; move 10',
      },
      {
        item_code: 'ITEM-U',
        source_system: 'odoo',
        from_site: 'W2',
        to_site: 'W7',
        quantity: 40,
        value: null,
        arithmetic: 'site W7 needs 90; site W2 holds 40; move 40',
      },
    ],
  };
}

function expediteLine(orderNbr, lineNbr, itemCode, siteCode, supplier, openUnits, openValue, daysLate) {
  return {
    order_type: 'PO',
    order_nbr: orderNbr,
    line_nbr: lineNbr,
    item_code: itemCode,
    item_description: itemCode + ' description',
    site_code: siteCode,
    supplier_code: supplier,
    supplier_name: supplier,
    vendor_code: 'V-1',
    promised_on: '2026-11-07',
    expected_on: '2026-11-07',
    promise_is_default: false,
    open_units: openUnits,
    open_value: openValue,
    days_late: daysLate,
    on_hand_units: 20,
    d: 8,
    days_of_cover: 2.5,
    projected_stockout_on: '2026-11-10',
    reasons: ['late'],
    supplier_on_time_rate: 0.72,
  };
}

function expediteAnswer() {
  return {
    as_of: '2026-11-08',
    stale_excluded: 0,
    lines: [
      expediteLine('PO004101', '1', 'GASKET01', 'WHOLESALE', 'S-HIGH', 250, 1250, 1),
      expediteLine('PO004102', '2', 'BEARING02', 'RETAIL', 'S-LOW', 1200, 900, null),
      expediteLine('PO004103', '3', 'SPROCKET03', 'WHOLESALE', 'S-LOW', 60, 450, 4),
    ],
  };
}

function previewRow(itemCode, siteCode, moneyAtStake) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    decision_id: 'dec-' + itemCode,
    decided_at: '2026-11-01T08:00:00Z',
    money_at_stake: moneyAtStake,
    source_system: 'acumatica',
    current_reorder_point: 10,
    current_max_qty: 30,
    proposed_reorder_point: 14,
    proposed_max_qty: 34,
    basis: 'decision',
    writable: true,
    blocked_reason: null,
  };
}

function previewAnswer() {
  const rows = [
    previewRow('ITEM-A', 'WHOLESALE', 1200),
    previewRow('ITEM-B', 'RETAIL', 900),
    previewRow('ITEM-C', 'MAIN', 450),
  ];
  return { rows, count: rows.length, writable_count: rows.length };
}

function historyAnswer() {
  return [
    {
      id: 'wb-1',
      item_code: 'OLD-A',
      site_code: 'WHOLESALE',
      source_system: 'acumatica',
      decision_id: 'dec-old-a',
      before_reorder_point: 12,
      before_max_qty: 40,
      after_reorder_point: 16,
      after_max_qty: 44,
      requested_reorder_point: null,
      requested_max_qty: null,
      outcome: 'written',
      error: null,
      written_by: 'u1',
      written_by_name: 'Admin User',
      written_at: '2026-11-02T14:30:00Z',
    },
    {
      id: 'wb-2',
      item_code: 'OLD-B',
      site_code: 'RETAIL',
      source_system: 'odoo',
      decision_id: 'dec-old-b',
      before_reorder_point: 8,
      before_max_qty: 24,
      after_reorder_point: null,
      after_max_qty: null,
      requested_reorder_point: 10,
      requested_max_qty: 28,
      outcome: 'failed',
      error: 'writer_error',
      written_by: 'u1',
      written_by_name: 'Admin User',
      written_at: '2026-11-01T09:15:00Z',
    },
  ];
}

const SUMMARY = {
  total: {
    accepted: { money: 0, count: 0 },
    applied: { money: 0, count: 0 },
    outstanding: { money: 0, count: 0 },
  },
  drift: {},
  excess: {},
  stockout: {},
};

const RELEASES_EMPTY = {
  as_of: '2026-11-08',
  orders: [],
  counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
};

async function mockApi(page) {
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (json) => route.fulfill({ status: 200, json });
    if (path === '/api/supply-plan') return ok(supplyPlan());
    if (path === '/api/supply-plan/top-ups') return ok(topUpsAnswer());
    if (path === '/api/supply-plan/transfers') return ok(transfersAnswer());
    if (path === '/api/supplier-risk') return ok({ as_of: '2026-11-08', suppliers: [] });
    if (path === '/api/expedite') return ok(expediteAnswer());
    if (path === '/api/parameter-writeback/preview') return ok(previewAnswer());
    if (path === '/api/parameter-writeback/history') return ok(historyAnswer());
    if (path === '/api/parameter-writeback/record') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (path === '/api/aggregate/releases') return ok(RELEASES_EMPTY);
    if (path === '/api/decisions/summary') return ok(SUMMARY);
    if (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout') {
      return ok([]);
    }
    if (path === '/api/feed/status') {
      return ok({ synced_at: null, data_through: null });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

// The computed-style audit of one table: for each figure head, its
// alignment and class and, for every row, the cell's alignment and
// the figure holder's font family; for each text head, its
// alignment and every cell's alignment. The figures font is read
// from the --font-figures token itself, so the check compares the
// holder against the token rather than a hard-coded stack.
async function tableAudit(page, testId, figureHeads, textHeads, tableIndex) {
  return page.evaluate(
    ({ testId, figureHeads, textHeads, tableIndex }) => {
      const tables = document.querySelectorAll('[data-testid="' + testId + '"]');
      const table = tables[tableIndex] || null;
      if (!table) return { missing: true };
      const token = getComputedStyle(document.documentElement)
        .getPropertyValue('--font-figures')
        .trim();
      const firstFamily = (value) =>
        (value || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      const heads = Array.from(table.querySelectorAll('thead th'));
      const rows = Array.from(table.querySelectorAll('tbody tr'));
      const indexOf = (name) =>
        heads.findIndex((head) => head.textContent.trim() === name);
      const figures = figureHeads.map((spec) => {
        const idx = indexOf(spec.head);
        const head = idx >= 0 ? heads[idx] : null;
        return {
          head: spec.head,
          idx,
          headAlign: head ? getComputedStyle(head).textAlign : null,
          headClass: head ? head.getAttribute('class') || '' : null,
          cells: rows.map((row) => {
            const cell = idx >= 0 ? row.children[idx] : null;
            if (!cell) return null;
            const holder = spec.figure ? cell.querySelector(spec.figure) : cell;
            return {
              align: getComputedStyle(cell).textAlign,
              holderFont: holder ? getComputedStyle(holder).fontFamily : null,
            };
          }),
        };
      });
      const texts = textHeads.map((name) => {
        const idx = indexOf(name);
        const head = idx >= 0 ? heads[idx] : null;
        return {
          head: name,
          idx,
          headAlign: head ? getComputedStyle(head).textAlign : null,
          cellAligns: rows.map((row) =>
            idx >= 0 && row.children[idx]
              ? getComputedStyle(row.children[idx]).textAlign
              : null,
          ),
        };
      });
      return { token, tokenFirst: firstFamily(token), rowCount: rows.length, figures, texts };
    },
    { testId, figureHeads, textHeads, tableIndex: tableIndex || 0 },
  );
}

function firstFamily(value) {
  return (value || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
}

async function expectTable(page, testId, rowCount, figureHeads, textHeads, tableIndex) {
  await expect(
    page.locator('[data-testid="' + testId + '"]').nth(tableIndex || 0).locator('tbody tr'),
  ).toHaveCount(rowCount);
  const audit = await tableAudit(page, testId, figureHeads, textHeads, tableIndex);
  expect(audit.missing, testId + ' renders').toBeFalsy();
  expect(audit.rowCount).toBe(rowCount);
  expect(audit.tokenFirst, '--font-figures token is defined').not.toBe('');
  for (const figure of audit.figures) {
    expect(figure.idx, figure.head + ' head is present').toBeGreaterThanOrEqual(0);
    expect(figure.headClass, figure.head + ' head class').toContain(
      figureHeads.find((spec) => spec.head === figure.head).headClass,
    );
    expect(figure.headAlign, figure.head + ' head').toBe('right');
    expect(figure.cells).toHaveLength(rowCount);
    for (const cell of figure.cells) {
      expect(cell).not.toBeNull();
      expect(cell.align, figure.head + ' cell').toBe('right');
      expect(
        firstFamily(cell.holderFont),
        figure.head + ' figure font',
      ).toBe(audit.tokenFirst);
    }
  }
  for (const text of audit.texts) {
    expect(text.idx, text.head + ' head is present').toBeGreaterThanOrEqual(0);
    expect(text.headAlign, text.head + ' head').toBe('left');
    expect(text.cellAligns).toHaveLength(rowCount);
    for (const align of text.cellAligns) {
      expect(align).not.toBeNull();
      expect(align, text.head + ' cell').not.toBe('right');
    }
  }
  return audit;
}

test('issue2318 freeform', async ({ page }) => {
  const pageErrors = [];
  let current = page;
  let first = true;

  // A fresh page per segment, signed in through bootAs, with this
  // segment's /api/* mocks registered before bootAs's auth routes.
  async function openSegment(path, role) {
    if (!first) {
      current = await page.context().newPage();
    }
    first = false;
    current.on('pageerror', (error) => pageErrors.push(String(error)));
    await current.setViewportSize({ width: 1440, height: 900 });
    await mockApi(current);
    await bootAs(current, path, role);
    return current;
  }

  // --- Order plan as an admin ----------------------------------------
  const ordersPage = await openSegment('/#/orders', 'admin');
  await expect(ordersPage.locator('[data-testid="orders-supplier"]')).toHaveCount(2);

  for (const block of [0, 1]) {
    await expectTable(
      ordersPage,
      'orders-lines',
      1,
      [
        { head: 'Quantity', headClass: 'op-th-num', figure: '.op-cell-qty-num' },
        { head: 'Value', headClass: 'op-th-num', figure: null },
      ],
      ['Item and Site', 'Due', 'Order by', 'Arrives', 'Why'],
      block,
    );
  }

  // The notes under a plan quantity move with the quantity.
  await expect(
    ordersPage.locator('[data-testid="orders-lines"] tbody tr .op-note').first(),
  ).toBeVisible();
  expect(
    await ordersPage
      .locator('[data-testid="orders-lines"] tbody tr .op-note')
      .first()
      .evaluate((el) => getComputedStyle(el).textAlign),
  ).toBe('right');

  await expectTable(
    ordersPage,
    'orders-top-ups-lines',
    2,
    [
      { head: 'Quantity', headClass: 'op-th-num', figure: null },
      { head: 'Value', headClass: 'op-th-num', figure: null },
      { head: 'Holding cost', headClass: 'op-th-num', figure: null },
    ],
    ['Item and Site', 'Pulled forward', 'Order by'],
  );

  await ordersPage.locator('[data-testid="orders-transfers-show"]').click();
  await expectTable(
    ordersPage,
    'orders-transfers-lines',
    2,
    [
      { head: 'Quantity', headClass: 'op-th-num', figure: null },
      { head: 'Value', headClass: 'op-th-num', figure: null },
    ],
    ['Item', 'From', 'To', 'Why'],
  );
  expect(pageErrors).toEqual([]);

  // --- Expedite as an admin ------------------------------------------
  const expeditePage = await openSegment('/#/expedite', 'admin');
  await expectTable(
    expeditePage,
    'expedite-table',
    3,
    [
      { head: 'Open units', headClass: 'ex-th-num', figure: null },
      { head: 'Value', headClass: 'ex-th-num', figure: null },
    ],
    ['Order', 'Item', 'Site', 'Supplier', 'Promised', 'Late', 'Cover', 'Stockout on', 'Why', 'Request'],
  );
  expect(pageErrors).toEqual([]);

  // --- Push to ERP as an admin ---------------------------------------
  const adminWriteback = await openSegment('/#/writeback', 'admin');
  await expect(adminWriteback.locator('[data-testid="writeback-push"]')).toBeVisible();
  await expectTable(
    adminWriteback,
    'writeback-table',
    3,
    [
      { head: 'Reorder point', headClass: 'wb-th-num', figure: null },
      { head: 'Max', headClass: 'wb-th-num', figure: null },
      { head: 'Money at stake', headClass: 'wb-th-num', figure: null },
    ],
    ['Item and Site', 'ERP', 'Status', 'Source'],
  );
  await expectTable(
    adminWriteback,
    'writeback-history',
    2,
    [{ head: 'Reorder point', headClass: 'wb-th-num', figure: null }],
    ['When', 'Item, Site and ERP', 'Outcome', 'By', 'Error'],
  );
  expect(pageErrors).toEqual([]);
});

test('issue2318 freeform (viewer)', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/writeback', 'user');

  // The preview and history tables render for a non-admin, with
  // the same figure alignments as for an admin.
  await expectTable(
    page,
    'writeback-table',
    3,
    [
      { head: 'Reorder point', headClass: 'wb-th-num', figure: null },
      { head: 'Max', headClass: 'wb-th-num', figure: null },
      { head: 'Money at stake', headClass: 'wb-th-num', figure: null },
    ],
    ['Item and Site', 'ERP', 'Status', 'Source'],
  );
  await expectTable(
    page,
    'writeback-history',
    2,
    [{ head: 'Reorder point', headClass: 'wb-th-num', figure: null }],
    ['When', 'Item, Site and ERP', 'Outcome', 'By', 'Error'],
  );

  // The admin-only Push control (and its row selection) is absent
  // while the page still renders.
  await expect(page.locator('[data-testid="writeback-push"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="writeback-select"]')).toHaveCount(0);
  await expect(page.locator('#view-writeback')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
