// AIERP planner screen — the Releases view's "Transfer orders"
// panel: a section of the Releases screen (#/releases,
// app/js/releases.js) in a module of its own, loaded right before
// the grants panel's script. It registers itself on
// window.ReleasesPanels under its name, "transfers", as an object
// with three functions: attach(host), which binds the host's
// render, pick and datePart to module variables of the same names
// and adds the module's own click listener to the host's root
// element; render(), which returns the section's HTML; and
// reset(), which moves the section's sequence on by one and blanks
// its state, without rendering. At boot, right after the view adds
// its click and keydown listeners and before its first render, the
// view attaches the panel with one host object holding the view's
// rootEl, render, isAdmin, pick and datePart. The view puts the
// panel's section where the section stood — below the releases
// table — and on sign-out it calls the panel's reset() before it
// renders. The view's header names the section: "Below the table,
// the Transfer orders section is the transfers panel's
// (app/js/releases-transfers.js; see "Panels" at the end of this
// header)."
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
// is admin-only — reads "Only an admin can see transfer orders."
// with no Retry, and a failed read — any other status — or an
// answer that is not a list reads the "Couldn't load the transfer
// orders" line Shared.loadErrorText writes, with the read's own
// message when there is one (a malformed answer carries none), in
// [data-testid="releases-transfers-error"] with role="alert" and a
// Retry button ([data-testid="releases-transfers-retry"]) right
// after the line that sends the read again, leaving the releases
// table unchanged. The answer, error and pending flag live in
// module state, survive a re-render and clear on sign-out; an
// answer that arrives after sign-out is discarded.
(function (global) {
  'use strict';

  // The Transfer orders section below the table: the admin-only
  // audit route, fetched on demand — never on opening the view —
  // one request per click of the section's button.
  var TRANSFERS_PATH = '/api/supply-plan/transfers/release/audit?limit=50';
  var TRANSFERS_SHOW_LABEL = 'Show transfer orders';
  var TRANSFERS_REFRESH_LABEL = 'Refresh transfer orders';
  var TRANSFERS_ADMIN_ERROR = 'Only an admin can see transfer orders.';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var TRANSFERS_LOAD_WHAT = 'the transfer orders';
  var TRANSFERS_EMPTY_NOTE = 'No transfer orders released yet.';

  var EM_DASH = '\u2014';

  var state = {
    // The section's own module state: it survives a re-render (a
    // chip click, a row toggle, a new releases answer) and clears on
    // sign-out.
    transfers: {
      rows: null, // the newest successful audit answer (an array)
      loading: false, // an audit fetch is out
      error: null, // the newest failed audit load: { status, message }
    },
  };

  // The section's own sequence guard: a later click — or a sign-out —
  // invalidates an audit answer still out the door.
  var transfersSeq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  // A whole figure with separators (273 -> "273"); an em dash when
  // the server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // The host's render, pick and datePart, bound by attach before the
  // panel is called: the moved code calls the names it did in the
  // view.
  var render = null;
  var pick = null;
  var datePart = null;

  /* ------------------------------ loading ------------------------------ */

  // The section's on-demand fetch: one request per click of its
  // button, never on opening the view. The answer is a bare array of
  // audit rows; a 403 (the route is admin-only) reads its own
  // message, a failed read with any other status the "Couldn't load
  // the transfer orders" line Shared.loadErrorText writes with the
  // read's own message, and an answer that is not a list that line
  // without a message — the error keeps its status, 0 for a
  // malformed answer. A 200 with rows or an empty list lands the
  // answer, and from then on the button reads "Refresh transfer
  // orders" — later failures never change it.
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
          state.transfers.error = {
            status: 0,
            message: global.Shared.loadErrorText(TRANSFERS_LOAD_WHAT, null),
          };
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
          message:
            status === 403
              ? TRANSFERS_ADMIN_ERROR
              : global.Shared.loadErrorText(TRANSFERS_LOAD_WHAT, error),
        };
        render();
      }
    );
  }

  /* ------------------------------ the section ------------------------- */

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
      if (transfers.error.status !== 403) {
        html +=
          '<button type="button" class="btn btn-secondary rl-transfers-retry" ' +
          'data-testid="releases-transfers-retry">Retry</button>';
      }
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

  /* ------------------------------ events ------------------------------- */

  // The section's own click on the host's root element: the
  // section's button — the view's branch, unchanged — and the
  // failed read's Retry, which sends the read again.
  function onRootClick(event) {
    if (event.target.closest ? event.target.closest('[data-testid="releases-transfers-show"]') : null) {
      loadTransfers();
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-transfers-retry"]') : null) {
      loadTransfers();
      return;
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render, pick and datePart to module variables
  // of the same names — the moved code calls the names it did in
  // the view — and add the module's own click listener to the
  // host's root element.
  function attach(host) {
    render = host.render;
    pick = host.pick;
    datePart = host.datePart;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's part of the view's reset: the sequence moves on
  // by one, and the section's answer, pending flag and error go
  // back to null, false and null. It does not render.
  function reset() {
    transfersSeq += 1;
    state.transfers.rows = null;
    state.transfers.loading = false;
    state.transfers.error = null;
  }

  // The view looks the panel up on window.ReleasesPanels under its
  // name, "transfers"; a panel already registered there is kept.
  global.ReleasesPanels = global.ReleasesPanels || {};
  if (!global.ReleasesPanels.transfers) {
    global.ReleasesPanels.transfers = {
      attach: attach,
      render: transfersHtml,
      reset: reset,
    };
  }
})(window);
