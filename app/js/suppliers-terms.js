// AIERP planner screen — the Suppliers view's "Supplier terms"
// panel: a section of the Suppliers screen (#/suppliers,
// app/js/suppliers.js) in a module of its own, loaded right before
// the view. It registers itself on window.SuppliersPanels under its
// name, "terms", as an object with four functions: attach(host),
// which binds the host's rootEl, render and performanceRows to
// module variables of the same names, and adds the module's own
// change and click listeners to the host's root element; render(),
// which returns the section's HTML; load(), which sends nothing —
// the terms read goes out only on a "Show terms" click; and reset(),
// which moves the section's sequence on by one and blanks its
// state, without rendering. At boot, right after the view adds the
// root's change and click listeners and before its first render,
// the view attaches the panel with one host object holding the
// view's rootEl, render and performanceRows — performanceRows() the
// rows of the view's current performance answer, an empty list
// before the first answer, and the section's options come from it.
// The view calls the panel where it handled the section, in the
// view's panel order: its render() right after the second-sources
// section, where the section rendered; its load() where the view
// called the section's reads, after the risk and second-sources
// reads; and its reset() where the view blanked the section's
// state, before its render(). The section's events are the module's
// own: a change on the supplier select, a click on the "Show terms"
// button and a click on the Retry.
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
// read, whatever its status, shows the "Couldn't load the supplier
// terms" line Shared.loadErrorText writes, with the read's own
// message when there is one, in
// [data-testid="suppliers-terms-error"], beside a Retry
// ([data-testid="suppliers-terms-retry"]) that re-reads the terms
// for the supplier whose read failed, even when the select has
// moved on; a malformed answer — anything but a list — shows the
// line without one; both leave the performance table unchanged.
// The chosen supplier, the answer, the error and a
// pending flag live in module state and survive a re-render (a
// window change); sign-out clears them, and an answer arriving after
// sign-out or after a newer click is discarded.

(function (global) {
  'use strict';

  var TERMS_PATH = '/api/supplier-terms';

  var EM_DASH = '\u2014';
  // The thing the terms read's line names; Shared.loadErrorText
  // writes the line.
  var TERMS_LOAD_WHAT = 'the supplier terms';
  var TERMS_EMPTY_NOTE = 'No ordering terms are stored for this supplier.';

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

  // The request-sequence guard: only the newest fetch's answer renders.
  var termsSeq = 0; // the terms fetches

  // The host's bindings: the view's root element and render, and the
  // rows of the view's current performance answer.
  var rootEl = null;
  var render = null;
  var performanceRows = null;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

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

  /* ------------------------------ loading ------------------------------ */

  // The on-demand terms fetch: a "Show terms" click with a chosen
  // supplier, or the Retry after a failed read, sends it — the
  // Retry re-reads the supplier whose read failed, not the select's
  // current choice. A sequence guard renders only the newest answer
  // — one arriving after sign-out (reset bumped termsSeq) or after
  // a newer click is discarded.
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
          termsState.error = {
            status: 0,
            message: global.Shared.loadErrorText(TERMS_LOAD_WHAT, null),
            supplierCode: supplierCode,
          };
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
          message: global.Shared.loadErrorText(TERMS_LOAD_WHAT, error),
          supplierCode: supplierCode,
        };
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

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
      '<select class="sp-terms-supplier"' +
      ' data-testid="suppliers-terms-supplier" aria-label="Supplier">' +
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
        '</p>' +
        '<button type="button" class="btn btn-secondary sp-terms-retry"' +
        ' data-testid="suppliers-terms-retry">Retry</button>';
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
    var suppliers = performanceRows();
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
      '<div class="sp-terms-region" data-list="' + esc(termsState.label || '') + '">' +
      '<table class="sp-terms-table" data-testid="suppliers-terms-table">' +
      '<caption class="sp-terms-caption">' +
        esc(rows.length + ' items for ' + (termsState.label || '')) +
      '</caption>' +
      '<thead><tr>' +
      '<th scope="col">Item</th>' +
      '<th scope="col" class="sp-th-num">Minimum</th>' +
      '<th scope="col" class="sp-th-num">Lot size</th>' +
      '<th scope="col" class="sp-th-num">Maximum</th>' +
      '<th scope="col" class="sp-th-num">Lead time (d)</th>' +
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

  /* ------------------------------ events ------------------------------- */

  // The module's change handler: the section's branch, after the
  // guard on the event's target that the view's handler has.
  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'suppliers-terms-supplier') {
      // The choice lives in module state so a re-render (a window
      // change) keeps it; nothing is fetched until "Show terms".
      termsState.supplierCode = target.value || null;
      return;
    }
  }

  // The module's click handler: the section's branch, after the
  // guard on the event's target that the view's handler has.
  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="suppliers-terms-retry"]')) {
      var failedCode = termsState.error && termsState.error.supplierCode;
      if (failedCode) {
        // The failed read's own supplier, even when the select has
        // moved on: its terms are read again, and nothing else.
        loadTerms(failedCode, termsOptionText(failedCode));
      }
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

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's rootEl, render and performanceRows to module
  // variables of the same names, then add the module's change and
  // click listeners to the host's root element.
  function attach(host) {
    rootEl = host.rootEl;
    render = host.render;
    performanceRows = host.performanceRows;
    host.rootEl.addEventListener('change', onRootChange);
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's reads for a load of the screen: none — the terms
  // read goes out only on a "Show terms" click, as before.
  function load() {
  }

  // The section's part of the view's reset: the sequence moves on by
  // one, and the section's state blanks with the values the view's
  // reset used. It does not render.
  function reset() {
    termsSeq += 1;
    termsState.supplierCode = null;
    termsState.label = null;
    termsState.answer = null;
    termsState.error = null;
    termsState.loading = false;
  }

  // The view lists its panels by name and looks this one up as
  // "terms". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SuppliersPanels = global.SuppliersPanels || {};
  if (!global.SuppliersPanels.terms) {
    global.SuppliersPanels.terms = {
      attach: attach,
      render: termsSectionHtml,
      load: load,
      reset: reset,
    };
  }
})(window);
