// Proving spec for AIERP issue #2383 — the Suppliers screen's
// (#/suppliers) On time figure, when receipts are left out of its
// basis.
//
// The performance answer carries, beside receipts and with_promise,
// the server's own default_promise count: receipts promised on or
// before the order day. The note beneath the figure says how many receipts
// were left out and why — that counted default-promise total, and
// the residual left after it, which have no usable promised date
// (no promised date, or a promised date with no order date to
// judge it against). Nothing is said when every receipt counts,
// when the figure already reads "No promised dates", or when the
// counts do not add up. The figure itself is unchanged, and the
// note wraps beneath it, over the column's whole width, rather than
// widening its column.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one handler, registered before bootAs's own
// auth routes (app/tests/session.js; Playwright answers the
// last-registered match first): GET /api/suppliers/performance
// answers what the test sets next for it, the other sections answer
// their empty answers, and everything else answers 404. The pass
// signs in as an admin through bootAs on #/suppliers at 1440x900
// and re-fetches by choosing another window for each answer.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2383 freeform"): a describe() block would join the titles
// with a "›" the contract nodeid does not carry.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.setTimeout(90000);

// One supplier in the performance answer, 12 receipts of which 10
// carry a real promise (9 on time, 1 late), 1 promised on the
// order day, leaving a residual of 1 with no usable promised date.
function makeSupplier(overrides) {
  return Object.assign(
    {
      supplier_code: 'S-1',
      supplier_name: 'Acme Supply',
      vendor_code: 'V-1',
      receipts: 12,
      with_promise: 10,
      default_promise: 1,
      on_time: 9,
      late: 1,
      on_time_rate: 0.9,
      avg_days_late: 2.0,
      max_days_late: 4,
      avg_lead_time_days: 7.5,
      p90_lead_time_days: 9,
      last_received_on: '2026-11-30',
    },
    overrides,
  );
}

function performanceAnswer(suppliers) {
  return { as_of: '2026-12-01', window_days: 365, suppliers };
}

// Mock every /api/* call with one handler, registered before
// bootAs's auth routes so the two auth paths answer their own way.
async function mockApi(page) {
  const ctrl = { perfAnswer: performanceAnswer([makeSupplier()]) };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    if (request.method() !== 'GET') {
      return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
    }
    const url = new URL(request.url());
    if (url.pathname === '/api/suppliers/performance') {
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ctrl.perfAnswer)),
      });
    }
    if (url.pathname === '/api/supplier-risk') {
      return route.fulfill({ status: 200, json: { as_of: '2026-12-01', suppliers: [] } });
    }
    if (url.pathname === '/api/second-sources') {
      return route.fulfill({ status: 200, json: { as_of: '2026-12-01', items: [] } });
    }
    if (url.pathname === '/api/supplier-order-minimums' || url.pathname === '/api/suppliers') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/supplier-terms') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
  return ctrl;
}

test('issue2383 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.setViewportSize({ width: 1440, height: 900 });

  const ctrl = await mockApi(page);
  await bootAs(page, '/#/suppliers', 'admin');

  const windowSelect = page.locator('[data-testid="suppliers-window"]');
  const table = page.locator('[data-testid="suppliers-table"]');
  const rows = table.locator('tr.sp-row');
  const rate = rows.locator('.sp-rate').first();
  const note = page.locator('[data-testid="suppliers-on-time-note"]');
  const onTimeHeader = table.locator('thead th').nth(2);
  const windows = ['Last 90 days', 'Last 180 days', 'Last 365 days', 'Last 730 days'];

  // The default window (365 days) is the first load; each later
  // answer re-fetches through the next window in turn.
  let windowIndex = 2;
  async function show(supplier) {
    windowIndex = (windowIndex + 1) % windows.length;
    ctrl.perfAnswer = performanceAnswer([supplier]);
    await windowSelect.selectOption({ label: windows[windowIndex] });
    await expect(rows).toHaveCount(1);
  }

  async function expectNote(text) {
    await expect(note).toHaveCount(1);
    await expect(note).toHaveText(text);
  }

  async function expectNoNote() {
    await expect(note).toHaveCount(0);
  }

  // --- both reasons: 2 left out, 1 promised by the order day, and
  // --- 1 with no usable promised date (the residual: 12 - 10 - 1) --
  await expect(rows).toHaveCount(1);
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNote(
    '2 left out: 1 promised on or before the order day, 1 with no usable promised date.',
  );
  const widthWithNote = await onTimeHeader.evaluate((el) =>
    el.getBoundingClientRect().width,
  );
  // The note uses the whole width inside its cell.
  const unused = await note.evaluate((el) => {
    const cell = getComputedStyle(el.parentElement);
    return (
      el.parentElement.clientWidth -
      parseFloat(cell.paddingLeft) -
      parseFloat(cell.paddingRight) -
      el.getBoundingClientRect().width
    );
  });
  expect(Math.abs(unused)).toBeLessThanOrEqual(1);

  // The note sits beneath the figure, in the same On time cell.
  const position = await rows.first().evaluate((row) => {
    const figureEl = row.querySelector('.sp-rate');
    const noteEl = row.querySelector('[data-testid="suppliers-on-time-note"]');
    return {
      noteTop: noteEl.getBoundingClientRect().top,
      figureBottom: figureEl.getBoundingClientRect().bottom,
      sameCell:
        noteEl.parentElement === figureEl.parentElement &&
        noteEl.parentElement.classList.contains('sp-cell-rate'),
    };
  });
  expect(position.sameCell).toBe(true);
  expect(position.noteTop).toBeGreaterThanOrEqual(position.figureBottom - 1);
  expect(pageErrors).toEqual([]);

  // --- only the counted reason: the residual is 0 -------------------
  await show(makeSupplier({ default_promise: 2 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNote('2 left out: promised on or before the order day.');
  await expect(note).not.toContainText('no usable promised date');

  // --- only the residual: with receipts and with_promise unchanged,
  // --- lowering default_promise raises the residual from 1 to 2 ---
  await show(makeSupplier({ default_promise: 0 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNote('2 left out: no usable promised date.');
  await expect(note).not.toContainText('order day');

  // --- every receipt counts: nothing is said ------------------------
  await show(makeSupplier({ receipts: 10, with_promise: 10, default_promise: 0 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();
  // The column is as wide with no note as it was with one.
  const widthWithoutNote = await onTimeHeader.evaluate((el) =>
    el.getBoundingClientRect().width,
  );
  expect(widthWithoutNote).toBe(widthWithNote);

  // --- "No promised dates": nothing is said beside it ---------------
  await show(
    makeSupplier({
      receipts: 5,
      with_promise: 0,
      default_promise: 2,
      on_time: 0,
      late: 0,
      on_time_rate: null,
      avg_days_late: null,
      max_days_late: null,
    }),
  );
  await expect(rate).toHaveText('No promised dates');
  await expectNoNote();

  // --- counts that do not add up: nothing is said, the figure stays -
  // A default-promise count above the left-out total.
  await show(makeSupplier({ default_promise: 3 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // On time and late do not make up the receipts with a promise, or
  // one of them is missing.
  await show(makeSupplier({ late: 0 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();
  await show(makeSupplier({ late: null }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // More promised receipts than receipts.
  await show(makeSupplier({ receipts: 9, with_promise: 10, default_promise: 0 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // No default-promise count at all.
  const missingDefault = makeSupplier();
  delete missingDefault.default_promise;
  await show(missingDefault);
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // A non-numeric default-promise count.
  await show(makeSupplier({ default_promise: 'lots' }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // A fractional default-promise count.
  await show(makeSupplier({ default_promise: 1.5 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  // A negative default-promise count.
  await show(makeSupplier({ default_promise: -1 }));
  await expect(rate).toHaveText('90% (9 of 10)');
  await expectNoNote();

  expect(pageErrors).toEqual([]);
});
