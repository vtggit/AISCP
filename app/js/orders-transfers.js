// AIERP planner screen — the Order plan view's transfers panel
// (#/orders, app/js/orders.js) in a module of its own, loaded right
// before the view. It registers itself on window.OrdersPanels under
// its name, "transfers", as an object with the four functions the
// view attaches — attach(host); render(), which returns the section's
// HTML; reset(), which clears the panel's fields on the view's
// state; and click(target), which answers true for the section's
// five buttons and false for any other target — plus the panel's
// lineMarks(): null while no row is marked, else a function that
// takes a plan line and answers the row's note element, or the empty
// string for a line no suggestion receives at. At boot, once the
// view has found #orders-root and before it adds its listeners, the
// view attaches the panel with one host object — the view's state
// (the panel's fields live there, read as state by the names the
// view's state literal's notes carry), render, wholeDollars,
// linesWord, EM_DASH, MIDDLE_DOT and ROLE_ADMIN — and the panel's
// attach binds those names to module variables and then clears the
// fields through resetTransfersState. The view calls the panel where
// it called the section: its render() in shellHtml's panelsHtml,
// where the transfer suggestions section used to sit, under the same
// condition; its reset() through resetPanels, where the view used to
// bump the section's sequences and clear its state fields; and its
// click(target) from the root's click handler, where the view
// handled the section's five buttons, stopping when it answers true.
// The plan rows' marks come to the view's groupsHtml through the
// panel's lineMarks: the row's note element and its data-transfer
// mark are the panel's to build.
//
// The panel's fields, on the view's state:
//
//   transfers: the newest successful transfers answer
//   transfersLoading: a transfers fetch is out
//   transfersError: the newest failed transfers request's message
//   transferRelease: the open transfer release panel (one at a time)
//
// The transfer suggestions section (issue #856): below the last
// supplier block, a section ([data-testid="orders-transfers"])
// headed "Transfer suggestions" holding the "Show transfer
// suggestions" button ([data-testid="orders-transfers-show"]), for
// every signed-in user, admin or not. The section sends
// GET /api/supply-plan/transfers through app/js/api.js only when
// that button is clicked — activating the view, the Refresh button
// and the horizon select send no transfers request — and once an
// answer has landed the button reads "Refresh transfer
// suggestions". While a read is out, the section carries
// aria-busy="true" and shows skeleton rows in the answer's place.
// The answer's summary
// ([data-testid="orders-transfers-summary"]) reads "<count>
// transfers · <total_value as whole dollars>"; the table
// ([data-testid="orders-transfers-lines"]) has one row per
// suggestion in the answer's order, with the columns Item, From,
// To, Quantity, Value (whole dollars, an em dash when null — the
// route's decimal string read as a number, the way the release
// groups' value is read) and Why (the arithmetic, as text). With
// no suggestions the section reads "No transfers suggested: no
// site holds surplus another site needs."; a failed read — whatever
// its status — or an answer that is not a transfers answer shows
// the "Couldn't load the transfer suggestions" line
// Shared.loadErrorText writes, with the read's own message when
// there is one, in [data-testid="orders-transfers-error"] with
// role="alert" and a Retry button
// ([data-testid="orders-transfers-retry"]) right after the line
// that sends the read again — the panel's click(target) answers
// true for it — without a page error and the supplier blocks
// unchanged. The section's answer, error and
// pending flag live in module state and survive a full re-render
// of #orders-root; sign-out clears them and an answer arriving
// after sign-out is discarded.
//
// The transfer marks (issue #862): once a transfers answer has
// landed, every plan line whose item_code and site_code equal a
// suggestion's item_code and to_site carries data-transfer="true"
// on its row and a note
// ([data-testid="orders-line-transfer"]) in its Quantity cell — one
// "transfer of <quantity> from site <from_site>" per matching
// suggestion, in the answer's order, joined by "; ", then " could
// cover this" when the suggestions' total stands at or above the
// line's quantity, else " covers part of this". Before an answer
// lands, while a transfers refresh is out the door, and on an
// empty or failed answer, no row is marked; the marks re-derive
// from module state on every render — a horizon change or a
// Refresh re-applies them with no new transfers request — and a
// later answer replaces them. They are notes only: no quantity,
// total or request body changes.
//
// The transfer release control (issue #883): admin only — the same
// role read the supplier release uses, the shared Auth identity's,
// off the screen's probe, failing closed (no control at all for a
// non-admin or an unresolved identity). For a resolved admin, the
// transfers table always gains a last column headed "Release",
// whatever the rows: every row whose suggestion source_system is
// "acumatica" carries a "Release" button
// ([data-testid="orders-transfer-release"]) in that cell, every
// other row's cell is empty, and every other column and cell reads
// as before. The button POSTs /api/supply-plan/transfers/release
// with exactly {"transfers": [{"item_code", "from_site",
// "to_site"}]} for that row — no quantity, no confirm — and the
// answer's panel ([data-testid="orders-transfer-panel"], below the
// table) lists each returned group's "<from_site> → <to_site>", its
// line count and each line's item and quantity, each unreleasable
// entry's item and reason, and the "Confirm transfer"
// ([data-testid="orders-transfer-confirm"]) and "Cancel"
// ([data-testid="orders-transfer-cancel"]) buttons. With no groups
// it reads "Nothing to release for this suggestion." and has no
// Confirm. Only one panel is open at a time; a newer preview
// replaces it. Confirm resends the same body with "confirm": true
// and the panel then shows each group's outcome
// ([data-testid="orders-transfer-outcome"]): "created" reads
// "Transfer <reference_nbr> created on hold", "exists" "Already
// released as <reference_nbr>", "error" "Failed: <error>". Both
// buttons are disabled while a request is out, so a double click
// sends one request; Cancel closes the panel and sends nothing. A
// 403 shows "Only an admin can release transfers.", a 409 or 503
// the server's detail, any other failure "The transfer could not be
// released." — each in [data-testid="orders-transfer-error"], and
// none changes the plan or the transfers table, which the release
// never refetches. The panel's state is module state (one panel at
// a time) and survives a full re-render; sign-out clears it and an
// answer arriving after sign-out is discarded.
(function (global) {
  'use strict';

  var TRANSFERS_PATH = '/api/supply-plan/transfers';
  var TRANSFERS_TITLE = 'Transfer suggestions';
  var TRANSFERS_SHOW_LABEL = 'Show transfer suggestions';
  var TRANSFERS_REFRESH_LABEL = 'Refresh transfer suggestions';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var TRANSFERS_LOAD_WHAT = 'the transfer suggestions';
  var TRANSFERS_EMPTY = 'No transfers suggested: no site holds surplus another site needs.';
  var TRANSFER_RELEASE_PATH = '/api/supply-plan/transfers/release';
  var TRANSFER_RELEASE_403 = 'Only an admin can release transfers.';
  var TRANSFER_RELEASE_FAILED = 'The transfer could not be released.';
  var NOTHING_TO_TRANSFER_RELEASE = 'Nothing to release for this suggestion.';

  // The outcome tokens the transfer release answer carries, and the
  // outcome line each one renders.
  var TRANSFER_OUTCOME_CLASS = {
    created: 'op-transfer-outcome--created',
    exists: 'op-transfer-outcome--exists',
    error: 'op-transfer-outcome--error',
  };

  // The view's state, bound by attach: the panel's fields live on it,
  // and the moved code reads them by the same names the view's state
  // literal's notes carry (the header above names them).
  var state = null;

  // The view's names, bound by attach before the panel is called: the
  // panel renders through the view's render, formats through the
  // view's wholeDollars and linesWord, and reads the em dash, the
  // middle dot and the admin role off the host.
  var render = null;
  var wholeDollars = null;
  var linesWord = null;
  var EM_DASH = null;
  var MIDDLE_DOT = null;
  var ROLE_ADMIN = null;

  // The transfers sequence: a reset (sign-out) invalidates a
  // transfers answer still out the door, so it can neither render
  // into the fresh session's state nor flip its button.
  var transfersSeq = 0;

  // The transfer release generation: a reset (sign-out) invalidates
  // a transfer release answer still out the door, so it can neither
  // render into the fresh session's state nor flip its buttons.
  var transferReleaseGen = 0;

  var esc = window.Shared.esc;

  var asNumber = window.Shared.asNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // Whole units (12 -> "12"); an em dash without a usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // Bind the host's names to module variables of the same names, then
  // clear the fields through resetTransfersState.
  function attach(host) {
    state = host.state;
    render = host.render;
    wholeDollars = host.wholeDollars;
    linesWord = host.linesWord;
    EM_DASH = host.EM_DASH;
    MIDDLE_DOT = host.MIDDLE_DOT;
    ROLE_ADMIN = host.ROLE_ADMIN;
    resetTransfersState();
  }

  // Clear the panel's fields on the view's state: bump both
  // sequences, so an answer still out the door belongs to a past
  // session, and clear the four fields as the view's reset() did.
  function resetTransfersState() {
    transfersSeq += 1;
    transferReleaseGen += 1;
    state.transfers = null;
    state.transfersLoading = false;
    state.transfersError = null;
    state.transferRelease = null;
  }

  /* ---------------------------- transfers ------------------------------ */

  // A well-formed transfers answer: an object (never an array or a
  // bare value) with a suggestions array. Anything else is a failed
  // load.
  function transfersAnswerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suggestions)
    );
  }

  // The on-demand fetch: GET /api/supply-plan/transfers through
  // app/js/api.js, sent only when the section's button is clicked —
  // never on view activation, the plan's Refresh or a horizon
  // change. A stale answer (a newer click, or the sign-out's reset)
  // is discarded; a failed read — whatever its status — lands in
  // module state as the "Couldn't load the transfer suggestions"
  // line Shared.loadErrorText writes with the read's own message,
  // and an answer that is not a transfers answer as that line
  // without a message, without a page error.
  function loadTransfers() {
    if (state.transfersLoading) {
      return; // a request is already out: one request per click
    }
    transfersSeq += 1;
    var mySeq = transfersSeq;
    state.transfersLoading = true;
    state.transfersError = null;
    render();
    global.Api.get(TRANSFERS_PATH).then(
      function (payload) {
        if (mySeq !== transfersSeq) {
          return; // a reset or a newer request happened: discard
        }
        state.transfersLoading = false;
        if (!transfersAnswerValid(payload)) {
          state.transfersError = global.Shared.loadErrorText(TRANSFERS_LOAD_WHAT, null);
        } else {
          state.transfers = payload;
        }
        render();
      },
      function (error) {
        if (mySeq !== transfersSeq) {
          return;
        }
        state.transfersLoading = false;
        state.transfersError = global.Shared.loadErrorText(TRANSFERS_LOAD_WHAT, error);
        render();
      }
    );
  }

  // The item-site index of a landed transfers answer: item_code,
  // then the receiving site (the suggestion's to_site), then the
  // suggestions that receive there, in the answer's order. Plain
  // null-prototype objects at every level: a hostile item code or
  // site ("__proto__", "constructor") is a key, never a property of
  // the index's own prototype.
  function makeTransferIndex(suggestions) {
    var index = Object.create(null);
    if (!Array.isArray(suggestions)) {
      return index;
    }
    for (var i = 0; i < suggestions.length; i++) {
      var suggestion = suggestions[i];
      if (!suggestion || typeof suggestion !== 'object') {
        continue; // a malformed suggestion never breaks the marks
      }
      var item = suggestion.item_code;
      var toSite = suggestion.to_site;
      if (
        typeof item !== 'string' ||
        item === '' ||
        typeof toSite !== 'string' ||
        toSite === ''
      ) {
        continue; // only a carried item and receiving site can match a line
      }
      if (!index[item]) {
        index[item] = Object.create(null);
      }
      var sites = index[item];
      if (!sites[toSite]) {
        sites[toSite] = [];
      }
      sites[toSite].push(suggestion);
    }
    return index;
  }

  // The marks the plan rows carry from a landed transfers answer:
  // null while the section is pending, has failed or has no answer
  // yet (no row is marked then), else the answer's item-site index.
  // They re-derive from module state on every render — a horizon
  // change or a plan Refresh re-applies them with no new transfers
  // request — and a later answer replaces them.
  function lineTransferMarks() {
    if (state.transfersLoading || state.transfersError || !state.transfers) {
      return null;
    }
    var suggestions = Array.isArray(state.transfers.suggestions)
      ? state.transfers.suggestions
      : [];
    if (suggestions.length === 0) {
      return null;
    }
    return makeTransferIndex(suggestions);
  }

  // The suggestions that receive at a line's item-site, from the
  // marks' index; null when the line matches none.
  function transferSuggestionsForLine(marks, line) {
    if (!marks) {
      return null;
    }
    if (typeof line.item_code !== 'string' || line.item_code === '') {
      return null;
    }
    if (typeof line.site_code !== 'string' || line.site_code === '') {
      return null;
    }
    var item = marks[line.item_code];
    if (!item) {
      return null;
    }
    return item[line.site_code] || null;
  }

  // The Quantity cell's note for a line the answer could cover: one
  // "transfer of <quantity> from site <from_site>" per matching
  // suggestion, in the answer's order, joined by "; ", then " could
  // cover this" when the suggestions' total stands at or above the
  // line's quantity (an equal total covers), else " covers part of
  // this".
  function transferNoteText(line, suggestions) {
    var total = 0;
    var parts = [];
    for (var i = 0; i < suggestions.length; i++) {
      var suggestion = suggestions[i];
      var quantity = asNumber(suggestion.quantity);
      if (!isNaN(quantity)) {
        total += quantity;
      }
      var fromSite = nonEmptyString(suggestion.from_site) || EM_DASH;
      parts.push('transfer of ' + wholeNumber(suggestion.quantity) + ' from site ' + fromSite);
    }
    var lineQuantity = asNumber(line.quantity);
    var covered = !isNaN(lineQuantity) && total >= lineQuantity;
    return parts.join('; ') + (covered ? ' could cover this' : ' covers part of this');
  }

  /* ------------------------- transfer release -------------------------- */

  // The transfer release control state (AC: module state, one panel
  // at a time, surviving a full re-render of #orders-root):
  //   item/from/to — the suggestion the open panel belongs to, as
  //                     the server carried it (the request body's)
  //   answered  — a preview or confirm answer has landed (the panel's
  //                 group listing is the answer's, not a guess)
  //   busy      — a preview or confirm request is out (buttons disabled)
  //   confirmed — a confirm answer has landed (the outcome lines show)
  //   error     — the newest failed request's message, or null
  function freshTransferRelease() {
    return {
      item: null,
      from: null,
      to: null,
      answered: false,
      busy: false,
      confirmed: false,
      groups: [],
      unreleasable: [],
      error: null,
    };
  }

  // The panel is up once it has something to show: an answered
  // preview (even an empty one) or a failed request's error.
  function transferReleasePanelOpen(rel) {
    return !!rel && (rel.answered || !!rel.error);
  }

  // The outcome line of a confirmed group; an em dash for an outcome
  // the answer does not name.
  function transferOutcomeText(group) {
    var outcome = group && typeof group.outcome === 'string' ? group.outcome : null;
    var referenceNbr = nonEmptyString(group && group.reference_nbr) || EM_DASH;
    if (outcome === 'created') {
      return 'Transfer ' + referenceNbr + ' created on hold';
    }
    if (outcome === 'exists') {
      return 'Already released as ' + referenceNbr;
    }
    if (outcome === 'error') {
      return 'Failed: ' + (nonEmptyString(group.error) || EM_DASH);
    }
    return EM_DASH;
  }

  function transferOutcomeClass(group) {
    var outcome = group && typeof group.outcome === 'string' ? group.outcome : null;
    return Object.prototype.hasOwnProperty.call(TRANSFER_OUTCOME_CLASS, outcome)
      ? TRANSFER_OUTCOME_CLASS[outcome]
      : '';
  }

  // The error of a failed transfer release request: a 403 is the
  // admin gate, a 409 or 503 carries the server's own detail,
  // everything else the generic message.
  function transferReleaseErrorMessage(error) {
    var status = error && typeof error.status === 'number' ? error.status : 0;
    if (status === 403) {
      return TRANSFER_RELEASE_403;
    }
    if (status === 409 || status === 503) {
      var detail = error && typeof error.message === 'string' ? error.message : '';
      return detail !== '' ? detail : TRANSFER_RELEASE_FAILED;
    }
    return TRANSFER_RELEASE_FAILED;
  }

  // The release body: exactly the one suggestion the row named —
  // the item, the giving site and the receiving site, never a
  // quantity; confirm adds only the confirm flag.
  function transferReleaseBody(rel, confirm) {
    var body = {
      transfers: [
        {
          item_code: rel.item,
          from_site: rel.from,
          to_site: rel.to,
        },
      ],
    };
    if (confirm) {
      body.confirm = true;
    }
    return body;
  }

  function sendTransferRelease(rel, confirm) {
    var myGen = transferReleaseGen;
    global.Api.request(TRANSFER_RELEASE_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(transferReleaseBody(rel, confirm)),
    }).then(
      function (data) {
        if (myGen !== transferReleaseGen || state.transferRelease !== rel) {
          return; // a reset happened: this answer belongs to a past session
        }
        rel.busy = false;
        rel.answered = true;
        if (confirm) {
          rel.confirmed = true;
        }
        rel.groups = data && Array.isArray(data.groups) ? data.groups : [];
        rel.unreleasable =
          data && Array.isArray(data.unreleasable) ? data.unreleasable : [];
        render();
      },
      function (error) {
        if (myGen !== transferReleaseGen || state.transferRelease !== rel) {
          return;
        }
        rel.busy = false;
        rel.error = transferReleaseErrorMessage(error);
        render();
      }
    );
  }

  // The preview: one POST without confirm; the panel opens on the
  // answer (or on the failure's error), replacing any panel that was
  // open. A role the identity does not resolve to admin fails closed.
  function startTransferPreview(item, from, to) {
    if (state.role !== ROLE_ADMIN) {
      return; // fail closed
    }
    var open = state.transferRelease;
    if (open && open.busy) {
      return; // a request is already out: one request at a time
    }
    var rel = freshTransferRelease();
    rel.item = item;
    rel.from = from;
    rel.to = to;
    rel.busy = true;
    state.transferRelease = rel;
    render();
    sendTransferRelease(rel, false);
  }

  function confirmTransferRelease() {
    if (state.role !== ROLE_ADMIN) {
      return;
    }
    var rel = state.transferRelease;
    if (!rel || rel.busy || rel.groups.length === 0) {
      return;
    }
    rel.busy = true;
    rel.error = null;
    render();
    sendTransferRelease(rel, true);
  }

  // Cancel closes the panel and sends nothing; it is a no-op while a
  // request is out (its button is disabled then).
  function cancelTransferRelease() {
    var rel = state.transferRelease;
    if (!rel || rel.busy) {
      return;
    }
    state.transferRelease = null;
    render();
  }

  // The skeleton rows in the answer's place while a read is out:
  // three bars, no text — the section's aria-busy carries the news.
  function transfersSkeletonHtml() {
    return (
      '<div class="op-transfers-skel" data-testid="orders-transfers-loading" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel skel-line"></div>' +
      '</div>'
    );
  }

  // The transfer suggestions section, below the last supplier
  // block: the heading and the button (the "Refresh" label once an
  // answer has landed), the newest failed request's error, and the
  // answer's summary and table — or the no-suggestions note. While
  // a read is out, the section carries aria-busy="true" and shows
  // the skeleton rows in the answer's place. Every API value is
  // inserted as text, never as markup; the section is not
  // role-gated — every signed-in user sees it.
  function transfersSectionHtml() {
    var label =
      state.transfers !== null ? TRANSFERS_REFRESH_LABEL : TRANSFERS_SHOW_LABEL;
    var html =
      '<section class="op-transfers" data-testid="orders-transfers"' +
      (state.transfersLoading ? ' aria-busy="true"' : '') +
      '>' +
      '<header class="op-transfers-head">' +
      '<h2 class="op-transfers-title">' + esc(TRANSFERS_TITLE) + '</h2>' +
      '<button type="button" class="btn btn-secondary op-transfers-btn"' +
      ' data-testid="orders-transfers-show"' +
      (state.transfersLoading ? ' disabled' : '') +
      '>' + esc(label) + '</button>' +
      '</header>';
    if (state.transfersLoading) {
      html += transfersSkeletonHtml();
    }
    if (state.transfersError) {
      html +=
        '<p class="op-transfers-error" role="alert" data-testid="orders-transfers-error">' +
        esc(state.transfersError) +
        '</p>' +
        '<button type="button" class="btn btn-secondary op-transfers-retry"' +
        ' data-testid="orders-transfers-retry">Retry</button>';
    }
    if (!state.transfersLoading && !state.transfersError && state.transfers) {
      html += transfersAnswerHtml(state.transfers);
    }
    // The release panel (admin only) sits below the table: module
    // state, so it survives the section's re-renders; one at a time.
    html += transferReleasePanelHtml();
    return html + '</section>';
  }

  // The answer's body: the no-suggestions note when the answer
  // carries none, else the summary and the rows' table (one row per
  // suggestion, in the answer's order).
  function transfersAnswerHtml(data) {
    var suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
    if (suggestions.length === 0) {
      return (
        '<p class="op-transfers-empty" data-testid="orders-transfers-empty">' +
        esc(TRANSFERS_EMPTY) +
        '</p>'
      );
    }
    var html =
      '<p class="op-transfers-summary" data-testid="orders-transfers-summary">' +
      esc(transfersSummaryText(data)) +
      '</p>';
    var rows = [];
    for (var i = 0; i < suggestions.length; i++) {
      var suggestion = suggestions[i];
      if (!suggestion || typeof suggestion !== 'object') {
        continue; // a malformed suggestion never breaks the table
      }
      rows.push(transferRowHtml(suggestion));
    }
    html +=
      '<div class="op-transfers-region">' +
      '<table class="op-table op-transfers-table" data-testid="orders-transfers-lines">' +
      '<thead><tr>' +
      '<th scope="col">Item</th>' +
      '<th scope="col">From</th>' +
      '<th scope="col">To</th>' +
      '<th scope="col" class="op-th-num">Quantity</th>' +
      '<th scope="col" class="op-th-num">Value</th>' +
      '<th scope="col">Why</th>' +
      (state.role === ROLE_ADMIN ? '<th scope="col">Release</th>' : '') +
      '</tr></thead>' +
      '<tbody>' +
      rows.join('') +
      '</tbody>' +
      '</table>' +
      '</div>';
    return html;
  }

  // The summary: "<count> transfers · <total as whole dollars>". The
  // count is the answer's suggestion_count (its suggestions' length
  // when the count is not a usable figure); total_value is the
  // route's decimal string, read as a number like the release
  // groups' value.
  function transfersSummaryText(data) {
    var count = asNumber(data.suggestion_count);
    if (isNaN(count)) {
      count = Array.isArray(data.suggestions) ? data.suggestions.length : 0;
    }
    return (
      wholeNumber(count) +
      ' transfers ' +
      MIDDLE_DOT +
      ' ' +
      wholeDollars(data.total_value)
    );
  }

  // One row per suggestion: the item, the giving and receiving
  // sites, the quantity, the value (whole dollars, an em dash when
  // the answer carries none) and the arithmetic as text.
  function transferRowHtml(suggestion) {
    var why =
      typeof suggestion.arithmetic === 'string' && suggestion.arithmetic !== ''
        ? suggestion.arithmetic
        : EM_DASH;
    return (
      '<tr class="op-transfers-row">' +
      '<td class="op-cell-pair">' +
      esc(nonEmptyString(suggestion.item_code) || EM_DASH) +
      '</td>' +
      '<td class="op-transfers-site">' +
      esc(nonEmptyString(suggestion.from_site) || EM_DASH) +
      '</td>' +
      '<td class="op-transfers-site">' +
      esc(nonEmptyString(suggestion.to_site) || EM_DASH) +
      '</td>' +
      '<td class="op-cell-qty-num">' + esc(wholeNumber(suggestion.quantity)) + '</td>' +
      '<td class="op-cell-money">' + esc(wholeDollars(suggestion.value)) + '</td>' +
      '<td class="op-cell-why">' + esc(why) + '</td>' +
      transferReleaseCellHtml(suggestion) +
      '</tr>'
    );
  }

  // The last column's cell (admin only, the column itself being
  // admin-only): the Release button for an "acumatica" suggestion,
  // an empty cell for every other row. The button's markers carry the
  // suggestion's item and sites, escaped and read back as strings.
  function transferReleaseCellHtml(suggestion) {
    if (state.role !== ROLE_ADMIN) {
      return ''; // no column at all for a non-admin
    }
    var rel = state.transferRelease;
    var source = nonEmptyString(suggestion.source_system);
    if (source !== 'acumatica') {
      return '<td class="op-transfer-release-cell"></td>';
    }
    var item = nonEmptyString(suggestion.item_code) || '';
    var from = nonEmptyString(suggestion.from_site) || '';
    var to = nonEmptyString(suggestion.to_site) || '';
    return (
      '<td class="op-transfer-release-cell">' +
      '<button type="button" class="btn btn-primary op-transfer-release"' +
      ' data-testid="orders-transfer-release"' +
      (rel && rel.busy ? ' disabled' : '') +
      ' data-item="' + esc(item) + '"' +
      ' data-from="' + esc(from) + '"' +
      ' data-to="' + esc(to) + '"' +
      '>Release</button>' +
      '</td>'
    );
  }

  // The preview/confirm panel, below the table, from module state
  // only: the group listing (the sites' pair, the line count and each
  // line's item and quantity), the outcome lines of a confirmed
  // release, the unreleasable entries' item and reason, the newest
  // error, and the buttons — disabled while a request is out.
  // Every API value is inserted as text, never as markup.
  function transferReleasePanelHtml() {
    var rel = state.transferRelease;
    if (!transferReleasePanelOpen(rel)) {
      return '';
    }
    var html = '<div class="op-transfer-panel" data-testid="orders-transfer-panel">';
    if (rel.groups.length > 0) {
      html += '<ul class="op-transfer-panel-groups">';
      for (var i = 0; i < rel.groups.length; i++) {
        var group = rel.groups[i];
        if (!group || typeof group !== 'object') {
          continue; // a malformed group never breaks the panel
        }
        var fromSite = nonEmptyString(group.from_site) || EM_DASH;
        var toSite = nonEmptyString(group.to_site) || EM_DASH;
        var lines = Array.isArray(group.lines) ? group.lines : [];
        html +=
          '<li class="op-transfer-panel-group">' +
          '<span class="op-transfer-panel-sites">' +
          esc(fromSite + ' \u2192 ' + toSite) +
          '</span>' +
          '<span class="op-transfer-panel-count">' +
          esc(lines.length + ' ' + linesWord(lines.length)) +
          '</span>';
        for (var j = 0; j < lines.length; j++) {
          var line = lines[j];
          if (!line || typeof line !== 'object') {
            continue; // a malformed line never breaks the panel
          }
          html +=
            '<span class="op-transfer-panel-line">' +
            '<span class="op-transfer-panel-line-item">' +
            esc(nonEmptyString(line.item_code) || EM_DASH) +
            '</span>' +
            '<span class="op-transfer-panel-line-qty">' +
            esc(wholeNumber(line.quantity)) +
            '</span>' +
            '</span>';
        }
        if (rel.confirmed) {
          html +=
            '<span class="op-transfer-outcome ' + transferOutcomeClass(group) + '"' +
            ' data-testid="orders-transfer-outcome">' +
            esc(transferOutcomeText(group)) +
            '</span>';
        }
        html += '</li>';
      }
      html += '</ul>';
    } else if (rel.answered) {
      html +=
        '<p class="op-transfer-panel-none" data-testid="orders-transfer-none">' +
        esc(NOTHING_TO_TRANSFER_RELEASE) +
        '</p>';
    }
    if (rel.unreleasable.length > 0) {
      html += '<ul class="op-transfer-panel-unreleasable">';
      for (var k = 0; k < rel.unreleasable.length; k++) {
        var entry = rel.unreleasable[k];
        if (!entry || typeof entry !== 'object') {
          continue;
        }
        html +=
          '<li class="op-transfer-panel-unreleasable-item">' +
          esc(nonEmptyString(entry.item_code) || EM_DASH) +
          ' ' + EM_DASH + ' ' +
          esc(nonEmptyString(entry.reason) || EM_DASH) +
          '</li>';
      }
      html += '</ul>';
    }
    html += '<div class="op-transfer-panel-actions">';
    if (rel.groups.length > 0) {
      html +=
        '<button type="button" class="btn btn-primary op-transfer-confirm"' +
        ' data-testid="orders-transfer-confirm"' +
        (rel.busy ? ' disabled' : '') +
        '>Confirm transfer</button>';
    }
    html +=
      '<button type="button" class="btn btn-secondary op-transfer-cancel"' +
      ' data-testid="orders-transfer-cancel"' +
      (rel.busy ? ' disabled' : '') +
      '>Cancel</button>' +
      '</div>';
    if (rel.error) {
      html +=
        '<p class="op-transfer-panel-error" role="alert" data-testid="orders-transfer-error">' +
        esc(rel.error) +
        '</p>';
    }
    html += '</div>';
    return html;
  }

  // The plan rows' marks, for the view's groupsHtml: null while no
  // row is marked (the answer pending, failed or not landed yet),
  // else a function that takes a plan line and answers the row's
  // note element — the element the view's quantityHtml used to
  // build, holding the line's transferNoteText — or the empty string
  // for a line no suggestion receives at.
  function lineMarks() {
    var marks = lineTransferMarks();
    if (!marks) {
      return null;
    }
    return function (line) {
      var suggestions = transferSuggestionsForLine(marks, line);
      if (!suggestions) {
        return '';
      }
      return (
        '<span class="op-note op-note--transfer" data-testid="orders-line-transfer">' +
        esc(transferNoteText(line, suggestions)) +
        '</span>'
      );
    };
  }

  // The section's five buttons, as the view's root click handler
  // handled them: the show/refresh read, the failed read's Retry,
  // the row's release preview, the panel's confirm and the panel's
  // cancel — true for each, false for any other target.
  function click(target) {
    if (!target || !target.closest) {
      return false;
    }
    if (target.closest('[data-testid="orders-transfers-show"]')) {
      loadTransfers();
      return true;
    }
    if (target.closest('[data-testid="orders-transfers-retry"]')) {
      loadTransfers();
      return true;
    }
    if (target.closest('[data-testid="orders-transfer-release"]')) {
      var transferBtn = target.closest('[data-testid="orders-transfer-release"]');
      startTransferPreview(
        transferBtn.getAttribute('data-item'),
        transferBtn.getAttribute('data-from'),
        transferBtn.getAttribute('data-to')
      );
      return true;
    }
    if (target.closest('[data-testid="orders-transfer-confirm"]')) {
      confirmTransferRelease();
      return true;
    }
    if (target.closest('[data-testid="orders-transfer-cancel"]')) {
      cancelTransferRelease();
      return true;
    }
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "transfers". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load never replaces the object
  // the view attached and never raises a page error.
  global.OrdersPanels = global.OrdersPanels || {};
  if (!global.OrdersPanels.transfers) {
    global.OrdersPanels.transfers = {
      attach: attach,
      render: transfersSectionHtml,
      reset: resetTransfersState,
      click: click,
      lineMarks: lineMarks,
    };
  }
})(window);
