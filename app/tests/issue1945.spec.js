// Proving spec for AIERP issue #1945 — the "Order plan" screen
// (#/orders, app/js/orders.js): the suggested and chosen top-ups
// moved out of the view into the view's top-ups panel, a module of
// its own, app/js/orders-topups.js, loaded right before the view and
// registered on window.OrdersPanels under the name "topups".
//
// The panel registers with the seven functions the view calls —
// attach, render, reset, click, groupSection, planSettled and
// addReleaseFields. The view's panel list gains "topups", its host
// object gains the panel's names, and the view's three new helpers
// call the panel in the panel order: panelSectionsHtml(group) joins
// groupSection(group) into the short supplier blocks, right after
// the lines' table; settlePanels(answer, moved) settles every plan
// read through planSettled (the malformed answer and the failed read
// as null with no move, the valid answer with its moved flag); and
// panelReleaseFields(supplierCode, body) adds the ticked top-ups to
// the release body, absent with no row ticked.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route('**/api/**', handler), the
// handler defined before it is registered with page.route, and the
// sign-in goes through the shared session module (bootAs) after the
// catch-all is in place. The admin pass signs in as an admin through
// the development token card. The mocked supply-plan answer
// (horizon 7) has two acumatica blocks, each with one line at site
// 159: "Alpha Supply" (S-A, vendor V-A) with the line X, worth
// $1,800.00, against a minimum of $2,500.00 ($700.00 short), and
// "Beta Supply" (S-B, vendor V-B) with the line Y, worth $900.00,
// against a minimum of $500.00, not short; the test can swap the
// plan for the same plan with X at 190 units worth $1,900.00
// ($600.00 short), or for a 500. The mocked top-ups answer has one
// entry for S-A — T1 at site 159 ($450.00) and T2 at site 160
// ($300.00) — reaching the minimum, and carrying the suggestion
// "add_top_ups" with the reason "Two items due within the month
// reach the minimum.". The supplier risk answer lists no supplier,
// the release preview answers with nothing to release, and the test
// keeps each preview's request body; everything else gets a 404.
//
// With the panel: the registration, the two blocks (one plan read
// and one top-ups read gone out, Alpha's short badge and minimum
// line, Alpha's one top-ups section — a child of the block, right
// after the element that holds its lines' table — with the heading,
// the suggestion line, two rows each with an unticked checkbox, and
// the outcome, and no section in Beta), ticking T1's running line
// and Alpha's release body with T1's top-up, ticking T2 closing
// Alpha's release panel without a request and meeting the minimum,
// Beta's release body without a top_ups key, the refreshes — the
// same answers keeping both ticks and the line, the moved plan
// clearing them with the new short badge, and the failed plan
// sending no top-ups read and no section — and window.Orders.reset()
// with window.Orders.activate() reading both once more, the section
// back with its two rows and no running line (the reset also forgets
// the admin role until the next sign-in, so the checkboxes are not
// looked for then). The page raises no error.
//
// Without the top-ups panel: a second page aborts its request for
// js/orders-topups.js and, on it, the two blocks show with Alpha's
// short badge and minimum line, no top-ups section and no
// window.OrdersPanels.topups, Alpha's release body without a
// top_ups key, no top-ups read, and no page error.
//
// The non-admin pass (role 'user') runs in the same test after a
// full reload, signed in through the shared session module: the page
// still renders — the two blocks and Alpha's top-ups section with
// its two rows — while the admin-only controls, the release control
// and the top-up checkboxes, stay absent.
//
// The view's source, read from disk, declares none of the eighteen
// functions the panel now holds, no longer names TOP_UPS_PATH,
// topUpsSeq or topUpsPrev, and no longer reads state.topUps,
// state.topUpsLoading, state.topUpsError or state.chosenTopUps; its
// PANEL_NAMES lists 'topups'.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue1945 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');
const fs = require('fs');
const path = require('path');

// The freeform pass runs several sub-scenarios in one test; give slow
// CI runners room without weakening the assertions.
test.setTimeout(90000);

// One plan line, the fields the view's row renders.
function planLine(itemCode, siteCode, extra) {
  return Object.assign(
    {
      item_code: itemCode,
      site_code: siteCode,
      position_units: 10,
      reorder_point_units: 30,
      daily_demand: 2,
      due_in_days: 0,
      order_by: '2026-12-10',
      lead_time_days: 5,
      arrives_on: '2026-12-15',
      raw_quantity: 1,
      quantity: 1,
      adjustments: [],
      short_of_need: false,
      terms: null,
      unit_cost: null,
      value: null,
      arithmetic: 'raw 1',
      supplier_code: null,
      source_system: null,
    },
    extra || {},
  );
}

// The mocked supply-plan answer (horizon 7): the two acumatica
// blocks, each with one line at site 159. The 'moved' variant is the
// same plan with X at 190 units, worth $1,900.00 ($600.00 short).
function planAnswer(variant) {
  const xQuantity = variant === 'moved' ? 190 : 180;
  const xValue = variant === 'moved' ? '1900.00' : '1800.00';
  return {
    as_of: '2026-12-01',
    horizon_days: 7,
    line_count: 2,
    total_value: xQuantity * 10 + 900,
    suppliers: [
      {
        supplier_code: 'S-A',
        source_system: 'acumatica',
        vendor_code: 'V-A',
        name: 'Alpha Supply',
        line_count: 1,
        total_value: xValue,
        minimum: '2500.00',
        shortfall: variant === 'moved' ? '600.00' : '700.00',
        lines: [
          planLine('X', '159', {
            quantity: xQuantity,
            raw_quantity: xQuantity,
            unit_cost: 10,
            value: xValue,
            arithmetic: 'raw ' + xQuantity,
            supplier_code: 'S-A',
            source_system: 'acumatica',
          }),
        ],
      },
      {
        supplier_code: 'S-B',
        source_system: 'acumatica',
        vendor_code: 'V-B',
        name: 'Beta Supply',
        line_count: 1,
        total_value: '900.00',
        minimum: '500.00',
        shortfall: '0.00',
        lines: [
          planLine('Y', '159', {
            quantity: 90,
            raw_quantity: 90,
            unit_cost: 10,
            value: '900.00',
            arithmetic: 'raw 90',
            supplier_code: 'S-B',
            source_system: 'acumatica',
          }),
        ],
      },
    ],
  };
}

// The mocked top-ups answer: one entry for S-A — T1 at site 159 and
// T2 at site 160 — reaching the minimum, with the add_top_ups
// suggestion and its reason.
const TOP_UPS_ANSWER = {
  as_of: '2026-12-01',
  horizon_days: 7,
  lookahead_days: 30,
  suppliers: [
    {
      supplier_code: 'S-A',
      source_system: 'acumatica',
      reaches_minimum: true,
      suggestion: 'add_top_ups',
      suggestion_reason: 'Two items due within the month reach the minimum.',
      top_ups: [
        {
          item_code: 'T1',
          site_code: '159',
          due_in_days: 10,
          order_by: '2026-12-10',
          quantity: 3,
          value: '450.00',
          holding_cost: '3.11',
        },
        {
          item_code: 'T2',
          site_code: '160',
          due_in_days: 15,
          order_by: '2026-12-15',
          quantity: 2,
          value: '300.00',
          holding_cost: '2.07',
        },
      ],
    },
  ],
};

// The supplier risk answer: no supplier rated — the blocks' heads
// carry no risk badge, and the short badge stands alone.
const RISK_ANSWER = {
  as_of: '2026-12-01',
  suppliers: [],
};

// The release preview's answer: nothing to release.
const RELEASE_ANSWER = {
  groups: [],
  unreleasable: [],
};

// Mock every /api/* call the app makes with ONE route handler,
// defined before it is registered with page.route (the shared
// session's auth routes register after it and answer the auth paths
// first). The handler reads ctrl on every request, so the test can
// steer the plan (ctrl.planVariant, 'base' or 'moved', or a 500
// through ctrl.planFailed); the top-ups, risk and release answers
// are fixed. Every plan read is counted in ctrl.planGets, every
// top-ups read in ctrl.topUpsGets, and each release POST's method,
// raw body and parsed body land in ctrl.releasePosts.
async function mockOrdersApi(page) {
  const ctrl = {
    planVariant: 'base',
    planFailed: false,
    planGets: 0,
    topUpsGets: 0,
    riskGets: 0,
    releasePosts: [],
  };

  const handler = (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathName = url.pathname;
    if (pathName === '/api/supply-plan') {
      ctrl.planGets += 1;
      if (ctrl.planFailed) {
        return route.fulfill({ status: 500, json: { detail: 'boom' } });
      }
      return route.fulfill({
        status: 200,
        json: planAnswer(ctrl.planVariant),
      });
    }
    if (pathName === '/api/supply-plan/top-ups') {
      ctrl.topUpsGets += 1;
      return route.fulfill({ status: 200, json: TOP_UPS_ANSWER });
    }
    if (pathName === '/api/supplier-risk') {
      ctrl.riskGets += 1;
      return route.fulfill({ status: 200, json: RISK_ANSWER });
    }
    if (pathName === '/api/supply-plan/release') {
      const raw = request.postData();
      let body = null;
      try {
        body = JSON.parse(raw);
      } catch (error) {
        body = raw;
      }
      ctrl.releasePosts.push({ method: request.method(), raw, body });
      return route.fulfill({ status: 200, json: RELEASE_ANSWER });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  };

  await page.route('**/api/**', handler);
  return ctrl;
}

test('issue1945 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // --- with the panel: the admin pass ---------------------------------
  // The catch-all mock first, then the shared session's sign-in as
  // the admin, landing on the Order plan screen.
  const ctrl = await mockOrdersApi(page);
  await bootAs(page, '/#/orders', 'admin');

  // Registration: the top-ups panel is on window.OrdersPanels under
  // its name, with exactly the seven functions the view calls.
  const panelKeys = await page.evaluate(() => {
    const panel = window.OrdersPanels && window.OrdersPanels.topups;
    return panel ? Object.keys(panel).sort() : null;
  });
  expect(panelKeys).toEqual([
    'addReleaseFields',
    'attach',
    'click',
    'groupSection',
    'planSettled',
    'render',
    'reset',
  ]);
  expect(pageErrors).toEqual([]);

  // The blocks: once the two blocks show, one plan read and one
  // top-ups read have gone out.
  const blocks = page.locator('[data-testid="orders-supplier"]');
  await expect(blocks).toHaveCount(2);
  await expect.poll(() => ctrl.planGets).toBe(1);
  await expect.poll(() => ctrl.topUpsGets).toBe(1);

  const alpha = blocks.nth(0);
  const beta = blocks.nth(1);
  await expect(alpha.locator('h2')).toHaveText('Alpha Supply');
  await expect(alpha.locator('[data-testid="orders-supplier-short"]')).toHaveText(
    'Below minimum by $700.00',
  );
  await expect(alpha.locator('[data-testid="orders-supplier-minimum"]')).toHaveText(
    'Supplier minimum $2,500.00',
  );

  // Alpha holds one top-ups section: a child of the block, right
  // after the element that holds its lines' table.
  const alphaSection = alpha.locator('[data-testid="orders-top-ups"]');
  await expect(alphaSection).toHaveCount(1);
  const placement = await alphaSection.evaluate((section) => {
    const block = section.parentElement;
    const linesRegion = block ? block.querySelector('.op-lines-region') : null;
    return {
      childOfBlock:
        block !== null && block.getAttribute('data-testid') === 'orders-supplier',
      afterLines: linesRegion !== null && linesRegion.nextElementSibling === section,
    };
  });
  expect(placement).toEqual({ childOfBlock: true, afterLines: true });

  // ... with the heading, the suggestion line, two rows each with an
  // unticked checkbox, and the outcome.
  await expect(alphaSection.locator('h3')).toHaveText('Suggested top-ups');
  await expect(alphaSection.locator('[data-testid="orders-top-ups-suggestion"]')).toHaveText(
    'Suggested: Add the top-ups. Two items due within the month reach the minimum.',
  );
  await expect(alphaSection.locator('[data-testid="orders-top-up"]')).toHaveCount(2);
  const boxes = alphaSection.locator('[data-testid="orders-top-up-choose"]');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(alphaSection.locator('[data-testid="orders-top-ups-outcome"]')).toHaveText(
    'Adding these reaches the minimum.',
  );
  // Beta holds no top-ups section.
  await expect(beta.locator('[data-testid="orders-top-ups"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Ticks and releases.
  const chosenLine = page.locator('[data-testid="orders-top-ups-chosen"]');
  await expect(chosenLine).toHaveCount(0);

  // Ticking T1: the running line, the block's total plus T1's value,
  // still short.
  await boxes.nth(0).check();
  await expect(chosenLine).toHaveText(
    'With the chosen top-ups: $2,250.00 \u2014 still short by $250.00.',
  );

  // Alpha's release sends the preview body with T1's top-up, and the
  // preview answers with nothing to release.
  const alphaReleasePanel = alpha.locator('[data-testid="orders-release-panel"]');
  await alpha.locator('[data-testid="orders-release"]').click();
  await expect.poll(() => ctrl.releasePosts.length).toBe(1);
  expect(ctrl.releasePosts[0].method).toBe('POST');
  expect(ctrl.releasePosts[0].body).toEqual({
    horizon_days: 7,
    supplier_codes: ['S-A'],
    top_ups: [{ supplier_code: 'S-A', item_code: 'T1', site_code: '159' }],
  });
  await expect(alphaReleasePanel).toBeVisible();
  await expect(alphaReleasePanel.locator('[data-testid="orders-release-none"]')).toHaveCount(1);

  // Ticking T2 closes Alpha's release panel without a request, and
  // the line meets the minimum.
  await boxes.nth(1).check();
  await expect(alphaReleasePanel).toHaveCount(0);
  expect(ctrl.releasePosts.length).toBe(1);
  await expect(chosenLine).toHaveText(
    'With the chosen top-ups: $2,550.00 \u2014 meets the minimum.',
  );

  // Beta's release carries no top-up: its body is the screen's
  // horizon and its supplier code, nothing else.
  const betaReleasePanel = beta.locator('[data-testid="orders-release-panel"]');
  await beta.locator('[data-testid="orders-release"]').click();
  await expect.poll(() => ctrl.releasePosts.length).toBe(2);
  expect(ctrl.releasePosts[1].method).toBe('POST');
  expect(ctrl.releasePosts[1].body).toEqual({
    horizon_days: 7,
    supplier_codes: ['S-B'],
  });
  await expect(betaReleasePanel).toBeVisible();
  await betaReleasePanel.locator('[data-testid="orders-release-cancel"]').click();
  await expect(betaReleasePanel).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Refreshes.
  const refresh = page.locator('[data-testid="orders-refresh"]');

  // The same answers: the plan and the top-ups are read again, and
  // both ticks stay, with the same line.
  await refresh.click();
  await expect.poll(() => ctrl.planGets).toBe(2);
  await expect.poll(() => ctrl.topUpsGets).toBe(2);
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(chosenLine).toHaveText(
    'With the chosen top-ups: $2,550.00 \u2014 meets the minimum.',
  );

  // The moved plan: both reads again, the new short badge, and both
  // checkboxes unticked, with no line.
  ctrl.planVariant = 'moved';
  await refresh.click();
  await expect.poll(() => ctrl.planGets).toBe(3);
  await expect.poll(() => ctrl.topUpsGets).toBe(3);
  await expect(alpha.locator('[data-testid="orders-supplier-short"]')).toHaveText(
    'Below minimum by $600.00',
  );
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(chosenLine).toHaveCount(0);

  // The plan failing: no top-ups read, and no top-ups section shows.
  ctrl.planFailed = true;
  await refresh.click();
  await expect.poll(() => ctrl.planGets).toBe(4);
  expect(ctrl.topUpsGets).toBe(3);
  await expect(page.locator('[data-testid="orders-top-ups"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // Reset: window.Orders.reset() and then window.Orders.activate(),
  // with the plan answering again, read both once more. The section
  // is back with its two rows and no running line (the reset forgets
  // the admin role until the next sign-in, so the checkboxes are not
  // looked for).
  ctrl.planFailed = false;
  ctrl.planVariant = 'base';
  await page.evaluate(() => {
    window.Orders.reset();
    window.Orders.activate();
  });
  await expect.poll(() => ctrl.planGets).toBe(5);
  await expect.poll(() => ctrl.topUpsGets).toBe(4);
  await expect(alphaSection).toHaveCount(1);
  await expect(alphaSection.locator('[data-testid="orders-top-up"]')).toHaveCount(2);
  await expect(chosenLine).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- without the top-ups panel ---------------------------------------
  // A second page aborts its request for the panel's script.
  const barePage = await page.context().newPage();
  const bareErrors = [];
  barePage.on('pageerror', (error) => bareErrors.push(error.message));
  await barePage.route('**/js/orders-topups.js', (route) => route.abort());
  const bareCtrl = await mockOrdersApi(barePage);
  await bootAs(barePage, '/#/orders', 'admin');

  const bareBlocks = barePage.locator('[data-testid="orders-supplier"]');
  await expect(bareBlocks).toHaveCount(2);
  await expect.poll(() => bareCtrl.planGets).toBe(1);
  expect(bareCtrl.topUpsGets).toBe(0);
  const bareAlpha = bareBlocks.nth(0);
  await expect(bareAlpha.locator('[data-testid="orders-supplier-short"]')).toHaveText(
    'Below minimum by $700.00',
  );
  await expect(bareAlpha.locator('[data-testid="orders-supplier-minimum"]')).toHaveText(
    'Supplier minimum $2,500.00',
  );
  await expect(barePage.locator('[data-testid="orders-top-ups"]')).toHaveCount(0);
  expect(await barePage.evaluate(() => !!(window.OrdersPanels && window.OrdersPanels.topups))).toBe(
    false,
  );

  // Alpha's release sends the body without a top_ups key.
  await bareAlpha.locator('[data-testid="orders-release"]').click();
  await expect.poll(() => bareCtrl.releasePosts.length).toBe(1);
  expect(bareCtrl.releasePosts[0].body).toEqual({
    horizon_days: 7,
    supplier_codes: ['S-A'],
  });
  expect(bareCtrl.topUpsGets).toBe(0);
  expect(bareErrors).toEqual([]);
  await barePage.close();

  // --- the non-admin pass: a full reload, signed in as role 'user' ----
  // The admin's session token is cleared so the reload really boots
  // from the sign-in form, and the shared session signs the user in.
  await page.evaluate(() => {
    window.sessionStorage.clear();
  });
  await page.goto('/index.html#/');
  await bootAs(page, '/#/orders', 'user');

  // The page still renders: the two blocks and Alpha's top-ups
  // section with its two rows ...
  const viewerBlocks = page.locator('[data-testid="orders-supplier"]');
  await expect(viewerBlocks).toHaveCount(2);
  const viewerAlpha = viewerBlocks.nth(0);
  await expect(viewerAlpha.locator('[data-testid="orders-supplier-short"]')).toHaveText(
    'Below minimum by $700.00',
  );
  const viewerSection = viewerAlpha.locator('[data-testid="orders-top-ups"]');
  await expect(viewerSection).toHaveCount(1);
  await expect(viewerSection.locator('[data-testid="orders-top-up"]')).toHaveCount(2);
  // ... while the admin-only controls stay absent: no top-up
  // checkbox and no release control.
  await expect(page.locator('[data-testid="orders-top-up-choose"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="orders-release"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);

  // --- the view's source ------------------------------------------------
  // The view no longer holds the top-ups: none of the eighteen
  // functions the panel carries is declared, the constants and the
  // module variables are not named, the state fields are not read,
  // and the panel list carries "topups".
  const viewSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'orders.js'), 'utf8');
  const viewCode = viewSource
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const movedFunctionNames = [
    'topUpsAnswerValid',
    'planHasShortBlock',
    'abortTopUps',
    'sendTopUps',
    'resetTopUpsForPlan',
    'topUpsEntryFor',
    'topUpKey',
    'clearChosenTopUps',
    'chosenTopUpsOf',
    'pulledForwardText',
    'topUpsChooseHtml',
    'topUpsTableHtml',
    'topUpsChosenLineHtml',
    'topUpsOutcomeHtml',
    'topUpsSuggestionHtml',
    'topUpsSectionHtml',
    'releaseChosenTopUps',
    'chooseTopUpRow',
  ];
  for (const name of movedFunctionNames) {
    expect(viewCode, 'the view still declares ' + name).not.toMatch(
      new RegExp('function\\s+' + name + '\\s*\\('),
    );
  }
  const noLongerNamed = [
    'TOP_UPS_PATH',
    'topUpsSeq',
    'topUpsPrev',
    'state.topUps',
    'state.topUpsLoading',
    'state.topUpsError',
    'state.chosenTopUps',
  ];
  for (const name of noLongerNamed) {
    expect(viewSource, 'the view still names ' + name).not.toContain(name);
  }
  const panelNamesMatch = /var\s+PANEL_NAMES\s*=\s*(\[[^\]]*\])/.exec(viewSource);
  expect(panelNamesMatch, 'PANEL_NAMES not found in the view').not.toBeNull();
  expect(panelNamesMatch[1]).toContain("'topups'");

  // No page error has been raised.
  expect(pageErrors).toEqual([]);
});
