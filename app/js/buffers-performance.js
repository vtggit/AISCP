// AIERP planner screen — the Buffers view's "Buffer performance
// (last 90 days)" panel: a section of the Buffers view (#/buffers,
// app/js/buffers.js) in a module of its own, loaded right before the
// view. It registers itself on window.BuffersPanels under its name,
// "performance", as an object with four functions: attach(host),
// which binds the host's render, sectionShellHtml, pairText and
// zoneValue to module variables of the same names and adds the
// panel's own click listener to the host's root element; render(),
// which returns the section's HTML; load(), which sends the
// section's read; and reset(), which moves the section's sequence
// on by one and blanks its state, without rendering. At boot, right
// after the view adds its two listeners and before its first
// render, the view attaches the panel with one host object holding
// the view's render, sectionShellHtml, pairText and zoneValue. The
// view calls the panel where it handled the section: its render()
// right after the planned
// adjustments section, where the section rendered; its load() with
// the view's other section reads, right after the adjustments
// panel's three reads; and its reset() where the view blanked the
// section's state, before its render(). The view's header quotes the
// section as: "Buffer performance (last 90 days)", the performance
// panel's section (app/js/buffers-performance.js; see "Panels" at
// the end of this header).
//
// The section ([data-testid="buffers-performance"]) is GET
// /api/ddmrp/performance: one row per buffer (item / site, days
// observed, a stacked bar whose red, yellow, green and over segments
// are proportional to the four percentages, "<n>% stocked out"). It
// is fetched on view activation and on the Refresh button, with the
// view's other section reads, through app/js/api.js, under its own
// request-sequence guard, so a stale answer never renders into a
// newer load; a failed or malformed answer shows the section's line
// — the "Couldn't load the buffer performance" line
// Shared.loadErrorText writes from the failure, with the failure's
// message when there is one — with a Retry button
// ([data-testid="buffers-performance-retry"]) that sends the
// section's read again, and nothing else; an empty answer reads
// "No history yet: buffer status is captured daily.", and the
// section never blocks or replaces the main table. attach(host)
// listens for the Retry's click on the host's rootEl. Sign-out's
// reset moves the sequence on and puts the state back to a fresh
// state; it does not render — the view renders after it resets the
// panel.

(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var isFiniteNumber = window.Shared.isFiniteNumber;

  // Whole units with separators (30 -> "30"); an em dash when the
  // server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  var EM_DASH = '\u2014';

  var PERFORMANCE_PATH = '/api/ddmrp/performance';
  var PERFORMANCE_TITLE = 'Buffer performance (last 90 days)';
  var PERFORMANCE_EMPTY = 'No history yet: buffer status is captured daily.';
  // Shared.loadErrorText writes the line from it.
  var PERFORMANCE_LOAD_WHAT = 'the buffer performance';

  // The request-sequence guard: only the newest fetch renders;
  // anything still out the door after a newer fetch (or after a
  // reset) belongs to the past.
  var performanceSeq = 0;

  function freshState() {
    return {
      performance: null, // the newest successful performance answer
      performanceLoading: false, // a performance fetch is out
      performanceError: null, // the newest failed performance fetch's note
    };
  }

  var state = freshState();

  // The view's names, bound by attach before the panel is called:
  // the moved code calls the names it did, and the section shells
  // and renders through the view's own functions.
  var render = null;
  var sectionShellHtml = null;
  var pairText = null;
  var zoneValue = null;

  function attach(host) {
    render = host.render;
    sectionShellHtml = host.sectionShellHtml;
    pairText = host.pairText;
    zoneValue = host.zoneValue;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's Retry, on the host's rootEl: the section's read
  // sent again, and nothing else.
  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="buffers-performance-retry"]')) {
      loadPerformance();
    }
  }

  /* ------------------------------ helpers ---------------------------- */

  // The performance row's stocked-out share, one decimal
  // (5 -> "5.0% stocked out"), an em dash without.
  function stockedOutText(value) {
    if (typeof value === 'string') {
      value = value === '' ? NaN : Number(value);
    }
    if (!isFiniteNumber(value)) {
      return EM_DASH;
    }
    return value.toFixed(1) + '% stocked out';
  }

  /* ------------------------------ state reads ------------------------ */

  function performanceRows() {
    if (!state.performance || typeof state.performance !== 'object' || Array.isArray(state.performance)) {
      return [];
    }
    return Array.isArray(state.performance.rows) ? state.performance.rows : [];
  }

  /* ------------------------------ loading ---------------------------- */

  function loadPerformance() {
    performanceSeq += 1;
    var mySeq = performanceSeq;
    state.performanceLoading = true;
    state.performanceError = null;
    render();
    global.Api.get(PERFORMANCE_PATH).then(
      function (payload) {
        if (mySeq !== performanceSeq) {
          return;
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          !Array.isArray(payload.rows)
        ) {
          state.performanceError = global.Shared.loadErrorText(PERFORMANCE_LOAD_WHAT, null);
        } else {
          state.performance = payload;
        }
        state.performanceLoading = false;
        render();
      },
      function (failure) {
        if (mySeq !== performanceSeq) {
          return;
        }
        state.performanceError = global.Shared.loadErrorText(PERFORMANCE_LOAD_WHAT, failure);
        state.performanceLoading = false;
        render();
      }
    );
  }

  /* ------------------------------ rendering -------------------------- */

  function performanceSectionHtml() {
    var inner;
    if (state.performanceError) {
      inner =
        '<p class="bf-section-error" role="alert" data-testid="buffers-performance-error">' +
        '<span class="bf-section-msg">' +
        esc(state.performanceError) +
        '</span> ' +
        '<button type="button" class="btn btn-secondary" data-testid="buffers-performance-retry">Retry</button>' +
        '</p>';
    } else if (state.performance) {
      inner =
        performanceRows().length === 0
          ? '<p class="bf-section-empty" data-testid="buffers-performance-empty">' +
            esc(PERFORMANCE_EMPTY) +
            '</p>'
          : performanceTableHtml();
    } else {
      inner = '';
    }
    return sectionShellHtml('buffers-performance', PERFORMANCE_TITLE, inner);
  }

  function performanceTableHtml() {
    var rows = performanceRows();
    var body = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      body.push(performanceRowHtml(row));
    }
    return (
      '<table class="bf-perf-table">' +
      '<thead><tr>' +
      '<th scope="col">Item and Site</th>' +
      '<th scope="col" class="bf-th-num">Days observed</th>' +
      '<th scope="col">Time in zone</th>' +
      '<th scope="col" class="bf-th-num">Stocked out</th>' +
      '</tr></thead>' +
      '<tbody>' +
      body.join('') +
      '</tbody>' +
      '</table>'
    );
  }

  function performanceRowHtml(row) {
    return (
      '<tr class="bf-row">' +
      '<td class="bf-cell-item">' +
      '<span class="bf-pair">' +
      esc(pairText(row.item_code, row.site_code)) +
      '</span>' +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(wholeNumber(row.days_observed)) +
      '</td>' +
      '<td class="bf-cell-zones">' +
      perfBarHtml(row) +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(stockedOutText(row.stocked_out_pct)) +
      '</td>' +
      '</tr>'
    );
  }

  // The stacked bar: red, yellow, green and over segments whose
  // flex-grow carries the four percentages, so the segment widths
  // keep their ratio; the "over" fill is the neutral token (excess
  // stock, not a shortage risk).
  function perfBarHtml(row) {
    return (
      '<div class="bf-perf-barwrap">' +
      '<div class="bf-perf-bar" data-testid="buffers-perf-bar">' +
      perfSegHtml('red', row.red_pct) +
      perfSegHtml('yellow', row.yellow_pct) +
      perfSegHtml('green', row.green_pct) +
      perfSegHtml('over', row.over_pct) +
      '</div>' +
      '</div>'
    );
  }

  function perfSegHtml(zone, pct) {
    return (
      '<div class="bf-perf-seg bf-perf-seg--' +
      zone +
      '" style="flex-grow: ' +
      zoneValue(pct) +
      ';"></div>'
    );
  }

  /* ------------------------------ reset ------------------------------ */

  function reset() {
    performanceSeq += 1; // any answer out the door belongs to a past session
    state = freshState();
  }

  // The view lists its panels by name and looks this one up as
  // "performance". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.BuffersPanels = global.BuffersPanels || {};
  if (!global.BuffersPanels.performance) {
    global.BuffersPanels.performance = {
      attach: attach,
      render: performanceSectionHtml,
      load: loadPerformance,
      reset: reset,
    };
  }
})(window)
