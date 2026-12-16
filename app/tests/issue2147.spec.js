// Proving spec for AIERP issue #2147 — the Aggregate view's
// (#/aggregate) empty body: before any load, and on a load that
// returns no groups, the body region holds the shared empty state
// alone — its heading "Nothing to project yet", its sentence and its
// link to the Order plan — filling the region and centred in it, the
// region carrying is-empty while it holds the state. While a fetch is
// out the region holds the skeleton and no state; a failed load holds
// the inline error with its Retry and no state; a load with a group
// holds the grid and the region drops is-empty; and the state's link
// opens the Order plan without a page reload.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/aggregate/projection answers what the pass sets
// next — at first 200 [] — and is counted; the pass can hold the next
// one until it releases it; every other call answers 404
// {"detail": "Not Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/aggregate at 1440x900, and it records
// every page error: it checks the empty state alone in the region and
// proves the region's content box is more than 150 px tall, the state
// more than 90% of it and its parts centred within 10% across and
// down, follows a held fetch (the skeleton, then the state again), a
// failed load (the error and its Retry, no state) and a group (the
// grid, the state gone, is-empty gone), and follows the state's link
// to the Order plan without a reload. It ends as a NON-ADMIN (role
// 'user') after a full reload with the session wiped: bootAs signs
// that user in, the view still renders — the controls and the empty
// state — while the release panel's admin-only release control is
// absent in the planned view. The page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2147 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The one site group the "one group" step reads: six monthly
// buckets, none of them flagged (no shortfall, on-hand below three
// times the demand).
const S1_GROUP = {
  group: { code: 'S1' },
  item_sites_without_unit_cost: 0,
  buckets: [
    { month: '2026-07', projected_demand_units: 40, projected_supply_units: 44, projected_on_hand_units: 12 },
    { month: '2026-08', projected_demand_units: 41, projected_supply_units: 40, projected_on_hand_units: 11 },
    { month: '2026-09', projected_demand_units: 42, projected_supply_units: 45, projected_on_hand_units: 14 },
    { month: '2026-10', projected_demand_units: 39, projected_supply_units: 41, projected_on_hand_units: 13 },
    { month: '2026-11', projected_demand_units: 43, projected_supply_units: 42, projected_on_hand_units: 12 },
    { month: '2026-12', projected_demand_units: 44, projected_supply_units: 46, projected_on_hand_units: 15 },
  ],
};

test('issue2147 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The projection's answer the test sets, at first 200 []; the
  // handler counts every read. The next read can be held until the
  // test releases it.
  let projectionAnswer = { status: 200, json: [] };
  let projectionReads = 0;
  let holding = false;
  let heldRoute = null;
  const holdNextRead = () => {
    holding = true;
  };
  const releaseHeldRead = (answer) => {
    projectionAnswer = answer;
    holding = false;
    if (heldRoute) {
      const route = heldRoute;
      heldRoute = null;
      route.fulfill(projectionAnswer);
    }
  };

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/aggregate/projection') {
      projectionReads += 1;
      if (holding) {
        holding = false;
        heldRoute = route;
        return; // held until the test releases it
      }
      return route.fulfill(projectionAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/aggregate', 'admin');

  const region = page.locator('#aggregate-root .ag-grid-region');
  const state = region.locator('[data-testid="aggregate-empty"]');
  const grid = page.locator('[data-testid="aggregate-grid"]');
  const months = page.locator('[data-testid="aggregate-months"]');
  const skeleton = page.locator('[data-testid="aggregate-skeleton"]');
  const errorBox = page.locator('[data-testid="aggregate-error"]');
  const retry = page.locator('[data-testid="aggregate-retry"]');

  // The region's children, each read as its test id or else its first
  // class.
  const regionChildren = () =>
    page.evaluate(() =>
      Array.from(document.querySelector('#aggregate-root .ag-grid-region').children).map(
        (child) =>
          child.getAttribute('data-testid') ||
          String(child.className).split(/\s+/).filter(Boolean)[0],
      ),
    );

  /* ---------------------- no group: the empty state ---------------- */
  // The projection has been read, and the state shows.
  await expect.poll(() => projectionReads).toBe(1);
  await expect(state).toBeVisible();
  await expect(state).toHaveClass('empty-state');
  await expect(state.locator('h2.empty-state-title')).toHaveText('Nothing to project yet');
  await expect(state.locator('p.empty-state-text')).toHaveText(
    'A site appears here, with its demand, supply and on-hand month by month, once the Order plan has a recommendation for one of its items.',
  );
  await expect(state.locator('a')).toHaveCount(1);
  const link = state.locator('a.empty-state-link');
  await expect(link).toHaveClass('empty-state-link');
  await expect(link).toHaveAttribute('href', '#/orders');
  await expect(link).toHaveText('Open the Order plan');
  // The region holds the state alone, polled until it holds.
  await expect.poll(regionChildren).toEqual(['aggregate-empty']);
  await expect(grid).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // The state fills the region: the region's content box (its height
  // less its top and bottom padding) is more than 150 px tall, the
  // state is more than 90% of it, and its parts, taken together, are
  // centred within 10% across the region and within 10% down it.
  const fills = await page.evaluate(() => {
    const regionEl = document.querySelector('#aggregate-root .ag-grid-region');
    const stateEl = regionEl.querySelector('[data-testid="aggregate-empty"]');
    const parts = Array.from(
      stateEl.querySelectorAll(
        'h2.empty-state-title, p.empty-state-text, a.empty-state-link',
      ),
    );
    const style = window.getComputedStyle(regionEl);
    const regionRect = regionEl.getBoundingClientRect();
    const contentHeight =
      regionRect.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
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
      contentHeight,
      stateShare: stateRect.height / contentHeight,
      offAcross:
        Math.abs((left + right) / 2 - (regionRect.left + regionRect.width / 2)) /
        regionRect.width,
      offDown:
        Math.abs((top + bottom) / 2 - (regionRect.top + regionRect.height / 2)) /
        regionRect.height,
    };
  });
  expect(fills.contentHeight).toBeGreaterThan(150);
  expect(fills.stateShare).toBeGreaterThan(0.9);
  expect(fills.offAcross).toBeLessThan(0.1);
  expect(fills.offDown).toBeLessThan(0.1);
  expect(pageErrors).toEqual([]);

  /* -------------------------- a fetch out -------------------------- */
  // The next read is held: the skeleton shows and the region holds no
  // state, while the held read is out.
  holdNextRead();
  await months.selectOption('3');
  await expect.poll(() => projectionReads).toBe(2); // the read is held
  await expect(skeleton).toBeVisible();
  await expect(region.locator('[data-testid="aggregate-empty"]')).toHaveCount(0);
  // The held read is released with 200 []: the state shows again.
  releaseHeldRead({ status: 200, json: [] });
  await expect(state).toBeVisible();
  expect(pageErrors).toEqual([]);

  /* ------------------------- a failed load ------------------------- */
  // The read answers 500: the inline error and its Retry show, and
  // there is no state.
  projectionAnswer = { status: 500, json: { detail: 'The projection failed' } };
  await months.selectOption('6');
  await expect(errorBox).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(region.locator('[data-testid="aggregate-empty"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* -------------------------- one group ---------------------------- */
  // The read now answers the one site group S1: the Retry re-fetches,
  // the grid shows, and the region holds no state and does not carry
  // is-empty.
  projectionAnswer = { status: 200, json: [S1_GROUP] };
  await retry.click();
  await expect(grid).toBeVisible();
  await expect(region.locator('[data-testid="aggregate-empty"]')).toHaveCount(0);
  await expect(region).not.toHaveClass(/is-empty/);
  expect(pageErrors).toEqual([]);

  /* --------------------- the link: the Order plan ------------------ */
  // The read answers 200 [] again: the state shows, and its link
  // opens the Order plan without a page reload — the marker set on
  // window survives the click.
  projectionAnswer = { status: 200, json: [] };
  await months.selectOption('9');
  await expect(state).toBeVisible();
  await page.evaluate(() => {
    window.__issue2147Marker = true;
  });
  await link.click();
  await expect(page.locator('#view-orders')).toBeVisible();
  await expect(page.locator('#view-orders')).toHaveClass(/is-active/);
  expect(page.url()).toContain('#/orders');
  expect(await page.evaluate(() => window.__issue2147Marker)).toBe(true);
  expect(pageErrors).toEqual([]);

  /* ------------- non-admin pass: reload, sign in as 'user' --------- */
  // The admin pass's session would auto-boot the app on the reload,
  // so the shell signs out first; bootAs then signs the page back in
  // through the development token card with the one role 'user'.
  projectionAnswer = { status: 200, json: [] };
  await page.click('#signout-button');
  await page.reload();
  await bootAs(page, '/#/aggregate', 'user');
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  // The view renders for the non-admin: the controls and the empty
  // state.
  await expect(months).toBeVisible();
  await expect(state).toBeVisible();
  // The planned view shows the release panel's controls, and the
  // admin-only release control is absent among them.
  await page.locator('[data-testid="aggregate-plan-toggle"]').selectOption('planned');
  await expect(page.locator('[data-testid="aggregate-release"]')).toBeVisible();
  await expect(page.locator('[data-testid="aggregate-release-preview"]')).toBeVisible();
  await expect(page.locator('[data-testid="aggregate-release-confirm"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="aggregate-release-confirm-ask"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
