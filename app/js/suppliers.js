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
// gets a leading ▼ marker and the risk colour tokens), Late, Avg
// days late, Max days late (an em dash when null), Avg lead time (d,
// one decimal), P90 lead time (d) and Last receipt. With no suppliers
// an empty note shows ("No receipts in this window."); a 422 shows
// the server's detail inline with a Retry; any other failure shows
// "Supplier performance could not be loaded." with a Retry. Every
// API value is inserted as text, never as markup. Sign-out resets
// the view to its first-load state.
//
// Below the table the "Supplier terms" section
// ([data-testid="suppliers-terms"]) offers a select
// ([data-testid="suppliers-terms-supplier"]) — first "Choose a
// supplier" (an empty value), then one option per row of the current
// performance answer that has a non-empty supplier_code, in the
// table's order, each labelled with the supplier name, else the
// vendor code, else the supplier code, valued by the supplier_code —
// and a "Show terms" button ([data-testid="suppliers-terms-show"]).
// The section is not shown while the current answer carries no such
// rows. Only a click with a supplier chosen sends GET
// /api/supplier-terms?supplier_code=<code> (URL-encoded) through
// app/js/api.js; activating the view, changing the window and a
// click with nothing chosen send nothing. The answer renders as a
// table ([data-testid="suppliers-terms-table"]) — one row per terms
// row in the answer's order, columns Item, Minimum, Lot size,
// Maximum, Lead time (d) and Default — with null numbers as em
// dashes, numbers without trailing zeros, "Yes" where is_default is
// true and a caption "<n> items for <the option's text>" (the
// option's text is captured with the answer, so the caption tracks
// the fetched answer, not the select's current choice); the rows
// never carry the performance table's sp-row class. An empty answer
// reads "No ordering terms are stored for this supplier."; a failed
// request shows "Supplier terms could not be loaded." in
// [data-testid="suppliers-terms-error"] and leaves the performance
// table unchanged. The chosen supplier, the answer, the error and a
// pending flag live in module state and survive a re-render (a
// window change); sign-out clears them, and an answer arriving after
// sign-out or after a newer click is discarded.
//
// Between the performance table and the terms the "Supplier risk"
// section ([data-testid="suppliers-risk"]) shows the 730-day risk
// rating: one read of GET /api/supplier-risk per load of the screen
// (the view's activation), beside the performance read, under its own
// request-sequence guard — a late answer from an older load or from
// before sign-out is dropped, sign-out clears it, and a window change
// re-fetches only the performance answer, leaving the section's state
// alone. The table ([data-testid="suppliers-risk-table"]) carries one
// row per supplier in the answer's order
// ([data-testid="suppliers-risk-row"] with data-supplier-code):
// Supplier (supplier_name, else the supplier_code), Risk (a badge
// [data-testid="suppliers-risk-level"] reading High, Medium or Low,
// with the class is-high, is-medium or is-low), Why (the true signs
// joined by a comma and a space — Late deliveries, Variable lead
// times, Only supplier of <N> item(s), the word item when N is 1 — or
// an em dash with no sign), On time (the rate as a whole percent, or
// an em dash when null) and Lead-time variation (lead_time_cv to 2
// places, or an em dash when null). While the read is out a short
// skeleton shows (never the word "Loading"); a failed or malformed
// answer shows "Supplier risk could not be loaded." in
// [data-testid="suppliers-risk-error"], an empty list "No supplier
// has receipts to rate yet." in
// [data-testid="suppliers-risk-empty"] — a failure here leaves the
// performance table and the terms exactly as they are. Every API
// value is inserted as text, never as markup.
//
// A risk row whose supplier carries a non-empty list of sole-source
// item codes (sole_source_item_codes, a list of strings) offers a
// "Show items" button ([data-testid="suppliers-risk-items-toggle"])
// in its Why cell, after the text: pressing it inserts a row
// directly below the row ([data-testid="suppliers-risk-items"])
// whose single cell spans the table and lists the codes in the
// answer's order, joined by a comma and a space, and the button
// reads "Hide items" with aria-expanded "true"; pressing it again
// removes the row and restores the button. Each row toggles on its
// own — opening one leaves every other row exactly as it is,
// even when two rows carry the same supplier code — and the open
// rows live in the risk section's state, keyed by the row's
// position in the answer: a performance re-render keeps them, while
// a new risk answer, a view re-activation and sign-out close them
// all. A supplier whose list
// is empty, missing or not a list of strings shows no button and its
// row is exactly as before, and the toggle sends no request.
// Below the risk section the "Second sources" section
// ([data-testid="suppliers-second"], heading "Second sources") shows
// the other suppliers of the sole-source items: one read of GET
// /api/second-sources per load of the screen, in the same load call
// as the risk read, under its own request-sequence guard — a late
// answer from an older load or from before sign-out is dropped, and
// sign-out clears it. The table
// ([data-testid="suppliers-second-table"]) carries one row per entry
// of the answer's items array, in the answer's order
// ([data-testid="suppliers-second-row"]): Item (the item_code, the
// description beneath it when present), Only supplier (the
// supplier_name, else the supplier_code, then the level as High
// risk, Medium risk or Low risk, Unrated when the level is null),
// Candidates and Stock to hold. Each candidate is one element
// ([data-testid="suppliers-second-candidate"]) reading
// "<name> (<risk>, <basis>)", in the answer's order: the name the
// supplier_name else the supplier_code, the risk Low risk, Medium
// risk or High risk, Unrated when null, the basis "terms, <N> days"
// for a terms candidate whose lead_time_days is a number above 0,
// "terms" for any other terms candidate, "<N> similar items" (the
// word item when it is 1) for a similar candidate; an entry with an
// empty candidates list shows one element
// ([data-testid="suppliers-second-none"]) reading "No other supplier
// found". The hold cell ([data-testid="suppliers-second-hold"])
// reads "Hold <bridge_units>, short <bridge_short_units>" with a
// title of the bridge_arithmetic when bridge_units is a number, an
// em dash otherwise. While the read is out a short skeleton shows
// (never the word "Loading"); a failed or malformed answer shows
// "Second sources could not be loaded." in
// [data-testid="suppliers-second-error"], an empty items array "No
// item relies on a single supplier." in
// [data-testid="suppliers-second-empty"] — a failure here leaves
// the performance table, the risk section and the terms exactly as
// they are. The screen does not coerce numeric strings:
// lead_time_days and bridge_units count as numbers only when they
// are JSON numbers. Every API value is inserted as text, never as
// markup.
//
// While the section shows its table, a summary line
// ([data-testid="suppliers-second-summary"]) stands directly above
// it, reading "<N> items rely on one supplier; <M> are short of
// stock.": N the number of entries, M the number of entries whose
// bridge_short_units is a JSON number above 0 — the word item with
// "relies" when N is 1, "is short" when M is 1. Beside the summary a
// checkbox ([data-testid="suppliers-second-short-only"], label "Only
// items short of stock", unchecked by default) filters the table to
// the short entries, in the answer's order; toggling it re-renders
// from the answer in hand and sends no request. Checked while no
// entry is short, the table is replaced by the note
// [data-testid="suppliers-second-none-short"] reading "No item is
// short of stock." and the summary stays. The filter lives in the
// section's state, so a re-render (a window change) keeps it and the
// filtered table stays correct; a new second-sources answer (either
// settled path), a view re-activation, the screen reset and sign-out
// uncheck it.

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
// ['minimums'] — and finds the registered ones in that order; a name
// with no registered panel, or a panel without the four functions,
// is left out, and the rest of the view works without it. At boot,
// right after it adds the root's change and click listeners and
// before its first render, the view attaches each registered panel
// with one host object holding the view's rootEl and render. The
// view calls the attached panels, in that order, where it handled
// the section: shellHtml puts their sections right after the
// supplier terms' section, where the section rendered, through
// panelsHtml(); activate calls loadPanels(), which calls each
// panel's load(), where it called the section's reads, after the
// risk and second-sources reads; and reset calls resetPanels(),
// which calls each panel's reset(), where it blanked the section's
// state, before its render().

(function (global) {
  'use strict';

  var LIST_PATH = '/api/suppliers/performance';
  var TERMS_PATH = '/api/supplier-terms';
  var RISK_PATH = '/api/supplier-risk';
  var SECOND_PATH = '/api/second-sources';
  var ROOT_ID = 'suppliers-root';
  var VIEW_ID = 'view-suppliers';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  var GENERIC_ERROR = 'Supplier performance could not be loaded.';
  var EMPTY_NOTE = 'No receipts in this window.';
  var TERMS_GENERIC_ERROR = 'Supplier terms could not be loaded.';
  var TERMS_EMPTY_NOTE = 'No ordering terms are stored for this supplier.';
  var RISK_GENERIC_ERROR = 'Supplier risk could not be loaded.';
  var RISK_EMPTY_NOTE = 'No supplier has receipts to rate yet.';
  var SECOND_GENERIC_ERROR = 'Second sources could not be loaded.';
  var SECOND_EMPTY_NOTE = 'No item relies on a single supplier.';
  var SECOND_NONE_NOTE = 'No other supplier found';
  var SECOND_NONE_SHORT_NOTE = 'No item is short of stock.';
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
  // The screen's panels, by name, in the order the view lists
  // them.
  var PANEL_NAMES = ['minimums'];

  var state = {
    data: null, // the newest successful answer: { as_of, window_days, suppliers }
    loading: false, // a fetch is out
    error: null, // the newest failed load: { status, message }
    windowDays: DEFAULT_WINDOW_DAYS,
  };

  // The Supplier terms section's own state: the chosen supplier's
  // code, the option text its answer was fetched for, the newest
  // answer (an array of terms rows), the newest failure and a
  // pending flag. It survives a re-render (a window change re-fetches
  // only the performance answer); sign-out clears it.
  var termsState = {
    supplierCode: null,
    // The option text the current answer was fetched for: the caption
    // names this supplier, so it tracks the fetched answer rather
    // than the select's current choice.
    label: null,
    answer: null,
    error: null,
    loading: false,
  };

  // The Supplier risk section's own state: the newest answer (an
  // object with a suppliers array), the newest failure and a pending
  // flag. The rating covers the 730-day window, so a window change
  // re-fetches only the performance answer and leaves it alone;
  // sign-out clears it.
  var riskState = {
    answer: null,
    error: null,
    loading: false,
    // The rows (by position in the risk answer's suppliers list)
    // whose item rows are open; a performance re-render keeps them,
    // a new risk answer, a view re-activation or sign-out closes
    // them all. Keyed by position, not by supplier code: two rows
    // can share one code and must still toggle on their own.
    expanded: [],
  };

  // The Second sources section's own state: the newest answer (an
  // object with an items array), the newest failure and a pending
  // flag. It rides the same load as the risk read, so a window
  // change re-fetches only the performance answer and leaves it
  // alone; sign-out clears it.
  var secondState = {
    answer: null,
    error: null,
    loading: false,
    // The "Only items short of stock" filter: client-side only, it
    // re-renders the section's table from the answer in hand and
    // sends no request. A new second-sources answer (either settled
    // path), a view re-activation, the screen reset and sign-out
    // uncheck it; a re-render (a window change) keeps it.
    shortOnly: false,
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0; // the performance fetches
  var termsSeq = 0; // the terms fetches
  var riskSeq = 0; // the risk fetches
  var secondSeq = 0; // the second-sources fetches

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

  // A figure without trailing zeros (300 -> "300", 12.5 -> "12.5");
  // an em dash when the server carries no usable figure.
  function plainNumber(value) {
    var number = value;
    if (typeof number === 'string') {
      number = number === '' ? NaN : Number(number);
    }
    if (typeof number !== 'number' || !isFinite(number)) {
      return EM_DASH;
    }
    return String(number);
  }

  function suppliersOf(data) {
    return data && Array.isArray(data.suppliers) ? data.suppliers : [];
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
      return { text: NO_PROMISED, risk: false };
    }
    var percent = Math.round(rate * 100);
    var basis =
      wholeNumber(supplier.on_time) + ' of ' + wholeNumber(supplier.with_promise);
    return {
      text: percent + '% (' + basis + ')',
      risk: rate < RISK_RATE,
    };
  }

  // A well-formed risk answer: an object (never an array or a bare
  // value) with a suppliers array. Anything else is a failed read.
  function riskAnswerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suppliers)
    );
  }

  // A well-formed second-sources answer: an object (never an array
  // or a bare value) with an items array. Anything else is a failed
  // read.
  function secondAnswerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.items)
    );
  }

  // The badge for the answer's risk value: High/Medium/Low with its
  // colour class; null when the value is outside the three, which no
  // badge can read.
  function riskLevel(value) {
    if (value === 'high') {
      return { text: 'High', cls: 'is-high' };
    }
    if (value === 'medium') {
      return { text: 'Medium', cls: 'is-medium' };
    }
    if (value === 'low') {
      return { text: 'Low', cls: 'is-low' };
    }
    return null;
  }

  // The row's true signs in display order — the late sign, the
  // variable sign and the sole-source sign with its count (the word
  // item singular when the count is 1); an empty list with no sign.
  function riskSigns(supplier) {
    var signs = [];
    if (supplier.late === true) {
      signs.push('Late deliveries');
    }
    if (supplier.variable === true) {
      signs.push('Variable lead times');
    }
    if (supplier.sole_source === true) {
      var items = soleSourceItems(supplier);
      signs.push('Only supplier of ' + items + (items === 1 ? ' item' : ' items'));
    }
    return signs;
  }

  // The sole-source count as a whole number: the answer carries it as
  // a number or a numeric string; 0 when it carries no usable figure.
  function soleSourceItems(supplier) {
    var items = supplier.sole_source_items;
    if (typeof items === 'string') {
      items = items === '' ? NaN : Number(items);
    }
    if (!isNumber(items)) {
      return 0;
    }
    return Math.round(items);
  }

  // The sole-source item codes for the row's toggle: the answer
  // carries them as a list of strings; null when the list is empty,
  // missing or not a list of strings — that row shows no button.
  function soleSourceItemCodes(supplier) {
    var codes = supplier.sole_source_item_codes;
    if (!Array.isArray(codes) || codes.length === 0) {
      return null;
    }
    for (var i = 0; i < codes.length; i++) {
      if (typeof codes[i] !== 'string') {
        return null;
      }
    }
    return codes;
  }

  // The row's item list is open when the row's position in the risk
  // answer's suppliers list is among the risk state's expanded
  // rows. The position is the key, not the supplier code: two rows
  // can share one code and must still toggle on their own.
  function isRiskItemsExpanded(rowIndex) {
    return riskState.expanded.indexOf(rowIndex) !== -1;
  }

  // The rate as a whole percent ("62%"), an em dash when the answer
  // carries no usable rate.
  function riskRateFigure(supplier) {
    var rate = supplier.on_time_rate;
    if (typeof rate === 'string') {
      rate = rate === '' ? NaN : Number(rate);
    }
    if (!isNumber(rate)) {
      return EM_DASH;
    }
    return Math.round(rate * 100) + '%';
  }

  // The lead-time variation to 2 places, an em dash when the answer
  // carries no usable figure.
  function riskCvFigure(supplier) {
    var cv = supplier.lead_time_cv;
    if (typeof cv === 'string') {
      cv = cv === '' ? NaN : Number(cv);
    }
    if (!isNumber(cv)) {
      return EM_DASH;
    }
    return cv.toFixed(2);
  }

  // The risk level as section text: High risk, Medium risk or Low
  // risk, and Unrated when the answer carries no level (or one no
  // cell can read).
  function secondRiskText(value) {
    if (value === 'high') {
      return 'High risk';
    }
    if (value === 'medium') {
      return 'Medium risk';
    }
    if (value === 'low') {
      return 'Low risk';
    }
    return 'Unrated';
  }

  // The candidate's basis: "terms, <N> days" for a terms candidate
  // whose lead_time_days is a JSON number above 0, "terms" for any
  // other terms candidate, "<N> similar items" (the word item
  // singular when it is 1) for a similar candidate. The screen does
  // not coerce numeric strings: only JSON numbers count.
  function secondBasisText(candidate) {
    if (candidate.basis === 'terms') {
      var lead = candidate.lead_time_days;
      if (typeof lead === 'number' && isFinite(lead) && lead > 0) {
        return 'terms, ' + lead + ' days';
      }
      return 'terms';
    }
    if (candidate.basis === 'similar') {
      var similar = candidate.similar_items;
      if (typeof similar === 'number' && isFinite(similar)) {
        return similar + ' similar item' + (similar === 1 ? '' : 's');
      }
      return 'similar items';
    }
    return 'terms';
  }

  // A second-sources entry is short when its bridge_short_units is a
  // JSON number above 0 — the screen does not coerce numeric
  // strings, and a malformed entry is never short.
  function secondIsShort(entry) {
    if (!entry || typeof entry !== 'object') {
      return false;
    }
    var shortUnits = entry.bridge_short_units;
    return (
      typeof shortUnits === 'number' && isFinite(shortUnits) && shortUnits > 0
    );
  }

  // The summary's M: how many of the answer's entries are short.
  function secondShortCount(items) {
    var count = 0;
    for (var i = 0; i < items.length; i++) {
      if (secondIsShort(items[i])) {
        count += 1;
      }
    }
    return count;
  }

  // The summary line's text: "<N> items rely on one supplier; <M>
  // are short of stock." — "item relies" when N is 1, "is short"
  // when M is 1.
  function secondSummaryText(items) {
    var n = items.length;
    var m = secondShortCount(items);
    return (
      n + (n === 1 ? ' item relies' : ' items rely') +
      ' on one supplier; ' +
      m + (m === 1 ? ' is short of stock' : ' are short of stock') + '.'
    );
  }

  // The summary line with the short-only filter beside it: the line
  // stands directly above the table while the section shows it, and
  // the checkbox renders from the section's state, so a re-render
  // keeps the filter as the user left it.
  function secondSummaryBarHtml(items) {
    return (
      '<div class="sp-second-summary-bar">' +
      '<p class="sp-second-summary" data-testid="suppliers-second-summary">' +
      esc(secondSummaryText(items)) +
      '</p>' +
      '<label class="sp-second-short-only" for="sp-second-short-only">' +
      '<input type="checkbox" id="sp-second-short-only"' +
      ' data-testid="suppliers-second-short-only"' +
      (secondState.shortOnly ? ' checked' : '') + '>' +
      '<span class="sp-second-short-only-text">Only items short of stock</span>' +
      '</label>' +
      '</div>'
    );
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
          state.error = { status: 0, message: GENERIC_ERROR };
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
        if (status === 422) {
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

  // The on-demand terms fetch: only a "Show terms" click with a
  // chosen supplier ever sends it. A sequence guard renders only the
  // newest answer — one arriving after sign-out (reset bumped
  // termsSeq) or after a newer click is discarded.
  function loadTerms(supplierCode, label) {
    termsSeq += 1;
    var mySeq = termsSeq;
    termsState.supplierCode = supplierCode;
    termsState.label = null;
    termsState.loading = true;
    termsState.error = null;
    render();
    global.Api.get(TERMS_PATH + '?supplier_code=' + encodeURIComponent(supplierCode)).then(
      function (payload) {
        if (mySeq !== termsSeq) {
          return; // sign-out or a newer click: this answer is stale
        }
        termsState.loading = false;
        if (Array.isArray(payload)) {
          termsState.answer = payload;
          // The caption's supplier line is captured with the answer:
          // it names the supplier this answer was fetched for.
          termsState.label = label;
        } else {
          termsState.answer = null;
          termsState.error = { status: 0, message: TERMS_GENERIC_ERROR };
        }
        render();
      },
      function (error) {
        if (mySeq !== termsSeq) {
          return;
        }
        termsState.loading = false;
        termsState.answer = null;
        termsState.label = null;
        termsState.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: TERMS_GENERIC_ERROR,
        };
        render();
      }
    );
  }

  // The risk read: one GET /api/supplier-risk per load of the screen
  // (the view's activation), beside the performance read. A sequence
  // guard renders only the newest answer — one arriving after sign-out
  // (reset bumped riskSeq) or after a newer load is discarded. A
  // failed or malformed answer shows the section's own error and
  // leaves the performance table and the terms untouched; a settled
  // read — the answer or a failure — closes every open item list.
  function loadRisk() {
    riskSeq += 1;
    var mySeq = riskSeq;
    riskState.loading = true;
    riskState.error = null;
    render();
    global.Api.get(RISK_PATH).then(
      function (payload) {
        if (mySeq !== riskSeq) {
          return; // sign-out or a newer load: this answer is stale
        }
        riskState.loading = false;
        riskState.expanded = []; // the new risk answer closes every open list
        if (!riskAnswerValid(payload)) {
          riskState.answer = null;
          riskState.error = { status: 0, message: RISK_GENERIC_ERROR };
        } else {
          riskState.answer = payload;
        }
        render();
      },
      function (error) {
        if (mySeq !== riskSeq) {
          return;
        }
        riskState.loading = false;
        riskState.answer = null;
        riskState.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: RISK_GENERIC_ERROR,
        };
        riskState.expanded = []; // the failed read closes every open list
        render();
      }
    );
  }

  // The second-sources read: one GET /api/second-sources per load of
  // the screen, in the same load call as the risk read. A sequence
  // guard renders only the newest answer — one arriving after
  // sign-out (reset bumped secondSeq) or after a newer load is
  // discarded. A failed or malformed answer shows the section's own
  // error and leaves the performance table, the risk section and
  // the terms untouched.
  function loadSecondSources() {
    secondSeq += 1;
    var mySeq = secondSeq;
    secondState.loading = true;
    secondState.error = null;
    render();
    global.Api.get(SECOND_PATH).then(
      function (payload) {
        if (mySeq !== secondSeq) {
          return; // sign-out or a newer load: this answer is stale
        }
        secondState.loading = false;
        secondState.shortOnly = false; // a new answer unchecks the filter
        if (!secondAnswerValid(payload)) {
          secondState.answer = null;
          secondState.error = { status: 0, message: SECOND_GENERIC_ERROR };
        } else {
          secondState.answer = payload;
        }
        render();
      },
      function (error) {
        if (mySeq !== secondSeq) {
          return;
        }
        secondState.loading = false;
        secondState.shortOnly = false; // so does a failed read
        secondState.answer = null;
        secondState.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: SECOND_GENERIC_ERROR,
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
    // out or has settled. The first in-flight load renders the risk
    // section and the second-sources section beside the skeleton —
    // each with its own short skeleton while its read is out, never
    // the word "Loading" — and the terms section,
    // which stands empty until a performance answer names suppliers;
    // with nothing out or settled (the pre-sign-in render, the
    // post-sign-out reset) the skeleton stands alone, as before.
    var bar = state.data || state.error ? barHtml() : '';
    var sections =
      state.data || state.error || state.loading
        ? riskSectionHtml() +
          secondSectionHtml() +
          termsSectionHtml() +
          panelsHtml()
        : '';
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
      '<th scope="col">Receipts</th>' +
      '<th scope="col">On time</th>' +
      '<th scope="col">Late</th>' +
      '<th scope="col">Avg days late</th>' +
      '<th scope="col">Max days late</th>' +
      '<th scope="col">Avg lead time (d)</th>' +
      '<th scope="col">P90 lead time (d)</th>' +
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
    return (
      '<tr class="sp-row">' +
      '<td class="sp-cell-supplier">' + supplierIdentityHtml(supplier) + '</td>' +
      '<td class="sp-cell-figure">' + esc(wholeNumber(supplier.receipts)) + '</td>' +
      '<td class="sp-cell-rate">' +
        '<span class="sp-rate' + (rate.risk ? ' sp-rate--risk' : '') + '">' +
        esc((rate.risk ? '\u25bc ' : '') + rate.text) +
        '</span>' +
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

  // The Supplier terms section, below the performance table. It shows
  // only while the current performance answer carries at least one
  // row with a non-empty supplier_code; with no such rows it is not
  // shown. Nothing is fetched until "Show terms" is clicked with a
  // supplier chosen, so the section's select and button render
  // without any terms request.
  function termsSectionHtml() {
    var options = termsOptions();
    if (options.length === 0) {
      return '';
    }
    var optionHtml = ['<option value="">Choose a supplier</option>'];
    for (var i = 0; i < options.length; i++) {
      var option = options[i];
      optionHtml.push(
        '<option value="' + esc(option.code) + '"' +
        (option.code === termsState.supplierCode ? ' selected' : '') + '>' +
        esc(option.text) +
        '</option>'
      );
    }
    var inner =
      '<div class="sp-terms-controls">' +
      '<select class="sp-terms-supplier" data-testid="suppliers-terms-supplier">' +
        optionHtml.join('') +
      '</select>' +
      '<button type="button" class="btn btn-primary" data-testid="suppliers-terms-show">Show terms</button>' +
      '</div>';
    if (termsState.loading) {
      inner +=
        '<p class="sp-terms-note" data-testid="suppliers-terms-pending">Loading terms\u2026</p>';
    } else if (termsState.error) {
      inner +=
        '<p class="sp-terms-error" role="alert" data-testid="suppliers-terms-error">' +
        esc(termsState.error.message) +
        '</p>';
    } else if (termsState.answer !== null) {
      inner += termsAnswerHtml();
    }
    return (
      '<section class="sp-terms" data-testid="suppliers-terms" aria-label="Supplier terms">' +
      '<h2 class="sp-terms-heading">Supplier terms</h2>' +
      inner +
      '</section>'
    );
  }

  // One option per eligible row of the current performance answer, in
  // the table's order: the text is the row's supplier name, else its
  // vendor code, else its supplier code; the value is the
  // supplier_code.
  function termsOptions() {
    var options = [];
    if (!state.data) {
      return options;
    }
    var suppliers = suppliersOf(state.data);
    for (var i = 0; i < suppliers.length; i++) {
      var supplier = suppliers[i];
      if (!supplier || typeof supplier !== 'object') {
        continue;
      }
      var code = nonEmptyString(supplier.supplier_code);
      if (!code) {
        continue;
      }
      options.push({
        code: code,
        text:
          nonEmptyString(supplier.supplier_name) ||
          nonEmptyString(supplier.vendor_code) ||
          code,
      });
    }
    return options;
  }

  // The option text for a supplier code: the row's supplier name,
  // else its vendor code, else its code — the code when the current
  // answer no longer lists the row.
  function termsOptionText(supplierCode) {
    var options = termsOptions();
    for (var i = 0; i < options.length; i++) {
      if (options[i].code === supplierCode) {
        return options[i].text;
      }
    }
    return supplierCode || '';
  }

  function termsAnswerHtml() {
    var rows = [];
    for (var i = 0; i < termsState.answer.length; i++) {
      var row = termsState.answer[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      rows.push(termsRowHtml(row));
    }
    if (rows.length === 0) {
      return (
        '<p class="sp-terms-empty" data-testid="suppliers-terms-empty">' +
        esc(TERMS_EMPTY_NOTE) +
        '</p>'
      );
    }
    return (
      '<div class="sp-terms-region">' +
      '<table class="sp-terms-table" data-testid="suppliers-terms-table">' +
      '<caption class="sp-terms-caption">' +
        esc(rows.length + ' items for ' + (termsState.label || '')) +
      '</caption>' +
      '<thead><tr>' +
      '<th scope="col">Item</th>' +
      '<th scope="col">Minimum</th>' +
      '<th scope="col">Lot size</th>' +
      '<th scope="col">Maximum</th>' +
      '<th scope="col">Lead time (d)</th>' +
      '<th scope="col">Default</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // A terms row: the item code as text, each figure without trailing
  // zeros (an em dash when null) and "Yes" where is_default is true,
  // else an empty cell. The rows never carry the performance table's
  // sp-row class.
  function termsRowHtml(row) {
    return (
      '<tr class="sp-terms-row">' +
      '<td class="sp-terms-item">' + esc(nonEmptyString(row.item_code) || EM_DASH) + '</td>' +
      '<td class="sp-terms-figure">' + esc(plainNumber(row.min_order_qty)) + '</td>' +
      '<td class="sp-terms-figure">' + esc(plainNumber(row.lot_size)) + '</td>' +
      '<td class="sp-terms-figure">' + esc(plainNumber(row.max_order_qty)) + '</td>' +
      '<td class="sp-terms-figure">' + esc(plainNumber(row.lead_time_days)) + '</td>' +
      '<td class="sp-terms-default">' + esc(row.is_default === true ? 'Yes' : '') + '</td>' +
      '</tr>'
    );
  }

  // The Supplier risk section, between the performance body and the
  // supplier terms. While the read is out a short skeleton shows
  // (never the word "Loading"); a failed or malformed answer shows
  // its own error and an empty list its own note — a failure here
  // leaves the performance table and the terms exactly as they are.
  function riskSectionHtml() {
    var inner;
    if (riskState.loading) {
      inner =
        '<div class="sp-risk-skel" aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '<div class="skel sp-risk-skel-block"></div>' +
        '</div>';
    } else if (riskState.error) {
      inner =
        '<p class="sp-risk-error" role="alert" data-testid="suppliers-risk-error">' +
        esc(riskState.error.message) +
        '</p>';
    } else {
      var suppliers =
        riskState.answer && Array.isArray(riskState.answer.suppliers)
          ? riskState.answer.suppliers
          : [];
      if (suppliers.length === 0) {
        inner =
          '<p class="sp-risk-empty" data-testid="suppliers-risk-empty">' +
          esc(RISK_EMPTY_NOTE) +
          '</p>';
      } else {
        var rows = [];
        for (var i = 0; i < suppliers.length; i++) {
          var supplier = suppliers[i];
          if (
            !supplier ||
            typeof supplier !== 'object' ||
            riskLevel(supplier.risk) === null
          ) {
            continue; // a malformed entry never breaks the table
          }
          rows.push(riskRowHtml(supplier, i));
          if (isRiskItemsExpanded(i) && soleSourceItemCodes(supplier)) {
            rows.push(riskItemsRowHtml(supplier));
          }
        }
        inner =
          '<div class="sp-risk-region">' +
          '<table class="sp-risk-table" data-testid="suppliers-risk-table">' +
          '<thead><tr>' +
          '<th scope="col">Supplier</th>' +
          '<th scope="col">Risk</th>' +
          '<th scope="col">Why</th>' +
          '<th scope="col">On time</th>' +
          '<th scope="col">Lead-time variation</th>' +
          '</tr></thead>' +
          '<tbody>' +
          rows.join('') +
          '</tbody>' +
          '</table>' +
          '</div>';
      }
    }
    return (
      '<section class="sp-risk" data-testid="suppliers-risk" aria-label="Supplier risk">' +
      '<h2 class="sp-risk-heading">Supplier risk</h2>' +
      inner +
      '</section>'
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

  // One risk row: the supplier name, else the code; the level badge
  // with its colour class; the true signs joined by a comma and a
  // space, an em dash with no sign — with the "Show items" toggle
  // after the text when the answer carries a non-empty list of
  // sole-source item codes for the supplier; the rate as a whole
  // percent and the variation to 2 places, em dashes where the
  // answer carries no figure. Every value inserted as text, never
  // as markup.
  function riskRowHtml(supplier, rowIndex) {
    var level = riskLevel(supplier.risk);
    var code = supplierCodeText(supplier.supplier_code) || '';
    var signs = riskSigns(supplier);
    var why = esc(signs.length ? signs.join(', ') : EM_DASH);
    if (soleSourceItemCodes(supplier)) {
      var expanded = isRiskItemsExpanded(rowIndex);
      why +=
        ' <button type="button" class="sp-risk-items-toggle"' +
        ' data-testid="suppliers-risk-items-toggle" data-row-index="' +
        rowIndex +
        '" aria-expanded="' + (expanded ? 'true' : 'false') + '">' +
        esc(expanded ? 'Hide items' : 'Show items') +
        '</button>';
    }
    return (
      '<tr class="sp-risk-row" data-testid="suppliers-risk-row" data-supplier-code="' +
      esc(code) +
      '">' +
      '<td class="sp-risk-supplier">' +
      esc(nonEmptyString(supplier.supplier_name) || code || EM_DASH) +
      '</td>' +
      '<td class="sp-risk-level-cell">' +
      '<span class="sp-risk-badge ' + level.cls + '" data-testid="suppliers-risk-level">' +
      esc(level.text) +
      '</span>' +
      '</td>' +
      '<td class="sp-risk-why">' + why + '</td>' +
      '<td class="sp-risk-figure">' + esc(riskRateFigure(supplier)) + '</td>' +
      '<td class="sp-risk-figure">' + esc(riskCvFigure(supplier)) + '</td>' +
      '</tr>'
    );
  }

  // The open row's detail: one cell across the table listing the
  // supplier's sole-source item codes in the answer's order, joined
  // by a comma and a space.
  function riskItemsRowHtml(supplier) {
    var codes = soleSourceItemCodes(supplier);
    return (
      '<tr class="sp-risk-items-row" data-testid="suppliers-risk-items">' +
      '<td class="sp-risk-items-cell" colspan="5">' +
      esc(codes.join(', ')) +
      '</td>' +
      '</tr>'
    );
  }

  // The Second sources section, directly after the supplier risk and
  // before the supplier terms: it renders whenever the risk section
  // does. While the read is out a short skeleton shows (never the
  // word "Loading"); a failed or malformed answer shows its own
  // error and an empty items array its own note — a failure here
  // leaves the performance table, the risk section and the terms
  // exactly as they are.
  function secondSectionHtml() {
    var inner;
    if (secondState.loading) {
      inner =
        '<div class="sp-second-skel" aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '<div class="skel sp-second-skel-block"></div>' +
        '</div>';
    } else if (secondState.error) {
      inner =
        '<p class="sp-second-error" role="alert" data-testid="suppliers-second-error">' +
        esc(secondState.error.message) +
        '</p>';
    } else {
      var items =
        secondState.answer && Array.isArray(secondState.answer.items)
          ? secondState.answer.items
          : [];
      if (items.length === 0) {
        inner =
          '<p class="sp-second-empty" data-testid="suppliers-second-empty">' +
          esc(SECOND_EMPTY_NOTE) +
          '</p>';
      } else {
        var shown = items;
        if (secondState.shortOnly) {
          // The filter is client-side: the short entries, in the
          // answer's order — no request goes out.
          shown = [];
          for (var k = 0; k < items.length; k++) {
            if (secondIsShort(items[k])) {
              shown.push(items[k]);
            }
          }
        }
        if (secondState.shortOnly && shown.length === 0) {
          // Checked while no entry is short: the table is replaced
          // by the note, the summary line stays.
          inner =
            secondSummaryBarHtml(items) +
            '<p class="sp-second-none-short"' +
            ' data-testid="suppliers-second-none-short">' +
            esc(SECOND_NONE_SHORT_NOTE) +
            '</p>';
        } else {
          var rows = [];
          for (var i = 0; i < shown.length; i++) {
            var entry = shown[i];
            if (!entry || typeof entry !== 'object') {
              continue; // a malformed entry never breaks the table
            }
            rows.push(secondRowHtml(entry));
          }
          inner =
            secondSummaryBarHtml(items) +
            '<div class="sp-second-region">' +
            '<table class="sp-second-table" data-testid="suppliers-second-table">' +
            '<thead><tr>' +
            '<th scope="col">Item</th>' +
            '<th scope="col">Only supplier</th>' +
            '<th scope="col">Candidates</th>' +
            '<th scope="col">Stock to hold</th>' +
            '</tr></thead>' +
            '<tbody>' +
            rows.join('') +
            '</tbody>' +
            '</table>' +
            '</div>';
        }
      }
    }
    return (
      '<section class="sp-second" data-testid="suppliers-second" aria-label="Second sources">' +
      '<h2 class="sp-second-heading">Second sources</h2>' +
      inner +
      '</section>'
    );
  }

  // The item cell: the item code, the description beneath it in the
  // secondary ink token when present; the em dash when the answer
  // carries no code.
  function secondItemHtml(entry) {
    var code = nonEmptyString(entry.item_code) || EM_DASH;
    var html = '<span class="sp-second-item-code">' + esc(code) + '</span>';
    var description = nonEmptyString(entry.description);
    if (description) {
      html +=
        '<span class="sp-second-item-desc">' + esc(description) + '</span>';
    }
    return html;
  }

  // The only-supplier cell: the supplier name, else the code, then
  // the level as High risk, Medium risk or Low risk — Unrated
  // when the level is null.
  function secondSupplierHtml(entry) {
    var who =
      nonEmptyString(entry.supplier_name) ||
      supplierCodeText(entry.supplier_code) ||
      EM_DASH;
    return esc(who) + ', ' + esc(secondRiskText(entry.supplier_risk));
  }

  // The candidates cell: one element per candidate in the answer's
  // order, each reading "<name> (<risk>, <basis>)" — the name
  // the supplier_name else the supplier_code; an entry with an empty
  // candidates list shows the "no other supplier" note instead.
  function secondCandidatesHtml(entry) {
    var candidates = Array.isArray(entry.candidates) ? entry.candidates : [];
    if (candidates.length === 0) {
      return (
        '<span class="sp-second-none" data-testid="suppliers-second-none">' +
        esc(SECOND_NONE_NOTE) +
        '</span>'
      );
    }
    var parts = [];
    for (var i = 0; i < candidates.length; i++) {
      var candidate = candidates[i];
      if (!candidate || typeof candidate !== 'object') {
        continue; // a malformed candidate never breaks the cell
      }
      var name =
        nonEmptyString(candidate.supplier_name) ||
        supplierCodeText(candidate.supplier_code) ||
        EM_DASH;
      var text =
        name +
        ' (' +
        secondRiskText(candidate.risk) +
        ', ' +
        secondBasisText(candidate) +
        ')';
      parts.push(
        '<span class="sp-second-candidate" data-testid="suppliers-second-candidate">' +
          esc(text) +
        '</span>',
      );
    }
    if (parts.length === 0) {
      return esc(EM_DASH);
    }
    return parts.join(', ');
  }

  // The hold cell: "Hold <bridge_units>, short
  // <bridge_short_units>" with a title of the bridge_arithmetic when
  // bridge_units is a JSON number — the screen does not coerce
  // numeric strings — an em dash otherwise.
  function secondHoldHtml(entry) {
    var units = entry.bridge_units;
    if (typeof units !== 'number' || !isFinite(units)) {
      return (
        '<td class="sp-second-hold" data-testid="suppliers-second-hold">' +
        esc(EM_DASH) +
        '</td>'
      );
    }
    var shortUnits = entry.bridge_short_units;
    var shortText =
      typeof shortUnits === 'number' && isFinite(shortUnits)
        ? shortUnits
        : EM_DASH;
    var arithmetic = nonEmptyString(entry.bridge_arithmetic);
    return (
      '<td class="sp-second-hold" data-testid="suppliers-second-hold"' +
        (arithmetic ? ' title="' + esc(arithmetic) + '"' : '') +
        '>' +
        esc('Hold ' + units + ', short ' + shortText) +
      '</td>'
    );
  }

  // One second-sources row: the item, the only supplier, the
  // candidates and the stock to hold. Every value inserted as text,
  // never as markup.
  function secondRowHtml(entry) {
    return (
      '<tr class="sp-second-row" data-testid="suppliers-second-row">' +
        '<td class="sp-second-item">' + secondItemHtml(entry) + '</td>' +
        '<td class="sp-second-supplier">' + secondSupplierHtml(entry) + '</td>' +
        '<td class="sp-second-candidates">' + secondCandidatesHtml(entry) + '</td>' +
        secondHoldHtml(entry) +
      '</tr>'
    );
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
  // panel's render() joined — the screen's last sections, right
  // after the supplier terms' section.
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
  // host object — the view's rootEl and render.
  function attachPanels() {
    var found = panels();
    var host = { rootEl: rootEl, render: render };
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
    if (testId === 'suppliers-terms-supplier') {
      // The choice lives in module state so a re-render (a window
      // change) keeps it; nothing is fetched until "Show terms".
      termsState.supplierCode = target.value || null;
      return;
    }
    if (testId === 'suppliers-second-short-only') {
      // The filter is client-side only: it re-renders the section's
      // table from the answer in hand — no request goes out.
      secondState.shortOnly = target.checked === true;
      render();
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
    if (target.closest('[data-testid="suppliers-risk-items-toggle"]')) {
      var toggle = target.closest('[data-testid="suppliers-risk-items-toggle"]');
      var rowIndex = parseInt(toggle.getAttribute('data-row-index'), 10);
      if (!isFinite(rowIndex) || rowIndex < 0) {
        return; // no usable row position: nothing to toggle
      }
      toggleRiskItems(rowIndex);
      return;
    }
    if (target.closest('[data-testid="suppliers-terms-show"]')) {
      var section = rootEl.querySelector('[data-testid="suppliers-terms"]');
      var select = section
        ? section.querySelector('[data-testid="suppliers-terms-supplier"]')
        : null;
      var code = select ? select.value : '';
      if (code === '') {
        return; // nothing chosen: no request goes out
      }
      termsState.supplierCode = code;
      loadTerms(code, termsOptionText(code));
    }
  }

  // The Why cell's "Show items" / "Hide items" toggle: it only
  // re-renders — no request goes out. The open rows live in
  // riskState, keyed by the row's position in the risk answer (two
  // rows can share a supplier code and still toggle on their own),
  // so a performance re-render keeps them; a new risk answer, a view
  // re-activation or sign-out closes them all.
  function toggleRiskItems(rowIndex) {
    var index = riskState.expanded.indexOf(rowIndex);
    if (index === -1) {
      riskState.expanded.push(rowIndex);
    } else {
      riskState.expanded.splice(index, 1);
    }
    render();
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
    riskState.expanded = []; // a view re-activation closes every open list
    secondState.shortOnly = false; // and unchecks the second-sources filter
    load();
    loadRisk(); // the risk read rides every load of the screen
    loadSecondSources(); // so does the second-sources read
    loadPanels(); // the panels' reads ride every load of the screen
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    termsSeq += 1; // and so does any terms answer still out the door
    riskSeq += 1; // and so does any risk answer still out the door
    secondSeq += 1; // and so does any second-sources answer still out
    state.data = null;
    state.loading = false;
    state.error = null;
    state.windowDays = DEFAULT_WINDOW_DAYS;
    termsState.supplierCode = null;
    termsState.label = null;
    termsState.answer = null;
    termsState.error = null;
    termsState.loading = false;
    riskState.answer = null;
    riskState.error = null;
    riskState.loading = false;
    riskState.expanded = []; // and so do the open item rows
    secondState.answer = null;
    secondState.error = null;
    secondState.loading = false;
    secondState.shortOnly = false; // and so is the short-only filter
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
