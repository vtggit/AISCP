// Proving spec for AIERP issue #2149 — the Expedite screen's
// (#/expedite) empty body. With no open purchase lines in the
// answer the body shows the shared empty state — the
// Shared.emptyStateHtml markup, whichever chip is selected: the
// test id expedite-empty, the heading "Nothing to chase today",
// the sentence "An open purchase line appears here when it is
// late, or when it is due after its item runs out." and the
// "Open Releases" link to #/releases — filling the body, its
// parts centred in it. With lines, none of them in the selected
// chip, the body holds the chip's note instead, "No lines are
// <label, lower-cased>." with the class ex-empty; the stale note
// stays under either.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/expedite answers {"as_of": "2026-10-24",
// "lines": …, "stale_excluded": …} with the lines and the left-out
// count the test sets next, and is counted (no lines and nothing
// left out at first); every other call answers 404 {"detail":
// "Not Found"}, the supplier-risk read among them.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/expedite at 1440x900, and records
// every page error: it checks the state — shown alone in the
// body, filling it, its parts centred in it, its link taking the
// page to #/releases without a reload — then one line worth
// chasing only because it is due after its item runs out, the
// Late chip matching none of its reasons, and a Refresh with no
// lines and three left out, which shows the state and the stale
// note with the Late chip still pressed. The page raises no
// error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2149 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would
// join the titles with a "›" the contract nodeid does not carry,
// so the proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass walks several states in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The shared empty state's texts, as the view shows them.
const EMPTY_TITLE = 'Nothing to chase today';
const EMPTY_TEXT =
  'An open purchase line appears here when it is late, or when it is due after its item runs out.';

// The stale note's text with a left-out count of 3.
const STALE_NOTE = '3 line(s) promised more than 90 days ago are not shown.';

// The one line: worth chasing only because it is due after its
// item runs out — its only reason is after_stockout.
function afterStockoutLine() {
  return {
    order_type: 'PO',
    order_nbr: 'PO003090',
    line_nbr: '1',
    item_code: 'AACOMPUT01',
    item_description: null,
    site_code: 'WHOLESALE',
    supplier_code: '4834',
    supplier_name: null,
    vendor_code: null,
    ordered_on: '2026-09-28',
    promised_on: '2026-10-28',
    expected_on: '2026-10-26',
    promise_is_default: true,
    open_units: 80,
    open_value: 320,
    days_late: null,
    on_hand_units: 0,
    days_of_cover: 0,
    projected_stockout_on: '2026-10-25',
    reasons: ['after_stockout'],
    supplier_on_time_rate: null,
  };
}

test('issue2149 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The mock's state: the lines and the left-out count the
  // expedite read answers, and the read count.
  const ctrl = {
    lines: [],
    staleExcluded: 0,
    expediteGets: 0,
  };

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes: GET /api/expedite answers whatever the
  // test has set next (each read counted), every other call 404
  // {"detail": "Not Found"}, the supplier-risk read among them.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/expedite') {
      ctrl.expediteGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-10-24',
          lines: JSON.parse(JSON.stringify(ctrl.lines)),
          stale_excluded: ctrl.staleExcluded,
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/expedite', 'admin');

  const body = page.locator('#expedite-root .ex-body');
  const state = body.locator('[data-testid="expedite-empty"]');

  // The body's children, each read as its test id or else its
  // first class.
  const bodyChildren = () =>
    page.evaluate(() => {
      const body = document.querySelector('#expedite-root .ex-body');
      if (!body) {
        return null;
      }
      return Array.from(body.children).map((child) =>
        child.getAttribute('data-testid') || child.classList[0],
      );
    });

  // The state, given the children the body should hold: visible,
  // with exactly the class empty-state, its heading and its
  // sentence, its one link — and the body's children the ones
  // given, polled until they are.
  async function checkEmptyState(children) {
    await expect(state).toBeVisible();
    await expect(state).toHaveClass('empty-state');
    await expect(state.locator('h2.empty-state-title')).toHaveText(EMPTY_TITLE);
    await expect(state.locator('p.empty-state-text')).toHaveText(EMPTY_TEXT);
    await expect(state.locator('a')).toHaveCount(1);
    await expect(state.locator('a.empty-state-link')).toHaveAttribute('href', '#/releases');
    await expect(state.locator('a.empty-state-link')).toHaveText('Open Releases');
    await expect.poll(bodyChildren).toEqual(children);
  }

  /* ------------------------------ no lines ------------------------------ */
  // The list has been read, and the state shows, alone in the body.
  await expect.poll(() => ctrl.expediteGets).toBe(1);
  await checkEmptyState(['expedite-empty']);
  await expect(page.locator('#expedite-root [data-testid="expedite-table"]')).toHaveCount(0);
  await expect(page.locator('#expedite-root [data-testid="expedite-filter"]')).toBeVisible();
  await expect(page.locator('#expedite-root [data-testid="expedite-refresh"]')).toBeVisible();
  expect(pageErrors).toEqual([]);

  // It fills the body: the body is more than 150 px tall, and the
  // state's height is more than 90% of the body's; its parts,
  // taken together, are centred within 10% across the body and
  // within 10% down it.
  const fill = await page.evaluate(() => {
    const body = document.querySelector('#expedite-root .ex-body');
    const empty = body.querySelector('[data-testid="expedite-empty"]');
    const bodyRect = body.getBoundingClientRect();
    const stateRect = empty.getBoundingClientRect();
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const part of empty.querySelectorAll(
      '.empty-state-title, .empty-state-text, .empty-state-link',
    )) {
      const rect = part.getBoundingClientRect();
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
    return {
      bodyHeight: bodyRect.height,
      bodyWidth: bodyRect.width,
      stateHeight: stateRect.height,
      across: Math.abs((left + right) / 2 - (bodyRect.left + bodyRect.width / 2)),
      down: Math.abs((top + bottom) / 2 - (bodyRect.top + bodyRect.height / 2)),
    };
  });
  expect(fill.bodyHeight).toBeGreaterThan(150);
  expect(fill.stateHeight).toBeGreaterThan(0.9 * fill.bodyHeight);
  expect(fill.across).toBeLessThanOrEqual(0.1 * fill.bodyWidth);
  expect(fill.down).toBeLessThanOrEqual(0.1 * fill.bodyHeight);
  expect(pageErrors).toEqual([]);

  /* ------------------------------- the link ----------------------------- */
  // The marker on window: a full reload would clear it, so it set
  // after the click says the navigation was a hash change.
  await page.evaluate(() => {
    window.__issue2149_marker = true;
  });
  await state.locator('a.empty-state-link').click();
  await expect(page).toHaveURL('#/releases');
  await expect(page.locator('#view-releases')).toHaveClass(/is-active/);
  expect(await page.evaluate(() => window.__issue2149_marker)).toBe(true);
  expect(pageErrors).toEqual([]);

  /* ------------------------------ one line ------------------------------ */
  // The read now answers one open line, worth chasing only because
  // it is due after its item runs out. Going back to #/expedite
  // reads it again: the table shows, and there is no state.
  ctrl.lines = [afterStockoutLine()];
  await page.click('.nav-btn[data-view="expedite"]');
  await expect.poll(() => ctrl.expediteGets).toBe(2);
  await expect(page.locator('#expedite-root [data-testid="expedite-table"]')).toBeVisible();
  await expect(page.locator('#expedite-root [data-testid="expedite-empty"]')).toHaveCount(0);
  await expect.poll(bodyChildren).toEqual(['ex-table-region']);
  expect(pageErrors).toEqual([]);

  /* --------------------- a chip that matches none ----------------------- */
  // The Late chip: the line's only reason is after stockout, so
  // the body holds the chip's note — no state and no link.
  await page.click(
    '#expedite-root [data-testid="expedite-filter"] button[data-state="late"]',
  );
  const chipNote = page.locator('#expedite-root [data-testid="expedite-empty"]');
  await expect(chipNote).toHaveText('No lines are late.');
  await expect(chipNote).toHaveClass('ex-empty');
  await expect(page.locator('#expedite-root .empty-state')).toHaveCount(0);
  await expect(page.locator('#expedite-root .empty-state-link')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  /* ---- Refresh: Late selected, no lines, three left out ---------------- */
  // The read answers no lines and a left-out count of 3, and
  // Refresh reads it again: the Late chip is still pressed, the
  // state shows, and the body holds it and then the stale note.
  ctrl.lines = [];
  ctrl.staleExcluded = 3;
  await page.click('#expedite-root [data-testid="expedite-refresh"]');
  await expect.poll(() => ctrl.expediteGets).toBe(3);
  await expect(
    page.locator('#expedite-root [data-testid="expedite-filter"] button[data-state="late"]'),
  ).toHaveAttribute('aria-pressed', 'true');
  await checkEmptyState(['expedite-empty', 'expedite-stale']);
  await expect(page.locator('#expedite-root [data-testid="expedite-stale"]')).toHaveText(
    STALE_NOTE,
  );
  expect(pageErrors).toEqual([]);
});
