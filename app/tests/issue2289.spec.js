// Proving spec for AIERP issue #2289 — the Select column head on
// the Push to ERP screen (#/writeback): a select-all checkbox
// before the word "Select", checked when every writable row is
// selected, mixed while some but not all are, and absent when no
// row is writable; the Push button reads "Push <n> selected to
// ERP" with n rows selected and "Push selected to ERP" with none.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked by one page.route handler registered before
// bootAs: an admin signs in through bootAs from
// app/tests/session.js on #/writeback at 1440x900, the preview
// answers five rows — three writable and two blocked — the
// history answers [], and every other path answers 404. Every
// page error is recorded.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2289 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

function previewRow(itemCode, siteCode, writable, blockedReason) {
  return {
    item_code: itemCode,
    site_code: siteCode,
    source_system: writable ? 'acumatica' : 'odoo',
    current_reorder_point: 10,
    current_max_qty: 30,
    proposed_reorder_point: 14,
    proposed_max_qty: 34,
    money_at_stake: 1200.5,
    writable: writable,
    blocked_reason: blockedReason || null,
    basis: 'decision',
  };
}

// Three writable rows interleaved with two blocked ones, in the
// preview's order.
function initialPreview() {
  return {
    count: 5,
    writable_count: 3,
    rows: [
      previewRow('ITEM-A', 'WHOLESALE', true),
      previewRow('ITEM-B', 'WH', false, 'unsupported source system'),
      previewRow('ITEM-C', 'MAIN', true),
      previewRow('ITEM-D', 'NORTH', false, 'unsupported source system'),
      previewRow('ITEM-E', 'SOUTH', true),
    ],
  };
}

// The same five pairs with every row blocked.
function blockedPreview() {
  return {
    count: 5,
    writable_count: 0,
    rows: [
      previewRow('ITEM-A', 'WHOLESALE', false, 'unsupported source system'),
      previewRow('ITEM-B', 'WH', false, 'unsupported source system'),
      previewRow('ITEM-C', 'MAIN', false, 'unsupported source system'),
      previewRow('ITEM-D', 'NORTH', false, 'unsupported source system'),
      previewRow('ITEM-E', 'SOUTH', false, 'unsupported source system'),
    ],
  };
}

const HEADERS = [
  'Select',
  'Item and Site',
  'ERP',
  'Reorder point',
  'Max',
  'Money at stake',
  'Status',
  'Source',
];

test('issue2289 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });

  let previewAnswer = initialPreview();
  const confirmBodies = [];

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path === '/api/parameter-writeback/preview') {
      return route.fulfill({ status: 200, json: previewAnswer });
    }
    if (request.method() === 'GET' && path === '/api/parameter-writeback/history') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && path === '/api/parameter-writeback/record') {
      return route.fulfill({
        status: 200,
        json: {
          reorder_points: { pushed: 0, read: 0, unchanged: 0 },
          buffers: { pushed: 0, read: 0, unchanged: 0 },
        },
      });
    }
    if (request.method() === 'POST' && path === '/api/parameter-writeback/confirm') {
      let body = null;
      try {
        body = request.postDataJSON();
      } catch (error) {
        body = null;
      }
      confirmBodies.push(body);
      // The reload after the push answers with every row blocked.
      previewAnswer = blockedPreview();
      const items = body && Array.isArray(body.items) ? body.items : [];
      return route.fulfill({
        status: 200,
        json: {
          results: items.map((item) => ({
            item_code: item && item.item_code,
            site_code: item && item.site_code,
            outcome: 'written',
            reason: null,
          })),
          written: items.length,
          unchanged: 0,
          failed: 0,
          skipped: 0,
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'not mocked' } });
  });

  await bootAs(page, '/#/writeback', 'admin');

  const rows = page.locator('[data-testid="writeback-table"] tbody tr');
  const selectAll = page.locator('[data-testid="writeback-select-all"]');
  const rowSelects = page.locator('[data-testid="writeback-select"]');
  const pushBtn = page.locator('[data-testid="writeback-push"]');

  const headState = async () =>
    selectAll.evaluate((el) => ({ checked: el.checked, indeterminate: el.indeterminate }));

  // Five rows, three with a checkbox; the head checkbox sits in
  // the first head cell, named "Select all ready rows", and the
  // column heads read as today.
  await expect(rows).toHaveCount(5);
  await expect(rowSelects).toHaveCount(3);
  await expect(selectAll).toHaveCount(1);
  await expect(
    page.locator('[data-testid="writeback-table"] thead th').first().locator('[data-testid="writeback-select-all"]'),
  ).toHaveCount(1);
  await expect(selectAll).toHaveAccessibleName('Select all ready rows');
  expect(await page.locator('[data-testid="writeback-table"] thead th').allTextContents()).toEqual(HEADERS);

  // The head box stands left of the word "Select", on its line, in
  // line with the first row's checkbox, and 16 by 16 px with
  // var(--space-1) (4 px) between it and the word.
  const geometry = await page.evaluate(() => {
    const rectOf = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const th = document.querySelector('[data-testid="writeback-table"] thead th');
    const box = th.querySelector('[data-testid="writeback-select-all"]');
    const firstRowBox = document.querySelector(
      '[data-testid="writeback-table"] tbody tr [data-testid="writeback-select"]',
    );
    let text = null;
    const walker = document.createTreeWalker(th, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.trim() === 'Select') {
        const range = document.createRange();
        range.selectNodeContents(node);
        text = rectOf(range);
        break;
      }
    }
    return { th: rectOf(th), box: rectOf(box), firstRowBox: rectOf(firstRowBox), text };
  });
  expect(geometry.text).not.toBeNull();
  expect(Math.abs(geometry.box.left - geometry.firstRowBox.left)).toBeLessThanOrEqual(1);
  expect(geometry.box.left).toBeLessThan(geometry.text.left);
  expect(geometry.text.left - geometry.box.right).toBeGreaterThanOrEqual(3);
  expect(geometry.text.left - geometry.box.right).toBeLessThanOrEqual(5);
  expect(geometry.box.top).toBeGreaterThanOrEqual(geometry.th.top - 1);
  expect(geometry.box.bottom).toBeLessThanOrEqual(geometry.th.bottom + 1);
  expect(geometry.box.top).toBeLessThan(geometry.text.bottom);
  expect(geometry.box.bottom).toBeGreaterThan(geometry.text.top);
  expect(geometry.box.width).toBe(16);
  expect(geometry.box.height).toBe(16);

  // With nothing selected the box is neither checked nor mixed,
  // and the Push button reads "Push selected to ERP" and is disabled.
  await expect.poll(headState).toEqual({ checked: false, indeterminate: false });
  await expect(pushBtn).toHaveText('Push selected to ERP');
  await expect(pushBtn).toBeDisabled();

  // Ticking the ready rows one by one: mixed after the first and
  // the second, checked after the third, and the Push button
  // counts the selection.
  await rowSelects.nth(0).check();
  await expect.poll(headState).toEqual({ checked: false, indeterminate: true });
  await expect(pushBtn).toHaveText('Push 1 selected to ERP');
  await expect(pushBtn).toBeEnabled();

  await rowSelects.nth(1).check();
  await expect.poll(headState).toEqual({ checked: false, indeterminate: true });
  await expect(pushBtn).toHaveText('Push 2 selected to ERP');

  await rowSelects.nth(2).check();
  await expect.poll(headState).toEqual({ checked: true, indeterminate: false });
  await expect(pushBtn).toHaveText('Push 3 selected to ERP');

  // Clicking the head box clears every row; the button reads
  // "Push selected to ERP" again and the box keeps the focus.
  await selectAll.click();
  await expect.poll(headState).toEqual({ checked: false, indeterminate: false });
  await expect(rowSelects).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    await expect(rowSelects.nth(i)).not.toBeChecked();
  }
  await expect(pushBtn).toHaveText('Push selected to ERP');
  await expect(pushBtn).toBeDisabled();
  await expect(selectAll).toBeFocused();

  // Focusing the box and pressing Space ticks the three ready
  // rows; the blocked rows still have no checkbox, and the box is
  // checked and keeps the focus.
  await selectAll.focus();
  await expect(selectAll).toBeFocused();
  await page.keyboard.press(' ');
  await expect.poll(headState).toEqual({ checked: true, indeterminate: false });
  for (let i = 0; i < 3; i += 1) {
    await expect(rowSelects.nth(i)).toBeChecked();
  }
  await expect(rows.nth(1).locator('[data-testid="writeback-select"]')).toHaveCount(0);
  await expect(rows.nth(3).locator('[data-testid="writeback-select"]')).toHaveCount(0);
  await expect(pushBtn).toHaveText('Push 3 selected to ERP');
  await expect(selectAll).toBeFocused();

  // Unticking one row makes the box mixed; clicking it ticks all
  // three again.
  await rowSelects.nth(1).uncheck();
  await expect.poll(headState).toEqual({ checked: false, indeterminate: true });
  await expect(pushBtn).toHaveText('Push 2 selected to ERP');
  await selectAll.click();
  await expect.poll(headState).toEqual({ checked: true, indeterminate: false });
  for (let i = 0; i < 3; i += 1) {
    await expect(rowSelects.nth(i)).toBeChecked();
  }
  await expect(pushBtn).toHaveText('Push 3 selected to ERP');

  // Push and Confirm send one POST of the three ready pairs in
  // the preview's order, and no blocked one.
  await pushBtn.click();
  await expect(page.locator('[data-testid="writeback-confirm-panel"]')).toBeVisible();
  await page.locator('[data-testid="writeback-confirm"]').click();
  await expect.poll(() => confirmBodies.length).toBe(1);
  expect(confirmBodies[0]).toEqual({
    items: [
      { item_code: 'ITEM-A', site_code: 'WHOLESALE' },
      { item_code: 'ITEM-C', site_code: 'MAIN' },
      { item_code: 'ITEM-E', site_code: 'SOUTH' },
    ],
  });

  // The preview now answers with every row blocked: the head
  // holds no checkbox, the column heads read as today, and the
  // button reads "Push selected to ERP" and is disabled.
  await expect(selectAll).toHaveCount(0);
  await expect(rowSelects).toHaveCount(0);
  await expect(rows).toHaveCount(5);
  expect(await page.locator('[data-testid="writeback-table"] thead th').allTextContents()).toEqual(HEADERS);
  await expect(pushBtn).toHaveText('Push selected to ERP');
  await expect(pushBtn).toBeDisabled();
  expect(pageErrors).toEqual([]);
});
