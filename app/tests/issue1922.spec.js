// Proving spec for AIERP issue #1922 — the S&OP review view's
// "Sign-offs" section (#/sop, app/js/sop.js) moves out of the view
// into a module of its own, app/js/sop-history.js, which registers
// itself on window.SopPanels under the name "history". The view
// lists its panels by name — today ['signals', 'scenarios',
// 'history'] — and hands each panel one host holding its rootEl,
// render, chosenMonths, wholeNumber, wholeDollars, deltaDollars,
// isUsable, displayValue, forecastHtml, tableHtml and
// signoffDateText; the panel's section renders last of the
// panels' sections, below the links, and after a sign-off succeeds
// the view calls the panel's signedOff() through its
// signedOffPanels(), for each attached panel that has one; the view
// works without a panel whose script did not load.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the review, for whatever
// horizon is asked — review month 2026-11, two months, no sign-off;
// the stored sign-offs list — first the 2026-10 sign-off by "Pat
// Admin" on 2026-10-05 with the note "Agreed", then the 2026-09
// one by the actor "kim", with no name, on 2026-09-03 with no
// note, and, once a sign-off has been posted, the new 2026-11 one
// by "Pat Admin" on 2026-11-02 first, which the test can swap for
// a 500; the frozen figures — sign-off 7 with two months, 2026-09
// and 2026-10, and no forecast accuracy, and sign-off 5 answering
// with a 500; and everything else — a posted sign-off answered
// with the stored row, anything else a 404. The sign-in goes
// through bootAs in app/tests/session.js, as an admin, on #/sop,
// and every page error is recorded.
//
// Proves:
//   * with the panel: window.SopPanels.history is registered with
//     the four functions attach, render, reset and signedOff; once
//     the month table shows, the section's heading reads
//     "Sign-offs" and its button "Show sign-offs", the demand
//     signals, the scenarios and the sign-offs sections come one
//     after another, in that order, and no list read has gone out;
//     Show sign-offs sends one list read, with the limit 50, and
//     the first row reads "2026-10", "Pat Admin", "2026-10-05",
//     "Agreed" and "View figures", the second "2026-09", "kim",
//     "2026-09-03", an em dash and "View figures", the button
//     reading "Refresh sign-offs"; View figures on the first row
//     reads sign-off 7 once and shows the block headed "Figures as
//     signed on 2026-10-05 by Pat Admin", with the forecast line
//     "No forecast accuracy yet" and the month table headed by
//     2026-09 and 2026-10; Close hides the block; View figures on
//     the second row reads sign-off 5, whose block is headed
//     "Figures as signed on 2026-09-03 by kim" and reads "Couldn't
//     load these figures: Internal Server Error."; signing the
//     review month off
//     with the note "Looks right" posts once and reads the review
//     again, reads the list again, and the list's first row is the
//     new sign-off; with the list read failing, Refresh sign-offs
//     shows "Couldn't load the sign-offs: Internal Server Error.",
//     and the month table still shows; window.Sop.reset() brings
//     the section back to its first state, and window.Sop.activate()
//     then reads the
//     review again and sends no list read; the page raises no
//     error;
//   * without it: a second page aborts its request for
//     js/sop-history.js — the month table shows, with no Sign-offs
//     section and no window.SopPanels.history, and in the review
//     body the scenarios section comes right after the demand
//     signals; signing the review month off still posts once and
//     reads the review again; no list or figures read goes out,
//     and the page raises no error;
//   * the view's source, read from disk, declares none of the six
//     functions the panel module takes over, no longer names any
//     of the six constants or the two sequences, and no longer
//     reads state.history.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1922 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

// The freeform pass boots two full pages; give slow CI runners room
// without weakening the assertions.
test.setTimeout(90000);

// One horizon month of the review answer: the unflagged default.
function sopMonth(month) {
  return {
    month: month,
    demand_units: 214900,
    demand_value: 3036650,
    supply_units: 176000,
    supply_value: 2522000,
    planned_receipts_units: 39500,
    planned_receipts_value: 571150,
    projected_on_hand_units: 8900,
    planned_on_hand_units: 48400,
    sites_short_as_is: [],
    sites_short_planned: [],
    committed_spend: 3980000,
    planned_spend: 701500,
    total_spend: 4681500,
    budget: null,
    remaining: null,
    over_budget: false,
  };
}

// The review answer, whatever horizon is asked: review month
// 2026-11, two months, no sign-off. A fresh copy per call.
function reviewAnswer() {
  return {
    review_month: '2026-11',
    as_of: '2026-11-02',
    latest_signoff: null,
    months: [sopMonth('2026-11'), sopMonth('2026-12')],
  };
}

// The new sign-off the test posts: 2026-11 by "Pat Admin" on
// 2026-11-02 with the note "Looks right". A fresh copy per call.
function newSignoffRow() {
  return {
    id: 9,
    month: '2026-11',
    actor: 'ca-admin',
    actor_name: 'Pat Admin',
    created_at: '2026-11-02T11:00:00Z',
    note: 'Looks right',
  };
}

// The stored sign-offs list, in the stored order: first the
// 2026-10 sign-off by "Pat Admin" on 2026-10-05 with the note
// "Agreed", then the 2026-09 one by the actor "kim", with no name,
// on 2026-09-03 with no note; once a sign-off has been posted, the
// new 2026-11 one comes first. A fresh copy per call.
function signoffRows(posted) {
  const rows = [
    {
      id: 7,
      month: '2026-10',
      actor: 'ca-admin',
      actor_name: 'Pat Admin',
      created_at: '2026-10-05T14:30:00Z',
      note: 'Agreed',
    },
    {
      id: 5,
      month: '2026-09',
      actor: 'kim',
      actor_name: null,
      created_at: '2026-09-03T09:15:00Z',
      note: null,
    },
  ];
  if (posted) {
    rows.unshift(newSignoffRow());
  }
  return rows;
}

// One frozen month of sign-off 7's figures: the unflagged default,
// a month the review's own table renderer reads as-is.
function figuresMonth(month) {
  return {
    month: month,
    demand_units: 208400,
    demand_value: 2948200,
    supply_units: 171200,
    supply_value: 2457600,
    planned_receipts_units: 37800,
    planned_receipts_value: 546840,
    projected_on_hand_units: 8100,
    planned_on_hand_units: 45200,
    sites_short_as_is: [],
    sites_short_planned: [],
    committed_spend: 3864000,
    planned_spend: 682200,
    total_spend: 4546200,
    budget: null,
    remaining: null,
    over_budget: false,
  };
}

// The frozen figures of sign-off 7: two months, 2026-09 and
// 2026-10, and no forecast accuracy. A fresh copy per call.
function signoff7Figures() {
  return Object.assign({}, signoffRows(false)[0], {
    figures: {
      forecast: null,
      months: [figuresMonth('2026-09'), figuresMonth('2026-10')],
    },
  });
}

// Mock every /api/* call the app makes: the review, for whatever
// horizon is asked; the stored sign-offs list — the stored rows,
// which the test can swap for a 500 —; the frozen figures —
// sign-off 7's two months, sign-off 5 a 500, any other id a 404;
// and everything else — a posted sign-off answered with the stored
// row, anything else a 404. The handler reads api on every
// request, so the test can steer it.
async function mockSopApi(page) {
  const api = {
    reviewGets: [],
    signoffPosts: [],
    listGets: [],
    figuresGets: [],
    signoffPosted: false,
    listAnswer: 'rows', // 'rows' or 'error'
  };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    const method = request.method();
    if (pathName === '/api/sop/review' && method === 'GET') {
      api.reviewGets.push(Number(url.searchParams.get('months')));
      return route.fulfill({ status: 200, json: reviewAnswer() });
    }
    if (pathName === '/api/sop/signoffs' && method === 'POST') {
      api.signoffPosts.push(JSON.parse(request.postData() || '{}'));
      api.signoffPosted = true;
      return route.fulfill({ status: 200, json: newSignoffRow() });
    }
    if (pathName === '/api/sop/signoffs' && method === 'GET') {
      api.listGets.push(url.searchParams.get('limit'));
      if (api.listAnswer === 'error') {
        return route.fulfill({ status: 500, json: { detail: 'Internal Server Error' } });
      }
      return route.fulfill({ status: 200, json: signoffRows(api.signoffPosted) });
    }
    if (/^\/api\/sop\/signoffs\/\d+$/.test(pathName) && method === 'GET') {
      const id = Number(pathName.slice('/api/sop/signoffs/'.length));
      api.figuresGets.push(id);
      if (id === 7) {
        return route.fulfill({ status: 200, json: signoff7Figures() });
      }
      if (id === 5) {
        return route.fulfill({ status: 500, json: { detail: 'Internal Server Error' } });
      }
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return api;
}

test('issue1922 freeform', async ({ page, browser }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  const api = await mockSopApi(page);
  await bootAs(page, '/#/sop', 'admin');

  // -- with the panel: the registration ------------------------------
  const historyPanel = await page.evaluate((names) => {
    const panel = window.SopPanels && window.SopPanels.history;
    if (!panel) {
      return null;
    }
    const kinds = {};
    for (const name of names) {
      kinds[name] = typeof panel[name];
    }
    return kinds;
  }, ['attach', 'render', 'reset', 'signedOff']);
  expect(historyPanel).toEqual({
    attach: 'function',
    render: 'function',
    reset: 'function',
    signedOff: 'function',
  });

  // -- first state: heading, button, order, no list read -------------
  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();
  const section = page.locator('[data-testid="sop-history"]');
  const showButton = page.locator('[data-testid="sop-history-show"]');
  await expect(section.locator('h2')).toHaveText('Sign-offs');
  await expect(showButton).toHaveText('Show sign-offs');
  const bodyTail = await page.evaluate(() => {
    const body = document.querySelector('.sop-body');
    if (!body) {
      return null;
    }
    return Array.from(body.children)
      .slice(-3)
      .map((child) => child.getAttribute('data-testid'));
  });
  expect(bodyTail).toEqual(['sop-signals', 'sop-scenarios', 'sop-history']);
  expect(api.listGets).toEqual([]);

  // -- the list: one read, limit 50, the two rows, the refresh label -
  await showButton.click();
  await expect(section.locator('[data-testid="sop-history-table"]')).toBeVisible();
  expect(api.listGets).toEqual(['50']);
  const firstRow = section.locator('[data-testid="sop-history-table"] tbody tr').nth(0);
  await expect(firstRow.locator('td').nth(0)).toHaveText('2026-10');
  await expect(firstRow.locator('td').nth(1)).toHaveText('Pat Admin');
  await expect(firstRow.locator('td').nth(2)).toHaveText('2026-10-05');
  await expect(firstRow.locator('td').nth(3)).toHaveText('Agreed');
  await expect(firstRow.locator('[data-testid="sop-history-view"]')).toHaveText('View figures');
  const secondRow = section.locator('[data-testid="sop-history-table"] tbody tr').nth(1);
  await expect(secondRow.locator('td').nth(0)).toHaveText('2026-09');
  await expect(secondRow.locator('td').nth(1)).toHaveText('kim');
  await expect(secondRow.locator('td').nth(2)).toHaveText('2026-09-03');
  await expect(secondRow.locator('td').nth(3)).toHaveText('\u2014');
  await expect(secondRow.locator('[data-testid="sop-history-view"]')).toHaveText('View figures');
  await expect(showButton).toHaveText('Refresh sign-offs');

  // -- the frozen figures of the first row: sign-off 7, once ---------
  const figuresBlock = section.locator('[data-testid="sop-history-figures"]');
  const viewButtons = section.locator('[data-testid="sop-history-view"]');
  await viewButtons.nth(0).click();
  // The route counts a read when the request reaches it, which can be after the click returns.
  await expect.poll(() => api.figuresGets).toEqual([7]);
  await expect(figuresBlock).toBeVisible();
  await expect(figuresBlock.locator('.sop-history-figures-title')).toHaveText(
    'Figures as signed on 2026-10-05 by Pat Admin',
  );
  await expect(figuresBlock.locator('[data-testid="sop-history-forecast"]')).toHaveText(
    'No forecast accuracy yet',
  );
  const figuresTable = figuresBlock.locator('[data-testid="sop-history-figures-table"]');
  await expect(figuresTable.locator('thead th').nth(1)).toHaveText('2026-09');
  await expect(figuresTable.locator('thead th').nth(2)).toHaveText('2026-10');

  // -- Close hides the block ------------------------------------------
  await section.locator('[data-testid="sop-history-close"]').click();
  await expect(figuresBlock).toHaveCount(0);

  // -- the frozen figures of the second row: sign-off 5, a 500 -------
  await viewButtons.nth(1).click();
  await expect.poll(() => api.figuresGets).toEqual([7, 5]);
  await expect(figuresBlock).toBeVisible();
  await expect(figuresBlock.locator('.sop-history-figures-title')).toHaveText(
    'Figures as signed on 2026-09-03 by kim',
  );
  await expect(figuresBlock.locator('[data-testid="sop-history-figures-error"]')).toHaveText(
    'Couldn\u2019t load these figures: Internal Server Error.',
  );
  await section.locator('[data-testid="sop-history-close"]').click();
  await expect(figuresBlock).toHaveCount(0);

  // -- the sign-off: posts once, re-reads the review and the list ----
  await page.click('[data-testid="sop-signoff-open"]');
  await page.fill('[data-testid="sop-signoff-text"]', 'Looks right');
  await page.click('[data-testid="sop-signoff-confirm"]');
  await expect(page.locator('[data-testid="sop-signoff-panel"]')).toHaveCount(0);
  expect(api.signoffPosts).toEqual([{ month: '2026-11', months: 3, note: 'Looks right' }]);
  await expect(section.locator('[data-testid="sop-history-table"] tbody tr').nth(0).locator('td').nth(0)).toHaveText(
    '2026-11',
  );
  expect(api.listGets).toEqual(['50', '50']);
  // The route counts a read when the request reaches it, and the list's answer does not
  // prove the review's read has reached it yet.
  await expect.poll(() => api.reviewGets).toEqual([3, 3]);
  await expect(firstRow.locator('td').nth(1)).toHaveText('Pat Admin');
  await expect(firstRow.locator('td').nth(2)).toHaveText('2026-11-02');
  await expect(firstRow.locator('td').nth(3)).toHaveText('Looks right');

  // -- a failed list read: the error, the month table still showing --
  api.listAnswer = 'error';
  await showButton.click();
  await expect(section.locator('[data-testid="sop-history-error"]')).toHaveText(
    'Couldn\u2019t load the sign-offs: Internal Server Error.',
  );
  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();

  // -- reset: the first state; activate re-reads the review only -----
  await page.evaluate(() => window.Sop.reset());
  await expect(showButton).toHaveText('Show sign-offs');
  await expect(section.locator('[data-testid="sop-history-error"]')).toHaveCount(0);
  await expect(section.locator('[data-testid="sop-history-table"]')).toHaveCount(0);
  await expect(figuresBlock).toHaveCount(0);
  expect(api.listGets).toEqual(['50', '50', '50']);
  await page.evaluate(() => window.Sop.activate());
  await expect(page.locator('[data-testid="sop-table"]')).toBeVisible();
  expect(api.reviewGets).toEqual([3, 3, 3]);
  expect(api.listGets).toEqual(['50', '50', '50']);

  expect(pageErrors).toEqual([]);

  // -- without it: the history script aborted -------------------------
  const page2 = await browser.newPage();
  const page2Errors = [];
  page2.on('pageerror', (error) => page2Errors.push(String(error)));
  const api2 = await mockSopApi(page2);
  await page2.route('**/js/sop-history.js', (route) => route.abort());
  await bootAs(page2, '/#/sop', 'admin');

  await expect(page2.locator('[data-testid="sop-table"]')).toBeVisible();
  await expect(page2.locator('[data-testid="sop-history"]')).toHaveCount(0);
  const hasHistoryPanel = await page2.evaluate(() => !!(window.SopPanels && window.SopPanels.history));
  expect(hasHistoryPanel).toBe(false);
  const bodyTail2 = await page2.evaluate(() => {
    const body = document.querySelector('.sop-body');
    if (!body) {
      return null;
    }
    return Array.from(body.children)
      .slice(-2)
      .map((child) => child.getAttribute('data-testid'));
  });
  expect(bodyTail2).toEqual(['sop-signals', 'sop-scenarios']);

  await page2.click('[data-testid="sop-signoff-open"]');
  await page2.fill('[data-testid="sop-signoff-text"]', 'Looks right');
  await page2.click('[data-testid="sop-signoff-confirm"]');
  await expect(page2.locator('[data-testid="sop-signoff-panel"]')).toHaveCount(0);
  expect(api2.signoffPosts).toEqual([{ month: '2026-11', months: 3, note: 'Looks right' }]);
  // The route counts a read when the request reaches it, which can be after the panel closes.
  await expect.poll(() => api2.reviewGets).toEqual([3, 3]);
  expect(api2.listGets).toEqual([]);
  expect(api2.figuresGets).toEqual([]);

  expect(page2Errors).toEqual([]);
  await page2.close();

  // -- the view's source: nothing of the moved code left behind ------
  const sopSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'sop.js'), 'utf8');
  const movedFunctions = [
    'loadSignoffs',
    'viewFigures',
    'closeFigures',
    'historyHtml',
    'historyTableHtml',
    'historyFiguresHtml',
  ];
  for (const name of movedFunctions) {
    const declaration = new RegExp('function\\s+' + name + '\\s*\\(');
    expect(declaration.test(sopSource), 'sop.js still declares ' + name).toBe(false);
  }
  const removedNames = [
    'HISTORY_HEADING',
    'HISTORY_SHOW',
    'HISTORY_REFRESH',
    'HISTORY_EMPTY',
    'HISTORY_ERROR',
    'FIGURES_ERROR',
    'historySeq',
    'figuresSeq',
  ];
  for (const name of removedNames) {
    expect(sopSource.includes(name), 'sop.js still names ' + name).toBe(false);
  }
  expect(sopSource.includes('state.history'), 'sop.js still reads state.history').toBe(false);
});
