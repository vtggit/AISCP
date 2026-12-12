// AIERP planner screen — the S&OP review view's "Sign-offs"
// panel: a section of the S&OP review screen (#/sop, app/js/sop.js)
// in a module of its own, loaded right before the view. It
// registers itself on window.SopPanels under its name, "history",
// as an object with four functions: attach(host), which binds the
// host's render, displayValue, forecastHtml, tableHtml and
// signoffDateText to module variables of the same names and adds
// the module's own click listener to the host's root element;
// render(), which returns the section's HTML; reset(), which moves
// the section's two sequences on by one and blanks its state,
// without rendering; and signedOff(), which, when a list answer is
// on screen, refetches the list so a sign-off just recorded
// appears. At boot, right after the view adds its three listeners
// and before its first render, the view attaches the panel with
// one host object holding the view's rootEl, render,
// chosenMonths, wholeNumber, wholeDollars, deltaDollars, isUsable,
// displayValue, forecastHtml, tableHtml and signoffDateText; after
// a sign-off succeeds, the view calls signedOff() on each attached
// panel that has one, through its signedOffPanels(). The view puts
// the panel's section last of the panels' sections, below the
// links, and on sign-out it calls the panel's reset() before it
// renders. The view's header names the section: "Below the links,
// the Sign-offs section is the history panel's section
// (app/js/sop-history.js; see "Panels" at the end of this
// header)."
//
// Below the links, the Sign-offs section
// ([data-testid="sop-history"]), headed "Sign-offs", is visible to
// every signed-in user, whether or not the review has loaded. Its
// "Show sign-offs" / "Refresh sign-offs" button
// ([data-testid="sop-history-show"]) is the only trigger of
// GET /api/sop/signoffs?limit=50 through app/js/api.js — opening
// the view sends no such request — and after an answer has landed
// the button reads "Refresh sign-offs". A sign-off recorded on the
// screen while a list answer is showing refetches the list once, so
// the new row appears. The list
// ([data-testid="sop-history-table"]) has one row per answer row in
// the answer's order: Month, Signed by (actor_name, else actor),
// Date (the date of created_at), Note (an em dash when null) and a
// "View figures" button ([data-testid="sop-history-view"]); an
// empty answer reads "No sign-offs yet.", and a failed list fetch
// read shows, in [data-testid="sop-history-error"], the
// "Couldn't load the sign-offs" line — Shared.loadErrorText's, with
// the failure's message after the colon and a full stop at the
// end — and, right after it, a Retry button
// ([data-testid="sop-history-retry"]) that reads the list again; an
// answer that is not a list shows the same line without a message,
// and the review above stays unchanged.
//
// "View figures" sends GET /api/sop/signoffs/{id} once and shows
// the frozen figures ([data-testid="sop-history-figures"]) headed
// "Figures as signed on <the date of created_at> by <the signer>",
// holding the same forecast sentence and the same month table the
// review shows — the row's stored figures fed to the same
// rendering code, so the two cannot drift apart. "Close"
// ([data-testid="sop-history-close"]) hides it; choosing another
// row replaces it, a request-sequence guard renders only the
// newest choice, and a failure shows, inside the block, the
// "Couldn't load these figures" line — Shared.loadErrorText's, with
// the failure's message after the colon and a full stop at the
// end — and, right after it inside the block, a Retry button
// ([data-testid="sop-history-figures-retry"]) that reads the row's
// figures again; an answer without a figures object shows the same
// line without a message. The block is read-only (no sign-off
// control), never changes the review above, its status line or the
// chosen horizon, and a review refresh never changes it; a stored
// figure missing a field the renderer reads shows an em dash,
// because a stored row is never rewritten when the review's shape
// grows later. The list, its error, the chosen row and its answer
// live in module state and survive a re-render; sign-out clears
// them, and an answer arriving after sign-out is discarded.
(function (global) {
  'use strict';

  // The list's and the frozen figures' path, through app/js/api.js;
  // the view keeps its own copy of the same path for the sign-off's
  // POST.
  var SIGNOFF_PATH = '/api/sop/signoffs';

  var EM_DASH = '\u2014';

  var HISTORY_HEADING = 'Sign-offs';
  var HISTORY_SHOW = 'Show sign-offs';
  var HISTORY_REFRESH = 'Refresh sign-offs';
  var HISTORY_EMPTY = 'No sign-offs yet.';
  // The thing each failed read names in its line: Shared.loadErrorText
  // writes the line, the failure's message (or nothing) after the
  // colon, and the full stop at the end.
  var HISTORY_LOAD_WHAT = 'the sign-offs';
  var FIGURES_LOAD_WHAT = 'these figures';

  // The section's own state: the newest sign-offs list answer, the
  // newest failed list load, whether a list answer has landed at
  // least once, the row whose frozen figures are shown, the newest
  // successful figures answer of the pick and the newest failed
  // figures load of the pick. Sign-out blanks it.
  var state = {
    historyRows: null, // the newest successful sign-offs list answer
    historyError: null, // the newest failed sign-offs list load
    historyLoaded: false, // a list answer has landed at least once
    historyPick: null, // the row whose frozen figures are shown
    historyFigures: null, // the newest successful figures answer of the pick
    historyFigError: null, // the newest failed figures load of the pick
  };

  // The sign-offs list's own sequence: sign-out advances it, so a
  // list answer arriving after sign-out is discarded.
  var historySeq = 0;

  // The frozen-figures request's own sequence: sign-out and Close
  // advance it, so a figures answer arriving after either is
  // discarded.
  var figuresSeq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;
  var asNumber = window.Shared.asNumber;
  var nonEmptyString = window.Shared.nonEmptyString;

  // The host's render, displayValue, forecastHtml, tableHtml and
  // signoffDateText, bound by attach before the panel is called:
  // the moved code calls the names it did in the view.
  var render = null;
  var displayValue = null;
  var forecastHtml = null;
  var tableHtml = null;
  var signoffDateText = null;

  /* ------------------------- the stored sign-offs ---------------------- */

  // The stored sign-offs, fetched on demand only: the Show/Refresh
  // button and the failed load's Retry button are the triggers,
  // through app/js/api.js, with the screen's fixed limit of 50 rows.
  // The newest answer renders, a failed load shows its line and its
  // Retry in place of the list with the review above untouched, and
  // the previous answer stays in module state — cleared only by
  // sign-out.
  function loadSignoffs() {
    historySeq += 1;
    var mySeq = historySeq;
    state.historyError = null;
    render();
    global.Api.get(SIGNOFF_PATH + '?limit=50').then(
      function (payload) {
        if (mySeq !== historySeq) {
          return; // signed out in the meantime: the answer is discarded
        }
        if (Array.isArray(payload)) {
          state.historyRows = payload;
          state.historyLoaded = true;
        } else {
          // An answer that is not a list: the line without a message.
          state.historyError = global.Shared.loadErrorText(HISTORY_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (mySeq !== historySeq) {
          return;
        }
        // Whatever the status: the line carries the failure's message.
        state.historyError = global.Shared.loadErrorText(HISTORY_LOAD_WHAT, error);
        render();
      }
    );
  }

  // One row's frozen figures: GET /api/sop/signoffs/{id} once per
  // click of the row's View figures button or the failed load's Retry
  // button. The block opens with its heading (the row's signer and
  // the date of created_at) while the answer is out; the stored
  // figures then render through the same forecast and month-table
  // code as the review, so the two cannot drift apart. Choosing
  // another row replaces the block, and only the newest answer of
  // the newest choice renders; a failure shows its line and its
  // Retry inside the block.
  function viewFigures(row) {
    if (!row || typeof row !== 'object') {
      return;
    }
    state.historyPick = row;
    state.historyFigures = null;
    state.historyFigError = null;
    figuresSeq += 1;
    var mySeq = figuresSeq;
    render(); // the block stands with its heading while the fetch is out
    global.Api.get(SIGNOFF_PATH + '/' + encodeURIComponent(String(row.id))).then(
      function (payload) {
        if (mySeq !== figuresSeq) {
          return; // closed, replaced or signed out: the answer is stale
        }
        var figures =
          payload && typeof payload === 'object' &&
          payload.figures && typeof payload.figures === 'object'
            ? payload.figures
            : null;
        if (figures) {
          state.historyFigures = figures;
        } else {
          // An answer without a figures object: the line without a
          // message.
          state.historyFigError = global.Shared.loadErrorText(FIGURES_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (mySeq !== figuresSeq) {
          return;
        }
        // Whatever the status: the line carries the failure's message.
        state.historyFigError = global.Shared.loadErrorText(FIGURES_LOAD_WHAT, error);
        render();
      }
    );
  }

  // Close hides the block and discards any figures answer still out.
  function closeFigures() {
    figuresSeq += 1;
    state.historyPick = null;
    state.historyFigures = null;
    state.historyFigError = null;
    render();
  }

  /* ------------------------------ rendering ---------------------------- */

  // The Sign-offs section: below the links, for every signed-in
  // user, whether or not the review has loaded. The Show/Refresh
  // button is the only trigger of the list fetch; the list, its
  // error, the chosen row and its answer come from module state, so
  // a re-render keeps them.
  function historyHtml() {
    var label = state.historyLoaded ? HISTORY_REFRESH : HISTORY_SHOW;
    var error = state.historyError
      ? '<p class="sop-history-error" role="alert" data-testid="sop-history-error">' +
        esc(state.historyError) + '</p>' +
        '<button type="button" class="btn btn-secondary sop-history-retry" data-testid="sop-history-retry">Retry</button>'
      : '';
    var list = '';
    if (!state.historyError && state.historyRows) {
      if (state.historyRows.length === 0) {
        list =
          '<p class="sop-history-empty" data-testid="sop-history-empty">' +
          esc(HISTORY_EMPTY) + '</p>';
      } else {
        list = historyTableHtml(state.historyRows);
      }
    }
    return (
      '<section class="sop-card sop-history" data-testid="sop-history" aria-label="' +
      esc(HISTORY_HEADING) + '">' +
      '<div class="sop-history-head">' +
      '<h2 class="sop-card-title">' + esc(HISTORY_HEADING) + '</h2>' +
      '<button type="button" class="btn btn-secondary sop-history-show" data-testid="sop-history-show">' +
      esc(label) + '</button>' +
      '</div>' +
      error + list + historyFiguresHtml() +
      '</section>'
    );
  }

  // One row per answer row, in the answer's order: Month, Signed by
  // (actor_name, else actor), Date (the date of created_at), Note
  // (an em dash when null) and the View figures button, which names
  // its row by its index in the answer. A malformed row renders
  // nothing and nothing throws.
  function historyTableHtml(rows) {
    var trs = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue;
      }
      var who = nonEmptyString(row.actor_name) || nonEmptyString(row.actor) || EM_DASH;
      trs.push(
        '<tr>' +
        '<td class="sop-history-cell">' + esc(displayValue(row.month) || EM_DASH) + '</td>' +
        '<td class="sop-history-cell">' + esc(who) + '</td>' +
        '<td class="sop-history-cell">' + esc(signoffDateText(row.created_at)) + '</td>' +
        '<td class="sop-history-cell sop-history-note">' +
        esc(nonEmptyString(row.note) || EM_DASH) + '</td>' +
        '<td class="sop-history-cell sop-history-action">' +
        '<button type="button" class="btn btn-secondary sop-history-view" data-testid="sop-history-view" data-sop-history-index="' +
        i + '">View figures</button>' +
        '</td>' +
        '</tr>'
      );
    }
    return (
      '<div class="sop-history-region" role="region" aria-label="' +
      esc(HISTORY_HEADING) + ' list">' +
      '<table class="sop-history-table" data-testid="sop-history-table">' +
      '<thead><tr>' +
      '<th scope="col">Month</th>' +
      '<th scope="col">Signed by</th>' +
      '<th scope="col">Date</th>' +
      '<th scope="col">Note</th>' +
      '<th scope="col"></th>' +
      '</tr></thead>' +
      '<tbody>' + trs.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // The frozen figures of the picked row: read-only, with no
  // sign-off control. The heading carries the date of the row's
  // created_at and its signer; the forecast sentence and the month
  // table are the review's own renderers fed the stored figures.
  // While the answer is out the block stands with its heading; a
  // failure shows its line and its Retry inside it.
  function historyFiguresHtml() {
    if (!state.historyPick || typeof state.historyPick !== 'object') {
      return '';
    }
    var row = state.historyPick;
    var who = nonEmptyString(row.actor_name) || nonEmptyString(row.actor) || EM_DASH;
    var heading =
      'Figures as signed on ' + signoffDateText(row.created_at) + ' by ' + who;
    var inner;
    if (state.historyFigError) {
      inner =
        '<p class="sop-history-fig-error" role="alert" data-testid="sop-history-figures-error">' +
        esc(state.historyFigError) + '</p>' +
        '<button type="button" class="btn btn-secondary sop-history-figures-retry" data-testid="sop-history-figures-retry">Retry</button>';
    } else if (state.historyFigures) {
      inner =
        forecastHtml(
          state.historyFigures,
          'sop-history-forecast',
          'sop-history-forecast-overrides'
        ) +
        tableHtml(state.historyFigures, 'sop-history-figures-table');
    } else {
      inner = ''; // the answer is still out
    }
    return (
      '<div class="sop-history-figures" data-testid="sop-history-figures">' +
      '<div class="sop-history-figures-head">' +
      '<h3 class="sop-history-figures-title">' + esc(heading) + '</h3>' +
      '<button type="button" class="btn btn-secondary sop-history-close" data-testid="sop-history-close">Close</button>' +
      '</div>' +
      inner +
      '</div>'
    );
  }

  /* ------------------------------- events ------------------------------ */

  // The section's own click on the host's root element: the
  // Show/Refresh button's branch, the list's Retry button's branch —
  // loadSignoffs() reads the list again — and the figures' Retry
  // button's branch — viewFigures(state.historyPick) reads the
  // figures of the row whose read failed again — the View figures
  // button's branch and the Close button's branch, unchanged, after
  // the guard on the event's target.
  function onRootClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }
    if (target.closest('[data-testid="sop-history-show"]')) {
      loadSignoffs();
      return;
    }
    if (target.closest('[data-testid="sop-history-retry"]')) {
      loadSignoffs();
      return;
    }
    if (target.closest('[data-testid="sop-history-figures-retry"]')) {
      viewFigures(state.historyPick); // the row whose read failed again
      return;
    }
    var viewButton = target.closest('[data-testid="sop-history-view"]');
    if (viewButton) {
      // The button names its row by its index in the answer.
      var index = asNumber(viewButton.getAttribute('data-sop-history-index'));
      var picked =
        isFinite(index) && state.historyRows
          ? state.historyRows[Math.round(index)]
          : null;
      viewFigures(picked);
      return;
    }
    if (target.closest('[data-testid="sop-history-close"]')) {
      closeFigures();
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render, displayValue, forecastHtml,
  // tableHtml and signoffDateText to module variables of the same
  // names, then add the module's own click listener to the host's
  // root element.
  function attach(host) {
    render = host.render;
    displayValue = host.displayValue;
    forecastHtml = host.forecastHtml;
    tableHtml = host.tableHtml;
    signoffDateText = host.signoffDateText;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's part of the view's reset: the two sequences move
  // on by one and the six state fields blank with the values the
  // view's reset used. It does not render.
  function reset() {
    historySeq += 1;
    figuresSeq += 1;
    state.historyRows = null;
    state.historyError = null;
    state.historyLoaded = false;
    state.historyPick = null;
    state.historyFigures = null;
    state.historyFigError = null;
  }

  // The view's sign-off just landed: when a list answer is on
  // screen, refetch the list once so the new row appears.
  function signedOff() {
    if (state.historyRows) {
      loadSignoffs(); // a list answer is on screen: the new row appears
    }
  }

  // The view lists its panels by name and looks this one up as
  // "history". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SopPanels = global.SopPanels || {};
  if (!global.SopPanels.history) {
    global.SopPanels.history = {
      attach: attach,
      render: historyHtml,
      reset: reset,
      signedOff: signedOff,
    };
  }
})(window);
