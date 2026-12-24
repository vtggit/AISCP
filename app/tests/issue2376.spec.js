// Proving spec for issue #2376 — a skip link on every planner
// screen: the first Tab reaches it, it is visible while focused
// (including at phone width) and out of sight otherwise, using it
// keeps the screen and its address, and the next Tab lands in the
// screen's own content.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler),
// registered before bootAs's own auth routes (app/tests/session.js;
// Playwright answers the last-registered match first). The decision
// log answers one entry, so that screen has a control in its own
// content to land on; every other call answers 404. The screens
// are taken from the shared navigation list in nav_order.js, not a
// copy of it.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2376 freeform"). A second one keeps the mouse and small
// windows as they were: a click on plain text leaves the page keys
// to the list under it, and the link brings the title into sight.

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');
const { NAV_VIEWS } = require('./nav_order');

test.setTimeout(180000);

// One decision for the log, so the log's own content has a link.
const DECISION = {
  id: 'd1',
  item_code: 'ITEM-A',
  site_code: 'WH-ATL',
  decision: 'dismissed',
  reason: 'Not worth pursuing',
  money_at_stake: 18720,
  decided_by_name: 'Planner One',
  decided_at: '2026-09-18T09:00:00Z',
};

async function mockApi(page, decisions = [DECISION]) {
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/drift/decisions')) {
      return route.fulfill({ status: 200, json: decisions });
    }
    if (path.startsWith('/api/excess/decisions') || path.startsWith('/api/stockout/decisions')) {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });
}

function skipLink(page) {
  return page.getByRole('link', { name: /skip/i });
}

async function waitForView(page, view) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.querySelector('.view.is-active');
        return active ? active.getAttribute('data-view') : null;
      }),
    )
    .toBe(view);
}

async function resetFocus(page) {
  await page.evaluate(() => {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
  });
}

async function focusLocation(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    const main = document.getElementById('main');
    const sidebar = document.getElementById('sidebar');
    const view = document.querySelector('.view.is-active');
    return {
      inMain: !!(main && active && main.contains(active)),
      inSidebar: !!(sidebar && active && sidebar.contains(active)),
      inActiveView: !!(view && active && view.contains(active)),
      isMain: active === main,
    };
  });
}

async function expectOutOfSight(page, locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize();
  expect(
    box.y + box.height <= 0 ||
      box.x + box.width <= 0 ||
      box.y >= viewport.height ||
      box.x >= viewport.width ||
      box.width === 0 ||
      box.height === 0,
  ).toBe(true);
}

async function expectInSight(page, locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  // Seen, not covered by the sidebar or the top bar: the point at
  // its centre is the link itself.
  const hitIsLink = await locator.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return hit === el || el.contains(hit);
  });
  expect(hitIsLink).toBe(true);
}

// Tab once to the skip link, check it, use it, and check where the
// focus went and what the address did.
async function firstTabAndUse(page) {
  await resetFocus(page);
  await expectOutOfSight(page, skipLink(page));
  await page.keyboard.press('Tab');
  await expect(skipLink(page)).toBeFocused();
  await expectInSight(page, skipLink(page));
  const urlBefore = page.url();
  const viewBefore = await page.evaluate(() => {
    const active = document.querySelector('.view.is-active');
    return active ? active.getAttribute('data-view') : null;
  });
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await focusLocation(page)).inMain).toBe(true);
  expect(page.url()).toBe(urlBefore);
  await waitForView(page, viewBefore);
}

test('issue2376 freeform', async ({ page }) => {
  const pageErrors = [];

  // A fresh page for each screen: a hash-only goto on the same
  // page would not reload, so the sign-in card would not show.
  async function bootFresh(view, viewport) {
    const fresh = await page.context().newPage();
    fresh.on('pageerror', (error) => pageErrors.push(String(error)));
    await fresh.setViewportSize(viewport);
    await mockApi(fresh);
    await bootAs(fresh, '/#/' + view, 'admin');
    await waitForView(fresh, view);
    return fresh;
  }

  // Every planner screen: the first Tab offers the skip link.
  for (const view of NAV_VIEWS) {
    const fresh = await bootFresh(view, { width: 1440, height: 900 });
    await expect(skipLink(fresh)).toHaveCount(1);
    await firstTabAndUse(fresh);
    await fresh.close();
  }

  // The log, with content of its own: after using the skip link,
  // the next Tab lands inside the active screen, not the menu.
  {
    const fresh = await bootFresh('log', { width: 1440, height: 900 });
    await expect(fresh.locator('.log-item-link').first()).toBeVisible();
    await firstTabAndUse(fresh);
    await fresh.keyboard.press('Tab');
    await expect.poll(async () => (await focusLocation(fresh)).inActiveView).toBe(true);
    expect((await focusLocation(fresh)).inSidebar).toBe(false);
    await expect(skipLink(fresh)).not.toBeFocused();
    await fresh.close();
  }

  // Phone width: the link is still the first Tab, still seen while
  // focused, and still lands in the screen's own content.
  {
    const fresh = await bootFresh('log', { width: 390, height: 844 });
    await expect(fresh.locator('.log-item-link').first()).toBeVisible();
    await firstTabAndUse(fresh);
    await fresh.keyboard.press('Tab');
    await expect.poll(async () => (await focusLocation(fresh)).inActiveView).toBe(true);
    expect((await focusLocation(fresh)).inSidebar).toBe(false);
    await expect(skipLink(fresh)).not.toBeFocused();
    await fresh.close();
  }

  expect(pageErrors).toEqual([]);
});

test('issue2376 page keys and small windows', async ({ page }) => {
  const decisions = Array.from({ length: 80 }, (_, i) => ({
    ...DECISION,
    id: 'd' + i,
    item_code: 'ITEM-' + i,
    reason: 'Reason ' + i,
  }));

  // A fresh page each time: after a click, Tab would start from the
  // place clicked, not from the top.
  async function openLog(viewport) {
    const fresh = await page.context().newPage();
    await fresh.setViewportSize(viewport);
    await mockApi(fresh, decisions);
    await bootAs(fresh, '/#/log', 'admin');
    await waitForView(fresh, 'log');
    await expect(fresh.locator('.log-item-link').first()).toBeVisible();
    return fresh;
  }

  // Without the link, and after it: a click on plain text, then
  // PageDown moves the log.
  for (const useLink of [false, true]) {
    const fresh = await openLog({ width: 1440, height: 900 });
    if (useLink) {
      await firstTabAndUse(fresh);
    }
    await fresh.getByText('Reason 2', { exact: true }).first().click();
    const top = () => fresh.locator('.log-scroll').evaluate((el) => el.scrollTop);
    const before = await top();
    await fresh.keyboard.press('PageDown');
    await expect.poll(top).toBeGreaterThan(before);
    await fresh.close();
  }

  // A laptop at 200 % zoom: the menu is taller than the window, and
  // the link still brings the screen's title into sight.
  const low = await openLog({ width: 683, height: 330 });
  await firstTabAndUse(low);
  await expectInSight(low, low.locator('#page-title'));
  await low.close();
});
