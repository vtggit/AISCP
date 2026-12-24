// AIERP planner screen — the Demand view's realised accuracy: the
// summary line, the demand signals line and the proposed corrections
// line above the list and the detail panes, the list's "Realised
// error" column and the "Realised, one period ahead" section of the
// detail pane (#/demand, app/js/demand.js), with the four accuracy
// reads behind them. The view loads this module right before itself
// and finds it on window.DemandRealised as an object with seven
// functions:
//
//   attach(host) — binds the host's state, EM_DASH, render, percent,
//   figure2 and quantityText to module variables of the same names,
//   then calls reset(), so the fields are set before the first
//   render. The view's attachRealised() calls it at boot, right
//   after the view attaches its panels, with that one host object.
//   load() — the four accuracy reads, out with the view's list
//   load. The view's loadRealised() calls it from the view's
//   startLoad, where the view used to start the reads itself.
//   summaryHtml() — the summary line's paragraph
//   ([data-testid="demand-realised"]), then the demand signals line
//   and the proposed corrections line. The view's
//   realisedSummaryHtml() puts it in the view's renderMain, between
//   the filter chips and the split.
//   cellText(item, site) — the item-site's "Realised error" cell
//   text, its one-period-ahead wape. The view's
//   realisedCellText(item, site) calls it from the view's rowHtml,
//   and the view still escapes the text.
//   detailHtml(item, site) — the "Realised, one period ahead"
//   section. The view's realisedDetailHtml(item, site) puts it in
//   the view's renderDetailBody, right after the view's backtest.
//   click(target) — the failed lines' Retry buttons, each a
//   "Retry" that reads "Retry": a target inside the summary line's
//   or the detail section's Retry restarts the two accuracy reads,
//   inside the signals line's Retry the signals read and inside the
//   corrections line's Retry the corrections read; it then renders
//   and answers true, and answers false for anything else. The
//   view's realisedClick(target) offers it each click right after
//   the panels' loop and before the row branch.
//   reset() — moves the three reads' sequences on, empties the
//   one-period-ahead page list and clears the module's fields on
//   the view's state, without rendering. The view's
//   resetRealised() calls it from the view's reset(), the sign-out
//   reset.
//
// When this script did not load, the three lines and the section are
// absent, each "Realised error" cell reads an em dash, and no
// accuracy read goes out; the rest of the view works.
//
// The view's header used to describe the section and the lines in
// its own words; this module takes that description over, quoted
// here.
//
// The detail section — "Realised, one period ahead" — the chosen
// item-site's forecast total, actual total, error, signed bias and
// number of periods compared, from the realised accuracy of the
// stored snapshots (GET /api/forecast/accuracy with bucket_index=1,
// the one the list's "Realised error" column also reads — an answer
// holding exactly 1,000 item-sites pages on with &offset=1000, then
// &offset=2000, one request at a time, until a page holds fewer than
// 1,000 or the read reaches 50 pages; the pages' item-sites together
// feed the column and the facts). When that entry covers overridden
// buckets, three facts follow "Periods compared": the effective
// forecast's total and error, and the overrides' effect — "X points
// better" (accent colour), "X points worse" (risk colour), "no
// change", or an em dash for a value_added that is null, non-numeric
// or so large that x 100 overflows to Infinity; the words stay in
// the text, so the colour is never the only signal.
//
// The three lines above the list and the detail panes: the summary
// line ([data-testid="demand-realised"]): "Realised accuracy. One
// period ahead: … error, … bias, … periods compared. All horizons:
// …" from the two accuracy responses' overall measures and
// compared_buckets — the error as a rounded percentage, the bias
// signed, the counts with thousands separators, an em dash for a
// null, non-numeric or overflowing measure. When the all-horizons
// response's overall covers overridden buckets, the line ends with
// "Overrides: N periods overridden, X points better than the
// statistical forecast." — "worse" for a negative value_added,
// "no change" for 0 — with N thousands-separated and X the
// |value_added| x 100 rounded to one decimal, the "better"/"worse"
// tail coloured by the accent/risk token; a response without the
// fields (or with no overridden period or a value_added that is
// null, non-numeric or so large that x 100 overflows to Infinity)
// reads exactly as before. "Realised
// accuracy: loading…" while the two accuracy requests — or a page of
// the one-period-ahead read — are in flight, "Realised accuracy: no
// forecast period has completed yet." when the one-period-ahead
// response has no compared buckets. When a read, a page of the
// one-period-ahead read, or an answer that is not an object fails,
// the line Shared.loadErrorText writes for "the realised accuracy"
// — "Couldn't load the realised accuracy" plus the read's failure
// when there is one — shows on the summary line and in the detail
// section's note, each paragraph carrying role="alert" and ending
// with its "Retry" button ([data-testid="demand-realised-retry"]
// on the summary line, [data-testid="demand-realised-detail-retry"]
// on the note); the first failure's line stays, a later failure
// does not replace it; and every "Realised error" cell reads an em
// dash — the figures are shown as unavailable rather than as the
// partial data of earlier successful pages — while the rest of the
// view keeps working.
// Directly below it, the demand signals line
// ([data-testid="demand-realised-signals"]) reads the overall
// measures of GET /api/forecast/accuracy/signals: "Demand signals:
// N periods with a signal, X% error without them, Y% with them, Z
// points better." — "Z points worse" for a negative value_added,
// "no change" for 0 — with N thousands-separated, X and Y
// percentages to one decimal and Z the |value_added| x 100 to one
// decimal, the "better"/"worse" wording carrying the overrides
// clause' accent/risk token classes. The line is absent while its
// request is in flight, with no compared bucket, with a null or
// non-numeric value_added or a non-numeric wape, and reads the line
// Shared.loadErrorText writes for "the demand signal accuracy" —
// "Couldn't load the demand signal accuracy" plus the read's
// failure when there is one — when its request fails or its answer
// is not an object; its paragraph then carries role="alert" and
// ends with its "Retry" button
// ([data-testid="demand-realised-signals-retry"]) — independently
// of the two accuracy requests' loading and error states and of the
// corrections line.
// Directly below the signals line, the proposed corrections line
// ([data-testid="demand-realised-corrections"]) reads the overall
// measures of GET /api/forecast/accuracy/corrections: "Proposed
// corrections: N periods with a proposal, X% error as forecast, Y%
// if corrected, Z points better." — "Z points worse" for a negative
// value_added, "no change" for 0 — with N thousands-separated, X
// and Y percentages to one decimal and Z the |value_added| x 100 to
// one decimal, the "better"/"worse" wording carrying the overrides
// clause' accent/risk token classes. The line stands directly after
// the signals line, or directly after [data-testid=
// "demand-realised"] while the signals line is absent, outside
// both. It is absent while its request is in flight, with no
// compared bucket, with a null or non-numeric value_added or a
// non-numeric wape, and reads the line Shared.loadErrorText writes
// for "the proposed correction accuracy" — "Couldn't load the
// proposed correction accuracy" plus the read's failure when there
// is one — when its request fails or its answer is not an object;
// its paragraph then carries role="alert" and ends with its "Retry"
// button
// ([data-testid="demand-realised-corrections-retry"]) —
// independently of the two accuracy requests' and the signals
// line's loading and error states.
//
// The accuracy requests (the two realised ones, the signals one and
// the corrections one) go out with the list load (and with the
// list's "Try again" and the lines' own "Retry" buttons only):
// choosing a row or a filter chip sends none of them again, the
// list and the detail pane never wait for them, and each line's
// reads carry their own response-sequence guard — a response is
// ignored when a newer read of the same line has started, and one
// line's reads never set or clear the other lines' state.
// The one-period-ahead read's pages follow on from its first answer,
// one at a time.
//
// The module's fields, on the view's state:
//
//   accuracyAhead: the bucket_index=1 accuracy response
//   accuracyAll: the all-horizons accuracy response
//   accuracyLoading: either accuracy request still in flight
//   accuracyError: the line the failed read shows — the first
//     failure's line, which a later failure does not replace — when
//     a read, a page of the one-period-ahead read, or an answer that
//     is not an object has failed, and null otherwise
//   accuracySignals: the /api/forecast/accuracy/signals response
//   accuracySignalsError: the line the failed signals read shows —
//     its own field; the signals line never sets or clears the
//     shared accuracyLoading/accuracyError — and null while the
//     read has not failed
//   accuracyCorrections: the /api/forecast/accuracy/corrections
//     response
//   accuracyCorrectionsError: the line the failed corrections read
//     shows — its own field; the corrections line never sets or
//     clears the shared accuracyLoading/accuracyError — and null
//     while the read has not failed
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var loadErrorText = window.Shared.loadErrorText;

  var isNumber = window.Shared.isFiniteNumber;

  var units = window.Shared.wholeNumber;

  // The view's names, bound by attach before the module is called:
  // the module reads and clears the view's state, renders through
  // the view's render, and formats through the view's helpers.
  var state = null;
  var EM_DASH = null;
  var render = null;
  var percent = null;
  var figure2 = null;
  var quantityText = null;

  // The realised accuracy of the stored snapshots: the one-period-ahead
  // measures (bucket 1) and everything compared — the list's "Realised
  // error" column, the summary line and the detail section read them.
  var ACCURACY_AHEAD_PATH = '/api/forecast/accuracy?bucket_index=1&limit=1000';
  // The one-period-ahead read pages: an answer holding exactly the
  // read's limit of 1,000 item-sites fetches the same query plus
  // &offset=1000, then &offset=2000, one request at a time, until a
  // page holds fewer than 1,000 entries or the read reaches its page
  // cap.
  var ACCURACY_AHEAD_PAGE_SIZE = 1000;
  var ACCURACY_AHEAD_MAX_PAGES = 50;
  var ACCURACY_ALL_PATH = '/api/forecast/accuracy?limit=1000';
  // The realised value of the stored demand signals (issue #984):
  // the signals line under the summary reads its overall measures.
  var ACCURACY_SIGNALS_PATH = '/api/forecast/accuracy/signals';
  // The realised value of the stored proposed corrections (issue
  // #1378): the corrections line under the signals line reads its
  // overall measures.
  var ACCURACY_CORRECTIONS_PATH = '/api/forecast/accuracy/corrections';

  var REALISED_NOT_AVAILABLE = 'Realised accuracy is not available.';
  var REALISED_LOADING = 'Realised accuracy: loading\u2026';
  var REALISED_NONE_YET = 'Realised accuracy: no forecast period has completed yet.';
  var REALISED_DETAIL_NONE = 'No forecast period has completed for this item-site yet.';
  var REALISED_NO_DEMAND = 'No demand in the compared periods, so the error has no percentage.';
  // The next step the corrections line ends with when following the
  // corrections would have made the forecast worse: the list and
  // the detail pane are the parts of the screen that let a reader
  // check one proposed correction at a time.
  var CORRECTIONS_WORSE_ADVICE =
    'Check proposed corrections row by row in the detail pane before relying on them.';
  // Shared.loadErrorText writes each failed line: "Couldn't load
  // <what>" plus the read's failure when there is one — each read
  // names the thing it loads.
  var REALISED_LOAD_WHAT = 'the realised accuracy';
  var SIGNALS_LOAD_WHAT = 'the demand signal accuracy';
  var CORRECTIONS_LOAD_WHAT = 'the proposed correction accuracy';

  // Each line's reads carry their own response-sequence guard: a
  // response is ignored when a newer read of the same line has
  // started, and one line's reads never set or clear the other
  // lines' state.
  var realisedSeq = 0;
  var signalsSeq = 0;
  var correctionsSeq = 0;

  // The one-period-ahead item_sites of every settled page, one entry
  // per page in page order; the first page sits in it even when the
  // read ends with it.
  var aheadPageSites = [];
  // The item-site entries of every settled page, keyed by the text
  // form of the item-site code pair (a NUL separates the two codes,
  // so no pair of codes can collide); rebuilt when another page
  // settles or a new read starts (every load starts a fresh
  // aheadPageSites list, so a map built from an earlier read, such as
  // the one before a sign-out, is never reused).
  var aheadMap = {};
  var aheadMapSource = null;
  var aheadMapPages = -1;

  /* ------------------------------ helpers ------------------------------ */

  // A number whose x 100 stays finite: the signals line and the
  // overrides clause read their values scaled by 100 (percentages and
  // points), and a hostile 1e308 overflows that scale to Infinity —
  // a non-number for the formatters, not a real measure.
  function isScaledNumber(value) {
    return isNumber(value) && isFinite(value * 100);
  }

  // A fraction as a percentage with exactly one decimal place:
  // 0.2 -> "20.0%", 0.04 -> "4.0%", 0 -> "0.0%".
  // null/undefined and any non-number (or one whose x 100 overflows
  // to Infinity) render an em dash.
  var PERCENT1_FORMATTER = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  function percent1(value) {
    if (!isScaledNumber(value)) {
      return EM_DASH;
    }
    return PERCENT1_FORMATTER.format(value * 100) + '%';
  }

  // A fraction as a signed rounded percentage: 0.06 -> "+6%",
  // -0.04 -> "-4%", 0 -> "0%". null/undefined and any non-number
  // (or one whose x 100 overflows to Infinity) render an em dash.
  function signedPercent(value) {
    if (!isScaledNumber(value)) {
      return EM_DASH;
    }
    var rounded = Math.round(value * 100);
    return (rounded > 0 ? '+' : '') + rounded.toLocaleString('en-US') + '%';
  }

  // The overrides' effect size: |value_added| x 100 with exactly one
  // decimal place ("4.2", "1.5", "3.0") and thousands separators —
  // null/undefined and any non-number (or one whose x 100 overflows
  // to Infinity) read as an em dash.
  var POINTS_FORMATTER = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  function pointsText(value) {
    if (!isScaledNumber(value)) {
      return EM_DASH;
    }
    return POINTS_FORMATTER.format(Math.abs(value) * 100);
  }

  function aheadKey(item, site) {
    return String(item) + '\u0000' + String(site);
  }

  function aheadMapFor() {
    if (aheadMapSource !== aheadPageSites || aheadMapPages !== aheadPageSites.length) {
      aheadMapSource = aheadPageSites;
      aheadMapPages = aheadPageSites.length;
      aheadMap = {};
      for (var p = 0; p < aheadPageSites.length; p++) {
        var sites = aheadPageSites[p];
        for (var i = 0; i < sites.length; i++) {
          var entry = sites[i];
          if (
            !entry ||
            typeof entry !== 'object' ||
            entry.item_code == null ||
            entry.site_code == null
          ) {
            continue;
          }
          aheadMap[aheadKey(entry.item_code, entry.site_code)] = entry;
        }
      }
    }
    return aheadMap;
  }

  // The one-period-ahead entry for an item-site, or null when the
  // response has not landed or does not cover it.
  function aheadEntry(item, site) {
    if (item == null || site == null) {
      return null;
    }
    return aheadMapFor()[aheadKey(item, site)] || null;
  }

  /* ------------------------------ render ------------------------------ */

  // One failed line: the escaped line in a span, a space, then the
  // line's Retry button — a type="button" that reads "Retry" and
  // carries the retryTestId.
  function errorLineHtml(line, retryTestId) {
    return (
      '<span class="d-realised-msg">' + esc(line) + '</span> ' +
      '<button type="button" class="btn btn-secondary" data-testid="' +
      retryTestId + '">Retry</button>'
    );
  }

  // The three lines above the list and the detail panes: the summary
  // line's paragraph around the summary text, then the demand
  // signals line and the proposed corrections line.
  function summaryHtml() {
    var summary;
    if (state.accuracyError) {
      // The failed line: the paragraph keeps its class and test id,
      // carries role="alert" and ends with the summary's Retry.
      summary =
        '<p class="d-realised-summary" data-testid="demand-realised" role="alert">' +
        errorLineHtml(state.accuracyError, 'demand-realised-retry') +
        '</p>';
    } else {
      summary =
        '<p class="d-realised-summary" data-testid="demand-realised">' +
        renderRealisedSummary() +
        '</p>';
    }
    return (
      summary +
      renderRealisedSignalsLine() +
      renderRealisedCorrectionsLine()
    );
  }

  // The summary line above the list and the detail panes: the overall
  // measures of the two accuracy responses — the error as a rounded
  // percentage, the bias signed, the counts with thousands separators,
  // an em dash for a null measure — "Realised accuracy: loading…"
  // while either request is in flight, the nothing-compared sentence
  // when the one-period-ahead response has no compared buckets, and
  // "Realised accuracy is not available." when the responses have
  // not landed (a failed read's line is the paragraph's, not this
  // text's).
  function renderRealisedSummary() {
    if (state.accuracyLoading) {
      return esc(REALISED_LOADING);
    }
    var ahead = state.accuracyAhead;
    var all = state.accuracyAll;
    if (!ahead || !all) {
      return esc(REALISED_NOT_AVAILABLE);
    }
    if (isNumber(ahead.compared_buckets) && ahead.compared_buckets === 0) {
      return esc(REALISED_NONE_YET);
    }
    var aheadOverall = ahead.overall && typeof ahead.overall === 'object' ? ahead.overall : {};
    var allOverall = all.overall && typeof all.overall === 'object' ? all.overall : {};
    var line =
      'Realised accuracy. One period ahead: ' +
      percent(aheadOverall.wape) + ' error, ' + signedPercent(aheadOverall.bias) + ' bias, ' +
      units(ahead.compared_buckets) + ' periods compared. ' +
      'All horizons: ' +
      percent(allOverall.wape) + ' error, ' + signedPercent(allOverall.bias) + ' bias, ' +
      units(all.compared_buckets) + ' periods compared.';
    // The overrides' effect (issue #388): when the all-horizons
    // comparison covers overridden buckets, the line ends with the
    // count and how far the overrides moved the error from the
    // statistical forecast's — the word carries the direction and the
    // token colour is only a second signal.
    var clause = summaryOverrideClause(allOverall);
    if (!clause) {
      return esc(line);
    }
    return esc(line) + clause;
  }

  // The summary's tail: " Overrides: N periods overridden, X points
  // better than the statistical forecast." — "worse" for a negative
  // value_added, "no change" for 0 — with N through the view's count
  // boundary (thousands separators) and X the effect size in points.
  // Empty when no compared bucket was overridden or value_added is
  // null, non-numeric or so large that x 100 overflows to
  // Infinity (a response without the fields reads exactly as
  // before).
  function summaryOverrideClause(overall) {
    if (!isNumber(overall.overridden_buckets) || overall.overridden_buckets <= 0) {
      return '';
    }
    if (!isScaledNumber(overall.value_added)) {
      return '';
    }
    var className = 'd-realised-ovr';
    var effect;
    if (overall.value_added > 0) {
      className += ' d-realised-ovr-better';
      effect = pointsText(overall.value_added) + ' points better than the statistical forecast';
    } else if (overall.value_added < 0) {
      className += ' d-realised-ovr-worse';
      effect = pointsText(overall.value_added) + ' points worse than the statistical forecast';
    } else {
      effect = 'no change';
    }
    return (
      '<span class="' + className + '">' +
      esc(' Overrides: ' + units(overall.overridden_buckets) + ' periods overridden, ' + effect + '.') +
      '</span>'
    );
  }

  // The demand signals line under the summary (issue #984): the
  // overall measures of GET /api/forecast/accuracy/signals — "Demand
  // signals: N periods with a signal, X% error without them, Y% with
  // them, Z points better." — "Z points worse" for a negative
  // value_added, "no change" for 0, with N through the view's count
  // boundary (thousands separators), X and Y percentages to one
  // decimal and Z the effect size in points. The better and worse
  // wording carries the overrides clause' classes — the word carries
  // the direction and the token colour is only a second signal. The
  // line is absent while the request is in flight, with no compared
  // bucket, with a null or non-numeric value_added or a non-numeric
  // wape, and with any of them so large that x 100 overflows to
  // Infinity (a hostile API value, not a valid result); it reads the
  // line Shared.loadErrorText writes for the signals read when the
  // request failed or its answer is not an object — independently of
  // the two accuracy requests.
  function renderRealisedSignalsLine() {
    if (state.accuracySignalsError) {
      return (
        '<p class="d-realised-signals" data-testid="demand-realised-signals" role="alert">' +
        errorLineHtml(state.accuracySignalsError, 'demand-realised-signals-retry') +
        '</p>'
      );
    }
    var data = state.accuracySignals;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return ''; // the request is still in flight
    }
    var buckets = data.compared_buckets;
    var beforeWape = data.before_wape;
    var afterWape = data.after_wape;
    var valueAdded = data.value_added;
    if (!isNumber(buckets) || buckets <= 0) {
      return '';
    }
    if (!isScaledNumber(beforeWape) || !isScaledNumber(afterWape) || !isScaledNumber(valueAdded)) {
      return '';
    }
    var text =
      'Demand signals: ' +
      units(buckets) +
      ' periods with a signal, ' +
      percent1(beforeWape) +
      ' error without them, ' +
      percent1(afterWape) +
      ' with them, ';
    var effect = 'no change';
    var className = 'd-realised-ovr';
    if (valueAdded > 0) {
      effect = pointsText(valueAdded) + ' points better';
      className += ' d-realised-ovr-better';
    } else if (valueAdded < 0) {
      effect = pointsText(valueAdded) + ' points worse';
      className += ' d-realised-ovr-worse';
    }
    return (
      '<p class="d-realised-signals" data-testid="demand-realised-signals">' +
      esc(text) +
      '<span class="' + className + '">' +
      esc(effect + '.') +
      '</span></p>'
    );
  }

  // The proposed corrections line under the signals line (issue
  // #1378): the overall measures of
  // GET /api/forecast/accuracy/corrections — "Proposed corrections: N
  // periods with a proposal, X% error as forecast, Y% if corrected, Z
  // points better." — "Z points worse" for a negative value_added,
  // "no change" for 0, with N through the view's count boundary
  // (thousands separators), X and Y percentages to one decimal and Z
  // the effect size in points. The better and worse wording carries
  // the overrides clause' classes — the word carries the direction
  // and the token colour is only a second signal. The line is absent
  // while the request is in flight, with no compared bucket, with a
  // null or non-numeric value_added or a non-numeric wape, and with
  // any of them so large that x 100 overflows to Infinity (a hostile
  // API value, not a valid result); it reads the line
  // Shared.loadErrorText writes for the corrections read when the
  // request failed or its answer is not an object — independently of
  // the two accuracy requests and the signals line. A worse
  // value_added ends the line with a next-step sentence in the
  // quiet advice class, not the effect's risk colour and with no
  // alert role; a better or unchanged result reads as before.
  function renderRealisedCorrectionsLine() {
    if (state.accuracyCorrectionsError) {
      return (
        '<p class="d-realised-corrections" data-testid="demand-realised-corrections" role="alert">' +
        errorLineHtml(state.accuracyCorrectionsError, 'demand-realised-corrections-retry') +
        '</p>'
      );
    }
    var data = state.accuracyCorrections;
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return ''; // the request is still in flight
    }
    var buckets = data.compared_buckets;
    var beforeWape = data.before_wape;
    var afterWape = data.after_wape;
    var valueAdded = data.value_added;
    if (!isNumber(buckets) || buckets <= 0) {
      return '';
    }
    if (!isScaledNumber(beforeWape) || !isScaledNumber(afterWape) || !isScaledNumber(valueAdded)) {
      return '';
    }
    var text =
      'Proposed corrections: ' +
      units(buckets) +
      ' periods with a proposal, ' +
      percent1(beforeWape) +
      ' error as forecast, ' +
      percent1(afterWape) +
      ' if corrected, ';
    var effect = 'no change';
    var className = 'd-realised-ovr';
    if (valueAdded > 0) {
      effect = pointsText(valueAdded) + ' points better';
      className += ' d-realised-ovr-better';
    } else if (valueAdded < 0) {
      effect = pointsText(valueAdded) + ' points worse';
      className += ' d-realised-ovr-worse';
    }
    return (
      '<p class="d-realised-corrections" data-testid="demand-realised-corrections">' +
      esc(text) +
      '<span class="' + className + '">' +
      esc(effect + '.') +
      '</span>' +
      (valueAdded < 0
        ? ' <span class="d-realised-advice">' + esc(CORRECTIONS_WORSE_ADVICE) + '</span>'
        : '') +
      '</p>'
    );
  }

  // The detail section below "Backtest": the chosen item-site's
  // one-period-ahead measures, or the sentence for why they are not
  // there yet.
  function renderRealisedDetail(item, site) {
    var parts = [
      '<section class="d-section d-realised-section" data-testid="demand-realised-detail" ' +
        'aria-label="Realised, one period ahead">',
      '<h3>Realised, one period ahead</h3>',
    ];
    if (state.accuracyError) {
      parts.push(
        '<p class="d-realised-note" role="alert">' +
        errorLineHtml(state.accuracyError, 'demand-realised-detail-retry') +
        '</p>'
      );
    } else if (state.accuracyLoading) {
      parts.push('<p class="d-realised-note">' + esc(REALISED_LOADING) + '</p>');
    } else {
      var entry = aheadEntry(item, site);
      if (!entry) {
        parts.push('<p class="d-realised-note">' + esc(REALISED_DETAIL_NONE) + '</p>');
      } else {
        parts.push(
          '<dl class="d-facts">' +
            '<div class="d-fact"><dt>Forecast total</dt><dd>' +
              esc(quantityText(entry.forecast_total)) + '</dd></div>' +
            '<div class="d-fact"><dt>Actual total</dt><dd>' +
              esc(quantityText(entry.actual_total)) + '</dd></div>' +
            '<div class="d-fact"><dt>Error</dt><dd>' +
              esc(percent(entry.wape)) + '</dd></div>' +
            '<div class="d-fact"><dt>Bias</dt><dd>' +
              esc(signedPercent(entry.bias)) + '</dd></div>' +
            '<div class="d-fact"><dt>Periods compared</dt><dd>' +
              esc(units(entry.compared_buckets)) + '</dd></div>' +
            overrideEffectFacts(entry) +
          '</dl>'
        );
        if (isNumber(entry.actual_total) && entry.actual_total === 0) {
          parts.push('<p class="d-realised-note">' + esc(REALISED_NO_DEMAND) + '</p>');
        }
      }
    }
    parts.push('</section>');
    return parts.join('');
  }

  // The three facts after "Periods compared" (issue #388): when the
  // item-site's one-period-ahead entry covers overridden buckets —
  // the effective forecast's total and error beside the
  // statistical ones, and the overrides' effect: "X points better"
  // in the accent colour, "X points worse" in the risk colour,
  // "no change", or an em dash when value_added is not a number or
  // one whose x 100 overflows to Infinity. With no overridden
  // bucket the section is exactly as before.
  function overrideEffectFacts(entry) {
    if (!isNumber(entry.overridden_buckets) || entry.overridden_buckets <= 0) {
      return '';
    }
    var effect = EM_DASH;
    var className = '';
    if (isScaledNumber(entry.value_added)) {
      if (entry.value_added > 0) {
        effect = pointsText(entry.value_added) + ' points better';
        className = 'd-ovr-effect-better';
      } else if (entry.value_added < 0) {
        effect = pointsText(entry.value_added) + ' points worse';
        className = 'd-ovr-effect-worse';
      } else {
        effect = 'no change';
      }
    }
    return (
      '<div class="d-fact"><dt>Effective forecast total</dt><dd>' +
        esc(figure2(entry.effective_total)) + '</dd></div>' +
      '<div class="d-fact"><dt>Effective error</dt><dd>' +
        esc(percent(entry.effective_wape)) + '</dd></div>' +
      '<div class="d-fact"><dt>Overrides\u2019 effect</dt><dd' +
      (className ? ' class="' + className + '"' : '') + '>' +
      esc(effect) + '</dd></div>'
    );
  }

  // The "Realised error" cell's text for one list row: the
  // item-site's one-period-ahead wape from the accuracy response —
  // an em dash until the response lands (or it failed), and for an
  // item-site the response does not cover or whose wape is null.
  // The view still escapes the text.
  function cellText(item, site) {
    var entry = aheadEntry(item, site);
    var realised = EM_DASH;
    if (!state.accuracyError && !state.accuracyLoading && entry) {
      realised = percent(entry.wape);
    }
    return realised;
  }

  // The "Realised, one period ahead" section of the detail pane.
  function detailHtml(item, site) {
    return renderRealisedDetail(item, site);
  }

  /* -------------------------------- data -------------------------------- */

  // The two accuracy reads (the one-period-ahead measures at
  // bucket_index=1 and the all-horizons ones). The one-period-ahead
  // read pages: an answer holding exactly the read's limit of 1,000
  // item-sites fetches the same query plus &offset=1000, then
  // &offset=2000, one request at a time, until a page holds fewer
  // than 1,000 entries or the read reaches its page cap — the pages'
  // item_sites together feed the realised column and the facts, the
  // first page's overall and by_horizon stay the read's, and the
  // figures read as loading until the last page has settled. The
  // list and the detail pane never wait for them, and a response
  // that arrives after a newer read of the line has started is
  // ignored. A failed read, a failed page, or an answer that is not
  // an object shows the line Shared.loadErrorText writes for "the
  // realised accuracy" — every realised figure then reads as
  // unavailable, an em dash, rather than the partial data of earlier
  // successful pages — and the first failure's line stays, a later
  // failure does not replace it.
  function startRealisedLoad() {
    state.accuracyAhead = null;
    state.accuracyAll = null;
    state.accuracyError = null;
    state.accuracyLoading = true;
    aheadPageSites = [];
    var allPending = true; // the all-horizons request is in flight
    var aheadPending = true; // the one-period-ahead read — every page of it — is
    // still in flight
    var seq = ++realisedSeq;

    function refresh() {
      state.accuracyLoading = !state.accuracyError && (allPending || aheadPending);
      render();
    }

    // The first failure's line stays: a later failure — a page after
    // a failed read, the other read after a failed one — does not
    // replace it.
    function failedLine(failure) {
      if (!state.accuracyError) {
        state.accuracyError = loadErrorText(REALISED_LOAD_WHAT, failure);
      }
    }

    function aheadFailed(failure) {
      failedLine(failure);
      aheadPending = false;
      refresh();
    }

    // A settled one-period-ahead page: its item_sites join the
    // combined list the realised column and the facts read, the first
    // page's overall and by_horizon stay the read's, and a page that
    // held exactly the read's limit fetches the next one.
    function settleAheadPage(page) {
      aheadPageSites.push(Array.isArray(page.item_sites) ? page.item_sites : []);
      if (state.accuracyAhead == null) {
        state.accuracyAhead = page;
      }
      if (
        aheadPageSites[aheadPageSites.length - 1].length === ACCURACY_AHEAD_PAGE_SIZE &&
        aheadPageSites.length < ACCURACY_AHEAD_MAX_PAGES
      ) {
        requestAheadPage(aheadPageSites.length * ACCURACY_AHEAD_PAGE_SIZE);
      } else {
        aheadPending = false;
        refresh();
      }
    }

    function requestAheadPage(offset) {
      global.Api.get(ACCURACY_AHEAD_PATH + '&offset=' + offset).then(
        function (payload) {
          if (seq !== realisedSeq) {
            return; // a newer read of the line has started; ignore this response
          }
          if (
            !state.accuracyError &&
            payload &&
            typeof payload === 'object' &&
            !Array.isArray(payload)
          ) {
            settleAheadPage(payload);
          } else {
            aheadFailed(null); // an answer that is not an object
          }
        },
        function (error) {
          if (seq !== realisedSeq) {
            return; // a newer read of the line has started; ignore this response
          }
          aheadFailed(error);
        }
      );
    }

    function settle(which, ok, payload, failure) {
      if (seq !== realisedSeq) {
        return; // a newer read of the line has started; ignore this response
      }
      var valid =
        ok &&
        !state.accuracyError &&
        payload &&
        typeof payload === 'object' &&
        !Array.isArray(payload);
      if (which === 'ahead') {
        if (valid) {
          settleAheadPage(payload);
        } else {
          aheadFailed(failure);
        }
        return;
      }
      if (valid) {
        state.accuracyAll = payload;
      } else {
        failedLine(failure);
      }
      allPending = false;
      refresh();
    }

    global.Api.get(ACCURACY_AHEAD_PATH).then(
      function (payload) {
        settle('ahead', true, payload, null);
      },
      function (error) {
        settle('ahead', false, null, error);
      }
    );
    global.Api.get(ACCURACY_ALL_PATH).then(
      function (payload) {
        settle('all', true, payload, null);
      },
      function (error) {
        settle('all', false, null, error);
      }
    );
  }

  // The signals line's read (issue #984): a failed read — or an
  // answer that is not an object — shows the line
  // Shared.loadErrorText writes for "the demand signal accuracy" on
  // the signals line, the first failure's line staying. It never
  // sets or clears the two accuracy reads' loading and error state,
  // and a response that arrives after a newer read of the line has
  // started is ignored.
  function startSignalsLoad() {
    state.accuracySignals = null;
    state.accuracySignalsError = null;
    var seq = ++signalsSeq;

    function settle(ok, payload, failure) {
      if (seq !== signalsSeq) {
        return; // a newer read of the line has started; ignore this response
      }
      if (ok && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        state.accuracySignals = payload;
      } else if (!state.accuracySignalsError) {
        state.accuracySignalsError = loadErrorText(SIGNALS_LOAD_WHAT, failure);
      }
      render();
    }

    global.Api.get(ACCURACY_SIGNALS_PATH).then(
      function (payload) {
        settle(true, payload, null);
      },
      function (error) {
        settle(false, null, error);
      }
    );
  }

  // The corrections line's read (issue #1378): a failed read — or an
  // answer that is not an object — shows the line
  // Shared.loadErrorText writes for "the proposed correction
  // accuracy" on the corrections line, the first failure's line
  // staying. It never sets or clears the two accuracy reads' or the
  // signals line's loading and error state, and a response that
  // arrives after a newer read of the line has started is ignored.
  function startCorrectionsLoad() {
    state.accuracyCorrections = null;
    state.accuracyCorrectionsError = null;
    var seq = ++correctionsSeq;

    function settle(ok, payload, failure) {
      if (seq !== correctionsSeq) {
        return; // a newer read of the line has started; ignore this response
      }
      if (ok && payload && typeof payload === 'object' && !Array.isArray(payload)) {
        state.accuracyCorrections = payload;
      } else if (!state.accuracyCorrectionsError) {
        state.accuracyCorrectionsError = loadErrorText(CORRECTIONS_LOAD_WHAT, failure);
      }
      render();
    }

    global.Api.get(ACCURACY_CORRECTIONS_PATH).then(
      function (payload) {
        settle(true, payload, null);
      },
      function (error) {
        settle(false, null, error);
      }
    );
  }

  // The view's load of the four accuracy reads, with the list load.
  function load() {
    startRealisedLoad();
    startSignalsLoad();
    startCorrectionsLoad();
  }

  // The sign-out reset: the three reads' sequences move on (a
  // response still in flight is stale), the one-period-ahead page
  // list empties and the module's fields on the view's state are
  // cleared. It does not render.
  function reset() {
    realisedSeq += 1;
    signalsSeq += 1;
    correctionsSeq += 1;
    aheadPageSites = [];
    state.accuracyAhead = null;
    state.accuracyAll = null;
    state.accuracyLoading = false;
    state.accuracyError = null;
    state.accuracySignals = null;
    state.accuracySignalsError = null;
    state.accuracyCorrections = null;
    state.accuracyCorrectionsError = null;
  }

  /* -------------------------------- attach ------------------------------ */

  // Bind the host's names to module variables of the same names,
  // then clear the fields through reset, so they are set before the
  // view's first render.
  function attach(host) {
    state = host.state;
    EM_DASH = host.EM_DASH;
    render = host.render;
    percent = host.percent;
    figure2 = host.figure2;
    quantityText = host.quantityText;
    reset();
  }

  /* -------------------------------- clicks ----------------------------- */

  // A failed line's "Retry": a target inside the summary line's or
  // the detail section's Retry restarts the two accuracy reads,
  // inside the signals line's Retry the signals read and inside the
  // corrections line's Retry the corrections read — each followed by
  // a render — and answers true; anything else answers false.
  function click(target) {
    if (!target || !target.closest) {
      return false;
    }
    if (
      target.closest('[data-testid="demand-realised-retry"]') ||
      target.closest('[data-testid="demand-realised-detail-retry"]')
    ) {
      startRealisedLoad();
      render();
      return true;
    }
    if (target.closest('[data-testid="demand-realised-signals-retry"]')) {
      startSignalsLoad();
      render();
      return true;
    }
    if (target.closest('[data-testid="demand-realised-corrections-retry"]')) {
      startCorrectionsLoad();
      render();
      return true;
    }
    return false;
  }

  // The view finds the module on window.DemandRealised. Any object
  // already registered there is kept — its other properties stay —
  // and the seven functions register on it.
  global.DemandRealised =
    global.DemandRealised && typeof global.DemandRealised === 'object'
      ? global.DemandRealised
      : {};
  global.DemandRealised.attach = attach;
  global.DemandRealised.load = load;
  global.DemandRealised.summaryHtml = summaryHtml;
  global.DemandRealised.cellText = cellText;
  global.DemandRealised.detailHtml = detailHtml;
  global.DemandRealised.reset = reset;
  global.DemandRealised.click = click;
})(window);
