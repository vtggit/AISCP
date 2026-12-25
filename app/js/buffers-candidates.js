// AIERP planner screen — the Buffers view's "Suggested buffers"
// panel: a section of the Buffers view (#/buffers, app/js/buffers.js)
// in a module of its own, loaded right before the view. It registers
// itself on window.BuffersPanels under its name, "candidates", as an
// object with four functions: attach(host), which binds the host's
// render, sectionShellHtml, pairText, isAdmin, saving and
// designateError to module variables of the same names and adds the
// panel's own click listener to the host's root element; render(),
// which returns the section's HTML; load(), which sends the
// section's read; and reset(), which moves the section's sequence on
// by one and blanks its state, without rendering. At boot, right
// after the view adds its two listeners and before its first render,
// the view attaches the panel with one host object holding the
// view's render, sectionShellHtml, pairText, zoneValue and
// factorText and reloadEverything, its root element as rootEl, and
// isAdmin(), saving() and designateError(), functions that answer
// the view's state.isAdmin, state.saving and state.designateError.
// The view calls the panel where it handled the section: its render()
// right after the unsized list and the admin's Add buffer form,
// where the section rendered; its load() with the view's other panel
// reads, right after the plan and zones read; and its reset() where
// the view blanked the section's state, before its render(). The
// view's header quotes the section as: "Suggested buffers", the
// candidates panel's section (app/js/buffers-candidates.js; see
// "Panels" at the end of this header).
//
// The section ([data-testid="buffers-candidates"]) is GET
// /api/ddmrp/candidates: one row per candidate, in the answer's
// order (item / site, class, annual value in whole dollars, lead
// time "<n> d", the reason); for an admin a "Designate" button
// ([data-testid="buffers-designate"]) per row that the panel draws —
// the view's — and that sends PUT /api/ddmrp/buffers with the pair,
// under the lock the add and remove forms share, after which the
// view refetches everything; a designation's failure shows the
// view's designateError() note directly after the section. It is
// fetched on view activation and on the Refresh button, with the
// view's other panel reads, through app/js/api.js, under its own
// request-sequence guard, so a stale answer never renders into a
// newer load; a failed or malformed answer shows the section's line
// — the "Couldn't load the suggested buffers" line
// Shared.loadErrorText writes from the failure, with the failure's
// message when there is one — with a Retry button
// ([data-testid="buffers-candidates-retry"]) that sends the
// section's read again, and nothing else; an empty answer shows the
// empty note, and the section never blocks or replaces the main
// table. attach(host) listens for the Retry's click on the host's
// rootEl. Sign-out's reset moves the sequence on and blanks the
// state; it does not render — the view renders after it resets the
// panel.

(function (global) {
  'use strict';

  var CANDIDATES_PATH = '/api/ddmrp/candidates';
  var CANDIDATES_TITLE = 'Suggested buffers';
  var CANDIDATES_EMPTY =
    'No suggestions: every A and B item-site with a lead time of a week or more is already buffered, or none qualifies.';
  // Shared.loadErrorText writes the line from it.
  var CANDIDATES_LOAD_WHAT = 'the suggested buffers';

  var EM_DASH = '\u2014';

  var esc = window.Shared.esc;

  var isFiniteNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // Whole units with separators (30 -> "30"); an em dash when the
  // server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // The request-sequence guard: only the newest fetch renders;
  // anything still out the door after a newer fetch (or after a
  // reset) belongs to the past.
  var seq = 0;

  var candidates = null; // the newest successful answer
  var error = null; // the newest failed read's note

  // The view's names, bound by attach before the panel is called:
  // the moved code calls the names it did, and the section shells
  // and renders through the view's own functions.
  var render = null;
  var sectionShellHtml = null;
  var pairText = null;
  var isAdmin = null;
  var saving = null;
  var designateError = null;

  function attach(host) {
    render = host.render;
    sectionShellHtml = host.sectionShellHtml;
    pairText = host.pairText;
    isAdmin = host.isAdmin;
    saving = host.saving;
    designateError = host.designateError;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's Retry, on the host's rootEl: the section's read
  // sent again, and nothing else.
  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="buffers-candidates-retry"]')) {
      load();
    }
  }

  /* ------------------------------ state reads ------------------------ */

  function candidateRows() {
    if (!candidates || typeof candidates !== 'object' || Array.isArray(candidates)) {
      return [];
    }
    return Array.isArray(candidates.rows) ? candidates.rows : [];
  }

  /* ------------------------------ loading ---------------------------- */

  // The candidates' read: one GET under its own request-sequence
  // guard, so a stale answer never renders into a newer load; a
  // failed or malformed answer leaves the section's line — the
  // "Couldn't load the suggested buffers" line
  // Shared.loadErrorText writes from the failure — with the Retry
  // that sends this read again.
  function load() {
    seq += 1;
    var mySeq = seq;
    error = null;
    render();
    global.Api.get(CANDIDATES_PATH).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch is out: this answer is stale
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          !Array.isArray(payload.rows)
        ) {
          error = global.Shared.loadErrorText(CANDIDATES_LOAD_WHAT, null);
        } else {
          candidates = payload;
        }
        render();
      },
      function (failure) {
        if (mySeq !== seq) {
          return;
        }
        error = global.Shared.loadErrorText(CANDIDATES_LOAD_WHAT, failure);
        render();
      }
    );
  }

  /* ------------------------------ rendering -------------------------- */

  function renderSection() {
    var inner;
    if (error) {
      inner =
        '<p class="bf-section-error" role="alert" data-testid="buffers-candidates-error">' +
        '<span class="bf-section-msg">' +
        esc(error) +
        '</span> ' +
        '<button type="button" class="btn btn-secondary" data-testid="buffers-candidates-retry">Retry</button>' +
        '</p>';
    } else if (candidates) {
      inner =
        candidateRows().length === 0
          ? '<p class="bf-section-empty" data-testid="buffers-candidates-empty">' +
            esc(CANDIDATES_EMPTY) +
            '</p>'
          : candidatesTableHtml();
    } else {
      inner = '';
    }
    return (
      sectionShellHtml('buffers-candidates', CANDIDATES_TITLE, inner) +
      (designateError()
        ? '<p class="bf-section-error" role="alert" data-testid="buffers-designate-error">' +
          esc(designateError()) +
          '</p>'
        : '')
    );
  }

  function candidatesTableHtml() {
    var rows = candidateRows();
    var body = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      body.push(candidateRowHtml(row));
    }
    return (
      '<table class="bf-cand-table">' +
      '<thead><tr>' +
      '<th scope="col">Item and Site</th>' +
      '<th scope="col">Class</th>' +
      '<th scope="col" class="bf-th-num">Annual value</th>' +
      '<th scope="col" class="bf-th-num">Lead time</th>' +
      '<th scope="col">Reason</th>' +
      (isAdmin() ? '<th scope="col"></th>' : '') +
      '</tr></thead>' +
      '<tbody>' +
      body.join('') +
      '</tbody>' +
      '</table>'
    );
  }

  function candidateRowHtml(row) {
    var dlt = row.dlt_days;
    if (typeof dlt === 'string') {
      dlt = dlt === '' ? NaN : Number(dlt);
    }
    var leadTime = isFiniteNumber(dlt) ? String(Math.round(dlt)) + ' d' : EM_DASH;
    return (
      '<tr class="bf-row" data-row="' +
      esc(
        'candidate ' +
          (row.item_code === null || row.item_code === undefined ? '' : String(row.item_code)) +
          ' ' +
          (row.site_code === null || row.site_code === undefined ? '' : String(row.site_code))
      ) +
      '">' +
      '<td class="bf-cell-item">' +
      '<span class="bf-pair">' +
      esc(pairText(row.item_code, row.site_code)) +
      '</span>' +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(nonEmptyString(row.abc_class) || EM_DASH) +
      '</td>' +
      '<td class="bf-cell-num bf-cand-fig">' +
      esc('$' + wholeNumber(row.annual_value)) +
      '</td>' +
      '<td class="bf-cell-num bf-cand-fig">' +
      esc(leadTime) +
      '</td>' +
      '<td class="bf-cell-reason">' +
      esc(nonEmptyString(row.reason) || EM_DASH) +
      '</td>' +
      (isAdmin()
        ? '<td>' +
          '<button type="button" class="bf-designate" data-testid="buffers-designate" ' +
          'data-item="' +
          esc(row.item_code) +
          '" data-site="' +
          esc(row.site_code) +
          '"' +
          (saving() ? ' disabled' : '') +
          '>Designate</button>' +
          '</td>'
        : '') +
      '</tr>'
    );
  }

  /* ------------------------------ reset ------------------------------ */

  function reset() {
    seq += 1; // any answer out the door belongs to a past session
    candidates = null;
    error = null;
  }

  // The view lists its panels by name and looks this one up as
  // "candidates". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.BuffersPanels = global.BuffersPanels || {};
  if (!global.BuffersPanels.candidates) {
    global.BuffersPanels.candidates = {
      attach: attach,
      render: renderSection,
      load: load,
      reset: reset,
    };
  }
})(window);
