// AIERP planner screen — the S&OP review view's "Demand signals"
// panel: a section of the S&OP review screen (#/sop, app/js/sop.js)
// in a module of its own, loaded right before the view. It
// registers itself on window.SopPanels under its name, "signals",
// as an object with three functions: attach(host), which binds the
// host's render, wholeNumber and displayValue to module variables
// of the same names and adds the module's own click listener to the
// host's root element; render(), which returns the section's HTML;
// and reset(), which moves the section's sequence on by one and
// blanks its state, without rendering. At boot, right after the
// view adds its three listeners and before its first render, the
// view attaches the panel with one host object holding the view's
// rootEl, render, wholeNumber and displayValue. The view puts the
// panel's section where the section stood, directly above the
// Scenarios section, and on sign-out it calls the panel's reset()
// before it renders. The view's header names the section: "Directly
// above the Scenarios section, the Demand signals section is the
// signals panel's section (app/js/sop-signals.js; see "Panels" at
// the end of this header)."
//
// Directly above the Scenarios section, the Demand signals
// section ([data-testid="sop-signals"]), headed "Demand signals",
// is visible to every signed-in user, whether or not the review has
// loaded. Its "Show demand signals" / "Refresh demand signals"
// button ([data-testid="sop-signals-show"]) is the only trigger of
// GET /api/demand-signals?limit=200 through app/js/api.js — opening
// the view sends no such request, and once an answer has landed the
// button reads "Refresh demand signals". While a request is out the
// button is disabled, so a double click sends one request, and a
// request-sequence guard renders only the newest answer. The table
// ([data-testid="sop-signals-table"]) has one row per signal,
// sorted by start_date ascending and then by id, with the columns
// "Item" (linking #/demand), "Site", "Kind" ("Promotion", "Deal" or
// "Event"), "From" and "To" (the API's start_date and end_date as
// raw ISO date strings, without locale formatting), "Units" (with
// thousands separators), "Reason" and "Added by". An empty answer
// reads "No demand signals.", and when the answer has 200 rows
// [data-testid="sop-signals-more"] reads "Showing the first 200
// demand signals." A failed read — whatever its status — or an
// answer that is not a list, shows the "Couldn't load the demand
// signals" line Shared.loadErrorText writes, with the read's own
// message when there is one, in [data-testid="sop-signals-error"]
// with a Retry button ([data-testid="sop-signals-retry"]) right
// after the line that sends the signals again, and leaves the rest
// of the screen unchanged. The section is read-only: it adds
// and withdraws nothing, those controls stay on the Demand screen.
// The answer, the error and the pending flag live in module state
// and survive a re-render; sign-out clears them, and an answer
// arriving after sign-out is discarded. Every API value is escaped
// or set as text, the colours come only from tokens.css, the table
// scrolls inside its own region, and at 390x844 the page does not
// scroll sideways.
(function (global) {
  'use strict';

  var SIGNALS_PATH = '/api/demand-signals';

  var EM_DASH = '\u2014';

  var SIGNALS_TITLE = 'Demand signals';
  var SIGNALS_LIMIT = 200;
  var SIGNALS_SHOW = 'Show demand signals';
  var SIGNALS_REFRESH = 'Refresh demand signals';
  var SIGNALS_EMPTY = 'No demand signals.';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var SIGNALS_LOAD_WHAT = 'the demand signals';
  var SIGNALS_MORE = 'Showing the first ' + SIGNALS_LIMIT + ' demand signals.';
  var SIGNAL_KINDS = { promotion: 'Promotion', deal: 'Deal', event: 'Event' };

  // The section's own state: the newest answer, the newest failed
  // load, whether an answer has landed at least once and whether a
  // request is out. Sign-out blanks it.
  var state = {
    signalsRows: null, // the newest successful demand-signals answer
    signalsError: null, // the newest failed demand-signals load
    signalsLoaded: false, // an answer has landed at least once
    signalsPending: false, // a demand-signals request is out
  };

  // The demand-signals list's own sequence: sign-out advances it,
  // so a list answer arriving after sign-out is discarded.
  var signalsSeq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;
  var asNumber = window.Shared.asNumber;
  var nonEmptyString = window.Shared.nonEmptyString;

  // The host's render, wholeNumber and displayValue, bound by
  // attach before the panel is called: the moved code calls the
  // names it did in the view.
  var render = null;
  var wholeNumber = null;
  var displayValue = null;

  /* ------------------------- the demand signals ---------------------- */

  // The demand signals, fetched on demand only: the Show/Refresh
  // button is the sole trigger, through app/js/api.js, with the
  // screen's fixed limit of 200 rows — opening the view sends no
  // request. The pending flag (the button's disabled state) makes a
  // double click send one request, a request-sequence guard renders
  // only the newest answer, and an answer arriving after sign-out is
  // discarded. A failed load shows its error with the rest of the
  // screen unchanged. The section is read-only: it adds and
  // withdraws nothing, those controls stay on the Demand screen.
  function loadSignals() {
    if (state.signalsPending) {
      return; // a request is already out the door: one at a time
    }
    signalsSeq += 1;
    var mySeq = signalsSeq;
    state.signalsPending = true;
    state.signalsError = null;
    render();
    global.Api.get(SIGNALS_PATH + '?limit=' + SIGNALS_LIMIT).then(
      function (payload) {
        if (mySeq !== signalsSeq) {
          return; // signed out in the meantime: the answer is discarded
        }
        state.signalsPending = false;
        if (Array.isArray(payload)) {
          state.signalsRows = payload;
          state.signalsLoaded = true;
        } else {
          state.signalsError = global.Shared.loadErrorText(SIGNALS_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (mySeq !== signalsSeq) {
          return;
        }
        state.signalsPending = false;
        state.signalsError = global.Shared.loadErrorText(SIGNALS_LOAD_WHAT, error);
        render();
      }
    );
  }

  // The rows in display order: start_date ascending, then id. A
  // usable ISO date string always sorts before a missing one, a
  // missing id sorts after any id; the answer's own array is never
  // mutated.
  function sortSignals(rows) {
    var sorted = rows.slice();
    sorted.sort(function (a, b) {
      var left = a && typeof a === 'object' ? a : {};
      var right = b && typeof b === 'object' ? b : {};
      var leftHasDate = typeof left.start_date === 'string' && left.start_date !== '';
      var rightHasDate = typeof right.start_date === 'string' && right.start_date !== '';
      if (leftHasDate && rightHasDate) {
        if (left.start_date !== right.start_date) {
          return left.start_date < right.start_date ? -1 : 1;
        }
      } else if (leftHasDate !== rightHasDate) {
        return leftHasDate ? -1 : 1;
      }
      var leftId = asNumber(left.id);
      var rightId = asNumber(right.id);
      if (!isFinite(leftId) && !isFinite(rightId)) {
        return 0;
      }
      if (!isFinite(leftId)) {
        return 1;
      }
      if (!isFinite(rightId)) {
        return -1;
      }
      return leftId - rightId;
    });
    return sorted;
  }

  // "promotion" -> "Promotion" (the table's Kind column); an unknown
  // kind is capitalised, an empty one reads an em dash — never raw
  // markup.
  function signalKindLabel(value) {
    var key = String(value == null ? '' : value).toLowerCase();
    if (SIGNAL_KINDS[key]) {
      return SIGNAL_KINDS[key];
    }
    var text = String(value == null ? '' : value).trim();
    if (!text) {
      return EM_DASH;
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* ------------------------------ rendering ---------------------------- */

  // The Demand signals section: directly above the Scenarios
  // section, for every signed-in user, whether or not the review has
  // loaded. The button's label stands for the module state (an
  // answer that has landed reads "Refresh demand signals"), the
  // pending flag disables it, and the answer, the error and the
  // label survive a re-render. The section holds no add or withdraw
  // control: those stay on the Demand screen.
  function signalsHtml() {
    var label = state.signalsLoaded ? SIGNALS_REFRESH : SIGNALS_SHOW;
    var disabled = state.signalsPending ? ' disabled' : '';
    var error = state.signalsError
      ? '<p class="sop-signals-error" role="alert" data-testid="sop-signals-error">' +
        esc(state.signalsError) + '</p>' +
        '<button type="button" class="btn btn-secondary sop-signals-retry" data-testid="sop-signals-retry">Retry</button>'
      : '';
    var content;
    if (!state.signalsRows) {
      content = '';
    } else if (state.signalsRows.length === 0) {
      content =
        '<p class="sop-signals-empty" data-testid="sop-signals-empty">' +
        esc(SIGNALS_EMPTY) + '</p>';
    } else {
      content = signalsTableHtml(state.signalsRows);
    }
    return (
      '<section class="sop-card sop-signals" data-testid="sop-signals" aria-label="' +
      esc(SIGNALS_TITLE) + '">' +
      '<div class="sop-signals-head">' +
      '<h2 class="sop-card-title">' + esc(SIGNALS_TITLE) + '</h2>' +
      '<button type="button" class="btn btn-secondary sop-signals-show" data-testid="sop-signals-show"' +
      disabled + '>' +
      esc(label) + '</button>' +
      '</div>' +
      error + content +
      '</section>'
    );
  }

  // One row per signal, sorted by start_date ascending and then by
  // id: Item (linking #/demand), Site, Kind, From and To (the API's
  // start_date and end_date as raw ISO date strings, without locale
  // formatting), Units with separators, Reason and Added by. Every
  // API value is escaped; a malformed row renders nothing and
  // nothing throws. When the answer has the full limit of rows, the
  // "more" note follows the table.
  function signalsTableHtml(rows) {
    var sorted = sortSignals(rows);
    var trs = [];
    for (var i = 0; i < sorted.length; i++) {
      var row = sorted[i];
      if (!row || typeof row !== 'object') {
        continue;
      }
      var item = displayValue(row.item_code) || EM_DASH;
      trs.push(
        '<tr>' +
        '<td class="sop-signals-item">' +
        '<a class="sop-signals-link" href="#/demand">' + esc(item) + '</a>' +
        '</td>' +
        '<td class="sop-signals-code">' +
        esc(displayValue(row.site_code) || EM_DASH) +
        '</td>' +
        '<td class="sop-signals-kind">' + esc(signalKindLabel(row.kind)) + '</td>' +
        '<td class="sop-signals-date">' +
        esc(row.start_date == null ? EM_DASH : String(row.start_date)) +
        '</td>' +
        '<td class="sop-signals-date">' +
        esc(row.end_date == null ? EM_DASH : String(row.end_date)) +
        '</td>' +
        '<td class="sop-signals-units">' + esc(wholeNumber(row.quantity)) + '</td>' +
        '<td class="sop-signals-reason">' +
        esc(nonEmptyString(row.reason) || EM_DASH) +
        '</td>' +
        '<td class="sop-signals-by">' +
        esc(nonEmptyString(row.created_by_name) || EM_DASH) +
        '</td>' +
        '</tr>'
      );
    }
    var more =
      sorted.length >= SIGNALS_LIMIT
        ? '<p class="sop-signals-more" data-testid="sop-signals-more">' +
          esc(SIGNALS_MORE) + '</p>'
        : '';
    return (
      '<div class="sop-signals-region" role="region" aria-label="' +
      esc(SIGNALS_TITLE) + '">' +
      '<table class="sop-signals-table" data-testid="sop-signals-table">' +
      '<thead><tr>' +
      '<th scope="col">Item</th>' +
      '<th scope="col">Site</th>' +
      '<th scope="col">Kind</th>' +
      '<th scope="col">From</th>' +
      '<th scope="col">To</th>' +
      '<th class="sop-th-num" scope="col">Units</th>' +
      '<th scope="col">Reason</th>' +
      '<th scope="col">Added by</th>' +
      '</tr></thead>' +
      '<tbody>' + trs.join('') + '</tbody>' +
      '</table>' +
      '</div>' +
      more
    );
  }

  /* ------------------------------- events ------------------------------ */

  // The section's own click on the host's root element, after the
  // guard on the event's target: the Show/Refresh button's branch,
  // unchanged, then the Retry button's branch, which re-sends the
  // signals after a failed read.
  function onRootClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }
    if (target.closest('[data-testid="sop-signals-show"]')) {
      loadSignals();
      return;
    }
    if (target.closest('[data-testid="sop-signals-retry"]')) {
      // The Retry: the failed signals, sent again.
      loadSignals();
      return;
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render, wholeNumber and displayValue to module
  // variables of the same names, then add the module's own click
  // listener to the host's root element.
  function attach(host) {
    render = host.render;
    wholeNumber = host.wholeNumber;
    displayValue = host.displayValue;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's part of the view's reset: the sequence moves on
  // by one and the four state fields blank with the values the
  // view's reset used. It does not render.
  function reset() {
    signalsSeq += 1;
    state.signalsRows = null;
    state.signalsError = null;
    state.signalsLoaded = false;
    state.signalsPending = false;
  }

  // The view lists its panels by name and looks this one up as
  // "signals". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SopPanels = global.SopPanels || {};
  if (!global.SopPanels.signals) {
    global.SopPanels.signals = {
      attach: attach,
      render: signalsHtml,
      reset: reset,
    };
  }
})(window);
