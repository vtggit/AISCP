// AIERP planner screen — the Demand view's "Demand signals" panel:
// a section of the Demand view's detail pane (#/demand,
// app/js/demand.js) in a module of its own, loaded right before the
// view. It registers itself on window.DemandPanels under its name,
// "signals", as an object with six functions — attach(host); render(),
// which returns the section's HTML; reset() and closeForms();
// click(target) and input(target), each answering true when the event
// was the section's. At boot, once the view has found #demand-root
// and added its listeners, the view attaches the panel with one host
// object: the view's state (the panel's fields live there), rootEl,
// EM_DASH, QUANTITY_PATTERN, render, startDetailLoad and stillOn,
// plus the two functions of the write sequence the panel shares with
// the view's own forms — nextWriteSeq() bumps the view's writeSeq
// and returns it, writeSeqNow() returns it. The view calls the panel
// where it called the section: its render() after "Current overrides"
// in the detail, its reset() where it used to reset the section (a
// new choice, a new filter, sign-out), its closeForms() where it used
// to clear the section's form fields, and its click and input from
// the root's event handlers, which stop at the first answer of true.
//
// The "Demand signals" section sits after "Current overrides" in the
// detail pane: its "Show signals" button fetches
// GET /api/demand-signals for the chosen item-site on demand only —
// opening a detail sends no signals request — and from the click
// until the answer lands, the section shows skeleton rows, with no
// text, and is marked busy, in place of the list, a note or an
// earlier failure. The button reads
// "Refresh signals" once an answer has landed (a success or a
// failure). The answer's signals list in a table (Kind, From, To,
// Units, Reason, Added by), "No demand signals for this item-site."
// with none; a failed read — a rejection or an answer that is not a
// list — shows the "Couldn't load the demand signals" line
// Shared.loadErrorText writes, with the read's own message when
// there is one, and a Retry that sends the read again, as the
// button does; an admin also gets an "Add signal" form (kind, dates,
// units, reason — POST /api/demand-signals) and a per-row "Withdraw"
// form (POST /api/demand-signals/<id>/withdraw), and a save's or a
// withdrawal's success reloads the signals and the detail for the
// same item-site.
// Choosing another item-site clears the section back to "Show
// signals" and discards an answer for the earlier pair; sign-out
// clears it too.
//
// The panel's fields, on the view's state (issue #965): fetched on
// demand only — the list for the chosen item-site, its load, the
// button's "an answer has landed" flag, the open add/withdraw forms
// with their drafts and refusals, and the send flags. All of it
// survives re-renders and is cleared by sign-out.
//
//   signals: the signals list for the chosen item-site
//   signalsLoading: its request still in flight
//   signalsError: the section's line when the read failed, null otherwise
//   signalsTried: an answer (success or failure) has landed
//   signalFormOpen: the "Add signal" form is open
//   signalDraft: { kind, start, end, quantity, reason } typed in it
//   signalError: the server's refusal shown in that form
//   sendingSignal: its save request is out
//   openSignalWithdraw: the signal id its withdrawal form sits under
//   signalWithdrawDraft: { reason } typed in that form
//   signalWithdrawError: the server's refusal shown in that form
//   sendingSignalWithdraw: its withdrawal request is out
(function (global) {
  'use strict';

  // The "Demand signals" section's states (issue #965): the empty
  // answer, and the request failed. While the request is in flight
  // the section shows skeleton rows, with no text.
  var SIGNALS_EMPTY = 'No demand signals for this item-site.';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the section's line from it.
  var SIGNALS_LOAD_WHAT = 'the demand signals';
  // The signal's refusal the add/withdraw forms show: the 403 reads
  // the admin sentence, any other failure the generic one.
  var SIGNAL_NOT_ADMIN = 'Only an admin can change demand signals.';
  var SIGNAL_SAVE_FAILED = 'The signal could not be saved.';
  var signalsSeq = 0; // a signals answer after a newer choice is ignored

  var esc = window.Shared.esc;
  var units = window.Shared.wholeNumber;

  // The view's names, bound by attach before the panel is called: the
  // panel reads and clears the view's state, renders through the
  // view's render, and shares its write sequence.
  var state = null;
  var rootEl = null;
  var EM_DASH = null;
  var QUANTITY_PATTERN = null;
  var render = null;
  var startDetailLoad = null;
  var stillOn = null;
  var nextWriteSeq = null;
  var writeSeqNow = null;

  // Bind the host's names to module variables of the same names, then
  // set the fields through resetSignalsState.
  function attach(host) {
    state = host.state;
    rootEl = host.rootEl;
    EM_DASH = host.EM_DASH;
    QUANTITY_PATTERN = host.QUANTITY_PATTERN;
    render = host.render;
    startDetailLoad = host.startDetailLoad;
    stillOn = host.stillOn;
    nextWriteSeq = host.nextWriteSeq;
    writeSeqNow = host.writeSeqNow;
    resetSignalsState();
  }

  /* ------------------------------ render ------------------------------ */

  // The "Demand signals" section of the detail pane, after "Current
  // overrides" (issue #965): the on-demand button — "Show signals"
  // until an answer has landed, "Refresh signals" after a success or
  // a failure — the admin's "Add signal" button, and the skeleton
  // rows the section shows, marked busy, until the answer lands, or
  // the list, the empty note or the failed section: the "Couldn't
  // load the demand signals" line in its span and a Retry that sends
  // the read again, as the button does. The fetch is on demand only:
  // opening a detail sends no signals request.
  function renderSignals() {
    var admin = state.admin === true;
    var parts = [
      '<section class="d-section d-signals-section" data-testid="demand-signals" ' +
        'aria-label="Demand signals"' +
        (state.signalsLoading ? ' aria-busy="true"' : '') +
        '>',
      '<h3>Demand signals</h3>',
      '<div class="d-signals">',
      '<div class="d-signals-toolbar">' +
        '<button type="button" class="d-ovr-btn" data-testid="demand-signals-show">' +
          esc(state.signalsTried ? 'Refresh signals' : 'Show signals') +
        '</button>' +
        (admin
          ? '<button type="button" class="d-ovr-btn" data-testid="demand-signal-add">Add signal</button>'
          : '') +
      '</div>',
    ];
    if (state.signalFormOpen) {
      parts.push(signalFormHtml());
    }
    if (state.signalsError) {
      parts.push(
        '<p class="d-signals-note d-signals-error-note" data-testid="demand-signals-error" role="alert">' +
          '<span class="d-signals-msg">' + esc(state.signalsError) + '</span> ' +
          '<button type="button" class="btn btn-secondary" data-testid="demand-signals-retry">Retry</button>' +
        '</p>'
      );
    } else if (state.signalsLoading) {
      parts.push(signalsSkeletonHtml());
    } else if (state.signals !== null) {
      var rows = Array.isArray(state.signals) ? state.signals : [];
      if (!rows.length) {
        parts.push(
          '<p class="d-signals-note" data-testid="demand-signals-empty">' +
            esc(SIGNALS_EMPTY) +
          '</p>'
        );
      } else {
        parts.push(renderSignalsTable(rows, admin));
      }
    }
    parts.push('</div></section>');
    return parts.join('');
  }

  // The signals table: one row per signal in the answer's order, the
  // columns Kind, From, To, Units, Reason and Added by — and, for an
  // admin, a Withdraw button per row. The table scrolls inside its
  // own region, so a wide table never scrolls the page sideways.
  function renderSignalsTable(rows, admin) {
    var body = '';
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i] && typeof rows[i] === 'object' ? rows[i] : {};
      var id = row.id == null ? '' : String(row.id);
      body +=
        '<tr class="d-signal" data-testid="demand-signal" data-signal-id="' + esc(id) + '">' +
          '<td class="d-sig-kind">' + esc(signalKindLabel(row.kind)) + '</td>' +
          '<td class="d-sig-date">' +
            esc(row.start_date == null ? EM_DASH : String(row.start_date)) +
          '</td>' +
          '<td class="d-sig-date">' +
            esc(row.end_date == null ? EM_DASH : String(row.end_date)) +
          '</td>' +
          '<td class="d-sig-units">' + esc(units(row.quantity)) + '</td>' +
          '<td class="d-sig-reason">' + esc(row.reason == null ? EM_DASH : String(row.reason)) + '</td>' +
          '<td class="d-sig-by">' +
            esc(row.created_by_name == null ? EM_DASH : String(row.created_by_name)) +
          '</td>' +
          (admin
            ? '<td class="d-p-act">' +
              '<button type="button" class="d-ovr-btn" data-testid="demand-signal-withdraw" ' +
              'data-signal-id="' + esc(id) + '">Withdraw</button>' +
            '</td>'
            : '') +
        '</tr>';
      if (admin && state.openSignalWithdraw === id) {
        body += signalWithdrawFormHtml();
      }
    }
    return (
      '<div class="d-signals-scroll">' +
        '<table class="d-signals-table" data-testid="demand-signals-table">' +
          '<thead><tr>' +
            '<th scope="col">Kind</th>' +
            '<th scope="col">From</th>' +
            '<th scope="col">To</th>' +
            '<th scope="col" class="d-th-num">Units</th>' +
            '<th scope="col">Reason</th>' +
            '<th scope="col">Added by</th>' +
            (admin ? '<th scope="col" class="d-h-act">Action</th>' : '') +
          '</tr></thead>' +
          '<tbody>' +
            body +
          '</tbody>' +
        '</table>' +
      '</div>'
    );
  }

  // The section's drawing while its read is out: three skeleton
  // rows, no text, hidden from the readers — the section's
  // aria-busy carries the news.
  function signalsSkeletonHtml() {
    return (
      '<div class="d-signals-skel" data-testid="demand-signals-loading" ' +
        'aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '<div class="skel skel-line skel-wide"></div>' +
        '<div class="skel skel-line"></div>' +
      '</div>'
    );
  }

  // The "Add signal" form: the kind (defaulting to Promotion), the
  // period's dates, the units and the reason. Save is disabled until
  // both dates are set, the end is not before the start, the units
  // are a number above 0 and the reason is not blank — and while its
  // request is out.
  function signalFormHtml() {
    var draft =
      state.signalDraft || { kind: 'promotion', start: '', end: '', quantity: '', reason: '' };
    var kinds = [
      ['promotion', 'Promotion'],
      ['deal', 'Deal'],
      ['event', 'Event'],
    ];
    var options = '';
    for (var i = 0; i < kinds.length; i++) {
      options +=
        '<option value="' + kinds[i][0] + '"' +
        (String(draft.kind) === kinds[i][0] ? ' selected' : '') + '>' +
        esc(kinds[i][1]) +
        '</option>';
    }
    return (
      '<div class="d-signal-form" data-testid="demand-signal-form">' +
        '<div class="d-ovr-fields">' +
          '<label class="d-ovr-field">' +
            '<span class="d-ovr-label">Kind</span>' +
            '<select data-testid="demand-signal-kind">' + options + '</select>' +
          '</label>' +
          '<label class="d-ovr-field">' +
            '<span class="d-ovr-label">From</span>' +
            '<input type="date" data-testid="demand-signal-start" value="' +
            esc(draft.start) + '">' +
          '</label>' +
          '<label class="d-ovr-field">' +
            '<span class="d-ovr-label">To</span>' +
            '<input type="date" data-testid="demand-signal-end" value="' +
            esc(draft.end) + '">' +
          '</label>' +
          '<label class="d-ovr-field">' +
            '<span class="d-ovr-label">Units</span>' +
            '<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" ' +
              'data-testid="demand-signal-quantity" value="' + esc(draft.quantity) + '">' +
          '</label>' +
          '<label class="d-ovr-field d-ovr-field-wide">' +
            '<span class="d-ovr-label">Reason</span>' +
            '<input type="text" autocomplete="off" ' +
              'data-testid="demand-signal-reason" value="' + esc(draft.reason) + '">' +
          '</label>' +
        '</div>' +
        '<p class="d-ovr-form-error" data-testid="demand-signal-error" role="alert">' +
          (state.signalError ? esc(state.signalError) : '') +
        '</p>' +
        '<div class="d-ovr-actions">' +
          '<button type="button" class="btn btn-primary" data-testid="demand-signal-save"' +
            (signalSaveDisabled() ? ' disabled' : '') + '>Save</button>' +
          '<button type="button" class="btn btn-secondary" data-testid="demand-signal-cancel">Cancel</button>' +
        '</div>' +
      '</div>'
    );
  }

  // The withdrawal form, the row under the signal it withdraws: only
  // the reason — the period and the quantity come from the stored
  // signal.
  function signalWithdrawFormHtml() {
    var draft = state.signalWithdrawDraft || { reason: '' };
    return (
      '<tr class="d-signal-form-row" data-signal-id="' +
      esc(state.openSignalWithdraw == null ? '' : String(state.openSignalWithdraw)) +
      '">' +
        '<td colspan="' + (state.admin === true ? 7 : 6) + '">' +
          '<div class="d-signal-withdraw-form" data-testid="demand-signal-withdraw-form">' +
            '<label class="d-ovr-field d-ovr-field-wide">' +
              '<span class="d-ovr-label">Reason</span>' +
              '<input type="text" autocomplete="off" ' +
                'data-testid="demand-signal-withdraw-reason" value="' + esc(draft.reason) + '">' +
            '</label>' +
            '<p class="d-ovr-form-error" data-testid="demand-signal-error" role="alert">' +
              (state.signalWithdrawError ? esc(state.signalWithdrawError) : '') +
            '</p>' +
            '<div class="d-ovr-actions">' +
              '<button type="button" class="btn btn-primary" data-testid="demand-signal-withdraw-confirm"' +
                (signalWithdrawSaveDisabled() ? ' disabled' : '') +
                '>Confirm withdrawal</button>' +
              '<button type="button" class="btn btn-secondary" ' +
                'data-testid="demand-signal-withdraw-cancel">Cancel</button>' +
            '</div>' +
          '</div>' +
        '</td>' +
      '</tr>'
    );
  }

  /* ------------------------ demand signals #965 ---------------------- */

  // Clear the signals section of the chosen item-site: back to
  // "Show signals", no list, no error, no open form — and an answer
  // for the earlier pair stale.
  function resetSignalsState() {
    state.signals = null;
    state.signalsLoading = false;
    state.signalsError = null;
    state.signalsTried = false;
    state.signalFormOpen = false;
    state.signalDraft = null;
    state.signalError = null;
    state.sendingSignal = false;
    state.openSignalWithdraw = null;
    state.signalWithdrawDraft = null;
    state.signalWithdrawError = null;
    state.sendingSignalWithdraw = false;
    signalsSeq += 1;
  }

  // GET /api/demand-signals for the chosen item-site, through the
  // shared API layer, on demand only: the section's button and the
  // failed section's Retry are the triggers, and so are a save's and
  // a withdrawal's success. The detail never waits for the answer; an
  // answer after another item-site has been chosen changes nothing on
  // screen; an answer that is not a list is a failed read, and a
  // failed read — it or a rejection — leaves the section's line on
  // screen and the button reading "Refresh signals" — it does not
  // reset it to "Show signals".
  function startSignalsLoad(item, site) {
    if (item == null || site == null) {
      return;
    }
    state.signals = null;
    state.signalsError = null;
    state.signalsLoading = true;
    var seq = ++signalsSeq;
    var path =
      '/api/demand-signals?item_code=' +
      encodeURIComponent(String(item)) +
      '&site_code=' +
      encodeURIComponent(String(site));
    global.Api.get(path).then(
      function (payload) {
        if (seq !== signalsSeq) {
          return; // another item-site was chosen in the meantime
        }
        state.signalsLoading = false;
        state.signalsTried = true;
        // A list is the answer; anything else is a failed read.
        if (Array.isArray(payload)) {
          state.signals = payload;
        } else {
          state.signalsError = global.Shared.loadErrorText(SIGNALS_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (seq !== signalsSeq) {
          return;
        }
        state.signalsLoading = false;
        state.signalsTried = true;
        state.signalsError = global.Shared.loadErrorText(SIGNALS_LOAD_WHAT, error);
        render();
      }
    );
  }

  // "promotion" -> "Promotion" (the table's Kind column and the add
  // form's select); an unknown kind is capitalised, never raw markup.
  var SIGNAL_KINDS = { promotion: 'Promotion', deal: 'Deal', event: 'Event' };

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

  // A number above 0, and nothing else: empty, blank, zero, negative,
  // non-numeric or control-character junk all refuse.
  function parseSignalQuantity(text) {
    var trimmed = String(text == null ? '' : text).trim();
    if (!QUANTITY_PATTERN.test(trimmed)) {
      return null;
    }
    var num = Number(trimmed);
    if (!isFinite(num) || num <= 0) {
      return null;
    }
    return num;
  }

  // A YYYY-MM-DD date the browser's date field sends.
  var ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  function isIsoDate(value) {
    var text = String(value == null ? '' : value).trim();
    return ISO_DATE_PATTERN.test(text) && !isNaN(Date.parse(text));
  }

  // The add form's draft: both dates set, the end not before the
  // start, the units a number above 0 and the reason not blank.
  function signalDraftValid(draft) {
    if (!draft) {
      return false;
    }
    var start = String(draft.start == null ? '' : draft.start).trim();
    var end = String(draft.end == null ? '' : draft.end).trim();
    return (
      String(draft.kind == null ? '' : draft.kind) !== '' &&
      isIsoDate(start) &&
      isIsoDate(end) &&
      end >= start &&
      parseSignalQuantity(draft.quantity) !== null &&
      String(draft.reason == null ? '' : draft.reason).trim() !== ''
    );
  }

  function signalSaveDisabled() {
    return state.sendingSignal || !signalDraftValid(state.signalDraft);
  }

  function signalWithdrawSaveDisabled() {
    return (
      state.sendingSignalWithdraw ||
      !state.signalWithdrawDraft ||
      String(state.signalWithdrawDraft.reason == null ? '' : state.signalWithdrawDraft.reason).trim() ===
        ''
    );
  }

  // The refusal the signal forms show: a 409 or a 422 carries the
  // server's detail, a 403 the admin sentence, anything else the
  // generic one.
  function signalErrorText(error) {
    var status = error && typeof error.status === 'number' ? error.status : null;
    if (status === 409 || status === 422) {
      return error && error.message
        ? String(error.message)
        : SIGNAL_SAVE_FAILED;
    }
    if (status === 403) {
      return SIGNAL_NOT_ADMIN;
    }
    return SIGNAL_SAVE_FAILED;
  }

  // Open the "Add signal" form (admin only). One signals form is open
  // at a time: opening it closes any open withdrawal form.
  function openSignalForm() {
    if (state.admin !== true || !state.detail) {
      return;
    }
    state.signalFormOpen = true;
    state.signalDraft = { kind: 'promotion', start: '', end: '', quantity: '', reason: '' };
    state.signalError = null;
    state.openSignalWithdraw = null;
    state.signalWithdrawDraft = null;
    state.signalWithdrawError = null;
    render();
  }

  // Open the withdrawal form under one signal row (admin only).
  function openSignalWithdrawForm(id) {
    if (state.admin !== true || id == null || String(id) === '' || !state.detail) {
      return;
    }
    state.openSignalWithdraw = String(id);
    state.signalWithdrawDraft = { reason: '' };
    state.signalWithdrawError = null;
    state.signalFormOpen = false;
    state.signalDraft = null;
    state.signalError = null;
    render();
  }

  // Close whichever signals form is open, with nothing sent. Bumping
  // the write sequence makes a request still in flight stale: its
  // answer changes nothing on screen.
  function closeSignalForms() {
    state.signalFormOpen = false;
    state.signalDraft = null;
    state.signalError = null;
    state.sendingSignal = false;
    state.openSignalWithdraw = null;
    state.signalWithdrawDraft = null;
    state.signalWithdrawError = null;
    state.sendingSignalWithdraw = false;
    nextWriteSeq();
  }

  // The section's Cancel buttons: close whichever signals form is
  // open, with nothing sent.
  function cancelSignalForms() {
    closeSignalForms();
  }

  // Save the open "Add signal" form: POST /api/demand-signals with
  // the kind, the chosen item-site, the period's dates, the units and
  // the trimmed reason. The send button is disabled while the request
  // is out, so a double click sends one request. On success the form
  // closes and the signals and the detail load again for the same
  // item-site, so the periods table shows the new effective
  // forecast. On a refusal the form stays open with what was typed
  // and the mapped message shows in it. An answer after another
  // item-site has been chosen changes nothing on screen.
  function submitSignal() {
    if (
      state.admin !== true ||
      state.sendingSignal ||
      !state.signalFormOpen ||
      !signalDraftValid(state.signalDraft) ||
      !state.detail
    ) {
      return;
    }
    var draft = state.signalDraft;
    var quantity = parseSignalQuantity(draft.quantity);
    var reason = String(draft.reason).trim();
    if (quantity === null || reason === '') {
      return;
    }
    var owner = { item: state.detail.item_code, site: state.detail.site_code };
    var seq = nextWriteSeq();
    state.sendingSignal = true;
    state.signalError = null;
    render();
    global.Api.request(
      '/api/demand-signals',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: String(draft.kind),
          item_code: owner.item,
          site_code: owner.site,
          start_date: String(draft.start).trim(),
          end_date: String(draft.end).trim(),
          quantity: quantity,
          reason: reason,
        }),
      }
    ).then(
      function () {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return; // another item-site was chosen in the meantime
        }
        state.sendingSignal = false;
        state.signalFormOpen = false;
        state.signalDraft = null;
        state.signalError = null;
        startSignalsLoad(owner.item, owner.site);
        startDetailLoad(owner.item, owner.site);
        render();
      },
      function (error) {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingSignal = false;
        state.signalError = signalErrorText(error);
        render();
      }
    );
  }

  // Withdraw the signal the open withdrawal form sits under:
  // POST /api/demand-signals/<id>/withdraw with the trimmed reason.
  // Same shape as a save: disabled while out, the mapped refusal in
  // the form with what was typed, a stale answer changes nothing.
  function submitSignalWithdraw() {
    if (
      state.admin !== true ||
      state.sendingSignalWithdraw ||
      state.openSignalWithdraw == null ||
      !state.detail
    ) {
      return;
    }
    var draft = state.signalWithdrawDraft || {};
    var reason = String(draft.reason == null ? '' : draft.reason).trim();
    if (reason === '') {
      return;
    }
    var rows = Array.isArray(state.signals) ? state.signals : [];
    var found = null;
    for (var i = 0; i < rows.length; i++) {
      if (
        rows[i] &&
        typeof rows[i] === 'object' &&
        String(rows[i].id) === state.openSignalWithdraw
      ) {
        found = rows[i];
        break;
      }
    }
    if (!found || found.id == null) {
      return;
    }
    var owner = { item: state.detail.item_code, site: state.detail.site_code };
    var rowId = String(found.id);
    var seq = nextWriteSeq();
    state.sendingSignalWithdraw = true;
    state.signalWithdrawError = null;
    render();
    global.Api.request(
      '/api/demand-signals/' + encodeURIComponent(rowId) + '/withdraw',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason }),
      }
    ).then(
      function () {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingSignalWithdraw = false;
        state.openSignalWithdraw = null;
        state.signalWithdrawDraft = null;
        state.signalWithdrawError = null;
        startSignalsLoad(owner.item, owner.site);
        startDetailLoad(owner.item, owner.site);
        render();
      },
      function (error) {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingSignalWithdraw = false;
        state.signalWithdrawError = signalErrorText(error);
        render();
      }
    );
  }

  /* -------------------------------- events ------------------------------ */

  // The view's root click handler offers each target it does not take
  // to the panels in the view's panel order; the section's branches
  // answer true — the event was the section's — and the walk stops.
  function onPanelClick(target) {
    // The on-demand button and the failed section's Retry: the
    // signals read, sent — the Retry does what the button does.
    if (
      target.closest('[data-testid="demand-signals-show"], [data-testid="demand-signals-retry"]')
    ) {
      if (state.selected) {
        startSignalsLoad(state.selected.item, state.selected.site);
        // The request is in flight: draw the skeleton rows now, the
        // section marked busy, in place of the list, a note or an
        // earlier failure, instead of leaving the last drawing until
        // the answer redraws.
        render();
      }
      return true;
    }
    if (target.closest('[data-testid="demand-signal-add"]')) {
      openSignalForm();
      return true;
    }
    if (target.closest('[data-testid="demand-signal-cancel"]')) {
      cancelSignalForms();
      render();
      return true;
    }
    if (target.closest('[data-testid="demand-signal-save"]')) {
      submitSignal();
      return true;
    }
    var signalWithdrawOpen = target.closest('[data-testid="demand-signal-withdraw"]');
    if (signalWithdrawOpen) {
      openSignalWithdrawForm(signalWithdrawOpen.getAttribute('data-signal-id'));
      return true;
    }
    if (target.closest('[data-testid="demand-signal-withdraw-cancel"]')) {
      cancelSignalForms();
      render();
      return true;
    }
    if (target.closest('[data-testid="demand-signal-withdraw-confirm"]')) {
      submitSignalWithdraw();
      return true;
    }
    return false;
  }

  // The view's root input handler does the same with the section's
  // draft fields.
  function onPanelInput(target) {
    var testid = target.getAttribute('data-testid');
    if (testid === 'demand-signal-kind') {
      if (!state.signalFormOpen || !state.signalDraft) {
        return true;
      }
      state.signalDraft.kind = target.value;
      return true;
    }
    if (
      testid === 'demand-signal-start' ||
      testid === 'demand-signal-end' ||
      testid === 'demand-signal-quantity' ||
      testid === 'demand-signal-reason'
    ) {
      if (!state.signalFormOpen || !state.signalDraft) {
        return true;
      }
      if (testid === 'demand-signal-start') {
        state.signalDraft.start = target.value;
      } else if (testid === 'demand-signal-end') {
        state.signalDraft.end = target.value;
      } else if (testid === 'demand-signal-quantity') {
        state.signalDraft.quantity = target.value;
      } else {
        state.signalDraft.reason = target.value;
      }
      var signalSave = rootEl.querySelector('[data-testid="demand-signal-save"]');
      if (signalSave) {
        signalSave.disabled = signalSaveDisabled();
      }
      return true;
    }
    if (testid === 'demand-signal-withdraw-reason') {
      if (state.openSignalWithdraw == null || !state.signalWithdrawDraft) {
        return true;
      }
      state.signalWithdrawDraft.reason = target.value;
      var signalConfirm = rootEl.querySelector('[data-testid="demand-signal-withdraw-confirm"]');
      if (signalConfirm) {
        signalConfirm.disabled = signalWithdrawSaveDisabled();
      }
      return true;
    }
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "signals". A second registration of the same name is a no-op: the
  // first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection never
  // replaces the object the view attached and never raises a page
  // error.
  global.DemandPanels = global.DemandPanels || {};
  if (!global.DemandPanels.signals) {
    global.DemandPanels.signals = {
      attach: attach,
      render: renderSignals,
      reset: resetSignalsState,
      closeForms: closeSignalForms,
      click: onPanelClick,
      input: onPanelInput,
    };
  }
})(window);
