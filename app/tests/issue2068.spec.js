// Proving spec for AIERP issue #2068 — the five class names the
// Exceptions view's stylesheet (css/exceptions.css) and the
// Expedite view's stylesheet (css/expedite.css) share: ex-empty,
// ex-refresh, ex-skel-block, ex-skel-wrap and ex-table.
//
// Every rule of either sheet for those five classes now carries
// that view's own root id — #exceptions-root in css/exceptions.css
// and #expedite-root in css/expedite.css, the Expedite sheet's
// narrow-screen media query included — so one view's look for the
// shared classes is never restyled by the other sheet, whatever
// order the sheets load in. Selectors naming any other class keep
// exactly their old selectors and values; .ex-table-region, which
// only the Expedite sheet owns, stays unscoped.
//
// The proof signs in as an admin through bootAs in app/tests/
// session.js on #/exceptions at 1440x900 and records every page
// error. Every /api/* call is mocked with one page.route handler
// registered before bootAs's auth routes: GET /api/exceptions,
// whatever its query, and GET /api/expedite answer what the test
// sets next for them and are counted, they wait unanswered while
// the test holds them until it releases them, and every other call
// answers 404 {"detail": "Not Found"}.
//
// "Untouched by the other stylesheet" is checked by a reading: for
// every element under the view's root (#exceptions-root or
// #expedite-root), in document order, its tag, its classes and
// these computed values — box: display, position, top, z-index,
// width, min-width, height, the four margins and the four paddings;
// text: font-size, font-weight, color, background-color,
// text-align, vertical-align, white-space, overflow-wrap; edges
// and flex: border-bottom-width and border-bottom-style, flex-grow,
// flex-shrink, flex-basis and gap. The view is untouched when the
// reading with both stylesheets on equals the reading taken right
// after the other view's stylesheet is turned off (its
// link element's sheet.disabled), the sheet turned back on after
// the reading, over a reading of at least one element.
//
// The steps: the Exceptions view shows its row — its table at
// 13px, untouched by css/expedite.css; the empty answer and a
// Refresh show the empty note at 14px, untouched; the read held
// and a Refresh show a skeleton block, untouched; the read
// released with the row shows it again. The Expedite view then
// shows its line — its table at 12px, untouched by
// css/exceptions.css; the After stockout chip, which matches none
// of the line's reasons, shows the chip's note at 13px, untouched,
// and All shows the line again; the empty answer and a Refresh show
// the shared empty state, untouched; the read held and a Refresh
// show a skeleton block, untouched; the read released with the line
// shows it again. The viewport becomes 390x844 and the hash
// #/exceptions, and the Exceptions view shows its row, still
// untouched by css/expedite.css. The page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2068 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass holds reads across full renders; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The mocked exceptions answer: as_of 2026-10-29, its counts and
// one row — the buffer_stocked_out exception for ITEM-A at
// WHOLESALE, not acknowledged, not snoozed.
function exceptionsAnswer() {
  return {
    as_of: '2026-10-29',
    counts: { high: 1, medium: 0, acknowledged: 0 },
    rows: [
      {
        kind: 'buffer_stocked_out',
        severity: 'high',
        key: 'buffer_stocked_out:ITEM-A/WHOLESALE',
        item_code: 'ITEM-A',
        site_code: 'WHOLESALE',
        title: 'Buffer stocked out',
        detail: 'on hand 0 (0% of top of red)',
        view: '#/buffers',
        detected_on: '2026-10-29',
        acknowledged: false,
        acknowledged_by_name: null,
        acknowledged_at: null,
        snooze_until: null,
        first_seen_on: null,
        new: false,
      },
    ],
  };
}

// The empty exceptions answer: the same as-of, no rows, zero
// counts.
function emptyExceptionsAnswer() {
  return {
    as_of: '2026-10-29',
    counts: { high: 0, medium: 0, acknowledged: 0 },
    rows: [],
  };
}

// The mocked expedite answer: as_of 2026-10-24, stale_excluded 0
// and one line — PO003077 line 1, AACOMPUT01 at WHOLESALE for
// supplier 4883, 2 days late.
function expediteAnswer() {
  return {
    as_of: '2026-10-24',
    stale_excluded: 0,
    lines: [
      {
        order_type: 'PO',
        order_nbr: 'PO003077',
        line_nbr: '1',
        item_code: 'AACOMPUT01',
        item_description: null,
        site_code: 'WHOLESALE',
        supplier_code: '4883',
        supplier_name: null,
        vendor_code: null,
        ordered_on: '2026-09-28',
        promised_on: '2026-10-22',
        expected_on: '2026-10-22',
        promise_is_default: false,
        open_units: 647,
        open_value: 1941.0,
        days_late: 2,
        on_hand_units: 12,
        d: 6.0,
        days_of_cover: 2.0,
        projected_stockout_on: '2026-10-25',
        reasons: ['late'],
        supplier_on_time_rate: 0.95,
      },
    ],
  };
}

// The empty expedite answer: the same as-of, no lines.
function emptyExpediteAnswer() {
  return { as_of: '2026-10-24', stale_excluded: 0, lines: [] };
}

// The computed properties the reading takes per element, in the
// contract's order: the box, the text, the edges and flex.
const READ_PROPERTIES = [
  'display',
  'position',
  'top',
  'z-index',
  'width',
  'min-width',
  'height',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'font-size',
  'font-weight',
  'color',
  'background-color',
  'text-align',
  'vertical-align',
  'white-space',
  'overflow-wrap',
  'border-bottom-width',
  'border-bottom-style',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'gap',
];

// The reading of one view's root: for every element under it, in
// document order, its tag, its classes and its computed values.
async function readView(page, rootId) {
  return page.evaluate(
    ([rootId, properties]) => {
      const root = document.getElementById(rootId);
      const entries = [];
      if (!root) {
        return entries;
      }
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
      let element = walker.nextNode();
      while (element !== null) {
        const computed = window.getComputedStyle(element);
        const entry = {
          tag: element.tagName.toLowerCase(),
          classes: Array.from(element.classList),
        };
        for (const property of properties) {
          entry[property] = computed.getPropertyValue(property);
        }
        entries.push(entry);
        element = walker.nextNode();
      }
      return entries;
    },
    [rootId, READ_PROPERTIES],
  );
}

// "Untouched by the other stylesheet": the reading of the view with
// both stylesheets on equals the reading taken right after the
// other view's stylesheet is turned off (the link for it, its
// sheet.disabled), the sheet turned back on after the reading; the
// reading holds at least one element.
async function expectUntouched(page, rootId, otherSheetHref) {
  // A reading is a comparison of computed values, and those include
  // the :hover styles of whatever element the pointer is over: the
  // test's own clicks leave the pointer on a button of the view,
  // and a re-render that replaces the hovered element leaves it
  // unhovered until the browser's next hit-test, so a reading taken
  // in that window would catch the transient state. Park the
  // pointer on the sidebar's brand (outside both roots, no :hover
  // rules) before either reading.
  await page.mouse.move(0, 0);
  const withBoth = await readView(page, rootId);
  const link = await page.$('link[href="' + otherSheetHref + '"]');
  expect(link, 'the stylesheet link for ' + otherSheetHref).not.toBeNull();
  await link.evaluate((sheetLink) => {
    sheetLink.sheet.disabled = true;
  });
  const withoutOther = await readView(page, rootId);
  const reenabled = await link.evaluate((sheetLink) => {
    sheetLink.sheet.disabled = false;
    return sheetLink.sheet.disabled;
  });
  expect(reenabled, otherSheetHref + ' left disabled after the reading').toBe(false);
  expect(withBoth.length, 'elements read with both stylesheets on').toBeGreaterThan(0);
  expect(withoutOther.length, 'elements read with the other sheet off').toBeGreaterThan(0);
  expect(
    withBoth,
    'the reading with both stylesheets on differs from the reading with ' +
      otherSheetHref +
      ' turned off',
  ).toEqual(withoutOther);
}

test('issue2068 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // The mock's state: the answer each read endpoint answers (the
  // test sets it next), the holds (a held read waits unanswered
  // until it is released), the held routes and the read counts.
  const ctrl = {
    exceptionsAnswer: exceptionsAnswer(),
    expediteAnswer: expediteAnswer(),
    holdExceptions: false,
    holdExpedite: false,
    heldExceptions: [],
    heldExpedite: [],
    exceptionsGets: 0,
    expediteGets: 0,
  };

  // Every /api/* call through one handler, registered before
  // bootAs's auth routes: the two read endpoints answer whatever
  // the test has set for them (each GET counted; while the test
  // holds them they wait unanswered), every other call 404
  // {"detail": "Not Found"}.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/exceptions') {
      ctrl.exceptionsGets += 1;
      if (ctrl.holdExceptions) {
        ctrl.heldExceptions.push(route);
        return;
      }
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ctrl.exceptionsAnswer)),
      });
    }
    if (request.method() === 'GET' && url.pathname === '/api/expedite') {
      ctrl.expediteGets += 1;
      if (ctrl.holdExpedite) {
        ctrl.heldExpedite.push(route);
        return;
      }
      return route.fulfill({
        status: 200,
        json: JSON.parse(JSON.stringify(ctrl.expediteAnswer)),
      });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  // A held read released with an answer: the held routes answer it,
  // and the endpoint answers it again to the next read.
  function releaseExceptions(answer) {
    ctrl.holdExceptions = false;
    ctrl.exceptionsAnswer = answer;
    for (const route of ctrl.heldExceptions) {
      route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(answer)) });
    }
    ctrl.heldExceptions = [];
  }

  function releaseExpedite(answer) {
    ctrl.holdExpedite = false;
    ctrl.expediteAnswer = answer;
    for (const route of ctrl.heldExpedite) {
      route.fulfill({ status: 200, json: JSON.parse(JSON.stringify(answer)) });
    }
    ctrl.heldExpedite = [];
  }

  // --- the Exceptions view at 1440x900 --------------------------------
  await page.setViewportSize({ width: 1440, height: 900 });
  await bootAs(page, '/#/exceptions', 'admin');

  // The view shows its one row; the admin's Actions column arrived
  // with the /api/auth/me answer, so the root is rendered in its
  // final form, and the first read is the view's one activation
  // read.
  const exceptionRows = page.locator('#exceptions-root tr.ex-row');
  await expect(exceptionRows).toBeVisible();
  await expect(page.locator('#exceptions-root [data-testid="exceptions-ack"]')).toBeVisible();
  await expect.poll(() => ctrl.exceptionsGets).toBe(1);
  expect(pageErrors).toEqual([]);

  // Its table at the Exceptions sheet's 13px, and the view
  // untouched by the Expedite sheet.
  await expect(page.locator('#exceptions-root .ex-table')).toHaveCSS('font-size', '13px');
  await expectUntouched(page, 'exceptions-root', 'css/expedite.css');

  // The empty answer: a Refresh refetches, and the empty note
  // shows at the Exceptions sheet's 14px, the view untouched.
  ctrl.exceptionsAnswer = emptyExceptionsAnswer();
  await page.click('[data-testid="exceptions-refresh"]');
  await expect(page.locator('#exceptions-root .ex-empty')).toBeVisible();
  await expect(page.locator('#exceptions-root .ex-empty')).toHaveCSS('font-size', '14px');
  await expect.poll(() => ctrl.exceptionsGets).toBe(2);
  await expectUntouched(page, 'exceptions-root', 'css/expedite.css');

  // The read held: a Refresh shows a skeleton block while the read
  // waits unanswered, the view untouched.
  ctrl.holdExceptions = true;
  await page.click('[data-testid="exceptions-refresh"]');
  await expect(page.locator('#exceptions-root .ex-skel-block')).toBeVisible();
  await expect.poll(() => ctrl.exceptionsGets).toBe(3);
  await expectUntouched(page, 'exceptions-root', 'css/expedite.css');

  // The read released with the row: it shows again.
  releaseExceptions(exceptionsAnswer());
  await expect(exceptionRows).toBeVisible();
  expect(pageErrors).toEqual([]);

  // --- the Expedite view ------------------------------------------------
  await page.click('.nav-btn[data-view="expedite"]');
  // The view shows its one line, on its one activation read.
  const expediteRows = page.locator('#expedite-root tr.ex-row');
  await expect(expediteRows).toBeVisible();
  await expect(expediteRows).toHaveCount(1);
  await expect.poll(() => ctrl.expediteGets).toBe(1);
  expect(pageErrors).toEqual([]);

  // Its table at the Expedite sheet's 12px, and the view untouched
  // by the Exceptions sheet.
  await expect(page.locator('#expedite-root .ex-table')).toHaveCSS('font-size', '12px');
  await expectUntouched(page, 'expedite-root', 'css/exceptions.css');

  // The After stockout chip matches none of the line's reasons
  // (["late"]): it shows the chip's note at the Expedite sheet's
  // 13px, the view untouched.
  await page.click(
    '#expedite-root [data-testid="expedite-filter"] button[data-state="after_stockout"]',
  );
  await expect(page.locator('#expedite-root .ex-empty')).toBeVisible();
  await expect(page.locator('#expedite-root .ex-empty')).toHaveCSS('font-size', '13px');
  await expectUntouched(page, 'expedite-root', 'css/exceptions.css');

  // The All chip: the line shows again.
  await page.click(
    '#expedite-root [data-testid="expedite-filter"] button[data-state="all"]',
  );
  await expect(expediteRows).toBeVisible();

  // The empty answer: a Refresh refetches, and the shared empty
  // state shows, the view untouched.
  ctrl.expediteAnswer = emptyExpediteAnswer();
  await page.click('[data-testid="expedite-refresh"]');
  await expect(page.locator('#expedite-root .empty-state')).toBeVisible();
  await expect.poll(() => ctrl.expediteGets).toBe(2);
  await expectUntouched(page, 'expedite-root', 'css/exceptions.css');

  // The read held: a Refresh shows a skeleton block while the read
  // waits unanswered, the view untouched.
  ctrl.holdExpedite = true;
  await page.click('[data-testid="expedite-refresh"]');
  await expect(page.locator('#expedite-root .ex-skel-block')).toBeVisible();
  await expect.poll(() => ctrl.expediteGets).toBe(3);
  await expectUntouched(page, 'expedite-root', 'css/exceptions.css');

  // The read released with the line: it shows again.
  releaseExpedite(expediteAnswer());
  await expect(expediteRows).toBeVisible();
  expect(pageErrors).toEqual([]);

  // --- 390x844 on #/exceptions ------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    window.location.hash = '#/exceptions';
  });
  // The view shows its row again, untouched by the Expedite sheet.
  await expect(exceptionRows).toBeVisible();
  await expect(page.locator('#exceptions-root .ex-table')).toHaveCSS('font-size', '13px');
  await expect.poll(() => ctrl.exceptionsGets).toBe(4);
  await expectUntouched(page, 'exceptions-root', 'css/expedite.css');
  expect(pageErrors).toEqual([]);
});
