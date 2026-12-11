// AIERP planner screen — the Suppliers view's "Second sources"
// panel: a section of the Suppliers screen (#/suppliers,
// app/js/suppliers.js) in a module of its own, loaded right before
// the view. It registers itself on window.SuppliersPanels under its
// name, "second", as an object with four functions: attach(host),
// which binds the host's render and supplierCodeText to module
// variables of the same names and adds the module's own change
// listener to the host's root element; render(), which returns the
// section's HTML; load(), which unchecks the section's short-only
// filter, as the view's activation used to, and sends the section's
// read; and reset(), which moves the section's sequence on by one
// and blanks its state, without rendering. At boot, right after the
// view adds the root's change and click listeners and before its
// first render, the view attaches the panel with one host object
// holding the view's rootEl, render, performanceRows and
// supplierCodeText. The view calls the panel where it handled the
// section, in the view's panel order: its render() right after the
// risk section, where the section rendered; its load() where the
// view called the section's reads, after the risk read; and its
// reset() where the view blanked the section's state, before its
// render(). The section's events are the module's own: the change on
// the "Only items short of stock" checkbox and the click on the
// Retry.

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
// (never the word "Loading"); a failed read, whatever its status,
// shows the "Couldn't load the second sources" line
// Shared.loadErrorText writes, with the read's own message when
// there is one, in [data-testid="suppliers-second-error"], beside a
// Retry ([data-testid="suppliers-second-retry"]) that re-reads the
// second sources; a malformed answer — anything but an object
// carrying an items array — shows the line without one; an empty
// items array "No item relies on a single supplier." in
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

(function (global) {
  'use strict';

  var SECOND_PATH = '/api/second-sources';

  var EM_DASH = '\u2014';
  // The thing the second-sources read's line names;
  // Shared.loadErrorText writes the line.
  var SECOND_LOAD_WHAT = 'the second sources';
  var SECOND_EMPTY_NOTE = 'No item relies on a single supplier.';
  var SECOND_NONE_NOTE = 'No other supplier found';
  var SECOND_NONE_SHORT_NOTE = 'No item is short of stock.';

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
  var secondSeq = 0; // the second-sources fetches

  // The host's bindings: the view's render, and the supplier code
  // as display text.
  var render = null;
  var supplierCodeText = null;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var nonEmptyString = window.Shared.nonEmptyString;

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
          secondState.error = {
            status: 0,
            message: global.Shared.loadErrorText(SECOND_LOAD_WHAT, null),
          };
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
          message: global.Shared.loadErrorText(SECOND_LOAD_WHAT, error),
        };
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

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
        '</p>' +
        '<button type="button" class="btn btn-secondary sp-second-retry"' +
        ' data-testid="suppliers-second-retry">Retry</button>';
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

  /* ------------------------------ events ------------------------------- */

  // The module's change handler: the section's branch, after the
  // guard on the event's target that the view's handler has.
  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'suppliers-second-short-only') {
      // The filter is client-side only: it re-renders the section's
      // table from the answer in hand — no request goes out.
      secondState.shortOnly = target.checked === true;
      render();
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
    if (target.closest('[data-testid="suppliers-second-retry"]')) {
      loadSecondSources(); // the second sources' own re-read, and nothing else
      return;
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render and supplierCodeText to module variables
  // of the same names, then add the module's change and click
  // listeners to the host's root element.
  function attach(host) {
    render = host.render;
    supplierCodeText = host.supplierCodeText;
    host.rootEl.addEventListener('change', onRootChange);
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's reads for a load of the screen: the filter
  // unchecks, as the view's activation used to, and the read goes
  // out.
  function load() {
    secondState.shortOnly = false; // as the view's activation used to
    loadSecondSources();
  }

  // The section's part of the view's reset: the sequence moves on by
  // one, and the section's state blanks with the values the view's
  // reset used. It does not render.
  function reset() {
    secondSeq += 1;
    secondState.answer = null;
    secondState.error = null;
    secondState.loading = false;
    secondState.shortOnly = false; // and so is the short-only filter
  }

  // The view lists its panels by name and looks this one up as
  // "second". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SuppliersPanels = global.SuppliersPanels || {};
  if (!global.SuppliersPanels.second) {
    global.SuppliersPanels.second = {
      attach: attach,
      render: secondSectionHtml,
      load: load,
      reset: reset,
    };
  }
})(window);
