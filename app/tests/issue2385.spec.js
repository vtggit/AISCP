// Proving spec for AIERP issue #2385 — on the Releases screen
// (#/releases), every column of bare figures (money, quantities
// and counts) stands at the right with its heading above it, in
// every table of the screen: the releases table, the lines of an
// opened order, the transfer orders table and the standing
// grants' tables. Columns of words stay at the left, and so do
// dates and delays; the Data age duration stays at the left, as
// Delay does. The composite Sent and transfer Lines columns, which
// join a number with words, stay at the left, and an em-dash
// placeholder in a bare-figure column stands at the right with the
// figures.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler, registered before
// bootAs's auth routes (the way bootAs requires): one released
// order with lines, one transfer audit row, one standing grant
// and two grant runs — the first with a held-back count and a
// composite Sent, the second with no held-back entries, so its
// Held back cell reads an em dash. The sign-in goes through
// bootAs in app/tests/session.js, as an admin, on #/releases.
// Alignment is read from the computed style of each heading and
// cell, found by the heading's text, so the proof checks how the
// columns stand rather than any class or layout detail.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2385 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry,
// so the proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

const EM_DASH = '\u2014';

function releasesAnswer() {
  return {
    as_of: '2026-10-25',
    orders: [
      {
        order_nbr: 'PO004103',
        state: 'late',
        month: '2026-10',
        site_code: 'WHOLESALE',
        supplier_code: 'ELEEASTCOM',
        warehouse_code: 'WHOLESALE',
        vendor_code: 'AAVENDOR',
        supplier_name: 'Goto Vendor Inc',
        released_at: '2026-10-20T09:30:00Z',
        actor: 'planner1',
        value: '66931.41',
        status: 'Open',
        hold: false,
        promised_on: '2026-11-05',
        days_waiting: null,
        days_late: 3,
        lines: [
          {
            item_description: 'Widget',
            item_code: 'WIDGET01',
            warehouse_code: 'WHOLESALE',
            order_qty: 12,
            received_qty: 5,
            promised: '2026-11-05',
            completed: false,
            cancelled: false,
            source: 'reorder_point',
          },
        ],
      },
    ],
    counts: { awaiting_approval: 0, late: 1, partly_received: 0, received: 0 },
  };
}

const TRANSFERS_ANSWER = [
  {
    id: 1,
    from_site_code: 'RETAIL',
    to_site_code: 'WHOLESALE',
    from_warehouse_code: 'RETAIL',
    to_warehouse_code: 'WHOLESALE',
    reference_nbr: '003219',
    outcome: 'created',
    lines: [{ item_code: 'WIDGET01', quantity: 5117 }],
    created_at: '2026-11-02T00:20:16+00:00',
    erp_status: 'On Hold',
  },
];

const GRANTS_ANSWER = [
  {
    id: 2,
    process: 'order_plan_release',
    max_document_value: 5000,
    max_daily_value: 20000,
    max_data_age_hours: 26,
    created_at: '2026-11-12T09:15:00+00:00',
    created_by: 'admin1',
    revoked_at: null,
    revoked_by: null,
    in_force: true,
  },
];

const RUNS_ANSWER = [
  {
    id: 41,
    process: 'order_plan_release',
    grant_id: 2,
    started_at: '2026-11-14T18:40:00+00:00',
    outcome: 'released',
    reason: null,
    documents: 2,
    value: '1563.50',
    left_out: [
      {
        site_code: 'RETAIL',
        supplier_code: 'ELEEASTCOM',
        value: '5200.00',
        reason: 'daily_limit',
      },
      {
        site_code: 'WHOLESALE',
        supplier_code: 'AAVENDOR',
        value: '880.00',
        reason: 'release_error',
      },
    ],
  },
  {
    id: 45,
    process: 'transfer_release',
    grant_id: 2,
    started_at: '2026-11-12T06:00:00+00:00',
    outcome: 'released',
    reason: null,
    documents: 0,
    value: 0,
    left_out: [
      {
        from_site: 'WHOLESALE',
        to_site: 'RETAIL',
        value: '120.00',
        reason: 'release_error',
      },
    ],
  },
];

async function mockApi(page) {
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    if (url.pathname === '/api/aggregate/releases') {
      return route.fulfill({ status: 200, json: releasesAnswer() });
    }
    if (url.pathname === '/api/supply-plan/transfers/release/audit') {
      return route.fulfill({ status: 200, json: TRANSFERS_ANSWER });
    }
    if (url.pathname === '/api/standing-grants') {
      return route.fulfill({ status: 200, json: GRANTS_ANSWER.map((row) => ({ ...row })) });
    }
    if (url.pathname === '/api/standing-grants/runs') {
      return route.fulfill({ status: 200, json: RUNS_ANSWER.map((row) => ({ ...row })) });
    }
    if (url.pathname === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
}

// A heading's and a row cell's computed text-align, found by the
// heading's text in the table identified by its data-testid; the
// heading's font beside that of the table's first heading, a word;
// and where the texts of the heading and the cell end and the text
// of the cell after them starts.
async function columnAlignment(page, tableTestId, header, rowIndex) {
  return page.evaluate(
    ([testId, heading, row]) => {
      const table = document.querySelector('[data-testid="' + testId + '"]');
      if (!table) {
        return null;
      }
      const headers = Array.from(table.querySelectorAll('thead th'));
      const index = headers.findIndex((th) => th.textContent.trim() === heading);
      if (index === -1) {
        return null;
      }
      const rows = table.querySelectorAll('tbody tr');
      if (row >= rows.length) {
        return null;
      }
      const cell = rows[row].children[index];
      if (!cell) {
        return null;
      }
      const textBox = (element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      const next = rows[row].children[index + 1];
      return {
        header: getComputedStyle(headers[index]).textAlign,
        cell: getComputedStyle(cell).textAlign,
        cellText: cell.textContent.trim(),
        headerFont: getComputedStyle(headers[index]).fontFamily,
        wordFont: getComputedStyle(headers[0]).fontFamily,
        headerEnd: textBox(headers[index]).right,
        cellEnd: textBox(cell).right,
        nextStart: next ? textBox(next).left : null,
      };
    },
    [tableTestId, header, rowIndex || 0],
  );
}

async function expectAlignment(page, tableTestId, header, expected, rowIndex) {
  const result = await columnAlignment(page, tableTestId, header, rowIndex);
  expect(result, 'column ' + header + ' in ' + tableTestId).not.toBeNull();
  expect(result.header, header + ' heading').toBe(expected);
  expect(result.cell, header + ' cell').toBe(expected);
  // Every heading keeps the headings' font, also over figures.
  expect(result.headerFont, header + ' heading font').toBe(result.wordFont);
  // At the right the heading ends where its figures end.
  if (expected === 'right') {
    expect(Math.abs(result.headerEnd - result.cellEnd), header + ' right edges').toBeLessThanOrEqual(1);
  }
  return result;
}

test('issue2385 freeform', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await bootAs(page, '/#/releases', 'admin');

  await expect(page.locator('[data-testid="releases-table"]')).toBeVisible();

  // The releases table: Value is a bare money figure; the rest
  // are words, dates or the Delay duration.
  const value = await expectAlignment(page, 'releases-table', 'Value', 'right');
  expect(value.cellText).toBe('$66,931');
  // The amount keeps its distance from the promised date beside it.
  expect(value.nextStart - value.cellEnd).toBeGreaterThanOrEqual(16);
  for (const header of ['Order', 'State', 'Vendor', 'Warehouse', 'Released', 'Promised', 'Delay']) {
    const result = await expectAlignment(page, 'releases-table', header, 'left');
    if (header === 'Delay') {
      expect(result.cellText).toBe('Late 3 d');
    }
    if (header === 'Promised') {
      expect(result.cellText).toBe('2026-11-05');
    }
    if (header === 'Released') {
      expect(result.cellText).toContain('2026-10-20');
    }
  }

  // The opened order's lines: Ordered and Received are bare
  // quantities; Item, Warehouse, Promised and Status are words
  // or a date.
  await page.locator('[data-testid="releases-row"]').first().click();
  await expect(page.locator('[data-testid="releases-lines"]')).toBeVisible();
  for (const header of ['Ordered', 'Received']) {
    await expectAlignment(page, 'releases-lines', header, 'right');
  }
  for (const header of ['Item', 'Warehouse', 'Promised', 'Status']) {
    await expectAlignment(page, 'releases-lines', header, 'left');
  }

  // The transfer orders table: Lines joins an item with its
  // quantity and Released is a date, so every column stands at
  // the left.
  await page.locator('[data-testid="releases-transfers-show"]').click();
  await expect(page.locator('[data-testid="releases-transfers-table"]')).toBeVisible();
  const transferLines = await expectAlignment(page, 'releases-transfers-table', 'Lines', 'left');
  expect(transferLines.cellText).toBe('WIDGET01 \u00d7 5,117');
  for (const header of ['Transfer', 'From', 'To', 'Outcome', 'ERP status', 'Released']) {
    await expectAlignment(page, 'releases-transfers-table', header, 'left');
  }

  // The standing grants: Per order and Per day are bare money;
  // Data age is a duration, like Delay, and stays at the left
  // with Process, Created and State.
  await page.locator('[data-testid="releases-grants-show"]').click();
  await expect(page.locator('[data-testid="releases-grants-table"]')).toBeVisible();
  for (const header of ['Per order', 'Per day']) {
    await expectAlignment(page, 'releases-grants-table', header, 'right');
  }
  const dataAge = await expectAlignment(page, 'releases-grants-table', 'Data age', 'left');
  expect(dataAge.cellText).toBe('26 h');
  for (const header of ['Process', 'Created', 'State']) {
    await expectAlignment(page, 'releases-grants-table', header, 'left');
  }

  // The grant runs: Held back is a bare count — right with a
  // number and right with the em dash of a run that held back
  // nothing. Sent joins a document count with a value, so it
  // stays at the left with the dates, words and Reason.
  await expect(page.locator('[data-testid="releases-grant-runs"]')).toBeVisible();
  const heldBack = await expectAlignment(page, 'releases-grant-runs', 'Held back', 'right');
  expect(heldBack.cellText).toBe('1');
  const heldBackDash = await expectAlignment(page, 'releases-grant-runs', 'Held back', 'right', 1);
  expect(heldBackDash.cellText).toBe(EM_DASH);
  const sent = await expectAlignment(page, 'releases-grant-runs', 'Sent', 'left');
  expect(sent.cellText).toBe('2 order(s), $1,563.50');
  for (const header of ['Started', 'Process', 'Outcome', 'Reason']) {
    await expectAlignment(page, 'releases-grant-runs', header, 'left');
  }

  expect(errors).toEqual([]);
});
