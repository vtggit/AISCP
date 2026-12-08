// Proving spec for AIERP issue #1891 — the "Standing grants"
// section of the Releases view (#/releases): it moves out of
// app/js/releases.js into a module of its own,
// app/js/releases-grants.js, which registers itself on
// window.ReleasesPanels under the name "grants". The view lists its
// panels in PANEL_NAMES, attaches the registered ones at boot with
// one host object ({ rootEl, render, isAdmin, datePart }), puts their
// sections where the section stood — below the Transfer orders
// section — and calls each panel's reset() on sign-out, before it
// renders. A panel listens on the root for the events of its own
// controls, and a page without the panel module loses the section
// and its reads while the rest of the screen works without it.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with page.route (registered before the sign-in's
// auth routes, the way bootAs requires): the releases — three
// orders —; the transfer audit — an empty list —; the grants — two:
// id 2, an in-force order-plan grant of 5,000 per order and 20,000
// per day with a data age of 26 hours, created on 2026-11-12 by
// admin1, and id 1, a transfer grant of 1,500 and 9,000 with 12
// hours, created on 2026-11-02 by admin1 and revoked on 2026-11-10
// by admin1 —; the runs — three: a failed order-plan run started at
// 2026-11-14T22:05:00+02:00 with no documents and the reason
// "Acumatica writes are disabled", a released order-plan run started
// at 2026-11-14T18:40:00+00:00 with two documents worth 1563.5 and
// one entry left out, and a nothing-due transfer run started at
// 2026-11-13T06:00:00+00:00 —; the settings, with
// erp.standing_grants_enabled true; the create — a 201 the test can
// swap for a 409 —; and the revoke — a 200. Each create's body and
// each revoke's path is recorded, and while the test holds them the
// grants reads wait to be answered; a 404 for anything else. The
// sign-in goes through bootAs in app/tests/session.js, as an admin,
// on #/releases, and every page error is recorded.
//
// Proves, at 1440x900:
//   * with the panel, as an admin: window.ReleasesPanels.grants is
//     registered with attach, render and reset; once the releases
//     table shows, the section's heading reads "Standing grants" and
//     its button "Show standing grants", the screen's last two
//     sections are the Transfer orders section and the grants
//     section in that order, and no grants or runs read has gone
//     out; "Show transfer orders" reads the audit once, with
//     ?limit=50, and shows "No transfer orders released yet.";
//     "Show standing grants" reads the grants once, the runs once,
//     with ?limit=20, and the settings once, and the button reads
//     "Refresh standing grants" and the switch line "Standing
//     grants are on."; the grants table's rows and the runs
//     table's rows read the cells the criterion names (the revoked
//     row's last cell empty), the first run's outcome badge has the
//     class rl-grant-outcome--failed, and the create form shows;
//     with 2500, 10000 and 24 typed into the form's three inputs, a
//     click on the first row's "Revoke" turns it into "Confirm
//     revoke" beside a "Cancel" with the inputs still holding what
//     was typed; "Cancel" turns it back into "Revoke" and sends
//     nothing; "Create grant" sends one POST with the stated body
//     and then the three reads again; with the create answering 409
//     the conflict message shows and no read goes out; with the
//     per-order input emptied no POST goes out and the limits
//     message shows; "Revoke", then "Confirm revoke", sends one
//     POST to /api/standing-grants/2/revoke and then the three
//     reads again, and the row reads "Revoke" again; with the
//     grants reads held, "Refresh standing grants" sends a fourth
//     grants read; window.Releases.reset() clears the section — the
//     button reads "Show standing grants" and there is no grants
//     table, runs table, switch line or form — and once the held
//     read is answered the section still shows none of them;
//     window.Releases.activate() reads the releases again and no
//     grants; "Show standing grants" then shows the two grants with
//     six columns, the same cells without "Revoke" and the empty
//     cell, and no form — the reset cleared the role — and the page
//     raises no error;
//   * with the panel, as a non-admin (role 'user') after a full
//     reload: the releases table shows, "Show standing grants"
//     shows the two grants with six columns, no create form and no
//     Revoke control, and the page raises no error;
//   * without it: a second page aborts its request for
//     js/releases-grants.js — the releases table shows, with no
//     grants section and no window.ReleasesPanels.grants, and the
//     Transfer orders section is the screen's last; Refresh reads
//     the releases again, and the table shows; "Show transfer
//     orders" shows "No transfer orders released yet."; no grants
//     or runs read goes out, and the page raises no error;
//   * the view's source: app/js/releases.js declares none of the
//     twenty-seven functions the panel carries, no longer names any
//     of the constants the panel holds, grantsSeq or formGen, and
//     no longer reads state.grants.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1891 freeform"): the merge gate builds its junit nodeids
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

// The grants' answer, in the answer's order: the in-force order-plan
// grant first, the revoked transfer grant second.
function freshGrants() {
  return [
    {
      id: 2,
      process: 'order_plan_release',
      max_document_value: 5000,
      max_daily_value: 20000,
      max_data_age_hours: 26,
      created_at: '2026-11-12T09:15:00+00:00',
      created_by: 'admin1',
      revoked_at: null,
      revoked_by: null,
      in_force: true,
    },
    {
      id: 1,
      process: 'transfer_release',
      max_document_value: 1500,
      max_daily_value: 9000,
      max_data_age_hours: 12,
      created_at: '2026-11-02T14:00:00+00:00',
      created_by: 'admin1',
      revoked_at: '2026-11-10T08:30:00+00:00',
      revoked_by: 'admin1',
      in_force: false,
    },
  ];
}

// The runs' answer, in the answer's order: a failed run (22:05 at
// +02:00 is 20:05 UTC), a released run (two documents, 1,563.50, one
// entry left out) and a nothing-due run.
function freshRuns() {
  return [
    {
      id: 31,
      process: 'order_plan_release',
      grant_id: 2,
      started_at: '2026-11-14T22:05:00+02:00',
      outcome: 'failed',
      reason: 'Acumatica writes are disabled',
      documents: 0,
      value: 0,
      left_out: [],
    },
    {
      id: 32,
      process: 'order_plan_release',
      grant_id: 2,
      started_at: '2026-11-14T18:40:00+00:00',
      outcome: 'released',
      reason: null,
      documents: 2,
      value: 1563.5,
      left_out: [
        {
          site_code: 'RETAIL',
          supplier_code: 'ELEEASTCOM',
          value: 5200,
          reason: 'daily_limit',
        },
      ],
    },
    {
      id: 33,
      process: 'transfer_release',
      grant_id: 1,
      started_at: '2026-11-13T06:00:00+00:00',
      outcome: 'nothing_due',
      reason: null,
      documents: 0,
      value: 0,
      left_out: [],
    },
  ];
}

// The settings read's answer: the erp.standing_grants_enabled entry
// (value true) the switch line reads.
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
// every request, so the test can steer the create's status
// (ctrl.createStatus, 201 or 409) and hold the grants reads
// (ctrl.holdGrants: the read waits in ctrl.held until the test
// answers it; ctrl.grantsAnswered counts the answers that land).
// Every read is counted, each read's query is kept per route, each
// create's body and each revoke's path is recorded; a 404 for
// anything else.
async function mockReleasesApi(page) {
  const ctrl = {
    grantStore: freshGrants(),
    runsAnswer: freshRuns(),
    createStatus: 201,
    holdGrants: false,
    held: [],
    releasesGets: 0,
    auditGets: 0,
    grantsGets: 0,
    grantsAnswered: 0,
    runsGets: 0,
    runsAnswered: 0,
    settingsGets: 0,
    settingsAnswered: 0,
    auditQueries: [],
    grantsQueries: [],
    runsQueries: [],
    createPosts: [],
    revokePosts: [],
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
      return route.fulfill({ status: 200, json: [] });
    }
    if (url.pathname === '/api/standing-grants' && method === 'GET') {
      ctrl.grantsGets += 1;
      ctrl.grantsQueries.push(url.search);
      const body = ctrl.grantStore.map((row) => ({ ...row }));
      const answer = () => {
        ctrl.grantsAnswered += 1;
        route.fulfill({ status: 200, json: body });
      };
      if (ctrl.holdGrants) {
        ctrl.held.push(answer);
        return;
      }
      return answer();
    }
    if (url.pathname === '/api/standing-grants' && method === 'POST') {
      const body = request.postDataJSON();
      ctrl.createPosts.push(body);
      if (ctrl.createStatus === 201) {
        return route.fulfill({ status: 201, json: { id: 100, process: body.process } });
      }
      return route.fulfill({ status: ctrl.createStatus, json: { detail: 'Conflict' } });
    }
    if (url.pathname === '/api/standing-grants/runs' && method === 'GET') {
      ctrl.runsGets += 1;
      ctrl.runsQueries.push(url.search);
      ctrl.runsAnswered += 1;
      return route.fulfill({ status: 200, json: ctrl.runsAnswer.map((row) => ({ ...row })) });
    }
    const revokeMatch = /^\/api\/standing-grants\/(\d+)\/revoke$/.exec(url.pathname);
    if (revokeMatch && method === 'POST') {
      ctrl.revokePosts.push(url.pathname);
      // A 200 that leaves the store untouched: the grant stays
      // in force, so the row's Revoke control survives the reads the
      // criterion asks for afterwards.
      return route.fulfill({ status: 200, json: { id: Number(revokeMatch[1]) } });
    }
    if (url.pathname === '/api/settings' && method === 'GET') {
      ctrl.settingsGets += 1;
      ctrl.settingsAnswered += 1;
      return route.fulfill({ status: 200, json: SETTINGS_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };
  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue1891 freeform', async ({ page }) => {
  page.setViewportSize({ width: 1440, height: 900 });

  const section = page.locator('[data-testid="releases-grants"]');
  const showButton = page.locator('[data-testid="releases-grants-show"]');
  const switchLine = page.locator('[data-testid="releases-grants-switch"]');
  const grantsTable = page.locator('[data-testid="releases-grants-table"]');
  const grantRows = page.locator('[data-testid="releases-grant"]');
  const runsTable = page.locator('[data-testid="releases-grant-runs"]');
  const runRows = page.locator('[data-testid="releases-grant-run"]');
  const form = page.locator('[data-testid="releases-grant-form"]');
  const formError = page.locator('[data-testid="releases-grant-form-error"]');
  const perOrderInput = page.locator('[data-testid="releases-grant-per-order"]');
  const perDayInput = page.locator('[data-testid="releases-grant-per-day"]');
  const dataAgeInput = page.locator('[data-testid="releases-grant-data-age"]');
  const createButton = page.locator('[data-testid="releases-grant-create"]');
  const releasesTable = page.locator('[data-testid="releases-table"]');
  const releaseRows = page.locator('tr.rl-row');
  const transfersShow = page.locator('[data-testid="releases-transfers-show"]');
  const transfersEmpty = page.locator('[data-testid="releases-transfers-empty"]');

  // A table row's cells as flat text, in the row's order.
  const grantCells = (index) => grantRows.nth(index).locator('td').allTextContents();
  const runCells = (index) => runRows.nth(index).locator('td').allTextContents();

  // Answer every grants read the test held.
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
    const panel = window.ReleasesPanels && window.ReleasesPanels.grants;
    return {
      attach: panel ? typeof panel.attach : null,
      render: panel ? typeof panel.render : null,
      reset: panel ? typeof panel.reset : null,
    };
  });
  expect(panelShape).toEqual({ attach: 'function', render: 'function', reset: 'function' });

  // Once the releases table shows, the section's heading reads
  // "Standing grants" and its button "Show standing grants".
  await expect(releasesTable).toBeVisible();
  await expect(releaseRows).toHaveCount(3);
  await expect(section.locator('.rl-grants-title')).toHaveText('Standing grants');
  await expect(showButton).toHaveText('Show standing grants');

  // The screen's last two sections are the Transfer orders section
  // and the grants section, in that order.
  const lastTwo = await page.evaluate(() =>
    Array.from(document.querySelector('#releases-root .rl').children)
      .slice(-2)
      .map((element) => element.getAttribute('data-testid')),
  );
  expect(lastTwo).toEqual(['releases-transfers', 'releases-grants']);

  // No grants or runs read has gone out.
  expect(api.grantsGets).toBe(0);
  expect(api.runsGets).toBe(0);

  // "Show transfer orders" reads the audit once, with ?limit=50, and
  // shows the empty note.
  await transfersShow.click();
  await expect.poll(() => api.auditGets).toBe(1);
  expect(api.auditQueries[0]).toBe('?limit=50');
  await expect(transfersEmpty).toHaveText('No transfer orders released yet.');

  // "Show standing grants" reads the grants once, the runs once,
  // with ?limit=20, and the settings once ... (the grants read held
  // while the section is inspected without it).
  api.holdGrants = true;
  await showButton.click();
  await expect.poll(() => api.grantsGets).toBe(1);
  await expect.poll(() => api.runsGets).toBe(1);
  await expect.poll(() => api.settingsGets).toBe(1);
  expect(api.runsQueries[0]).toBe('?limit=20');

  // ... the button reads "Refresh standing grants" and the switch
  // line reads "Standing grants are on."
  await expect(showButton).toHaveText('Refresh standing grants');
  await expect(switchLine).toHaveText('Standing grants are on.');

  // ... and once the held grants read is answered, the grants table
  // shows.
  releaseHeld(api);
  await expect.poll(() => api.grantsAnswered).toBe(1);
  await expect(grantRows).toHaveCount(2);

  // The hold is lifted: the later clicks' reads must land.
  api.holdGrants = false;

  // The grants table's rows, in the answer's order: the in-force
  // row's last cell its "Revoke" button, the revoked row's an empty
  // cell.
  expect(await grantCells(0)).toEqual([
    'Order plan',
    '$5,000.00',
    '$20,000.00',
    '26 h',
    '2026-11-12 by admin1',
    'In force',
    'Revoke',
  ]);
  expect(await grantCells(1)).toEqual([
    'Transfers',
    '$1,500.00',
    '$9,000.00',
    '12 h',
    '2026-11-02 by admin1',
    'Revoked 2026-11-10 by admin1',
    '',
  ]);

  // The runs table's rows, in the answer's order.
  expect(await runCells(0)).toEqual([
    '2026-11-14 20:05',
    'Order plan',
    'Failed',
    EM_DASH,
    EM_DASH,
    'Acumatica writes are disabled',
  ]);
  expect(await runCells(1)).toEqual([
    '2026-11-14 18:40',
    'Order plan',
    'Released',
    '2 order(s), $1,563.50',
    '1',
    EM_DASH,
  ]);
  expect(await runCells(2)).toEqual([
    '2026-11-13 06:00',
    'Transfers',
    'Nothing due',
    EM_DASH,
    EM_DASH,
    EM_DASH,
  ]);

  // The first run's outcome badge has the failed class, and the
  // admin's create form shows.
  await expect(runRows.nth(0).locator('[data-testid="releases-grant-run-outcome"]')).toHaveClass(
    /rl-grant-outcome--failed/,
  );
  await expect(form).toBeVisible();

  // With 2500, 10000 and 24 typed into the form's three inputs, a
  // click on the first row's "Revoke" turns it into "Confirm revoke"
  // beside a "Cancel" ...
  await perOrderInput.fill('2500');
  await perDayInput.fill('10000');
  await dataAgeInput.fill('24');
  const firstRevoke = grantRows.nth(0).locator('[data-testid="releases-grant-revoke"]');
  await firstRevoke.click();
  await expect(firstRevoke).toHaveText('Confirm revoke');
  await expect(grantRows.nth(0).locator('[data-testid="releases-grant-cancel"]')).toHaveText(
    'Cancel',
  );

  // ... and the inputs still hold what was typed.
  expect(await perOrderInput.inputValue()).toBe('2500');
  expect(await perDayInput.inputValue()).toBe('10000');
  expect(await dataAgeInput.inputValue()).toBe('24');

  // "Cancel" turns it back into "Revoke" and sends nothing.
  await grantRows.nth(0).locator('[data-testid="releases-grant-cancel"]').click();
  await expect(firstRevoke).toHaveText('Revoke');
  expect(api.createPosts).toEqual([]);
  expect(api.revokePosts).toEqual([]);

  // "Create grant" sends one POST with the stated body, then the
  // grants, runs and settings reads again.
  await createButton.click();
  await expect.poll(() => api.createPosts.length).toBe(1);
  expect(api.createPosts[0]).toEqual({
    process: 'order_plan_release',
    max_document_value: 2500,
    max_daily_value: 10000,
    max_data_age_hours: 24,
  });
  await expect.poll(() => api.grantsGets).toBe(2);
  await expect.poll(() => api.runsGets).toBe(2);
  await expect.poll(() => api.settingsGets).toBe(2);

  // With the create answering 409, "Create grant" shows the
  // conflict message and sends no read.
  api.createStatus = 409;
  await createButton.click();
  await expect(formError).toHaveText(
    'A grant for this process is already in force. Revoke it first.',
  );
  expect(api.createPosts.length).toBe(2);
  expect(api.grantsGets).toBe(2);
  expect(api.runsGets).toBe(2);
  expect(api.settingsGets).toBe(2);

  // With the per-order input emptied, "Create grant" sends no POST
  // and shows the limits message.
  await perOrderInput.fill('');
  await createButton.click();
  await expect(formError).toHaveText(
    'Check the limits: the daily limit must not be below the per-order limit, and the data age must be from 1 to 168 hours.',
  );
  expect(api.createPosts.length).toBe(2);

  // "Revoke", then "Confirm revoke", sends one POST to the row's
  // revoke path, then the three reads again, and the row reads
  // "Revoke" again.
  await firstRevoke.click();
  await expect(firstRevoke).toHaveText('Confirm revoke');
  await firstRevoke.click();
  await expect.poll(() => api.revokePosts.length).toBe(1);
  expect(api.revokePosts[0]).toBe('/api/standing-grants/2/revoke');
  await expect.poll(() => api.grantsGets).toBe(3);
  await expect.poll(() => api.runsGets).toBe(3);
  await expect.poll(() => api.settingsGets).toBe(3);
  await expect(firstRevoke).toHaveText('Revoke');

  // Every read of the click has landed before the test holds the
  // next one: a held answer would keep the button disabled.
  await expect.poll(() => api.grantsAnswered).toBe(3);
  await expect.poll(() => api.runsAnswered).toBe(3);
  await expect.poll(() => api.settingsAnswered).toBe(3);

  // With the grants reads held, "Refresh standing grants" sends a
  // fourth grants read.
  api.holdGrants = true;
  await showButton.click();
  await expect.poll(() => api.grantsGets).toBe(4);

  // window.Releases.reset() clears the section.
  await page.evaluate(() => window.Releases.reset());
  await expect(showButton).toHaveText('Show standing grants');
  await expect(grantsTable).toHaveCount(0);
  await expect(runsTable).toHaveCount(0);
  await expect(switchLine).toHaveCount(0);
  await expect(form).toHaveCount(0);

  // Once the held read is answered, the section still shows none of
  // them: the reset moved the section's sequence on, so the answer
  // is a past session's.
  releaseHeld(api);
  await expect.poll(() => api.grantsAnswered).toBe(4);
  await page.waitForTimeout(150);
  await expect(showButton).toHaveText('Show standing grants');
  await expect(grantsTable).toHaveCount(0);
  await expect(runsTable).toHaveCount(0);
  await expect(switchLine).toHaveCount(0);
  await expect(form).toHaveCount(0);

  // window.Releases.activate() reads the releases again and no
  // grants.
  api.holdGrants = false;
  const releasesGetsBefore = api.releasesGets;
  await page.evaluate(() => window.Releases.activate());
  await expect.poll(() => api.releasesGets).toBe(releasesGetsBefore + 1);
  expect(api.grantsGets).toBe(4);
  await expect(releaseRows).toHaveCount(3);

  // "Show standing grants" then shows the two grants with six
  // columns — the same cells without "Revoke" and the empty cell —
  // and no form: the reset cleared the role.
  await showButton.click();
  await expect.poll(() => api.grantsGets).toBe(5);
  await expect(grantRows).toHaveCount(2);
  expect(await grantsTable.locator('thead th').allTextContents()).toEqual([
    'Process',
    'Per order',
    'Per day',
    'Data age',
    'Created',
    'State',
  ]);
  expect(await grantCells(0)).toEqual([
    'Order plan',
    '$5,000.00',
    '$20,000.00',
    '26 h',
    '2026-11-12 by admin1',
    'In force',
  ]);
  expect(await grantCells(1)).toEqual([
    'Transfers',
    '$1,500.00',
    '$9,000.00',
    '12 h',
    '2026-11-02 by admin1',
    'Revoked 2026-11-10 by admin1',
  ]);
  await expect(form).toHaveCount(0);

  // The page raised no error.
  expect(adminErrors).toEqual([]);

  // --- With the panel, as a non-admin (role 'user'), after a full
  //     reload --------------------------------------------------------
  const viewerErrors = [];
  page.on('pageerror', (error) => viewerErrors.push(String(error)));

  const viewerApi = await mockReleasesApi(page);
  // The admin session's token would otherwise carry the reload
  // straight into the app, skipping the sign-in card the walk needs.
  await page.evaluate(() => {
    sessionStorage.clear();
  });
  await page.goto('/');
  await bootAs(page, '/#/releases', 'user');

  // The releases table shows, and "Show standing grants" shows the
  // two grants with six columns — no create form, no Revoke
  // control — while the page still renders.
  await expect(releasesTable).toBeVisible();
  await expect(releaseRows).toHaveCount(3);
  await showButton.click();
  await expect.poll(() => viewerApi.grantsGets).toBe(1);
  await expect(grantRows).toHaveCount(2);
  expect(await grantsTable.locator('thead th').allTextContents()).toEqual([
    'Process',
    'Per order',
    'Per day',
    'Data age',
    'Created',
    'State',
  ]);
  expect(await grantCells(0)).toEqual([
    'Order plan',
    '$5,000.00',
    '$20,000.00',
    '26 h',
    '2026-11-12 by admin1',
    'In force',
  ]);
  await expect(form).toHaveCount(0);
  await expect(page.locator('[data-testid="releases-grant-revoke"]')).toHaveCount(0);
  expect(viewerErrors).toEqual([]);

  // --- Without it: the panel's script aborts -------------------------
  const bare = await page.context().newPage();
  const bareErrors = [];
  bare.on('pageerror', (error) => bareErrors.push(String(error)));
  await bare.route('**/js/releases-grants.js', (route) => route.abort());
  const bareApi = await mockReleasesApi(bare);
  await bootAs(bare, '/#/releases', 'admin');

  // The releases table shows, with no grants section and no
  // window.ReleasesPanels.grants, and the Transfer orders section is
  // the screen's last.
  await expect(bare.locator('[data-testid="releases-table"]')).toBeVisible();
  await expect(bare.locator('tr.rl-row')).toHaveCount(3);
  await expect(bare.locator('[data-testid="releases-grants"]')).toHaveCount(0);
  const barePanel = await bare.evaluate(
    () => Boolean(window.ReleasesPanels && window.ReleasesPanels.grants),
  );
  expect(barePanel).toBe(false);
  const bareLastSection = await bare.evaluate(() => {
    const children = Array.from(document.querySelector('#releases-root .rl').children);
    return children[children.length - 1].getAttribute('data-testid');
  });
  expect(bareLastSection).toBe('releases-transfers');

  // Refresh reads the releases again, and the table shows.
  const bareReleasesBefore = bareApi.releasesGets;
  await bare.locator('[data-testid="releases-refresh"]').click();
  await expect.poll(() => bareApi.releasesGets).toBe(bareReleasesBefore + 1);
  await expect(bare.locator('tr.rl-row')).toHaveCount(3);

  // "Show transfer orders" shows the empty note; no grants or runs
  // read goes out, and the page raises no error.
  await bare.locator('[data-testid="releases-transfers-show"]').click();
  await expect.poll(() => bareApi.auditGets).toBe(1);
  await expect(bare.locator('[data-testid="releases-transfers-empty"]')).toHaveText(
    'No transfer orders released yet.',
  );
  expect(bareApi.grantsGets).toBe(0);
  expect(bareApi.runsGets).toBe(0);
  expect(bareErrors).toEqual([]);

  // --- The view's source ----------------------------------------------
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'releases.js'), 'utf8');

  // The file declares none of the twenty-seven functions the panel
  // carries.
  const movedFunctions = [
    'loadGrants',
    'grantsErrorWith',
    'createGrant',
    'armRevoke',
    'cancelRevoke',
    'confirmRevoke',
    'grantsHtml',
    'switchHtml',
    'grantsTableHtml',
    'grantInForce',
    'grantRowHtml',
    'grantCreatedHtml',
    'grantRevokeCellHtml',
    'grantFormHtml',
    'runsTableHtml',
    'runRowHtml',
    'outcomeBadgeHtml',
    'pad2',
    'utcStamp',
    'dollarsAndCents',
    'dataAgeText',
    'processLabel',
    'sentText',
    'heldBackText',
    'parseLimit',
    'onRootSubmit',
    'onRootInput',
  ];
  for (const name of movedFunctions) {
    const declared = new RegExp('function\\s+' + name + '\\s*\\(').test(viewSource);
    expect(declared, 'releases.js still declares ' + name).toBe(false);
  }

  // It no longer names any of the constants the panel holds,
  // grantsSeq or formGen.
  const panelNames = [
    'GRANTS_PATH',
    'GRANTS_RUNS_PATH',
    'SETTINGS_PATH',
    'GRANTS_ENABLED_KEY',
    'GRANTS_SHOW_LABEL',
    'GRANTS_REFRESH_LABEL',
    'GRANTS_GENERIC_ERROR',
    'GRANTS_EMPTY_NOTE',
    'RUNS_EMPTY_NOTE',
    'GRANTS_SWITCH_ON',
    'GRANTS_SWITCH_OFF',
    'GRANT_CREATE_CONFLICT',
    'GRANT_CREATE_INVALID',
    'GRANT_CREATE_FORBIDDEN',
    'GRANT_CREATE_FAILED',
    'GRANT_REVOKE_FAILED',
    'PROCESS_LABEL',
    'OUTCOME_LABEL',
    'DOLLAR_CENTS_FORMATTER',
    'grantsSeq',
    'formGen',
  ];
  for (const name of panelNames) {
    const named = new RegExp('\\b' + name + '\\b').test(viewSource);
    expect(named, 'releases.js still names ' + name).toBe(false);
  }

  // It no longer reads the grants' state field.
  expect(viewSource.includes('state.grants')).toBe(false);
});
