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
// With no orders an empty note shows ("Nothing has been released to
// the ERP yet."); with orders but the selected chip matching none of
// them, a note says so instead ("No orders are <chip label,
// lower-cased>."). A 502 or 503 shows the server's detail inline
// with a Retry; any other failure shows "Releases could not be
// loaded."
// with a Retry that re-fetches. Every API value is inserted as text,
// never as markup. Sign-out resets the view to its first-load state.
//
// Below the table the Transfer orders section
// ([data-testid="releases-transfers"]) is visible to every signed-in
// user, headed "Transfer orders" with a "Show transfer orders"
// button ([data-testid="releases-transfers-show"]). It sends no
// request until that button is clicked: one GET
// /api/supply-plan/transfers/release/audit?limit=50 per click, and
// once an answer has landed the button reads "Refresh transfer
// orders" (a failure before the first answer leaves it "Show
// transfer orders"). The answer renders as a table
// ([data-testid="releases-transfers-table"]), one row per audit row
// in the answer's order: Transfer (reference_nbr, else an em dash),
// From and To (the warehouse code, else the site code), Lines (each
// line's item and quantity), Outcome, ERP status (erp_status, else
// an em dash) and Released (the date of created_at). An empty answer
// reads "No transfer orders released yet.", a 403 — the audit route
// is admin-only — reads "Only an admin can see transfer orders.",
// and any other failure reads "Transfer orders could not be loaded."
// in [data-testid="releases-transfers-error"], leaving the releases
// table unchanged. The answer, error and pending flag live in module
// state, survive a re-render and clear on sign-out; an answer that
// arrives after sign-out is discarded.
//
// Below the Transfer orders section, the Standing grants
// section is the grants panel's (app/js/releases-grants.js; see
// "Panels" at the end of this header).
//
// Panels: a section of the screen can live in a module of its
// own, a panel: it registers itself on window.ReleasesPanels
// under its name, and the grants panel
// (app/js/releases-grants.js) is the first. The panel is an
// object with three functions: attach(host), which binds the
// panel to the view; render(), which returns the section's HTML;
// and reset(), which blanks the section's state without
// rendering. A panel listens on the root for the events of its
// own controls. The view lists its panels by name — PANEL_NAMES,
// today ['grants'] — and finds the registered ones in that order;
// a name with no registered panel, or a panel without the three
// functions, is left out, and the rest of the screen works
// without it. At boot, right after the view adds its click and
// keydown listeners and before its first render, it attaches each
// panel whose script loaded, with one host object holding the
// view's rootEl, render, isAdmin and datePart. The view puts the
// panels' sections where the section stood — below the Transfer
// orders section — through panelsHtml(), and on sign-out it calls
// each panel's reset(), through resetPanels(), before it renders.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/aggregate/releases';
  var ROOT_ID = 'releases-root';
  var VIEW_ID = 'view-releases';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  var GENERIC_ERROR = 'Releases could not be loaded.';

  // The Transfer orders section below the table: the admin-only
  // audit route, fetched on demand — never on opening the view —
  // one request per click of the section's button.
  var TRANSFERS_PATH = '/api/supply-plan/transfers/release/audit?limit=50';
  var TRANSFERS_SHOW_LABEL = 'Show transfer orders';
  var TRANSFERS_REFRESH_LABEL = 'Refresh transfer orders';
  var TRANSFERS_ADMIN_ERROR = 'Only an admin can see transfer orders.';
  var TRANSFERS_GENERIC_ERROR = 'Transfer orders could not be loaded.';
  var TRANSFERS_EMPTY_NOTE = 'No transfer orders released yet.';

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

  // minimumFractionDigits must be pinned with maximumFractionDigits:
  // for currency style the minimum defaults to the currency's (2 for
  // USD), and a maximum below the minimum makes the constructor throw
  // a RangeError at script load, aborting the whole script before
  // window.Releases is published.
  var DOLLAR_FORMATTER = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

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

  var state = {
    data: null, // the newest successful answer: { as_of, orders, counts }
    loading: false, // a fetch is out
    error: null, // the newest failed load: { status, message }
    filter: 'all', // the selected chip; "all" is the first-load default
    expanded: null, // the row id (index in the answer's orders) whose lines are open
    // The section's own module state: it survives a re-render (a
    // chip click, a row toggle, a new releases answer) and clears on
    // sign-out.
    transfers: {
      rows: null, // the newest successful audit answer (an array)
      loading: false, // an audit fetch is out
      error: null, // the newest failed audit load: { status, message }
    },
    role: ROLE_UNRESOLVED, // the shared Auth identity's role
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0;

  // The section's own sequence guard: a later click — or a sign-out —
  // invalidates an audit answer still out the door.
  var transfersSeq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // A whole figure with separators (273 -> "273"); an em dash when
  // the server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // Whole dollars with separators, parsed from the decimal string
  // (66931.41 -> "$66,931"); an em dash when there is no figure.
  function wholeDollars(value) {
    if (value === null || value === undefined || value === '') {
      return EM_DASH;
    }
    var n = Number(value);
    if (!isNumber(n)) {
      return EM_DASH;
    }
    return DOLLAR_FORMATTER.format(Math.round(n));
  }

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
          state.error = { status: 0, message: GENERIC_ERROR };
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
        if (status === 502 || status === 503) {
          // The server's detail, when it carries one.
          state.error = {
            status: status,
            message:
              error && typeof error.message === 'string' && error.message !== ''
                ? error.message
                : GENERIC_ERROR,
          };
        } else {
          state.error = { status: status, message: GENERIC_ERROR };
        }
        render();
      }
    );
  }

  // The section's on-demand fetch: one request per click of its
  // button, never on opening the view. The answer is a bare array of
  // audit rows; a 403 (the route is admin-only) reads its own
  // message, every other failure the generic one. A 200 with rows or
  // an empty list lands the answer, and from then on the button reads
  // "Refresh transfer orders" — later failures never change it.
  function loadTransfers() {
    transfersSeq += 1;
    var mySeq = transfersSeq;
    state.transfers.loading = true;
    state.transfers.error = null;
    render();
    global.Api.get(TRANSFERS_PATH).then(
      function (payload) {
        if (mySeq !== transfersSeq) {
          return; // a newer click or a sign-out owns the section now
        }
        state.transfers.loading = false;
        if (!Array.isArray(payload)) {
          state.transfers.error = { status: 0, message: TRANSFERS_GENERIC_ERROR };
        } else {
          state.transfers.rows = payload;
          state.transfers.error = null;
        }
        render();
      },
      function (error) {
        if (mySeq !== transfersSeq) {
          return;
        }
        state.transfers.loading = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        state.transfers.error = {
          status: status,
          message: status === 403 ? TRANSFERS_ADMIN_ERROR : TRANSFERS_GENERIC_ERROR,
        };
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  function render() {
    if (!rootEl) {
      return;
    }
    rootEl.innerHTML = shellHtml();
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
      return '<div class="rl">' + probe + skeletonHtml() + transfersHtml() + panelsHtml() + '</div>';
    }
    var body;
    if (state.loading) {
      body = skeletonHtml();
    } else if (state.error) {
      body = errorHtml();
    } else {
      var visible = visibleOrders();
      if (visible.length === 0) {
        // No orders at all ("All"): the first-load note. Orders
        // exist but the selected chip matches none: the chip's own
        // note, its label lower-cased.
        body =
          state.filter === 'all'
            ? emptyHtml()
            : emptyHtml(chipLabel(state.filter));
      } else {
        body = tableHtml(visible);
      }
    }
    return (
      '<div class="rl">' +
      probe +
      barHtml() +
      '<div class="rl-body">' + body + '</div>' +
      transfersHtml() +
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

  // The empty note: no orders at all keeps the first-load message;
  // with orders, the selected chip matching none gets its own note.
  function emptyHtml(label) {
    var message =
      label && label !== ''
        ? 'No orders are ' + label.toLowerCase() + '.'
        : 'Nothing has been released to the ERP yet.';
    return (
      '<p class="rl-empty" data-testid="releases-empty">' +
      esc(message) +
      '</p>'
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
      '<th scope="col">Value</th>' +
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
      '<tr class="rl-row" data-row-id="' + id + '" tabindex="0" ' +
      'aria-expanded="' + (expanded ? 'true' : 'false') + '" data-testid="releases-row">' +
      '<td class="rl-cell-order">' + esc(order.order_nbr) + '</td>' +
      '<td>' + badgeHtml(order.state) + '</td>' +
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
    var label = STATE_LABEL[stateKey] || (stateKey !== '' ? stateKey : EM_DASH);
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
      '<th scope="col">Ordered</th>' +
      '<th scope="col">Received</th>' +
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

  // The Transfer orders section: visible to every signed-in user,
  // fetched on demand only. Its button reads "Show transfer orders"
  // until a 200 (rows or an empty list) has landed, then "Refresh
  // transfer orders" — a failure before the first answer leaves it
  // "Show transfer orders".
  function transfersHtml() {
    var transfers = state.transfers;
    var html =
      '<section class="rl-transfers" data-testid="releases-transfers" aria-label="Transfer orders">' +
      '<div class="rl-transfers-bar">' +
      '<h2 class="rl-transfers-title">Transfer orders</h2>' +
      '<button type="button" class="btn btn-secondary rl-transfers-show" ' +
      'data-testid="releases-transfers-show"' +
      (transfers.loading ? ' disabled' : '') +
      '>' +
      esc(transfers.rows !== null ? TRANSFERS_REFRESH_LABEL : TRANSFERS_SHOW_LABEL) +
      '</button>' +
      '</div>';
    if (transfers.error) {
      html +=
        '<p class="rl-transfers-error" role="alert" data-testid="releases-transfers-error">' +
        esc(transfers.error.message) +
        '</p>';
    } else if (transfers.rows !== null) {
      if (transfers.rows.length === 0) {
        html +=
          '<p class="rl-transfers-empty" data-testid="releases-transfers-empty">' +
          esc(TRANSFERS_EMPTY_NOTE) +
          '</p>';
      } else {
        html += transfersTableHtml(transfers.rows);
      }
    }
    return html + '</section>';
  }

  // The section's table: one row per audit row, in the answer's
  // order, in a region that scrolls of its own — the page never
  // scrolls sideways or downwards for it.
  function transfersTableHtml(rows) {
    var body = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      body.push(transfersRowHtml(row));
    }
    return (
      '<div class="rl-transfers-region">' +
      '<table class="rl-transfers-table" data-testid="releases-transfers-table">' +
      '<thead><tr>' +
      '<th scope="col">Transfer</th>' +
      '<th scope="col">From</th>' +
      '<th scope="col">To</th>' +
      '<th scope="col">Lines</th>' +
      '<th scope="col">Outcome</th>' +
      '<th scope="col">ERP status</th>' +
      '<th scope="col">Released</th>' +
      '</tr></thead>' +
      '<tbody>' + body.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  function transfersRowHtml(row) {
    var lines = Array.isArray(row.lines) ? row.lines : [];
    var parts = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || typeof line !== 'object') {
        continue;
      }
      parts.push(
        esc(nonEmptyString(line.item_code) || EM_DASH) +
        ' \u00d7 ' +
        esc(wholeNumber(line.quantity))
      );
    }
    return (
      '<tr class="rl-transfers-row" data-testid="releases-transfers-row">' +
      '<td class="rl-transfers-cell">' + esc(nonEmptyString(row.reference_nbr) || EM_DASH) + '</td>' +
      '<td class="rl-transfers-cell">' + esc(pick(row.from_warehouse_code, row.from_site_code)) + '</td>' +
      '<td class="rl-transfers-cell">' + esc(pick(row.to_warehouse_code, row.to_site_code)) + '</td>' +
      '<td class="rl-transfers-cell rl-transfers-lines">' +
        (parts.length === 0 ? esc(EM_DASH) : parts.join(', ')) +
      '</td>' +
      '<td class="rl-transfers-cell">' + esc(nonEmptyString(row.outcome) || EM_DASH) + '</td>' +
      '<td class="rl-transfers-cell">' + esc(nonEmptyString(row.erp_status) || EM_DASH) + '</td>' +
      '<td class="rl-transfers-cell">' + esc(datePart(row.created_at)) + '</td>' +
      '</tr>'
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
  // them — today the grants panel is the first.
  var PANEL_NAMES = ['grants'];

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
  // each panel's render() joined — where the section stood, below
  // the Transfer orders section.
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
  // one host object — the view's rootEl, render, isAdmin and
  // datePart.
  function attachPanels() {
    var registry = global.ReleasesPanels;
    var host = {
      rootEl: rootEl,
      render: render,
      isAdmin: isAdmin,
      datePart: datePart,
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
    if (event.target.closest ? event.target.closest('[data-testid="releases-transfers-show"]') : null) {
      loadTransfers();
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
    // The render below replaces this element: when the row held the
    // keyboard focus (the Enter path), hand the focus back to its
    // fresh twin, or the next keypress lands on <body> and the
    // second Enter never collapses.
    var hadFocus = document.activeElement === row;
    state.expanded = state.expanded === id ? null : id;
    render();
    if (hadFocus) {
      var fresh = rootEl.querySelector('tr.rl-row[data-row-id="' + id + '"]');
      if (fresh) {
        fresh.focus();
      }
    }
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
    transfersSeq += 1; // the section's pending audit answer, too
    state.data = null;
    state.loading = false;
    state.error = null;
    state.filter = 'all'; // the "All" default is a first-load one
    state.expanded = null;
    state.transfers.rows = null;
    state.transfers.loading = false;
    state.transfers.error = null;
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
