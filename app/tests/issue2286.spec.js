// Proving spec for AIERP issue #2286 — one disabled look for every
// .btn. The gate serves the static app with no backend, so every
// /api/* call is mocked with one page.route handler registered
// before bootAs: an admin signs in through bootAs from
// app/tests/session.js on #/writeback at 1440x900, the preview
// answers three writable rows, the history answers [], and every
// other path answers 404. Every page error is recorded.
//
// Proves the Push button's look with no row ticked and with one row
// ticked, and then the look of buttons the proof adds itself: a
// primary, a secondary and a plain .btn, each disabled and enabled,
// plus a disabled .btn inside a .q-downloads box.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2286 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(90000);

function previewRow(index) {
  return {
    item_code: 'ITEM-' + index,
    site_code: 'MAIN',
    source_system: index % 2 === 0 ? 'odoo' : 'acumatica',
    current_reorder_point: index * 10,
    proposed_reorder_point: index * 10 + 5,
    current_max_qty: index * 20,
    proposed_max_qty: index * 20 + 5,
    money_at_stake: 100 * index,
    writable: true,
    blocked_reason: null,
    basis: 'decision',
  };
}

function previewPayload() {
  return { count: 3, writable_count: 3, rows: [previewRow(1), previewRow(2), previewRow(3)] };
}

// The computed style a hover check compares: opacity, cursor and
// pointer events, plus the background and border colours a hover
// could change.
async function readStyle(locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      opacity: cs.opacity,
      cursor: cs.cursor,
      pointerEvents: cs.pointerEvents,
      backgroundColor: cs.backgroundColor,
      borderTopColor: cs.borderTopColor,
      borderColor: cs.borderColor,
    };
  });
}

async function pointerAway(page) {
  await page.mouse.move(0, 0);
}

// Move the pointer onto the middle of the element and wait until
// the browser reports it as hovered, so a style read after this
// sees the hover state and a disabled button proves it can still
// be hovered.
async function hoverOn(page, locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect
    .poll(async () => locator.evaluate((el) => el.matches(':hover')))
    .toBe(true);
}

test('issue2286 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path === '/api/parameter-writeback/preview') {
      return route.fulfill({ status: 200, json: previewPayload() });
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
  const pushBtn = page.locator('[data-testid="writeback-push"]');
  await expect(rows).toHaveCount(3);
  await expect(pushBtn).toHaveText('Push selected to ERP');

  // With no row ticked the push button is disabled and faded, and
  // pointing at it changes neither its background nor its border.
  await expect(pushBtn).toBeDisabled();
  await pointerAway(page);
  const pushDisabledBefore = await readStyle(pushBtn);
  expect(pushDisabledBefore.opacity).toBe('0.6');
  expect(pushDisabledBefore.cursor).toBe('default');
  expect(pushDisabledBefore.pointerEvents).toBe('auto');
  await hoverOn(page, pushBtn);
  const pushDisabledAfter = await readStyle(pushBtn);
  expect(pushDisabledAfter.backgroundColor).toBe(pushDisabledBefore.backgroundColor);
  expect(pushDisabledAfter.borderTopColor).toBe(pushDisabledBefore.borderTopColor);
  expect(pushDisabledAfter.borderColor).toBe(pushDisabledBefore.borderColor);
  expect(pushDisabledAfter.opacity).toBe('0.6');
  expect(pushDisabledAfter.cursor).toBe('default');
  expect(pushDisabledAfter.pointerEvents).toBe('auto');

  // With one row ticked it is enabled, full strength, and pointing
  // at it changes its background.
  await rows
    .first()
    .locator('[data-testid="writeback-select"]')
    .check();
  await expect(pushBtn).toBeEnabled();
  await pointerAway(page);
  const pushEnabledBefore = await readStyle(pushBtn);
  expect(pushEnabledBefore.opacity).toBe('1');
  expect(pushEnabledBefore.cursor).toBe('pointer');
  await hoverOn(page, pushBtn);
  const pushEnabledAfter = await readStyle(pushBtn);
  expect(pushEnabledAfter.backgroundColor).not.toBe(pushEnabledBefore.backgroundColor);

  // Buttons of the proof's own: every variant disabled and enabled,
  // and a disabled one inside a .q-downloads box, fixed over the
  // page so each can be pointed at and focused.
  await page.evaluate(() => {
    const old = document.getElementById('issue2286-fixture');
    if (old) old.remove();
    const container = document.createElement('div');
    container.id = 'issue2286-fixture';
    container.style.cssText =
      'position:fixed;left:16px;bottom:16px;z-index:9999;display:flex;' +
      'gap:8px;flex-wrap:wrap;background:#fff;padding:8px;' +
      'border:1px solid #ccc;';
    const make = (testid, className, disabled) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = className;
      button.setAttribute('data-testid', testid);
      button.textContent = testid;
      button.disabled = disabled;
      return button;
    };
    container.appendChild(make('issue2286-primary-disabled', 'btn btn-primary', true));
    container.appendChild(make('issue2286-primary-enabled', 'btn btn-primary', false));
    container.appendChild(make('issue2286-secondary-disabled', 'btn btn-secondary', true));
    container.appendChild(make('issue2286-secondary-enabled', 'btn btn-secondary', false));
    container.appendChild(make('issue2286-plain-disabled', 'btn', true));
    container.appendChild(make('issue2286-plain-enabled', 'btn', false));
    const downloads = document.createElement('div');
    downloads.className = 'q-downloads';
    downloads.appendChild(make('issue2286-download-disabled', 'btn', true));
    container.appendChild(downloads);
    document.body.appendChild(container);
  });

  // Each disabled one is faded, defaults its cursor, keeps pointer
  // events, and pointing at it changes neither background nor
  // border.
  const disabledCases = [
    { testid: 'issue2286-primary-disabled', classes: ['btn', 'btn-primary'] },
    { testid: 'issue2286-secondary-disabled', classes: ['btn', 'btn-secondary'] },
    { testid: 'issue2286-plain-disabled', classes: ['btn'] },
    { testid: 'issue2286-download-disabled', classes: ['btn'], inDownloads: true },
  ];
  for (const disabledCase of disabledCases) {
    const locator = page.locator('[data-testid="' + disabledCase.testid + '"]');
    await expect(locator).toBeVisible();
    await expect(locator).toBeDisabled();
    const className = await locator.evaluate((el) => el.className);
    for (const cls of disabledCase.classes) {
      expect(className.split(/\s+/)).toContain(cls);
    }
    if (disabledCase.inDownloads) {
      expect(await locator.evaluate((el) => !!el.closest('.q-downloads'))).toBe(true);
    }
    await pointerAway(page);
    const before = await readStyle(locator);
    expect(before.opacity).toBe('0.6');
    expect(before.cursor).toBe('default');
    expect(before.pointerEvents).toBe('auto');
    await hoverOn(page, locator);
    const after = await readStyle(locator);
    expect(after.backgroundColor).toBe(before.backgroundColor);
    expect(after.borderTopColor).toBe(before.borderTopColor);
    expect(after.borderColor).toBe(before.borderColor);
    expect(after.opacity).toBe('0.6');
    expect(after.cursor).toBe('default');
    expect(after.pointerEvents).toBe('auto');
  }

  // Each enabled one is full strength, keeps that while it has the
  // keyboard focus, and the primary and secondary change their
  // background when pointed at.
  const enabledCases = [
    { testid: 'issue2286-primary-enabled', classes: ['btn', 'btn-primary'], hoverChanges: true },
    { testid: 'issue2286-secondary-enabled', classes: ['btn', 'btn-secondary'], hoverChanges: true },
    { testid: 'issue2286-plain-enabled', classes: ['btn'], hoverChanges: false },
  ];
  for (const enabledCase of enabledCases) {
    const locator = page.locator('[data-testid="' + enabledCase.testid + '"]');
    await expect(locator).toBeVisible();
    await expect(locator).toBeEnabled();
    const className = await locator.evaluate((el) => el.className);
    for (const cls of enabledCase.classes) {
      expect(className.split(/\s+/)).toContain(cls);
    }
    await pointerAway(page);
    const before = await readStyle(locator);
    expect(before.opacity).toBe('1');
    expect(before.cursor).toBe('pointer');
    await locator.evaluate((el) => el.focus({ preventScroll: true }));
    await expect(locator).toBeFocused();
    expect((await readStyle(locator)).opacity).toBe('1');
    if (enabledCase.hoverChanges) {
      await pointerAway(page);
      const hoverBefore = await readStyle(locator);
      expect(hoverBefore.opacity).toBe('1');
      await hoverOn(page, locator);
      expect((await readStyle(locator)).backgroundColor).not.toBe(
        hoverBefore.backgroundColor,
      );
    }
  }

  expect(pageErrors).toEqual([]);
});
