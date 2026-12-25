// AIERP planner screen — the Exceptions view (#/exceptions).
//
// #/exceptions is the triage list of what needs attention today,
// across every planning signal: GET /api/exceptions through
// app/js/api.js, fetched on view activation and on the Refresh
// button ([data-testid="exceptions-refresh"]). Every list fetch
// carries the query string include_proposal=true — with
// include_snoozed=true first while the "Show snoozed" checkbox
// ([data-testid="exceptions-show-snoozed"]) is ticked — and the
// checkbox refetches with that query when ticked, and with
// include_proposal=true again when unticked; every other list fetch
// (after a successful action, on each change of "Show snoozed")
// uses the same path. A server from before the proposal read
// ignores the parameter and answers rows without a proposal key,
// and the screen then renders exactly as before. A request-sequence
// guard renders only the newest answer, and a skeleton shows while
// a fetch is out. Each activation and each Refresh also reads
// GET /api/erp-sources once, for the rows' ERP tags and the
// toolbar's ERP filter — the list never waits for that read, and
// the list's own refetches (after an action, on a change of "Show
// snoozed", on Retry) do not repeat it. Whether the viewer is an
// admin is read from
// GET /api/auth/me's roles, exactly as the Push to ERP view does:
// an unknown or failed read fails closed — the Actions column and
// its buttons render only once /api/auth/me positively says the
// user's roles include "admin".
//
// The summary ([data-testid="exceptions-summary"]) reads
// "<high> high · <medium> medium · <acknowledged> acknowledged" from
// the answer's counts. When the answer's sources_failed is not empty,
// a note ([data-testid="exceptions-sources-failed"]) reads "Some
// signals could not be read: " followed by the source names joined
// with ", " — the rows that did load still render.
// When the answer's counts.new is a number above 0, a line
// ([data-testid="exceptions-new-count"]) reads "<n> new today"
// directly after the summary; otherwise there is no such element.
// The "New only" checkbox ([data-testid="exceptions-new-only"]),
// next to "Show snoozed", filters the current answer client-side to
// the rows whose new is true — it makes no request, unticking
// restores the full list, a refetch keeps the tick, and with
// nothing new the table is replaced by "Nothing new today."
// The "Signal" filter ([data-testid="exceptions-kind-filter"], a
// select aria-labelled "Signal", next to "New only") offers
// "All signals" and then one option per distinct kind in the
// current answer, in the order the kinds first appear, each
// reading the words of that kind's first row and carrying the
// kind as its value. Choosing a kind shows only that kind's rows,
// client-side — it makes no request, it combines with "New only"
// (a row shows only when it passes both), and a combination that
// leaves no row replaces the table with "No exceptions match these
// filters."; "All signals" chosen, the screen behaves exactly as
// before, "New only" alone keeping its "Nothing new today." A
// refetch keeps the choice while the answer still carries the kind
// and returns to "All signals" otherwise.
//
// The find box ([data-testid="exceptions-find"], a search input
// labelled "Find" in a div.ex-find after the Signal filter and
// the ERP filter, before Refresh) filters the current answer
// client-side at every keystroke: a row shows only when its item
// code, site code, the words of its Signal column or its detail
// holds the box's trimmed text, in any case. It makes no request
// and combines with "New only", the Signal filter and the ERP
// filter, a row showing only when it passes every one in force;
// a combination that leaves no row replaces the table with "No
// exceptions match these filters." — "New only" alone, with the
// box empty, keeping "Nothing new today." A refetch keeps the
// text and applies it to the new answer; a reset (sign-out)
// clears it. The trimmed text is part of the listKey.
//
// While the newest GET /api/erp-sources answer names two or more
// ERPs, the toolbar carries the "ERP" filter
// ([data-testid="exceptions-erp-filter"], a select aria-labelled
// "ERP filter" after the Signal filter, sharing its style rule):
// "All ERPs" first, then one option per source, each reading the
// source's label, in the answer's order. A chosen ERP shows only
// the rows that carry its tag — client-side, it makes no request —
// and it combines with "New only" and the Signal filter: a row
// shows only when it passes all three, and a combination that
// leaves no row replaces the table with the same "No exceptions
// match these filters." the Signal filter shows. The choice stays
// through every later read while the newest sources answer still
// names the ERP and returns to "All ERPs" otherwise. Only the
// newest sources answer applies, behind its own sequence guard the
// way the list's is, and a reset (sign-out) drops an answer still
// on its way. A failed read, or an answer that names fewer than
// two ERPs, shows no tag, no filter and no error: the screen reads
// as it does without the answer.
//
// The table ([data-testid="exceptions-table"]) has one row per
// exception ([data-testid="exceptions-row"]): the rows without an
// answer first and the answered rows after them, each group in the
// answer's order, the partition applied to the rows that remain
// after the client-side filters ("New only", the Signal, the ERP
// filter and the find box) and to whatever answer the "Show
// snoozed" refetch returns:
// Severity ("High" or "Medium", the raw value on the cell's
// data-severity attribute), Signal (the words of the row's kind:
// the kind map's name for a kind it names, whatever the row's
// title is, any other kind's title, and the raw kind only when
// that title is missing, empty or holds no text; a row without a
// kind shows the dash — a row whose new is true shows the "New"
// badge ([data-testid="exceptions-new"]) in the cell, after the
// words),
// Item and Site ("<item> / <site>", an em dash when both are null;
// a row whose item_code and site_code are both non-empty strings
// and whose item-site the newest sources answer gives a source
// shows the ERP tag ([data-testid="exceptions-erp-tag"], a span
// after the codes, one space between them, reading
// Shared.erpLabel of the source, inserted as text) — every other
// row's cell stays as it is),
// Detail, Detected (detected_on), Status ("Answered"
// while unacknowledged and answered, "New" while unacknowledged
// without an answer; otherwise "Acknowledged by <name>", or
// "Acknowledged" without a name, followed by " · snoozed until
// <date>" when the row is snoozed) and Open — a link
// ([data-testid="exceptions-open"]) whose href is the row's view,
// rendered only when the view starts with "#/"; any other value
// renders no link. A view that is exactly "#/demand", "#/buffers"
// or "#/expedite" gains "?item=<code>&site=<code>", each code
// percent-encoded, only when the row's item_code and site_code
// are both non-empty strings. A queue view that does not name its
// row (no "?item=" or "&item=" in it) gains
// "&item=<code>&site=<code>", each code percent-encoded, under the
// same condition — the queue selects the row from its link, as it
// does from the Overview's links. Every other view is the link as
// it is.
//
// A row whose proposal is an object — not an array — with a
// non-empty string reason shows the answer line under the detail:
// a div.ex-proposal ([data-testid="exceptions-proposal"]) inside
// the row's Detail cell (td.ex-detail), after the detail text — the
// detail (or its em dash) stays the cell's first child, a text
// node, and the line is the cell's only element. The line reads
// "Answered by: <reason>" followed, when recorded_at is a string
// whose start matches "YYYY-MM-DD[T ]HH:MM", by " Recorded by
// <name> at <date> <time> UTC.", <name> the recorded_by_name — "
// Recorded at <date> <time> UTC." when recorded_by_name is null,
// empty or not text; any other recorded_at leaves the sentence out,
// so a null or missing proposal and an unparseable recorded_at
// render nothing new and no invalid date. The line reads no other
// field of the proposal (not record_kind), so a later kind of
// answering record needs no change here, and it is built with the
// module's el helper: reason and name reach the page as text
// (textContent), never through innerHTML. An acknowledged row and a
// snoozed row shown with "Show snoozed" ticked show the line like
// any other row; a row without a line keeps its Detail cell exactly
// as before, the detail its only content.
//
// The Actions column is admin only. An unacknowledged row has
// "Acknowledge" ([data-testid="exceptions-ack"]), which sends
// PUT /api/exceptions/ack with exactly {"key": <key>}; every row has
// "Snooze 7 days" ([data-testid="exceptions-snooze"]), which sends
// the same PUT with snooze_until set to the answer's as_of plus 7
// days (an ISO date); an acknowledged row has "Clear"
// ([data-testid="exceptions-clear"]), which sends
// DELETE /api/exceptions/ack?key=<url-encoded key>. After a success
// the list is fetched again. A 403 shows "Only an admin can
// acknowledge exceptions.", any other failure shows "The change could
// not be saved.", inline in [data-testid="exceptions-action-error"].
// A non-admin sees no Actions column and a note reading "Only an
// admin can acknowledge exceptions."
//
// With no rows the table is replaced by "No exceptions today."; a
// failed fetch — or an answer that is not a list of rows — shows
// the load-error block in place of the table: the "Couldn't load
// the exceptions" line Shared.loadErrorText writes, with the
// read's own message when there is one, and a Retry button
// ([data-testid="exceptions-retry"]) that re-reads the list. Every
// API value is inserted through the DOM APIs as text, never through
// innerHTML. Sign-out resets the view to its first-load state.
//
// Every redraw of the view goes through the Shared.placeKeeper
// helper (app/js/shared.js) bound to the view's root and its
// .ex-scroll table region: the rebuild replaces the root's
// contents, and the helper then puts two things back. The table
// region's scroll height comes back while the listKey stays the
// same and starts at the region's top with another; the listKey is
// "Show snoozed", "New only", the Signal and the ERP filter and
// the find's trimmed text in one value, and null without an
// answer. The keyboard focus goes back
// to the control that held it — found by its tag, its id, its
// name, its data-* attributes and the data-row of the row it stands
// in, a text field with its caret — or, when the row is still
// drawn but no longer has that control, to the row itself, given a
// tabindex of -1, or, when the row is gone, to the row now in its
// place, or the last one when the list got shorter; the fallback
// always lands on a row, never on one of its controls, so a second
// press of Enter cannot act on it. Each table row carries the
// exception's key in its data-row attribute. While a skeleton or
// the load-error block stands in for the table, or while the
// control is disabled, the height and the focus wait for the next
// redraw that draws the list; a focus the user has moved to another
// control in the meantime stays there.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/exceptions';
  var ACK_PATH = '/api/exceptions/ack';
  var ME_PATH = '/api/auth/me';
  var SOURCES_PATH = '/api/erp-sources';

  var ROOT_ID = 'exceptions-root';
  var VIEW_ID = 'view-exceptions';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  var MIDDLE_DOT = '\u00b7';

  var EMPTY = 'No exceptions today.';
  var NEW_ONLY_EMPTY = 'Nothing new today.';
  var FILTER_EMPTY = 'No exceptions match these filters.';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the exceptions';
  var ADMIN_NOTE = 'Only an admin can acknowledge exceptions.';
  var ACTION_403 = 'Only an admin can acknowledge exceptions.';
  var ACTION_FAILED = 'The change could not be saved.';
  var SOURCES_FAILED_PREFIX = 'Some signals could not be read: ';

  // hasOwnProperty-guarded look-up: a bare bracket read would hand
  // Object.prototype back for a "__proto__" kind, and the cell would
  // read "[object Object]" instead of the raw value.
  var KIND_LABEL = {
    buffer_stocked_out: 'Buffer stocked out',
    buffer_critical: 'Buffer critical',
    stockout_likely: 'Stockout likely',
    stockout_at_risk: 'Stockout at risk',
    forecast_bias: 'Forecast bias',
    expedite_after_stockout: 'Arrives after stockout',
    expedite_late: 'Late purchase line',
    release_awaiting_approval: 'Awaiting ERP approval',
    transfer_awaiting_release: 'Transfer awaiting release',
    release_failed: 'Release failed',
    transfer_failed: 'Transfer failed',
    erp_push_failed: 'ERP push failed',
    sop_signoff_due: 'S&OP sign-off due',
    erp_code_clash: 'Same codes in two ERPs',
    erp_currency_mismatch: 'ERP reports in another currency',
    cross_erp_opportunity: 'Short in one ERP, excess in the other',
    supplier_risk_high: 'High-risk supplier',
    sole_source_short: 'Sole source, short of stock',
    order_below_minimum: 'Order below supplier minimum',
    standing_grant_run: 'Standing grant run needs attention',
    demand_basis_switch: 'Demand basis to review',
  };

  var COLUMNS = ['Severity', 'Signal', 'Item and Site', 'Detail', 'Detected', 'Status', 'Open'];

  function freshState() {
    return {
      isAdmin: false, // positive /api/auth/me answer only (fail closed)
      answer: null, // the newest GET /api/exceptions answer
      loading: false, // a list fetch is out
      error: null, // the newest failed fetch's message
      showSnoozed: false, // the "Show snoozed" checkbox
      newOnly: false, // the "New only" client-side filter
      kindFilter: '', // the "Signal" kind filter ('' = All signals)
      find: '', // the find box's text, as typed
      erpSources: null, // the newest applied GET /api/erp-sources index, or none
      erpFilter: '', // the "ERP" filter's choice ('' = All ERPs)
      acting: false, // an action request is out
      actionError: null, // the newest failed action's message
    };
  }

  var state = freshState();

  // The request-sequence guards: only the newest fetch of each kind
  // renders; anything still out the door after a newer fetch (or after
  // a reset) belongs to the past.
  var listSeq = 0;
  var meSeq = 0;
  var sourcesSeq = 0;
  // The action generation: a reset (sign-out) invalidates an action
  // answer still out the door, so it can neither render into the fresh
  // session's state nor trigger a follow-up fetch.
  var actionGen = 0;

  var rootEl = null;
  var keeper = null; // Shared.placeKeeper on rootEl and .ex-scroll

  /* ------------------------------ helpers ------------------------------ */

  var isFiniteNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // The key of what the table shows: "Show snoozed", "New only",
  // the Signal and the ERP filter and the find's trimmed text in
  // one value, null without an answer. While it stays the same
  // across a redraw the table region keeps its scroll height; with
  // another it starts at its top.
  function listKey() {
    if (!state.answer) {
      return null;
    }
    return (
      (state.showSnoozed ? '1' : '0') +
      '\u0000' +
      (state.newOnly ? '1' : '0') +
      '\u0000' +
      state.kindFilter +
      '\u0000' +
      state.erpFilter +
      '\u0000' +
      trimmedFind()
    );
  }

  // The find box's text, trimmed: empty when the box holds only
  // whitespace, the text itself (as typed) otherwise. The listKey
  // and the find match both read it, so a new find starts the
  // table at its top and an empty box filters nothing.
  function trimmedFind() {
    return typeof state.find === 'string' ? state.find.trim() : '';
  }

  function pad2(n) {
    return (n < 10 ? '0' : '') + n;
  }

  // One element built by the DOM APIs: a class, an optional text and
  // an optional attribute map. API values reach the page as text or
  // plain attribute values only, never through innerHTML.
  function el(tag, className, text, attrs) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = text;
    }
    if (attrs) {
      for (var name in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, name)) {
          node.setAttribute(name, attrs[name]);
        }
      }
    }
    return node;
  }

  function countOf(counts, key) {
    if (!counts || !isFiniteNumber(counts[key])) {
      return 0;
    }
    return Math.round(counts[key]);
  }

  // The answer's "new today" figure: 0 unless the answer carries a
  // numeric counts.new above 0 — a missing, non-numeric or
  // non-positive field renders no count line.
  function newTodayCount() {
    var counts = state.answer ? state.answer.counts : null;
    if (!counts || !isFiniteNumber(counts.new) || counts.new <= 0) {
      return 0;
    }
    return Math.round(counts.new);
  }

  // The words of the row's kind, shared by the Signal column and
  // the Signal filter: a kind named in KIND_LABEL keeps its map
  // name, whatever the row's title is; any other kind answers the
  // row's title, and the raw kind only when the title holds no
  // text — missing, not a string, or only whitespace — so a kind
  // the screen does not know stays readable. A row without a kind
  // shows the dash; the words reach the page as text only.
  function kindLabel(row) {
    var kind = row ? row.kind : null;
    if (kind === null || kind === undefined) {
      return EM_DASH;
    }
    if (Object.prototype.hasOwnProperty.call(KIND_LABEL, kind)) {
      return KIND_LABEL[kind];
    }
    var title = nonEmptyString(row ? row.title : null);
    if (title !== null && title.trim() !== '') {
      return title;
    }
    return String(kind);
  }

  // One row per distinct kind in the answer, in the order the
  // kinds first appear among its rows: the kind's first row, the
  // row the Signal filter's option for that kind reads its words
  // from. A malformed row contributes nothing, and a row whose
  // kind is absent contributes none either. The seen map has a
  // null prototype: on a plain object a kind named "__proto__"
  // would hit the prototype's setter, store nothing, and earn
  // one entry per row.
  function firstRowPerKind(rows) {
    var firstRows = [];
    var seen = Object.create(null);
    if (!Array.isArray(rows)) {
      return firstRows;
    }
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the filter
      }
      var kind = row.kind;
      if (kind === null || kind === undefined) {
        continue;
      }
      var key = String(kind);
      if (!Object.prototype.hasOwnProperty.call(seen, key)) {
        seen[key] = true;
        firstRows.push(row);
      }
    }
    return firstRows;
  }

  // Does the row pass the Signal filter? "All signals" (the empty
  // choice) passes every row; a chosen kind passes only rows whose
  // kind is that same value.
  function kindMatches(row) {
    if (state.kindFilter === '') {
      return true;
    }
    if (row.kind === null || row.kind === undefined) {
      return false;
    }
    return String(row.kind) === state.kindFilter;
  }

  // Does the row pass the find box? An empty (whitespace-only)
  // box passes every row; otherwise the trimmed text, in any
  // case, must be held by the item code, the site code, the
  // words of the Signal column or the detail — a non-string
  // field holds nothing.
  function findMatches(row) {
    var needle = trimmedFind().toLowerCase();
    if (needle === '') {
      return true;
    }
    var fields = [
      row ? row.item_code : null,
      row ? row.site_code : null,
      kindLabel(row),
      row ? row.detail : null,
    ];
    for (var i = 0; i < fields.length; i++) {
      if (typeof fields[i] === 'string' && fields[i].toLowerCase().indexOf(needle) !== -1) {
        return true;
      }
    }
    return false;
  }

  // The row's ERP source, from the newest applied answer of
  // GET /api/erp-sources: a non-empty source code only for a row
  // whose item_code and site_code are both non-empty strings and
  // whose item-site the answer gives a source — null otherwise: no
  // applied answer, a row without both codes, an item-site the
  // answer does not list, or one it lists without a source.
  function erpSourceOf(row) {
    if (!state.erpSources) {
      return null;
    }
    var item = nonEmptyString(row ? row.item_code : null);
    var site = nonEmptyString(row ? row.site_code : null);
    if (item === null || site === null) {
      return null;
    }
    return nonEmptyString(state.erpSources.sourceOf(item, site));
  }

  function severityText(severity) {
    if (severity === 'high') {
      return 'High';
    }
    if (severity === 'medium') {
      return 'Medium';
    }
    return severity === null || severity === undefined ? EM_DASH : String(severity);
  }

  function itemSiteText(row) {
    var item = nonEmptyString(row.item_code);
    var site = nonEmptyString(row.site_code);
    if (!item && !site) {
      return EM_DASH;
    }
    return (item || EM_DASH) + ' / ' + (site || EM_DASH);
  }

  // Whether the row is answered: its proposal is an object — not
  // an array — with a non-empty string reason. The one test the
  // Status text, the answer line and the table order all use.
  function isAnswered(row) {
    if (!row || typeof row !== 'object') {
      return false;
    }
    var proposal = row.proposal;
    if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) {
      return false;
    }
    return nonEmptyString(proposal.reason) !== null;
  }

  // The rows without an answer, then the answered rows, each
  // group in the order given — the table's order, applied to the
  // rows that remain after filtering, not to the answer as fetched.
  function answeredLast(rows) {
    var unanswered = [];
    var answered = [];
    if (!Array.isArray(rows)) {
      return [];
    }
    for (var i = 0; i < rows.length; i++) {
      if (isAnswered(rows[i])) {
        answered.push(rows[i]);
      } else {
        unanswered.push(rows[i]);
      }
    }
    return unanswered.concat(answered);
  }

  function statusText(row) {
    var text;
    if (row.acknowledged === true) {
      var name = nonEmptyString(row.acknowledged_by_name);
      text = name ? 'Acknowledged by ' + name : 'Acknowledged';
    } else if (isAnswered(row)) {
      text = 'Answered';
    } else {
      text = 'New';
    }
    // The snooze suffix rides on every snoozed row, acknowledged or
    // not: "New · snoozed until <date>" and "Answered · snoozed
    // until <date>" as much as the "Acknowledged..." forms.
    var snooze = nonEmptyString(row.snooze_until);
    if (snooze) {
      text += ' ' + MIDDLE_DOT + ' snoozed until ' + snooze;
    }
    return text;
  }

  // The recorded_at sentence's parts: the date and the time groups
  // of a recorded_at string whose start matches
  // "YYYY-MM-DD[T ]HH:MM" — null for any other value (missing, not
  // a string, or the start not matching), so no sentence and never
  // an invalid date.
  function recordedAtParts(recordedAt) {
    if (typeof recordedAt !== 'string') {
      return null;
    }
    var match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(recordedAt);
    if (!match) {
      return null;
    }
    return { date: match[1], time: match[2] };
  }

  // The proposal line: the answer under the row's detail, only for
  // an answered row (isAnswered). A null or missing proposal (a
  // server from before the proposal read), a non-object proposal,
  // a missing, empty or non-string reason shows nothing new. The
  // line reads no other field of the proposal (not record_kind), so
  // a later kind of answering record needs no change here; it is
  // built with the el helper, so reason and name reach the page as
  // text (textContent), never through innerHTML.
  function proposalLine(row) {
    if (!isAnswered(row)) {
      return null;
    }
    var proposal = row.proposal;
    var reason = nonEmptyString(proposal.reason);
    var text = 'Answered by: ' + reason;
    var recorded = recordedAtParts(proposal.recorded_at);
    if (recorded) {
      var name = nonEmptyString(proposal.recorded_by_name);
      text +=
        ' ' +
        (name ? 'Recorded by ' + name + ' at ' : 'Recorded at ') +
        recorded.date + ' ' + recorded.time + ' UTC.';
    }
    return el(
      'div',
      'ex-proposal',
      text,
      { 'data-testid': 'exceptions-proposal' }
    );
  }

  // The answer's as_of (an ISO date) plus 7 days, as an ISO date; the
  // current UTC date plus 7 days when the answer carries no usable
  // as-of, so the button always sends a valid future date.
  function snoozeUntil(answer) {
    var base = null;
    var asOf = answer && answer.as_of;
    if (typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(asOf)) {
      var utc = Date.UTC(
        Number(asOf.slice(0, 4)),
        Number(asOf.slice(5, 7)) - 1,
        Number(asOf.slice(8, 10))
      );
      if (!isNaN(utc)) {
        base = new Date(utc);
      }
    }
    if (!base) {
      var now = new Date();
      base = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
      );
    }
    base.setTime(base.getTime() + 7 * 86400000);
    return (
      base.getUTCFullYear() +
      '-' +
      pad2(base.getUTCMonth() + 1) +
      '-' +
      pad2(base.getUTCDate())
    );
  }

  // A link only for a planner hash; anything else is not a link. A
  // view that is exactly "#/demand", "#/buffers" or "#/expedite"
  // gains "?item=<code>&site=<code>", each code percent-encoded,
  // and a queue view that does not name its row (no "?item=" or
  // "&item=" in it) gains "&item=<code>&site=<code>", each code
  // percent-encoded — both only when the row's item_code and
  // site_code are both non-empty strings. Every other "#/" view is
  // the link as it is.
  function openHref(row) {
    var view = row ? row.view : null;
    if (typeof view !== 'string' || view.indexOf('#/') !== 0) {
      return null;
    }
    if (
      (view === '#/demand' || view === '#/buffers' || view === '#/expedite') &&
      nonEmptyString(row.item_code) &&
      nonEmptyString(row.site_code)
    ) {
      return (
        view +
        '?item=' +
        encodeURIComponent(row.item_code) +
        '&site=' +
        encodeURIComponent(row.site_code)
      );
    }
    if (
      view.indexOf('#/queue?') === 0 &&
      view.indexOf('?item=') === -1 &&
      view.indexOf('&item=') === -1
    ) {
      var item = nonEmptyString(row.item_code);
      var site = nonEmptyString(row.site_code);
      if (item && site) {
        return (
          view +
          '&item=' +
          encodeURIComponent(item) +
          '&site=' +
          encodeURIComponent(site)
        );
      }
    }
    return view;
  }

  /* ------------------------------ loading ------------------------------ */

  // GET /api/auth/me for the admin role, exactly as the Push to ERP
  // view reads it: only a positive answer with "admin" in the user's
  // roles enables the Actions column; any failure fails closed.
  function loadMe() {
    meSeq += 1;
    var mySeq = meSeq;
    global.Api.get(ME_PATH).then(
      function (me) {
        if (mySeq !== meSeq) {
          return;
        }
        state.isAdmin = window.Shared.isAdmin(me);
        render();
      },
      function () {
        if (mySeq !== meSeq) {
          return;
        }
        // A 401 already restarted the sign-in flow in api.js; any
        // other failure leaves the Actions column hidden.
        state.isAdmin = false;
        render();
      }
    );
  }

  // Every list fetch asks for the proposal line: include_proposal
  // rides on the query string of every request, include_snoozed
  // first while the "Show snoozed" checkbox is ticked.
  function listPath() {
    if (state.showSnoozed) {
      return LIST_PATH + '?include_snoozed=true&include_proposal=true';
    }
    return LIST_PATH + '?include_proposal=true';
  }

  function loadList() {
    listSeq += 1;
    var mySeq = listSeq;
    state.loading = true;
    state.error = null;
    render();
    global.Api.get(listPath()).then(
      function (payload) {
        if (mySeq !== listSeq) {
          return; // a newer fetch is out: this answer is stale
        }
        state.loading = false;
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          !Array.isArray(payload.rows)
        ) {
          // The Signal choice has no answer to live on: back to
          // "All signals" so the select and its state agree.
          state.kindFilter = '';
          state.answer = null;
          state.error = global.Shared.loadErrorText(LOAD_WHAT, null);
        } else {
          state.answer = payload;
          // A refetch keeps the Signal choice only while the answer
          // still carries that kind; otherwise it returns to "All
          // signals".
          if (state.kindFilter !== '') {
            var firstRows = firstRowPerKind(payload.rows);
            var stillPresent = false;
            for (var k = 0; k < firstRows.length; k++) {
              if (String(firstRows[k].kind) === state.kindFilter) {
                stillPresent = true;
                break;
              }
            }
            if (!stillPresent) {
              state.kindFilter = '';
            }
          }
        }
        render();
      },
      function (error) {
        if (mySeq !== listSeq) {
          return;
        }
        state.loading = false;
        state.error = global.Shared.loadErrorText(LOAD_WHAT, error);
        render();
      }
    );
  }

  // The answer of GET /api/erp-sources: only an index Shared.
  // erpSourceIndex accepts — an object answer naming two or more
  // ERPs — is applied; anything else, and a failed read, clears it,
  // so the screen reads exactly as it does without the answer: no
  // tag, no filter, no error.
  function applyErpSources(payload) {
    var index = global.Shared.erpSourceIndex(payload);
    if (!index) {
      clearErpSources();
      return;
    }
    state.erpSources = index;
    // The ERP choice stays only while this answer still names the
    // chosen source; otherwise it returns to "All ERPs".
    if (state.erpFilter !== '') {
      var named = false;
      for (var i = 0; i < index.sources.length; i++) {
        if (index.sources[i].code === state.erpFilter) {
          named = true;
          break;
        }
      }
      if (!named) {
        state.erpFilter = '';
      }
    }
  }

  function clearErpSources() {
    state.erpSources = null;
    state.erpFilter = '';
  }

  // The sources read, out with the list on every activation and
  // Refresh but never awaited by it: its own sequence guard renders
  // only the newest answer, and a reset (sign-out) drops an answer
  // still on its way.
  function loadSources() {
    sourcesSeq += 1;
    var mySeq = sourcesSeq;
    global.Api.get(SOURCES_PATH).then(
      function (payload) {
        if (mySeq !== sourcesSeq) {
          return; // a newer read is out: this answer is stale
        }
        applyErpSources(payload);
        render();
      },
      function () {
        if (mySeq !== sourcesSeq) {
          return;
        }
        clearErpSources();
        render();
      }
    );
  }

  function loadAll() {
    loadMe();
    loadList();
    loadSources();
  }

  /* ------------------------------ actions ------------------------------ */

  // "Acknowledge" sends exactly {"key": <key>}; "Snooze 7 days" sends
  // the same PUT with snooze_until set to the answer's as_of plus 7
  // days; "Clear" sends the DELETE with the key as the query
  // parameter. A success fetches the list again; a 403 and any other
  // failure show their message inline.
  function doAction(action, key) {
    if (!state.isAdmin || state.acting || !nonEmptyString(key)) {
      return;
    }
    state.acting = true;
    state.actionError = null;
    render();
    actionGen += 1;
    var myGen = actionGen;

    function succeeded() {
      if (myGen !== actionGen) {
        return;
      }
      state.acting = false;
      state.actionError = null;
      render();
      loadList(); // the stored acknowledgement moved: fetch the list again
    }

    function failed(error) {
      if (myGen !== actionGen) {
        return;
      }
      state.acting = false;
      var status = error && typeof error.status === 'number' ? error.status : 0;
      state.actionError = status === 403 ? ACTION_403 : ACTION_FAILED;
      render();
    }

    if (action === 'clear') {
      global.Api.request(
        ACK_PATH + '?key=' + encodeURIComponent(key),
        { method: 'DELETE' }
      ).then(succeeded, failed);
      return;
    }

    var body = { key: key };
    if (action === 'snooze') {
      body.snooze_until = snoozeUntil(state.answer);
    }
    global.Api.request(ACK_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(succeeded, failed);
  }

  /* ------------------------------ events ------------------------------ */

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="exceptions-refresh"]')) {
      loadAll();
      return;
    }
    if (target.closest('[data-testid="exceptions-retry"]')) {
      // The failed read's own re-read: the list alone, no role read.
      loadList();
      return;
    }
    var button = target.closest('button[data-action]');
    if (button) {
      doAction(
        button.getAttribute('data-action'),
        button.getAttribute('data-key')
      );
    }
  }

  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    if (target.getAttribute('data-testid') === 'exceptions-show-snoozed') {
      state.showSnoozed = target.checked === true;
      loadList();
    }
    if (target.getAttribute('data-testid') === 'exceptions-new-only') {
      // A client-side filter over the current answer: it re-renders
      // the table without any request, and a refetch keeps the tick.
      state.newOnly = target.checked === true;
      render();
    }
    if (target.getAttribute('data-testid') === 'exceptions-kind-filter') {
      // A client-side filter over the current answer: it re-renders
      // the table without any request, and a refetch keeps the choice
      // while the answer still carries the kind.
      state.kindFilter = typeof target.value === 'string' ? target.value : '';
      render();
    }
    if (target.getAttribute('data-testid') === 'exceptions-erp-filter') {
      // A client-side filter over the current answer: it re-renders
      // the table without any request, and a later sources read keeps
      // the choice while it still names the ERP.
      state.erpFilter = typeof target.value === 'string' ? target.value : '';
      render();
    }
  }

  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    if (target.getAttribute('data-testid') === 'exceptions-find') {
      // A client-side filter over the current answer at every
      // keystroke: it re-renders the table without any request,
      // and a refetch keeps the text. The place keeper puts the
      // focus and the caret back, by the input's id.
      state.find = typeof target.value === 'string' ? target.value : '';
      render();
    }
  }

  /* ------------------------------ rendering ---------------------------- */

  // Every redraw goes through the place keeper: it runs the rebuild
  // of the root's contents and then puts back the .ex-scroll's
  // scroll height and the keyboard focus, keyed by listKey.
  function render() {
    if (!rootEl || !keeper) {
      return;
    }
    keeper(
      function () {
        while (rootEl.firstChild) {
          rootEl.removeChild(rootEl.firstChild);
        }
        rootEl.appendChild(shell());
      },
      listKey()
    );
  }

  function shell() {
    var wrap = el('div', 'ex');
    wrap.appendChild(toolbar());

    var failedNote = sourcesFailedNote();
    if (failedNote) {
      wrap.appendChild(failedNote);
    }

    // The non-admin note: the Actions column is absent.
    if (!state.isAdmin) {
      wrap.appendChild(
        el('p', 'ex-note ex-note--admin', ADMIN_NOTE, {
          'data-testid': 'exceptions-admin-note',
        })
      );
    }

    if (state.actionError) {
      wrap.appendChild(
        el('p', 'ex-action-error', state.actionError, {
          'data-testid': 'exceptions-action-error',
        })
      );
    }

    wrap.appendChild(tableRegion());
    return wrap;
  }

  function toolbar() {
    var bar = el('div', 'ex-toolbar');
    if (state.answer) {
      bar.appendChild(
        el('span', 'ex-summary', summaryText(), {
          'data-testid': 'exceptions-summary',
        })
      );
      // The "<n> new today" line: directly after the summary, only
      // when the answer's counts.new is a number above 0.
      var newToday = newTodayCount();
      if (newToday > 0) {
        bar.appendChild(
          el('span', 'ex-new-count', newToday + ' new today', {
            'data-testid': 'exceptions-new-count',
          })
        );
      }
    }
    var label = el('label', 'ex-toggle');
    var checkbox = el(
      'input',
      null,
      null,
      { 'data-testid': 'exceptions-show-snoozed' }
    );
    checkbox.type = 'checkbox';
    checkbox.checked = state.showSnoozed;
    label.appendChild(checkbox);
    label.appendChild(document.createTextNode(' Show snoozed'));
    bar.appendChild(label);
    // The "New only" filter: a client-side tick over the current
    // answer, next to "Show snoozed" — it never makes a request.
    var newOnlyLabel = el('label', 'ex-toggle');
    var newOnlyCheckbox = el(
      'input',
      null,
      null,
      { 'data-testid': 'exceptions-new-only' }
    );
    newOnlyCheckbox.type = 'checkbox';
    newOnlyCheckbox.checked = state.newOnly;
    newOnlyLabel.appendChild(newOnlyCheckbox);
    newOnlyLabel.appendChild(document.createTextNode(' New only'));
    bar.appendChild(newOnlyLabel);
    // The "Signal" filter: "All signals" first, then one option per
    // distinct kind in the current answer, in the order the kinds
    // first appear — each option reads the words of that kind's
    // first row, and its value is the kind. Choosing a kind
    // filters the table client-side — it never makes a request.
    var kindFilter = el('select', 'ex-kind-filter', null, {
      'data-testid': 'exceptions-kind-filter',
      'aria-label': 'Signal',
    });
    kindFilter.appendChild(el('option', null, 'All signals', { value: '' }));
    var firstRows = firstRowPerKind(state.answer ? state.answer.rows : null);
    for (var k = 0; k < firstRows.length; k++) {
      kindFilter.appendChild(
        el('option', null, kindLabel(firstRows[k]), {
          value: String(firstRows[k].kind),
        })
      );
    }
    kindFilter.value = state.kindFilter;
    bar.appendChild(kindFilter);
    // The "ERP" filter: shown while the newest sources answer names
    // two or more ERPs — "All ERPs" first, then each source's label
    // in the answer's order. A choice filters the table
    // client-side; it never makes a request. It shares the Signal
    // filter's style rule.
    if (state.erpSources) {
      var erpFilterSelect = el('select', 'ex-kind-filter', null, {
        'data-testid': 'exceptions-erp-filter',
        'aria-label': 'ERP filter',
      });
      erpFilterSelect.appendChild(el('option', null, 'All ERPs', { value: '' }));
      var sourceList = state.erpSources.sources;
      for (var s = 0; s < sourceList.length; s++) {
        erpFilterSelect.appendChild(
          el('option', null, sourceList[s].label, { value: sourceList[s].code })
        );
      }
      erpFilterSelect.value = state.erpFilter;
      bar.appendChild(erpFilterSelect);
    }
    // The find box: after the Signal filter and the ERP filter,
    // before Refresh. A search input labelled "Find", keeping the
    // text as typed across every redraw; each keystroke re-renders
    // the table client-side, and the place keeper puts the focus
    // and the caret back by the input's id.
    var findBox = el('div', 'ex-find');
    findBox.appendChild(
      el('label', 'ex-find-label', 'Find', { for: 'exceptions-find-input' })
    );
    var findInput = el('input', 'ex-find-input', null, {
      id: 'exceptions-find-input',
      type: 'search',
      'data-testid': 'exceptions-find',
      placeholder: 'Item, site, signal or detail',
    });
    findInput.value = typeof state.find === 'string' ? state.find : '';
    findBox.appendChild(findInput);
    bar.appendChild(findBox);
    var refresh = el(
      'button',
      'btn btn-secondary ex-refresh',
      'Refresh',
      { 'data-testid': 'exceptions-refresh' }
    );
    refresh.type = 'button';
    bar.appendChild(refresh);
    return bar;
  }

  function summaryText() {
    var counts = state.answer ? state.answer.counts : null;
    return (
      countOf(counts, 'high') +
      ' high ' +
      MIDDLE_DOT +
      ' ' +
      countOf(counts, 'medium') +
      ' medium ' +
      MIDDLE_DOT +
      ' ' +
      countOf(counts, 'acknowledged') +
      ' acknowledged'
    );
  }

  function sourcesFailedNote() {
    if (state.loading || state.error || !state.answer) {
      return null;
    }
    var failed = state.answer.sources_failed;
    if (!Array.isArray(failed) || failed.length === 0) {
      return null;
    }
    var names = [];
    for (var i = 0; i < failed.length; i++) {
      names.push(String(failed[i]));
    }
    return el(
      'p',
      'ex-note ex-note--failed',
      SOURCES_FAILED_PREFIX + names.join(', '),
      { 'data-testid': 'exceptions-sources-failed' }
    );
  }

  function skeleton() {
    var wrap = el('div', 'ex-skel-wrap', null, { 'aria-hidden': 'true' });
    wrap.appendChild(el('div', 'skel skel-line'));
    wrap.appendChild(el('div', 'skel skel-line skel-wide'));
    wrap.appendChild(el('div', 'skel ex-skel-block'));
    return wrap;
  }

  // The failed read's block, in place of the table: the shared
  // "couldn't load" line (state.error, written by
  // Shared.loadErrorText) over the Retry button, which re-reads the
  // list on its own.
  function loadErrorBlock() {
    var block = el('div', 'ex-load-error', null, { role: 'alert' });
    block.appendChild(
      el('p', 'ex-load-error-msg', state.error, {
        'data-testid': 'exceptions-load-error',
      })
    );
    var retry = el('button', 'btn btn-secondary', 'Retry', {
      'data-testid': 'exceptions-retry',
    });
    retry.type = 'button';
    block.appendChild(retry);
    return block;
  }

  function tableRegion() {
    var region = el('div', 'ex-scroll');
    var answer = state.answer;
    if (state.loading) {
      region.appendChild(skeleton());
    } else if (state.error) {
      region.appendChild(loadErrorBlock());
    } else if (!answer) {
      // Never loaded yet (pre-sign-in activation, or right after a
      // reset): the first-load state is the skeleton.
      region.appendChild(skeleton());
    } else if (
      state.kindFilter === '' &&
      state.erpFilter === '' &&
      !state.newOnly &&
      trimmedFind() === ''
    ) {
      // No filter in force: the whole answer, and the screen's
      // generic empty note when it carries no rows at all.
      if (answer.rows.length === 0) {
        region.appendChild(
          el('p', 'ex-empty', EMPTY, { 'data-testid': 'exceptions-empty' })
        );
      } else {
        region.appendChild(table(answeredLast(answer.rows)));
      }
    } else {
      // The client-side filters over the current answer: the Signal
      // filter, "New only", the ERP filter and the find box combine
      // — a row shows
      // only when it passes every one that is in force. No request
      // is involved; when the combination leaves no row the table
      // is replaced by the empty note — "Nothing new today." for
      // "New only" alone with the box empty, the filters' note
      // otherwise.
      var visible = [];
      for (var i = 0; i < answer.rows.length; i++) {
        var row = answer.rows[i];
        if (!row || typeof row !== 'object') {
          continue; // a malformed row never breaks the table
        }
        if (state.kindFilter !== '' && !kindMatches(row)) {
          continue;
        }
        if (state.newOnly && row.new !== true) {
          continue;
        }
        if (state.erpFilter !== '' && erpSourceOf(row) !== state.erpFilter) {
          continue;
        }
        if (!findMatches(row)) {
          continue;
        }
        visible.push(row);
      }
      var newOnlyAlone =
        state.kindFilter === '' && state.erpFilter === '' && trimmedFind() === '';
      if (visible.length === 0) {
        region.appendChild(
          el(
            'p',
            'ex-empty',
            newOnlyAlone ? NEW_ONLY_EMPTY : FILTER_EMPTY,
            {
              'data-testid': newOnlyAlone
                ? 'exceptions-new-only-empty'
                : 'exceptions-filter-empty',
            }
          )
        );
      } else {
        region.appendChild(table(answeredLast(visible)));
      }
    }
    return region;
  }

  function table(rows) {
    var tableEl = el('table', 'ex-table', null, {
      'data-testid': 'exceptions-table',
    });

    var headRow = el('tr');
    for (var c = 0; c < COLUMNS.length; c++) {
      headRow.appendChild(el('th', 'ex-th', COLUMNS[c], { scope: 'col' }));
    }
    if (state.isAdmin) {
      headRow.appendChild(el('th', 'ex-th', 'Actions', { scope: 'col' }));
    }
    var thead = el('thead');
    thead.appendChild(headRow);
    tableEl.appendChild(thead);

    var tbody = el('tbody');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      tbody.appendChild(rowEl(row));
    }
    tableEl.appendChild(tbody);
    return tableEl;
  }

  function rowEl(row) {
    var key = nonEmptyString(row.key) || '';
    var tr = el('tr', 'ex-row', null, {
      'data-testid': 'exceptions-row',
      'data-row': key,
    });

    var severity =
      row.severity === null || row.severity === undefined
        ? ''
        : String(row.severity);
    var severityCell = el('td', 'ex-sev ex-sev--' + (severity === 'high' ? 'high' : severity === 'medium' ? 'medium' : 'other'), severityText(row.severity));
    severityCell.setAttribute('data-severity', severity);
    tr.appendChild(severityCell);

    // The Signal cell: the words of the row's kind, and the "New"
    // badge after the words for a row whose new is true — a
    // missing, false or non-boolean new renders no badge.
    var signalCell = el('td', 'ex-signal');
    signalCell.appendChild(document.createTextNode(kindLabel(row)));
    if (row.new === true) {
      signalCell.appendChild(document.createTextNode(' '));
      signalCell.appendChild(
        el('span', 'exc-new', 'New', { 'data-testid': 'exceptions-new' })
      );
    }
    tr.appendChild(signalCell);
    // The Item and Site cell: the codes, and — for a row whose
    // item_code and site_code are both non-empty strings and whose
    // item-site the newest sources answer gives a source — the ERP
    // tag after them, one space apart, reading Shared.erpLabel of
    // the source, inserted as text. Every other row's cell stays
    // the plain codes.
    var pairCell = el('td', 'ex-pair', itemSiteText(row));
    var erpSource = erpSourceOf(row);
    if (erpSource) {
      pairCell.appendChild(document.createTextNode(' '));
      pairCell.appendChild(
        el('span', 'ex-erp-tag', global.Shared.erpLabel(erpSource), {
          'data-testid': 'exceptions-erp-tag',
        })
      );
    }
    tr.appendChild(pairCell);
    // The Detail cell keeps the detail (or its em dash) as its
    // first child, a text node; a row with an answering proposal
    // gains the proposal line after it, the cell's only element.
    var detailCell = el('td', 'ex-detail', nonEmptyString(row.detail) || EM_DASH);
    var line = proposalLine(row);
    if (line) {
      detailCell.appendChild(line);
    }
    tr.appendChild(detailCell);
    tr.appendChild(
      el(
        'td',
        'ex-detected',
        nonEmptyString(row.detected_on) || EM_DASH
      )
    );
    tr.appendChild(el('td', 'ex-status', statusText(row)));

    var openCell = el('td', 'ex-open');
    var href = openHref(row);
    if (href) {
      var link = el('a', 'ex-open-link', 'Open', {
        'data-testid': 'exceptions-open',
      });
      link.setAttribute('href', href);
      openCell.appendChild(link);
    }
    tr.appendChild(openCell);

    if (state.isAdmin) {
      var actionsCell = el('td', 'ex-actions');
      if (row.acknowledged !== true) {
        actionsCell.appendChild(
          el(
            'button',
            'btn btn-secondary ex-action',
            'Acknowledge',
            {
              'data-testid': 'exceptions-ack',
              'data-action': 'ack',
              'data-key': key,
            }
          )
        );
      }
      actionsCell.appendChild(
        el(
          'button',
          'btn btn-secondary ex-action',
          'Snooze 7 days',
          {
            'data-testid': 'exceptions-snooze',
            'data-action': 'snooze',
            'data-key': key,
          }
        )
      );
      if (row.acknowledged === true) {
        actionsCell.appendChild(
          el(
            'button',
            'btn btn-secondary ex-action',
            'Clear',
            {
              'data-testid': 'exceptions-clear',
              'data-action': 'clear',
              'data-key': key,
            }
          )
        );
      }
      for (var b = 0; b < actionsCell.children.length; b++) {
        actionsCell.children[b].type = 'button';
      }
      tr.appendChild(actionsCell);
    }

    return tr;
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
    if (!viewActive()) {
      return;
    }
    if (state.acting) {
      // An action request is out the door: activating the view again
      // must not start a second one.
      return;
    }
    var appEl = document.getElementById(APP_ID);
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the skeleton stays put.
      return;
    }
    loadAll();
  }

  function reset() {
    listSeq += 1; // any answer still out the door belongs to a past session
    meSeq += 1;
    sourcesSeq += 1;
    actionGen += 1;
    state = freshState();
    render();
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    keeper = window.Shared.placeKeeper(rootEl, '.ex-scroll');
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('input', onRootInput);
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and the exceptions view is the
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

  global.Exceptions = {
    activate: activate,
    reset: reset,
  };
})(window);
