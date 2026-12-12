// AIERP planner screen — the Demand view's "Current overrides" panel:
// a section of the Demand view's detail pane (#/demand,
// app/js/demand.js) in a module of its own, loaded right before the
// view. It registers itself on window.DemandPanels under its name,
// "overrides", as an object with nine functions — attach(host);
// render(detail), which takes the detail the pane renders and returns
// the section's HTML; reset() and closeForms(); click(target) and
// input(target), each answering true when the event was the
// section's; load(item, site), which starts the section's read for
// the chosen item-site; and the two functions the view's "Forecast
// periods" table calls for each of its rows, periodAction(bucket),
// whose HTML goes in the row's "Action" cell, and periodForm(bucket),
// whose HTML follows the row while the override form is open under
// that bucket's period. At boot, once the view has found #demand-root
// and added its listeners, the view attaches the panel with one host
// object: the view's state (the panel's fields live there), rootEl,
// EM_DASH, QUANTITY_PATTERN, render, startDetailLoad and stillOn,
// the view's quantityText, isBucket, overrideDays and closeOpenForms,
// plus the two functions of the write sequence the panel shares with
// the view's own forms — nextWriteSeq() bumps the view's writeSeq
// and returns it, writeSeqNow() returns it. The view calls the panel
// where it called the section: renderDetailBody puts its
// render(detail) through the view's panelHtml after "Proposed
// correction", where "Current overrides" used to render;
// startDetailLoad calls its load(item, site) through the view's
// loadPanels, where the view used to start the section's read;
// selectRow, both branches of setFilter, the list load's branch with
// no rows and reset() call its reset() — a new choice, a filter that
// moves the choice, a list with no rows and sign-out — and the
// panel's reset() clears its own state fields, so the view no longer
// clears the section's fields itself; the view's closeOpenForms()
// calls its closeForms() where it used to clear the section's form
// fields, before it bumps writeSeq; the root's click and input
// handlers give it each target they do not take, stopping when it
// answers true; and for an admin [rule: OVR-10], renderPeriods puts
// its periodAction(bucket) in each period row's "Action" cell and its
// periodForm(bucket) after that row.
//
// The "Current overrides" section ([data-testid="demand-overrides"])
// lists the stored rows whose applies is true, in period order
// ([data-testid="override-row"], carrying data-period-start), each
// with the period's dates, the quantity, the reason, who made it
// (created_by_name) and when: its skeleton rows — no text — and the
// section marked busy while its request is out, "No overrides for
// this item-site." with none, and — when
// the read failed, a refused request or an answer that is not a
// list — the section's line, the "Couldn't load the overrides" line
// Shared.loadErrorText writes from the failure, with a Retry button
// ([data-testid="demand-overrides-retry"]) that sends the chosen
// item-site's read again and no other read — the rest of the detail
// works either way;
// admin only [rule: OVR-10] — the view asks GET /api/auth/me once
// per view load, through app/js/api.js, and only a user whose roles
// include "admin" sees the controls below; a failed answer leaves the
// view read-only. Each forecast period row carries an "Override"
// button ([data-testid="override-open"]) that opens a form under its
// row ([data-testid="override-form"]) with a quantity field
// ([data-testid="override-quantity"], starting at the period's
// effective quantity, or its statistical quantity when nothing is
// overridden) and a reason field ([data-testid="override-reason"]);
// "Save" ([data-testid="override-save"]) is disabled until the
// quantity is a number of 0 or more and the reason is not blank, and
// sends POST /api/forecast/overrides with item_code, site_code,
// period_start, quantity and the trimmed reason [rule: OVR-1]
// [rule: OVR-5] [rule: OVR-6]. One form is open at a time, and
// "Cancel" ([data-testid="override-cancel"]) closes it with nothing
// sent. Each listed current override whose period_end is after the
// forecast's as_of carries a "Withdraw" button
// ([data-testid="override-withdraw"]) that opens a form
// ([data-testid="withdraw-form"]) with a reason field
// ([data-testid="withdraw-reason"]); "Withdraw"
// ([data-testid="withdraw-save"]) is disabled until the reason is not
// blank and sends
// POST /api/forecast/overrides/withdrawals with item_code, site_code,
// period_start and the trimmed reason [rule: OVR-9] [rule: OVR-12];
// an override for a completed period has no "Withdraw" button. After
// a save or a withdrawal the form closes, the detail and the
// overrides load again for the same item-site, the chosen list
// row's "Has overrides" marker follows the reloaded detail, and the
// focus returns to the button that opened the form, or to the periods
// table when that button is gone; the list is not loaded again and
// keeps its scroll position. A refused request shows the server's
// message in the form ([data-testid="override-error"] or
// [data-testid="withdraw-error"], role="alert") and the form stays
// open with what was typed; the send button is disabled while a
// request is out, so a double click sends one request. While a save
// or a withdrawal is out, the open form's Cancel and every Override
// and Withdraw button are disabled as well, and a click on one does
// nothing, because the request cannot be called back and its answer
// must land in the form that sent it. A save or withdrawal response
// that arrives after another item-site has been chosen changes
// nothing on screen.
//
// The chosen item-site's stored overrides (GET /api/forecast/overrides
// with the row's item_code and site_code, limit 200) go out with each
// detail load, through app/js/api.js: the detail never waits for the
// response, a response that arrives after another item-site has been
// chosen changes nothing, and a failed read — a refused request or
// an answer that is not a list — leaves only the "Current overrides"
// section unavailable, showing its line and the Retry that sends the
// read again.
//
// The panel's fields, on the view's state:
//
//   overrides: the stored override rows for the chosen item-site
//   overridesLoading: its request still in flight
//   overridesError: the section's line when the read failed, null
//     otherwise
//   openOverride: the period_start of the open override form
//   overrideDraft: { quantity, reason } typed in that form
//   overrideError: the server's refusal shown in that form
//   sendingOverride: its save request is out
//   openWithdraw: the stored row id of the open withdrawal form
//   withdrawDraft: { reason } typed in that form
//   withdrawError: the server's refusal shown in that form
//   sendingWithdraw: its withdrawal request is out
(function (global) {
  'use strict';

  // The "Current overrides" section's states: while its request is
  // in flight it shows its skeleton rows, no text, and with the read
  // failed its line, the one Shared.loadErrorText writes from the
  // failure.
  var OVERRIDES_NONE = 'No overrides for this item-site.';
  // Shared.loadErrorText writes the section's line from it.
  var OVERRIDES_LOAD_WHAT = 'the overrides';
  var overridesSeq = 0; // an overrides response after a newer detail load is ignored

  var esc = window.Shared.esc;
  var isNumber = window.Shared.isFiniteNumber;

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
  var quantityText = null;
  var isBucket = null;
  var overrideDays = null;
  var closeOpenForms = null;
  var nextWriteSeq = null;
  var writeSeqNow = null;

  // Bind the host's names to module variables of the same names, then
  // set the fields through reset so they are set before the first
  // render.
  function attach(host) {
    state = host.state;
    rootEl = host.rootEl;
    EM_DASH = host.EM_DASH;
    QUANTITY_PATTERN = host.QUANTITY_PATTERN;
    render = host.render;
    startDetailLoad = host.startDetailLoad;
    stillOn = host.stillOn;
    quantityText = host.quantityText;
    isBucket = host.isBucket;
    overrideDays = host.overrideDays;
    closeOpenForms = host.closeOpenForms;
    nextWriteSeq = host.nextWriteSeq;
    writeSeqNow = host.writeSeqNow;
    reset();
  }

  // Clear the panel's fields on the view's state — no stored rows, no
  // request in flight, no open form — and move overridesSeq on, so an
  // answer for the earlier item-site is stale. It does not render:
  // the view renders at the moment it calls the panel's reset.
  function reset() {
    state.overrides = null;
    state.overridesLoading = false;
    state.overridesError = null;
    state.openOverride = null;
    state.overrideDraft = null;
    state.overrideError = null;
    state.sendingOverride = false;
    state.openWithdraw = null;
    state.withdrawDraft = null;
    state.withdrawError = null;
    state.sendingWithdraw = false;
    overridesSeq += 1;
  }

  // Close whichever override or withdrawal form is open, with nothing
  // sent: the eight form fields clear, and bumping the write sequence
  // the panel shares with the view makes a request still in flight
  // stale — its answer changes nothing on screen.
  function closeForms() {
    state.openOverride = null;
    state.overrideDraft = null;
    state.overrideError = null;
    state.sendingOverride = false;
    state.openWithdraw = null;
    state.withdrawDraft = null;
    state.withdrawError = null;
    state.sendingWithdraw = false;
    nextWriteSeq();
  }

  /* ------------------------------ forms ------------------------------ */

  // The quantity the override form opens with: the period's effective
  // quantity when an override covers it, its statistical quantity when
  // nothing is overridden, '' when neither is a number.
  function initialQuantityFor(bucket) {
    var value = null;
    if (overrideDays(bucket) > 0 && isNumber(bucket.effective_quantity)) {
      value = bucket.effective_quantity;
    } else if (isNumber(bucket.quantity)) {
      value = bucket.quantity;
    }
    return value === null ? '' : String(value);
  }

  function bucketForPeriod(period) {
    if (!state.detail || period == null) {
      return null;
    }
    var buckets = Array.isArray(state.detail.forecast) ? state.detail.forecast : [];
    for (var i = 0; i < buckets.length; i++) {
      if (isBucket(buckets[i]) && String(buckets[i].bucket_start) === String(period)) {
        return buckets[i];
      }
    }
    return null;
  }

  // A decimal number of 0 or more, and nothing else: empty, blank,
  // negative, non-numeric, exponential junk or control characters all
  // refuse [rule: OVR-6]; zero is allowed [rule: OVR-6].
  function parseQuantity(text) {
    var trimmed = String(text == null ? '' : text).trim();
    if (!QUANTITY_PATTERN.test(trimmed)) {
      return null;
    }
    var num = Number(trimmed);
    if (!isFinite(num) || num < 0) {
      return null;
    }
    return num;
  }

  function overrideDraftValid(draft) {
    return (
      !!draft &&
      parseQuantity(draft.quantity) !== null &&
      String(draft.reason == null ? '' : draft.reason).trim() !== ''
    );
  }

  function withdrawDraftValid(draft) {
    return !!draft && String(draft.reason == null ? '' : draft.reason).trim() !== '';
  }

  // The send button is disabled while its request is out (a double
  // click sends one request) and while the draft would be refused
  // [rule: OVR-5] [rule: OVR-6].
  function overrideSendDisabled() {
    return state.sendingOverride || !overrideDraftValid(state.overrideDraft);
  }

  function withdrawSendDisabled() {
    return state.sendingWithdraw || !withdrawDraftValid(state.withdrawDraft);
  }

  /* ------------------------------ render ------------------------------ */

  // A save or a withdrawal request is out: the open override form's
  // save (state.sendingOverride) or the open withdrawal form's
  // withdrawal (state.sendingWithdraw). While one is out, the open
  // form's Cancel and every Override and Withdraw button are
  // disabled, and a click on one does nothing: the request cannot be
  // called back, and its answer must land in the form that sent it.
  function writeOut() {
    return !!state.sendingOverride || !!state.sendingWithdraw;
  }

  // The period row's "Override" button (admin only): it opens the
  // override form under its row.
  function overrideButtonHtml(bucket) {
    return (
      '<button type="button" class="d-ovr-btn" data-testid="override-open" ' +
      'data-period-start="' + esc(String(bucket.bucket_start)) + '"' +
      (writeOut() ? ' disabled' : '') +
      '>Override</button>'
    );
  }

  // The override form, as the row under the period it overrides. One
  // form is open at a time (state.openOverride); the draft the user
  // typed survives the re-renders that keep happening while it is
  // open, and a refusal shows the server's message in the form with
  // what was typed.
  function overrideFormRowHtml(bucket) {
    var draft = state.overrideDraft || { quantity: '', reason: '' };
    return (
      '<tr class="d-ovr-form-row">' +
        '<td colspan="5">' +
          '<div class="d-ovr-form" data-testid="override-form">' +
            '<div class="d-ovr-fields">' +
              '<label class="d-ovr-field">' +
                '<span class="d-ovr-label">Quantity</span>' +
                '<input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" ' +
                  'data-testid="override-quantity" value="' + esc(draft.quantity) + '">' +
              '</label>' +
              '<label class="d-ovr-field d-ovr-field-wide">' +
                '<span class="d-ovr-label">Reason</span>' +
                '<input type="text" autocomplete="off" ' +
                  'data-testid="override-reason" value="' + esc(draft.reason) + '">' +
              '</label>' +
            '</div>' +
            '<p class="d-ovr-form-error" data-testid="override-error" role="alert">' +
              (state.overrideError ? esc(state.overrideError) : '') +
            '</p>' +
            '<div class="d-ovr-actions">' +
              '<button type="button" class="btn btn-primary" data-testid="override-save"' +
                (overrideSendDisabled() ? ' disabled' : '') + '>Save</button>' +
              '<button type="button" class="btn btn-secondary" data-testid="override-cancel"' +
                (writeOut() ? ' disabled' : '') + '>Cancel</button>' +
            '</div>' +
          '</div>' +
        '</td>' +
      '</tr>'
    );
  }

  // The chosen item-site's stored rows that apply: only the rows whose
  // applies flag is true — the current override of each period,
  // neither a withdrawn one nor a superseded row — in period order.
  function appliesRows() {
    var rows = Array.isArray(state.overrides) ? state.overrides : [];
    var applies = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (
        row &&
        typeof row === 'object' &&
        row.applies === true &&
        typeof row.period_start === 'string'
      ) {
        applies.push(row);
      }
    }
    applies.sort(function (left, right) {
      if (left.period_start < right.period_start) {
        return -1;
      }
      if (left.period_start > right.period_start) {
        return 1;
      }
      return 0;
    });
    return applies;
  }

  // A stored row's "when": the stored date-time as "YYYY-MM-DD HH:MM
  // UTC"; a value that does not parse renders as-is.
  function whenText(value) {
    if (typeof value !== 'string' && typeof value !== 'number') {
      return EM_DASH;
    }
    var parsed = new Date(value);
    if (isNaN(parsed.getTime())) {
      return String(value);
    }
    function pad(part) {
      return (part < 10 ? '0' : '') + part;
    }
    return (
      parsed.getUTCFullYear() +
      '-' +
      pad(parsed.getUTCMonth() + 1) +
      '-' +
      pad(parsed.getUTCDate()) +
      ' ' +
      pad(parsed.getUTCHours()) +
      ':' +
      pad(parsed.getUTCMinutes()) +
      ' UTC'
    );
  }

  // One listed row of "Current overrides": the period's dates and the
  // quantity, the reason, who made it and when. An admin sees a
  // "Withdraw" button on a row whose period has not completed — its
  // period_end is after the forecast's as_of [rule: OVR-12]; an
  // override for a completed period has none.
  function overrideRowHtml(row) {
    var name = row.created_by_name == null ? EM_DASH : String(row.created_by_name);
    var end = row.period_end == null ? EM_DASH : String(row.period_end);
    var reason = row.reason == null ? EM_DASH : String(row.reason);
    var asOf =
      state.detail && state.detail.as_of != null ? String(state.detail.as_of) : '';
    var withdrawable =
      state.admin === true && row.period_end != null && asOf !== '' && String(row.period_end) > asOf;
    return (
      '<div class="d-override-row" data-testid="override-row" data-period-start="' +
      esc(String(row.period_start)) +
      '" data-override-id="' + esc(row.id == null ? '' : String(row.id)) + '">' +
        '<div class="d-ovr-top">' +
          '<span class="d-ovr-dates">' +
            esc(String(row.period_start)) +
            ' \u2013 ' +
            esc(end) +
          '</span>' +
          '<span class="d-ovr-qty">' + esc(quantityText(row.quantity)) + '</span>' +
        '</div>' +
        '<p class="d-ovr-reason">' + esc(reason) + '</p>' +
        '<p class="d-ovr-who">' + esc(name) + ' \u00b7 ' + esc(whenText(row.created_at)) + '</p>' +
        (state.admin === true
          ? '<div class="d-ovr-foot">' +
              (withdrawable
                ? '<button type="button" class="d-ovr-btn" data-testid="override-withdraw" ' +
                  'data-override-id="' + esc(row.id == null ? '' : String(row.id)) + '"' +
                  (writeOut() ? ' disabled' : '') + '>Withdraw</button>'
                : '') +
              (state.openWithdraw === (row.id == null ? '' : String(row.id))
                ? withdrawFormHtml()
                : '') +
            '</div>'
          : '') +
      '</div>'
    );
  }

  // The withdrawal form, opened under the stored row it withdraws.
  // Only the reason: the period and the quantity come from the stored
  // row [rule: OVR-9].
  function withdrawFormHtml() {
    var draft = state.withdrawDraft || { reason: '' };
    return (
      '<div class="d-withdraw-form" data-testid="withdraw-form">' +
        '<label class="d-ovr-field d-ovr-field-wide">' +
          '<span class="d-ovr-label">Reason</span>' +
          '<input type="text" autocomplete="off" ' +
            'data-testid="withdraw-reason" value="' + esc(draft.reason) + '">' +
        '</label>' +
        '<p class="d-ovr-form-error" data-testid="withdraw-error" role="alert">' +
          (state.withdrawError ? esc(state.withdrawError) : '') +
        '</p>' +
        '<div class="d-ovr-actions">' +
          '<button type="button" class="btn btn-primary" data-testid="withdraw-save"' +
            (withdrawSendDisabled() ? ' disabled' : '') + '>Withdraw</button>' +
          '<button type="button" class="btn btn-secondary" data-testid="withdraw-cancel"' +
            (writeOut() ? ' disabled' : '') + '>Cancel</button>' +
        '</div>' +
      '</div>'
    );
  }

  // The skeleton rows the section shows while its read is out: three
  // pulsing bars, no words.
  function overridesSkeletonHtml() {
    return (
      '<div class="d-overrides-skel" data-testid="demand-overrides-loading" aria-hidden="true">' +
        '<div class="skel skel-line"></div>' +
        '<div class="skel skel-line skel-wide"></div>' +
        '<div class="skel skel-line"></div>' +
      '</div>'
    );
  }

  // The "Current overrides" section of the chosen item-site: its
  // skeleton rows — no text — and the section marked busy while its
  // request is out, "No overrides for this item-site." with none,
  // and the rows that apply in between; a failed read — a refusal or
  // an answer that is not a list — shows the section's line, the
  // "Couldn't load the overrides" line Shared.loadErrorText writes
  // from the failure, with the Retry that sends the chosen
  // item-site's read again and no other read.
  function renderOverrides() {
    var parts = [
      '<section class="d-section" aria-label="Current overrides">',
      '<h3>Current overrides</h3>',
      '<div class="d-overrides" data-testid="demand-overrides"' +
        (state.overridesLoading ? ' aria-busy="true"' : '') +
        '>',
    ];
    if (state.overridesError) {
      parts.push(
        '<p class="d-overrides-note" role="alert">' +
          '<span class="d-overrides-msg">' + esc(state.overridesError) + '</span> ' +
          '<button type="button" class="btn btn-secondary" data-testid="demand-overrides-retry">Retry</button>' +
        '</p>'
      );
    } else if (state.overridesLoading) {
      parts.push(overridesSkeletonHtml());
    } else {
      var rows = appliesRows();
      if (!rows.length) {
        parts.push('<p class="d-overrides-note">' + esc(OVERRIDES_NONE) + '</p>');
      } else {
        for (var i = 0; i < rows.length; i++) {
          parts.push(overrideRowHtml(rows[i]));
        }
      }
    }
    parts.push('</div></section>');
    return parts.join('');
  }

  /* -------------------------------- data ------------------------------ */

  // The chosen item-site's stored overrides: one request per detail
  // load, through the shared API layer. The detail never waits for it;
  // a response that arrives after another item-site has been chosen
  // changes nothing on screen; a failed read — a refusal or an answer
  // that is not a list — leaves only the "Current overrides" section
  // unavailable, the section's line with the Retry that sends this
  // read again and no other read, the rest of the detail works.
  function startOverridesLoad(item, site) {
    state.overrides = null;
    state.overridesLoading = true;
    state.overridesError = null;
    var seq = ++overridesSeq;
    var path =
      '/api/forecast/overrides?item_code=' +
      encodeURIComponent(String(item)) +
      '&site_code=' +
      encodeURIComponent(String(site)) +
      '&limit=200';
    global.Api.get(path).then(
      function (payload) {
        if (seq !== overridesSeq) {
          return; // another item-site was chosen in the meantime
        }
        state.overridesLoading = false;
        if (Array.isArray(payload)) {
          state.overrides = payload;
        } else {
          // An answer that is not a list is a failed read: the
          // section's line without a message.
          state.overrides = [];
          state.overridesError = global.Shared.loadErrorText(OVERRIDES_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (seq !== overridesSeq) {
          return; // another item-site was chosen in the meantime
        }
        state.overridesLoading = false;
        state.overridesError = global.Shared.loadErrorText(OVERRIDES_LOAD_WHAT, error);
        render();
      }
    );
  }

  // The section's Retry: the chosen item-site's overrides read sent
  // again, and no other read. It does nothing without the chosen
  // detail: the read goes out for the detail's item-site.
  function retryOverrides() {
    if (!state.detail) {
      return;
    }
    startOverridesLoad(state.detail.item_code, state.detail.site_code);
    render();
  }

  // Open the override form under one period row. One form is open at
  // a time: opening it closes any open withdrawal form. The quantity
  // starts at the period's effective quantity, or its statistical
  // quantity when nothing is overridden. It waits while a save or a
  // withdrawal is out: the request cannot be called back, and its
  // answer must land in the form that sent it.
  function openOverrideForm(period) {
    if (state.admin !== true || writeOut() || !state.detail || period == null) {
      return;
    }
    var bucket = bucketForPeriod(period);
    if (!bucket) {
      return;
    }
    state.openOverride = String(period);
    state.overrideDraft = { quantity: initialQuantityFor(bucket), reason: '' };
    state.overrideError = null;
    state.openWithdraw = null;
    state.withdrawDraft = null;
    state.withdrawError = null;
    render();
  }

  // Open the withdrawal form under one stored row. One form is open
  // at a time: opening it closes any open override form. It waits
  // while a save or a withdrawal is out: the request cannot be
  // called back, and its answer must land in the form that sent it.
  function openWithdrawForm(id) {
    if (state.admin !== true || writeOut() || id == null) {
      return;
    }
    var rows = Array.isArray(state.overrides) ? state.overrides : [];
    var found = null;
    for (var i = 0; i < rows.length; i++) {
      if (
        rows[i] &&
        typeof rows[i] === 'object' &&
        rows[i].applies === true &&
        String(rows[i].id) === String(id)
      ) {
        found = rows[i];
        break;
      }
    }
    if (!found) {
      return;
    }
    state.openWithdraw = String(id);
    state.withdrawDraft = { reason: '' };
    state.withdrawError = null;
    state.openOverride = null;
    state.overrideDraft = null;
    state.overrideError = null;
    render();
  }

  // Save the open override form [rule: OVR-1] [rule: OVR-5] [rule: OVR-6]:
  // POST /api/forecast/overrides with the chosen item-site, the period,
  // the quantity and the trimmed reason. The send button is disabled
  // while the request is out, so a double click sends one request. On
  // success the form closes and the detail and the overrides load
  // again for the same item-site; the list is not loaded again. On a
  // refusal the server's message shows in the form and the form stays
  // open with what was typed. An answer after another item-site has
  // been chosen changes nothing on screen.
  function submitOverride() {
    if (
      state.admin !== true ||
      state.sendingOverride ||
      state.openOverride == null ||
      !overrideDraftValid(state.overrideDraft) ||
      !state.detail
    ) {
      return;
    }
    var quantity = parseQuantity(state.overrideDraft.quantity);
    var reason = String(state.overrideDraft.reason).trim();
    if (quantity === null || reason === '') {
      return;
    }
    var owner = { item: state.detail.item_code, site: state.detail.site_code };
    var period = state.openOverride;
    var seq = nextWriteSeq();
    state.sendingOverride = true;
    state.overrideError = null;
    render();
    global.Api.request(
      '/api/forecast/overrides',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_code: owner.item,
          site_code: owner.site,
          period_start: period,
          quantity: quantity,
          reason: reason,
        }),
      }
    ).then(
      function () {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return; // another item-site was chosen in the meantime
        }
        state.sendingOverride = false;
        state.openOverride = null;
        state.overrideDraft = null;
        state.overrideError = null;
        state.pendingFocus = { item: owner.item, site: owner.site, kind: 'override-button', key: period };
        startDetailLoad(owner.item, owner.site);
        render();
      },
      function (error) {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingOverride = false;
        state.overrideError =
          error && error.message
            ? String(error.message)
            : 'The override could not be saved. Please try again.';
        render();
      }
    );
  }

  // Withdraw the stored row the open withdrawal form sits under
  // [rule: OVR-9]: POST /api/forecast/overrides/withdrawals with the
  // chosen item-site, the stored period and the trimmed reason. Same
  // shape as a save: disabled while out, the server's refusal in the
  // form with what was typed, a stale answer changes nothing.
  function submitWithdraw() {
    if (
      state.admin !== true ||
      state.sendingWithdraw ||
      state.openWithdraw == null ||
      !withdrawDraftValid(state.withdrawDraft) ||
      !state.detail
    ) {
      return;
    }
    var rows = Array.isArray(state.overrides) ? state.overrides : [];
    var found = null;
    for (var i = 0; i < rows.length; i++) {
      if (
        rows[i] &&
        typeof rows[i] === 'object' &&
        rows[i].applies === true &&
        String(rows[i].id) === state.openWithdraw
      ) {
        found = rows[i];
        break;
      }
    }
    if (!found || found.period_start == null) {
      return;
    }
    var reason = String(state.withdrawDraft.reason).trim();
    if (reason === '') {
      return;
    }
    var owner = { item: state.detail.item_code, site: state.detail.site_code };
    var rowId = String(found.id);
    var seq = nextWriteSeq();
    state.sendingWithdraw = true;
    state.withdrawError = null;
    render();
    global.Api.request(
      '/api/forecast/overrides/withdrawals',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_code: owner.item,
          site_code: owner.site,
          period_start: String(found.period_start),
          reason: reason,
        }),
      }
    ).then(
      function () {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingWithdraw = false;
        state.openWithdraw = null;
        state.withdrawDraft = null;
        state.withdrawError = null;
        state.pendingFocus = { item: owner.item, site: owner.site, kind: 'withdraw-button', key: rowId };
        startDetailLoad(owner.item, owner.site);
        render();
      },
      function (error) {
        if (seq !== writeSeqNow() || !stillOn(owner)) {
          return;
        }
        state.sendingWithdraw = false;
        state.withdrawError =
          error && error.message
            ? String(error.message)
            : 'The withdrawal could not be saved. Please try again.';
        render();
      }
    );
  }

  /* --------------------------- the period row -------------------------- */

  // The panel's part of a period row's "Action" cell: the row's
  // "Override" button.
  function periodAction(bucket) {
    return overrideButtonHtml(bucket);
  }

  // The panel's part of the row under a period row: the override form
  // while it is open under that bucket's period, an empty string
  // otherwise.
  function periodForm(bucket) {
    if (state.openOverride === String(bucket.bucket_start)) {
      return overrideFormRowHtml(bucket);
    }
    return '';
  }

  /* ------------------------------ events ------------------------------ */

  // The view's root click handler offers each target it does not take
  // to the panels in the view's panel order; the section's branches
  // answer true — the event was the section's — and the walk stops.
  function onPanelClick(target) {
    if (!target || !target.closest) {
      return false;
    }
    // The section's Retry: the chosen item-site's overrides read
    // again, and no other read.
    if (target.closest('[data-testid="demand-overrides-retry"]')) {
      retryOverrides();
      return true;
    }
    // The admin override form: open it under a period row, cancel it
    // with nothing sent, save it. The cancel waits while a save or a
    // withdrawal is out: the request cannot be called back, and its
    // answer must land in the form that sent it.
    var overrideOpen = target.closest('[data-testid="override-open"]');
    if (overrideOpen) {
      openOverrideForm(overrideOpen.getAttribute('data-period-start'));
      return true;
    }
    if (target.closest('[data-testid="override-cancel"]')) {
      if (!writeOut()) {
        closeOpenForms();
        render();
      }
      return true;
    }
    if (target.closest('[data-testid="override-save"]')) {
      submitOverride();
      return true;
    }
    // The admin withdrawal form, opened under a stored row. The
    // cancel waits while a save or a withdrawal is out: the request
    // cannot be called back, and its answer must land in the form
    // that sent it.
    var withdrawOpen = target.closest('[data-testid="override-withdraw"]');
    if (withdrawOpen) {
      openWithdrawForm(withdrawOpen.getAttribute('data-override-id'));
      return true;
    }
    if (target.closest('[data-testid="withdraw-cancel"]')) {
      if (!writeOut()) {
        closeOpenForms();
        render();
      }
      return true;
    }
    if (target.closest('[data-testid="withdraw-save"]')) {
      submitWithdraw();
      return true;
    }
    return false;
  }

  // The view's root input handler does the same with the section's
  // draft fields: they update the state on every keystroke and
  // re-evaluate only their send button.
  function onPanelInput(target) {
    if (!target || !target.getAttribute) {
      return false;
    }
    var testid = target.getAttribute('data-testid');
    if (testid === 'override-quantity' || testid === 'override-reason') {
      if (state.openOverride == null || !state.overrideDraft) {
        return true;
      }
      if (testid === 'override-quantity') {
        state.overrideDraft.quantity = target.value;
      } else {
        state.overrideDraft.reason = target.value;
      }
      var save = rootEl.querySelector('[data-testid="override-save"]');
      if (save) {
        save.disabled = overrideSendDisabled();
      }
      return true;
    }
    if (testid === 'withdraw-reason') {
      if (state.openWithdraw == null || !state.withdrawDraft) {
        return true;
      }
      state.withdrawDraft.reason = target.value;
      var withdraw = rootEl.querySelector('[data-testid="withdraw-save"]');
      if (withdraw) {
        withdraw.disabled = withdrawSendDisabled();
      }
      return true;
    }
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "overrides". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection never
  // replaces the object the view attached and never raises a page
  // error.
  global.DemandPanels = global.DemandPanels || {};
  if (!global.DemandPanels.overrides) {
    global.DemandPanels.overrides = {
      attach: attach,
      render: renderOverrides,
      load: startOverridesLoad,
      reset: reset,
      closeForms: closeForms,
      click: onPanelClick,
      input: onPanelInput,
      periodAction: periodAction,
      periodForm: periodForm,
    };
  }
})(window);
