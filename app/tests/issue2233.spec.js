// Proving spec for AIERP issue #2233 — the following-click rule
// init() installs in app/js/app.js: one capture-phase click listener
// on document, ahead of every screen's, that remembers the last
// click that did not follow another and drops a click that follows
// it — a repeat the browser already counted (event.detail above 1,
// the way a mouse double click is counted) or, for a press the
// browser does not count (a phone reports 1 for every tap, an older
// one does not say what pressed), a non-mouse click within 500 ms
// and within 40 px, across and down, of the remembered click. A
// following click counts only when it hit no button or link, or the
// very element the remembered click pressed: a button drawn anew is
// another element, and so is one that stands where only text stood.
// Each following click renews the time, so a run of quick taps stays
// one run. Keyboard and script clicks (no detail) pass, and are not
// remembered.
//
// The gate serves the static app with no backend, so every /api/*
// call is answered by one page.route handler registered before
// bootAs (the auth routes bootAs adds answer the sign-in before
// it): the projection answers no groups; the release preview and
// confirm answer two would_create groups; the releases answer
// carries one open order; the standing grants answer carries the
// in-force order-plan grant (id 2); the push preview answers one
// writable row; every other call answers 404.
//
// Before the page loads, the pass makes the browser answer like a
// phone: a touch's click reads event.detail 1 (the browser's own
// double-tap count hidden), event.timeStamp reads the time the pass
// set, once it has set one (window.__i2233Time, else the native
// time), and a touch's event.pointerType can be made to read
// undefined (window.__i2233PointerTypeUndefined).
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js, and it records every page error:
//   * at 1456x814 on #/aggregate, the plan on "With planned orders",
//     after the Preview release answer: a double click — page.mouse
//     down and up with clickCount 1, then both with clickCount 2,
//     each press on what stands there by then — the first on
//     "Release 2 purchase orders to the ERP", the second on
//     "Confirm release" — sends nothing beyond the preview and the
//     question stands; a click of its own on "Confirm release"
//     sends the confirmed release;
//   * on #/releases at 1456x814, the standing grants shown: the
//     first press on "Revoke" and the second on "Confirm revoke",
//     and once more with the second on "Cancel" — nothing is sent
//     and the question stands both times; a click of its own
//     revokes the grant;
//   * on #/writeback at 390x844: a tap on "Push selected to ERP"
//     and, 300 ms later, one on "Confirm", which stands less than
//     40 px away by then — the tap on "Confirm" is the run's second
//     press on another button, so nothing is sent and the question
//     stands; a tap one second later pushes;
//   * on a fixture the pass appends to the page — a page part of
//     its own, with a button that stays, one that redraws itself,
//     a plain note, a plain part, a button that script-clicks a
//     link, a near pair and a far pair — each press noted as it is
//     heard: with the mouse, the staying button gets both clicks
//     (also at two places inside it), the redrawn one only the
//     first of three, the link and button that came to stand where
//     the text stood get none, the plain part both, the script
//     button both (its script clicks of the link included), the
//     near pair 11 px apart at one moment both (the browser counts
//     1 for each); with the keyboard, two presses of Enter count
//     twice; with a finger, three taps each 400 ms apart and up to
//     12 px count once, one 600 ms later counts again, quick taps
//     300 px across and 200 px down count, two quick taps at one
//     place count once when pointerType reads undefined, and a tap
//     timed before the run's last counts, at the run's place.
//
// The page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2233 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

test.use({ hasTouch: true });

test('issue2233 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // The phone answers, installed before the page's first script:
  // a touch's click reads detail 1; timeStamp reads the time the
  // pass set, once it has set one; a touch's pointerType can be
  // made to read undefined. Each getter is overridden on the
  // prototype the native one lives on, and the overrides call the
  // saved native getter, so the native value stays reachable.
  await page.addInitScript(() => {
    const findProto = (start, name) => {
      let proto = start;
      while (proto) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (descriptor && (descriptor.get || 'value' in descriptor)) {
          return proto;
        }
        proto = Object.getPrototypeOf(proto);
      }
      return null;
    };
    const pointerTypeProto = findProto(PointerEvent.prototype, 'pointerType');
    const nativePointerType =
      pointerTypeProto !== null &&
      Object.getOwnPropertyDescriptor(pointerTypeProto, 'pointerType').get;
    const detailProto = findProto(MouseEvent.prototype, 'detail');
    const nativeDetail =
      detailProto !== null && Object.getOwnPropertyDescriptor(detailProto, 'detail').get;
    const timeStampProto = findProto(Event.prototype, 'timeStamp');
    const nativeTimeStamp =
      timeStampProto !== null &&
      Object.getOwnPropertyDescriptor(timeStampProto, 'timeStamp').get;
    if (pointerTypeProto !== null) {
      Object.defineProperty(pointerTypeProto, 'pointerType', {
        configurable: true,
        get() {
          const value = nativePointerType ? nativePointerType.call(this) : undefined;
          return window.__i2233PointerTypeUndefined && value === 'touch' ? undefined : value;
        },
      });
    }
    if (detailProto !== null) {
      Object.defineProperty(detailProto, 'detail', {
        configurable: true,
        get() {
          // The native pointer type: the pass's own override may
          // already hide it, so the touch stays recognisable.
          const pointerType = nativePointerType ? nativePointerType.call(this) : null;
          if (pointerType === 'touch') {
            return 1;
          }
          return nativeDetail ? nativeDetail.call(this) : 0;
        },
      });
    }
    if (timeStampProto !== null) {
      Object.defineProperty(timeStampProto, 'timeStamp', {
        configurable: true,
        get() {
          const fake = window.__i2233Time;
          return typeof fake === 'number' && isFinite(fake)
            ? fake
            : nativeTimeStamp
              ? nativeTimeStamp.call(this)
              : 0;
        },
      });
    }
  });

  // The answers the screens read.
  const GRANT = {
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
  };
  const RELEASE_ANSWER = {
    acumatica_available: true,
    total_value: '318.50',
    groups: [
      { outcome: 'would_create', warehouse_code: 'WH-1', vendor_code: 'V-1', value: '158.50', lines: [{}] },
      { outcome: 'would_create', warehouse_code: 'WH-2', vendor_code: 'V-2', value: '160.00', lines: [{}] },
    ],
    unreleasable: [],
  };
  const RELEASE_ORDER = {
    order_nbr: 'PO-1001',
    state: 'open',
    supplier_name: 'Northwind',
    vendor_code: 'V-1',
    warehouse_code: 'WH-1',
    released_at: '2026-12-01T10:00:00+00:00',
    actor: 'ca-admin',
    value: '318.50',
    promised_on: '2027-01-15',
    lines: [
      {
        item_code: 'ITM-1',
        item_description: 'Item one',
        ordered: 10,
        received: 0,
        promised_on: '2027-01-15',
        source: 'reorder_point',
      },
    ],
  };
  const PREVIEW_ROW = {
    item_code: 'ITM-1',
    site_code: 'S1',
    source_system: 'acumatica',
    current_reorder_point: 10,
    proposed_reorder_point: 15,
    current_max_qty: 100,
    proposed_max_qty: 120,
    money_at_stake: 250.5,
    writable: true,
    basis: 'decision',
  };

  // What the screens send, in order.
  const releasePosts = [];
  const revokePosts = [];
  const pushPosts = [];

  // Every /api/* call through one handler, registered before
  // bootAs: the two auth routes bootAs adds answer the sign-in
  // before it.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET' && path === '/api/settings') {
      return route.fulfill({
        status: 200,
        json: [
          { key: 'aggregate.projected_excess_multiple', value: 3 },
          { key: 'erp.standing_grants_enabled', value: true },
        ],
      });
    }
    if (request.method() === 'GET' && path === '/api/scenarios') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && path === '/api/aggregate/projection') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && path === '/api/aggregate/spend') {
      return route.fulfill({ status: 200, json: { months: [] } });
    }
    if (request.method() === 'GET' && path === '/api/aggregate/deferrals') {
      return route.fulfill({ status: 200, json: { months: [] } });
    }
    if (request.method() === 'POST' && path === '/api/aggregate/release') {
      releasePosts.push(JSON.parse(request.postData() || '{}'));
      return route.fulfill({ status: 200, json: RELEASE_ANSWER });
    }
    if (request.method() === 'GET' && path === '/api/aggregate/releases') {
      return route.fulfill({
        status: 200,
        json: {
          as_of: '2026-12-18',
          orders: [RELEASE_ORDER],
          counts: { awaiting_approval: 0, late: 0, partly_received: 0, received: 0 },
        },
      });
    }
    if (request.method() === 'GET' && path === '/api/supply-plan/transfers/release/audit') {
      return route.fulfill({ status: 200, json: [] });
    }
    if (request.method() === 'GET' && path === '/api/standing-grants') {
      return route.fulfill({ status: 200, json: [GRANT] });
    }
    if (request.method() === 'GET' && path === '/api/standing-grants/runs') {
      return route.fulfill({ status: 200, json: { runs: [] } });
    }
    if (request.method() === 'POST' && /^\/api\/standing-grants\/\d+\/revoke$/.test(path)) {
      revokePosts.push(path);
      return route.fulfill({ status: 200, json: {} });
    }
    if (request.method() === 'GET' && path === '/api/parameter-writeback/preview') {
      return route.fulfill({
        status: 200,
        json: { count: 1, writable_count: 1, rows: [PREVIEW_ROW] },
      });
    }
    if (request.method() === 'GET' && path === '/api/parameter-writeback/history') {
      return route.fulfill({ status: 200, json: [] });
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
      pushPosts.push(JSON.parse(request.postData() || '{}'));
      return route.fulfill({ status: 200, json: { results: [] } });
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  // A mouse press: down and up at the point, with the browser's own
  // click count — 1 for the first press of a double click, 2 for
  // the second. A tap: the phone's, at the time the pass sets.
  const press = async (point, clickCount) => {
    await page.mouse.move(point.x, point.y);
    await page.mouse.down({ clickCount });
    await page.mouse.up({ clickCount });
  };
  const centerOf = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const pressAt = async (locator, clickCount) => {
    const point = centerOf(await locator.boundingBox());
    await press(point, clickCount);
    return point;
  };
  const tapAt = async (point, time) => {
    await page.evaluate((value) => {
      window.__i2233Time = value;
    }, time);
    await page.touchscreen.tap(point.x, point.y);
  };
  const clearTime = () =>
    page.evaluate(() => {
      window.__i2233Time = null;
    });

  /* ------------------------ aggregate, 1456x814 ------------------------ */
  page.setViewportSize({ width: 1456, height: 814 });
  await bootAs(page, '/#/aggregate', 'admin');
  await page.locator('[data-testid="aggregate-controls"]').waitFor();
  await page.selectOption('[data-testid="aggregate-plan-toggle"]', 'planned');
  const previewButton = page.locator('[data-testid="aggregate-release-preview"]');
  await previewButton.waitFor();
  await previewButton.click(); // the preview: one POST, the month alone
  const releaseButton = page.locator('[data-testid="aggregate-release-confirm"]');
  await releaseButton.waitFor();
  await expect(releaseButton).toHaveText('Release 2 purchase orders to the ERP');
  const month = await page.locator('[data-testid="aggregate-release-month"]').inputValue();

  // The double click, each press on what stands there by then: the
  // first on "Release 2 purchase orders to the ERP", the second on
  // "Confirm release".
  // The button's centre stands just below the screen's bottom edge
  // on this size, so the press stands at the button's visible part.
  const releaseBox = await releaseButton.boundingBox();
  const releasePressPoint = {
    x: releaseBox.x + releaseBox.width / 2,
    y: Math.min(releaseBox.y + releaseBox.height / 2, 814 - 4),
  };
  await press(releasePressPoint, 1);
  const confirmAsk = page.locator('[data-testid="aggregate-release-confirm-ask"]');
  await confirmAsk.waitFor();
  const confirmYes = page.locator('[data-testid="aggregate-release-confirm-yes"]');
  await confirmYes.scrollIntoViewIfNeeded();
  await pressAt(confirmYes, 2);

  // The second press was the second of a double click on another
  // button, so it never reached the page: only the preview was
  // sent, and the question stands.
  expect(releasePosts).toHaveLength(1);
  await expect(confirmAsk).toBeVisible();
  await expect(confirmYes).toBeVisible();

  // A click of its own on "Confirm release" then sends the release.
  await page.click('[data-testid="aggregate-release-confirm-yes"]');
  await expect(releaseButton).toBeVisible(); // the ask closed, the answer stands
  expect(releasePosts).toEqual([{ month }, { month, confirm: true }]);

  /* -------------------------- releases, 1456x814 ----------------------- */
  await page.evaluate(() => {
    location.hash = '#/releases';
  });
  await page.locator('[data-testid="releases-table"]').waitFor();
  await page.click('[data-testid="releases-grants-show"]');
  const grantRow = page.locator('[data-testid="releases-grant"]');
  await grantRow.waitFor();
  const revokeButton = page.locator('[data-testid="releases-grant-revoke"]');
  await expect(revokeButton).toHaveText('Revoke');
  const cancelButton = page.locator('[data-testid="releases-grant-cancel"]');

  // The first double click: "Revoke", then "Confirm revoke".
  await pressAt(revokeButton, 1);
  await expect(revokeButton).toHaveText('Confirm revoke');
  await expect(cancelButton).toBeVisible();
  await pressAt(revokeButton, 2);
  expect(revokePosts).toHaveLength(0);
  await expect(revokeButton).toHaveText('Confirm revoke');
  await expect(cancelButton).toBeVisible(); // the question stands

  // Once more, with the second on "Cancel": the first press lands on
  // the row's plain cell, which stands for no button or link.
  await pressAt(grantRow.locator('td').first(), 1);
  await pressAt(cancelButton, 2);
  expect(revokePosts).toHaveLength(0);
  await expect(revokeButton).toHaveText('Confirm revoke');
  await expect(cancelButton).toBeVisible(); // the question stands

  // A click of its own revokes.
  await page.click('[data-testid="releases-grant-revoke"]');
  await expect.poll(() => revokePosts.slice()).toEqual(['/api/standing-grants/2/revoke']);

  /* ------------------------- push to ERP, 390x844 ---------------------- */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    location.hash = '#/writeback';
  });
  await page.locator('[data-testid="writeback-table"]').waitFor();
  await page.locator('[data-testid="writeback-select"]').first().check();
  // The push bar sits low on the phone's screen: bring the shell to
  // the top before the first tap, so the tap stands where it can be
  // seen and the shell still has room to move for the second.
  await page.evaluate(() => {
    document.getElementById('app').scrollTop = 0;
  });
  // The question opens at the bar's left, its Confirm first in the
  // action row: the first tap stands on the push button's left part,
  // above where the Confirm comes to stand by then.
  const pushButton = page.locator('[data-testid="writeback-push"]');
  const pushBox = await pushButton.boundingBox();
  const tapOne = { x: pushBox.x + 60, y: pushBox.y + pushBox.height / 2 };
  const PUSH_TIME = 5000000;
  await tapAt(tapOne, PUSH_TIME);
  const confirmPanel = page.locator('[data-testid="writeback-confirm-panel"]');
  await confirmPanel.waitFor();
  const confirmButton = page.locator('[data-testid="writeback-confirm"]');

  // Scrolling the shell brings the question up to less than 40 px
  // from the first tap, across and down: the second tap, on
  // "Confirm", 300 ms later.
  const openedCenter = centerOf(await confirmButton.boundingBox());
  await page.evaluate((delta) => {
    if (delta > 0) {
      document.getElementById('app').scrollTop += delta;
    }
  }, openedCenter.y - tapOne.y - 20);
  const confirmCenter = centerOf(await confirmButton.boundingBox());
  expect(Math.abs(confirmCenter.x - tapOne.x)).toBeLessThan(40);
  expect(Math.abs(confirmCenter.y - tapOne.y)).toBeLessThan(40);
  await tapAt(confirmCenter, PUSH_TIME + 300);

  // "Confirm" is another button than the one remembered, so the tap
  // on it is the run's second press on a control: the rule kept it
  // from the page — nothing is sent, the question stands.
  expect(pushPosts).toHaveLength(0);
  await expect(confirmPanel).toBeVisible();
  await expect(confirmButton).toBeVisible();

  // A tap one second later pushes.
  await tapAt(centerOf(await confirmButton.boundingBox()), PUSH_TIME + 1300);
  await expect.poll(() => pushPosts.slice()).toEqual([
    { items: [{ item_code: 'ITM-1', site_code: 'S1' }] },
  ]);

  /* ------------------- the rule on a page part of its own --------------- */
  // A fixture appended to the page: a part of the page of its own,
  // with a button that stays, one that redraws itself, a plain note,
  // a plain part, a button that script-clicks a link, a near pair
  // and a far pair. Every element notes the presses it is heard as.
  await page.evaluate(() => {
    const heard = (window.__i2233Heard = []);
    const hear = (id, event) => {
      heard.push({
        id,
        detail: event.detail,
        pointerType: event.pointerType === undefined ? null : event.pointerType,
      });
    };
    const overlay = document.createElement('div');
    overlay.id = 'i2233-fixture';
    overlay.style.cssText =
      'position: fixed; inset: 0; z-index: 2147483647; background: #ffffff; font-size: 12px;';
    const style = document.createElement('style');
    style.textContent =
      '#i2233-fixture .fx-btn, #i2233-fixture .fx-part, #i2233-fixture .fx-link {' +
      ' position: absolute; box-sizing: border-box; font: inherit; }' +
      '#i2233-fixture .fx-btn {' +
      ' border: 1px solid #444444; background: #e6e6e6; border-radius: 4px; }' +
      '#i2233-fixture .fx-part {' +
      ' border: 1px dashed #999999; background: #fafafa; }' +
      '#i2233-fixture .fx-link {' +
      ' border: 1px solid #0645ad; background: #e8f0fb; color: #0645ad; }';
    overlay.appendChild(style);
    const add = (tag, id, logId, cls, left, top, width, height, label) => {
      const element = document.createElement(tag);
      element.id = id;
      element.className = cls;
      element.style.left = left + 'px';
      element.style.top = top + 'px';
      element.style.width = width + 'px';
      element.style.height = height + 'px';
      element.textContent = label;
      if (tag === 'button') {
        element.type = 'button';
      }
      element.addEventListener('click', (event) => hear(logId, event));
      overlay.appendChild(element);
      return element;
    };

    add('button', 'fx-far-one', 'far1', 'fx-btn', 16, 56, 48, 36, 'far one');
    add('button', 'fx-far-two', 'far2', 'fx-btn', 316, 256, 48, 36, 'far two');
    add('button', 'fx-stay', 'stay', 'fx-btn', 16, 320, 208, 44, 'a button that stays');

    // The redrawn button: a press heard by it draws it anew, in its
    // own place — the same button, another element.
    const makeRedrawButton = (label) => {
      const element = document.createElement('button');
      element.id = 'fx-redraw';
      element.type = 'button';
      element.className = 'fx-btn';
      element.style.cssText = 'left: 16px; top: 380px; width: 104px; height: 40px;';
      element.textContent = label;
      element.addEventListener('click', redrawClick);
      return element;
    };
    function redrawClick(event) {
      hear('redraw', event);
      event.currentTarget.replaceWith(makeRedrawButton('the same button, drawn anew'));
    }
    overlay.appendChild(makeRedrawButton('a button that redraws'));

    // The note: plain text at first; a press heard by it brings a
    // link and a button to stand at the place.
    const note = document.createElement('div');
    note.id = 'fx-note';
    note.className = 'fx-part';
    note.style.cssText = 'left: 16px; top: 440px; width: 160px; height: 40px;';
    note.textContent = 'a plain note';
    function noteClick(event) {
      if (event.target !== note) {
        return; // a press on the link or button the note now carries
      }
      hear('note', event);
      const link = document.createElement('a');
      link.id = 'fx-note-link';
      link.className = 'fx-link';
      link.style.cssText = 'left: 8px; top: 6px; width: 70px; height: 28px;';
      link.textContent = 'a link';
      link.addEventListener('click', (e) => hear('note-link', e));
      const button = document.createElement('button');
      button.id = 'fx-note-btn';
      button.type = 'button';
      button.className = 'fx-btn';
      button.style.cssText = 'left: 88px; top: 6px; width: 64px; height: 28px;';
      button.textContent = 'a button';
      button.addEventListener('click', (e) => hear('note-btn', e));
      note.textContent = '';
      note.appendChild(link);
      note.appendChild(button);
    }
    note.addEventListener('click', noteClick);
    overlay.appendChild(note);

    add('div', 'fx-plain', 'plain', 'fx-part', 16, 500, 120, 40, 'a plain part');

    // The script button: a press heard by it lets a script click the
    // link beside it — a click with no detail.
    const scriptLink = add(
      'a',
      'fx-script-link',
      'script-link',
      'fx-link',
      150,
      566,
      100,
      32,
      'the link the script clicks',
    );
    const scriptButton = add(
      'button',
      'fx-script',
      'script',
      'fx-btn',
      16,
      560,
      120,
      44,
      'a button that script-clicks',
    );
    scriptButton.addEventListener('click', () => {
      scriptLink.click();
    });

    add('button', 'fx-near-one', 'near1', 'fx-btn', 16, 620, 30, 30, 'n1');
    add('button', 'fx-near-two', 'near2', 'fx-btn', 47, 620, 30, 30, 'n2');
    document.body.appendChild(overlay);
  });

  // With the mouse: each double click is two presses, clickCount 1
  // then 2, at the points named.
  // The staying button: both clicks, at two places inside it.
  await press({ x: 50, y: 342 }, 1);
  await press({ x: 190, y: 342 }, 2);
  // The redrawn button: only the first of three.
  await press({ x: 66, y: 400 }, 1);
  await press({ x: 66, y: 400 }, 2);
  await press({ x: 66, y: 400 }, 3);
  // The note: the press on the text counts; the link and the button
  // that came to stand at the place get none.
  await press({ x: 40, y: 460 }, 1);
  await press({ x: 50, y: 460 }, 2);
  await press({ x: 120, y: 460 }, 3);
  // The plain part: both.
  await press({ x: 76, y: 520 }, 1);
  await press({ x: 76, y: 520 }, 2);
  // The script button: both, and its script clicks of the link.
  await press({ x: 76, y: 582 }, 1);
  await press({ x: 76, y: 582 }, 2);
  // The near pair, 11 px apart, at one moment: the browser counts 1
  // for each, so both count.
  await page.evaluate(() => {
    window.__i2233Time = 4000000;
  });
  await press({ x: 41, y: 635 }, 1);
  await press({ x: 52, y: 635 }, 1);
  await clearTime();

  // With the keyboard: two presses of Enter count twice.
  await page.locator('#fx-stay').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  // With a finger: three taps, each 400 ms after the one before and
  // up to 12 px apart, count once; one 600 ms later counts again.
  const FINGER_TIME = 7000000;
  await tapAt({ x: 66, y: 400 }, FINGER_TIME);
  await tapAt({ x: 78, y: 400 }, FINGER_TIME + 400);
  await tapAt({ x: 78, y: 412 }, FINGER_TIME + 800);
  await tapAt({ x: 78, y: 412 }, FINGER_TIME + 1400);
  // Quick taps 300 px across and 200 px down count.
  await tapAt({ x: 40, y: 74 }, FINGER_TIME + 2000);
  await tapAt({ x: 340, y: 274 }, FINGER_TIME + 2300);
  // And two quick taps at one place count once when pointerType
  // reads undefined.
  await page.evaluate(() => {
    window.__i2233PointerTypeUndefined = true;
  });
  await tapAt({ x: 78, y: 412 }, FINGER_TIME + 3000);
  await tapAt({ x: 78, y: 412 }, FINGER_TIME + 3200);
  // A tap timed before the run's last click is not within the
  // window, though it stands at the run's place: it counts.
  await tapAt({ x: 78, y: 412 }, FINGER_TIME + 3100);
  await clearTime();

  // Every press, noted as it was heard: the staying button's double
  // (the second at the other place) and two Enters; the redrawn
  // button's first of three, its counted finger taps (touch, touch,
  // undefined, and the one timed before the run's last) and nothing
  // from the taps that followed; the note's own press and nothing
  // from the link or button that came to stand at the place; the
  // plain part's double; the script button's double and its script
  // clicks of the link (no detail); the near pair, one for each; the
  // far pair, one for each. A script or keyboard click carries no
  // detail, and the browser says '' for its pointer type.
  expect(await page.evaluate(() => window.__i2233Heard)).toEqual([
    { id: 'stay', detail: 1, pointerType: 'mouse' },
    { id: 'stay', detail: 2, pointerType: 'mouse' },
    { id: 'redraw', detail: 1, pointerType: 'mouse' },
    { id: 'note', detail: 1, pointerType: 'mouse' },
    { id: 'plain', detail: 1, pointerType: 'mouse' },
    { id: 'plain', detail: 2, pointerType: 'mouse' },
    { id: 'script', detail: 1, pointerType: 'mouse' },
    { id: 'script-link', detail: 0, pointerType: '' },
    { id: 'script', detail: 2, pointerType: 'mouse' },
    { id: 'script-link', detail: 0, pointerType: '' },
    { id: 'near1', detail: 1, pointerType: 'mouse' },
    { id: 'near2', detail: 1, pointerType: 'mouse' },
    { id: 'stay', detail: 0, pointerType: '' },
    { id: 'stay', detail: 0, pointerType: '' },
    { id: 'redraw', detail: 1, pointerType: 'touch' },
    { id: 'redraw', detail: 1, pointerType: 'touch' },
    { id: 'far1', detail: 1, pointerType: 'touch' },
    { id: 'far2', detail: 1, pointerType: 'touch' },
    { id: 'redraw', detail: 1, pointerType: null },
    { id: 'redraw', detail: 1, pointerType: null },
  ]);
  expect(pageErrors).toEqual([]);
});
