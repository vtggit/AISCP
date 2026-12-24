// AIERP planner screen — the Releases view (#/releases).
//
// #/releases shows where the purchase orders released to the ERP
// stand: one row per released order, in the order GET
// /api/aggregate/releases returns them. Above the table a row of
// state chips ([data-testid="releases-filter"]) filters the table
// without a new request: "All" (the default, applied only on first
// load), "Late", "Awaiting approval", "Partly received", "Open",
// "Received", "Cancelled" and "Missing". Each chip shows its number
// of orders — Late, Awaiting approval, Partly received and Received
// come from the answer's counts, the rest are counted from the
// orders. A real Refresh button ([data-testid="releases-refresh"])
// re-fetches, and so does activating the view; while a fetch is out a
// skeleton shows, and a request-sequence guard renders only the
// newest answer. When a new answer arrives the selected chip filter
// is preserved and re-applied to the new orders, and any expanded row
// collapses.
//
// The table ([data-testid="releases-table"]) scrolls within its own
// region: Order (order_nbr), State (a badge — "Late" in the risk
// tokens with a leading ▼ marker, "Awaiting approval" in the accent
// tokens, the rest neutral), Vendor (supplier_name, with
// vendor_code beneath it in the secondary ink token; the vendor
// code without a name, else supplier_code), Warehouse
// (warehouse_code, else site_code),
// Released (the date part of released_at on one line, then " by
// <actor>" on a second line in the secondary ink token),
// Value (whole dollars with separators, parsed from the
// decimal string), Promised (promised_on, else an em dash; when
// the promise is the ERP default — promise_is_default exactly
// true — and the server carries an expected_on, an "expected
// <expected_on>" note in the secondary ink token sits on its own
// line beneath) and Delay ("Late <n> d" when days_late is set,
// "Waiting <n> d" when days_waiting is set, else empty). A row
// is focusable and clicking
// it — or pressing Enter or Space on it — expands a line table
// beneath it ([data-testid="releases-lines"]): Item (item_description,
// with the item_code beneath it in the secondary ink token; just the
// code when there is no description; a line whose source is exactly
// the string "buffer" — the line the ERP order drew from its
// DDMRP buffer's order signal — ends with one small badge after
// the code ([data-testid="releases-line-source"], class
// rl-line-source) reading "Buffer" with the title "Ordered on its
// DDMRP buffer's order signal"; any other source —
// "reorder_point", "top_up", missing, null or another value —
// shows no such element and the cell reads exactly as before),
// Warehouse, Ordered, Received,
// Promised and Status ("Completed", "Cancelled" or empty); a second
// click collapses it. A row's identity is its
// index in the answer's orders array, never its order_nbr, so two
// orders the server tagged with the same number expand and collapse
// independently, and the re-render after a toggle hands the keyboard
// focus back to the fresh row so a second Enter still reaches it.
//
// With no orders at all in the answer, whichever chip is selected,
// the shared empty state shows: its heading ("Nothing has been
// released to the ERP yet"), its sentence and its link to the Order
// plan. With orders but the selected chip matching none of them, a
// note says so instead ("No orders are <chip label, lower-cased>.").
// A failed fetch shows the shared "Couldn't load
// the released orders" line — with the failure's message when it
// carries one — inline with a Retry that re-fetches. Every API value
// is inserted as text, never as markup. Sign-out resets the view to
// its first-load state.
//
// When the answer carries a non-empty erp_error, its orders are
// the stored state, not a live read: a line
// ([data-testid="releases-stored"]) stands between the state chips
// and the table (or the empty state, when there are no orders),
// its first sentence Shared.loadErrorText's for
// "the orders from the ERP" with the erp_error as the failure, then
// "Each order is shown as it was last read, <checked_at in UTC>."
// — or "They are shown as they were released." when the answer
// carries no usable checked_at. Beneath the state of an order
// whose state can still change, a note ([data-testid="releases-read"])
// says "read <its checked_at's UTC date>" when that date differs
// from the answer's checked_at UTC date — or whenever the answer
// has no usable checked_at — and "not read yet" when the order
// has no usable checked_at of its own; a received or cancelled
// order, no longer read, carries no such note. The line and the
// notes show only for a successful answer with an erp_error:
// while the orders load, after a failed fetch and for a live
// answer the screen is as before.
//
// Below the table, the Transfer orders section is the transfers
// panel's (app/js/releases-transfers.js; see "Panels" at the end of
// this header).
//
// Below the Transfer orders section, the Standing grants
// section is the grants panel's (app/js/releases-grants.js; see
// "Panels" at the end of this header).
//
// Panels: a section of the screen can live in a module of its
// own, a panel: it registers itself on window.ReleasesPanels
// under its name, and the transfers panel
// (app/js/releases-transfers.js), with the Transfer orders
// section, is the first, the grants panel
// (app/js/releases-grants.js), with the Standing grants section,
// the second. The panel is an
// object with three functions: attach(host), which binds the
// panel to the view; render(), which returns the section's HTML;
// and reset(), which blanks the section's state without
// rendering. A panel listens on the root for the events of its
// own controls. The view lists its panels by name — PANEL_NAMES,
// today ['transfers', 'grants'] — in the order the screen shows
// them, and finds the registered ones in that order; a name with
// no registered panel, or a panel without the three functions, is
// left out, and the rest of the screen works without it. At boot,
// right after the view adds its click and keydown listeners and
// before its first render, it attaches each panel whose script
// loaded, with one host object holding the view's rootEl, render,
// isAdmin, pick and datePart. The view puts the panels' sections
// where the sections stood — below the releases table — through
// panelsHtml(), and on sign-out it calls each panel's reset(),
// through resetPanels(), before it renders.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/aggregate/releases';
  var ROOT_ID = 'releases-root';
  var VIEW_ID = 'view-releases';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  // The thing the view failed to load: Shared.loadErrorText writes
  // the failed fetch's line from it.
  var LOAD_WHAT = 'the released orders';

  // The thing the stored line names: Shared.loadErrorText writes
  // its first sentence from it, with the answer's erp_error as
  // the failure.
  var STORED_LOAD_WHAT = 'the orders from the ERP';

  // The texts of the shared empty state the body shows when the
  // answer carries no orders at all, whichever chip is selected:
  // the state's heading, its sentence and its link back to the
  // Order plan.
  var EMPTY_TITLE = 'Nothing has been released to the ERP yet';
  var EMPTY_TEXT =
    'A purchase order appears here once it is released from the Order plan, with where it stands in the ERP.';
  var EMPTY_LINK = { href: '#/orders', label: 'Open the Order plan' };

  // The viewer's role, read off the shell's sign-in /api/auth/me
  // answer the way the Order plan screen reads it: the screen keeps
  // a zero-size [data-admin-only] probe and fails closed while the
  // identity is unresolved. No request of the screen's own.
  var ROLE_UNRESOLVED = 'unresolved';
  var ROLE_ADMIN = 'admin';
  var ROLE_OTHER = 'other';

  // The tooltip of the Promised cell's expected note: the promise
  // is the ERP default, so the note shows the date expected from
  // the supplier's average lead time.
  var EXPECTED_NOTE_TITLE =
    'The promised date is the ERP default; expected from the supplier\'s average lead time';

  // The chips, in display order. ``key`` is the chip's identity; the
  // order's ``state`` it matches (``partly_received`` reads the
  // server's ``partially_received``) is mapped below.
  var CHIPS = [
    { key: 'all', label: 'All' },
    { key: 'late', label: 'Late' },
    { key: 'awaiting_approval', label: 'Awaiting approval' },
    { key: 'partly_received', label: 'Partly received' },
    { key: 'open', label: 'Open' },
    { key: 'received', label: 'Received' },
    { key: 'cancelled', label: 'Cancelled' },
    { key: 'missing', label: 'Missing' },
  ];

  // The chip keys whose count comes from the answer's fixed counts;
  // every other chip is counted from the orders themselves.
  var COUNT_KEYS = {
    late: true,
    awaiting_approval: true,
    partly_received: true,
    received: true,
  };

  var CHIP_STATE = {
    late: 'late',
    awaiting_approval: 'awaiting_approval',
    partly_received: 'partially_received',
    open: 'open',
    received: 'received',
    cancelled: 'cancelled',
    missing: 'missing',
  };

  var STATE_LABEL = {
    late: 'Late',
    awaiting_approval: 'Awaiting approval',
    partially_received: 'Partly received',
    open: 'Open',
    received: 'Received',
    cancelled: 'Cancelled',
    missing: 'Missing',
  };

  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the releases table, then the sections below it

  var state = {
    data: null, // the newest successful answer: { as_of, orders, counts }
    loading: false, // a fetch is out
    error: null, // the newest failed load: { status, message }
    filter: 'all', // the selected chip; "all" is the first-load default
    expanded: null, // the row id (index in the answer's orders) whose lines are open
    role: ROLE_UNRESOLVED, // the shared Auth identity's role
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // A whole figure with separators (273 -> "273"); an em dash when
  // the server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // Whole dollars with separators, parsed from the decimal string
  // (66931.41 -> "$66,931"); an em dash when there is no figure.
  var wholeDollars = window.Shared.parsedMoneyLabel;

  // The first non-empty string of the pair, else an em dash.
  function pick(primary, fallback) {
    if (typeof primary === 'string' && primary !== '') {
      return primary;
    }
    if (typeof fallback === 'string' && fallback !== '') {
      return fallback;
    }
    return EM_DASH;
  }

  var nonEmptyString = window.Shared.nonEmptyString;

  function ordersOf(data) {
    return data && Array.isArray(data.orders) ? data.orders : [];
  }

  function chipCount(key, data) {
    var orders = ordersOf(data);
    if (key === 'all') {
      return orders.length;
    }
    if (COUNT_KEYS[key]) {
      var counts =
        data && data.counts && typeof data.counts === 'object' ? data.counts : {};
      return asCount(counts[key]);
    }
    // Counted from the orders: every order whose state is the
    // chip's state.
    var n = 0;
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      if (order && typeof order === 'object' && order.state === key) {
        n += 1;
      }
    }
    return n;
  }

  function asCount(value) {
    if (typeof value === 'string') {
      value = Number(value);
    }
    if (!isNumber(value)) {
      return 0;
    }
    return Math.max(0, Math.round(value));
  }

  // The visible { order, id } pairs. ``id`` is the order's index in
  // the answer's full orders array — the row's identity. Two orders
  // the server tagged with the same order_nbr still get distinct ids,
  // so expanding one never touches the other.
  function visibleOrders() {
    var orders = ordersOf(state.data);
    var wanted = state.filter === 'all' ? null : CHIP_STATE[state.filter] || state.filter;
    var out = [];
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      if (wanted === null || (order && typeof order === 'object' && order.state === wanted)) {
        out.push({ order: order, id: i });
      }
    }
    return out;
  }

  // A well-formed answer: an object (never an array or a bare value)
  // with an orders array. Anything else is a failed load.
  function answerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.orders)
    );
  }

  /* ------------------------------ loading ------------------------------ */

  function load() {
    seq += 1;
    var mySeq = seq;
    state.loading = true;
    state.error = null;
    render();
    global.Api.get(LIST_PATH).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch is out: this answer is stale
        }
        state.loading = false;
        if (!answerValid(payload)) {
          state.error = { status: 0, message: global.Shared.loadErrorText(LOAD_WHAT, null) };
        } else {
          state.data = payload;
          state.expanded = null; // a new answer: any expansion collapses
        }
        render();
      },
      function (error) {
        if (mySeq !== seq) {
          return;
        }
        state.loading = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        state.error = { status: status, message: global.Shared.loadErrorText(LOAD_WHAT, error) };
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  function render() {
    if (!rootEl) {
      return;
    }
    if (!redraw) {
      return;
    }
    redraw(function () {
      rootEl.innerHTML = shellHtml();
    }, state.filter);
  }

  // The shell gates [data-admin-only] elements from the sign-in's
  // /api/auth/me answer. This zero-size probe sits in the render
  // until the sign-in's role lands on it: the shell leaves it hidden
  // for a non-admin and un-hides it for an admin — the screen's only
  // read of the shared identity, no request of its own.
  function roleProbeHtml() {
    if (state.role !== ROLE_UNRESOLVED) {
      return '';
    }
    return '<span class="rl-role-probe" data-admin-only hidden aria-hidden="true"></span>';
  }

  function shellHtml() {
    var probe = roleProbeHtml();
    // First load (no answer, no failure yet) and every in-flight
    // fetch of it: the skeleton.
    if (!state.data && !state.error) {
      return '<div class="rl">' + probe + skeletonHtml() + panelsHtml() + '</div>';
    }
    var body;
    if (state.loading) {
      body = skeletonHtml();
    } else if (state.error) {
      body = errorHtml();
    } else {
      // A stored answer's line stands above the table or the
      // empty state; loading and a failed fetch never reach it.
      var stored = storedHtml();
      var visible = visibleOrders();
      if (visible.length === 0) {
        // No orders at all in the answer: the shared empty state,
        // whichever chip is selected. Orders exist but the selected
        // chip matches none of them: the chip's own note, its label
        // lower-cased.
        body =
          ordersOf(state.data).length === 0
            ? stored + emptyStateHtml()
            : stored + emptyHtml(chipLabel(state.filter));
      } else {
        body = stored + tableHtml(visible);
      }
    }
    return (
      '<div class="rl">' +
      probe +
      barHtml() +
      '<div class="rl-body">' + body + '</div>' +
      panelsHtml() +
      '</div>'
    );
  }

  function barHtml() {
    var chips = CHIPS.map(function (chip) {
      var on = state.filter === chip.key;
      return (
        '<button type="button" class="rl-chip' + (on ? ' is-on' : '') + '" ' +
        'aria-pressed="' + (on ? 'true' : 'false') + '" data-state="' + esc(chip.key) + '">' +
        esc(chip.label) + ' ' + chipCount(chip.key, state.data) +
        '</button>'
      );
    }).join('');
    return (
      '<div class="rl-bar">' +
      '<div class="rl-chips" role="group" aria-label="Order state filter" data-testid="releases-filter">' +
        chips +
      '</div>' +
      '<button type="button" class="btn btn-secondary rl-refresh" data-testid="releases-refresh"' +
        (state.loading ? ' disabled' : '') +
      '>Refresh</button>' +
      '</div>'
    );
  }

  function skeletonHtml() {
    return (
      '<div class="rl-skel-wrap" data-testid="releases-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel rl-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml() {
    return (
      '<div class="rl-error" role="alert" data-testid="releases-error">' +
      '<p class="rl-error-msg" data-testid="releases-error-msg">' +
        esc(state.error.message) +
      '</p>' +
      '<button type="button" class="btn btn-secondary" data-testid="releases-retry">Retry</button>' +
      '</div>'
    );
  }

  // The chip's display label (its empty note lower-cases it).
  function chipLabel(key) {
    for (var i = 0; i < CHIPS.length; i++) {
      if (CHIPS[i].key === key) {
        return CHIPS[i].label;
      }
    }
    return key;
  }

  // The shared empty state the body shows with no orders at all in
  // the answer: Shared.emptyStateHtml with the view's test id, the
  // state's heading, its sentence and its link.
  function emptyStateHtml() {
    return window.Shared.emptyStateHtml({
      testid: 'releases-empty',
      title: EMPTY_TITLE,
      text: EMPTY_TEXT,
      link: EMPTY_LINK,
    });
  }

  // The chip's note: with orders in the answer, the selected chip
  // matching none of them reads "No orders are <label, lower-cased>."
  function emptyHtml(label) {
    var message = 'No orders are ' + label.toLowerCase() + '.';
    return (
      '<p class="rl-empty" data-testid="releases-empty">' +
      esc(message) +
      '</p>'
    );
  }

  // The stored answer's line: present only when the successful
  // answer carries a non-empty erp_error. Its first sentence is
  // Shared.loadErrorText's; the second carries the answer's
  // checked_at in UTC, or the "as they were released" wording
  // when there is no usable checked_at.
  function storedHtml() {
    var reason = nonEmptyString(state.data && state.data.erp_error);
    if (!reason) {
      return '';
    }
    var first = global.Shared.loadErrorText(STORED_LOAD_WHAT, reason);
    if (!first) {
      return '';
    }
    var stamp = window.Shared.utcDateTime(state.data.checked_at);
    var second = stamp
      ? 'Each order is shown as it was last read, ' + stamp + '.'
      : 'They are shown as they were released.';
    return (
      '<p class="rl-stored" data-testid="releases-stored">' +
      esc(first + ' ' + second) +
      '</p>'
    );
  }

  // The per-order read note beneath a changeable order's state,
  // for a stored answer only: "read <its checked_at UTC date>"
  // when that date differs from the answer's checked_at UTC date
  // (or when the answer has no usable checked_at), "not read
  // yet" when the order has no usable checked_at of its own. A
  // received or cancelled order is no longer read and says
  // nothing.
  function readNoteHtml(order) {
    if (!nonEmptyString(state.data && state.data.erp_error)) {
      return '';
    }
    if (order.state === 'received' || order.state === 'cancelled') {
      return '';
    }
    var orderDate = window.Shared.utcDate(order.checked_at);
    if (!orderDate) {
      return '<span class="rl-read" data-testid="releases-read">not read yet</span>';
    }
    var topDate = window.Shared.utcDate(state.data.checked_at);
    if (topDate && orderDate === topDate) {
      return '';
    }
    return (
      '<span class="rl-read" data-testid="releases-read">' +
      esc('read ' + orderDate) +
      '</span>'
    );
  }

  function tableHtml(entries) {
    var rows = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      var order = entry && entry.order;
      if (!order || typeof order !== 'object') {
        continue; // a malformed row never breaks the table
      }
      rows.push(orderHtml(order, entry.id));
    }
    return (
      '<div class="rl-table-region">' +
      '<table class="rl-table" data-testid="releases-table">' +
      '<thead><tr>' +
      '<th scope="col">Order</th>' +
      '<th scope="col">State</th>' +
      '<th scope="col">Vendor</th>' +
      '<th scope="col">Warehouse</th>' +
      '<th scope="col">Released</th>' +
      '<th scope="col" class="rl-cell-value">Value</th>' +
      '<th scope="col">Promised</th>' +
      '<th scope="col">Delay</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  function orderHtml(order, id) {
    var expanded = state.expanded === id;
    var html =
      '<tr class="rl-row" data-row="release ' + id + '" data-row-id="' + id + '" tabindex="0" ' +
      'aria-expanded="' + (expanded ? 'true' : 'false') + '" data-testid="releases-row">' +
      '<td class="rl-cell-order">' + esc(order.order_nbr) + '</td>' +
      '<td class="rl-cell-state">' + badgeHtml(order.state) + readNoteHtml(order) + '</td>' +
      '<td class="rl-cell-vendor">' + vendorHtml(order) + '</td>' +
      '<td class="rl-cell-warehouse">' + esc(pick(order.warehouse_code, order.site_code)) + '</td>' +
      '<td class="rl-cell-released">' + releasedHtml(order.released_at, order.actor) + '</td>' +
      '<td class="rl-cell-value"><span class="rl-cell-value-fig">' + esc(wholeDollars(order.value)) + '</span></td>' +
      '<td class="rl-cell-promised">' + promisedHtml(order) + '</td>' +
      '<td class="rl-cell-delay">' + esc(delayText(order.days_late, order.days_waiting)) + '</td>' +
      '</tr>';
    if (expanded) {
      html +=
        '<tr class="rl-lines-row">' +
        '<td colspan="8">' + linesHtml(order.lines) + '</td>' +
        '</tr>';
    }
    return html;
  }

  function badgeHtml(stateValue) {
    var stateKey = typeof stateValue === 'string' ? stateValue : '';
    var label = Object.prototype.hasOwnProperty.call(STATE_LABEL, stateKey)
      ? STATE_LABEL[stateKey]
      : stateKey !== '' ? stateKey : EM_DASH;
    var cls = 'rl-badge';
    var marker = '';
    if (stateKey === 'late') {
      cls += ' rl-badge--late';
      marker = '\u25bc ';
    } else if (stateKey === 'awaiting_approval') {
      cls += ' rl-badge--awaiting';
    } else {
      cls += ' rl-badge--neutral';
    }
    return (
      '<span class="' + cls + '" data-testid="releases-badge">' +
      esc(marker + label) +
      '</span>'
    );
  }

  // The Vendor cell: the name first, with the vendor code beneath it
  // in the secondary ink token; without a name the vendor code, else
  // the supplier code, as before.
  function vendorHtml(order) {
    var name = nonEmptyString(order.supplier_name);
    if (name) {
      var html = '<span class="rl-vendor-name">' + esc(name) + '</span>';
      var vendorCode = nonEmptyString(order.vendor_code);
      if (vendorCode) {
        html += '<span class="rl-vendor-code">' + esc(vendorCode) + '</span>';
      }
      return html;
    }
    return esc(pick(order.vendor_code, order.supplier_code));
  }

  // The Promised cell: the promised date (an em dash without
  // one) on one line. When the promise is the ERP default —
  // promise_is_default exactly true, never a truthy lookalike —
  // and the server carries a non-empty expected_on, a note
  // beneath reads "expected <expected_on>" (the date from the
  // supplier's average lead time); every other combination
  // renders the date alone, exactly as before.
  function promisedHtml(order) {
    var html =
      '<span class="rl-cell-date">' +
      esc(nonEmptyString(order.promised_on) || EM_DASH) +
      '</span>';
    var expectedOn = nonEmptyString(order.expected_on);
    if (order.promise_is_default === true && expectedOn !== null) {
      html +=
        '<span class="rl-cell-expected" title="' + esc(EXPECTED_NOTE_TITLE) + '">' +
        'expected ' +
        esc(expectedOn) +
        '</span>';
    }
    return html;
  }

  // The Released cell: the date on its own line, then " by <actor>"
  // on a second line (the secondary ink token). The second line
  // carries a leading space, so the cell's flat text content stays
  // "DATE by ACTOR". An actor that is exactly "standing-grant:<id>"
  // with <id> one or more digits reads " by standing grant #<id>"
  // instead — the grant released the order, not a person — and
  // every other actor (one that only starts with "standing-grant:"
  // among them) reads exactly as before.
  function releasedHtml(releasedAt, actor) {
    var datePart = null;
    if (typeof releasedAt === 'string' && releasedAt.length >= 10) {
      datePart = releasedAt.slice(0, 10);
    }
    if (!datePart) {
      return esc(EM_DASH);
    }
    var by = nonEmptyString(actor);
    if (by === null) {
      return '<span class="rl-released-date">' + esc(datePart) + '</span>';
    }
    var standing = /^standing-grant:([0-9]+)$/.exec(by);
    if (standing !== null) {
      by = 'standing grant #' + standing[1];
    }
    return (
      '<span class="rl-released-date">' + esc(datePart) + '</span>' +
      '<span class="rl-released-by"> by ' + esc(by) + '</span>'
    );
  }

  function delayText(daysLate, daysWaiting) {
    if (daysLate !== null && daysLate !== undefined && daysLate !== '') {
      return 'Late ' + daysLate + ' d';
    }
    if (daysWaiting !== null && daysWaiting !== undefined && daysWaiting !== '') {
      return 'Waiting ' + daysWaiting + ' d';
    }
    return '';
  }

  function linesHtml(lines) {
    var list = Array.isArray(lines) ? lines : [];
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var raw = list[i];
      var line = raw && typeof raw === 'object' ? raw : {};
      var status = line.completed ? 'Completed' : line.cancelled ? 'Cancelled' : '';
      rows.push(
        '<tr>' +
        '<td class="rl-cell-line-item">' + itemHtml(line) + '</td>' +
        '<td>' + esc(nonEmptyString(line.warehouse_code) || EM_DASH) + '</td>' +
        '<td class="rl-cell-figure">' + esc(wholeNumber(line.order_qty)) + '</td>' +
        '<td class="rl-cell-figure">' + esc(wholeNumber(line.received_qty)) + '</td>' +
        '<td>' + esc(nonEmptyString(line.promised) || EM_DASH) + '</td>' +
        '<td>' + esc(status) + '</td>' +
        '</tr>'
      );
    }
    return (
      '<table class="rl-lines" data-testid="releases-lines">' +
      '<thead><tr>' +
      '<th scope="col">Item</th>' +
      '<th scope="col">Warehouse</th>' +
      '<th scope="col" class="rl-cell-figure">Ordered</th>' +
      '<th scope="col" class="rl-cell-figure">Received</th>' +
      '<th scope="col">Promised</th>' +
      '<th scope="col">Status</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>'
    );
  }

  // The line's Item cell: item_description on the primary line, with
  // the item_code beneath it in the secondary ink token; just the
  // code when there is no description; an em dash without either.
  // A line whose source is exactly the string "buffer" — the line
  // the ERP order drew from its DDMRP buffer's order signal — ends
  // with the buffer badge (issue #1560) right after the code; any
  // other source leaves the cell exactly as before.
  function itemHtml(line) {
    var description = nonEmptyString(line.item_description);
    var code = nonEmptyString(line.item_code);
    if (!description) {
      return esc(code || EM_DASH) + bufferSourceHtml(line);
    }
    return (
      '<span class="rl-line-item-desc">' + esc(description) + '</span>' +
      '<span class="rl-line-item-code">' + esc(code || EM_DASH) + '</span>' +
      bufferSourceHtml(line)
    );
  }

  // The buffer source badge in the line's Item cell (issue
  // #1560): one element right after the code when the line's
  // source is exactly the string "buffer" — the line the ERP
  // order drew from its DDMRP buffer's order signal. Any other
  // source ("reorder_point", "top_up", missing, null or another
  // value) leaves the cell exactly as before.
  function bufferSourceHtml(line) {
    if (line.source !== 'buffer') {
      return '';
    }
    return (
      '<span class="rl-line-source" data-testid="releases-line-source"' +
      ' title="Ordered on its DDMRP buffer\'s order signal">Buffer</span>'
    );
  }

  // The date part of an ISO timestamp, else an em dash.
  function datePart(value) {
    if (typeof value === 'string' && value.length >= 10) {
      return value.slice(0, 10);
    }
    return EM_DASH;
  }

  /* ------------------------------ panels ------------------------------ */

  // The view's panels, by name, in the order the view lists
  // them — today the transfers panel is the first.
  var PANEL_NAMES = ['transfers', 'grants'];

  // The panels attached at boot, in the view's panel order: a
  // name with no registered panel, or a panel without the
  // attach, render and reset functions, is left out, and the
  // rest of the screen works without it.
  var panels = [];

  // The viewer's role, as the panel's admin-only controls read it
  // through the host: the panels never touch the view's state.
  function isAdmin() {
    return state.role === ROLE_ADMIN;
  }

  // The attached panels' sections, in the view's panel order:
  // each panel's render() joined — where the sections stood,
  // below the releases table.
  function panelsHtml() {
    var html = '';
    for (var i = 0; i < panels.length; i++) {
      html += panels[i].render();
    }
    return html;
  }

  // Each attached panel's reset, in the view's panel order: the
  // panel's state blanks and its sequence moves on, so any answer
  // still out the door belongs to a past session.
  function resetPanels() {
    for (var i = 0; i < panels.length; i++) {
      panels[i].reset();
    }
  }

  // At boot, right after the root listeners and before the first
  // render: attach each registered panel whose script loaded, with
  // one host object — the view's rootEl, render, isAdmin, pick and
  // datePart.
  function attachPanels() {
    var registry = global.ReleasesPanels;
    var host = {
      rootEl: rootEl,
      render: render,
      isAdmin: isAdmin,
      datePart: datePart,
      pick: pick,
    };
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = registry && registry[PANEL_NAMES[i]];
      if (
        panel &&
        typeof panel.attach === 'function' &&
        typeof panel.render === 'function' &&
        typeof panel.reset === 'function'
      ) {
        panel.attach(host);
        panels.push(panel);
      }
    }
  }

  /* ------------------------------ events ------------------------------- */

  function onRootClick(event) {
    var chip = event.target.closest ? event.target.closest('.rl-chip') : null;
    if (chip) {
      state.filter = chip.getAttribute('data-state') || 'all';
      render();
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-refresh"]') : null) {
      load();
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-retry"]') : null) {
      load();
      return;
    }
    var row = event.target.closest ? event.target.closest('tr.rl-row') : null;
    if (row) {
      toggleRow(row);
    }
  }

  function onRootKeydown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    var row = event.target.closest ? event.target.closest('tr.rl-row') : null;
    if (!row) {
      return;
    }
    event.preventDefault();
    toggleRow(row);
  }

  function toggleRow(row) {
    var id = parseInt(row.getAttribute('data-row-id'), 10);
    if (!isFinite(id) || id < 0) {
      return;
    }
    state.expanded = state.expanded === id ? null : id;
    render();
  }

  /* ------------------------------ lifecycle ---------------------------- */

  function viewActive() {
    var section = document.getElementById(VIEW_ID);
    return section ? section.classList.contains('is-active') : false;
  }

  // The sign-in's role, read off the probe the shell just gated.
  // Only a probe that is in the DOM can have been gated, so a
  // missing probe means the identity is not resolved: the admin
  // controls stay off.
  function captureRole() {
    if (state.role !== ROLE_UNRESOLVED) {
      return; // already resolved for this session
    }
    var probe = rootEl ? rootEl.querySelector('.rl-role-probe') : null;
    if (!probe) {
      return; // not resolved: fail closed
    }
    state.role = probe.hasAttribute('hidden') ? ROLE_OTHER : ROLE_ADMIN;
    render();
  }

  function onAppVisibility() {
    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    if (appEl.hidden) {
      // Signed out: the identity is not resolved any more, and a
      // stale role must not outlive the session. Fail closed; the
      // probe comes back so the next sign-in's role can be read.
      if (state.role !== ROLE_UNRESOLVED) {
        state.role = ROLE_UNRESOLVED;
        render();
      }
      return;
    }
    captureRole();
    if (viewActive()) {
      activate();
    }
  }

  function activate() {
    if (!rootEl) {
      return;
    }
    if (!rootEl.firstElementChild) {
      render();
    }
    var appEl = document.getElementById(APP_ID);
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the skeleton stays put.
      return;
    }
    load();
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    state.data = null;
    state.loading = false;
    state.error = null;
    state.filter = 'all'; // the "All" default is a first-load one
    state.expanded = null;
    state.role = ROLE_UNRESOLVED; // the identity is unknown again
    resetPanels(); // the panels' state, and their answers still out
    render();
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('keydown', onRootKeydown);
    redraw = window.Shared.placeKeeper(rootEl, '.rl-table-region', [
      '.rl-transfers',
      '.rl-transfers-region',
      '.rl-grants',
      '.rl-grants-region',
    ]);
    attachPanels();
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app and gates the role probe: when it does and
    // the releases view is the active one, the role lands and the
    // list loads then — the pre-sign-in activation (the shell shows
    // the hash's view before Auth.bootstrap has completed) could not
    // fetch.
    var observer = new MutationObserver(onAppVisibility);
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden) {
      onAppVisibility();
    }
  })();

  global.Releases = {
    activate: activate,
    reset: reset,
  };
})(window);
