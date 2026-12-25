// AIERP planner screen — the Order plan view's top-ups panel
// (#/orders, app/js/orders.js) in a module of its own, loaded right
// before the view. It registers itself on window.OrdersPanels under
// its name, "topups", as an object with the four functions the view
// attaches — attach(host); render(), which answers the empty string,
// the panel's section sits in the short supplier blocks, which the
// view renders; reset(), which clears the panel's fields on the
// view's state; and click(target), which answers true for the
// failed read's Retry button and false for any other target —
// plus the three optional functions the view's
// helpers call: groupSection(group), the panel's section of one
// supplier block (the view's panelSectionsHtml(group) joins it into
// the block, right after the lines' table); planSettled(answer,
// moved), the panel's settling of a plan read — the view's
// settlePanels(answer, moved) calls it on every plan read, with the
// malformed answer's and the failed read's null and no move, the
// valid answer with its moved flag; and addReleaseFields
// (supplierCode, body), the panel's fields of the release body (the
// view's panelReleaseFields(supplierCode, body) calls it where the
// block's ticked top-ups used to be added). At boot, once the view
// has found #orders-root and before it adds its listeners, the view
// attaches the panel with one host object — the view's state (the
// panel's fields live there, read as state by the names the view's
// state literal's notes carried), render, hasSupplier, dollarsCents,
// pairText, dateText, groupsOf, answerValid, groupMinimum,
// groupShortfall, blockConfirming, closeRelease, EM_DASH and
// ROLE_ADMIN — and the panel's attach binds those names to module
// variables, adds the panel's own change listener on the view's
// root, and then clears the fields through reset().
//
// The panel's fields, on the view's state:
//
//   chosenTopUps: supplier_code -> that block's chosen top-ups,
//   beside the block's release state: a null-prototype table keyed
//   by each ticked row's item_code and site_code (topUpKey) — the
//   rows the admin ticked in the block's top-ups table, surviving a
//   full re-render
//   topUps: the newest valid top-ups answer
//   topUpsLoading: a top-ups fetch is out
//   topUpsError: the newest failed top-ups read's message
//
// The suggested top-ups (issue #1167): when a valid plan answer
// lands with at least one block whose `shortfall` is a usable
// number above 0, the screen sends exactly one GET
// /api/supply-plan/top-ups?horizon_days=<n> through app/js/api.js,
// where n is the horizon that plan read asked for, under its own
// request-sequence guard: an answer that lands after a newer plan
// read (a refresh or a horizon change) or after sign-out is
// dropped, and sign-out clears the stored answer. A plan answer
// with no such block sends no top-ups read. Each block with a
// shortfall above 0 ends, after its lines' table, with a section
// ([data-testid="orders-top-ups"], class op-top-ups) headed
// "Suggested top-ups": while the read is out it reads "Looking for
// top-ups…"; a failed read — whatever its status — or a malformed
// answer (anything but an object with a suppliers array) shows the
// "Couldn't load the suggested top-ups" line Shared.loadErrorText
// writes, with the read's own message when there is one, in
// [data-testid="orders-top-ups-error"] with role="alert" and a
// Retry button ([data-testid="orders-top-ups-retry"]) right after
// the line that sends the read again — click(target) answers true
// for it — without a page error; otherwise it shows the answer's
// entry whose supplier_code and source_system equal the block's, as
// a table ([data-testid="orders-top-ups-lines"]) with the columns
// Item and Site, Pulled forward, Order by, Quantity, Value and
// Holding cost, one row ([data-testid="orders-top-up"]) per entry
// of its `top_ups` in the answer's order (the item and site as the
// plan's lines show them, the top-up's `due_in_days` as "1 day" or
// "<n> days", `order_by`, `quantity` in whole units, and `value`
// and `holding_cost` in dollars and cents), then a line
// ([data-testid="orders-top-ups-outcome"]) reading "Adding these
// reaches the minimum." when `reaches_minimum` is true, "Still
// short by <still_short in dollars and cents> after these." when it
// is false and the entry has top-ups, and "Nothing due in the next
// <lookahead_days> days can top this order up." when the entry has
// none; a short block with no entry in the answer reads "No
// top-ups suggested." When the entry carries a `suggestion` of
// exactly "wait", "add_top_ups" or "order_anyway" and a string
// `suggestion_reason`, one line
// ([data-testid="orders-top-ups-suggestion"], class
// op-top-ups-suggestion) reads, right after the section's heading
// and before its table, "Suggested: <label>.
// <suggestion_reason>" — the label "Wait", "Add the top-ups" or
// "Order anyway" in a strong element of class
// op-top-ups-suggestion-label; an entry without both fields, or
// with any other suggestion, shows no such line, and its section
// reads exactly as before. Every value is inserted as text. The
// plan
// read and the supplier-risk read, their order and their counts,
// the plan's lines, the release flow and the CSV download are
// unchanged, and the screen sends no new POST, PUT or DELETE.
// The chosen top-ups (issue #1205): for an admin — the same shared
// Auth identity's role the release control reads, failing closed
// like it — each row of a block's top-ups table
// ([data-testid="orders-top-up"]) starts with a checkbox
// ([data-testid="orders-top-up-choose"]), labelled for assistive
// technology "Add <item_code> at <site_code> to this order",
// unticked at first; a non-admin's table carries no checkbox and no
// extra column, exactly as before. The ticked rows are kept in
// module state beside the block's release state, by the block's
// supplier_code and each row's item_code and site_code: they
// survive a full re-render, and they clear when a new plan answer
// or a new top-ups answer lands — one the screen does not already
// hold, for the suggestions may have changed (an answer the screen
// already holds, as a view re-activation re-reads, moves nothing) —
// and on sign-out. While at least one row of a block is ticked, a
// line ([data-testid="orders-top-ups-chosen"]) follows the outcome
// line: "With the chosen top-ups: <total>", the block's total_value
// plus the ticked rows' value in dollars and cents, continuing " —
// meets the minimum." when the total stands at or above the
// block's minimum, else " — still short by <minimum minus total>."
// — and with nothing ticked it is absent. The release control's
// preview adds the block's ticked rows to the body as "top_ups", a
// list of {"supplier_code", "item_code", "site_code"} in the
// table's order; with no row ticked the body is byte-for-byte what
// it was, with no top_ups key, and "Confirm release" sends the
// preview's own body — kept with the block's release state — with
// "confirm": true added, whatever has moved since. Ticking or
// unticking one of the block's top-ups, or choosing another horizon
// (every block then), closes the block's release the way "Cancel"
// does, with no request. The preview panel shows the
// returned groups' lines and each unreleasable entry's item and
// reason exactly as before, so a kept top-up appears among the
// group's lines and a top-up the suggestions no longer hold reads
// "not a suggested top-up". The plan read, the supplier-risk read
// and the top-ups read, with their order and their counts, the CSV
// download, the transfer suggestions and their release, and every
// other request are unchanged.
(function (global) {
  'use strict';

  var TOP_UPS_PATH = '/api/supply-plan/top-ups';
  var TOP_UPS_TITLE = 'Suggested top-ups';
  var TOP_UPS_LOOKING = 'Looking for top-ups\u2026';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var TOP_UPS_LOAD_WHAT = 'the suggested top-ups';
  var TOP_UPS_NONE = 'No top-ups suggested.';
  var TOP_UPS_REACHES = 'Adding these reaches the minimum.';
  // The suggestion tokens an entry can carry, and the label each
  // one renders; any other suggestion carries no line. A
  // null-prototype table, so a reserved token ("__proto__") is a
  // miss, never a prototype read.
  var TOP_UPS_SUGGESTIONS = Object.create(null);
  TOP_UPS_SUGGESTIONS.wait = 'Wait';
  TOP_UPS_SUGGESTIONS.add_top_ups = 'Add the top-ups';
  TOP_UPS_SUGGESTIONS.order_anyway = 'Order anyway';

  // The view's state, bound by attach: the panel's fields live on it,
  // and the moved code reads them by the same names the view's state
  // literal's notes carry (the header above names them).
  var state = null;

  // The view's names, bound by attach before the panel is called: the
  // panel renders through the view's render, formats through the
  // view's dollarsCents, pairText, dateText and wholeNumber, reads
  // the held plan through the view's groupsOf and answerValid, asks
  // the view's hasSupplier, groupMinimum and groupShortfall about the
  // blocks, holds still behind the view's blockConfirming and closes
  // the block's release through the view's closeRelease, and reads
  // the em dash and the admin role off the host.
  var render = null;
  var hasSupplier = null;
  var dollarsCents = null;
  var pairText = null;
  var dateText = null;
  var groupsOf = null;
  var answerValid = null;
  var groupMinimum = null;
  var groupShortfall = null;
  var blockConfirming = null;
  var closeRelease = null;
  var EM_DASH = null;
  var ROLE_ADMIN = null;

  // The top-ups sequence: a reset (sign-out) or a newer plan read
  // invalidates a top-ups answer still out the door, so it can
  // neither render into the fresh state nor table a stale block.
  var topUpsSeq = 0;
  // The last valid top-ups answer that settled, kept beside the
  // stored answer (which a new plan cycle clears before the next
  // answer lands): an answer the screen already holds has moved no
  // suggestions, and the chosen top-ups stay with it.
  var topUpsPrev = null;

  var esc = window.Shared.esc;

  var asNumber = window.Shared.asNumber;

  var wholeNumber = window.Shared.parsedWholeNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // Bind the host's names to module variables of the same names, so
  // the moved code calls the names it did, add the panel's own
  // change listener on the view's root, then clear the panel's
  // fields as reset() does.
  function attach(host) {
    state = host.state;
    render = host.render;
    hasSupplier = host.hasSupplier;
    dollarsCents = host.dollarsCents;
    pairText = host.pairText;
    dateText = host.dateText;
    groupsOf = host.groupsOf;
    answerValid = host.answerValid;
    groupMinimum = host.groupMinimum;
    groupShortfall = host.groupShortfall;
    blockConfirming = host.blockConfirming;
    closeRelease = host.closeRelease;
    EM_DASH = host.EM_DASH;
    ROLE_ADMIN = host.ROLE_ADMIN;
    host.rootEl.addEventListener('change', onRootChange);
    reset();
  }

  // Clear the panel's fields on the view's state, as the view's
  // reset() did: move the sequence on, so a top-ups answer still out
  // the door belongs to a past session, and clear the fields. It
  // does not render.
  function reset() {
    topUpsSeq += 1;
    state.chosenTopUps = Object.create(null); // the ticks are the session's
    topUpsPrev = null; // the previous answer is the session's
    state.topUps = null;
    state.topUpsLoading = false;
    state.topUpsError = null;
  }

  // The panel's settling of a plan read: the malformed answer and
  // the failed read come as null, which aborts the top-ups read and
  // its stored answer; a landed answer settles through
  // resetTopUpsForPlan, its chosen top-ups cleared first when the
  // answer moved — the moved flag is the view's planMoved.
  function planSettled(answer, moved) {
    if (answer === null) {
      abortTopUps();
      return;
    }
    if (moved) {
      clearChosenTopUps();
    }
    resetTopUpsForPlan(answer);
  }

  // The panel's fields of the release body: the block's ticked
  // top-ups as "top_ups", absent with no row ticked, so the body
  // stays byte-for-byte what the view built it.
  function addReleaseFields(supplierCode, body) {
    var topUps = releaseChosenTopUps(supplierCode);
    if (topUps.length > 0) {
      body.top_ups = topUps;
    }
  }

  /* ----------------------------- top-ups ------------------------------- */

  // A well-formed top-ups answer: an object (never an array or a
  // bare value) with a suppliers array. Anything else is a failed
  // read — the blocks keep rendering, without top-ups.
  function topUpsAnswerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suppliers)
    );
  }

  // The plan answer carries a short block: at least one group whose
  // shortfall is a usable number above 0.
  function planHasShortBlock(data) {
    var groups = groupsOf(data);
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (!group || typeof group !== 'object') {
        continue; // a malformed group never breaks the screen
      }
      var shortfall = groupShortfall(group);
      if (!isNaN(shortfall) && shortfall > 0) {
        return true;
      }
    }
    return false;
  }

  // The top-ups read invalidates itself whenever the plan moves on:
  // a newer plan read (a refresh or a horizon change) or a sign-out
  // belongs to a different horizon or session, so the stored answer
  // — and any read still out the door — is dropped.
  function abortTopUps() {
    topUpsSeq += 1;
    state.topUps = null;
    state.topUpsLoading = false;
    state.topUpsError = null;
  }

  // The top-ups read: one GET
  // /api/supply-plan/top-ups?horizon_days=<n> through app/js/api.js,
  // sent only when a valid plan answer lands with at least one
  // short block, where n is the horizon that plan read asked for —
  // never on a plan answer without a short block. Under its own
  // request-sequence guard: a late answer from an older plan read
  // or from before sign-out is dropped. A failed read — whatever
  // its status — lands as the "Couldn't load the suggested
  // top-ups" line Shared.loadErrorText writes with the read's own
  // message, and an answer that is not a top-ups answer as that
  // line without a message, without a page error.
  function sendTopUps() {
    topUpsSeq += 1;
    var mySeq = topUpsSeq;
    state.topUpsLoading = true;
    state.topUpsError = null;
    global.Api.get(
      TOP_UPS_PATH + '?horizon_days=' + encodeURIComponent(state.horizonDays)
    ).then(
      function (payload) {
        if (mySeq !== topUpsSeq) {
          return; // an older plan read or the sign-out: this answer is stale
        }
        state.topUpsLoading = false;
        if (!topUpsAnswerValid(payload)) {
          state.topUps = null;
          state.topUpsError = global.Shared.loadErrorText(TOP_UPS_LOAD_WHAT, null);
        } else {
          // A new top-ups answer — one the screen does not already
          // hold — may have moved the suggestions: the chosen
          // top-ups clear with it. An answer the screen already
          // holds moves nothing.
          var topUpsMoved = JSON.stringify(payload) !== JSON.stringify(topUpsPrev);
          state.topUps = payload;
          topUpsPrev = payload;
          if (topUpsMoved) {
            clearChosenTopUps();
          }
        }
        render();
      },
      function (error) {
        if (mySeq !== topUpsSeq) {
          return;
        }
        state.topUpsLoading = false;
        state.topUps = null;
        state.topUpsError = global.Shared.loadErrorText(TOP_UPS_LOAD_WHAT, error);
        render();
      }
    );
  }

  // A landed plan answer re-runs the top-ups read: the older read —
  // and its answer — belong to a past horizon, and a plan without a
  // short block sends nothing at all.
  function resetTopUpsForPlan(payload) {
    abortTopUps();
    if (answerValid(payload) && planHasShortBlock(payload)) {
      sendTopUps();
    }
  }

  // The answer's entry for one block: the entry whose supplier_code
  // and source_system equal the block's; null when the answer
  // carries none.
  function topUpsEntryFor(group) {
    if (!hasSupplier(group) || !topUpsAnswerValid(state.topUps)) {
      return null;
    }
    var code = group.supplier_code;
    if (code === null || code === undefined) {
      return null;
    }
    var suppliers = state.topUps.suppliers;
    for (var i = 0; i < suppliers.length; i++) {
      var entry = suppliers[i];
      if (!entry || typeof entry !== 'object') {
        continue; // a malformed entry never breaks the blocks
      }
      var entryCode = entry.supplier_code;
      if (entryCode === null || entryCode === undefined) {
        continue;
      }
      if (String(entryCode) !== String(code)) {
        continue;
      }
      var entrySystem = entry.source_system;
      var groupSystem = group.source_system;
      var entryText =
        entrySystem === null || entrySystem === undefined ? null : String(entrySystem);
      var groupText =
        groupSystem === null || groupSystem === undefined ? null : String(groupSystem);
      if (entryText !== groupText) {
        continue;
      }
      return entry;
    }
    return null;
  }

  // The row's identity in the chosen table: the item code and the
  // site code as plain strings, joined with a unit separator a code
  // itself never carries. Null and undefined read as the empty
  // string, the way the row's data attributes do.
  function topUpKey(itemCode, siteCode) {
    var item = itemCode === null || itemCode === undefined ? '' : String(itemCode);
    var site = siteCode === null || siteCode === undefined ? '' : String(siteCode);
    return item + '\u0000' + site;
  }

  // The chosen top-ups, cleared: a new plan answer or a new
  // top-ups answer has landed (the suggestions may have changed),
  // or the session is over. A fresh null-prototype table, so a
  // reserved supplier_code is a key, never a prototype read.
  function clearChosenTopUps() {
    state.chosenTopUps = Object.create(null);
  }

  // The block's ticked rows of one entry, in the table's (the
  // answer's) order: the entry's top-ups whose item and site the
  // block's chosen table holds.
  function chosenTopUpsOf(group, entry) {
    var out = [];
    if (!hasSupplier(group) || !entry || typeof entry !== 'object') {
      return out;
    }
    var table = state.chosenTopUps[group.supplier_code];
    if (!table) {
      return out;
    }
    var topUps = Array.isArray(entry.top_ups) ? entry.top_ups : [];
    for (var i = 0; i < topUps.length; i++) {
      var topUp = topUps[i];
      if (!topUp || typeof topUp !== 'object') {
        continue; // a malformed top-up never breaks the line
      }
      if (table[topUpKey(topUp.item_code, topUp.site_code)]) {
        out.push(topUp);
      }
    }
    return out;
  }

  // The Pulled forward cell: the top-up's due_in_days as "1 day" at
  // 1, "<n> days" otherwise; an em dash without a usable figure.
  function pulledForwardText(dueInDays) {
    var days = Math.round(asNumber(dueInDays));
    if (isNaN(days)) {
      return EM_DASH;
    }
    return days === 1 ? '1 day' : days + ' days';
  }

  // The row's marker for an admin: the row's checkbox, at the head
  // of the row's first cell, labelled for assistive technology
  // "Add <item_code> at <site_code> to this order", unticked at
  // first — ticked when the block's chosen table holds the row's
  // item and site. The markers carry the row's item and site, read
  // back as strings. A non-admin's row carries no checkbox and
  // reads exactly as before.
  function topUpsChooseHtml(group, topUp) {
    var item = nonEmptyString(topUp.item_code) || '';
    var site = nonEmptyString(topUp.site_code) || '';
    var label =
      'Add ' +
      (item !== '' ? item : EM_DASH) +
      ' at ' +
      (site !== '' ? site : EM_DASH) +
      ' to this order';
    var table = state.chosenTopUps[group.supplier_code];
    var checked = !!(table && table[topUpKey(item, site)]);
    // While the block's own confirm is out the door the checkbox
    // holds still; the other blocks' stay live (their marker is
    // not set).
    var held = blockConfirming(String(group.supplier_code));
    return (
      '<input type="checkbox" class="op-top-up-choose" data-testid="orders-top-up-choose"' +
      ' data-item="' + esc(item) + '" data-site="' + esc(site) + '"' +
      ' aria-label="' + esc(label) + '"' +
      (checked ? ' checked' : '') +
      (held ? ' disabled' : '') +
      '>'
    );
  }

  // The entry's rows, in the answer's order: the item and site as
  // the plan's lines show them, the pulled-forward days, the
  // order-by date, the quantity in whole units, the value and the
  // holding cost in dollars and cents — and, for an admin (the
  // same role the release control reads, failing closed like it),
  // the choose checkbox at the head of the row's first cell, so
  // the row starts with it and a non-admin's table carries no
  // checkbox and no extra column, exactly as before.
  function topUpsTableHtml(group, entry) {
    var admin = state.role === ROLE_ADMIN;
    var topUps = Array.isArray(entry.top_ups) ? entry.top_ups : [];
    var rows = [];
    for (var i = 0; i < topUps.length; i++) {
      var topUp = topUps[i];
      if (!topUp || typeof topUp !== 'object') {
        continue; // a malformed top-up never breaks the table
      }
      rows.push(
        '<tr class="op-row" data-testid="orders-top-up">' +
        '<td class="op-cell-pair">' +
        (admin ? topUpsChooseHtml(group, topUp) : '') +
        esc(pairText(topUp.item_code, topUp.site_code)) +
        '</td>' +
        '<td class="op-cell-due">' + esc(pulledForwardText(topUp.due_in_days)) + '</td>' +
        '<td class="op-cell-date">' + esc(dateText(topUp.order_by)) + '</td>' +
        '<td class="op-cell-qty">' + esc(wholeNumber(topUp.quantity)) + '</td>' +
        '<td class="op-cell-money">' + esc(dollarsCents(topUp.value)) + '</td>' +
        '<td class="op-cell-money">' + esc(dollarsCents(topUp.holding_cost)) + '</td>' +
        '</tr>'
      );
    }
    return (
      '<div class="op-top-ups-region">' +
      '<table class="op-table op-top-ups-table" data-testid="orders-top-ups-lines">' +
      '<thead><tr>' +
      '<th scope="col">Item and Site</th>' +
      '<th scope="col">Pulled forward</th>' +
      '<th scope="col">Order by</th>' +
      '<th scope="col" class="op-th-num">Quantity</th>' +
      '<th scope="col" class="op-th-num">Value</th>' +
      '<th scope="col" class="op-th-num">Holding cost</th>' +
      '</tr></thead>' +
      '<tbody>' +
      rows.join('') +
      '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // The running line under the outcome, while at least one row of
  // the block is ticked: "With the chosen top-ups: <total>", the
  // block's total_value plus the ticked rows' value in dollars and
  // cents, the total added in whole cents, continuing " \u2014
  // meets the minimum." when the total stands at or above the
  // block's minimum, else " \u2014 still short by <minimum minus
  // total>." — and nothing with no row ticked.
  function topUpsChosenLineHtml(group, entry) {
    var chosen = chosenTopUpsOf(group, entry);
    if (chosen.length === 0) {
      return ''; // nothing ticked: no line
    }
    // The sum is kept in whole cents, not dollars: in dollars the
    // values drift in binary fractions — 533.92 + 70.8 + 395.28 is
    // 999.9999999999999, a total that shows as $1,000.00 yet
    // compares short of the 1000.00 minimum and reads "still short
    // by $0.00" — while the same cents add exactly: 53392 + 7080 +
    // 39528 is 100000.
    var totalCents = Math.round(asNumber(group.total_value) * 100);
    for (var i = 0; i < chosen.length; i++) {
      var value = asNumber(chosen[i].value);
      if (!isNaN(value)) {
        totalCents += Math.round(value * 100);
      }
    }
    var total = totalCents / 100;
    var text = 'With the chosen top-ups: ' + dollarsCents(total);
    var minimum = groupMinimum(group);
    if (!isNaN(total) && !isNaN(minimum)) {
      var minimumCents = Math.round(minimum * 100);
      text +=
        totalCents >= minimumCents
          ? ' ' + EM_DASH + ' meets the minimum.'
          : ' ' + EM_DASH + ' still short by ' + dollarsCents((minimumCents - totalCents) / 100) + '.';
    }
    return (
      '<p class="op-top-ups-chosen" data-testid="orders-top-ups-chosen">' +
      esc(text) +
      '</p>'
    );
  }

  // The outcome line under the entry's rows: the minimum is
  // reached, the remaining shortfall in dollars and cents, or —
  // with no top-up due at all — the answer's lookahead in days.
  function topUpsOutcomeHtml(entry) {
    var topUps = Array.isArray(entry.top_ups) ? entry.top_ups : [];
    var text;
    if (entry.reaches_minimum === true) {
      text = TOP_UPS_REACHES;
    } else if (topUps.length > 0) {
      text = 'Still short by ' + dollarsCents(entry.still_short) + ' after these.';
    } else {
      text =
        'Nothing due in the next ' +
        wholeNumber(state.topUps.lookahead_days) +
        ' days can top this order up.';
    }
    return (
      '<p class="op-top-ups-outcome" data-testid="orders-top-ups-outcome">' +
      esc(text) +
      '</p>'
    );
  }

  // The suggestion line, right after the section's heading and
  // before its table: "Suggested: <label>.
  // <suggestion_reason>", the label in a strong of class
  // op-top-ups-suggestion-label — when the entry carries a
  // suggestion of exactly "wait", "add_top_ups" or
  // "order_anyway" and a string suggestion_reason. Any other
  // entry — a missing or non-string reason, any other
  // suggestion, no suggestion at all — shows no line, and the
  // section reads exactly as before. Every value is inserted as
  // text.
  function topUpsSuggestionHtml(entry) {
    var suggestion = entry.suggestion;
    if (typeof suggestion !== 'string') {
      return ''; // no usable suggestion: no line
    }
    var label = TOP_UPS_SUGGESTIONS[suggestion];
    if (label === undefined || typeof entry.suggestion_reason !== 'string') {
      return ''; // an unknown suggestion or a missing reason: no line
    }
    return (
      '<p class="op-top-ups-suggestion" data-testid="orders-top-ups-suggestion">' +
      'Suggested: <strong class="op-top-ups-suggestion-label">' +
      esc(label) +
      '</strong>. ' +
      esc(entry.suggestion_reason) +
      '</p>'
    );
  }

  // The failed read's line and its Retry: the line
  // ([data-testid="orders-top-ups-error"]) with role="alert"
  // holding the message, and right after it the Retry button
  // ([data-testid="orders-top-ups-retry"]) that sends the read
  // again.
  function topUpsErrorHtml(message) {
    return (
      '<p class="op-top-ups-error" role="alert" data-testid="orders-top-ups-error">' +
      esc(message) +
      '</p>' +
      '<button type="button" class="btn btn-secondary op-top-ups-retry"' +
      ' data-testid="orders-top-ups-retry">Retry</button>'
    );
  }

  // The top-ups section of one short block: after the lines' table,
  // the "Suggested top-ups" heading and — while the read is out,
  // the looking line; on a failed or malformed read, the failure
  // line; otherwise the block's entry as a table and its outcome,
  // or the "no top-ups" line when the answer carries none for it.
  function topUpsSectionHtml(group) {
    if (!hasSupplier(group)) {
      return ''; // the block without supplier terms never carries it
    }
    var shortfall = groupShortfall(group);
    if (isNaN(shortfall) || shortfall <= 0) {
      return ''; // not short: no section, exactly as before
    }
    // The section carries the block's supplier code so a checkbox
    // change reads its block back, the way the release control
    // reads its own.
    var html =
      '<section class="op-top-ups" data-testid="orders-top-ups"' +
      ' data-supplier-code="' + esc(group.supplier_code) + '">' +
      '<h3 class="op-top-ups-title">' + esc(TOP_UPS_TITLE) + '</h3>';
    if (state.topUpsLoading) {
      html +=
        '<p class="op-top-ups-status" data-testid="orders-top-ups-status">' +
        esc(TOP_UPS_LOOKING) +
        '</p>';
    } else if (state.topUpsError) {
      html += topUpsErrorHtml(state.topUpsError);
    } else if (topUpsAnswerValid(state.topUps)) {
      var entry = topUpsEntryFor(group);
      if (entry) {
        html +=
          topUpsSuggestionHtml(entry) +
          topUpsTableHtml(group, entry) +
          topUpsOutcomeHtml(entry) +
          topUpsChosenLineHtml(group, entry);
      } else {
        html +=
          '<p class="op-top-ups-empty" data-testid="orders-top-ups-empty">' +
          esc(TOP_UPS_NONE) +
          '</p>';
      }
    } else {
      html += topUpsErrorHtml(global.Shared.loadErrorText(TOP_UPS_LOAD_WHAT, null));
    }
    html += '</section>';
    return html;
  }

  // The block's chosen top-ups for the release body, in the
  // table's (the answer's) order: one entry per ticked row of the
  // block — the block's supplier code and the row's item and site.
  // None when no row of the block is ticked, when the block is not
  // in the held plan, or when the held top-ups answer carries no
  // entry for it (no rows then to tick).
  function releaseChosenTopUps(supplierCode) {
    var out = [];
    var table = state.chosenTopUps[supplierCode];
    if (!table || !state.data || !answerValid(state.data)) {
      return out;
    }
    var group = null;
    var groups = groupsOf(state.data);
    for (var i = 0; i < groups.length; i++) {
      var candidate = groups[i];
      if (!candidate || typeof candidate !== 'object') {
        continue; // a malformed group never breaks the body
      }
      if (candidate.supplier_code === null || candidate.supplier_code === undefined) {
        continue;
      }
      if (String(candidate.supplier_code) !== String(supplierCode)) {
        continue;
      }
      group = candidate;
      break;
    }
    if (!group) {
      return out;
    }
    var entry = topUpsEntryFor(group);
    if (!entry) {
      return out;
    }
    var topUps = Array.isArray(entry.top_ups) ? entry.top_ups : [];
    for (var j = 0; j < topUps.length; j++) {
      var topUp = topUps[j];
      if (!topUp || typeof topUp !== 'object') {
        continue; // a malformed top-up never breaks the body
      }
      var item = nonEmptyString(topUp.item_code) || '';
      var site = nonEmptyString(topUp.site_code) || '';
      if (table[topUpKey(item, site)]) {
        out.push({ supplier_code: supplierCode, item_code: item, site_code: site });
      }
    }
    return out;
  }

  // A checkbox's change: the tick into (or out of) the block's
  // chosen table, by the block's supplier code (the top-ups
  // section's marker) and the row's item and site (the checkbox's
  // own markers); the moved tick closes the block's release, the
  // way "Cancel" does it — no request, and the preview's answer is
  // dropped when it lands if the preview's request is still out —
  // then a re-render: the running line follows. An identity that is
  // not resolved to admin fails closed: the checkbox renders for an
  // admin only.
  // A block whose own confirm is out the door does nothing: its
  // checkboxes are disabled then, and this guard stands behind the
  // disabled attribute — a tick in another block's checkbox is not
  // held, and it never touches the confirming block's release.
  function chooseTopUpRow(checkbox) {
    if (state.role !== ROLE_ADMIN) {
      return;
    }
    var wrap = checkbox.closest ? checkbox.closest('[data-supplier-code]') : null;
    if (!wrap) {
      return;
    }
    var code = wrap.getAttribute('data-supplier-code');
    if (code === null || code === '') {
      return;
    }
    if (blockConfirming(code)) {
      return; // a held confirm: the block's checkboxes do nothing
    }
    var item = checkbox.getAttribute('data-item') || '';
    var site = checkbox.getAttribute('data-site') || '';
    var table = state.chosenTopUps[code];
    if (!table) {
      table = state.chosenTopUps[code] = Object.create(null);
    }
    var key = topUpKey(item, site);
    if (checkbox.checked === true) {
      table[key] = true;
    } else {
      delete table[key];
    }
    closeRelease(code); // the moved tick closes the block's release
    render();
  }

  // The panel's own change listener on the view's root: a change
  // whose target is one of the block's top-up checkboxes gives it to
  // chooseTopUpRow, any other change does nothing — the view's own
  // listener handles the horizon select.
  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    if (target.getAttribute('data-testid') !== 'orders-top-up-choose') {
      return;
    }
    chooseTopUpRow(target);
  }

  // The panel's section: none of its own — its section sits in the
  // short supplier blocks, which the view renders through
  // groupSection.
  function renderPanel() {
    return '';
  }

  // The panel's click: the failed read's Retry sends the read
  // again and re-renders, so the blocks read "Looking for
  // top-ups…" while it is out — true for it, false for any other
  // target.
  function clickPanel(target) {
    if (
      target &&
      target.closest &&
      target.closest('[data-testid="orders-top-ups-retry"]')
    ) {
      sendTopUps();
      render();
      return true;
    }
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "topups". A second registration of the same name is a no-op: the
  // first registration wins and the existing object is left
  // untouched, so a duplicate script load never replaces the object
  // the view attached and never raises a page error.
  global.OrdersPanels = global.OrdersPanels || {};
  if (!global.OrdersPanels.topups) {
    global.OrdersPanels.topups = {
      attach: attach,
      render: renderPanel,
      reset: reset,
      click: clickPanel,
      groupSection: topUpsSectionHtml,
      planSettled: planSettled,
      addReleaseFields: addReleaseFields,
    };
  }
})(window);
