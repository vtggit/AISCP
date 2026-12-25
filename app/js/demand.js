// AIERP planner screen — the Demand view (#/demand).
//
// #/demand is the forecast review screen: one row per item-site the
// backend forecasts (GET /api/forecast?limit=1000) and, for the chosen
// row, the full picture (GET /api/forecast/by-key, asked with
// include_correction=true so the answer may carry the item-site's
// proposed correction): the history buckets and the 12-bucket
// forecast as one chart, the method with its
// parameters and its arithmetic, and the one-bucket-ahead backtest
// score beside the baseline's.
//
//   * a filter chip bar above the list — "All" (the default) and one
//     chip per demand class present in the rows, each with its count
//     and aria-pressed; choosing one narrows the list without a
//     request;
//   * a list pane (left): a sticky column header (item, site, demand pattern,
//     method, the 12-bucket forecast total, the backtest error as a
//     percentage — an em dash when there is no backtest) above the
//     rows, which scroll under it; between 901 and 1365 px the
//     Method column is hidden, head and cells — the detail pane
//     names the method of the chosen row; the list read is limited to
//     1,000 entries, so when the answer arrives as an array of
//     exactly 1,000 the pane says so — above the rows and the
//     column header, one line
//     [data-testid="demand-list-cut"] reading "Showing the first
//     1,000 item-sites. There may be more." — a shorter answer,
//     the loading skeleton, an error and the empty note show no
//     line, and the line describes what was loaded, so a pressed
//     demand-class chip never changes it — at 900px and below, where
//     the panes stack, the shell scrolls vertically instead of the
//     panes filling it: the root and the split take flex: none, the list
//     keeps a fixed height (clamp(240px, 50vh, 520px)) whose body
//     scrolls within it, and the detail shows at its full height
//     below the list without scrolling of its own, which the shell
//     scrolls to; the header does
//     not pin: the list's port is too short for a pinned header to
//     ever clear a row, so the header stays in flow and scrolls with
//     the rows; each row is a
//     [data-testid="demand-row"] button with data-item and data-site;
//     the chosen row is tinted and carries aria-current="true"; the
//     first row is chosen when the view opens, and when a filter chip
//     hides the chosen row the first row still listed becomes the
//     chosen one — the tint, the aria-current and the detail pane all
//     move to it; choosing a row never moves the list: the scroll
//     position of the scrolling region and the keyboard focus on the
//     chosen row survive the re-renders its detail load causes, and a
//     pressed filter chip shows its narrowed list from the top with
//     the focus staying on the chip; a row whose overridden_buckets
//     is above 0 shows a small marker
//     ([data-testid="demand-row-overridden"], the accessible text
//     "Has overrides") beside its item code; a row with none has no
//     marker; after a save or a withdrawal the marker follows the
//     reloaded detail, also once another row is chosen — the detail
//     answer's count of overridden buckets is written back into the
//     row, and the list is not read again;
//     an address naming an item-site (#/demand?item=…&site=…)
//     chooses that row in place of the first when the list arrives,
//     or when the view is opened with the list already there,
//     centres it in the list, and gives way to "All" when a chip
//     hides it; when the list does not hold it, the line above the
//     list says so and the choice stays as it is;
//   * a detail pane (right, --detail-width): the item-site heading,
//     its demand class and as-of date, an SVG chart
//     (svg[data-testid="demand-chart"]) with one rect per history
//     bucket and one per forecast bucket, in date order with the
//     history first, the two series in different token colours and a
//     <title> on each bar giving its date range and quantity; a
//     forecast bucket with overridden days is a third series —
//     data-series="override" in the --color-override token colour,
//     drawn at its effective quantity, its <title> giving the
//     statistical and the effective quantity, and the legend naming
//     the third series while such a bar is shown;
//     the chart's axes: a unit axis, with a label at each multiple
//     of a 1, 2 or 5 step of a power of ten, from zero up to the
//     axis top that holds the largest bar, in a gutter sized to the
//     longest label, with a dotted gridline at each level above zero and
//     the word "Units" at the top; and a date axis below the bars,
//     with the first bucket's start at the plot's left and the last
//     bucket's end at its right, each with a tick, and, when both
//     history and forecast are shown, a dashed divider where the
//     last history slot meets the first forecast slot, with the
//     first forecast bucket's start centred under it when the
//     divider stands at least 100 units from both ends of the plot;
//     "Forecast periods" — a table
//     ([data-testid="demand-periods"]) with one row per forecast
//     bucket ([data-testid="demand-period"], carrying
//     data-period-start): the period's dates, the statistical
//     quantity, always shown, and the effective quantity beside it —
//     an em dash for a bucket no override covers, the effective
//     quantity with "Overridden" when the override covers the whole
//     period, "N of M days overridden" for a partly covered one;
//     "Proposed correction" ([data-testid="demand-correction"],
//     headed <h3>Proposed correction</h3>) sits directly after
//     "Forecast periods" and before "Current overrides" while the
//     shown detail answer carries its own correction key — the
//     by-key answer's, never a list row's — and it sends no
//     request of its own: the answer's reason line
//     ([data-testid="demand-correction-reason"]) and a table
//     ([data-testid="demand-correction-periods"]) with the head
//     cells "Period", "Forecast" and "Proposed", one row per
//     proposed period in the answer's order ([data-testid=
//     "demand-correction-period"], carrying data-period-start),
//     the period's dates with the en dash between spaces, then
//     the statistical and the proposed quantity through the
//     quantity formatter. A usable correction is an object — not
//     null, not an array — whose reason is a non-empty string and
//     whose periods is a non-empty array of objects whose
//     period_start and period_end are YYYY-MM-DD strings and whose
//     quantity and proposed_quantity are finite numbers; a null or
//     unusable value of the key shows the single line "No
//     correction proposed." ([data-testid="demand-correction-none"])
//     instead, and an answer without the key at all (an older
//     server) shows no section, the pane reading exactly as today.
//     It prefills nothing — the override form still starts at the
//     period's effective or statistical quantity, never the
//     proposed one — and after a save or a withdrawal the reloaded
//     detail's correction is what the section shows;
//     "Current overrides" ([data-testid="demand-overrides"]) is the
//     overrides panel's section (app/js/demand-overrides.js, see
//     "Panels" below), whose header describes the section and the
//     admin's forms. The view asks GET /api/auth/me once per view
//     load, through app/js/api.js, and only a user whose roles
//     include "admin" sees the panel's controls [rule: OVR-10]: the
//     "Action" column in "Forecast periods" with each row's
//     "Override" button, the form under its row, and the "Withdraw"
//     form of each listed override. A failed answer leaves the view
//     read-only; after a save or a withdrawal the chosen list row's
//     "Has overrides" marker follows the reloaded detail, and the
//     focus goes back to the button that opened the form, or to the
//     periods table when that button is gone. The list is not loaded
//     again and keeps its scroll position.
//     "How this forecast was made" — the method, its parameters, the
//     number of history buckets used and the arithmetic string
//     ([data-testid="demand-arithmetic"]), which starts with the
//     method's words, not its code; and "Backtest" — the
//     method's mean absolute error beside the baseline's, the error
//     and the bias as percentages. When the backtest is null the
//     section reads "Not enough history to backtest. Fewer than 12
//     buckets, so the forecast is the average."; and "Realised, one
//     period ahead" — the realised accuracy module's section
//     (app/js/demand-realised.js; see "Realised accuracy" below).
//   * the realised accuracy lines above the list and the detail panes
//     — the summary line ([data-testid="demand-realised"]), the
//     demand signals line and the proposed corrections line — from
//     the realised accuracy module (app/js/demand-realised.js; see
//     "Realised accuracy" below).
//
// The "Current overrides" section, with the admin's override and
// withdrawal forms, is a panel: a module of its own,
// app/js/demand-overrides.js (loaded before this view), registered on
// window.DemandPanels under the name "overrides"; that module's
// header describes the section and the forms.
//
// The "Demand signals" section of the detail pane is a panel: a
// module of its own, app/js/demand-signals.js (loaded before this
// view), registered on window.DemandPanels under the name "signals";
// that module's header describes the section.
//
// The "Reorder point from past demand" section of the detail pane is
// a panel: a module of its own, app/js/demand-empirical.js (loaded
// before this view), registered on window.DemandPanels under the
// name "empirical"; that module's header describes the section.
//
// Panels: a panel is a section of the detail pane in a module of its
// own. It registers itself on window.DemandPanels under its name, as
// an object with six functions: attach(host); render(detail), which
// takes the detail the pane renders and returns the section's HTML;
// reset() and closeForms(); click(target) and input(target), each
// answering true when the event was the section's — and may also
// have a seventh, load(item, site), which starts the section's read
// for the chosen item-site, and two optional functions for each row
// of "Forecast periods": periodAction(bucket), whose HTML goes in
// the row's "Action" cell, and periodForm(bucket), whose HTML
// follows the row. The view lists its panels by name — PANEL_NAMES,
// today ['overrides', 'signals', 'empirical'] — and finds the
// registered ones in that order; a panel whose script did not load is
// left out, and the rest of the view works without it. At boot, once
// the view has found #demand-root and added its listeners, the view
// attaches each registered panel with one host object: the view's
// state, rootEl, EM_DASH, QUANTITY_PATTERN, render, startDetailLoad
// and stillOn, the view's sameCode, quantityText, isBucket,
// overrideDays and closeOpenForms, plus the two functions of the
// write sequence the panels share with the view's own forms —
// nextWriteSeq() bumps writeSeq and returns it, writeSeqNow() returns
// it. The view calls the panels where it called the section:
// renderDetailBody puts each panel's section at that section's own
// place, by name, through panelHtml(name, detail) — the
// render(detail) of the panel registered on window.DemandPanels under
// that name, an empty string when there is none:
// panelHtml('overrides', detail) after "Proposed correction", where
// "Current overrides" used to render, panelHtml('signals', detail)
// after it, where the "Demand signals" section used to render, and
// panelHtml('empirical', detail) last, where the "Reorder point from
// past demand" section used to render; startDetailLoad calls
// loadPanels(item, site), which calls the load of each panel that
// panels() finds and that has one; selectRow, both branches of
// setFilter, the list load's branch with no rows and reset() call
// each panel's reset(), and the panel's reset() clears its own state
// fields — the view no longer clears the section's fields itself;
// closeOpenForms() calls each panel's closeForms() and then bumps
// writeSeq; for an admin [rule: OVR-10], renderPeriods adds the
// "Action" column while a registered panel has a
// periodAction(bucket) — periodPanels() returns the registered
// panels that have one, in the panel order, and none when
// state.admin is not true — and puts each such panel's
// periodAction(bucket) in the row's "Action" cell and its
// periodForm(bucket), when it has one, after the row; the root's
// click handler gives each target to the panels' click after its
// filter chips and before its row branch, and its input handler gives
// each target to the panels' input, and both stop when one answers
// true.
//
// Realised accuracy: the three accuracy lines above the list and the
// detail panes, the list's "Realised error" column and the detail
// pane's "Realised, one period ahead" section, with their four
// accuracy reads, live in a module of their own,
// app/js/demand-realised.js (loaded before this view), registered on
// window.DemandRealised; that module's header describes the lines
// and the section. Its seven functions, and the view function that
// calls each: attach(host), called by attachRealised() at boot,
// right after attachPanels(), with one host object — the view's
// state, EM_DASH, render, percent, figure2 and quantityText; load(),
// called by loadRealised() from startLoad, with the list load;
// summaryHtml(), called by realisedSummaryHtml() from renderMain,
// between the filter chips and the split, where the summary
// paragraph and the two lines stood; cellText(item, site), called by
// realisedCellText(item, site) from rowHtml for the "Realised
// error" cell's text, which the view still escapes; detailHtml(item,
// site), called by realisedDetailHtml(item, site) from
// renderDetailBody, right after renderBacktest(detail.backtest),
// where the section stood; click(target), offered by
// realisedClick(target) from onRootClick, right after the panels'
// loop and before the row branch — a failed line's "Retry" button
// restarts that line's read and answers true; and reset(), called by
// resetRealised() from reset(), the sign-out reset. When the module's
// script did not load, the three lines and the section are absent,
// each "Realised error" cell reads an em dash, and no accuracy read
// goes out; the rest of the view works.
//
// A forecast period whose signal quantity is above 0 shows its
// effective quantity in the periods table and a "+N from signals"
// note in its coverage; a period with no signal reads exactly as
// before.
//
// Every call goes through app/js/api.js. Every string from the API is
// HTML-escaped before it reaches the page; numbers use thousands
// separators. While the list loads, skeleton rows show; with no rows a
// centred empty state does. A failed list read shows the .d-error box
// with the line Shared.loadErrorText writes for it — "Couldn't load
// the forecasts:" and the failure's message when it carries one — and
// a "Retry" button that loads the list again; a failed detail read,
// and a detail answer the view cannot use, show the .d-detail-error
// box with the line for "the forecast detail" and a "Retry" that
// reads the detail again.
//
// At 1440x900 neither the document nor the view scrolls: the list pane
// and the detail pane scroll on their own. At 900px and below the
// shell scrolls, the list body scrolls within its fixed-height list,
// and the page never scrolls sideways.
// The detail pane's scroll position is kept across every rebuild that
// shows the same item-site's detail before and after it — an opened
// or closed form, a panel's answer, a pressed chip, the reloaded
// detail after a save (the skeleton shown meanwhile does not count) —
// and a newly chosen item-site opens at its top.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/forecast?limit=1000';
  // Shared.loadErrorText writes the lines from these two "what" parts:
  // "Couldn't load " + what, the failure's message when it carries
  // one, and a full stop.
  var FORECASTS_LOAD_WHAT = 'the forecasts';
  var DETAIL_LOAD_WHAT = 'the forecast detail';
  var EM_DASH = '\u2014';
  var NOT_ENOUGH_HISTORY =
    'Not enough history to backtest. Fewer than 12 buckets, so the forecast is the average.';
  // A hostile payload must not build an unbounded chart; the API bounds
  // both bucket lists, so this cap is belt and braces.
  var CHART_MAX_BARS = 400;

  var state = {
    loading: false,
    ready: false,
    error: null,
    rows: [], // the rows from GET /api/forecast, in API order
    listFull: false, // the list answer was an array of exactly 1,000 entries — the read's limit
    filter: 'all', // 'all' or one demand class value
    selected: null, // { item, site }
    detail: null, // the by-key response for the chosen row
    detailFor: null, // { item, site } the detail pane shows
    detailLoading: false,
    detailError: null,
    scrollToTop: false, // the next render shows the list from its top
    asked: null, // { item, site } from the address, or null
    centerAsked: false, // the next render centres the chosen asked row
    admin: null, // [rule: OVR-10] null while the view's /me is in flight
    pendingFocus: null, // where the focus returns once the reloaded detail shows
  };
  var listSeq = 0;
  var detailSeq = 0;
  var meSeq = 0; // the view's /me answer after a newer view load is ignored
  var writeSeq = 0; // a save/withdrawal answer after a newer write or a
  // new choice is stale and changes nothing on screen
  // The detail pane's last remembered position — the item-site key
  // and its scrollTop — and the key of the item-site whose detail
  // the pane draws now: the position is restored across a rebuild
  // only while both name the same item-site.
  var detailScroll = null;
  var detailDrawnKey = null;
  var rootEl = null;
  // The detail pane's panels, by name, in the order the view lists
  // them.
  var PANEL_NAMES = ['overrides', 'signals', 'empirical'];


  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var methodLabel = window.Shared.methodLabel;

  var isNumber = window.Shared.isFiniteNumber;


  // Item-site codes and demand classes may arrive from the API as
  // numbers, but the same values travel through the page as DOM
  // attribute strings. Compare them through their text form so a
  // numeric 42 and the attribute "42" are the same code; null is never
  // a code.
  function sameCode(left, right) {
    if (left == null || right == null) {
      return false;
    }
    return String(left) === String(right);
  }

  // Whole units with thousands separators (10460.7 -> "10,461");
  // null/undefined renders as an em dash.
  var units = window.Shared.wholeNumber;

  // The single boundary every quantity the view displays passes
  // through: thousands separators, at most 2 decimal places, trailing
  // zeros dropped (957296.582121957 -> "957,296.58",
  // 82468.22544865588 -> "82,468.23", 472 -> "472", 0.06 -> "0.06").
  // null/undefined renders as an em dash. Values that the view only
  // carries, not displays — the override form's starting value and
  // the quantity the save request sends — never pass through it.
  var QUANTITY_FORMATTER = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  });

  function quantityText(value) {
    if (!isNumber(value)) {
      return EM_DASH;
    }
    return QUANTITY_FORMATTER.format(value);
  }

  // Two-decimal figures with thousands separators (MAE values).
  function figure2(value) {
    if (!isNumber(value)) {
      return EM_DASH;
    }
    return value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  // A fraction as a rounded percentage: 0.25 -> "25%".
  function percent(value) {
    if (!isNumber(value)) {
      return EM_DASH;
    }
    return Math.round(value * 100).toLocaleString('en-US') + '%';
  }







  // "smooth" -> "Smooth" (the chips and the row's demand pattern column).
  function classLabel(value) {
    var text = value == null ? '' : String(value);
    if (!text) {
      return EM_DASH;
    }
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* ---------------------- admin overrides [rule: OVR-10] -------------- */

  // How many of the detail's forecast buckets carry at least one
  // overridden day: the buckets in asRows(detail.forecast) for which
  // isBucket holds and overrideDays is above 0.
  function overriddenBucketCount(detail) {
    var count = 0;
    var buckets = asRows(detail && detail.forecast);
    for (var i = 0; i < buckets.length; i++) {
      if (isBucket(buckets[i]) && overrideDays(buckets[i]) > 0) {
        count += 1;
      }
    }
    return count;
  }

  // Whether the reloaded detail carries any overridden forecast
  // bucket — the chosen row's "Has overrides" marker follows this,
  // because the list itself is not loaded again after a save or a
  // withdrawal.
  function detailHasOverrides(detail) {
    return overriddenBucketCount(detail) > 0;
  }

  // The detail answer's count of overridden forecast buckets written
  // back into the item-site's row in state.rows — the row whose
  // item_code and site_code match through sameCode — so the row's
  // marker keeps reading the detail's count once another row is
  // chosen; no other row changes.
  function followOverriddenCount(item, site, detail) {
    for (var i = 0; i < state.rows.length; i++) {
      if (
        sameCode(state.rows[i].item_code, item) &&
        sameCode(state.rows[i].site_code, site)
      ) {
        state.rows[i].overridden_buckets = overriddenBucketCount(detail);
        return;
      }
    }
  }

  // The quantity the override form opens with: the period's effective
  // quantity when an override covers it, its statistical quantity when
  // nothing is overridden, '' when neither is a number.
  // The quantity pattern the host hands to its panels: a decimal
  // number of 0 or more, and nothing else — empty, blank, negative,
  // non-numeric, exponential junk or control characters all refuse
  // [rule: OVR-6]; zero is allowed [rule: OVR-6]. Each panel refuses
  // what it must on top of it.
  var QUANTITY_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

  function asRows(value) {
    return Array.isArray(value) ? value : [];
  }

  // One row per item-site; non-object entries are dropped.
  function asForecastRows(value) {
    var rows = asRows(value);
    return rows.filter(function (row) {
      return !!row && typeof row === 'object' && row.item_code != null && row.site_code != null;
    });
  }

  function visibleRows() {
    if (state.filter === 'all') {
      return state.rows;
    }
    return state.rows.filter(function (row) {
      return sameCode(row.demand_class, state.filter);
    });
  }

  // One entry per demand class present in the rows, in first-seen
  // order. seen is null-prototype: a demand class that is an
  // inherited property name ("constructor", "toString", "__proto__")
  // still gets its chip, and its count is never written onto the
  // shared global it would otherwise inherit.
  function classCounts() {
    var counts = [];
    var seen = Object.create(null);
    for (var i = 0; i < state.rows.length; i++) {
      var key = state.rows[i].demand_class == null ? '' : String(state.rows[i].demand_class);
      if (!key) {
        continue;
      }
      if (!seen[key]) {
        seen[key] = { value: key, count: 0 };
        counts.push(seen[key]);
      }
      seen[key].count += 1;
    }
    return counts;
  }

  function selectedRow() {
    if (!state.selected) {
      return null;
    }
    for (var i = 0; i < state.rows.length; i++) {
      if (
        sameCode(state.rows[i].item_code, state.selected.item) &&
        sameCode(state.rows[i].site_code, state.selected.site)
      ) {
        return state.rows[i];
      }
    }
    return null;
  }

  // The loaded row for the address's item-site, or null when the
  // list does not hold it.
  function askedRow() {
    if (!state.asked) {
      return null;
    }
    for (var i = 0; i < state.rows.length; i++) {
      if (
        sameCode(state.rows[i].item_code, state.asked.item) &&
        sameCode(state.rows[i].site_code, state.asked.site)
      ) {
        return state.rows[i];
      }
    }
    return null;
  }

  function isBucket(bucket) {
    return (
      !!bucket &&
      typeof bucket === 'object' &&
      typeof bucket.bucket_start === 'string' &&
      typeof bucket.bucket_end === 'string'
    );
  }

  // The server starts the arithmetic with the method's code ("ses:
  // level starts at ..."); on the screen it starts with the words that
  // name the method everywhere else.
  function arithmeticText(detail) {
    var text = String(detail.arithmetic || '');
    var code = detail.method + ':';
    return text.indexOf(code) === 0
      ? methodLabel(detail.method) + text.slice(code.length - 1)
      : text;
  }

  // "alpha = 0.3, beta = 0.1" from the method's params; an em dash when
  // the method takes none.
  function paramsText(params) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      return EM_DASH;
    }
    var parts = [];
    for (var key in params) {
      if (Object.prototype.hasOwnProperty.call(params, key) && parts.length < 8) {
        var value = params[key];
        var text;
        if (typeof value === 'number' && isFinite(value)) {
          text = value.toLocaleString('en-US', { maximumFractionDigits: 4 });
        } else if (value == null) {
          text = '';
        } else {
          text = String(value);
        }
        parts.push(esc(String(key)) + ' = ' + esc(text));
      }
    }
    return parts.length ? parts.join(', ') : EM_DASH;
  }

  /* ------------------------------ rendering ---------------------------- */

  function demandActive() {
    var active = document.querySelector('.view.is-active');
    return !!active && active.getAttribute('data-view') === 'demand';
  }

  // A re-render rebuilds the whole view, but three things must
  // survive it: the list's scroll position, the detail pane's scroll
  // position — kept only while the rebuild shows the same item-site's
  // detail before and after it — and the keyboard focus. Choosing a
  // row re-renders twice (once on the choice, again when the detail
  // lands or fails), and a pressed chip re-renders too; in none of
  // those moments may the scrolled list jump or the focus leave the
  // control the user is on. The deliberate moves are a chip's
  // narrowed list, which opens from its top, and a newly chosen
  // item-site, whose detail opens at the pane's top.
  function render() {
    if (!rootEl) {
      return;
    }
    var focusKey = captureFocus();
    var oldBody = rootEl.querySelector('.d-list-body');
    var nextScrollTop = state.scrollToTop ? 0 : oldBody ? oldBody.scrollTop : 0;
    state.scrollToTop = false;
    // The detail pane's position, read before the swap: a detached
    // element's scroll reads 0. Nothing is remembered while the pane
    // draws the hint, an error or the skeleton.
    var oldDetail = rootEl.querySelector('.d-detail');
    if (oldDetail && detailDrawnKey !== null) {
      detailScroll = { key: detailDrawnKey, scrollTop: oldDetail.scrollTop };
    }
    if (state.loading) {
      rootEl.innerHTML = renderSkeleton();
    } else if (state.error) {
      rootEl.innerHTML = renderError();
    } else if (!state.rows.length) {
      rootEl.innerHTML = renderEmpty();
    } else {
      rootEl.innerHTML = renderMain();
    }
    var newDetail = rootEl.querySelector('.d-detail');
    detailDrawnKey = newDetail ? detailBodyKey() : null;
    if (
      newDetail &&
      detailDrawnKey !== null &&
      detailScroll &&
      detailScroll.key === detailDrawnKey
    ) {
      newDetail.scrollTop = detailScroll.scrollTop;
    }
    var body = rootEl.querySelector('.d-list-body');
    if (body) {
      body.scrollTop = nextScrollTop;
    }
    if (state.centerAsked && body && state.selected) {
      var rows = body.querySelectorAll('.d-row');
      for (var r = 0; r < rows.length; r++) {
        if (
          sameCode(rows[r].getAttribute('data-item'), state.selected.item) &&
          sameCode(rows[r].getAttribute('data-site'), state.selected.site)
        ) {
          window.Shared.showRow(body, rows[r]);
          state.centerAsked = false;
          break;
        }
      }
    }
    restoreFocus(focusKey);
    restorePendingFocus();
  }

  // The control the user is on, by identity that survives a rebuild:
  // a row keeps its item/site pair, a chip its filter. Null when the
  // focus is on neither (a retry button, the document, ...).
  function captureFocus() {
    var active = document.activeElement;
    if (!active || !rootEl || !rootEl.contains(active) || !active.getAttribute) {
      return null;
    }
    if (active.classList && active.classList.contains('d-row')) {
      return {
        kind: 'row',
        item: active.getAttribute('data-item'),
        site: active.getAttribute('data-site'),
      };
    }
    if (active.classList && active.classList.contains('d-chip')) {
      return { kind: 'chip', filter: active.getAttribute('data-filter') };
    }
    // The admin override and withdrawal controls: a button or a draft
    // field keeps its data-testid across a rebuild, so the focus can
    // follow it. The "Override" and "Withdraw" buttons repeat across
    // the period rows and the stored rows, so the focus follows the
    // one button, not the first of the testid: the key also carries
    // the button's row identity (its own data-period-start or
    // data-override-id).
    var formTestid = active.getAttribute('data-testid');
    if (formTestid && /^(override|withdraw)-/.test(formTestid)) {
      var formKeyAttr =
        formTestid === 'override-open'
          ? 'data-period-start'
          : formTestid === 'override-withdraw'
            ? 'data-override-id'
            : null;
      return {
        kind: 'form',
        testid: formTestid,
        keyAttr: formKeyAttr,
        key: formKeyAttr ? active.getAttribute(formKeyAttr) : null,
      };
    }
    if (formTestid && formTestid.indexOf('demand-signal') === 0) {
      // The add form's controls are unique; the withdrawal controls
      // repeat per signal row, so the key is the row's signal id.
      var signalKeyHost = active.closest('[data-signal-id]');
      return {
        kind: 'signal-form',
        testid: formTestid,
        key: signalKeyHost ? signalKeyHost.getAttribute('data-signal-id') : null,
      };
    }
    return null;
  }

  // After a rebuild, put the focus back where the user had it.
  // preventScroll keeps the restored scroll position intact.
  function restoreFocus(focusKey) {
    if (!focusKey || !rootEl) {
      return;
    }
    var nodes = rootEl.querySelectorAll(focusKey.kind === 'row' ? '.d-row' : '.d-chip');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var matches =
        focusKey.kind === 'row'
          ? node.getAttribute('data-item') === focusKey.item &&
            node.getAttribute('data-site') === focusKey.site
          : node.getAttribute('data-filter') === focusKey.filter;
      if (matches) {
        node.focus({ preventScroll: true });
        return;
      }
    }
    if (focusKey.kind === 'form') {
      var formNodes = rootEl.querySelectorAll('[data-testid]');
      for (var j = 0; j < formNodes.length; j++) {
        var formNode = formNodes[j];
        if (formNode.getAttribute('data-testid') !== focusKey.testid) {
          continue;
        }
        if (focusKey.keyAttr && formNode.getAttribute(focusKey.keyAttr) !== focusKey.key) {
          // A repeated testid: the control the focus was on lived in
          // one row only. The same testid on another row is not that
          // control, and a row that is gone leaves the focus where the
          // rebuild left it.
          continue;
        }
        formNode.focus({ preventScroll: true });
        return;
      }
    }
    if (focusKey.kind === 'signal-form') {
      var signalNodes = rootEl.querySelectorAll('[data-testid]');
      for (var k = 0; k < signalNodes.length; k++) {
        var signalNode = signalNodes[k];
        if (signalNode.getAttribute('data-testid') !== focusKey.testid) {
          continue;
        }
        if (focusKey.key !== null) {
          var signalHost = signalNode.closest('[data-signal-id]');
          if (!signalHost || signalHost.getAttribute('data-signal-id') !== focusKey.key) {
            // A repeated testid: the control the focus was on lived
            // in one row only.
            continue;
          }
        }
        signalNode.focus({ preventScroll: true });
        return;
      }
    }
  }

  // After a save or a withdrawal the detail and the overrides load
  // again; once the reloaded detail is on screen the focus returns to
  // the button that opened the form, or to the periods table when
  // that button is gone (a withdrawn row is not listed any more).
  function restorePendingFocus() {
    var wanted = state.pendingFocus;
    if (!wanted || !rootEl) {
      return;
    }
    if (
      state.detailFor &&
      (!sameCode(state.detailFor.item, wanted.item) || !sameCode(state.detailFor.site, wanted.site))
    ) {
      // The choice moved on in the meantime: the pending focus is
      // stale and is dropped.
      state.pendingFocus = null;
      return;
    }
    if (!state.detail) {
      return; // the reloaded detail is not on screen yet; keep waiting
    }
    if (wanted.kind === 'override-button') {
      var button = findPeriodOverrideButton(wanted.key);
      if (button) {
        button.focus({ preventScroll: true });
        state.pendingFocus = null;
      }
      return;
    }
    var withdrawButton = findWithdrawButton(wanted.key);
    if (withdrawButton) {
      withdrawButton.focus({ preventScroll: true });
      state.pendingFocus = null;
      return;
    }
    // The row's button is gone; wait for the reloaded overrides to
    // settle, then land the focus on the periods table.
    if (!state.overridesLoading) {
      var table = rootEl.querySelector('[data-testid="demand-periods"]');
      if (table) {
        table.focus({ preventScroll: true });
        state.pendingFocus = null;
      }
    }
  }

  // The "Override" button of one period row, by its data-period-start.
  // The rows are walked by attribute, so a hostile date value can
  // never break a selector.
  function findPeriodOverrideButton(period) {
    var rows = rootEl.querySelectorAll('[data-testid="demand-period"]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-period-start') === String(period)) {
        return rows[i].querySelector('[data-testid="override-open"]');
      }
    }
    return null;
  }

  // The "Withdraw" button of one stored row, by its id.
  function findWithdrawButton(id) {
    var rows = rootEl.querySelectorAll('[data-testid="override-row"]');
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-override-id') === String(id)) {
        return rows[i].querySelector('[data-testid="override-withdraw"]');
      }
    }
    return null;
  }

  function renderSkeleton() {
    var rows = '';
    for (var i = 0; i < 6; i++) {
      rows += '<span class="skel skel-d-row" aria-hidden="true"></span>';
    }
    return (
      '<div class="d-split">' +
        '<section class="d-list" aria-label="Forecast rows">' +
          '<div class="d-list-body" aria-hidden="true">' + rows + '</div>' +
        '</section>' +
        '<aside class="d-detail" aria-label="Chosen forecast">' +
          '<div class="d-detail-inner" aria-hidden="true">' +
            '<span class="skel skel-line"></span>' +
            '<span class="skel skel-value"></span>' +
            '<span class="skel skel-figures"></span>' +
          '</div>' +
        '</aside>' +
      '</div>'
    );
  }

  function renderError() {
    return (
      '<div class="d-error" role="alert">' +
        '<p class="d-error-msg">' + esc(state.error) + '</p>' +
        '<button type="button" class="btn btn-secondary" id="demand-retry">Retry</button>' +
      '</div>'
    );
  }

  function renderEmpty() {
    return (
      '<div class="d-split">' +
        '<section class="d-list" aria-label="Forecast rows">' +
          '<div class="d-empty">' +
            '<h2>No forecasts yet</h2>' +
            '<p>Forecasts appear here once item-sites have demand history.</p>' +
          '</div>' +
        '</section>' +
        '<aside class="d-detail" aria-label="Chosen forecast">' +
          '<div class="d-detail-inner"><p class="d-detail-empty">No forecast chosen.</p></div>' +
        '</aside>' +
      '</div>'
    );
  }

  function renderMain() {
    return (
      '<div class="d-chips" role="group" aria-label="Demand pattern filter">' +
        renderChips() +
      '</div>' +
      realisedSummaryHtml() +
      '<div class="d-split">' +
        '<section class="d-list" aria-label="Forecast rows">' +
          askedNoteHtml() +
          renderListCut() +
          '<div class="d-list-body">' + renderHead() + renderRows() + '</div>' +
        '</section>' +
        '<aside class="d-detail" aria-label="Chosen forecast">' +
          renderDetail() +
        '</aside>' +
      '</div>'
    );
  }

  // The line for the address's item-site when the loaded list does
  // not hold it: above the list, and only while the address names
  // one. A list that holds it, or an address without one, shows
  // nothing.
  function askedNoteHtml() {
    if (!state.asked || !state.rows.length || askedRow()) {
      return '';
    }
    return window.Shared.askedNoteHtml(state.asked);
  }

  // The list read is limited to 1,000 entries: when the answer
  // arrived as an array of exactly that many, the list may be cut,
  // and the pane says so — above its rows and its column header,
  // one line. The line describes what was loaded, not what the
  // filter shows: a pressed demand-class chip never changes it, and
  // a shorter answer, the loading skeleton, an error or no rows
  // leave it out.
  function renderListCut() {
    if (!state.listFull) {
      return '';
    }
    return (
      '<p class="dm-list-cut" data-testid="demand-list-cut" role="status">' +
        'Showing the first 1,000 item-sites. There may be more.'
    );
  }

  function renderChips() {
    var chips = [chipHtml('all', 'All', state.rows.length, state.filter === 'all')];
    classCounts().forEach(function (entry) {
      chips.push(
        chipHtml(entry.value, classLabel(entry.value), entry.count, state.filter === entry.value)
      );
    });
    return chips.join('');
  }

  function chipHtml(value, label, count, on) {
    return (
      '<button type="button" class="d-chip' + (on ? ' is-on' : '') + '" ' +
      'aria-pressed="' + (on ? 'true' : 'false') + '" data-filter="' + esc(value) + '">' +
      esc(label) +
      ' <span class="d-chip-count">' + count + '</span>' +
      '</button>'
    );
  }

  function renderHead() {
    return (
      '<div class="d-row-head">' +
        '<span class="d-h-item">Item</span>' +
        '<span class="d-h-site">Site</span>' +
        '<span class="d-h-class">Demand pattern</span>' +
        '<span class="d-h-method">Method</span>' +
        '<span class="d-h-total">12-bucket total</span>' +
        '<span class="d-h-error">Backtest error</span>' +
        '<span class="d-h-realised">Realised error</span>' +
      '</div>'
    );
  }

  function renderRows() {
    return visibleRows().map(rowHtml).join('');
  }

  function rowHtml(row) {
    var selected =
      !!state.selected &&
      sameCode(state.selected.item, row.item_code) &&
      sameCode(state.selected.site, row.site_code);
    var wape =
      row.backtest && typeof row.backtest === 'object' ? percent(row.backtest.wape) : EM_DASH;
    var realised = realisedCellText(row.item_code, row.site_code);
    // The row's marker: its overridden_buckets count from the list is
    // above 0 — the item cell then carries the "Has overrides" marker
    // beside the item code; a row with none has no marker. Each detail
    // answer writes its count of overridden buckets back into its row,
    // so a save's or a withdrawal's marker keeps reading the reloaded
    // detail once the row is no longer the chosen one; the chosen row
    // reads its reloaded detail directly.
    var overridden = isNumber(row.overridden_buckets) && row.overridden_buckets > 0;
    if (
      selected &&
      state.detail &&
      sameCode(state.detail.item_code, row.item_code) &&
      sameCode(state.detail.site_code, row.site_code)
    ) {
      overridden = detailHasOverrides(state.detail);
    }
    return (
      '<button type="button" class="d-row' + (selected ? ' is-selected' : '') + '" ' +
      (selected ? 'aria-current="true" ' : '') +
      'data-testid="demand-row" data-item="' + esc(row.item_code) +
      '" data-site="' + esc(row.site_code) + '">' +
        '<span class="d-item-cell">' +
          '<span class="d-item">' + esc(row.item_code) + '</span>' +
          (overridden
            ? '<span class="d-ovr-badge" role="img" aria-label="Has overrides" ' +
              'data-testid="demand-row-overridden"></span>'
            : '') +
        '</span>' +
        '<span class="d-site">' + esc(row.site_code) + '</span>' +
        '<span class="d-class">' + esc(classLabel(row.demand_class)) + '</span>' +
        '<span class="d-method">' + esc(methodLabel(row.method)) + '</span>' +
        '<span class="d-total">' + esc(quantityText(row.total_forecast)) + '</span>' +
        '<span class="d-bt-error">' + esc(wape) + '</span>' +
        '<span class="d-realised">' + esc(realised) + '</span>' +
      '</button>'
    );
  }

  // The key of the item-site whose detail body the pane draws now —
  // the same choice renderDetail makes: a selected row, no detail
  // error and a detail answer. Null while the pane draws the hint,
  // an error or the skeleton.
  function detailBodyKey() {
    var row = selectedRow();
    if (!row || state.detailError || !state.detail) {
      return null;
    }
    return JSON.stringify([String(row.item_code), String(row.site_code)]);
  }

  function renderDetail() {
    var row = selectedRow();
    if (!row) {
      return (
        '<div class="d-detail-inner">' +
        '<p class="d-detail-empty">Pick a row to see how its forecast was made.</p>' +
        '</div>'
      );
    }
    if (state.detailError) {
      return (
        '<div class="d-detail-inner">' +
          '<div class="d-detail-error" role="alert">' +
            '<p class="d-detail-error-msg">' + esc(state.detailError) + '</p>' +
            '<button type="button" class="btn btn-secondary" id="demand-detail-retry">Retry</button>' +
          '</div>' +
        '</div>'
      );
    }
    if (!state.detail) {
      return (
        '<div class="d-detail-inner" aria-hidden="true">' +
          '<span class="skel skel-line"></span>' +
          '<span class="skel skel-value"></span>' +
          '<span class="skel skel-figures"></span>' +
        '</div>'
      );
    }
    return renderDetailBody(state.detail);
  }

  // The bucket's overridden days, 0 when absent, non-numeric or
  // negative — the API sends an integer from 0 to the bucket's length.
  function overrideDays(bucket) {
    var days = bucket && bucket.override_days;
    if (!isNumber(days)) {
      return 0;
    }
    return Math.max(0, Math.floor(days));
  }

  // The bucket's signal quantity, 0 when absent, non-numeric or
  // negative (issue #965): a period above 0 shows its effective
  // quantity and the "+N from signals" coverage note.
  function signalQuantity(bucket) {
    var qty = bucket && bucket.signal_quantity;
    if (!isNumber(qty)) {
      return 0;
    }
    return Math.max(0, qty);
  }

  // The bucket's length in days from its dates; null when they do not
  // parse (a hostile payload).
  function periodDays(bucket) {
    var start = Date.parse(String(bucket.bucket_start));
    var end = Date.parse(String(bucket.bucket_end));
    if (isNaN(start) || isNaN(end) || end < start) {
      return null;
    }
    return Math.round((end - start) / 86400000) + 1;
  }

  // The period row's coverage note: an em dash for a bucket no
  // override covers, "Overridden" for one covered for all of its
  // days, "N of M days overridden" for a partly covered one.
  function coverageText(bucket) {
    var days = overrideDays(bucket);
    if (!days) {
      return EM_DASH;
    }
    var length = periodDays(bucket);
    if (isNumber(length) && length > 0 && days >= length) {
      return 'Overridden';
    }
    if (isNumber(length) && length > 0) {
      return days + ' of ' + length + ' days overridden';
    }
    return days + ' days overridden';
  }

  // The period cell of the two period tables — the forecast
  // periods' and the proposed correction's: each date stands in its
  // own span that never breaks, the dash at the end of the first,
  // so a wrap lands after the dash and a date is never split; the
  // dates go in as text.
  function periodDatesHtml(start, end) {
    return (
      '<span class="d-p-date">' + esc(String(start)) + ' \u2013</span> ' +
      '<span class="d-p-date">' + esc(String(end)) + '</span>'
    );
  }

  // The "Forecast periods" section: one row per forecast bucket with
  // the period's dates, the statistical quantity — always shown — and
  // the effective quantity beside it.
  function renderPeriods(detail) {
    var buckets = asRows(detail.forecast).filter(isBucket);
    var periodPanelsFound = periodPanels();
    var rows = '';
    for (var i = 0; i < buckets.length && i < CHART_MAX_BARS; i++) {
      var bucket = buckets[i];
      var days = overrideDays(bucket);
      // A signal-covered period shows its effective quantity even
      // with no override day, and its coverage note gains the
      // "+N from signals" tag; a period with no signal reads exactly
      // as it does without signals.
      var signal = signalQuantity(bucket);
      rows +=
        '<tr class="d-period" data-testid="demand-period" data-period-start="' +
        esc(String(bucket.bucket_start)) +
        '">' +
          '<td class="d-p-dates">' +
            periodDatesHtml(bucket.bucket_start, bucket.bucket_end) +
          '</td>' +
          '<td class="d-p-stat">' + esc(quantityText(bucket.quantity)) + '</td>' +
          '<td class="d-p-eff">' +
            esc(days > 0 || signal > 0 ? quantityText(bucket.effective_quantity) : EM_DASH) +
          '</td>' +
          '<td class="d-p-cov">' +
            esc(coverageText(bucket)) +
            (signal > 0
              ? ' <span class="d-p-signal" data-testid="demand-period-signal">' +
                '+' + units(signal) + ' from signals</span>'
              : '') +
          '</td>' +
          (periodPanelsFound.length
            ? '<td class="d-p-act">' + periodPanelsHtml(periodPanelsFound, 'periodAction', bucket) + '</td>'
            : '') +
        '</tr>';
      if (periodPanelsFound.length) {
        rows += periodPanelsHtml(periodPanelsFound, 'periodForm', bucket);
      }
    }
    return (
      '<section class="d-section" aria-label="Forecast periods">' +
        '<h3>Forecast periods</h3>' +
        // tabindex="-1": the focus lands here after a withdrawal when
        // the withdrawn row's button is gone.
        '<table class="d-periods" data-testid="demand-periods" tabindex="-1">' +
          '<thead><tr>' +
            '<th scope="col">Period</th>' +
            '<th scope="col">Statistical</th>' +
            '<th scope="col">Effective</th>' +
            '<th scope="col">Coverage</th>' +
            (periodPanelsFound.length ? '<th scope="col" class="d-h-act">Action</th>' : '') +
          '</tr></thead>' +
          '<tbody>' +
            rows +
          '</tbody>' +
        '</table>' +
      '</section>'
    );
  }

  // A YYYY-MM-DD date string, and nothing else (issue #1359).
  var CORRECTION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

  // The shown answer's proposed correction, or null for a value
  // that is not usable: an object — not null, not an array —
  // whose reason is a non-empty string and whose periods is a
  // non-empty array of objects whose period_start and period_end
  // are YYYY-MM-DD strings and whose quantity and
  // proposed_quantity are finite numbers (issue #1359). Any
  // other value of the correction key counts as null.
  function usableCorrection(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    if (typeof value.reason !== 'string' || value.reason === '') {
      return null;
    }
    var periods = value.periods;
    if (!Array.isArray(periods) || periods.length === 0) {
      return null;
    }
    for (var i = 0; i < periods.length; i++) {
      var entry = periods[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return null;
      }
      if (
        typeof entry.period_start !== 'string' ||
        !CORRECTION_DATE_PATTERN.test(entry.period_start) ||
        typeof entry.period_end !== 'string' ||
        !CORRECTION_DATE_PATTERN.test(entry.period_end)
      ) {
        return null;
      }
      if (!isNumber(entry.quantity) || !isNumber(entry.proposed_quantity)) {
        return null;
      }
    }
    return value;
  }

  // The "Proposed correction" section (issue #1359), directly
  // after "Forecast periods" and before "Current overrides":
  // it reads the shown detail answer's correction — never a list
  // row's — and sends no request of its own. An answer without
  // the correction key (an older server) renders no section at
  // all; a null or unusable correction renders the single "No
  // correction proposed." line. Every value from the answer
  // passes through the escape, so the reason, the dates and the
  // figures reach the page as text, never as markup.
  function renderCorrection(detail) {
    if (
      !detail ||
      typeof detail !== 'object' ||
      Array.isArray(detail) ||
      !Object.prototype.hasOwnProperty.call(detail, 'correction')
    ) {
      return '';
    }
    var correction = usableCorrection(detail.correction);
    var parts = [
      '<section class="d-section d-correction" data-testid="demand-correction" ' +
        'aria-label="Proposed correction">',
      '<h3>Proposed correction</h3>',
    ];
    if (!correction) {
      parts.push(
        '<p class="d-correction-none" data-testid="demand-correction-none">' +
          'No correction proposed.' +
        '</p>'
      );
      parts.push('</section>');
      return parts.join('');
    }
    parts.push(
      '<p class="d-correction-reason" data-testid="demand-correction-reason">' +
        esc(correction.reason) +
      '</p>'
    );
    var rows = '';
    for (var i = 0; i < correction.periods.length; i++) {
      var entry = correction.periods[i];
      rows +=
        '<tr data-testid="demand-correction-period" data-period-start="' +
        esc(entry.period_start) +
        '">' +
          '<td class="d-p-dates">' +
            periodDatesHtml(entry.period_start, entry.period_end) +
          '</td>' +
          '<td class="d-p-stat">' + esc(quantityText(entry.quantity)) + '</td>' +
          '<td class="d-p-eff">' + esc(quantityText(entry.proposed_quantity)) + '</td>' +
        '</tr>';
    }
    parts.push(
      '<table class="d-periods" data-testid="demand-correction-periods">' +
        '<thead><tr>' +
          '<th scope="col">Period</th>' +
          '<th scope="col">Forecast</th>' +
          '<th scope="col">Proposed</th>' +
        '</tr></thead>' +
        '<tbody>' +
          rows +
        '</tbody>' +
      '</table>'
    );
    parts.push('</section>');
    return parts.join('');
  }


  function renderDetailBody(detail) {
    // The legend names the third series while a forecast bucket with
    // overridden days draws its override bar.
    var hasOverrideBar = asRows(detail.forecast).some(function (bucket) {
      return isBucket(bucket) && overrideDays(bucket) > 0;
    });
    return (
      '<div class="d-detail-inner">' +
        '<header class="d-detail-head">' +
          '<h2 class="d-detail-title">' + esc(detail.item_code) + ' \u00b7 ' + esc(detail.site_code) + '</h2>' +
          '<p class="d-detail-sub">' +
            esc(classLabel(detail.demand_class)) + ' \u00b7 as of ' + esc(detail.as_of) +
          '</p>' +
        '</header>' +
        '<figure class="d-chart" aria-label="History and forecast buckets">' +
          renderChart(detail) +
          '<figcaption class="d-chart-legend">' +
            '<span class="d-legend d-legend-history">History</span>' +
            '<span class="d-legend d-legend-forecast">Forecast</span>' +
            (hasOverrideBar ? '<span class="d-legend d-legend-override">Override</span>' : '') +
          '</figcaption>' +
        '</figure>' +
        renderPeriods(detail) +
        renderCorrection(detail) +
        panelHtml('overrides', detail) +
        panelHtml('signals', detail) +
        '<section class="d-section" aria-label="How this forecast was made">' +
          '<h3>How this forecast was made</h3>' +
          '<dl class="d-facts">' +
            '<div class="d-fact"><dt>Method</dt><dd>' + esc(methodLabel(detail.method)) + '</dd></div>' +
            '<div class="d-fact"><dt>Parameters</dt><dd>' + paramsText(detail.params) + '</dd></div>' +
            '<div class="d-fact"><dt>History buckets used</dt><dd>' + esc(units(detail.history_buckets)) + '</dd></div>' +
          '</dl>' +
          '<pre class="d-arithmetic" data-testid="demand-arithmetic">' + esc(arithmeticText(detail)) + '</pre>' +
        '</section>' +
        renderBacktest(detail.backtest) +
        realisedDetailHtml(detail.item_code, detail.site_code) +
        panelHtml('empirical', detail) +
      '</div>'
    );
  }

  // One rect per history bucket, then one per forecast bucket, in date
  // order (the API sends both lists oldest bucket first).
  function renderChart(detail) {
    var history = asRows(detail.history).filter(isBucket);
    var forecast = asRows(detail.forecast).filter(isBucket);
    while (history.length + forecast.length > CHART_MAX_BARS) {
      if (history.length) {
        history.pop();
      } else {
        forecast.pop();
      }
    }
    var all = history.concat(forecast);
    // The value each bar draws at: its quantity as-is, the effective
    // quantity for a forecast bucket with overridden days.
    var values = all.map(function (bucket, index) {
      var series =
        index < history.length ? 'history' : overrideDays(bucket) > 0 ? 'override' : 'forecast';
      return series === 'override' && isNumber(bucket.effective_quantity)
        ? bucket.effective_quantity
        : isNumber(bucket.quantity)
          ? bucket.quantity
          : 0;
    });
    var largest = 0;
    for (var i = 0; i < values.length; i++) {
      if (values[i] > largest) {
        largest = values[i];
      }
    }
    if (!(largest > 0)) {
      largest = 1;
    }
    // The unit axis step: the smallest of 1, 2 or 5 times a power of
    // ten that reaches a quarter of the largest value, never below
    // the smallest quantity the screen shows, 0.01.
    var quarter = largest / 4;
    var exponent = Math.floor(Math.log10(quarter));
    var step = null;
    for (var exp = exponent - 1; exp <= exponent + 2 && step === null; exp++) {
      var base = Math.pow(10, exp);
      var multipliers = [1, 2, 5];
      for (var mi = 0; mi < multipliers.length; mi++) {
        var candidate = multipliers[mi] * base;
        if (candidate >= quarter * (1 - 1e-12)) {
          step = candidate;
          break;
        }
      }
    }
    if (step === null) {
      step = Math.pow(10, exponent + 1);
    }
    if (step < 0.01) {
      step = 0.01;
    }
    // The axis top: the step times the smallest whole number of
    // steps at or above the largest value, a difference below a
    // millionth of a step counting as none.
    var steps = Math.ceil(largest / step - 0.000001);
    if (steps < 1) {
      steps = 1;
    }
    var axisTop = steps * step;
    var labelValues = [];
    var labelTexts = [];
    var longestLabel = 0;
    for (var li = 0; li <= steps; li++) {
      var labelValue = li * step;
      labelValues.push(labelValue);
      var labelText = quantityText(labelValue);
      labelTexts.push(labelText);
      if (labelText.length > longestLabel) {
        longestLabel = labelText.length;
      }
    }
    var gutter = 8 + 7 * longestLabel;
    var plotWidth = 440;
    var height = 176;
    var plotTop = 24;
    var plotBottom = 150;
    var width = gutter + plotWidth;
    var slot = all.length ? plotWidth / all.length : 0;
    var barWidth = all.length ? Math.min(slot * 0.7, 24) : 0;
    var coord = function (value) {
      return value.toFixed(1);
    };
    var levelY = function (value) {
      return plotBottom - (value / axisTop) * (plotBottom - plotTop);
    };
    // A dotted gridline at every level above zero, across the plot.
    var gridlines = [];
    for (var gi = 1; gi <= steps; gi++) {
      var gridY = levelY(labelValues[gi]);
      gridlines.push(
        '<line class="d-chart-grid" x1="' + gutter + '" y1="' + coord(gridY) + '" ' +
        'x2="' + width + '" y2="' + coord(gridY) + '"></line>'
      );
    }
    var hasDivider = history.length > 0 && forecast.length > 0;
    var dividerX = hasDivider ? gutter + history.length * slot : null;
    var divider = hasDivider
      ? '<line class="d-chart-divider" x1="' + coord(dividerX) + '" y1="' + plotTop + '" ' +
        'x2="' + coord(dividerX) + '" y2="' + plotBottom + '"></line>'
      : '';
    var bars = [];
    for (var index = 0; index < all.length; index++) {
      var bucket = all[index];
      var series =
        index < history.length ? 'history' : overrideDays(bucket) > 0 ? 'override' : 'forecast';
      var value = values[index];
      var barHeight = value <= 0 ? 0 : Math.max(2, (value / axisTop) * (plotBottom - plotTop));
      var x = gutter + index * slot + (slot - barWidth) / 2;
      var y = plotBottom - barHeight;
      bars.push(
        '<rect class="d-bar d-bar-' + series + '" data-series="' + series + '" ' +
        'x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" ' +
        'width="' + barWidth.toFixed(1) + '" height="' + barHeight.toFixed(1) + '">' +
          '<title>' + esc(barTitle(bucket, series)) + '</title>' +
        '</rect>'
      );
    }
    var ylabels = [];
    for (var yi = 0; yi < labelTexts.length; yi++) {
      ylabels.push(
        '<text class="d-chart-ylabel" x="' + (gutter - 6) + '" y="' +
          coord(levelY(labelValues[yi]) + 3.5) + '" text-anchor="end">' +
          esc(labelTexts[yi]) +
        '</text>'
      );
    }
    // The date axis: the first bucket's start at the plot's left and
    // the last bucket's end at its right, and, when the divider
    // stands at least 100 units from both ends, the first forecast
    // bucket's start centred under it; each date with a tick.
    var xAxis = [];
    if (all.length) {
      var dates = [
        { text: all[0].bucket_start, x: gutter, anchor: 'start' },
      ];
      if (
        hasDivider &&
        dividerX - gutter >= 100 &&
        gutter + plotWidth - dividerX >= 100
      ) {
        dates.push({ text: forecast[0].bucket_start, x: dividerX, anchor: 'middle' });
      }
      dates.push({
        text: all[all.length - 1].bucket_end,
        x: gutter + plotWidth,
        anchor: 'end',
      });
      for (var di = 0; di < dates.length; di++) {
        xAxis.push(
          '<line class="d-chart-tick" x1="' + coord(dates[di].x) + '" y1="' + plotBottom +
            '" x2="' + coord(dates[di].x) + '" y2="' + (plotBottom + 4) + '"></line>'
        );
        xAxis.push(
          '<text class="d-chart-xlabel" x="' + coord(dates[di].x) + '" y="166" ' +
            'text-anchor="' + dates[di].anchor + '">' + esc(dates[di].text) + '</text>'
        );
      }
    }
    var ariaLabel = 'Units per bucket';
    if (all.length) {
      ariaLabel += ' from ' + all[0].bucket_start + ' to ' + all[all.length - 1].bucket_end;
    }
    if (hasDivider) {
      ariaLabel += ', the forecast from ' + forecast[0].bucket_start;
    }
    ariaLabel += '; the axis runs from 0 to ' + quantityText(axisTop);
    return (
      '<svg data-testid="demand-chart" viewBox="0 0 ' + width + ' ' + height + '" role="img" ' +
      'aria-label="' + esc(ariaLabel) + '">' +
      gridlines.join('') +
      '<line class="d-chart-baseline" x1="' + gutter + '" y1="' + plotBottom + '" x2="' + width + '" y2="' + plotBottom + '"></line>' +
      divider +
      bars.join('') +
      '<text class="d-chart-unit" x="0" y="12">' + esc('Units') + '</text>' +
      ylabels.join('') +
      xAxis.join('') +
      '</svg>'
    );
  }

  // "2026-01-01 – 2026-01-30: 12" — the bar's date range and the
  // bucket's own quantity through the view's quantity boundary, an em
  // dash when the quantity is not a number (the bar still draws at
  // zero height); the override series gives the statistical and the
  // effective quantity.
  function barTitle(bucket, series) {
    var range = String(bucket.bucket_start) + ' \u2013 ' + String(bucket.bucket_end);
    if (series === 'override') {
      return (
        range +
        ': statistical ' +
        quantityText(bucket.quantity) +
        ', effective ' +
        quantityText(bucket.effective_quantity)
      );
    }
    return range + ': ' + quantityText(bucket.quantity);
  }

  function renderBacktest(backtest) {
    var parts = ['<section class="d-section d-backtest" aria-label="Backtest">', '<h3>Backtest</h3>'];
    if (!backtest || typeof backtest !== 'object') {
      parts.push('<p class="d-backtest-note">' + esc(NOT_ENOUGH_HISTORY) + '</p>');
      parts.push('</section>');
      return parts.join('');
    }
    parts.push(
      '<div class="d-backtest-tiles">' +
        backtestTile('Method MAE', figure2(backtest.mae)) +
        backtestTile('Baseline MAE', figure2(backtest.baseline_mae)) +
        backtestTile('Error', percent(backtest.wape)) +
        backtestTile('Bias', percent(backtest.bias)) +
      '</div>'
    );
    parts.push('</section>');
    return parts.join('');
  }

  function backtestTile(label, value) {
    return (
      '<div class="d-bt-tile">' +
        '<span class="d-bt-label">' + esc(label) + '</span>' +
        '<span class="d-bt-value">' + esc(value) + '</span>' +
      '</div>'
    );
  }


  /* -------------------------------- data -------------------------------- */

  function startLoad() {
    if (state.loading) {
      return;
    }
    state.loading = true;
    state.listFull = false;
    state.error = null;
    render();
    var seq = ++listSeq;
    // The two accuracy requests go out with the list load — and with
    // the list's Retry only, never with a row or a chip choice.
    loadRealised();
    // The view's own who-am-I: once per view load [rule: OVR-10].
    startMeLoad();
    global.Api.get(LIST_PATH).then(
      function (rows) {
        if (seq !== listSeq) {
          return;
        }
        // The read is limited to 1,000 entries: an answer that
        // arrives as exactly that many is cut, and the list pane
        // says so — whatever the rows keep afterwards.
        state.listFull = Array.isArray(rows) && rows.length === 1000;
        state.rows = asForecastRows(rows);
        state.loading = false;
        state.ready = true;
        if (state.rows.length) {
          var row = askedRow();
          if (row) {
            // The address's item-site is chosen in place of the
            // first row, so only its detail is read; a chip that
            // hides it gives way to "All".
            if (
              state.filter !== 'all' &&
              !visibleRows().some(function (candidate) {
                return (
                  sameCode(candidate.item_code, row.item_code) &&
                  sameCode(candidate.site_code, row.site_code)
                );
              })
            ) {
              state.filter = 'all';
            }
            state.centerAsked = true;
            if (
              state.selected &&
              sameCode(state.selected.item, row.item_code) &&
              sameCode(state.selected.site, row.site_code)
            ) {
              render();
            } else {
              selectRow(row.item_code, row.site_code);
            }
          } else {
            // The first row is chosen when the view opens, and the
            // choice stays when the address names another one.
            selectRow(state.rows[0].item_code, state.rows[0].site_code);
          }
        } else {
          state.selected = null;
          state.detail = null;
          state.detailFor = null;
          state.detailLoading = false;
          resetPanels();
          render();
        }
      },
      function (error) {
        if (seq !== listSeq) {
          return;
        }
        state.loading = false;
        state.error = global.Shared.loadErrorText(FORECASTS_LOAD_WHAT, error);
        render();
      }
    );
  }


  function selectRow(item, site) {
    if (item == null || site == null || String(item) === '' || String(site) === '') {
      return;
    }
    if (
      state.selected &&
      sameCode(state.selected.item, item) &&
      sameCode(state.selected.site, site)
    ) {
      return; // already chosen; its detail is loading or shown
    }
    state.selected = { item: item, site: site };
    closeOpenForms();
    // The panels' sections belong to the chosen item-site: choosing
    // another one resets each of them and makes an answer for the
    // earlier pair stale.
    resetPanels();
    startDetailLoad(item, site);
    render();
  }

  function startDetailLoad(item, site) {
    state.detail = null;
    state.detailError = null;
    state.detailFor = { item: item, site: site };
    state.detailLoading = true;
    loadPanels(item, site);
    var seq = ++detailSeq;
    var path =
      '/api/forecast/by-key?item_code=' +
      encodeURIComponent(String(item)) +
      '&site_code=' +
      encodeURIComponent(String(site)) +
      '&include_correction=true';
    global.Api.get(path).then(
      function (detail) {
        if (seq !== detailSeq) {
          return;
        }
        state.detailLoading = false;
        if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
          state.detail = detail;
          followOverriddenCount(item, site, detail);
        } else {
          state.detailError = global.Shared.loadErrorText(DETAIL_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (seq !== detailSeq) {
          return;
        }
        state.detailLoading = false;
        state.detailError = global.Shared.loadErrorText(DETAIL_LOAD_WHAT, error);
        render();
      }
    );
  }


  // The view's who-am-I [rule: OVR-10]: once per view load, through
  // the shared API layer. Only a signed-in admin gets the override
  // and withdrawal controls; a failed answer leaves the view
  // read-only, and an answer after a newer view load is ignored.
  function startMeLoad() {
    state.admin = null;
    var seq = ++meSeq;
    global.Api.get('/api/auth/me').then(
      function (me) {
        if (seq !== meSeq) {
          return;
        }
        state.admin = window.Shared.isAdmin(me);
        render();
      },
      function () {
        if (seq !== meSeq) {
          return;
        }
        state.admin = false;
        render();
      }
    );
  }

  // Close whatever panel form is open, with nothing sent: each
  // panel's closeForms() clears its own fields, and bumping writeSeq
  // makes a request still in flight stale — its answer changes
  // nothing on screen.
  function closeOpenForms() {
    closePanelsForms();
    writeSeq += 1;
  }

  // The chosen item-site is still the one the write went out for.
  function stillOn(owner) {
    return (
      !!state.selected &&
      sameCode(state.selected.item, owner.item) &&
      sameCode(state.selected.site, owner.site)
    );
  }

  /* ------------------------------ panels ------------------------------ */

  // The detail pane's panels, by name in the view's panel order: a
  // panel whose script did not load is left out, and the rest of the
  // view works without it.
  function panels() {
    var found = [];
    var registry = global.DemandPanels;
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = registry && registry[PANEL_NAMES[i]];
      if (panel) {
        found.push(panel);
      }
    }
    return found;
  }

  // The registered panels that have a periodAction function, in the
  // panel order: the "Forecast periods" table's "Action" column and
  // the row forms come from them. None when the user is not an admin
  // [rule: OVR-10].
  function periodPanels() {
    var found = [];
    if (state.admin !== true) {
      return found;
    }
    var panelsFound = panels();
    for (var i = 0; i < panelsFound.length; i++) {
      if (typeof panelsFound[i].periodAction === 'function') {
        found.push(panelsFound[i]);
      }
    }
    return found;
  }

  // For one bucket, each found panel's HTML for the hook —
  // 'periodAction' or 'periodForm' — joined in the panel order; a
  // panel without the function is skipped.
  function periodPanelsHtml(found, hook, bucket) {
    var parts = [];
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i][hook] === 'function') {
        parts.push(found[i][hook](bucket));
      }
    }
    return parts.join('');
  }

  // One panel's section for the detail pane, by name: the render
  // (detail) of the panel registered on window.DemandPanels under
  // that name — the detail the pane renders — an empty string when
  // there is none.
  function panelHtml(name, detail) {
    var registry = global.DemandPanels;
    var panel = registry && registry[name];
    return panel ? panel.render(detail) : '';
  }

  // Each panel's read for the chosen item-site: the load of each
  // panel that has one.
  function loadPanels(item, site) {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].load === 'function') {
        found[i].load(item, site);
      }
    }
  }

  // Each panel's reset: a new choice, a filter that moves the choice,
  // a list with no rows, and sign-out.
  function resetPanels() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].reset();
    }
  }

  // Each panel's open forms, closed with nothing sent.
  function closePanelsForms() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].closeForms();
    }
  }

  // At boot, once the root and its listeners are in place: attach each
  // registered panel with one host object — the view's state, rootEl,
  // EM_DASH, QUANTITY_PATTERN, render, startDetailLoad and stillOn,
  // the view's sameCode, quantityText, isBucket, overrideDays and
  // closeOpenForms, plus the two functions of
  // the write sequence the panels share with the view's own forms.
  function attachPanels() {
    var found = panels();
    var host = {
      state: state,
      rootEl: rootEl,
      EM_DASH: EM_DASH,
      QUANTITY_PATTERN: QUANTITY_PATTERN,
      render: render,
      startDetailLoad: startDetailLoad,
      stillOn: stillOn,
      sameCode: sameCode,
      quantityText: quantityText,
      isBucket: isBucket,
      overrideDays: overrideDays,
      closeOpenForms: closeOpenForms,
      nextWriteSeq: function () {
        writeSeq += 1;
        return writeSeq;
      },
      writeSeqNow: function () {
        return writeSeq;
      },
    };
    for (var i = 0; i < found.length; i++) {
      found[i].attach(host);
    }
  }

  /* --------------------------- realised accuracy ------------------------ */

  // The realised accuracy module (app/js/demand-realised.js),
  // attached at boot with one host object: the view's state, EM_DASH,
  // render, percent, figure2 and quantityText.
  function attachRealised() {
    var mod = global.DemandRealised || null;
    if (!mod) {
      return;
    }
    mod.attach({
      state: state,
      EM_DASH: EM_DASH,
      render: render,
      percent: percent,
      figure2: figure2,
      quantityText: quantityText,
    });
  }

  // The module's four accuracy reads, out with the list load.
  function loadRealised() {
    var mod = global.DemandRealised || null;
    if (mod) {
      mod.load();
    }
  }

  // The three lines above the list and the detail panes; an empty
  // string without the module.
  function realisedSummaryHtml() {
    var mod = global.DemandRealised || null;
    return mod ? mod.summaryHtml() : '';
  }

  // The "Realised error" cell's text for one row; an em dash without
  // the module. The view still escapes the text.
  function realisedCellText(item, site) {
    var mod = global.DemandRealised || null;
    return mod ? mod.cellText(item, site) : EM_DASH;
  }

  // The "Realised, one period ahead" section of the detail pane; an
  // empty string without the module.
  function realisedDetailHtml(item, site) {
    var mod = global.DemandRealised || null;
    return mod ? mod.detailHtml(item, site) : '';
  }

  // The module's reset, from the view's sign-out reset: the reads'
  // sequences move on, the one-period-ahead page list empties and the
  // module's fields on the view's state clear.
  function resetRealised() {
    var mod = global.DemandRealised || null;
    if (mod) {
      mod.reset();
    }
  }

  // The module's click: a failed line's "Retry" restarts that line's
  // read; false without the module.
  function realisedClick(target) {
    var mod = global.DemandRealised || null;
    return mod ? mod.click(target) : false;
  }

  // Choosing a chip narrows the list without a request. When the
  // chosen row is hidden, the first row still listed becomes the
  // chosen one — the tint, the aria-current and the detail pane move.
  function setFilter(value) {
    if (value !== 'all') {
      var known = classCounts().some(function (entry) {
        return entry.value === value;
      });
      if (!known) {
        return;
      }
    }
    state.filter = value;
    var rows = visibleRows();
    var stillChosen =
      !!state.selected &&
      rows.some(
        function (row) {
          return sameCode(row.item_code, state.selected.item) && sameCode(row.site_code, state.selected.site);
        }
      );
    if (rows.length && (!state.selected || !stillChosen)) {
      var first = rows[0];
      state.selected = { item: first.item_code, site: first.site_code };
      closeOpenForms();
      resetPanels();
      startDetailLoad(first.item_code, first.site_code);
    } else if (!rows.length) {
      closeOpenForms();
      resetPanels();
      state.selected = null;
      state.detail = null;
      state.detailFor = null;
      state.detailLoading = false;
      detailSeq += 1;
    }
    state.scrollToTop = true;
    render();
  }

  /* -------------------------------- events ------------------------------ */

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest || !rootEl) {
      return;
    }
    if (!rootEl.contains(target)) {
      return;
    }
    var chip = target.closest('.d-chip');
    if (chip) {
      setFilter(chip.getAttribute('data-filter'));
      return;
    }
    // The panels' sections: after the filter chips and before the row
    // branch, the target is offered to the panels in the view's panel
    // order; the first that answers true has taken it.
    var foundPanels = panels();
    for (var pi = 0; pi < foundPanels.length; pi++) {
      if (foundPanels[pi].click(target)) {
        return;
      }
    }
    // The realised accuracy lines' "Retry" buttons: right after the
    // panels and before the row branch, the target is offered to the
    // module; a true answer has taken the click.
    if (realisedClick(target)) {
      return;
    }
    var row = target.closest('.d-row');
    if (row) {
      selectRow(row.getAttribute('data-item'), row.getAttribute('data-site'));
      return;
    }
    if (target.closest('#demand-retry')) {
      startLoad();
      return;
    }
    if (target.closest('#demand-detail-retry')) {
      if (state.selected) {
        startDetailLoad(state.selected.item, state.selected.site);
      }
    }
  }

  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.getAttribute || !rootEl || !rootEl.contains(target)) {
      return;
    }
    // The panels' draft fields: the target is offered to the panels
    // in the view's panel order; the first that answers true has
    // taken it.
    var foundPanels = panels();
    for (var pi = 0; pi < foundPanels.length; pi++) {
      if (foundPanels[pi].input(target)) {
        return;
      }
    }
  }

  /* -------------------------------- boot -------------------------------- */

  function activate() {
    var appEl = document.getElementById('app');
    if (!appEl || appEl.hidden || !demandActive()) {
      return;
    }
    var asked = window.Shared.askedItemSite();
    if (state.loading) {
      // The arrival reads the address itself.
      state.asked = asked;
      return;
    }
    if (state.ready) {
      if (!asked) {
        if (state.asked) {
          state.asked = null;
          render();
        }
        return;
      }
      state.asked = asked;
      var row = askedRow();
      if (!row) {
        render();
        return;
      }
      if (
        state.filter !== 'all' &&
        !visibleRows().some(function (candidate) {
          return (
            sameCode(candidate.item_code, row.item_code) &&
            sameCode(candidate.site_code, row.site_code)
          );
        })
      ) {
        state.filter = 'all';
      }
      state.centerAsked = true;
      if (
        state.selected &&
        sameCode(state.selected.item, row.item_code) &&
        sameCode(state.selected.site, row.site_code)
      ) {
        render();
      } else {
        selectRow(row.item_code, row.site_code);
      }
      return;
    }
    state.asked = asked;
    startLoad();
  }

  function reset() {
    listSeq += 1;
    detailSeq += 1;
    resetRealised();
    meSeq += 1;
    writeSeq += 1;
    detailScroll = null;
    detailDrawnKey = null;
    state.loading = false;
    state.ready = false;
    state.error = null;
    state.rows = [];
    state.listFull = false;
    state.filter = 'all';
    state.selected = null;
    state.detail = null;
    state.detailFor = null;
    state.detailLoading = false;
    state.detailError = null;
    state.scrollToTop = false;
    state.asked = null;
    state.centerAsked = false;
    state.admin = null;
    state.pendingFocus = null;
    resetPanels();
    if (rootEl) {
      rootEl.innerHTML = '';
    }
  }

  (function boot() {
    rootEl = document.getElementById('demand-root');
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('input', onRootInput);
    attachPanels();
    attachRealised();

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // The demand view loads once the signed-in shell is visible and the
    // demand view is the active one; the hashchange handler (app.js)
    // calls activate() on every switch to #/demand.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && demandActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && demandActive()) {
      activate();
    }
  })();

  global.Demand = {
    activate: activate,
    reset: reset,
  };
})(window);
