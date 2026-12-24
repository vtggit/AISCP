// Proving spec for AIERP issue #2229 — the Push to ERP screen
// keeps the user's place through Shared.placeKeeper, the confirm
// question says what a push writes and asks for, and the keeper
// itself keeps places and focus across rebuilds.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with ONE page.route handler registered before
// bootAs: an admin signs in through bootAs from app/tests/session.js
// on #/writeback at 1440x900, and every page error is recorded.
// The pass then signs out and back in, checks the narrow width,
// exercises the keeper on page parts of its own, and ends as a
// non-admin after a full reload.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2229 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs, signIn } = require('./session');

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
  const rows = [];
  for (let i = 1; i <= 40; i += 1) rows.push(previewRow(i));
  return { count: 40, writable_count: 40, rows };
}

function historyRow(index) {
  return {
    written_at: '2026-12-10T10:00:00Z',
    item_code: 'HIST-' + index,
    site_code: 'MAIN',
    source_system: 'acumatica',
    before_reorder_point: index,
    after_reorder_point: index + 1,
    requested_reorder_point: null,
    outcome: 'written',
    written_by_name: 'Admin',
    error: null,
  };
}

function historyPayload() {
  const rows = [
    {
      written_at: '2026-12-12T10:00:00Z',
      item_code: 'H-1', site_code: 'MAIN', source_system: 'acumatica',
      before_reorder_point: 200, after_reorder_point: null,
      requested_reorder_point: 1275, outcome: 'failed',
      written_by_name: 'Admin', error: 'boom',
    },
    {
      written_at: '2026-12-11T10:00:00Z',
      item_code: 'H-2', site_code: 'MAIN', source_system: 'odoo',
      before_reorder_point: null, after_reorder_point: null,
      requested_reorder_point: 0, outcome: 'failed',
      written_by_name: 'Admin', error: 'boom',
    },
    {
      written_at: '2026-12-10T10:00:00Z',
      item_code: 'H-3', site_code: 'MAIN', source_system: 'acumatica',
      before_reorder_point: 100, after_reorder_point: null,
      requested_reorder_point: 150, outcome: 'pending',
      written_by_name: 'Admin', error: null,
    },
    {
      written_at: '2026-12-09T10:00:00Z',
      item_code: 'H-4', site_code: 'MAIN', source_system: 'acumatica',
      before_reorder_point: 10, after_reorder_point: null,
      requested_reorder_point: null, outcome: 'failed',
      written_by_name: 'Admin', error: 'boom',
    },
    {
      written_at: '2026-12-08T10:00:00Z',
      item_code: 'H-5', site_code: 'MAIN', source_system: 'acumatica',
      before_reorder_point: 20, after_reorder_point: 25,
      requested_reorder_point: null, outcome: 'written',
      written_by_name: 'Admin', error: null,
    },
    {
      written_at: '2026-12-07T10:00:00Z',
      item_code: 'H-6', site_code: 'MAIN', source_system: 'acumatica',
      before_reorder_point: 30, after_reorder_point: 30,
      requested_reorder_point: null, outcome: 'unchanged',
      written_by_name: 'Admin', error: null,
    },
  ];
  for (let i = 7; i <= 46; i += 1) rows.push(historyRow(i));
  return rows;
}

test('issue2229 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });

  const ctrl = {
    holdPreview: false,
    holdHistory: false,
    heldPreview: [],
    heldHistory: [],
    holdConfirm: false,
    heldConfirm: [],
    confirmNext: null,
    confirmBodies: [],
    previewGets: 0,
    historyGets: 0,
  };

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'GET' && path === '/api/parameter-writeback/preview') {
      ctrl.previewGets += 1;
      if (ctrl.holdPreview) {
        ctrl.heldPreview.push(route);
        return;
      }
      return route.fulfill({ status: 200, json: previewPayload() });
    }
    if (request.method() === 'GET' && path === '/api/parameter-writeback/history') {
      ctrl.historyGets += 1;
      if (ctrl.holdHistory) {
        ctrl.heldHistory.push(route);
        return;
      }
      return route.fulfill({ status: 200, json: historyPayload() });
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
      ctrl.confirmBodies.push(body);
      if (ctrl.holdConfirm) {
        ctrl.heldConfirm.push({ route, body });
        return;
      }
      if (ctrl.confirmNext) {
        const next = ctrl.confirmNext;
        ctrl.confirmNext = null;
        return route.fulfill(next);
      }
      const items = body && Array.isArray(body.items) ? body.items : [];
      return route.fulfill({
        status: 200,
        json: {
          results: items.map((item) => ({
            item_code: item.item_code,
            site_code: item.site_code,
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
  const histRows = page.locator('[data-testid="writeback-history"] tbody tr');
  const refresh = page.locator('[data-testid="writeback-refresh"]');
  const pushBtn = page.locator('[data-testid="writeback-push"]');
  const confirmPanel = page.locator('[data-testid="writeback-confirm-panel"]');
  const confirmMsg = confirmPanel.locator('.wb-confirm-msg');
  const confirmBtn = page.locator('[data-testid="writeback-confirm"]');
  const cancelBtn = page.locator('[data-testid="writeback-cancel"]');
  const selectOf = (row) => row.locator('[data-testid="writeback-select"]');

  const readScrolls = async () =>
    page.evaluate(() => {
      const out = document.querySelector('.wb-outstanding .wb-table-region');
      const hist = document.querySelector('.wb-history .wb-table-region');
      if (!out || !hist) return null;
      return {
        outTop: out.scrollTop,
        outLeft: out.scrollLeft,
        histTop: hist.scrollTop,
        histLeft: hist.scrollLeft,
      };
    });

  await expect(rows).toHaveCount(40);
  await expect(histRows).toHaveCount(46);

  // The first six history rows: the asked-for figures, the pending
  // badge, and the plain readings for the other outcomes.
  await expect(histRows.nth(0).locator('td').nth(2)).toHaveText('200 → 1,275 asked for');
  await expect(histRows.nth(1).locator('td').nth(2)).toHaveText('— → 0 asked for');
  await expect(histRows.nth(2).locator('td').nth(2)).toHaveText('100 → 150 asked for');
  await expect(histRows.nth(2).locator('td').nth(3)).toHaveText('No answer yet');
  const pendingBadge = histRows.nth(2).locator('td').nth(3).locator('span');
  await expect(pendingBadge).toHaveClass(/wb-badge--pending/);
  await expect(histRows.nth(3).locator('td').nth(2)).toHaveText('10 → —');
  await expect(histRows.nth(4).locator('td').nth(2)).toHaveText('20 → 25');
  await expect(histRows.nth(5).locator('td').nth(2)).toHaveText('30 → 30');

  // Scroll both tables, then tick the thirtieth row with the space
  // bar: the box is ticked, keeps the focus, and both tables stand.
  await page.evaluate(() => {
    const out = document.querySelector('.wb-outstanding .wb-table-region');
    const hist = document.querySelector('.wb-history .wb-table-region');
    if (out) { out.scrollTop = 180; out.scrollLeft = 0; }
    if (hist) { hist.scrollTop = 140; hist.scrollLeft = 0; }
  });
  const placed = await readScrolls();
  expect(placed.outTop).toBeGreaterThan(0);
  expect(placed.histTop).toBeGreaterThan(0);
  const scroll30 = { outTop: placed.outTop, outLeft: placed.outLeft, histTop: placed.histTop, histLeft: placed.histLeft };

  const check30 = selectOf(rows.nth(29));
  await check30.evaluate((el) => el.focus({ preventScroll: true }));
  await expect(check30).toBeFocused();
  await page.keyboard.press(' ');
  await expect(check30).toBeChecked();
  await expect(check30).toBeFocused();
  await expect.poll(readScrolls).toEqual(scroll30);

  // Refresh with both reads held back: the placeholder shows and
  // the button is disabled; once the answers are there the button
  // has the focus again, the row is still ticked, and both tables
  // are back in their places.
  ctrl.holdPreview = true;
  ctrl.holdHistory = true;
  await refresh.click();
  await expect(page.locator('.wb-outstanding .skel').first()).toBeVisible();
  await expect(refresh).toBeDisabled();
  ctrl.holdPreview = false;
  ctrl.holdHistory = false;
  ctrl.heldPreview.shift().fulfill({ status: 200, json: previewPayload() });
  ctrl.heldHistory.shift().fulfill({ status: 200, json: historyPayload() });
  await expect(rows).toHaveCount(40);
  await expect(refresh).toBeEnabled();
  await expect(refresh).toBeFocused();
  await expect(check30).toBeChecked();
  await expect.poll(readScrolls).toEqual(scroll30);

  // The panel for one item-site; Push keeps the focus when the
  // panel opens and gets it back after Cancel; nothing was sent.
  await pushBtn.click();
  await expect(confirmPanel).toBeVisible();
  await expect(confirmMsg).toHaveText(
    "Write the reorder point and max of 1 item-site into the ERP? This changes the ERP's planning parameters.",
  );
  await expect(pushBtn).toBeFocused();
  expect(ctrl.confirmBodies).toEqual([]);
  await cancelBtn.click();
  await expect(confirmPanel).toHaveCount(0);
  await expect(pushBtn).toBeFocused();
  expect(ctrl.confirmBodies).toEqual([]);

  // A push of two rows, held back: the running line and its role,
  // both buttons disabled. After the answer the results have the
  // focus, also while the lists are read again and after that,
  // and both tables are in their places.
  await selectOf(rows.nth(30)).evaluate((el) => {
    el.checked = true;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await expect(selectOf(rows.nth(30))).toBeChecked();
  const scrollAfterSecond = await readScrolls();
  ctrl.holdConfirm = true;
  await pushBtn.click();
  await confirmBtn.click();
  await expect(confirmMsg).toHaveText(
    'Writing the reorder point and max of 2 item-sites into the ERP. This can take a minute.',
  );
  await expect(confirmMsg).toHaveAttribute('role', 'status');
  await expect(confirmBtn).toBeDisabled();
  await expect(cancelBtn).toBeDisabled();
  const previewGetsBefore = ctrl.previewGets;
  const historyGetsBefore = ctrl.historyGets;
  ctrl.holdConfirm = false;
  const held = ctrl.heldConfirm.shift();
  ctrl.heldConfirm.length = 0;
  await held.route.fulfill({
    status: 200,
    json: {
      results: held.body.items.map((item) => ({
        item_code: item.item_code,
        site_code: item.site_code,
        outcome: 'written',
        reason: null,
      })),
      written: held.body.items.length,
      unchanged: 0,
      failed: 0,
      skipped: 0,
    },
  });
  expect(ctrl.confirmBodies).toEqual([
    {
      items: [
        { item_code: 'ITEM-30', site_code: 'MAIN' },
        { item_code: 'ITEM-31', site_code: 'MAIN' },
      ],
    },
  ]);
  const results = page.locator('[data-testid="writeback-results"]');
  await expect(results).toBeFocused();
  await expect.poll(() => ctrl.previewGets).toBeGreaterThan(previewGetsBefore);
  await expect.poll(() => ctrl.historyGets).toBeGreaterThan(historyGetsBefore);
  await expect(rows).toHaveCount(40);
  await expect(results).toBeFocused();
  await expect.poll(readScrolls).toEqual(scrollAfterSecond);

  // A push that fails leaves the focus on the error line. During
  // another one the focus moves to a check box, and it stays there.
  ctrl.confirmNext = { status: 500, json: { detail: 'boom' } };
  await pushBtn.click();
  await confirmBtn.click();
  const pushError = page.locator('[data-testid="writeback-push-error"]');
  await expect(pushError).toBeFocused();
  await expect(pushError).toHaveText('The push could not be completed.');

  ctrl.holdConfirm = true;
  await pushBtn.click();
  await confirmBtn.click();
  await selectOf(rows.nth(0)).evaluate((el) => el.focus({ preventScroll: true }));
  ctrl.holdConfirm = false;
  ctrl.heldConfirm.shift().route.fulfill({ status: 500, json: { detail: 'boom' } });
  await expect(selectOf(rows.nth(0))).toBeFocused();
  await expect(pushError).toHaveText('The push could not be completed.');

  // A sign-out while Refresh waits for its answers, both tables
  // scrolled, and a sign-in: both tables stand at their tops once
  // the lists are there, and nothing on the screen has the focus.
  await page.evaluate(() => {
    const out = document.querySelector('.wb-outstanding .wb-table-region');
    const hist = document.querySelector('.wb-history .wb-table-region');
    if (out) out.scrollTop = 200;
    if (hist) hist.scrollTop = 160;
  });
  ctrl.holdPreview = true;
  ctrl.holdHistory = true;
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await page.click('#signout-button');
  await expect(page.locator('#signin-form')).toBeVisible();
  ctrl.holdPreview = false;
  ctrl.holdHistory = false;
  ctrl.heldPreview.shift().fulfill({ status: 200, json: previewPayload() });
  ctrl.heldHistory.shift().fulfill({ status: 200, json: historyPayload() });
  await signIn(page, { token: 'dev-admin-token', username: 'ca-admin' });
  await expect(rows).toHaveCount(40);
  await expect.poll(readScrolls).toEqual({ outTop: 0, outLeft: 0, histTop: 0, histLeft: 0 });
  const activeIsBody = await page.evaluate(
    () => document.activeElement === document.body,
  );
  expect(activeIsBody).toBe(true);

  // At 390x844 both tables also keep their place across, and the
  // page is no wider than the window.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const out = document.querySelector('.wb-outstanding .wb-table-region');
    const hist = document.querySelector('.wb-history .wb-table-region');
    if (out) { out.scrollTop = 120; out.scrollLeft = 80; }
    if (hist) { hist.scrollTop = 100; hist.scrollLeft = 70; }
  });
  const narrow = await readScrolls();
  expect(narrow.outLeft).toBeGreaterThan(0);
  expect(narrow.histLeft).toBeGreaterThan(0);
  await refresh.click();
  await expect(rows).toHaveCount(40);
  await expect.poll(readScrolls).toEqual(narrow);
  const fit = await page.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(fit.doc).toBeLessThanOrEqual(390);
  expect(fit.body).toBeLessThanOrEqual(390);

  /* ----------------- the helper's places, on its own ---------------- */
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    const old = document.getElementById('k-root');
    if (old) old.remove();
    const root = document.createElement('section');
    root.id = 'k-root';
    root.style.cssText = 'height:520px;width:900px;background:white;overflow:hidden;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '.k-box', ['.k-side']);
    function build(opts) {
      root.textContent = '';
      if (opts.skel) {
        const skel = document.createElement('div');
        skel.className = 'skel k-skel';
        root.appendChild(skel);
      }
      const heights = { tall: 600, mid: 200, short: 40 };
      const make = (cls, list) => {
        const box = document.createElement('div');
        box.className = cls;
        box.setAttribute('data-list', list);
        box.style.cssText = 'height:90px;width:220px;overflow:auto;margin:6px;';
        const inner = document.createElement('div');
        inner.style.cssText = 'height:' + heights[opts.mode] + 'px;width:600px;';
        box.appendChild(inner);
        root.appendChild(box);
      };
      make('k-box', opts.lists[0]);
      make('k-box', opts.lists[1]);
      make('k-side', opts.lists[2]);
    }
    window.__kRedraw = (opts) => redraw(() => build(opts), opts.key);
    window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'tall' });
  });
  const readK = async () =>
    page.evaluate(() => {
      const boxes = document.querySelectorAll('#k-root .k-box, #k-root .k-side');
      if (boxes.length < 3) return null;
      return Array.from(boxes).map((box) => [box.scrollTop, box.scrollLeft]);
    });
  const setK = (values) =>
    page.evaluate((vals) => {
      const boxes = document.querySelectorAll('#k-root .k-box, #k-root .k-side');
      vals.forEach((pair, i) => {
        if (boxes[i]) { boxes[i].scrollTop = pair[0]; boxes[i].scrollLeft = pair[1]; }
      });
    }, values);

  await setK([[120, 80], [60, 40], [90, 30]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'tall' }));
  await expect.poll(readK).toEqual([[120, 80], [60, 40], [90, 30]]);

  // No room, twice: each box stands as near its place as it has
  // room for while the list is short, and comes back as soon as
  // a redraw leaves room for it.
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'short' }));
  await expect.poll(readK).toEqual([[0, 80], [0, 40], [0, 30]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'short' }));
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'tall' }));
  await expect.poll(readK).toEqual([[120, 80], [60, 40], [90, 30]]);

  // A box the user scrolls in between stays where they put it.
  await setK([[50, 20], [90, 60], [40, 10]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'mid' }));
  await setK([[30, 15], [90, 60], [40, 10]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'a', 'a'], mode: 'tall' }));
  await expect.poll(readK).toEqual([[30, 15], [90, 60], [40, 10]]);

  // Another data-list sends only its own box to the top.
  await page.evaluate(() => window.__kRedraw({ key: 'k1', lists: ['a', 'b', 'a'], mode: 'tall' }));
  await expect.poll(readK).toEqual([[30, 15], [0, 0], [40, 10]]);

  // Another key sends only the first selector's boxes to the top,
  // with a placeholder in between.
  await setK([[30, 15], [70, 25], [40, 10]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k2', lists: ['a', 'b', 'a'], mode: 'short', skel: true }));
  await page.evaluate(() => window.__kRedraw({ key: 'k2', lists: ['a', 'b', 'a'], mode: 'tall' }));
  await expect.poll(readK).toEqual([[0, 0], [0, 0], [40, 10]]);

  // A hidden part loses nothing.
  await setK([[88, 44], [66, 22], [55, 11]]);
  await page.evaluate(() => window.__kRedraw({ key: 'k2', lists: ['a', 'b', 'a'], mode: 'tall' }));
  await page.evaluate(() => {
    document.getElementById('k-root').style.display = 'none';
    window.__kRedraw({ key: 'k2', lists: ['a', 'b', 'a'], mode: 'tall' });
    document.getElementById('k-root').style.display = '';
    window.__kRedraw({ key: 'k2', lists: ['a', 'b', 'a'], mode: 'tall' });
  });
  await expect.poll(readK).toEqual([[88, 44], [66, 22], [55, 11]]);

  // A root that scrolls itself keeps its place in the same way.
  await page.evaluate(() => {
    const old = document.getElementById('k-self-root');
    if (old) old.remove();
    const root = document.createElement('section');
    root.id = 'k-self-root';
    root.className = 'k-self';
    root.style.cssText = 'height:90px;width:300px;overflow:auto;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '.k-self');
    window.__selfRedraw = () => redraw(() => {
      root.textContent = '';
      const inner = document.createElement('div');
      inner.style.cssText = 'height:600px;width:600px;';
      root.appendChild(inner);
    }, 'self');
    window.__selfRedraw();
  });
  await page.evaluate(() => {
    const el = document.getElementById('k-self-root');
    el.scrollTop = 80; el.scrollLeft = 60;
  });
  await page.evaluate(() => window.__selfRedraw());
  const selfScroll = await page.evaluate(() => {
    const el = document.getElementById('k-self-root');
    return el ? [el.scrollTop, el.scrollLeft] : null;
  });
  expect(selfScroll).toEqual([80, 60]);

  // A box around the root keeps its place, and a redraw of the
  // hidden root leaves it where it is.
  await page.evaluate(() => {
    const old = document.getElementById('k-wrap');
    if (old) old.remove();
    const wrap = document.createElement('div');
    wrap.id = 'k-wrap';
    wrap.className = 'k-wrap';
    wrap.style.cssText = 'height:90px;width:300px;overflow:auto;background:white;overflow-anchor:none;';
    const root = document.createElement('section');
    root.id = 'k-inner-root';
    root.style.cssText = 'height:400px;width:600px;';
    wrap.appendChild(root);
    const spacer = document.createElement('div');
    spacer.style.cssText = 'height:400px;width:600px;';
    wrap.appendChild(spacer);
    document.body.appendChild(wrap);
    const redraw = window.Shared.placeKeeper(root, '.k-wrap');
    window.__wrapRedraw = () => redraw(() => {
      root.textContent = '';
      root.appendChild(document.createElement('div'));
    }, 'wrap');
    window.__wrapRedraw();
  });
  await page.evaluate(() => { document.getElementById('k-wrap').scrollTop = 70; });
  await page.evaluate(() => window.__wrapRedraw());
  expect(await page.evaluate(() => document.getElementById('k-wrap').scrollTop)).toBe(70);
  await page.evaluate(() => {
    document.getElementById('k-inner-root').style.display = 'none';
    window.__wrapRedraw();
    document.getElementById('k-inner-root').style.display = '';
  });
  expect(await page.evaluate(() => document.getElementById('k-wrap').scrollTop)).toBe(70);

  // After forgetPlaces while the part is hidden, and a redraw
  // there, a box that no redraw ever replaces stands at its top
  // once the part shows again; then it keeps its place as before.
  await page.evaluate(() => { document.getElementById('k-self-root').scrollTop = 80; });
  await page.evaluate(() => {
    document.getElementById('k-self-root').style.display = 'none';
    window.Shared.forgetPlaces();
    window.__selfRedraw();
    document.getElementById('k-self-root').style.display = '';
    window.__selfRedraw();
  });
  expect(await page.evaluate(() => document.getElementById('k-self-root').scrollTop)).toBe(0);
  await page.evaluate(() => { document.getElementById('k-self-root').scrollTop = 55; });
  await page.evaluate(() => window.__selfRedraw());
  expect(await page.evaluate(() => document.getElementById('k-self-root').scrollTop)).toBe(55);

  /* ----------------- the helper's focus, on its own ---------------- */
  // The nearest part takes it, keeps it when it is drawn again,
  // and hands it on to the part around it and at last to the root.
  await page.evaluate(() => {
    const old = document.getElementById('f-chain');
    if (old) old.remove();
    const root = document.createElement('section');
    root.id = 'f-chain';
    root.style.cssText = 'height:300px;width:600px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-chain');
    const btn = (testid) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', testid);
      b.textContent = testid;
      return b;
    };
    window.__chainRedraw = (opts) => redraw(() => {
      root.textContent = '';
      if (opts.showOuter) {
        const outer = document.createElement('div');
        outer.id = 'outer';
        if (opts.showInner) {
          const inner = document.createElement('div');
          inner.setAttribute('data-testid', 'inner');
          if (opts.showTarget) inner.appendChild(btn('target'));
          outer.appendChild(inner);
        }
        outer.appendChild(btn('outer-btn'));
        root.appendChild(outer);
      }
      if (opts.showRootBtn) root.appendChild(btn('root-btn'));
    }, 'chain');
    window.__chainRedraw({ showTarget: true, showInner: true, showOuter: true, showRootBtn: true });
  });
  const focusTestid = (rootId, testid) =>
    page.evaluate(([rid, tid]) => {
      const el = document.querySelector('#' + rid + ' [data-testid="' + tid + '"]');
      if (el) el.focus({ preventScroll: true });
      return !!el;
    }, [rootId, testid]);
  const activeTestid = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      return el ? el.getAttribute('data-testid') : null;
    });
  await focusTestid('f-chain', 'outer-btn');
  await page.evaluate(() => window.__chainRedraw({ showTarget: true, showInner: true, showOuter: true, showRootBtn: true }));
  await expect(page.locator('#f-chain [data-testid="outer-btn"]')).toBeFocused();
  await focusTestid('f-chain', 'target');
  await page.evaluate(() => window.__chainRedraw({ showTarget: true, showInner: true, showOuter: true, showRootBtn: true }));
  await expect(page.locator('#f-chain [data-testid="target"]')).toBeFocused();
  await page.evaluate(() => window.__chainRedraw({ showTarget: false, showInner: true, showOuter: true, showRootBtn: true }));
  await expect(page.locator('#f-chain [data-testid="inner"]')).toBeFocused();
  await page.evaluate(() => window.__chainRedraw({ showTarget: false, showInner: false, showOuter: true, showRootBtn: true }));
  await expect(page.locator('#f-chain [data-testid="outer-btn"]')).toBeFocused();
  await page.evaluate(() => window.__chainRedraw({ showTarget: false, showInner: false, showOuter: false, showRootBtn: false }));
  await expect(page.locator('#f-chain')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-chain').remove());

  // While a placeholder shows nothing has it, and the control
  // gets it back.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-ph';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-ph');
    window.__phRedraw = (skel) => redraw(() => {
      root.textContent = '';
      if (skel) {
        const s = document.createElement('div');
        s.className = 'skel';
        root.appendChild(s);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('data-testid', 'ph-btn');
        root.appendChild(b);
      }
    }, 'ph');
    window.__phRedraw(false);
  });
  await focusTestid('f-ph', 'ph-btn');
  await page.evaluate(() => window.__phRedraw(true));
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.evaluate(() => window.__phRedraw(false));
  await expect(page.locator('#f-ph [data-testid="ph-btn"]')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-ph').remove());

  // A named element takes it only when the control is gone or
  // disabled, and only once.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-pass';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-pass');
    window.__passRedrawFn = redraw;
    const btn = (testid) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', testid);
      return b;
    };
    window.__passRedraw = (present, disabled) => redraw(() => {
      root.textContent = '';
      if (present) {
        const target = btn('target');
        target.disabled = disabled;
        root.appendChild(target);
      }
      root.appendChild(btn('named'));
      root.appendChild(btn('other'));
    }, 'pass');
    window.__passRedraw(true, false);
  });
  await focusTestid('f-pass', 'target');
  await page.evaluate(() => {
    window.__passRedrawFn.passOn('[data-testid="named"]');
    window.__passRedraw(true, false);
  });
  await expect(page.locator('#f-pass [data-testid="target"]')).toBeFocused();
  await focusTestid('f-pass', 'target');
  await page.evaluate(() => {
    window.__passRedrawFn.passOn('[data-testid="named"]');
    window.__passRedraw(false, false);
  });
  await expect(page.locator('#f-pass [data-testid="named"]')).toBeFocused();
  await focusTestid('f-pass', 'other');
  await page.evaluate(() => window.__passRedraw(false, false));
  await expect(page.locator('#f-pass [data-testid="other"]')).toBeFocused();
  await page.evaluate(() => window.__passRedraw(true, false));
  await focusTestid('f-pass', 'target');
  await page.evaluate(() => {
    window.__passRedrawFn.passOn('[data-testid="named"]');
    window.__passRedraw(true, true);
  });
  await expect(page.locator('#f-pass [data-testid="named"]')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-pass').remove());

  // "Cancel" leads back to the button pressed before it, and
  // "Retry" does not lead out of its part.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-cancel';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-cancel');
    const btn = (testid) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', testid);
      return b;
    };
    window.__cancelRedraw = (showCancel) => redraw(() => {
      root.textContent = '';
      const form = document.createElement('div');
      form.id = 'form1';
      form.appendChild(btn('open'));
      if (showCancel) form.appendChild(btn('cancel'));
      root.appendChild(form);
    }, 'cancel');
    window.__cancelRedraw(true);
  });
  await focusTestid('f-cancel', 'open');
  await page.evaluate(() => window.__cancelRedraw(true));
  await focusTestid('f-cancel', 'cancel');
  await page.evaluate(() => window.__cancelRedraw(false));
  await expect(page.locator('#f-cancel [data-testid="open"]')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-cancel').remove());

  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-retry';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-retry');
    const btn = (testid) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', testid);
      return b;
    };
    window.__retryRedraw = (showRetry) => redraw(() => {
      root.textContent = '';
      root.appendChild(btn('outside'));
      const err = document.createElement('div');
      err.id = 'err1';
      if (showRetry) err.appendChild(btn('retry'));
      root.appendChild(err);
    }, 'retry');
    window.__retryRedraw(true);
  });
  await focusTestid('f-retry', 'outside');
  await page.evaluate(() => window.__retryRedraw(true));
  await focusTestid('f-retry', 'retry');
  await page.evaluate(() => window.__retryRedraw(false));
  await expect(page.locator('#f-retry #err1')).toBeFocused();
  await expect(page.locator('#f-retry [data-testid="outside"]')).not.toBeFocused();
  await page.evaluate(() => document.getElementById('f-retry').remove());

  // With two lists: the row now in the place of a lost one takes
  // it, also when the other list has grown; after the last row the
  // one before it; in a list without rows the list itself.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-lists';
    root.style.cssText = 'height:300px;width:600px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-lists');
    window.__listsRedraw = (aRows, bRows) => redraw(() => {
      root.textContent = '';
      const makeList = (id, values) => {
        const list = document.createElement('div');
        list.id = id;
        values.forEach((value) => {
          const row = document.createElement('div');
          row.setAttribute('data-row', value);
          const b = document.createElement('button');
          b.type = 'button';
          b.setAttribute('data-testid', 'list-btn');
          row.appendChild(b);
          list.appendChild(row);
        });
        root.appendChild(list);
      };
      makeList('list-a', aRows);
      makeList('list-b', bRows);
    }, 'lists');
    window.__listsRedraw(['a1', 'a2', 'a3'], ['b1', 'b2']);
  });
  const focusRowButton = (listId, row) =>
    page.evaluate(([lid, r]) => {
      const el = document.querySelector('#' + lid + ' [data-row="' + r + '"] button');
      if (el) el.focus({ preventScroll: true });
      return !!el;
    }, [listId, row]);
  await focusRowButton('list-a', 'a2');
  await page.evaluate(() => window.__listsRedraw(['a1', 'a2', 'a3'], ['b1', 'b2']));
  await expect(page.locator('#f-lists #list-a [data-row="a2"] button')).toBeFocused();
  await page.evaluate(() => window.__listsRedraw(['a1', 'a3'], ['b1', 'b2', 'b3']));
  await expect(page.locator('#f-lists #list-a [data-row="a3"]')).toBeFocused();
  await page.evaluate(() => window.__listsRedraw(['a1', 'a2'], ['b1', 'b2', 'b3']));
  await expect(page.locator('#f-lists #list-a [data-row="a2"]')).toBeFocused();
  await page.evaluate(() => window.__listsRedraw(['a1', 'a2'], ['b1', 'b2']));
  await focusRowButton('list-a', 'a1');
  await page.evaluate(() => window.__listsRedraw([], ['b1', 'b2']));
  await expect(page.locator('#f-lists #list-a')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-lists').remove());

  // With two forms that have a field of the same name, the right
  // one keeps the focus.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-forms';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-forms');
    window.__formsRedraw = () => redraw(() => {
      root.textContent = '';
      ['form-one', 'form-two'].forEach((id) => {
        const form = document.createElement('form');
        form.id = id;
        const input = document.createElement('input');
        input.type = 'text';
        input.name = 'field';
        form.appendChild(input);
        root.appendChild(form);
      });
    }, 'forms');
    window.__formsRedraw();
  });
  await page.locator('#f-forms #form-two input').evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => window.__formsRedraw());
  await expect(page.locator('#f-forms #form-two input')).toBeFocused();
  await expect(page.locator('#f-forms #form-one input')).not.toBeFocused();
  await page.evaluate(() => document.getElementById('f-forms').remove());

  // A button disabled where it stands loses the focus to nobody,
  // and has it again once enabled; with forgetPlaces in between
  // it does not.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-dis';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-dis');
    window.__disRedraw = (disabled) => redraw(() => {
      root.textContent = '';
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', 'dis-btn');
      b.disabled = disabled;
      root.appendChild(b);
    }, 'dis');
    window.__disRedraw(false);
  });
  await focusTestid('f-dis', 'dis-btn');
  await page.evaluate(() => window.__disRedraw(true));
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await page.evaluate(() => window.__disRedraw(false));
  await expect(page.locator('#f-dis [data-testid="dis-btn"]')).toBeFocused();
  await focusTestid('f-dis', 'dis-btn');
  await page.evaluate(() => window.__disRedraw(true));
  await page.evaluate(() => window.Shared.forgetPlaces());
  await page.evaluate(() => window.__disRedraw(false));
  await expect(page.locator('#f-dis [data-testid="dis-btn"]')).not.toBeFocused();
  await page.evaluate(() => document.getElementById('f-dis').remove());

  // A control that has the focus at the first redraw after
  // forgetPlaces keeps it.
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-forget';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-forget');
    window.__forgetRedraw = () => redraw(() => {
      root.textContent = '';
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-testid', 'forget-btn');
      root.appendChild(b);
    }, 'forget');
    window.__forgetRedraw();
  });
  await focusTestid('f-forget', 'forget-btn');
  await page.evaluate(() => window.Shared.forgetPlaces());
  await page.evaluate(() => window.__forgetRedraw());
  await expect(page.locator('#f-forget [data-testid="forget-btn"]')).toBeFocused();
  await page.evaluate(() => document.getElementById('f-forget').remove());

  /* ------------------------------ a number ------------------------------ */
  await page.evaluate(() => {
    const root = document.createElement('section');
    root.id = 'f-num';
    root.style.cssText = 'height:200px;width:400px;background:white;';
    document.body.appendChild(root);
    const redraw = window.Shared.placeKeeper(root, '#f-num');
    window.__numRedraw = (value) => redraw(() => {
      root.textContent = '';
      const input = document.createElement('input');
      input.type = 'number';
      input.id = 'num-input';
      input.value = value;
      root.appendChild(input);
      const note = document.createElement('span');
      note.textContent = 'n';
      root.appendChild(note);
    }, 'num');
    window.__numRedrawPreserve = () => redraw(() => {
      const note = root.querySelector('span');
      if (note) note.textContent = 'm';
    }, 'num');
    window.__numRedraw('12');
  });
  const numInput = page.locator('#f-num #num-input');
  await numInput.evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => window.__numRedraw('12'));
  await page.keyboard.type('50');
  await expect(numInput).toHaveValue('1250');
  await page.keyboard.press('ArrowLeft');
  await page.evaluate(() => window.__numRedrawPreserve());
  await page.keyboard.type('9');
  await expect(numInput).toHaveValue('12590');
  await page.evaluate(() => document.getElementById('f-num').remove());

  /* ------------------------------ viewer ------------------------------ */
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto('/?viewer=1#/writeback');
  await bootAs(page, '/#/writeback', 'user');
  await expect(rows).toHaveCount(40);
  await expect(histRows).toHaveCount(46);
  await expect(page.locator('[data-testid="writeback-push"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="writeback-select"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="writeback-admin-note"]')).toBeVisible();

  expect(pageErrors).toEqual([]);
});
