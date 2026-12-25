// AIERP planner screen — the Suppliers view's "Order minimums"
// panel: a section of the Suppliers screen (#/suppliers,
// app/js/suppliers.js) in a module of its own, loaded right before
// the view. It registers itself on window.SuppliersPanels under its
// name, "minimums", as an object with four functions: attach(host),
// which binds the host's render to a module variable of the same
// name and adds the module's own change, click, input and submit
// listeners to the host's root element; render(), which returns the
// section's HTML; load(), which starts the section's three reads;
// and reset(), which moves the section's four sequences on by one
// and blanks its state, without rendering. At boot, right after the
// view adds the root's change and click listeners and before its
// first render, the view attaches the panel with one host object
// holding the view's rootEl and render. The view calls the panel
// where it handled the section, in the view's panel order: its
// render() right after the supplier terms' section, where the
// section rendered; its load() where the view called the section's
// reads, after the risk and second-sources reads; and its reset()
// where the view blanked the section's state, before its render().
// The section's events are the module's own: a change on the
// supplier select, a click on a row's Remove button, the amount
// input's text and the form's submit.
//
// The screen's last section, below the supplier terms, is the
// "Order minimums" section ([data-testid="suppliers-minimums"]).
// On each load of the screen (the view's activation), in the same
// load call as the risk and second-source reads, the section sends
// one GET /api/supplier-order-minimums, one GET /api/suppliers and
// one GET /api/auth/me, all through app/js/api.js — each with its
// own request-sequence guard: an answer from an older load or from
// before sign-out is dropped, sign-out clears what they stored, and
// a window change reads none of them again. The table
// ([data-testid="suppliers-minimums-table"]) carries one row
// ([data-testid="suppliers-minimum-row"], with data-source-system
// and data-supplier-code) per stored minimum, in the answer's order:
// Supplier (the label of the GET /api/suppliers entry with the same
// source_system and supplier_code — its name, else its vendor_code,
// else its supplier_code — else the minimum's supplier_code when the
// suppliers read failed or is out), Source (the source_system),
// Minimum (the amount in dollars and cents with thousands
// separators, "$2,500.00") and Updated (the first ten characters
// of updated_at, " by " and updated_by). While the list read is out
// a short skeleton shows (never the word "Loading"); an empty list
// reads "No order minimums are stored."
// ([data-testid="suppliers-minimums-empty"]); a failed read,
// whatever its status, reads the "Couldn't load the order
// minimums" line Shared.loadErrorText writes, with the read's own
// message when there is one, in
// ([data-testid="suppliers-minimums-error"]), beside a Retry
// ([data-testid="suppliers-minimums-retry"]) that re-reads the
// list; a malformed answer — anything but an array, or an array
// carrying a malformed row — reads the line without one; both
// render no rows.
// Whether the viewer is an admin is read from GET /api/auth/me's
// roles exactly as app/js/buffers.js reads it: an unknown or failed
// read fails closed.
//
// For an admin, and only an admin, the section ends with the save
// form ([data-testid="suppliers-minimum-form"]) below the table —
// the supplier select ([data-testid="suppliers-minimum-supplier"])
// with "Choose a supplier" (an empty value) first, then one option
// per GET /api/suppliers entry in its order reading "<label>
// (<source_system>)"; the amount input
// ([data-testid="suppliers-minimum-amount"], type number, step
// 0.01); the "Save minimum" button
// ([data-testid="suppliers-minimum-save"]) and the message line
// ([data-testid="suppliers-minimum-message"]) — and each table row
// ends with a "Remove" button ([data-testid="suppliers-minimum-remove"]).
// Choosing a supplier that already has a stored minimum puts that
// amount in the amount input. Saving with no supplier chosen, or an
// amount that is not a number above 0 and at most
// 1,000,000,000,000, reads "Choose a supplier and an amount above
// 0." in the message and sends nothing; otherwise the button sends
// exactly one PUT /api/supplier-order-minimums with the chosen pair
// and the number, disabled while it is out: a 200 reads "Saved the
// minimum for <label> (<source_system>): <the amount in dollars and
// cents>." and sends one more list read, whose answer replaces the
// table; any other answer reads "The minimum could not be saved."
// and sends nothing more. A Remove click sends exactly one DELETE
// /api/supplier-order-minimums/<the row's id>, disabled while it is
// out: a 204 reads "Removed the minimum for <the row's Supplier
// text> (<source_system>)." and sends one more list read; any other
// answer reads "The minimum could not be removed.". A save or
// remove answer that lands after sign-out is dropped, and the screen
// sends no other POST, PUT or DELETE. If the minimums list read
// fails but the suppliers read succeeds, the admin form stays
// enabled; a failed suppliers read, whatever its status, shows the
// "Couldn't load the suppliers" line Shared.loadErrorText writes,
// with the read's own message when there is one, in the form
// beside a Retry
// ([data-testid="suppliers-minimum-suppliers-retry"]) that re-reads
// the suppliers, with no select and no button; a malformed answer —
// anything but a list — shows the line without one. Every value is
// inserted as text, never as markup.
(function (global) {
  'use strict';

  var MIN_PATH = '/api/supplier-order-minimums';
  var SUPPLIERS_PATH = '/api/suppliers';
  var ME_PATH = '/api/auth/me';

  var EM_DASH = '\u2014';
  // The thing the minimums read's line names; Shared.loadErrorText
  // writes the line.
  var MIN_LOAD_WHAT = 'the order minimums';
  var MIN_EMPTY_NOTE = 'No order minimums are stored.';
  // The thing the suppliers read's line names; Shared.loadErrorText
  // writes the line.
  var SUPPLIERS_LOAD_WHAT = 'the suppliers';
  var MIN_INVALID_MESSAGE = 'Choose a supplier and an amount above 0.';
  var MIN_SAVE_FAILED = 'The minimum could not be saved.';
  var MIN_REMOVE_FAILED = 'The minimum could not be removed.';
  // The largest amount the API stores: 1,000,000,000,000.
  var MIN_AMOUNT_MAX = 1000000000000;

  // The Order minimums section's own state: the newest answer (an
  // array of stored minimums), the newest failure and a pending
  // flag. The read rides every load of the screen, like the risk
  // and second-sources reads, so a window change re-fetches only
  // the performance answer and leaves it alone; sign-out clears it.
  var minState = {
    answer: null,
    error: null,
    loading: false,
  };

  // The suppliers list the section labels its rows and the form's
  // options from: the newest GET /api/suppliers answer (an array),
  // the newest failure and a pending flag. A failed read leaves the
  // Supplier column showing codes; sign-out clears it.
  var suppliersState = {
    answer: null,
    error: null,
    loading: false,
  };

  // Whether the viewer is an admin, read from GET /api/auth/me's
  // roles exactly as app/js/buffers.js reads them: only a positive
  // answer with "admin" in the user's roles shows the form and the
  // rows' Remove buttons; an unknown or failed read fails closed.
  var minAdmin = false;

  // The admin form's own state: the chosen option's value, the
  // amount input's text, the save/remove pending flags and the
  // message line's text and kind. It survives a re-render (a window
  // change); sign-out clears it.
  var minFormState = {
    chosen: '',
    amountText: '',
    saving: false,
    removingId: null,
    message: null,
  };

  // The section's request-sequence guards: only the newest answer
  // renders; a reset drops the answers still out the door.
  var minSeq = 0; // the order-minimums list fetches
  var suppliersSeq = 0; // the suppliers fetches
  var meSeq = 0; // the admin reads
  var writeGen = 0; // the save/remove answers: a reset drops them

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // The view's render, bound by attach before the panel is called:
  // the moved code calls the name it did in the view.
  var render = null;

  /* --------------------- the order-minimums helpers -------------------- */

  // One key per (source_system, supplier_code) pair: both sides
  // stringified the same way and percent-encoded, so a key can
  // never hold a delimiter of its own. The suppliers label map,
  // the section's rows and the form's options all key off it.
  function supplierKey(entry) {
    return (
      encodeURIComponent(String(entry.source_system)) +
      '/' +
      encodeURIComponent(String(entry.supplier_code))
    );
  }

  // A supplier's label: its name, else its vendor_code, else its
  // supplier_code; an empty string when the entry carries none.
  function supplierLabel(entry) {
    return (
      nonEmptyString(entry.name) ||
      nonEmptyString(entry.vendor_code) ||
      nonEmptyString(entry.supplier_code) ||
      ''
    );
  }

  // The label map of the suppliers answer: one entry per well-formed
  // row, keyed by supplierKey. An empty map while the read is out or
  // failed — the Supplier column then falls back to codes.
  function supplierMap() {
    var map = {};
    if (!Array.isArray(suppliersState.answer)) {
      return map;
    }
    for (var i = 0; i < suppliersState.answer.length; i++) {
      var entry = suppliersState.answer[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue; // a malformed entry never breaks the map
      }
      map[supplierKey(entry)] = supplierLabel(entry);
    }
    return map;
  }

  // The suppliers entry a chosen form option stands for, by the
  // option's key; null when the settled list carries no such entry —
  // a choice the list no longer carries is a choice of nothing.
  function chosenSupplierEntry() {
    if (minFormState.chosen === '' || !Array.isArray(suppliersState.answer)) {
      return null;
    }
    for (var i = 0; i < suppliersState.answer.length; i++) {
      var entry = suppliersState.answer[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue;
      }
      if (supplierKey(entry) === minFormState.chosen) {
        return entry;
      }
    }
    return null;
  }

  // A well-formed minimums row: an object (never an array or a bare
  // value) carrying every field a cell or the Remove button reads.
  // Anything else is a malformed row.
  function minimumRowValid(row) {
    return (
      row &&
      typeof row === 'object' &&
      !Array.isArray(row) &&
      isNumber(row.id) &&
      typeof row.source_system === 'string' &&
      typeof row.supplier_code === 'string' &&
      isNumber(row.amount) &&
      typeof row.updated_at === 'string' &&
      typeof row.updated_by === 'string'
    );
  }

  // A well-formed list answer: an array of well-formed rows.
  // Anything else — and an array carrying a malformed row — is a
  // failed read.
  function minimumsAnswerValid(payload) {
    if (!Array.isArray(payload)) {
      return false;
    }
    for (var i = 0; i < payload.length; i++) {
      if (!minimumRowValid(payload[i])) {
        return false;
      }
    }
    return true;
  }

  // A dollar figure with cents and thousands separators (2500 ->
  // "$2,500.00"); an em dash when the value is not a finite number.
  function dollarsCents(amount) {
    if (!isNumber(amount)) {
      return EM_DASH;
    }
    return (
      '$' +
      amount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  // The amount input's text as a savable number: a finite number
  // above 0 and at most MIN_AMOUNT_MAX; null when the text is empty,
  // not a number, or outside the range.
  function parseAmount(text) {
    if (typeof text !== 'string' || text.trim() === '') {
      return null;
    }
    var value = Number(text);
    if (!isFinite(value) || value <= 0 || value > MIN_AMOUNT_MAX) {
      return null;
    }
    return value;
  }

  // The stored minimum for a chosen form option, by the option's
  // key; null when the settled list carries no such row.
  function storedMinimumFor(chosen) {
    if (chosen === '' || !Array.isArray(minState.answer)) {
      return null;
    }
    for (var i = 0; i < minState.answer.length; i++) {
      var row = minState.answer[i];
      if (row && supplierKey(row) === chosen) {
        return row;
      }
    }
    return null;
  }

  /* ------------------------------ loading ------------------------------ */

  // The order-minimums read: one GET /api/supplier-order-minimums
  // per load of the screen (the view's activation), in the same load
  // call as the risk and second-sources reads. A sequence guard
  // renders only the newest answer — one arriving after sign-out
  // (reset bumped minSeq) or after a newer load is discarded. A
  // failed or malformed answer — anything but an array of
  // well-formed rows — shows the section's own error and renders no
  // rows.
  function loadMinimums() {
    minSeq += 1;
    var mySeq = minSeq;
    minState.loading = true;
    minState.error = null;
    render();
    global.Api.get(MIN_PATH).then(
      function (payload) {
        if (mySeq !== minSeq) {
          return; // sign-out or a newer load: this answer is stale
        }
        minState.loading = false;
        if (!minimumsAnswerValid(payload)) {
          minState.answer = null;
          minState.error = { status: 0, message: global.Shared.loadErrorText(MIN_LOAD_WHAT, null) };
        } else {
          minState.answer = payload;
        }
        render();
      },
      function (error) {
        if (mySeq !== minSeq) {
          return;
        }
        minState.loading = false;
        minState.answer = null;
        minState.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: global.Shared.loadErrorText(MIN_LOAD_WHAT, error),
        };
        render();
      }
    );
  }

  // The suppliers read: one GET /api/suppliers per load of the
  // screen, beside the order-minimums read. The section labels its
  // rows and the form's options from the answer, in its order; a
  // failed or malformed answer (anything but an array) shows the
  // form's own message and leaves the Supplier column showing codes.
  function loadSuppliers() {
    suppliersSeq += 1;
    var mySeq = suppliersSeq;
    suppliersState.loading = true;
    suppliersState.error = null;
    render();
    global.Api.get(SUPPLIERS_PATH).then(
      function (payload) {
        if (mySeq !== suppliersSeq) {
          return; // sign-out or a newer load: this answer is stale
        }
        suppliersState.loading = false;
        if (!Array.isArray(payload)) {
          suppliersState.answer = null;
          suppliersState.error = {
            status: 0,
            message: global.Shared.loadErrorText(SUPPLIERS_LOAD_WHAT, null),
          };
        } else {
          suppliersState.answer = payload;
        }
        // A choice the new answer no longer carries is a choice of
        // nothing: clear it so the select and the input agree.
        if (minFormState.chosen !== '' && chosenSupplierEntry() === null) {
          minFormState.chosen = '';
          minFormState.amountText = '';
        }
        render();
      },
      function (error) {
        if (mySeq !== suppliersSeq) {
          return;
        }
        suppliersState.loading = false;
        suppliersState.answer = null;
        suppliersState.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: global.Shared.loadErrorText(SUPPLIERS_LOAD_WHAT, error),
        };
        render();
      }
    );
  }

  // The admin read: one GET /api/auth/me per load of the screen,
  // reading the roles exactly as app/js/buffers.js reads them: only
  // a positive answer with "admin" in the user's roles shows the
  // form and the rows' Remove buttons; any failure fails closed.
  function loadMe() {
    meSeq += 1;
    var mySeq = meSeq;
    global.Api.get(ME_PATH).then(
      function (me) {
        if (mySeq !== meSeq) {
          return; // sign-out or a newer load: this answer is stale
        }
        minAdmin = window.Shared.isAdmin(me);
        render();
      },
      function () {
        if (mySeq !== meSeq) {
          return;
        }
        minAdmin = false; // a failed read fails closed
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  // The Order minimums section, the screen's last section, below
  // the supplier terms. While the list read is out a short
  // skeleton shows (never the word "Loading"); a failed or
  // malformed answer shows its own error and renders no rows, an
  // empty list its own note. For an admin the section ends with
  // the save form and each row carries a Remove button; for anyone
  // else neither shows.
  function minimumsSectionHtml() {
    var inner;
    if (minState.loading) {
      inner =
        '<div class="sp-minimums-skel" aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '<div class="skel sp-minimums-skel-block"></div>' +
        '</div>';
    } else if (minState.error) {
      inner =
        '<p class="sp-minimums-error" role="alert" data-testid="suppliers-minimums-error">' +
        esc(minState.error.message) +
        '</p>' +
        '<button type="button" class="btn btn-secondary sp-minimums-retry"' +
        ' data-testid="suppliers-minimums-retry">Retry</button>';
    } else if (!minState.answer || minState.answer.length === 0) {
      inner =
        '<p class="sp-minimums-empty" data-testid="suppliers-minimums-empty">' +
        esc(MIN_EMPTY_NOTE) +
        '</p>';
    } else {
      inner = minimumsTableHtml(minState.answer);
    }
    return (
      '<section class="sp-minimums" data-testid="suppliers-minimums" aria-label="Order minimums">' +
      '<h2 class="sp-minimums-heading" data-testid="suppliers-minimums-heading">Order minimums</h2>' +
      inner +
      (minAdmin ? minimumsFormHtml() : '') +
      '</section>'
    );
  }

  // The section's table: one row per stored minimum, in the
  // answer's order — the supplier's label from the suppliers
  // answer (the minimum's code when the read failed or is out),
  // the source, the amount in dollars and cents and the updated
  // line; for an admin the row ends with its Remove button.
  function minimumsTableHtml(rows) {
    var map = supplierMap();
    var body = [];
    for (var i = 0; i < rows.length; i++) {
      body.push(minimumsRowHtml(rows[i], map));
    }
    return (
      '<div class="sp-minimums-region">' +
      '<table class="sp-minimums-table" data-testid="suppliers-minimums-table">' +
      '<thead><tr>' +
      '<th scope="col">Supplier</th>' +
      '<th scope="col">Source</th>' +
      '<th scope="col" class="sp-th-num">Minimum</th>' +
      '<th scope="col">Updated</th>' +
      (minAdmin ? '<th scope="col"></th>' : '') +
      '</tr></thead>' +
      '<tbody>' +
      body.join('') +
      '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // One minimums row: the supplier's label (the suppliers answer's
  // label for the pair, else the minimum's supplier_code), the
  // source, the dollar figure and the updated line; for an admin
  // the row ends with its Remove button, disabled while its DELETE
  // is out. Every value inserted as text, never as markup.
  function minimumsRowHtml(row, map) {
    var label = map[supplierKey(row)] || nonEmptyString(row.supplier_code) || '';
    var updated = row.updated_at.slice(0, 10) + ' by ' + row.updated_by;
    var removeCell = minAdmin
      ? '<td class="sp-minimums-remove-cell">' +
        '<button type="button" class="sp-minimums-remove"' +
        ' data-testid="suppliers-minimum-remove" data-id="' +
        esc(row.id) +
        '"' +
        (minFormState.removingId === row.id ? ' disabled' : '') +
        '>Remove</button>' +
        '</td>'
      : '';
    return (
      '<tr class="sp-minimums-row" data-row="' + esc(row.id) + '"' +
      ' data-testid="suppliers-minimum-row"' +
      ' data-source-system="' + esc(row.source_system) + '"' +
      ' data-supplier-code="' + esc(row.supplier_code) + '">' +
      '<td class="sp-minimums-supplier">' + esc(label) + '</td>' +
      '<td class="sp-minimums-source">' + esc(row.source_system) + '</td>' +
      '<td class="sp-minimums-amount">' + esc(dollarsCents(row.amount)) + '</td>' +
      '<td class="sp-minimums-updated">' + esc(updated) + '</td>' +
      removeCell +
      '</tr>'
    );
  }

  // The admin's save form, below the table: the supplier select
  // (one option per suppliers entry, in the answer's order, reading
  // "<label> (<source_system>)"), the amount input, the save button
  // and the message line. A failed suppliers read shows its own
  // message with no select and no button; a suppliers read still
  // out shows a short skeleton.
  function minimumsFormHtml() {
    if (suppliersState.error) {
      return (
        '<form class="sp-minimums-form" data-testid="suppliers-minimum-form" novalidate>' +
        '<p class="sp-minimums-message is-error" role="alert"' +
        ' data-testid="suppliers-minimum-message">' +
        esc(suppliersState.error.message) +
        '</p>' +
        '<button type="button" class="btn btn-secondary sp-minimums-suppliers-retry"' +
        ' data-testid="suppliers-minimum-suppliers-retry">Retry</button>' +
        '</form>'
      );
    }
    var message = minFormState.message;
    var messageHtml =
      '<p class="sp-minimums-message' +
      (message ? ' is-' + message.kind : '') +
      '"' +
      (message && message.kind === 'error' ? ' role="alert"' : '') +
      ' data-testid="suppliers-minimum-message">' +
      esc(message ? message.text : '') +
      '</p>';
    if (suppliersState.loading && !Array.isArray(suppliersState.answer)) {
      return (
        '<form class="sp-minimums-form" data-testid="suppliers-minimum-form" novalidate>' +
        '<div class="sp-minimums-skel" aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '</div>' +
        messageHtml +
        '</form>'
      );
    }
    var options = ['<option value="">Choose a supplier</option>'];
    var entries = Array.isArray(suppliersState.answer) ? suppliersState.answer : [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue; // a malformed entry never breaks the select
      }
      var value = supplierKey(entry);
      var text =
        supplierLabel(entry) +
        ' (' +
        (nonEmptyString(entry.source_system) || '') +
        ')';
      options.push(
        '<option value="' + esc(value) + '"' +
        (value === minFormState.chosen ? ' selected' : '') + '>' +
        esc(text) +
        '</option>'
      );
    }
    return (
      '<form class="sp-minimums-form" data-testid="suppliers-minimum-form" novalidate>' +
      '<div class="sp-minimums-controls">' +
      '<select class="sp-minimums-supplier-select"' +
      ' data-testid="suppliers-minimum-supplier" aria-label="Supplier">' +
      options.join('') +
      '</select>' +
      '<input class="sp-minimums-amount-input" data-testid="suppliers-minimum-amount"' +
      ' type="number" step="0.01" min="0" inputmode="decimal"' +
      ' autocomplete="off" spellcheck="false" aria-label="Minimum amount"' +
      (minFormState.saving ? ' disabled' : '') +
      ' value="' + esc(minFormState.amountText) + '">' +
      '<button type="submit" class="btn btn-primary sp-minimums-save"' +
      ' data-testid="suppliers-minimum-save"' +
      (minFormState.saving ? ' disabled' : '') +
      '>Save minimum</button>' +
      '</div>' +
      messageHtml +
      '</form>'
    );
  }
  /* -------------------------------- events ------------------------------ */

  // The module's change handler: the section's branch, after the
  // guard on the event's target that the view's handler has.
  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'suppliers-minimum-supplier') {
      // The choice lives in module state so a re-render keeps it;
      // choosing a supplier with a stored minimum puts that amount
      // in the amount input, any other choice clears it. Nothing is
      // sent until "Save minimum" is pressed.
      minFormState.chosen = target.value || '';
      var stored = storedMinimumFor(minFormState.chosen);
      minFormState.amountText = stored ? String(stored.amount) : '';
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
    if (target.closest('[data-testid="suppliers-minimums-retry"]')) {
      loadMinimums(); // the list's own re-read, and nothing else
      return;
    }
    if (target.closest('[data-testid="suppliers-minimum-suppliers-retry"]')) {
      loadSuppliers(); // the suppliers' own re-read, and nothing else
      return;
    }
    if (target.closest('[data-testid="suppliers-minimum-remove"]')) {
      removeMinimum(event);
      return;
    }
  }

  // The amount input's text, tracked on every keystroke so a
  // re-render (a window change) restores it; it sends nothing.
  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    if (target.getAttribute('data-testid') === 'suppliers-minimum-amount') {
      minFormState.amountText = target.value;
    }
  }

  // The form's submit: the browser's own validation is suppressed
  // (novalidate), the screen's own rules decide in saveMinimum.
  function onRootSubmit(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="suppliers-minimum-form"]')) {
      event.preventDefault();
      saveMinimum();
    }
  }

  // The form's save: with no supplier chosen, or an amount that is
  // not a number above 0 and at most MIN_AMOUNT_MAX, the message
  // says so and nothing is sent. Otherwise one PUT with the chosen
  // pair and the number, the button disabled while it is out: a 200
  // names the supplier and the amount in the message and re-reads
  // the list, whose answer replaces the table; any other answer
  // fails in the message and sends nothing more. An answer that
  // lands after sign-out is dropped.
  function saveMinimum() {
    if (!minAdmin || minFormState.saving) {
      return;
    }
    var entry = chosenSupplierEntry();
    var amount = entry ? parseAmount(minFormState.amountText) : null;
    if (!entry || amount === null) {
      minFormState.message = { text: MIN_INVALID_MESSAGE, kind: 'error' };
      render();
      return;
    }
    var sourceSystem = String(entry.source_system);
    var supplierCode = String(entry.supplier_code);
    var label = supplierLabel(entry) || supplierCode;
    minFormState.saving = true;
    minFormState.message = null;
    render();
    var myGen = writeGen;
    global.Api.request(MIN_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source_system: sourceSystem,
        supplier_code: supplierCode,
        amount: amount,
      }),
    }).then(
      function () {
        if (myGen !== writeGen) {
          return; // signed out: this answer belongs to a past session
        }
        minFormState.saving = false;
        minFormState.message = {
          text:
            'Saved the minimum for ' +
            label +
            ' (' +
            sourceSystem +
            '): ' +
            dollarsCents(amount) +
            '.',
          kind: 'ok',
        };
        loadMinimums(); // the answer replaces the table
        render();
      },
      function () {
        if (myGen !== writeGen) {
          return;
        }
        minFormState.saving = false;
        minFormState.message = { text: MIN_SAVE_FAILED, kind: 'error' };
        render();
      }
    );
  }

  // A row's Remove button: one DELETE of the row's id, the button
  // disabled while it is out. A 204 names the row's supplier text
  // and source in the message and re-reads the list; any other
  // answer fails in the message and sends nothing more. An answer
  // that lands after sign-out is dropped.
  function removeMinimum(event) {
    if (!minAdmin || minFormState.removingId !== null) {
      return;
    }
    var button = event.target.closest('[data-testid="suppliers-minimum-remove"]');
    var row = button ? button.closest('[data-testid="suppliers-minimum-row"]') : null;
    if (!row) {
      return;
    }
    var rowId = parseInt(button.getAttribute('data-id'), 10);
    if (!isFinite(rowId) || rowId <= 0) {
      return; // no usable row id: nothing to remove
    }
    var supplierCell = row.querySelector('.sp-minimums-supplier');
    var supplierText = supplierCell ? supplierCell.textContent : '';
    var sourceSystem = row.getAttribute('data-source-system') || '';
    minFormState.removingId = rowId;
    minFormState.message = null;
    render();
    var myGen = writeGen;
    global.Api.request(MIN_PATH + '/' + encodeURIComponent(rowId), {
      method: 'DELETE',
    }).then(
      function () {
        if (myGen !== writeGen) {
          return; // signed out: this answer belongs to a past session
        }
        minFormState.removingId = null;
        minFormState.message = {
          text:
            'Removed the minimum for ' +
            supplierText +
            ' (' +
            sourceSystem +
            ').',
          kind: 'ok',
        };
        loadMinimums(); // the removed row leaves the table
        render();
      },
      function () {
        if (myGen !== writeGen) {
          return;
        }
        minFormState.removingId = null;
        minFormState.message = { text: MIN_REMOVE_FAILED, kind: 'error' };
        render();
      }
    );
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render to the module variable of the same name,
  // then add the module's four listeners to the host's root
  // element.
  function attach(host) {
    render = host.render;
    host.rootEl.addEventListener('change', onRootChange);
    host.rootEl.addEventListener('click', onRootClick);
    host.rootEl.addEventListener('input', onRootInput);
    host.rootEl.addEventListener('submit', onRootSubmit);
  }

  // The section's reads for a load of the screen, in the order the
  // view used to call them: the list, the suppliers and the admin
  // flag.
  function load() {
    loadMinimums();
    loadSuppliers();
    loadMe();
  }

  // The section's part of the view's reset: the four sequences move
  // on by one, and the section's state blanks with the values the
  // view's reset used. It does not render.
  function reset() {
    minSeq += 1;
    suppliersSeq += 1;
    meSeq += 1;
    writeGen += 1;
    minState.answer = null;
    minState.error = null;
    minState.loading = false;
    suppliersState.answer = null;
    suppliersState.error = null;
    suppliersState.loading = false;
    minAdmin = false;
    minFormState.chosen = '';
    minFormState.amountText = '';
    minFormState.saving = false;
    minFormState.removingId = null;
    minFormState.message = null;
  }

  // The view lists its panels by name and looks this one up as
  // "minimums". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SuppliersPanels = global.SuppliersPanels || {};
  if (!global.SuppliersPanels.minimums) {
    global.SuppliersPanels.minimums = {
      attach: attach,
      render: minimumsSectionHtml,
      load: load,
      reset: reset,
    };
  }
})(window);
