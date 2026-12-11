// Proving spec for AIERP issue #1892 — the "Transfer orders"
// section of the Releases view (#/releases): it moves out of
// app/js/releases.js into a module of its own,
// app/js/releases-transfers.js, which registers itself on
// window.ReleasesPanels under the name "transfers". The view
// lists its panels in PANEL_NAMES, today ['transfers', 'grants'],
// in the order the screen shows them, attaches the registered
// ones at boot with one host object ({ rootEl, render, isAdmin,
// pick, datePart }), puts their sections where the sections stood
// — below the releases table — and calls each panel's reset() on
// sign-out, before it renders. The panel listens on the root for
// the events of its own controls, and a page without the panel
// module loses the section and its reads while the rest of the
// screen works without it.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the releases — three
// orders —; the transfer audit — the test sets its status and its
// rows before each click, and the mock reads them when the request
// arrives; the two audit rows the test uses, a created transfer
// (reference "003219", RTLMAIN at RETAIL to WHSMAIN at WHOLESALE,
// lines WIDGET01 with 5,117 and GADGET02 with "12" as text) and a
// failed one (no reference, no from-warehouse, an empty
// to-warehouse at the same sites, no lines, no ERP status) —; the
// grants and the runs — empty lists —; the settings, with
// erp.standing_grants_enabled true; a 404 for anything else. While
// the test holds it, an audit read waits to be answered, and each
// audit query string is recorded. The sign-in goes through bootAs
// in app/tests/session.js, as an admin and then, after a full
// reload, as a user (role 'user'), on #/releases, and every page
// error is recorded.
//
// Proves, at 1440x900:
//   * with the panel, as an admin: window.ReleasesPanels.transfers
//     is registered with attach, render and reset; once the
//     releases table shows, the section's heading reads
//     "Transfer orders" and its button "Show transfer orders", the
//     screen's last two sections are the Transfer orders section
//     and the Standing grants section in that order, and no audit
//     read has gone out; with the audit answering 500, a click
//     shows "Couldn't load the transfer orders: audit refused." and
//     the button still reads "Show transfer orders"; with a 403,
//     the click shows "Only an admin can see transfer orders.", the
//     button still reads "Show transfer orders", and there is no
//     table;
//     with the two rows, a click shows a table of two rows, no
//     error and the button "Refresh transfer orders", the rows
//     reading the cells the criterion names (the failed row an em
//     dash for its reference, lines and ERP status); and with a 500
//     after an answer, "Couldn't load the transfer orders: audit
//     refused." shows and the button still reads "Refresh transfer
//     orders"; with an empty list,
//     the click shows "No transfer orders released yet." and no
//     error; each of the five clicks sent one audit read, with
//     ?limit=50, and no grants read has gone out; "Show standing
//     grants" reads the grants once and the runs once, with
//     ?limit=20, its button reads "Refresh standing grants", and
//     no audit read goes out; with the audit holding the two rows
//     back, "Refresh transfer orders" sends a sixth audit read;
//     window.Releases.reset() clears the section — the button
//     reads "Show transfer orders" and there is no table, empty
//     note or error — and once the held read is answered the
//     section still shows no table and the button still reads
//     "Show transfer orders"; window.Releases.activate() reads the
//     releases again and no audit; "Show transfer orders" then
//     sends a seventh audit read and shows the same two rows; the
//     page raises no error;
//   * with the panel, as a non-admin (role 'user') after a full
//     reload: the page still renders — the releases table shows —
//     and the admin-only audit data stays out: the click is
//     refused with "Only an admin can see transfer orders." and
//     no table, and the page raises no error;
//   * without it: a second page aborts its request for
//     js/releases-transfers.js — the releases table shows, with
//     no Transfer orders section and no
//     window.ReleasesPanels.transfers, and the Standing grants
//     section is the screen's last; Refresh reads the releases
//     again, and the table shows; "Show standing grants" reads the
//     grants once and the runs once, with ?limit=20, and its
//     button reads "Refresh standing grants"; no audit read goes
//     out, and the page raises no error;
//   * the view's source: app/js/releases.js declares none of the
//     four functions the panel carries, no longer names any of the
//     constants the panel holds or transfersSeq, and no longer
//     reads state.transfers.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1892 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const { bootAs } = require('./session');

// The freeform pass runs three page boots and a long admin walk;
// give slow CI runners room without weakening the assertions.
test.setTimeout(120000);

// The em dash the screen renders for an absent figure.
const EM_DASH = '\u2014';

// The releases answer: three open orders.
function releasesPayload() {
  return {
    as_of: '2026-10-25',
    orders: [
      {
        order_nbr: 'PO004103',
        state: 'open',
        month: '2026-10',
        site_code: 'WHOLESALE',
        supplier_code: 'ELEEASTCOM',
        warehouse_code: 'WHOLESALE',
        vendor_code: 'AAVENDOR',
        supplier_name: 'Goto Vendor Inc',
        released_at: '2026-10-20T09:30:00Z',
        actor: 'planner1',
        value: '66931.41',
        status: 'Open',
        hold: false,
        promised_on: '2026-11-05',
        days_waiting: null,
        days_late: null,
        lines: [],
      },
      {
        order_nbr: 'PO004104',
        state: 'open',
        month: '2026-10',
        site_code: 'RETAIL',
        supplier_code: 'CONPERIPH',
        warehouse_code: 'RETAIL',
        vendor_code: 'BBVENDOR',
        supplier_name: null,
        released_at: '2026-10-05T10:00:00Z',
        actor: 'planner1',
        value: '12040.00',
        status: 'Open',
        hold: false,
        promised_on: '2026-10-28',
        days_waiting: null,
        days_late: null,
        lines: [],
      },
      {
        order_nbr: 'PO004105',
        state: 'open',
        month: '2026-11',
        site_code: 'RETAIL',
        supplier_code: 'FOODWESTER',
        warehouse_code: 'RETAIL',
        vendor_code: 'CCVENDOR',
        supplier_name: null,
        released_at: '2026-11-09T14:45:00Z',
        actor: 'planner1',
        value: '8300.00',
        status: 'Open',
        hold: false,
        promised_on: null,
        days_waiting: null,
        days_late: null,
        lines: [],
      },
    ],
    counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
  };
}

// The audit rows the test uses, in the answer's order: the created
// transfer (two lines — the second line's quantity is text) first,
// the failed one (no reference, no from-warehouse, an empty
// to-warehouse, no lines, no ERP status) second.
function auditRows() {
  return [
    {
      reference_nbr: '003219',
      from_warehouse_code: 'RTLMAIN',
      from_site_code: 'RETAIL',
      to_warehouse_code: 'WHSMAIN',
      to_site_code: 'WHOLESALE',
      outcome: 'created',
      erp_status: 'On Hold',
      created_at: '2026-11-02T00:20:16+00:00',
      lines: [
        { item_code: 'WIDGET01', quantity: 5117 },
        { item_code: 'GADGET02', quantity: '12' },
      ],
    },
    {
      reference_nbr: null,
      from_warehouse_code: null,
      from_site_code: 'RETAIL',
      to_warehouse_code: '',
      to_site_code: 'WHOLESALE',
      outcome: 'failed',
      erp_status: null,
      created_at: '2026-11-03T08:00:00+00:00',
      lines: [],
    },
  ];
}

// The settings read's answer: the erp.standing_grants_enabled entry
// (value true) the grants panel's switch line reads.
const SETTINGS_ANSWER = [
  {
    key: 'erp.standing_grants_enabled',
    scope: 'erp',
    type: 'boolean',
    allowed: null,
    min: null,
    max: null,
    default: true,
    description: 'Whether the standing grants are enabled.',
    value: true,
    source: 'default',
    editable: true,
    updated_by: null,
    updated_by_name: null,
  },
];

// Mock every /api/* call the app makes with ONE route handler,
// defined before it is registered with page.route — before bootAs's
// auth routes, the way bootAs requires. The handler reads ctrl on
// every request, so the test can steer the audit's status (ctrl.auditStatus)
// and rows (ctrl.auditRows) before each click — the mock reads them
// when the request arrives — and hold the audit reads
// (ctrl.holdAudit: the read waits in ctrl.held until the test
// answers it; ctrl.auditAnswered counts the answers that land).
// Every read is counted, each read's query is kept per route, and a
// 404 goes out for anything else.
async function mockReleasesApi(page) {
  const ctrl = {
    auditStatus: 200,
    auditRows: [],
    holdAudit: false,
    held: [],
    releasesGets: 0,
    auditGets: 0,
    auditAnswered: 0,
    grantsGets: 0,
    runsGets: 0,
    settingsGets: 0,
    auditQueries: [],
    grantsQueries: [],
    runsQueries: [],
  };
  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    if (url.pathname === '/api/aggregate/releases' && method === 'GET') {
      ctrl.releasesGets += 1;
      return route.fulfill({ status: 200, json: releasesPayload() });
    }
    if (
      url.pathname === '/api/supply-plan/transfers/release/audit' &&
      method === 'GET'
    ) {
      ctrl.auditGets += 1;
      ctrl.auditQueries.push(url.search);
      const status = ctrl.auditStatus;
      if (status !== 200) {
        return route.fulfill({ status: status, json: { detail: 'audit refused' } });
      }
      const rows = ctrl.auditRows.map((row) => ({
        ...row,
        lines: (row.lines || []).map((line) => ({ ...line })),
      }));
      const answer = () => {
        ctrl.auditAnswered += 1;
        return route.fulfill({ status: 200, json: rows });
      };
      if (ctrl.holdAudit) {
        ctrl.held.push(answer);
        return;
      }
      return answer();
    }
    if (url.pathname === '/api/standing-grants' && method === 'GET') {
      ctrl.grantsGets += 1;
      ctrl.grantsQueries.push(url.search);
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/standing-grants/runs' && method === 'GET') {
      ctrl.runsGets += 1;
      ctrl.runsQueries.push(url.search);
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/settings' && method === 'GET') {
      ctrl.settingsGets += 1;
      return route.fulfill({ status: 200, json: SETTINGS_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue1892 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const section = page.locator('[data-testid="releases-transfers"]');
  const showButton = page.locator('[data-testid="releases-transfers-show"]');
  const sectionError = page.locator('[data-testid="releases-transfers-error"]');
  const transfersTable = page.locator('[data-testid="releases-transfers-table"]');
  const transferRows = page.locator('[data-testid="releases-transfers-row"]');
  const transfersEmpty = page.locator('[data-testid="releases-transfers-empty"]');
  const grantsShow = page.locator('[data-testid="releases-grants-show"]');
  const releasesTable = page.locator('[data-testid="releases-table"]');
  const releaseRows = page.locator('tr.rl-row');

  // A table row's cells as flat text, in the row's order.
  const rowCells = (row) => row.locator('td').allTextContents();

  // Answer every audit read the test held.
  const releaseHeld = (ctrl) => {
    const answers = ctrl.held.splice(0);
    answers.forEach((answer) => answer());
  };

  // --- With the panel, as an admin -----------------------------------
  const adminErrors = [];
  page.on('pageerror', (error) => adminErrors.push(String(error)));

  const api = await mockReleasesApi(page);
  await bootAs(page, '/#/releases', 'admin');

  // The panel is registered with the three functions.
  const panelShape = await page.evaluate(() => {
    const panel = window.ReleasesPanels && window.ReleasesPanels.transfers;
    return {
      attach: panel ? typeof panel.attach : null,
      render: panel ? typeof panel.render : null,
      reset: panel ? typeof panel.reset : null,
    };
  });
  expect(panelShape).toEqual({ attach: 'function', render: 'function', reset: 'function' });

  // Once the releases table shows, the section's heading reads
  // "Transfer orders" and its button "Show transfer orders".
  await expect(releasesTable).toBeVisible();
  await expect(releaseRows).toHaveCount(3);
  await expect(section.locator('.rl-transfers-title')).toHaveText('Transfer orders');
  await expect(showButton).toHaveText('Show transfer orders');

  // The screen's last two sections are the Transfer orders section
  // and the Standing grants section, in that order.
  const lastTwo = await page.evaluate(() =>
    Array.from(document.querySelector('#releases-root .rl').children)
      .slice(-2)
      .map((element) => element.getAttribute('data-testid')),
  );
  expect(lastTwo).toEqual(['releases-transfers', 'releases-grants']);

  // No audit read has gone out.
  expect(api.auditGets).toBe(0);

  // With the audit answering 500, a click shows the line
  // Shared.loadErrorText writes with the read's message —
  // "Couldn't load the transfer orders: audit refused." — and the
  // button still reads "Show transfer orders".
  api.auditStatus = 500;
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(1);
  await expect(sectionError).toHaveText(
    'Couldn\u2019t load the transfer orders: audit refused.',
  );
  await expect(showButton).toHaveText('Show transfer orders');

  // With a 403, the admin-only message shows, the button still
  // reads "Show transfer orders", and there is no table.
  api.auditStatus = 403;
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(2);
  await expect(sectionError).toHaveText('Only an admin can see transfer orders.');
  await expect(showButton).toHaveText('Show transfer orders');
  await expect(transfersTable).toHaveCount(0);

  // With the two rows, a click shows a table of two rows, no error,
  // and the button reads "Refresh transfer orders".
  api.auditStatus = 200;
  api.auditRows = auditRows();
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(3);
  await expect(transferRows).toHaveCount(2);
  await expect(sectionError).toHaveCount(0);
  await expect(showButton).toHaveText('Refresh transfer orders');
  expect(await rowCells(transferRows.nth(0))).toEqual([
    '003219',
    'RTLMAIN',
    'WHSMAIN',
    'WIDGET01 \u00d7 5,117, GADGET02 \u00d7 12',
    'created',
    'On Hold',
    '2026-11-02',
  ]);
  expect(await rowCells(transferRows.nth(1))).toEqual([
    EM_DASH,
    'RETAIL',
    'WHOLESALE',
    EM_DASH,
    'failed',
    EM_DASH,
    '2026-11-03',
  ]);

  // With a 500 after an answer has landed, the line
  // Shared.loadErrorText writes with the read's message —
  // "Couldn't load the transfer orders: audit refused." — shows and
  // the button still reads "Refresh transfer orders".
  api.auditStatus = 500;
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(4);
  await expect(sectionError).toHaveText(
    'Couldn\u2019t load the transfer orders: audit refused.',
  );
  await expect(showButton).toHaveText('Refresh transfer orders');

  // With an empty list, the empty note shows and no error.
  api.auditStatus = 200;
  api.auditRows = [];
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(5);
  await expect(transfersEmpty).toHaveText('No transfer orders released yet.');
  await expect(sectionError).toHaveCount(0);

  // Each of the five clicks sent one audit read, with ?limit=50,
  // and no grants read has gone out.
  expect(api.auditQueries).toEqual([
    '?limit=50',
    '?limit=50',
    '?limit=50',
    '?limit=50',
    '?limit=50',
  ]);
  expect(api.grantsGets).toBe(0);
  expect(api.runsGets).toBe(0);

  // "Show standing grants" reads the grants once and the runs once,
  // with ?limit=20, its button reads "Refresh standing grants", and
  // no audit read goes out.
  await grantsShow.click();
  await expect.poll(() => api.grantsGets).toBe(1);
  await expect.poll(() => api.runsGets).toBe(1);
  expect(api.runsQueries[0]).toBe('?limit=20');
  await expect(grantsShow).toHaveText('Refresh standing grants');
  expect(api.auditGets).toBe(5);

  // With the audit holding the two rows back, "Refresh transfer
  // orders" sends a sixth audit read.
  api.auditStatus = 200;
  api.auditRows = auditRows();
  api.holdAudit = true;
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(6);

  // window.Releases.reset() clears the section: the button reads
  // "Show transfer orders", and there is no table, empty note or
  // error.
  await page.evaluate(() => window.Releases.reset());
  await expect(showButton).toHaveText('Show transfer orders');
  await expect(transfersTable).toHaveCount(0);
  await expect(transfersEmpty).toHaveCount(0);
  await expect(sectionError).toHaveCount(0);

  // Once the held read is answered, the section still shows no
  // table and the button still reads "Show transfer orders": the
  // reset moved the section's sequence on, so the answer is a past
  // session's.
  const answeredBefore = api.auditAnswered;
  releaseHeld(api);
  await expect.poll(() => api.auditAnswered).toBe(answeredBefore + 1);
  await page.waitForTimeout(150);
  await expect(transfersTable).toHaveCount(0);
  await expect(showButton).toHaveText('Show transfer orders');

  // window.Releases.activate() reads the releases again and no
  // audit.
  api.holdAudit = false;
  const releasesGetsBefore = api.releasesGets;
  await page.evaluate(() => window.Releases.activate());
  await expect.poll(() => api.releasesGets).toBe(releasesGetsBefore + 1);
  expect(api.auditGets).toBe(6);
  await expect(releaseRows).toHaveCount(3);

  // "Show transfer orders" then sends a seventh audit read and
  // shows the same two rows.
  await showButton.click();
  await expect.poll(() => api.auditGets).toBe(7);
  await expect(transferRows).toHaveCount(2);
  expect(await rowCells(transferRows.nth(0))).toEqual([
    '003219',
    'RTLMAIN',
    'WHSMAIN',
    'WIDGET01 \u00d7 5,117, GADGET02 \u00d7 12',
    'created',
    'On Hold',
    '2026-11-02',
  ]);
  expect(await rowCells(transferRows.nth(1))).toEqual([
    EM_DASH,
    'RETAIL',
    'WHOLESALE',
    EM_DASH,
    'failed',
    EM_DASH,
    '2026-11-03',
  ]);

  // The page raised no error.
  expect(adminErrors).toEqual([]);

  // --- With the panel, as a non-admin (role 'user'), after a full
  //     reload --------------------------------------------------------
  const viewerErrors = [];
  page.on('pageerror', (error) => viewerErrors.push(String(error)));

  const viewerCtrl = await mockReleasesApi(page);
  // The admin session's token would otherwise carry the reload
  // straight into the app, skipping the sign-in card the walk needs.
  await page.evaluate(() => {
    sessionStorage.clear();
  });
  await page.goto('/');
  await bootAs(page, '/#/releases', 'user');

  // The page still renders: the releases table shows, and the
  // section's heading and button read as they do for every
  // signed-in user.
  await expect(releasesTable).toBeVisible();
  await expect(releaseRows).toHaveCount(3);
  await expect(section.locator('.rl-transfers-title')).toHaveText('Transfer orders');
  await expect(showButton).toHaveText('Show transfer orders');

  // The audit route is admin-only: a non-admin's click is refused
  // with the admin message and no table — the admin-only data stays
  // out — while the button still reads "Show transfer orders".
  viewerCtrl.auditStatus = 403;
  await showButton.click();
  await expect.poll(() => viewerCtrl.auditGets).toBe(1);
  await expect(sectionError).toHaveText('Only an admin can see transfer orders.');
  await expect(transfersTable).toHaveCount(0);
  await expect(showButton).toHaveText('Show transfer orders');
  expect(viewerErrors).toEqual([]);

  // --- Without it: the panel's script aborts -------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/releases-transfers.js', (route) => route.abort());
  const bareApi = await mockReleasesApi(bare);
  await bootAs(bare, '/#/releases', 'admin');

  // The releases table shows, with no Transfer orders section and
  // no window.ReleasesPanels.transfers, and the Standing grants
  // section is the screen's last.
  await expect(bare.locator('[data-testid="releases-table"]')).toBeVisible();
  await expect(bare.locator('tr.rl-row')).toHaveCount(3);
  await expect(bare.locator('[data-testid="releases-transfers"]')).toHaveCount(0);
  const barePanel = await bare.evaluate(
    () => Boolean(window.ReleasesPanels && window.ReleasesPanels.transfers),
  );
  expect(barePanel).toBe(false);
  const bareLastSection = await bare.evaluate(() => {
    const children = Array.from(document.querySelector('#releases-root .rl').children);
    return children[children.length - 1].getAttribute('data-testid');
  });
  expect(bareLastSection).toBe('releases-grants');

  // Refresh reads the releases again, and the table shows.
  const bareReleasesBefore = bareApi.releasesGets;
  await bare.locator('[data-testid="releases-refresh"]').click();
  await expect.poll(() => bareApi.releasesGets).toBe(bareReleasesBefore + 1);
  await expect(bare.locator('tr.rl-row')).toHaveCount(3);

  // "Show standing grants" reads the grants once and the runs once,
  // with ?limit=20, and its button reads "Refresh standing grants";
  // no audit read goes out, and the page raises no error.
  await bare.locator('[data-testid="releases-grants-show"]').click();
  await expect.poll(() => bareApi.grantsGets).toBe(1);
  await expect.poll(() => bareApi.runsGets).toBe(1);
  expect(bareApi.runsQueries[0]).toBe('?limit=20');
  await expect(bare.locator('[data-testid="releases-grants-show"]')).toHaveText(
    'Refresh standing grants',
  );
  expect(bareApi.auditGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- The view's source ----------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'releases.js'), 'utf8');

  // The file declares none of the four functions the panel carries.
  const movedFunctions = [
    'loadTransfers',
    'transfersHtml',
    'transfersTableHtml',
    'transfersRowHtml',
  ];
  for (const name of movedFunctions) {
    const declared = new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource);
    expect(declared, 'releases.js still declares ' + name).toBe(false);
  }

  // It no longer names any of the constants the panel holds or
  // transfersSeq.
  const panelNames = [
    'TRANSFERS_PATH',
    'TRANSFERS_SHOW_LABEL',
    'TRANSFERS_REFRESH_LABEL',
    'TRANSFERS_ADMIN_ERROR',
    'TRANSFERS_GENERIC_ERROR',
    'TRANSFERS_EMPTY_NOTE',
    'transfersSeq',
  ];
  for (const name of panelNames) {
    const named = new RegExp('\\b' + name + '\\b').test(viewSource);
    expect(named, 'releases.js still names ' + name).toBe(false);
  }

  // It no longer reads the section's state field.
  expect(viewSource.includes('state.transfers')).toBe(false);
});
