// AIERP planner screen — the curve panel of the Settings view
// (#/settings): the "Service levels and their cost" card
// ([data-testid="service-curve"]), a card in a module of its own,
// rendered under #settings-root after the intermittent-impact card
// (a sibling of it, not a child of it).
//
// The panel registers on window.SettingsPanels under the name
// 'curve', as an object with its six functions — attach(host);
// render(), load() and reset(); and click(button) and input(target),
// each answering true when the event was the card's — click for the
// error note's Retry and the suggestion block's "Suggest levels"
// button, input for its target
// input — plus an optional keydown(event) that answers true for any
// key in that target input and holds the view's old handling of the
// suggestion's Enter. The view attaches it at boot with one host
// object — the view's root element as rootEl, set at boot before the
// panels attach, and the helpers and constants the panels read by
// the same names — and the module binds the nine names it uses of
// the host to module variables of the same names: rootEl, el,
// render, isWholeNumber, isPlainNumber, formatDollars,
// formatSignedDollars, formatUnits and EM_DASH, so the card's code
// reads and calls them as it did in the view. The card's state is
// state.curve and state.reached, with curveLoadSeq, curveSuggestSeq
// and reachedLoadSeq; load() starts the curve read, then the reached
// read; render() appends the card under #settings-root where the
// view calls it; reset() bumps the three request sequences and
// starts the card and its reached block from new states.
//
// Below it a sixth card — “Service levels and their cost”
// ([data-testid="service-curve"]) — rendered under #settings-root,
// after the intermittent-impact card, shows the safety-stock cost
// curve of the service levels, fetched separately from
// GET /api/service-levels/curve. The mode line
// ([data-testid="service-curve-mode"]) reads "One service level for
// every class." with the by-class switch off and "A service level per
// ABC class." with it on, and the rate line
// ([data-testid="service-curve-rate"]) reads "Holding cost at
// <rate>% of unit cost a year." with the rate as a whole percent.
// With the answer's service_target "cycle", the target line
// ([data-testid="service-curve-target"]) under the rate line reads
// "The levels are cycle service levels: the chance of not running out
// in a replenishment cycle."; with "fill_rate" it reads "The levels
// are fill-rate targets: the share of demand served straight from
// stock; safety stock is solved to meet them." With the field missing
// or any other value there is no such line, and the answer is still
// accepted.
// One block per class entry
// ([data-testid="service-curve-class"]), in the answer's order,
// carries the heading "Class <A|B|C> · <item_sites> item-sites · now
// <current level as a percent>" and a table of the class' points —
// one [data-testid="service-curve-point"] row each, in the
// answer's order: Service level, Safety stock (units), Value,
// Holding cost a year, Extra cost a year and Fill rate. The level is
// a percent with at most one decimal (0.995 reads 99.5% and 0.95
// reads 95%), the units whole numbers with thousands separators, the
// money dollars with two decimals, the extra cost the point's
// holding_cost_delta with a leading "+" (an em dash when null) and
// the fill rate the point's expected_fill_rate as a percent with two
// decimals (0.9979 reads 99.79%) — an em dash when the field is
// null, missing or not a number between 0 and 1. The row whose point
// is current carries the class is-current, aria-current="true", and
// reads "(now)" after its level. A class whose fill_rate_item_sites
// is a whole number below its item-sites gains, under its heading,
// the note
// ([data-testid="service-curve-fill-note"]) reading "Fill rate from
// <fill_rate_item_sites> of <item_sites> item-sites with an order
// quantity."; a class where they are equal, or where the field is
// missing, has no such line. A class with no item-sites shows the
// note ([data-testid="service-curve-empty"]) instead of a table. The
// card sends no write; a failed read — a non-200 answer, a network
// failure or a 200 whose body is missing a required field or carries
// a wrong type — renders the note
// ([data-testid="service-curve-error"]) and no class blocks: the
// note holds, in order, the line the read's failure gave it — the
// "Couldn't load the service levels" line Shared.loadErrorText
// writes — in a span (.service-curve-error-msg) and the Retry button
// ([data-testid="service-curve-retry"]), which sends the curve's
// read again and no other read, updating only the card; the note
// carries no role="alert". While the read is out the card shows a
// short skeleton. After its last class block, and only while the card
// shows its classes, the suggestion block
// ([data-testid="service-curve-suggest"]): the title
// ([data-testid="service-curve-suggest-title"]), the labelled target
// input ([data-testid="service-curve-suggest-target"], "Target fill
// rate (%)", from 50 to 99.9 in steps of 0.1), the button
// ([data-testid="service-curve-suggest-go"], "Suggest levels") and
// the note ([data-testid="service-curve-suggest-note"]) that
// nothing is changed by it. A click on the button, or an Enter in
// the input, with a value from 50 to 99.9 sends one GET
// /api/service-levels/suggestion?target_fill_rate=<the value
// divided by 100, at most four decimals, no trailing zeros>, and
// the answer reads in
// ([data-testid="service-curve-suggest-result"]) as the current
// line and the suggested line, the suggested line's last words the
// holding-cost delta — below zero "<amount> less", above zero
// "<amount> more", zero "the same", the amount without a sign —
// with a null suggested (and a highest that has a fill rate) the
// out-of-reach line instead of it, and with the current
// combination's fill rate null the single nothing-to-measure line.
// A refused value shows
// ([data-testid="service-curve-suggest-invalid"]) and sends
// nothing; a non-200 answer, a network failure or a body without
// the current and highest combinations and their levels shows
// ([data-testid="service-curve-suggest-error"]) and no result.
// Only the answer to the latest ask is shown; when the card reads
// its curve again the lines are cleared and any answer still out
// is dropped, the typed value kept — and sign-out clears the typed
// value too. No element of the block carries role="alert", and the
// block sends no request other than the GET.
// Below the class blocks, and only while the card shows its
// classes, the reached block ([data-testid="service-reached"]) —
// fetched separately from GET /api/service-levels/reached with no
// query, so the route's default window of 30 days applies. It sits
// after the last class block and before the suggestion block, which
// stays the card's last child. Its heading (an h3) reads "Service
// reached."; with as_of null it holds only the heading and the note
// ([data-testid="service-reached-none"]) "No daily on-hand snapshot
// yet.", and nothing else follows the heading. Otherwise, in order:
// the window line ([data-testid="service-reached-window"]) "Days in
// stock over the last <days> days, from <snapshot_dates> daily
// on-hand snapshots up to <as_of>.", one line per class
// ([data-testid="service-reached-class"]) in the answer's order —
// with item_site_days above 0, "Class <abc_class> · level <level> ·
// in stock on <share> of <item_site_days> item-site days
// (<item_sites> item-sites)", and with item_site_days 0, "Class
// <abc_class> · level <level> · no item-site with demand and a
// snapshot in the window" — the unclassified line
// ([data-testid="service-reached-unclassified"]) "<n> item-sites
// with demand have no ABC class and are not counted." only when
// unclassified_item_sites is above 0, and the note
// ([data-testid="service-reached-note"]) "Days in stock, not a fill
// rate: a sale lost while out of stock is not counted.". The level
// and the share go through formatPercent, a null level reads as an
// em dash, and a count of 1 reads in the singular: "1 daily
// on-hand snapshot", "1 item-site day", "(1 item-site)" and "1
// item-site with demand has no ABC class and is not counted.". The
// block is built from the elements and classes the card already
// styles, so no stylesheet changes. It has its own state, its own
// request-sequence guard and its own re-render, started with the
// activation beside startCurveLoad, and reset() bumps its sequence
// and clears its state; a re-render never starts it. While the read
// is out, after a non-200 answer, after a network failure and after
// a 200 whose body is malformed, the block is absent and nothing
// says why. A malformed body is any body where as_of is neither
// null nor a string, days, snapshot_dates or
// unclassified_item_sites are not whole numbers of at least 0,
// classes is not an array of objects each with a string abc_class,
// or in a class item_sites, item_site_days or days_in_stock are not
// whole numbers of at least 0, share_in_stock is not null or a
// number from 0 to 1, or level is not null or a number.
//
// Every call goes through app/js/api.js:

//   * GET /api/service-levels/curve — the service-level cost curve
//     per ABC class (the by-class switch, the annual holding rate
//     and the classes' points), the service-curve card's own read;
//   * GET /api/service-levels/suggestion?target_fill_rate=… — the
//     cheapest per-class levels reaching a target fill rate (the
//     current and highest combinations, the suggested one or null
//     and the holding-cost delta), the suggestion block's own read;
//   * GET /api/service-levels/reached — the service levels actually
//     reached per ABC class over the trailing window (as_of, the
//     window's days, the snapshot dates' count, each class' level,
//     counted item-sites, item-site days, days in stock and their
//     share, and the unclassified item-sites' count), the reached
//     block's own read, sent with no query so the route's default
//     window of 30 days applies;
//
// Every value from the API is inserted as text (textContent), never as
// HTML.
(function (global) {
  'use strict';

  var CURVE_PATH = '/api/service-levels/curve';
  var SUGGESTION_PATH = '/api/service-levels/suggestion';
  var REACHED_PATH = '/api/service-levels/reached';

  // The nine names the view's attach(host) passes over: the
  // card's code reads and calls them by these names, exactly as
  // it did in the view.
  var rootEl = null;
  var el = null;
  var render = null;
  var isWholeNumber = null;
  var isPlainNumber = null;
  var formatDollars = null;
  var formatSignedDollars = null;
  var formatUnits = null;
  var EM_DASH = '';
  var CURVE_TITLE = 'Service levels and their cost';
  // The mode line, by the replenishment.service_level_by_class
  // switch.
  var CURVE_MODE_SINGLE = 'One service level for every class.';
  var CURVE_MODE_BY_CLASS = 'A service level per ABC class.';
  // The target line under the rate line, by the answer's
  // service_target — shown only for the two known values; with the
  // field missing or any other value the card shows no such line.
  var CURVE_TARGET_CYCLE =
    'The levels are cycle service levels: the chance of not running out in a replenishment cycle.';
  var CURVE_TARGET_FILL_RATE =
    'The levels are fill-rate targets: the share of demand served straight from stock; safety stock is solved to meet them.';
  // The note for a class with no item-sites, in place of its table.
  var CURVE_EMPTY_NOTE = 'No item-sites in this class.';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the note's line from it. The note carries no
  // role="alert" — the issue699 proof asserts #settings-root holds
  // none.
  var CURVE_LOAD_WHAT = 'the service levels';
  // The suggestion block, under the class blocks: its title, its
  // input's label, its button and its note, the classes it writes
  // in its lines and the bounds the target input takes.
  var CURVE_SUGGEST_TITLE = 'Cheapest levels for a fill-rate target';
  var CURVE_SUGGEST_LABEL = 'Target fill rate (%)';
  var CURVE_SUGGEST_GO = 'Suggest levels';
  var CURVE_SUGGEST_NOTE =
    'This changes nothing: the levels are set in the settings on this screen.';
  var CURVE_SUGGEST_CLASSES = ['A', 'B', 'C'];
  var CURVE_SUGGEST_TARGET_MIN = 50;
  var CURVE_SUGGEST_TARGET_MAX = 99.9;
  // The line for a refused target: empty, below 50 or above 99.9.
  var CURVE_SUGGEST_INVALID = 'Enter a target from 50 to 99.9.';
  // The line on a failed or malformed suggestion read; like the
  // card's own load error it carries no role="alert".
  var CURVE_SUGGEST_ERROR = 'The suggestion could not be loaded.';
  // The single line when the current combination's fill rate is
  // null: no item-site has a recommended order quantity, so no fill
  // rate can be worked out.
  var CURVE_SUGGEST_NOPART =
    'A fill rate cannot be worked out: no item-site has a recommended order quantity.';
  // The reached block, after the last class block and before the
  // suggestion block (the card's own separate read): its heading,
  // its none line for an as_of of null and its not-a-fill-rate note.
  var REACHED_TITLE = 'Service reached';
  var REACHED_NONE_NOTE = 'No daily on-hand snapshot yet.';
  var REACHED_NOTE =
    'Days in stock, not a fill rate: a sale lost while out of stock is not counted.';
  // The points' table columns, the cells' order.
  var CURVE_COLUMNS = [
    'Service level',
    'Safety stock (units)',
    'Value',
    'Holding cost a year',
    'Extra cost a year',
    'Fill rate',
  ];

  var state = {
    curve: newCurveState(), // the service-curve card's state
    reached: newReachedState(), // the reached block's state
  };
  var curveLoadSeq = 0;
  var curveSuggestSeq = 0; // the suggestion block's request sequence
  var reachedLoadSeq = 0; // the reached block's request sequence
  // The service-curve card's state: the validated payload as served
  // (the mode, the rate and the classes' points) or null — a failed
  // or invalid read renders the error note and no class blocks — and
  // error, the failed read's line (the one Shared.loadErrorText
  // writes from CURVE_LOAD_WHAT and the failure), null otherwise.
  // The suggestion block's state: the typed target (kept across
  // re-renders and across curve re-reads; sign-out clears it), the
  // latest answered suggestion payload (null while a read is out,
  // after a failure, a reset or a curve re-read) and the refused-
  // and failed-lines' flags.
  function newCurveSuggestState() {
    return {
      target: '',
      result: null,
      invalid: false,
      error: false,
    };
  }

  function newCurveState() {
    return {
      loading: false,
      data: null,
      error: null, // the failed read's line
      suggest: newCurveSuggestState(),
    };
  }

  // The reached block's state: the validated payload as served
  // (as_of, the window's days, the snapshot dates' count, the
  // classes' levels, counted item-sites, item-site days, days in
  // stock and their share, and the unclassified item-sites' count)
  // or null — a failed or invalid read renders no block and no
  // message, and the block is absent while the read is out.
  function newReachedState() {
    return {
      loading: false,
      data: null,
    };
  }
  /* ------------------- service levels and their cost ------------------- */

  // A service level: a finite fraction strictly inside (0, 1) — the
  // level's z is its normal inverse cdf, finite only there.
  function isCurveLevel(value) {
    return isPlainNumber(value) && value > 0 && value < 1;
  }

  // A well-formed point of one class' curve: the level inside (0, 1),
  // the safety stock whole units of at least 0, the value and the
  // yearly holding cost finite numbers, the delta to the previous
  // point's holding cost null or a finite number and the current flag
  // a boolean.
  function isCurvePoint(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      isCurveLevel(value.level) &&
      isWholeNumber(value.safety_stock_units) &&
      value.safety_stock_units >= 0 &&
      isPlainNumber(value.safety_stock_value) &&
      isPlainNumber(value.holding_cost) &&
      (value.holding_cost_delta === null || isPlainNumber(value.holding_cost_delta)) &&
      typeof value.current === 'boolean'
    );
  }

  // A well-formed class entry of the curve: the class label, the
  // counted item-sites, the class' current level and its points.
  function isCurveClass(value) {
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      typeof value.abc_class !== 'string' ||
      !isWholeNumber(value.item_sites) ||
      value.item_sites < 0 ||
      !isCurveLevel(value.current_level) ||
      !Array.isArray(value.points)
    ) {
      return false;
    }
    for (var i = 0; i < value.points.length; i++) {
      if (!isCurvePoint(value.points[i])) {
        return false;
      }
    }
    return true;
  }

  // A well-formed curve answer as served: the by-class switch, the
  // annual holding rate of at least 0 and every class entry
  // well-formed. Anything less is a failure — the error note, as a
  // non-200 answer.
  function isCurvePayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    if (typeof value.by_class !== 'boolean') {
      return false;
    }
    if (!isPlainNumber(value.holding_rate) || value.holding_rate < 0) {
      return false;
    }
    if (!Array.isArray(value.classes)) {
      return false;
    }
    for (var i = 0; i < value.classes.length; i++) {
      if (!isCurveClass(value.classes[i])) {
        return false;
      }
    }
    return true;
  }

  // A well-formed class entry of the reached answer: the class
  // label, the counted item-sites, their snapshot days and the days
  // of those in stock — whole numbers of at least 0 — the share of
  // the days in stock null or a fraction from 0 to 1 and the class'
  // level null or a finite number.
  function isReachedClass(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    if (typeof value.abc_class !== 'string') {
      return false;
    }
    if (!isWholeNumber(value.item_sites) || value.item_sites < 0) {
      return false;
    }
    if (!isWholeNumber(value.item_site_days) || value.item_site_days < 0) {
      return false;
    }
    if (!isWholeNumber(value.days_in_stock) || value.days_in_stock < 0) {
      return false;
    }
    if (
      value.share_in_stock !== null &&
      (!isPlainNumber(value.share_in_stock) ||
        value.share_in_stock < 0 ||
        value.share_in_stock > 1)
    ) {
      return false;
    }
    if (value.level !== null && !isPlainNumber(value.level)) {
      return false;
    }
    return true;
  }

  // A well-formed reached answer as served: as_of null or a string,
  // days, snapshot_dates and unclassified_item_sites whole numbers
  // of at least 0 and classes an array of well-formed entries.
  // Anything less is a failure: no block and no message, as a
  // non-200 answer.
  function isReachedPayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    if (value.as_of !== null && typeof value.as_of !== 'string') {
      return false;
    }
    if (!isWholeNumber(value.days) || value.days < 0) {
      return false;
    }
    if (!isWholeNumber(value.snapshot_dates) || value.snapshot_dates < 0) {
      return false;
    }
    if (!isWholeNumber(value.unclassified_item_sites) || value.unclassified_item_sites < 0) {
      return false;
    }
    if (!Array.isArray(value.classes)) {
      return false;
    }
    for (var i = 0; i < value.classes.length; i++) {
      if (!isReachedClass(value.classes[i])) {
        return false;
      }
    }
    return true;
  }

  // "95%" or "99.5%" — the level as a percent with at most one
  // decimal: 0.995 reads 99.5% and 0.95 reads 95%.
  function formatPercent(level) {
    return Math.round(level * 1000) / 10 + '%';
  }

  // "25" — the holding rate as a whole percent (0.25 → 25).
  function holdingRatePercent(rate) {
    return Math.round(rate * 100);
  }

  // "+$908.25" or "—" — the extra cost a year over the previous
  // point's holding cost, the first point's null delta as an em dash.
  function formatCurveDelta(delta) {
    if (delta === null) {
      return EM_DASH;
    }
    return formatSignedDollars(delta);
  }

  // "99.79%" — the point's expected fill rate as a percent with two
  // decimals; "—" when the field is null, missing or not a number
  // between 0 and 1 (both ends included).
  function formatCurveFillRate(rate) {
    if (!isPlainNumber(rate) || rate < 0 || rate > 1) {
      return EM_DASH;
    }
    return (rate * 100).toFixed(2) + '%';
  }

  // The target line's text by the answer's service_target — the
  // cycle service level or the fill-rate target; null when the field
  // is missing or carries any other value, so the card shows no such
  // line and the answer is still accepted.
  function curveTargetText(target) {
    if (target === 'cycle') {
      return CURVE_TARGET_CYCLE;
    }
    if (target === 'fill_rate') {
      return CURVE_TARGET_FILL_RATE;
    }
    return null;
  }

  // The card: the heading, the mode line, the rate line, the target
  // line (only for a known service_target) and one block per class
  // entry in the answer's order — the class' heading, its points'
  // table, or the empty note for a class with no item-sites. A failed
  // or malformed read renders the heading, the error note — the
  // failed read's line in its span and the Retry that sends the
  // curve's read again, no other read — and no class blocks; while
  // the read is out, a short skeleton. The card is read-only: it
  // sends no write.
  function renderCurveCard() {
    var curve = state.curve;
    var card = el('article', 'card settings-card service-curve-card');
    card.setAttribute('data-testid', 'service-curve');
    card.setAttribute('aria-label', CURVE_TITLE);
    card.appendChild(el('h2', 'settings-card-title', CURVE_TITLE));
    if (curve.loading) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row-skel'));
      card.appendChild(row);
      return card;
    }
    if (curve.data === null) {
      // The failed read's note: no role="alert"; in order, the line
      // the read's failure gave it, a space and the Retry button.
      var note = el('p', 'service-curve-error');
      note.setAttribute('data-testid', 'service-curve-error');
      note.appendChild(el('span', 'service-curve-error-msg', curve.error || ''));
      note.appendChild(document.createTextNode(' '));
      var retry = el('button', 'btn btn-secondary', 'Retry');
      retry.type = 'button';
      retry.id = 'service-curve-retry';
      retry.setAttribute('data-testid', 'service-curve-retry');
      note.appendChild(retry);
      card.appendChild(note);
      return card;
    }
    var data = curve.data;
    var modeLine = el(
      'p',
      'service-curve-mode',
      data.by_class ? CURVE_MODE_BY_CLASS : CURVE_MODE_SINGLE
    );
    modeLine.setAttribute('data-testid', 'service-curve-mode');
    card.appendChild(modeLine);
    var rateLine = el(
      'p',
      'service-curve-rate',
      'Holding cost at ' + holdingRatePercent(data.holding_rate) + '% of unit cost a year.'
    );
    rateLine.setAttribute('data-testid', 'service-curve-rate');
    card.appendChild(rateLine);
    var targetText = curveTargetText(data.service_target);
    if (targetText !== null) {
      var targetLine = el('p', 'service-curve-target', targetText);
      targetLine.setAttribute('data-testid', 'service-curve-target');
      card.appendChild(targetLine);
    }
    for (var i = 0; i < data.classes.length; i++) {
      card.appendChild(renderCurveClass(data.classes[i]));
    }
    // The reached block, the card's own separate read: after the
    // last class block and before the suggestion block — shown only
    // while the card shows its classes, and absent, with no message
    // of its own, while its read is out and on a failed or malformed
    // read.
    if (state.reached.data !== null) {
      card.appendChild(renderReachedBlock(state.reached.data));
    }
    card.appendChild(renderCurveSuggest());
    return card;
  }

  // One class' block: the heading — the class label, the counted
  // item-sites and the class' current level as a percent — and, for a
  // class with item-sites, its points' table; a class without
  // item-sites shows the empty note instead. A class whose
  // fill_rate_item_sites is a whole number below its item-sites also
  // gains the fill note under its heading; a class where they are
  // equal, or where the field is missing, has no such line.
  function renderCurveClass(entry) {
    var block = el('section', 'service-curve-class');
    block.setAttribute('data-testid', 'service-curve-class');
    block.appendChild(
      el(
        'h3',
        'service-curve-class-title',
        'Class ' +
          entry.abc_class +
          ' \u00B7 ' +
          entry.item_sites +
          ' item-sites \u00B7 now ' +
          formatPercent(entry.current_level)
      )
    );
    if (isWholeNumber(entry.fill_rate_item_sites) && entry.fill_rate_item_sites < entry.item_sites) {
      var fillNote = el(
        'p',
        'service-curve-fill-note',
        'Fill rate from ' +
          entry.fill_rate_item_sites +
          ' of ' +
          entry.item_sites +
          ' item-sites with an order quantity.'
      );
      fillNote.setAttribute('data-testid', 'service-curve-fill-note');
      block.appendChild(fillNote);
    }
    if (entry.item_sites === 0) {
      var note = el('p', 'service-curve-empty', CURVE_EMPTY_NOTE);
      note.setAttribute('data-testid', 'service-curve-empty');
      block.appendChild(note);
      return block;
    }
    var wrap = el('div', 'service-curve-table-wrap');
    var table = el('table', 'service-curve-table');
    var thead = el('thead');
    var headRow = el('tr');
    for (var h = 0; h < CURVE_COLUMNS.length; h++) {
      headRow.appendChild(el('th', null, CURVE_COLUMNS[h]));
    }
    thead.appendChild(headRow);
    table.appendChild(thead);
    var tbody = el('tbody');
    for (var i = 0; i < entry.points.length; i++) {
      tbody.appendChild(renderCurvePoint(entry.points[i]));
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    block.appendChild(wrap);
    return block;
  }

  // One point's row: the level as a percent ("(now)" after it on the
  // current point, whose row carries is-current and
  // aria-current="true"), the safety stock as whole units, the value
  // and the yearly holding cost as dollars, the extra cost the delta
  // with its sign and the expected fill rate as a percent with two
  // decimals (an em dash when it is not a number between 0 and 1).
  function renderCurvePoint(point) {
    var isCurrent = point.current === true;
    var row = el('tr', isCurrent ? 'service-curve-row is-current' : 'service-curve-row');
    row.setAttribute('data-testid', 'service-curve-point');
    if (isCurrent) {
      row.setAttribute('aria-current', 'true');
    }
    row.appendChild(
      el('td', 'service-curve-level', formatPercent(point.level) + (isCurrent ? ' (now)' : ''))
    );
    row.appendChild(el('td', 'service-curve-units', formatUnits(point.safety_stock_units)));
    row.appendChild(el('td', 'service-curve-value', formatDollars(point.safety_stock_value)));
    row.appendChild(el('td', 'service-curve-holding', formatDollars(point.holding_cost)));
    row.appendChild(el('td', 'service-curve-delta', formatCurveDelta(point.holding_cost_delta)));
    row.appendChild(el('td', 'service-curve-fill', formatCurveFillRate(point.expected_fill_rate)));
    return row;
  }

  // One class' reached line: the class label, its level as a
  // percent (an em dash when null) and — with item_site_days above
  // 0 — the share of the item-site days in stock as a percent, the
  // days' count and the item-sites' count; with item_site_days 0,
  // the no-counted-day words. A count of 1 reads in the singular.
  function renderReachedClassLine(entry) {
    var levelText = entry.level === null ? EM_DASH : formatPercent(entry.level);
    var text;
    if (entry.item_site_days > 0) {
      var shareText =
        entry.share_in_stock === null ? EM_DASH : formatPercent(entry.share_in_stock);
      text =
        'Class ' +
        entry.abc_class +
        ' \u00B7 level ' +
        levelText +
        ' \u00B7 in stock on ' +
        shareText +
        ' of ' +
        (entry.item_site_days === 1 ? '1 item-site day' : entry.item_site_days + ' item-site days') +
        ' (' +
        (entry.item_sites === 1 ? '1 item-site' : entry.item_sites + ' item-sites') +
        ')';
    } else {
      text =
        'Class ' +
        entry.abc_class +
        ' \u00B7 level ' +
        levelText +
        ' \u00B7 no item-site with demand and a snapshot in the window';
    }
    var line = el('p', 'service-curve-fill-note', text);
    line.setAttribute('data-testid', 'service-reached-class');
    return line;
  }

  // The reached block: the heading, the none note for an as_of of
  // null — and nothing after the heading — or, with snapshots, the
  // window line, one line per class in the answer's order, the
  // unclassified line only for a count above 0 and the not-a-fill-
  // rate note. The block is built from the elements and classes the
  // card already styles; it shows only while the card shows its
  // classes, after the last class block and before the suggestion
  // block, which stays the card's last child.
  function renderReachedBlock(data) {
    var block = el('section', 'service-curve-class');
    block.setAttribute('data-testid', 'service-reached');
    block.appendChild(el('h3', 'service-curve-class-title', REACHED_TITLE));
    if (data.as_of === null) {
      var noneNote = el('p', 'service-curve-fill-note', REACHED_NONE_NOTE);
      noneNote.setAttribute('data-testid', 'service-reached-none');
      block.appendChild(noneNote);
      return block;
    }
    var windowLine = el(
      'p',
      'service-curve-fill-note',
      'Days in stock over the last ' +
        data.days +
        ' days, from ' +
        (data.snapshot_dates === 1
          ? '1 daily on-hand snapshot'
          : data.snapshot_dates + ' daily on-hand snapshots') +
        ' up to ' +
        data.as_of +
        '.'
    );
    windowLine.setAttribute('data-testid', 'service-reached-window');
    block.appendChild(windowLine);
    for (var i = 0; i < data.classes.length; i++) {
      block.appendChild(renderReachedClassLine(data.classes[i]));
    }
    if (data.unclassified_item_sites > 0) {
      var unclassifiedLine = el(
        'p',
        'service-curve-fill-note',
        data.unclassified_item_sites === 1
          ? '1 item-site with demand has no ABC class and is not counted.'
          : data.unclassified_item_sites +
            ' item-sites with demand have no ABC class and are not counted.'
      );
      unclassifiedLine.setAttribute('data-testid', 'service-reached-unclassified');
      block.appendChild(unclassifiedLine);
    }
    var noteLine = el('p', 'service-curve-fill-note', REACHED_NOTE);
    noteLine.setAttribute('data-testid', 'service-reached-note');
    block.appendChild(noteLine);
    return block;
  }

  // The card's separate read, the way the intermittent-impact card
  // reads its own data: its own state, its own sequence and its own
  // re-render. A non-200 answer, a network failure or a 200 with a
  // malformed body all end with the error note — its line, the
  // "Couldn't load the service levels" line Shared.loadErrorText
  // writes from CURVE_LOAD_WHAT and the failure (the malformed body's
  // line without a message) — and no class blocks, and the note's
  // Retry sends this read again and no other read; an answer that
  // arrives after a reset (a stale sequence) is dropped, and
  // sign-out's reset bumps the sequence and clears the card's state.
  function startCurveLoad() {
    var curve = state.curve;
    if (curve.loading) {
      return;
    }
    curve.loading = true;
    curve.data = null;
    curve.error = null;
    // The suggestion block re-reads with the card: the result, the
    // invalid line and the error line are cleared and any answer
    // still out is dropped; the typed value is kept.
    curve.suggest.result = null;
    curve.suggest.invalid = false;
    curve.suggest.error = false;
    curveSuggestSeq += 1;
    render();
    var seq = ++curveLoadSeq;
    global.Api.get(CURVE_PATH).then(
      function (payload) {
        if (seq !== curveLoadSeq) {
          return;
        }
        curve.loading = false;
        curve.data = isCurvePayload(payload) ? payload : null;
        if (curve.data === null) {
          // A body the card cannot use: the line without a message.
          curve.error = global.Shared.loadErrorText(CURVE_LOAD_WHAT, null);
        }
        render();
      },
      function (failure) {
        if (seq !== curveLoadSeq) {
          return;
        }
        curve.loading = false;
        curve.data = null;
        curve.error = global.Shared.loadErrorText(CURVE_LOAD_WHAT, failure);
        render();
      }
    );
  }


  // The reached block's separate read, the way the demand-basis card
  // reads its own data: its own state, its own sequence and its own
  // re-render. A non-200 answer, a network failure or a 200 with a
  // malformed body all end with no block and no message; an answer
  // that arrives after a newer load has started (a stale sequence)
  // is ignored, and sign-out's reset bumps the sequence and clears
  // the block's state. The block is absent while the read is out.
  function startReachedLoad() {
    var reached = state.reached;
    if (reached.loading) {
      return;
    }
    reached.loading = true;
    reached.data = null;
    render();
    var seq = ++reachedLoadSeq;
    global.Api.get(REACHED_PATH).then(
      function (payload) {
        if (seq !== reachedLoadSeq) {
          return;
        }
        reached.loading = false;
        reached.data = isReachedPayload(payload) ? payload : null;
        render();
      },
      function () {
        if (seq !== reachedLoadSeq) {
          return;
        }
        reached.loading = false;
        reached.data = null;
        render();
      }
    );
  }
  /* ------------------- suggestion of the levels ------------------- */

  // The levels of one combination of per-class service levels: one
  // per class A, B and C, each a service level strictly inside
  // (0, 1) — the level the card writes as a percent.
  function isSuggestionLevels(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    for (var i = 0; i < CURVE_SUGGEST_CLASSES.length; i++) {
      var key = CURVE_SUGGEST_CLASSES[i];
      if (!Object.prototype.hasOwnProperty.call(value, key) || !isCurveLevel(value[key])) {
        return false;
      }
    }
    return true;
  }

  // A well-formed combination: the three classes' levels, its yearly
  // holding cost and its expected fill rate (null when no item-site
  // takes part, a fraction between 0 and 1 otherwise).
  function isSuggestionCombination(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    if (!isSuggestionLevels(value.levels)) {
      return false;
    }
    if (!isPlainNumber(value.holding_cost)) {
      return false;
    }
    if (
      value.expected_fill_rate !== null &&
      (!isPlainNumber(value.expected_fill_rate) ||
        value.expected_fill_rate < 0 ||
        value.expected_fill_rate > 1)
    ) {
      return false;
    }
    return true;
  }

  // A well-formed suggestion answer as served: the requested target
  // and the current and highest combinations (each carrying its
  // levels), the suggested combination or null and the holding-cost
  // delta (null with no suggestion). Anything less — a body without
  // the current and highest objects that each carry levels — is a
  // failure, the error line.
  function isSuggestionPayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    if (
      !isPlainNumber(value.target_fill_rate) ||
      value.target_fill_rate <= 0 ||
      value.target_fill_rate > 1
    ) {
      return false;
    }
    if (!isSuggestionCombination(value.current) || !isSuggestionCombination(value.highest)) {
      return false;
    }
    if (value.suggested !== null && !isSuggestionCombination(value.suggested)) {
      return false;
    }
    if (value.holding_cost_delta !== null && !isPlainNumber(value.holding_cost_delta)) {
      return false;
    }
    return true;
  }

  // "0.97", "0.999", "0.9725" — the target percent divided by 100,
  // written with at most four decimals and no trailing zeros.
  function suggestionQueryParam(targetPercent) {
    var fraction = Math.round((targetPercent / 100) * 10000) / 10000;
    return String(fraction);
  }

  // "A 95%, B 92%, C 97%" — the combination's levels in the class
  // order, a level the way the card writes its levels.
  function suggestionLevelsText(levels) {
    var parts = [];
    for (var i = 0; i < CURVE_SUGGEST_CLASSES.length; i++) {
      var key = CURVE_SUGGEST_CLASSES[i];
      parts.push(key + ' ' + formatPercent(levels[key]));
    }
    return parts.join(', ');
  }

  // The suggested line's last words, the holding-cost delta: below
  // zero "<amount> less", above zero "<amount> more", zero "the
  // same" — the amount as dollars without its sign.
  function suggestionDeltaTail(delta) {
    if (!isPlainNumber(delta) || delta === 0) {
      return 'the same';
    }
    return (delta < 0 ? formatDollars(-delta) + ' less' : formatDollars(delta) + ' more');
  }

  // The answer in words: the current line and, by the answer, the
  // suggested line with the delta's last words, the out-of-reach
  // line for a null suggested (the target the answer's
  // target_fill_rate, the highest levels' fill rate and cost) or the
  // nothing-to-measure line alone when the current combination's
  // fill rate is null. Fill rates the way the card's Fill rate
  // column writes them (a missing one as an em dash), money the way
  // the card writes money.
  function renderSuggestResult(result) {
    var resultEl = el('div', 'service-curve-suggest-result');
    resultEl.setAttribute('data-testid', 'service-curve-suggest-result');

    if (result.current.expected_fill_rate === null) {
      var nopart = el('p', 'service-curve-suggest-nopart', CURVE_SUGGEST_NOPART);
      nopart.setAttribute('data-testid', 'service-curve-suggest-nopart');
      resultEl.appendChild(nopart);
      return resultEl;
    }

    var currentLine = el(
      'p',
      'service-curve-suggest-current',
      'Now: ' +
        suggestionLevelsText(result.current.levels) +
        '. Fill rate ' +
        formatCurveFillRate(result.current.expected_fill_rate) +
        ', holding cost ' +
        formatDollars(result.current.holding_cost) +
        ' a year.'
    );
    currentLine.setAttribute('data-testid', 'service-curve-suggest-current');
    resultEl.appendChild(currentLine);

    var suggested = result.suggested;
    if (suggested === null) {
      var none = el(
        'p',
        'service-curve-suggest-none',
        'No combination of levels reaches ' +
          formatPercent(result.target_fill_rate) +
          '. The highest levels (' +
          suggestionLevelsText(result.highest.levels) +
          ') give ' +
          formatCurveFillRate(result.highest.expected_fill_rate) +
          ' for ' +
          formatDollars(result.highest.holding_cost) +
          ' a year.'
      );
      none.setAttribute('data-testid', 'service-curve-suggest-none');
      resultEl.appendChild(none);
    } else {
      var suggestedLine = el(
        'p',
        'service-curve-suggest-suggested',
        'Suggested: ' +
          suggestionLevelsText(suggested.levels) +
          '. Fill rate ' +
          formatCurveFillRate(suggested.expected_fill_rate) +
          ', holding cost ' +
          formatDollars(suggested.holding_cost) +
          ' a year, ' +
          suggestionDeltaTail(result.holding_cost_delta) +
          '.'
      );
      suggestedLine.setAttribute('data-testid', 'service-curve-suggest-suggested');
      resultEl.appendChild(suggestedLine);
    }
    return resultEl;
  }

  // The block: the title, the labelled target input (the typed value
  // kept across re-renders), the button and the note — and, by the
  // latest ask, the result, the refused-input line or the failed-
  // read line. None of it carries role="alert".
  function renderCurveSuggest() {
    var suggest = state.curve.suggest;

    var block = el('section', 'service-curve-suggest');
    block.setAttribute('data-testid', 'service-curve-suggest');

    var title = el('h3', 'service-curve-suggest-title', CURVE_SUGGEST_TITLE);
    title.setAttribute('data-testid', 'service-curve-suggest-title');
    block.appendChild(title);

    var label = el('label', 'service-curve-suggest-label', CURVE_SUGGEST_LABEL);
    label.setAttribute('for', 'service-curve-suggest-target');
    block.appendChild(label);

    var input = el('input', 'service-curve-suggest-input');
    input.id = 'service-curve-suggest-target';
    input.setAttribute('type', 'number');
    input.setAttribute('min', String(CURVE_SUGGEST_TARGET_MIN));
    input.setAttribute('max', String(CURVE_SUGGEST_TARGET_MAX));
    input.setAttribute('step', '0.1');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('data-testid', 'service-curve-suggest-target');
    input.value = suggest.target;
    block.appendChild(input);

    var go = el('button', 'btn btn-primary service-curve-suggest-go', CURVE_SUGGEST_GO);
    go.id = 'service-curve-suggest-go';
    go.type = 'button';
    go.setAttribute('data-testid', 'service-curve-suggest-go');
    block.appendChild(go);

    var note = el('p', 'service-curve-suggest-note', CURVE_SUGGEST_NOTE);
    note.setAttribute('data-testid', 'service-curve-suggest-note');
    block.appendChild(note);

    if (suggest.result) {
      block.appendChild(renderSuggestResult(suggest.result));
    }
    if (suggest.invalid) {
      var invalid = el('p', 'service-curve-suggest-invalid', CURVE_SUGGEST_INVALID);
      invalid.setAttribute('data-testid', 'service-curve-suggest-invalid');
      block.appendChild(invalid);
    }
    if (suggest.error) {
      var error = el('p', 'service-curve-suggest-error', CURVE_SUGGEST_ERROR);
      error.setAttribute('data-testid', 'service-curve-suggest-error');
      block.appendChild(error);
    }
    return block;
  }

  function restoreSuggestFocus() {
    var inputEl = rootEl
      ? rootEl.querySelector('[data-testid="service-curve-suggest-target"]')
      : null;
    if (inputEl) {
      inputEl.focus();
    }
  }

  // One ask: a click on the button or an Enter in the input with a
  // value from 50 to 99.9 sends the one GET — a refused value shows
  // the invalid line and sends nothing. The read is guarded by its
  // own sequence: only the answer to the latest ask is shown, an
  // earlier answer that arrives later is dropped, and a curve
  // re-read or a sign-out (both bump the sequence) drops any answer
  // still out. While a read is out no result is shown, and after an
  // Enter the focus comes back to the input when the answer is
  // shown.
  function askSuggestion() {
    var suggest = state.curve.suggest;
    var value = Number(suggest.target);
    if (!isFinite(value) || value < CURVE_SUGGEST_TARGET_MIN || value > CURVE_SUGGEST_TARGET_MAX) {
      suggest.invalid = true;
      suggest.error = false;
      render();
      return;
    }
    var inputEl = rootEl
      ? rootEl.querySelector('[data-testid="service-curve-suggest-target"]')
      : null;
    var restoreFocus = !!(inputEl && document.activeElement === inputEl);
    suggest.result = null;
    suggest.invalid = false;
    suggest.error = false;
    var seq = ++curveSuggestSeq;
    global.Api.get(SUGGESTION_PATH + '?target_fill_rate=' + suggestionQueryParam(value)).then(
      function (payload) {
        if (seq !== curveSuggestSeq) {
          return;
        }
        suggest.result = isSuggestionPayload(payload) ? payload : null;
        suggest.invalid = false;
        suggest.error = suggest.result === null;
        render();
        if (restoreFocus) {
          restoreSuggestFocus();
        }
      },
      function () {
        if (seq !== curveSuggestSeq) {
          return;
        }
        suggest.result = null;
        suggest.invalid = false;
        suggest.error = true;
        render();
        if (restoreFocus) {
          restoreSuggestFocus();
        }
      }
    );
  }

  /* -------------------------------- panel -------------------------------- */

  // The view's boot passes one host object: the nine names bind to
  // module variables of the same names, so the card's code reads
  // and calls them unchanged.
  function attach(host) {
    rootEl = host.rootEl;
    el = host.el;
    render = host.render;
    isWholeNumber = host.isWholeNumber;
    isPlainNumber = host.isPlainNumber;
    formatDollars = host.formatDollars;
    formatSignedDollars = host.formatSignedDollars;
    formatUnits = host.formatUnits;
    EM_DASH = host.EM_DASH;
  }

  // The view's activate calls load() in PANEL_NAMES order, right
  // after the impact panel's and before the basis panel's: the
  // curve read, then the reached read.
  function load() {
    startCurveLoad();
    startReachedLoad();
  }

  // The view's reset calls reset(): bump the three request
  // sequences and start the card and its reached block from new
  // states.
  function reset() {
    curveLoadSeq += 1;
    curveSuggestSeq += 1;
    reachedLoadSeq += 1;
    state.curve = newCurveState();
    state.reached = newReachedState();
  }

  // The view's render() calls render() in PANEL_NAMES order: the
  // card appends to #settings-root right after the intermittent-
  // impact card and right before the basis panel's card, where the
  // view appended it before the panel took it over.
  function renderCurvePanel() {
    var root = document.getElementById('settings-root');
    if (!root) {
      return;
    }
    root.appendChild(renderCurveCard());
  }

  // The view's old Suggest levels branch and the error note's Retry:
  // answers true when the button was the card's — the Retry first,
  // by its id: it sends the curve's read again and no other read,
  // updating only the card.
  function click(button) {
    if (button.id === 'service-curve-retry') {
      startCurveLoad();
      return true;
    }
    if (button.id === 'service-curve-suggest-go') {
      askSuggestion();
      return true;
    }
    return false;
  }

  // The view's old target input branch: answers true when the
  // target was the suggestion block's input.
  function input(target) {
    if (target.id === 'service-curve-suggest-target') {
      state.curve.suggest.target = target.value;
      return true;
    }
    return false;
  }

  // The view's old keydown handling of the suggestion's Enter: an
  // Enter in the target input takes the same path as a click on the
  // button — a refused value shows the invalid line without a
  // request, a valid one sends the GET. Answers true for any key in
  // the target input.
  function keydown(event) {
    var target = event.target;
    if (!target || target.id !== 'service-curve-suggest-target') {
      return false;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      askSuggestion();
    }
    return true;
  }

  // The view finds the panel on window.SettingsPanels in the order
  // of its PANEL_NAMES; a registration made earlier keeps the panel
  // it made.
  global.SettingsPanels = global.SettingsPanels || {};
  if (!global.SettingsPanels.curve) {
    global.SettingsPanels.curve = {
      attach: attach,
      render: renderCurvePanel,
      load: load,
      reset: reset,
      click: click,
      input: input,
      keydown: keydown,
    };
  }
})(window);
