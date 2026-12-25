// AIERP planner screen — the Suppliers view (#/suppliers).
//
// #/suppliers shows how reliably each supplier delivers by the
// promised date: one row per supplier, in the order GET
// /api/suppliers/performance?window_days=<n> returns them. Above the
// table a window select ([data-testid="suppliers-window"]) offers
// "Last 90 days", "Last 180 days", "Last 365 days" (the default) and
// "Last 730 days"; choosing a window re-fetches with it, and so does
// activating the view; while a fetch is out a skeleton shows, and a
// request-sequence guard renders only the newest answer.
//
// The table ([data-testid="suppliers-table"]) scrolls within its own
// region: Supplier (supplier_name, with vendor_code beneath it in the
// secondary ink token; the vendor code without a name; the supplier
// code as today without either), Receipts, On time (the rate as a
// whole percent with "(<on_time> of <with_promise>)" after it,
// "No promised dates" when the rate is null; below 80% the figure
// gets a leading ▼ marker and the risk colour tokens; when receipts
// are left out of the basis, a note beneath the figure says how many
// and why), Late, Avg
// days late, Max days late (an em dash when null), Avg lead time (d,
// one decimal), P90 lead time (d) and Last receipt. With no suppliers
// an empty note shows ("No receipts in this window."); a failed
// read, whatever its status, shows the "Couldn't load supplier
// performance" line Shared.loadErrorText writes, with the read's
// own message when there is one; a malformed answer — anything but
// an object carrying a suppliers array — shows the line without
// one. Each shows a Retry. Every API value is inserted as text,
// never as markup. Sign-out resets the view to its first-load
// state.
//
// The "Supplier terms" section, below the second sources, is the
// terms panel's section (app/js/suppliers-terms.js; see "Panels"
// below).
//
// Between the performance table and the second sources, the
// "Supplier risk" section is the risk panel's section
// (app/js/suppliers-risk.js; see "Panels" below).
//
// Below the risk section, the "Second sources" section is the
// second-sources panel's section (app/js/suppliers-second.js; see
// "Panels" below).

// The screen's last section, below the supplier terms, is the
// "Order minimums" section: the order minimums panel's section
// (app/js/suppliers-minimums.js; see "Panels" below).
//
// Panels: a panel is a section of the screen in a module of its own.
// It registers itself on window.SuppliersPanels under its name, as
// an object with four functions: attach(host), which binds the
// panel to the view; render(), which returns the section's HTML;
// load(), which starts the section's reads for the load of the
// screen; and reset(), which blanks the section's state without
// rendering. The view lists its panels by name — PANEL_NAMES, today
// ['risk', 'second', 'terms', 'minimums'] — and finds the registered
// ones in that order; a name with no registered panel, or a panel
// without the four functions, is left out, and the rest of the view
// works without it. At boot, right after it adds the root's change
// and click listeners and before its first render, the view attaches
// each registered panel with one host object holding the view's
// rootEl, render, performanceRows and supplierCodeText. The view
// calls the attached panels, in that order, where it handled the
// section: shellHtml puts their sections right after the
// performance body, through panelsHtml(); activate calls
// loadPanels(), which calls each panel's load(), right after the
// performance read; and reset calls resetPanels(), which calls each
// panel's reset(), where it blanked the section's state, before its
// render().

(function (global) {
  'use strict';

  var LIST_PATH = '/api/suppliers/performance';
  var ROOT_ID = 'suppliers-root';
  var VIEW_ID = 'view-suppliers';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line.
  var LOAD_WHAT = 'supplier performance';
  var EMPTY_NOTE = 'No receipts in this window.';
  var NO_PROMISED = 'No promised dates';

  // The on-time rate below this gets the marker and the risk tokens.
  var RISK_RATE = 0.8;

  // The windows the select offers, in display order; 365 (a year) is
  // the default and matches the server's own default.
  var WINDOWS = [
    { days: 90, label: 'Last 90 days' },
    { days: 180, label: 'Last 180 days' },
    { days: 365, label: 'Last 365 days' },
    { days: 730, label: 'Last 730 days' },
  ];
  var DEFAULT_WINDOW_DAYS = 365;

  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the performance table, then the sections below it
  // The screen's panels, by name, in the order the view lists
  // them.
  var PANEL_NAMES = ['risk', 'second', 'terms', 'minimums'];

  var state = {
    data: null, // the newest successful answer: { as_of, window_days, suppliers }
    loading: false, // a fetch is out
    error: null, // the newest failed load: { status, message }
    windowDays: DEFAULT_WINDOW_DAYS,
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0; // the performance fetches

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // A whole figure with separators (5 -> "5"); an em dash when the
  // server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // A figure with exactly one decimal place (4 -> "4.0"); an em dash
  // when the server carries no usable figure.
  function oneDecimal(value) {
    if (typeof value === 'string') {
      value = value === '' ? NaN : Number(value);
    }
    if (!isNumber(value)) {
      return EM_DASH;
    }
    return value.toFixed(1);
  }

  var nonEmptyString = window.Shared.nonEmptyString;

  function suppliersOf(data) {
    return data && Array.isArray(data.suppliers) ? data.suppliers : [];
  }

  // The rows of the current performance answer, an empty list before
  // the first answer — the host's performanceRows for the panels.
  function performanceRows() {
    return suppliersOf(state.data);
  }

  // A well-formed answer: an object (never an array or a bare value)
  // with a suppliers array. Anything else is a failed load.
  function answerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suppliers)
    );
  }

  // The On time cell: the rate as a whole percent with its basis,
  // "No promised dates" when the rate is null. Below the risk rate
  // the figure gets the leading marker and the risk colour tokens.
  function rateFigure(supplier) {
    var rate =
      typeof supplier.on_time_rate === 'number' && isFinite(supplier.on_time_rate)
        ? supplier.on_time_rate
        : null;
    if (rate === null) {
      return { text: NO_PROMISED, risk: false, rated: false };
    }
    var percent = Math.round(rate * 100);
    var basis =
      wholeNumber(supplier.on_time) + ' of ' + wholeNumber(supplier.with_promise);
    return {
      text: percent + '% (' + basis + ')',
      risk: rate < RISK_RATE,
      rated: true,
    };
  }

  // A whole count, or null when the server carries no usable one:
  // a finite whole number, never below zero, by number or by trimmed
  // text. A count that is missing, fractional or negative cannot be
  // added up, so it answers null rather than a rounded figure.
  function countValue(value) {
    var parsed = window.Shared.asNumber(value);
    return isNumber(parsed) && Math.floor(parsed) === parsed && parsed >= 0
      ? parsed
      : null;
  }

  // The note beneath an On time figure, when receipts are left out of
  // its basis: how many were left out, and why — promised on or
  // before the order day (the count the server already carries as
  // default_promise), and the rest, which have no usable promised
  // date, as the residual left after that count. No note when every
  // receipt counts, when the figure already reads "No promised
  // dates", or when the counts do not add up: on time and late that
  // do not make up the receipts with a promise, a default count above
  // the left-out total, or any of the five counts unusable. The
  // residual is never read off a count of receipts with no promised
  // date — the answer carries none, and a promised date with no order
  // date to judge it against counts toward it just as a missing
  // promised date does.
  function excludedNote(supplier, rated) {
    if (!rated) {
      return '';
    }
    var receipts = countValue(supplier.receipts);
    var withPromise = countValue(supplier.with_promise);
    var defaultPromise = countValue(supplier.default_promise);
    var onTime = countValue(supplier.on_time);
    var late = countValue(supplier.late);
    if (
      receipts === null ||
      withPromise === null ||
      defaultPromise === null ||
      onTime === null ||
      late === null ||
      onTime + late !== withPromise
    ) {
      return '';
    }
    var leftOut = receipts - withPromise;
    if (leftOut <= 0 || defaultPromise > leftOut) {
      return '';
    }
    var noUsable = leftOut - defaultPromise;
    var why;
    if (noUsable === 0) {
      why = 'promised on or before the order day';
    } else if (defaultPromise === 0) {
      why = 'no usable promised date';
    } else {
      why =
        wholeNumber(defaultPromise) +
        ' promised on or before the order day, ' +
        wholeNumber(noUsable) +
        ' with no usable promised date';
    }
    return wholeNumber(leftOut) + ' left out: ' + why + '.';
  }

  /* ------------------------------ loading ------------------------------ */

  function load() {
    seq += 1;
    var mySeq = seq;
    state.loading = true;
    state.error = null;
    render();
    global.Api.get(LIST_PATH + '?window_days=' + encodeURIComponent(state.windowDays)).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch is out: this answer is stale
        }
        state.loading = false;
        if (!answerValid(payload)) {
          state.error = { status: 0, message: global.Shared.loadErrorText(LOAD_WHAT, null) };
        } else {
          state.data = payload;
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
    }, state.windowDays);
  }

  function shellHtml() {
    // The body: the skeleton on the first load and while a fetch is
    // out; the error, the empty note or the table once settled.
    var body;
    if (!state.data && !state.error) {
      body = skeletonHtml();
    } else if (state.loading) {
      body = skeletonHtml();
    } else if (state.error) {
      body = errorHtml();
    } else if (suppliersOf(state.data).length === 0) {
      body = emptyHtml();
    } else {
      body = tableHtml();
    }
    // The bar and the sections below the body render once a fetch is
    // out or has settled. The first in-flight load renders the
    // panels' sections beside the skeleton — each with its own short
    // skeleton while its read is out, never the word "Loading"; with
    // nothing out or settled (the pre-sign-in render, the
    // post-sign-out reset) the skeleton stands alone, as before.
    var bar = state.data || state.error ? barHtml() : '';
    var sections =
      state.data || state.error || state.loading ? panelsHtml() : '';
    return (
      '<div class="sp">' +
      bar +
      '<div class="sp-body">' + body + '</div>' +
      sections +
      '</div>'
    );
  }

  function barHtml() {
    var options = WINDOWS.map(function (window) {
      return (
        '<option value="' + window.days + '"' +
        (state.windowDays === window.days ? ' selected' : '') + '>' +
        esc(window.label) +
        '</option>'
      );
    }).join('');
    return (
      '<div class="sp-bar">' +
      '<label class="sp-window-label" for="suppliers-window">Window</label>' +
      '<select class="sp-window" id="suppliers-window" data-testid="suppliers-window"' +
      (state.loading ? ' disabled' : '') + '>' +
      options +
      '</select>' +
      '</div>'
    );
  }

  function skeletonHtml() {
    return (
      '<div class="sp-skel-wrap" data-testid="suppliers-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel sp-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml() {
    return (
      '<div class="sp-error" role="alert" data-testid="suppliers-error">' +
      '<p class="sp-error-msg" data-testid="suppliers-error-msg">' +
        esc(state.error.message) +
      '</p>' +
      '<button type="button" class="btn btn-secondary" data-testid="suppliers-retry">Retry</button>' +
      '</div>'
    );
  }

  function emptyHtml() {
    return (
      '<p class="sp-empty" data-testid="suppliers-empty">' +
      esc(EMPTY_NOTE) +
      '</p>'
    );
  }

  function tableHtml() {
    var suppliers = suppliersOf(state.data);
    var rows = [];
    for (var i = 0; i < suppliers.length; i++) {
      var supplier = suppliers[i];
      if (!supplier || typeof supplier !== 'object') {
        continue; // a malformed row never breaks the table
      }
      rows.push(supplierHtml(supplier));
    }
    return (
      '<div class="sp-table-region">' +
      '<table class="sp-table" data-testid="suppliers-table">' +
      '<thead><tr>' +
      '<th scope="col">Supplier</th>' +
      '<th scope="col" class="sp-th-num">Receipts</th>' +
      '<th scope="col">On time</th>' +
      '<th scope="col" class="sp-th-num">Late</th>' +
      '<th scope="col" class="sp-th-num">Avg days late</th>' +
      '<th scope="col" class="sp-th-num">Max days late</th>' +
      '<th scope="col" class="sp-th-num">Avg lead time (d)</th>' +
      '<th scope="col" class="sp-th-num">P90 lead time (d)</th>' +
      '<th scope="col">Last receipt</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // The supplier cell: the name first, with the vendor code beneath
  // it in the secondary ink token; without a name the vendor code
  // alone; without either the supplier code, as today.
  function supplierIdentityHtml(supplier) {
    var name = nonEmptyString(supplier.supplier_name);
    var vendorCode = nonEmptyString(supplier.vendor_code);
    if (name) {
      var html = '<span class="sp-supplier-name">' + esc(name) + '</span>';
      if (vendorCode) {
        html += '<span class="sp-supplier-code">' + esc(vendorCode) + '</span>';
      }
      return html;
    }
    if (vendorCode) {
      return esc(vendorCode);
    }
    return esc(supplier.supplier_code);
  }

  function supplierHtml(supplier) {
    var rate = rateFigure(supplier);
    var note = excludedNote(supplier, rate.rated);
    return (
      '<tr class="sp-row">' +
      '<td class="sp-cell-supplier">' + supplierIdentityHtml(supplier) + '</td>' +
      '<td class="sp-cell-figure">' + esc(wholeNumber(supplier.receipts)) + '</td>' +
      '<td class="sp-cell-rate">' +
        '<span class="sp-rate' + (rate.risk ? ' sp-rate--risk' : '') + '">' +
        esc((rate.risk ? '\u25bc ' : '') + rate.text) +
        '</span>' +
        (note
          ? '<span class="sp-rate-note" data-testid="suppliers-on-time-note">' +
            esc(note) +
            '</span>'
          : '') +
      '</td>' +
      '<td class="sp-cell-figure">' + esc(wholeNumber(supplier.late)) + '</td>' +
      '<td class="sp-cell-figure">' + esc(oneDecimal(supplier.avg_days_late)) + '</td>' +
      '<td class="sp-cell-figure">' + esc(wholeNumber(supplier.max_days_late)) + '</td>' +
      '<td class="sp-cell-figure">' + esc(oneDecimal(supplier.avg_lead_time_days)) + '</td>' +
      '<td class="sp-cell-figure">' + esc(wholeNumber(supplier.p90_lead_time_days)) + '</td>' +
      '<td class="sp-cell-date">' +
        esc(nonEmptyString(supplier.last_received_on) || EM_DASH) +
      '</td>' +
      '</tr>'
    );
  }

  // The row's supplier code as display text: a non-empty string or a
  // finite number, else null — a numeric code must reach the cell and
  // the row's data-supplier-code, not be dropped.
  function supplierCodeText(value) {
    if (typeof value === 'string') {
      return value === '' ? null : value;
    }
    if (isNumber(value)) {
      return String(value);
    }
    return null;
  }

  /* ------------------------------ panels ------------------------------ */

  // The screen's panels, by name in the view's panel order: a name
  // with no registered panel, or a panel without the four functions
  // attach, render, load and reset, is left out, and the rest of
  // the view works without it.
  function panels() {
    var found = [];
    var registry = global.SuppliersPanels;
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = registry && registry[PANEL_NAMES[i]];
      if (
        panel &&
        typeof panel.attach === 'function' &&
        typeof panel.render === 'function' &&
        typeof panel.load === 'function' &&
        typeof panel.reset === 'function'
      ) {
        found.push(panel);
      }
    }
    return found;
  }

  // The attached panels' sections, in the view's panel order: each
  // panel's render() joined — the screen's sections below the
  // performance body.
  function panelsHtml() {
    var found = panels();
    var html = '';
    for (var i = 0; i < found.length; i++) {
      html += found[i].render();
    }
    return html;
  }

  // Each attached panel's reads for the load of the screen, in the
  // view's panel order.
  function loadPanels() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].load();
    }
  }

  // Each attached panel's reset, in the view's panel order: the
  // panel's state blanks and its sequences move on, so any answer
  // still out the door belongs to a past session.
  function resetPanels() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].reset();
    }
  }

  // At boot, right after the root's change and click listeners and
  // before the first render: attach each registered panel with one
  // host object — the view's rootEl, render, performanceRows and
  // supplierCodeText.
  function attachPanels() {
    var found = panels();
    var host = {
      rootEl: rootEl,
      render: render,
      performanceRows: performanceRows,
      supplierCodeText: supplierCodeText,
    };
    for (var i = 0; i < found.length; i++) {
      found[i].attach(host);
    }
  }

  /* ------------------------------ events ------------------------------- */

  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'suppliers-window') {
      var days = parseInt(target.value, 10);
      if (!isFinite(days) || days <= 0) {
        return;
      }
      state.windowDays = days;
      load();
      return;
    }
  }

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="suppliers-retry"]')) {
      load();
      return;
    }
  }

  /* ------------------------------ lifecycle ---------------------------- */

  function viewActive() {
    var section = document.getElementById(VIEW_ID);
    return section ? section.classList.contains('is-active') : false;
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
    loadPanels(); // the panels' reads ride every load of the screen
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    state.data = null;
    state.loading = false;
    state.error = null;
    state.windowDays = DEFAULT_WINDOW_DAYS;
    resetPanels(); // the panels' state, and their answers still out

    render();
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('click', onRootClick);
    redraw = window.Shared.placeKeeper(rootEl, '.sp-table-region', [
      '.sp',
      '.sp-risk-region',
      '.sp-second-region',
      '.sp-terms-region',
      '.sp-minimums-region',
    ]);
    attachPanels();
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and the suppliers view is the
    // active one, the list loads then — the pre-sign-in activation
    // (the shell shows the hash's view before Auth.bootstrap has
    // completed) could not fetch.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && viewActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && viewActive()) {
      activate();
    }
  })();

  global.Suppliers = {
    activate: activate,
    reset: reset,
  };
})(window);
