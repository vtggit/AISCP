// Proving spec for AIERP issue #2291 — the Overview's "Applied in
// the ERP" tile: the share's wording in the tile note and the
// progress bar's aria-valuetext agree, at the rounded ends as well
// as in the middle.
//
// One route handler mocks every /api/* call, registered before
// bootAs: the summary answers the case's accepted and applied
// money (outstanding money their difference, null when the applied
// money is null), the three decision lists answer empty lists, and
// every other call answers 404. The pass is TOP-LEVEL, titled
// "issue2291 freeform", signed in as an admin at 1440x900, then
// repeats as a non-admin after a full reload.

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

// [accepted money, applied money, share words, aria-valuenow]
const CASES = [
  [7076835, 1557, 'Less than 1%', '0'],
  [1000, 4, 'Less than 1%', '0'],
  [1000, 5, '1%', '1'],
  [1000, 410, '41%', '41'],
  [1000, 995, 'More than 99%', '100'],
  [1000, 999.99, 'More than 99%', '100'],
  [1000, 1000, '100%', '100'],
  [1000, 0, '0%', '0'],
  [0, 0, '0%', '0'],
  [1000, null, '0%', '0'],
  [1000, 1001, '100%', '100'],
];

function kindBucket() {
  return {
    accepted: { count: 0, money: 0, without_money: 0 },
    applied: { count: 0, money: 0, without_money: 0 },
    outstanding: { count: 0, money: 0, without_money: 0 },
    dismissed: { count: 0 },
    snoozed: { count: 0 },
  };
}

function summaryFor(accepted, applied) {
  return {
    drift: kindBucket(),
    excess: kindBucket(),
    stockout: kindBucket(),
    total: {
      accepted: { count: 10, money: accepted, without_money: 0 },
      applied: { count: 5, money: applied, without_money: 0 },
      outstanding: {
        count: 5,
        money: applied === null ? null : accepted - applied,
        without_money: 0,
      },
      dismissed: { count: 0 },
      snoozed: { count: 0 },
    },
  };
}

function appliedTile(page) {
  return page
    .locator('#ov-region-tiles .ov-tile')
    .filter({
      has: page.locator('.ov-tile-label', { hasText: 'Applied in the ERP' }),
    });
}

async function expectCase(page, accepted, applied, words, valuenow) {
  const tile = appliedTile(page);
  await expect(tile.locator('.ov-tile-note')).toHaveText(
    words + ' of accepted money has reached the ERP',
  );
  const bar = tile.locator('.ov-progress');
  await expect(bar).toHaveAttribute('aria-valuetext', words);
  await expect(bar).toHaveAttribute('aria-valuenow', valuenow);
  await expect(bar).toHaveAttribute('aria-valuemin', '0');
  await expect(bar).toHaveAttribute('aria-valuemax', '100');
}

test('issue2291 freeform', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error));

  let current = CASES[0];
  let summaryReads = 0;

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path === '/api/decisions/summary') {
      summaryReads += 1;
      return route.fulfill({ status: 200, json: summaryFor(current[0], current[1]) });
    }
    if (
      request.method() === 'GET' &&
      (path === '/api/drift' || path === '/api/excess' || path === '/api/stockout')
    ) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/overview', 'admin');

  for (let i = 0; i < CASES.length; i += 1) {
    const [accepted, applied, words, valuenow] = CASES[i];
    current = CASES[i];
    if (i === 0) {
      await expect.poll(() => summaryReads).toBeGreaterThan(0);
    } else {
      const readsBefore = summaryReads;
      await page.evaluate(() => {
        window.Overview.reset();
        window.Overview.activate();
      });
      await expect.poll(() => summaryReads).toBeGreaterThan(readsBefore);
    }
    await expectCase(page, accepted, applied, words, valuenow);
  }
  expect(pageErrors).toEqual([]);

  // The non-admin pass: a full reload, signed in as role 'user'.
  // The admin-only control is absent and the page still renders.
  current = CASES[0];
  const readsBeforeViewer = summaryReads;
  await page.evaluate(() => window.sessionStorage.clear());
  await page.reload();
  await bootAs(page, '/#/overview', 'user');
  await expect.poll(() => summaryReads).toBeGreaterThan(readsBeforeViewer);
  await expect(page.locator('[data-admin-only]')).toHaveCount(0);
  await expect(page.locator('#view-overview')).toBeVisible();
  await expect(page.locator('#ov-region-tiles .ov-tile')).toHaveCount(3);
  await expectCase(page, CASES[0][0], CASES[0][1], CASES[0][2], CASES[0][3]);
  expect(pageErrors).toEqual([]);
});
