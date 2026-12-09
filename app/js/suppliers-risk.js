// AIERP planner screen — the Suppliers view's "Supplier risk"
// panel: a section of the Suppliers screen (#/suppliers,
// app/js/suppliers.js) in a module of its own, loaded right before
// the view. It registers itself on window.SuppliersPanels under its
// name, "risk", as an object with four functions: attach(host),
// which binds the host's render and supplierCodeText to module
// variables of the same names and adds the module's own click
// listener to the host's root element; render(), which returns the
// section's HTML; load(), which closes the section's open item
// lists, as the view's activation used to, and sends the section's
// read; and reset(), which moves the section's sequence on by one
// and blanks its state, without rendering. At boot, right after the
// view adds the root's change and click listeners and before its
// first render, the view attaches the panel with one host object
// holding the view's rootEl, render, performanceRows and
// supplierCodeText. The view calls the panel where it handled the
// section, in the view's panel order: its render() right after the
// performance body, where the section rendered; its load() where the
// view called the section's reads, after the performance read; and
// its reset() where the view blanked the section's state, before its
// render(). The section's events are the module's own: the click on
// a row's "Show items" / "Hide items" toggle.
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

(function (global) {
  'use strict';

  var RISK_PATH = '/api/supplier-risk';

  var EM_DASH = '\u2014';
  var RISK_GENERIC_ERROR = 'Supplier risk could not be loaded.';
  var RISK_EMPTY_NOTE = 'No supplier has receipts to rate yet.';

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

  // The request-sequence guard: only the newest fetch's answer renders.
  var riskSeq = 0; // the risk fetches

  // The host's bindings: the view's render, and the supplier code
  // as display text.
  var render = null;
  var supplierCodeText = null;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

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

  /* ------------------------------ loading ------------------------------ */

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

  /* ------------------------------ rendering ---------------------------- */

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

  /* ------------------------------ events ------------------------------- */

  // The module's click handler: the section's branch, after the
  // guard on the event's target that the view's handler has.
  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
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

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render and supplierCodeText to module variables
  // of the same names, then add the module's click listener to the
  // host's root element.
  function attach(host) {
    render = host.render;
    supplierCodeText = host.supplierCodeText;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's reads for a load of the screen: the open item
  // lists close, as the view's activation used to, and the read
  // goes out.
  function load() {
    riskState.expanded = []; // a view re-activation closes every open list
    loadRisk();
  }

  // The section's part of the view's reset: the sequence moves on by
  // one, and the section's state blanks with the values the view's
  // reset used. It does not render.
  function reset() {
    riskSeq += 1;
    riskState.answer = null;
    riskState.error = null;
    riskState.loading = false;
    riskState.expanded = []; // and so do the open item rows
  }

  // The view lists its panels by name and looks this one up as
  // "risk". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SuppliersPanels = global.SuppliersPanels || {};
  if (!global.SuppliersPanels.risk) {
    global.SuppliersPanels.risk = {
      attach: attach,
      render: riskSectionHtml,
      load: load,
      reset: reset,
    };
  }
})(window);
