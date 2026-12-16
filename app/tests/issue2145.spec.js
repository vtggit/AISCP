// Proving spec for AIERP issue #2145 — the Releases view's
// (#/releases) empty body: with no orders at all in the answer,
// whichever chip is selected, the body holds the shared empty state
// alone — its heading "Nothing has been released to the ERP yet",
// its sentence and its link to the Order plan, the bar (the chips
// and Refresh) still above it — and the state's link opens the
// Order plan without a page reload. With orders but the selected
// chip matching none of them, the body holds the chip's own note
// ("No orders are <chip label, lower-cased>.") instead.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/aggregate/releases answers what the pass sets
// next and is counted; GET /api/supply-plan/transfers/release/audit
// and GET /api/standing-grants answer []; GET
// /api/standing-grants/runs answers {"runs": []}; GET /api/settings
// answers []; every other call — and every call that is not a GET —
// answers 404 {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/releases at 1440x900, and it records
// every page error: it checks the empty state with no orders at all
// and proves it fills and centres the body, follows the state's
// link to the Order plan without a reload, brings back one
// awaiting-approval order (the table shows, the state does not),
// selects a chip that matches none (the chip's note shows, no state
// and no link), and Refreshes with that chip selected and the
// answer empty again (the chip stays pressed, the state shows
// alone). The page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2145 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test('issue2145 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The orders the test sets; at first there are none, and the
  // answer's counts follow them: the number awaiting approval, and
  // 0 late, partly received and received.
  const orders = [];
  const releasesAnswer = { status: 200, json: null };
  const setReleasesAnswer = () => {
    releasesAnswer.json = {
      as_of: '2026-10-22',
      orders: orders.slice(),
      counts: {
        awaiting_approval: orders.filter(
          (order) => order && order.state === 'awaiting_approval',
        ).length,
        late: 0,
        partly_received: 0,
        received: 0,
      },
    };
  };
  setReleasesAnswer();

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  const reads = { releases: 0 };
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/aggregate/releases') {
      reads.releases += 1;
      return route.fulfill(releasesAnswer);
    }
    if (request.method() === 'GET' && url.pathname === '/api/supply-plan/transfers/release/audit') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/standing-grants') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/standing-grants/runs') {
      return route.fulfill({ status: 200, json: { runs: [] } });
    }
    if (request.method() === 'GET' && url.pathname === '/api/settings') {
      return route.fulfill({ status: 200, json: [] });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/releases', 'admin');

  const body = page.locator('#releases-root .rl-body');
  const state = body.locator('[data-testid="releases-empty"]');
  const table = page.locator('[data-testid="releases-table"]');
  const chips = page.locator('[data-testid="releases-filter"]');
  const refresh = page.locator('[data-testid="releases-refresh"]');
  const lateChip = chips.locator('button[data-state="late"]');

  // The body's children, each read as its test id or else its first
  // class.
  const bodyChildren = () =>
    page.evaluate(() =>
      Array.from(document.querySelector('#releases-root .rl-body').children).map(
        (child) =>
          child.getAttribute('data-testid') ||
          String(child.className).split(/\s+/).filter(Boolean)[0],
      ),
    );

  /* ------------ no orders at all: the empty state ------------ */
  // The orders have been read, and the state shows.
  await expect.poll(() => reads.releases).toBeGreaterThanOrEqual(1);
  await expect(state).toBeVisible();
  await expect(state).toHaveClass('empty-state');
  await expect(state.locator('h2.empty-state-title')).toHaveText(
    'Nothing has been released to the ERP yet',
  );
  await expect(state.locator('p.empty-state-text')).toHaveText(
    'A purchase order appears here once it is released from the Order plan, with where it stands in the ERP.',
  );
  await expect(state.locator('a')).toHaveCount(1);
  const link = state.locator('a.empty-state-link');
  await expect(link).toHaveClass('empty-state-link');
  await expect(link).toHaveAttribute('href', '#/orders');
  await expect(link).toHaveText('Open the Order plan');
  // The body holds the state alone, polled until it holds.
  await expect.poll(bodyChildren).toEqual(['releases-empty']);
  await expect(table).toHaveCount(0);
  // The bar stays above the body: the chips and Refresh are
  // visible.
  await expect(chips).toBeVisible();
  await expect(refresh).toBeVisible();
  expect(pageErrors).toEqual([]);

  // The state fills the body: the body is more than 150 px tall, the
  // state is more than 90% of it, and its parts, taken together, are
  // centred within 10% across the body and within 10% down it.
  const fills = await page.evaluate(() => {
    const body = document.querySelector('#releases-root .rl-body');
    const stateEl = body.querySelector('[data-testid="releases-empty"]');
    const parts = Array.from(
      stateEl.querySelectorAll(
        'h2.empty-state-title, p.empty-state-text, a.empty-state-link',
      ),
    );
    const bodyRect = body.getBoundingClientRect();
    const stateRect = stateEl.getBoundingClientRect();
    let top = Infinity;
    let left = Infinity;
    let bottom = -Infinity;
    let right = -Infinity;
    for (const part of parts) {
      const rect = part.getBoundingClientRect();
      top = Math.min(top, rect.top);
      left = Math.min(left, rect.left);
      bottom = Math.max(bottom, rect.bottom);
      right = Math.max(right, rect.right);
    }
    return {
      bodyHeight: bodyRect.height,
      stateShare: stateRect.height / bodyRect.height,
      offAcross:
        Math.abs((left + right) / 2 - (bodyRect.left + bodyRect.width / 2)) /
        bodyRect.width,
      offDown:
        Math.abs((top + bottom) / 2 - (bodyRect.top + bodyRect.height / 2)) /
        bodyRect.height,
    };
  });
  expect(fills.bodyHeight).toBeGreaterThan(150);
  expect(fills.stateShare).toBeGreaterThan(0.9);
  expect(fills.offAcross).toBeLessThan(0.1);
  expect(fills.offDown).toBeLessThan(0.1);
  expect(pageErrors).toEqual([]);

  /* --------------- the link: the Order plan, no reload ------------ */
  // A marker set on window must survive the click: the link is a
  // hash route, not a page load.
  await page.evaluate(() => {
    window.__issue2145Marker = true;
  });
  await link.click();
  await expect(page.locator('#view-orders')).toBeVisible();
  await expect(page.locator('#view-orders')).toHaveClass(/is-active/);
  expect(page.url()).toContain('#/orders');
  expect(await page.evaluate(() => window.__issue2145Marker)).toBe(true);
  expect(pageErrors).toEqual([]);

  /* ---------------- one order: the table shows, no state ---------- */
  orders.push({
    order_nbr: 'PO003068',
    state: 'awaiting_approval',
    supplier_name: 'ConGo Tooling',
    vendor_code: 'CONGOODTOL',
    warehouse_code: 'WHOLESALE',
    released_at: '2026-10-21T22:41:07Z',
    actor: 'jason',
    value: '797380.24',
    promised_on: '2026-10-24',
    days_waiting: 1,
    lines: [],
  });
  setReleasesAnswer();
  const readsBeforeOrder = reads.releases;
  await page.click('.nav-btn[data-view="releases"]');
  await expect(page.locator('#view-releases')).toBeVisible();
  // Going back to #/releases reads the answer again.
  await expect.poll(() => reads.releases).toBe(readsBeforeOrder + 1);
  await expect(table).toBeVisible();
  await expect(state).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* --------- a chip that matches none: the chip's note ------------ */
  await lateChip.click();
  await expect(lateChip).toHaveAttribute('aria-pressed', 'true');
  await expect(state).toHaveText('No orders are late.');
  await expect(state).toHaveClass('rl-empty');
  // The body holds no state and no link.
  await expect(body.locator('.empty-state')).toHaveCount(0);
  await expect(body.locator('a')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* --- Refresh with Late selected and no orders: the state -------- */
  orders.length = 0;
  setReleasesAnswer();
  const readsBeforeRefresh = reads.releases;
  await refresh.click();
  await expect.poll(() => reads.releases).toBe(readsBeforeRefresh + 1);
  // The Late chip is still pressed, and the state shows, alone.
  await expect(lateChip).toHaveAttribute('aria-pressed', 'true');
  await expect(state).toBeVisible();
  await expect(state).toHaveClass('empty-state');
  await expect.poll(bodyChildren).toEqual(['releases-empty']);
  expect(pageErrors).toEqual([]);
});
