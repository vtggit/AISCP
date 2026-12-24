// Proving spec for AIERP issue #2220 — deep links from the
// Exceptions list into Demand, Expedite and Buffers.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: the exceptions list, 55 demand rows, 55 expedite lines,
// 55 buffer plan rows and their zones, the supplier-risk answer
// (held back until the proof releases it, once), and the demand
// detail for whichever row is asked. Every other call answers 404.
//
// The asked item-site's codes carry a space, "/", "&" and "+",
// and it stands far below the first screenful on each screen, with
// a second row for the same item at another site and, on Expedite,
// two order lines. A chip on each screen hides it, and the proof
// presses one before each deep link, so the pressed chip must
// come back as "All". Each screen is opened from the Exceptions
// list: the asked row is chosen or marked, the first of them
// stands in the middle of its region, and Demand reads one detail
// only. Then an item-site that is not on the list is opened: the
// line stands, nothing is marked, and the menu brings the screen
// back without it. On Expedite the supplier-risk answer lands
// after the table is drawn and the marked line stays in the
// middle; then scrolling and Refresh keep the position, on
// Buffers too. The marked line has the accent-soft fill behind
// its cells and the 3px accent bar at its left edge, and a pressed
// chip on Expedite shows its lines from the top. A fresh load
// with the deep-link address opens the
// same way, and at 390x844 scrolling the list leaves the page
// header where it was. The pass ends as a non-admin (role 'user')
// after a full reload: the exceptions list still renders and the
// admin-only Actions controls are absent. A separate "(viewer)"
// pass boots as role 'user' and checks the same absence on its own.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2220 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test.setTimeout(120000);

const ASKED_ITEM = 'A SK/1&2+3';
const ASKED_SITE = 'WH 1/A&B+2';
const OTHER_SITE = 'OTHER-9';
const MISSING_ITEM = 'MISSING X';
const MISSING_SITE = 'NO SITE';
const ASKED_KEY = ASKED_ITEM + '|' + ASKED_SITE;

const askedHref = (view) =>
  '#/' + view + '?item=' + encodeURIComponent(ASKED_ITEM) +
  '&site=' + encodeURIComponent(ASKED_SITE);
const missingHref = (view) =>
  '#/' + view + '?item=' + encodeURIComponent(MISSING_ITEM) +
  '&site=' + encodeURIComponent(MISSING_SITE);

function forecastBuckets(quantity) {
  const buckets = [];
  let start = Date.UTC(2026, 9, 10);
  for (let i = 0; i < 2; i += 1) {
    const end = start + 29 * 86400000;
    buckets.push({
      bucket_start: new Date(start).toISOString().slice(0, 10),
      bucket_end: new Date(end).toISOString().slice(0, 10),
      quantity,
      effective_quantity: quantity,
      override_days: 0,
    });
    start = end + 86400000;
  }
  return buckets;
}

// 55 demand rows: the asked row at index 44 with class "volatile",
// the same item at another site at index 12.
const DEMAND_ROWS = [];
for (let i = 0; i < 55; i += 1) {
  DEMAND_ROWS.push({
    item_code: 'ITEM-' + String(i).padStart(2, '0'),
    site_code: 'SITE-' + (i % 3),
    as_of: '2026-12-18',
    demand_class: ['smooth', 'rough', 'spiky'][i % 3],
    method: 'ses',
    params: { alpha: 0.3 },
    history_buckets: 12,
    total_forecast: 100 + i,
    overridden_buckets: 0,
    forecast: forecastBuckets(10 + i),
    backtest: { mae: 1.5, baseline_mae: 2.0, wape: 0.1, bias: 0.0 },
    arithmetic: 'ses: forecast = final level, repeated',
  });
}
DEMAND_ROWS[12] = Object.assign({}, DEMAND_ROWS[12], {
  item_code: ASKED_ITEM,
  site_code: OTHER_SITE,
  demand_class: 'smooth',
});
DEMAND_ROWS[44] = Object.assign({}, DEMAND_ROWS[44], {
  item_code: ASKED_ITEM,
  site_code: ASKED_SITE,
  demand_class: 'volatile',
});

function expediteLine(overrides) {
  return Object.assign(
    {
      order_nbr: 'PO-0',
      line_nbr: 1,
      order_type: 'purchase',
      item_code: 'EXP-0',
      item_description: 'Expedite item',
      site_code: 'SITE-0',
      supplier_name: 'Supplier',
      supplier_code: 'SUP-0',
      supplier_on_time_rate: 0.9,
      promised_on: '2026-12-20',
      days_late: 0,
      open_units: 10,
      open_value: 1000,
      days_of_cover: 5,
      projected_stockout_on: '2026-12-25',
      reasons: ['late'],
    },
    overrides,
  );
}

// 55 expedite lines: the asked item-site has two lines at indices
// 42 and 43 (after_stockout only), the same item at another site
// at index 10.
const EXPEDITE_LINES = [];
for (let i = 0; i < 55; i += 1) {
  EXPEDITE_LINES.push(
    expediteLine({
      order_nbr: 'PO-' + i,
      item_code: 'EXP-' + i,
      site_code: 'SITE-' + (i % 3),
      supplier_name: 'Supplier ' + i,
      supplier_code: 'SUP-' + i,
      days_late: i % 2 === 0 ? 3 : 0,
      reasons: i % 2 === 0 ? ['late'] : ['after_stockout'],
    }),
  );
}
EXPEDITE_LINES[10] = expediteLine({
  order_nbr: 'PO-OTHER',
  item_code: ASKED_ITEM,
  site_code: OTHER_SITE,
  supplier_code: 'SUP-OTHER',
  days_late: 2,
  reasons: ['late'],
});
EXPEDITE_LINES[42] = expediteLine({
  order_nbr: 'PO-ASKED-1',
  item_code: ASKED_ITEM,
  site_code: ASKED_SITE,
  supplier_code: 'SUP-ASKED',
  supplier_on_time_rate: 0.95,
  days_late: 0,
  reasons: ['after_stockout'],
});
EXPEDITE_LINES[43] = expediteLine({
  order_nbr: 'PO-ASKED-2',
  item_code: ASKED_ITEM,
  site_code: ASKED_SITE,
  supplier_code: 'SUP-ASKED',
  supplier_on_time_rate: 0.95,
  days_late: 0,
  reasons: ['after_stockout'],
});

function bufferRow(overrides) {
  return Object.assign(
    {
      item_code: 'BUF-0',
      site_code: 'SITE-0',
      red: 10,
      yellow: 20,
      green: 30,
      top_of_green: 60,
      net_flow: 25,
      planning_zone: 'yellow',
      order_signal: true,
      suggested_order_units: 5,
      on_hand: 12,
      on_hand_status: 'ok',
      planning_priority_pct: 16,
      adjustment_factor: 1,
    },
    overrides,
  );
}

// 55 buffer plan rows: the asked row at index 44 with no order
// signal, the same item at another site at index 12.
const PLAN_ROWS = [];
for (let i = 0; i < 55; i += 1) {
  PLAN_ROWS.push(
    bufferRow({
      item_code: 'BUF-' + String(i).padStart(2, '0'),
      site_code: 'SITE-' + (i % 3),
    }),
  );
}
PLAN_ROWS[12] = bufferRow({
  item_code: ASKED_ITEM,
  site_code: OTHER_SITE,
});
PLAN_ROWS[44] = bufferRow({
  item_code: ASKED_ITEM,
  site_code: ASKED_SITE,
  order_signal: false,
});

const ZONE_ROWS = PLAN_ROWS.map((row) => ({
  item_code: row.item_code,
  site_code: row.site_code,
  status: 'ok',
})).concat([
  { item_code: 'UNSIZED-1', site_code: 'SITE-1', status: 'no_demand' },
  { item_code: 'UNSIZED-2', site_code: 'SITE-2', status: 'no_lead_time' },
]);

const EXCEPTION_ROWS = [
  {
    kind: 'stockout_likely', severity: 'high',
    key: 'stockout_likely:' + ASKED_ITEM + '/' + ASKED_SITE,
    item_code: ASKED_ITEM, site_code: ASKED_SITE,
    detail: 'projected stockout soon', view: '#/demand',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'expedite_late', severity: 'medium',
    key: 'expedite_late:' + ASKED_ITEM + '/' + ASKED_SITE,
    item_code: ASKED_ITEM, site_code: ASKED_SITE,
    detail: 'a line arrives after stockout', view: '#/expedite',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'buffer_critical', severity: 'high',
    key: 'buffer_critical:' + ASKED_ITEM + '/' + ASKED_SITE,
    item_code: ASKED_ITEM, site_code: ASKED_SITE,
    detail: 'buffer critical', view: '#/buffers',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'stockout_likely', severity: 'medium',
    key: 'stockout_likely:QUEUE-1/Q-1',
    item_code: 'QUEUE-1', site_code: 'Q-1',
    detail: 'projected stockout', view: '#/queue?kind=stockout',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'release_awaiting_approval', severity: 'medium',
    key: 'release_awaiting_approval:REL-4',
    item_code: 'REL-1', site_code: 'R-1',
    detail: 'awaiting ERP approval', view: '#/releases',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'stockout_likely', severity: 'medium',
    key: 'stockout_likely:NO-SITE/',
    item_code: 'NO-SITE', site_code: null,
    detail: 'no site', view: '#/demand',
    detected_on: '2026-12-18', acknowledged: false,
  },
  {
    kind: 'stockout_likely', severity: 'medium',
    key: 'stockout_likely:/',
    item_code: null, site_code: null,
    detail: 'no codes', view: '#/demand',
    detected_on: '2026-12-18', acknowledged: false,
  },
];

const EXPECTED_HREFS = [
  askedHref('demand'),
  askedHref('expedite'),
  askedHref('buffers'),
  '#/queue?kind=stockout&item=QUEUE-1&site=Q-1',
  '#/releases',
  '#/demand',
  '#/demand',
];

test('issue2220 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  const byKeyGets = [];
  const ctrl = { expediteGets: 0, riskGets: 0, planGets: 0 };
  let delayRisk = false;
  let releaseRisk = null;

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (request.method() === 'GET' && path === '/api/exceptions') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          counts: { high: 3, medium: 4, acknowledged: 0 },
          rows: EXCEPTION_ROWS,
          sources_failed: [],
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/forecast') {
      return route.fulfill({ status: 200, json: DEMAND_ROWS });
    }
    if (request.method() === 'GET' && path === '/api/forecast/by-key') {
      const key = url.searchParams.get('item_code') + '|' + url.searchParams.get('site_code');
      byKeyGets.push(key);
      const row = DEMAND_ROWS.find(
        (candidate) =>
          candidate.item_code === url.searchParams.get('item_code') &&
          candidate.site_code === url.searchParams.get('site_code'),
      );
      if (!row) {
        return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
      }
      return route.fulfill({
        status: 200,
        json: Object.assign({}, row, { history: [], arithmetic: 'ses' }),
      });
    }
    if (request.method() === 'GET' && path === '/api/expedite') {
      ctrl.expediteGets += 1;
      return route.fulfill({
        status: 200,
        json: { as_of: '2026-12-18', lines: EXPEDITE_LINES, stale_excluded: 0 },
      });
    }
    if (request.method() === 'GET' && path === '/api/supplier-risk') {
      if (delayRisk) {
        await new Promise((resolve) => {
          releaseRisk = resolve;
        });
      }
      ctrl.riskGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          suppliers: [
            { supplier_code: 'SUP-ASKED', risk: 'high', late: true, variable: false, sole_source: false },
          ],
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/plan') {
      ctrl.planGets += 1;
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          rows: PLAN_ROWS,
          summary: { signals: 53, stocked_out: 0, critical: 0, low: 0 },
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/ddmrp/zones') {
      return route.fulfill({ status: 200, json: { rows: ZONE_ROWS } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  // One measurement, in one evaluate inside the shown screen: the
  // distance from the row's centre to the region's centre, or null
  // when the screen, region or row is not there yet.
  async function middleOffset(view, regionSelector, rowSelector) {
    return page.evaluate(
      (args) => {
        const section = document.querySelector(
          '.view[data-view="' + args.view + '"].is-active',
        );
        if (!section) {
          return null;
        }
        const region = section.querySelector(args.region);
        if (!region) {
          return null;
        }
        const row = section.querySelector(args.row);
        if (!row) {
          return null;
        }
        const regionRect = region.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        return Math.abs(
          (rowRect.top + rowRect.height / 2) -
            (regionRect.top + region.clientHeight / 2),
        );
      },
      { view, region: regionSelector, row: rowSelector },
    );
  }

  async function expectMiddle(view, regionSelector, rowSelector) {
    await expect
      .poll(() => middleOffset(view, regionSelector, rowSelector))
      .toBeLessThanOrEqual(4);
  }

  async function waitView(view) {
    await expect(page.locator('#view-' + view + '.is-active')).toBeVisible();
  }

  async function goTo(view, hash) {
    await page.evaluate((target) => {
      location.hash = target;
    }, hash);
    await waitView(view);
  }

  async function backToExceptions() {
    await page.click('.nav-btn[data-view="exceptions"]');
    await waitView('exceptions');
    await expect(
      page.locator('#exceptions-root [data-testid="exceptions-row"]'),
    ).toHaveCount(EXCEPTION_ROWS.length);
  }

  // --- The links, from the Exceptions list --------------------------------
  await bootAs(page, '/#/exceptions', 'admin');
  const exceptionRows = page.locator(
    '#exceptions-root [data-testid="exceptions-row"]',
  );
  await expect(exceptionRows).toHaveCount(EXCEPTION_ROWS.length);
  for (let i = 0; i < EXCEPTION_ROWS.length; i += 1) {
    await expect(
      exceptionRows.nth(i).locator('[data-testid="exceptions-open"]'),
    ).toHaveAttribute('href', EXPECTED_HREFS[i]);
  }
  expect(pageErrors).toEqual([]);

  // --- Demand -------------------------------------------------------------
  await goTo('demand', '#/demand');
  await expect(page.locator('[data-testid="demand-row"]')).toHaveCount(55);
  await page.click('.d-chip[data-filter="smooth"]');
  await expect(
    page.locator('[data-testid="demand-row"][data-item="' + ASKED_ITEM + '"][data-site="' + ASKED_SITE + '"]'),
  ).toHaveCount(0);
  await backToExceptions();
  byKeyGets.length = 0;
  await exceptionRows.nth(0).locator('[data-testid="exceptions-open"]').click();
  await waitView('demand');
  await expect.poll(async () => {
    const row = await page.evaluate(() => {
      const selected = document.querySelector('.d-row.is-selected');
      return selected
        ? [selected.getAttribute('data-item'), selected.getAttribute('data-site')]
        : null;
    });
    return row;
  }).toEqual([ASKED_ITEM, ASKED_SITE]);
  expect(byKeyGets).toEqual([ASKED_KEY]);
  await expectMiddle('demand', '.d-list-body', '.d-row.is-selected');
  await expect(page.locator('.d-chip[data-filter="all"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);

  await goTo('demand', missingHref('demand'));
  await expect(page.locator('[data-testid="asked-note"]')).toHaveText(
    MISSING_ITEM + ' / ' + MISSING_SITE + ' is not on this list.',
  );
  await expect(page.locator('.d-row.is-selected')).toHaveAttribute(
    'data-item',
    ASKED_ITEM,
  );
  await page.click('.nav-btn[data-view="overview"]');
  await waitView('overview');
  await page.click('.nav-btn[data-view="demand"]');
  await waitView('demand');
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);

  // --- Expedite -----------------------------------------------------------
  await goTo('expedite', '#/expedite');
  await expect(page.locator('[data-testid="expedite-row"]')).toHaveCount(55);
  await page.click('.ex-chip[data-state="late"]');
  await expect.poll(async () => {
    const askedOrders = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.ex-row')).filter((row) =>
        row.textContent.indexOf('PO-ASKED-') !== -1,
      ).length,
    );
    return askedOrders;
  }).toBe(0);
  await backToExceptions();
  const riskBefore = ctrl.riskGets;
  delayRisk = true;
  await exceptionRows.nth(1).locator('[data-testid="exceptions-open"]').click();
  await waitView('expedite');
  await expect.poll(async () => {
    const marked = await page.evaluate(() =>
      document.querySelectorAll('.ex-row.is-asked').length,
    );
    return marked;
  }).toBe(2);
  expect(ctrl.riskGets).toBe(riskBefore);
  await expectMiddle('expedite', '.ex-table-region', 'tr.is-asked');
  await expect(page.locator('.ex-chip[data-state="all"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);
  delayRisk = false;
  releaseRisk();
  await expect(page.locator('.ex-row.is-asked [data-testid="expedite-supplier-risk"]')).toHaveCount(2);
  await expectMiddle('expedite', '.ex-table-region', 'tr.is-asked');

  const expediteTarget = await page.evaluate(() => {
    const region = document.querySelector('.ex-table-region');
    region.scrollTop = 350;
    region.scrollLeft = 60;
    return [region.scrollTop, region.scrollLeft];
  });
  await page.click('[data-testid="expedite-refresh"]');
  await expect
    .poll(async () => {
      const position = await page.evaluate(() => {
        const region = document.querySelector(
          '.view[data-view="expedite"].is-active .ex-table-region',
        );
        return region ? [region.scrollTop, region.scrollLeft] : null;
      });
      return position;
    })
    .toEqual(expediteTarget);

  // The marked line has the look of a chosen row: the accent-soft fill
  // behind its cells and the 3px accent bar at its left edge.
  await page.mouse.move(0, 0);
  const markedLook = await page.evaluate(() => {
    const row = document.querySelector(
      '.view[data-view="expedite"].is-active tr.is-asked',
    );
    if (!row) {
      return null;
    }
    const probe = document.createElement('div');
    probe.style.backgroundColor = 'var(--color-accent-soft)';
    probe.style.color = 'var(--color-accent)';
    document.body.appendChild(probe);
    const soft = getComputedStyle(probe).backgroundColor;
    const accent = getComputedStyle(probe).color;
    probe.remove();
    const cells = row.querySelectorAll('td');
    return {
      ground: getComputedStyle(cells[1]).backgroundColor,
      bar: getComputedStyle(cells[0]).boxShadow,
      soft: soft,
      accent: accent,
    };
  });
  expect(markedLook).not.toBeNull();
  expect(markedLook.ground).toBe(markedLook.soft);
  expect(markedLook.bar).toContain(markedLook.accent);
  expect(markedLook.bar).toContain('3px');

  // A pressed chip shows its lines from the top.
  await page.click('.ex-chip[data-state="late"]');
  await expect
    .poll(async () => {
      const top = await page.evaluate(() => {
        const region = document.querySelector(
          '.view[data-view="expedite"].is-active .ex-table-region',
        );
        return region ? region.scrollTop : null;
      });
      return top;
    })
    .toBe(0);
  await page.click('.ex-chip[data-state="all"]');
  await expect(page.locator('[data-testid="expedite-row"]')).toHaveCount(55);

  await goTo('expedite', missingHref('expedite'));
  await expect(page.locator('[data-testid="asked-note"]')).toHaveText(
    MISSING_ITEM + ' / ' + MISSING_SITE + ' is not on this list.',
  );
  await expect(page.locator('.ex-row.is-asked')).toHaveCount(0);
  const expediteBeforeMenu = ctrl.expediteGets;
  await page.click('.nav-btn[data-view="overview"]');
  await waitView('overview');
  await page.click('.nav-btn[data-view="expedite"]');
  await waitView('expedite');
  await expect.poll(() => ctrl.expediteGets).toBeGreaterThan(expediteBeforeMenu);
  await expect(page.locator('[data-testid="expedite-row"]')).toHaveCount(55);
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);
  await expect(page.locator('.ex-row.is-asked')).toHaveCount(0);

  // --- Buffers ------------------------------------------------------------
  await goTo('buffers', '#/buffers');
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(55);
  await page.click('[data-testid="buffers-filter"] [data-filter="signals"]');
  await expect.poll(async () => {
    const pair = ASKED_ITEM + ' / ' + ASKED_SITE;
    return page.evaluate((target) => {
      return Array.from(
        document.querySelectorAll('[data-testid="buffers-table"] tbody tr'),
      ).filter((row) => {
        const cell = row.querySelector('.bf-pair');
        return cell && cell.textContent.trim() === target;
      }).length;
    }, pair);
  }).toBe(0);
  await backToExceptions();
  await exceptionRows.nth(2).locator('[data-testid="exceptions-open"]').click();
  await waitView('buffers');
  await expect.poll(async () => {
    const marked = await page.evaluate(() =>
      document.querySelectorAll('.bf-row.is-asked').length,
    );
    return marked;
  }).toBe(1);
  await expectMiddle('buffers', '.bf-scroll', 'tr.is-asked');
  await expect(
    page.locator('[data-testid="buffers-filter"] [data-filter="all"]'),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);

  const buffersTarget = await page.evaluate(() => {
    const scroll = document.querySelector('.bf-scroll');
    const region = document.querySelector('.bf-table-region');
    scroll.scrollTop = 350;
    region.scrollLeft = 60;
    return [scroll.scrollTop, region.scrollLeft];
  });
  await page.click('[data-testid="buffers-refresh"]');
  await expect
    .poll(async () => {
      const position = await page.evaluate(() => {
        const scroll = document.querySelector(
          '.view[data-view="buffers"].is-active .bf-scroll',
        );
        const region = document.querySelector(
          '.view[data-view="buffers"].is-active .bf-table-region',
        );
        return scroll && region ? [scroll.scrollTop, region.scrollLeft] : null;
      });
      return position;
    })
    .toEqual(buffersTarget);

  await goTo('buffers', missingHref('buffers'));
  await expect(page.locator('[data-testid="asked-note"]')).toHaveText(
    MISSING_ITEM + ' / ' + MISSING_SITE + ' is not on this list.',
  );
  await expect(page.locator('.bf-row.is-asked')).toHaveCount(0);
  const planBeforeMenu = ctrl.planGets;
  await page.click('.nav-btn[data-view="overview"]');
  await waitView('overview');
  await page.click('.nav-btn[data-view="buffers"]');
  await waitView('buffers');
  await expect.poll(() => ctrl.planGets).toBeGreaterThan(planBeforeMenu);
  await expect(page.locator('[data-testid="buffers-table"] tbody tr')).toHaveCount(55);
  await expect(page.locator('[data-testid="asked-note"]')).toHaveCount(0);
  await expect(page.locator('.bf-row.is-asked')).toHaveCount(0);

  // --- A fresh load with the address --------------------------------------
  async function freshBootAs(path, role) {
    // The previous session's token would carry the reload straight
    // into the app, skipping the sign-in card the walk needs.
    await page.evaluate(() => window.sessionStorage.clear());
    await page.goto('/');
    await bootAs(page, path, role);
  }
  await freshBootAs('/' + askedHref('demand'), 'admin');
  await waitView('demand');
  await expect.poll(async () => {
    const row = await page.evaluate(() => {
      const selected = document.querySelector('.d-row.is-selected');
      return selected
        ? [selected.getAttribute('data-item'), selected.getAttribute('data-site')]
        : null;
    });
    return row;
  }).toEqual([ASKED_ITEM, ASKED_SITE]);
  await expectMiddle('demand', '.d-list-body', '.d-row.is-selected');

  page.setViewportSize({ width: 390, height: 844 });
  await freshBootAs('/' + askedHref('demand'), 'admin');
  await waitView('demand');
  await expectMiddle('demand', '.d-list-body', '.d-row.is-selected');
  const headerCheck = await page.evaluate(() => {
    const header = document.querySelector('#page-title');
    const app = document.querySelector('#app');
    const before = { top: header.getBoundingClientRect().top, app: app.scrollTop };
    const body = document.querySelector('.d-list-body');
    body.scrollTop = 400;
    return {
      before,
      after: {
        top: header.getBoundingClientRect().top,
        app: app.scrollTop,
        list: body.scrollTop,
      },
    };
  });
  expect(headerCheck.after.top).toBe(headerCheck.before.top);
  expect(headerCheck.after.app).toBe(headerCheck.before.app);
  expect(headerCheck.after.list).toBeGreaterThan(0);

  // --- As a non-admin -------------------------------------------------------
  page.setViewportSize({ width: 1440, height: 900 });
  await freshBootAs('/#/exceptions', 'user');
  await waitView('exceptions');
  await expect(exceptionRows).toHaveCount(EXCEPTION_ROWS.length);
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  await expect(page.locator('[data-testid="exceptions-ack"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('issue2220 freeform (viewer)', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          counts: { high: 3, medium: 4, acknowledged: 0 },
          rows: EXCEPTION_ROWS,
          sources_failed: [],
        },
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  await bootAs(page, '/#/exceptions', 'user');
  await expect(page.locator('#view-exceptions.is-active')).toBeVisible();
  const exceptionRows = page.locator(
    '#exceptions-root [data-testid="exceptions-row"]',
  );
  await expect(exceptionRows).toHaveCount(EXCEPTION_ROWS.length);
  await expect(exceptionRows.nth(0).locator('[data-testid="exceptions-open"]')).toHaveAttribute(
    'href',
    askedHref('demand'),
  );
  await expect(page.locator('#user-name')).toHaveText('ca-user');
  // The admin-only acknowledge controls are absent for a non-admin,
  // while the exceptions list still renders.
  await expect(page.locator('[data-testid="exceptions-ack"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});
