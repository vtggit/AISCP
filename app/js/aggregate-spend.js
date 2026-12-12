// AIERP planner screen — the spend panel of the Aggregate planning
// view (#/aggregate): the "Spend vs budget" and the "What to defer"
// blocks, in a module of their own.
//
// The "Spend vs budget" block ([data-testid="aggregate-spend"])
// sits between the legend and notes and the site grid. Whenever
// the projection is fetched (activation, Months, Scenario, Retry)
// the block fetches GET /api/aggregate/spend with exactly the
// same query string, and its answer is guarded by its own
// request sequence, so only the newest spend answer renders and
// the two fetches race independently. Figures, Plan and the
// units/dollars toggle never re-fetch it. While the spend fetch
// is out the block shows a skeleton; a failed read shows the
// "Couldn't load the spend" line Shared.loadErrorText writes,
// with the read's own message when there is one, and a malformed
// answer shows "Couldn't load the spend.", each with a Retry that
// re-fetches only the spend, leaving the site grid untouched. The
// Retry behaves as a button: click, Enter and Space all re-fetch
// only the spend, and Space's default page scroll is prevented
// (the control itself stays a span, never a control — the keys
// are delegated on the root like the click). The table
// carries one column per month in the answer's order, headed by
// the month as in the grid, and the rows Committed, Planned,
// Total, Budget and Remaining, every figure in whole dollars with
// thousands separators whatever the Figures toggle shows (Budget
// and Remaining an em dash when the server carries no figure). A
// month the server marks over_budget carries the over-budget mark
// on its Remaining cell ([data-testid="aggregate-over-budget"]):
// the shortfall's risk treatment, the leading marker (\u25bc)
// drawn by ::before so the figure is untouched, and the
// accessible name "Over budget by $<amount>" in aria-label and
// title, amount the absolute remaining in whole dollars. The note
// under the table ([data-testid="aggregate-spend-note"]) explains
// the planned spend; when every month's budget is null a second
// line says no purchasing budget is set, and when the answer's
// item_sites_without_unit_cost is above zero a third line says how
// many item-sites are left out.
// The "What to defer" block ([data-testid="aggregate-deferrals"])
// sits directly under the Spend vs budget block, and only while the
// latest successful spend answer has at least one month over budget
// \u2014 a failed or in-flight spend fetch produces no answer and
// leaves the condition untouched. The first such answer fetches GET
// /api/aggregate/deferrals with exactly the same query string as the
// spend and projection requests, and the block re-fetches whenever
// the spend re-fetches (never on Figures or Plan). The answer is
// guarded by its own request sequence, so only the newest answer
// renders. While the fetch is out the block shows a skeleton; a
// failed read shows the "Couldn't load the suggestions" line
// Shared.loadErrorText writes, with the read's own message when
// there is one, and a malformed answer shows "Couldn't load the
// suggestions.", each with a real Retry button ("Retry
// suggestions") that re-fetches only the deferrals. Per
// over-budget month, in the
// answer's order, a section ([data-testid="aggregate-deferral-month"])
// carries the heading "<month>: over by $<overrun>", the summary
// "Defer $<value> across <n> order(s) to cover it." (or, with a
// still-uncovered amount, "...; $<uncovered> cannot be covered
// without a stockout."), a warning naming the following month when
// the server sets next_month_over_after
// ([data-testid="aggregate-deferral-warning"]), and a candidates
// table in the answer's order \u2014 Item \u00b7 site, Quantity,
// Value, Cover if deferred (days) and Status, whole dollars and
// whole units with separators, the cover at one decimal (an em dash
// when the server carries no figure), "Suggested" rows in the accent
// tokens ([data-testid="aggregate-deferral-suggested"]) and
// "Would stock out" rows in muted ink, the table scrolling within
// its own region. The spend block and the site grid are never
// affected by the block's state.
//
// The panel registers on window.AggregatePanels under the name
// 'spend', as an object with its four functions: attach(host);
// render(), which returns the spend block followed by the deferrals
// block; load(query), which is the spend read (the deferrals ride
// in with it, on the same query string); and reset(). The view
// attaches it at boot with one host object — the view's root
// element as rootEl, and render, projectionQuery and wholeDollars
// — and the module binds those host names to module variables of
// the same names, so the blocks' code reads and calls them as it
// did in the view. The blocks' state is the module's own state
// object — spend, spendLoading, spendError, deferrals,
// deferralsLoading and deferralsError, the two error fields
// holding a failed read's line or null — guarded by the module's
// own sequences (spendSeq and defSeq) and flags (spendStarted and
// spendHasOverBudget), and the panel listens on the view's root
// for the events of its own controls: a click on either block's
// Retry, and the spend Retry's Enter and Space keys. reset()
// moves the two sequences on, clears the two flags and blanks the
// six state fields, without rendering — the view renders after its
// own reset.
(function (global) {
  'use strict';

  var SPEND_PATH = '/api/aggregate/spend';
  var DEFERRALS_PATH = '/api/aggregate/deferrals';
  var EM_DASH = '\u2014';
  // The thing each failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var SPEND_LOAD_WHAT = 'the spend';
  var DEFERRALS_LOAD_WHAT = 'the suggestions';

  // The spend table's rows, in order: the month's committed and
  // planned spend, their total, the purchasing budget and what
  // remains under it. Every figure is in whole dollars with
  // thousands separators, whatever the Figures toggle shows.
  var SPEND_ROWS = [
    { label: 'Committed', key: 'committed_spend' },
    { label: 'Planned', key: 'planned_spend' },
    { label: 'Total', key: 'total_spend' },
    { label: 'Budget', key: 'budget' },
    { label: 'Remaining', key: 'remaining' },
  ];

  // The blocks' state: the view's six spend and deferrals
  // fields, moved into the panel's own object.
  var state = {
    spend: null, // the newest well-formed spend payload
    spendLoading: false,
    spendError: null, // the failed spend read's line, or null
    deferrals: null, // the newest well-formed deferrals payload
    deferralsLoading: false,
    deferralsError: null, // the failed deferrals read's line, or null
  };
  // The spend answer's own request sequence, guarded like the
  // projection's: a spend answer that is not the newest spend
  // fetch's is ignored, so the two fetches race independently.
  var spendSeq = 0;
  // Whether a spend fetch has ever gone out: before the first one
  // (the pre-sign-in render) the spend block does not show at all.
  var spendStarted = false;
  // The deferrals answer's own request sequence, guarded like the
  // spend's: a deferrals answer that is not the newest deferrals
  // fetch's is ignored, so only the newest answer renders.
  var defSeq = 0;
  // Whether the latest successful spend answer has at least one
  // month over budget: the "What to defer" block's visibility
  // condition. A failed or in-flight spend fetch produces no
  // answer and leaves it untouched.
  var spendHasOverBudget = false;

  // The view's host, bound by attach: the blocks' code reads
  // and calls these by the names it did in the view.
  var render = null;
  var projectionQuery = null;
  var wholeDollars = null;

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // A well-formed spend answer: an object (never an array or a
  // bare value) whose months is an array — one entry per month
  // column, in the answer's order. Anything else is a failed
  // spend load.
  function spendValid(payload) {
    return (
      !!payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.months)
    );
  }

  // A well-formed deferrals answer: an object (never an array or a
  // bare value) whose months is an array — one entry per
  // over-budget month, in the answer's order. Anything else is a
  // failed deferrals load.
  function deferralsValid(payload) {
    return (
      !!payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.months)
    );
  }

  // True when at least one month of a spend answer is over budget:
  // the "What to defer" block's visibility condition.
  function anyMonthOverBudget(months) {
    for (var i = 0; i < months.length; i++) {
      var m = months[i] && typeof months[i] === 'object' ? months[i] : {};
      if (m.over_budget === true) {
        return true;
      }
    }
    return false;
  }

  // True when no month of the answer carries a budget figure:
  // the note's "no purchasing budget set" line shows.
  function allBudgetsNull(months) {
    if (months.length === 0) {
      return false;
    }
    for (var i = 0; i < months.length; i++) {
      var m = months[i] && typeof months[i] === 'object' ? months[i] : {};
      if (isNumber(m.budget)) {
        return false;
      }
    }
    return true;
  }

  // Whole numbers with thousands separators (10460.7 -> "10,461");
  // a missing or non-numeric value renders as an em dash.
  var wholeNumber = window.Shared.wholeNumber;

  // The spend block's title row, shared by every state of the block.
  function spendTitleHtml() {
    return '<h2 class="ag-spend-title">Spend vs budget</h2>';
  }

  // The spend block's own skeleton: the spend fetch's loading
  // state, independent of the grid's.
  function spendSkeletonHtml() {
    return (
      '<section class="ag-spend" data-testid="aggregate-spend">' +
      spendTitleHtml() +
      '<div class="ag-skel-wrap" data-testid="aggregate-spend-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel ag-spend-skel-block"></div>' +
      '</div>' +
      '</section>'
    );
  }

  // The failed or malformed spend answer: the line the failed read
  // set on state.spendError, shown in the
  // [data-testid="aggregate-spend-error-msg"] <p> through esc, and a
  // Retry that re-fetches only the spend — a span, never a button,
  // so the screen stays free of mutating controls; its button
  // behaviour (click, Enter and Space, Space's default scroll
  // prevented) is delegated on the root; the site grid is
  // untouched either way.
  function spendErrorHtml() {
    return (
      '<section class="ag-spend" data-testid="aggregate-spend">' +
      spendTitleHtml() +
      '<div class="ag-spend-error" role="alert" data-testid="aggregate-spend-error">' +
      '<p class="ag-spend-error-msg" data-testid="aggregate-spend-error-msg">' +
      esc(state.spendError) +
      '</p>' +
      '<span class="ag-spend-retry" role="button" tabindex="0" data-testid="aggregate-spend-retry">Retry</span>' +
      '</div>' +
      '</section>'
    );
  }

  // The spend table: one column per month in the answer's order,
  // headed by the month as in the grid, the SPEND_ROWS rows in
  // order, every figure in whole dollars with thousands
  // separators whatever the Figures toggle shows (a missing
  // figure reads as an em dash). A month the server marks
  // over_budget carries the over-budget mark on its Remaining
  // cell ([data-testid="aggregate-over-budget"]): the shortfall's
  // risk treatment, the leading marker (\u25bc) drawn by ::before so
  // the figure is untouched, and the accessible name "Over budget
  // by $<amount>" in aria-label and title, amount the absolute
  // remaining in whole dollars.
  function spendTableHtml(payload) {
    var months = payload.months;
    var head = '<tr><th scope="col" class="ag-corner">Month</th>';
    for (var i = 0; i < months.length; i++) {
      var headMonth = months[i] && typeof months[i] === 'object' ? months[i] : {};
      head +=
        '<th scope="col" class="ag-num">' +
        esc(typeof headMonth.month === 'string' ? headMonth.month : '') +
        '</th>';
    }
    head += '</tr>';

    var body = '';
    for (var r = 0; r < SPEND_ROWS.length; r++) {
      var rowDef = SPEND_ROWS[r];
      var row = '<tr><th scope="row" class="ag-rowhead">' + rowDef.label + '</th>';
      for (var j = 0; j < months.length; j++) {
        var month = months[j] && typeof months[j] === 'object' ? months[j] : {};
        var figure = wholeDollars(month[rowDef.key]);
        var cellClass = 'ag-num';
        var cellTestId = '';
        var cellFlagAttrs = '';
        if (rowDef.key === 'remaining' && month.over_budget === true) {
          var amount = isNumber(month.remaining)
            ? Math.abs(Math.round(month.remaining))
            : 0;
          var note = 'Over budget by $' + amount.toLocaleString('en-US');
          cellClass += ' ag-spend-over';
          cellTestId = ' data-testid="aggregate-over-budget"';
          cellFlagAttrs = ' aria-label="' + esc(note) + '" title="' + esc(note) + '"';
        }
        row +=
          '<td class="' +
          cellClass +
          '"' +
          cellTestId +
          cellFlagAttrs +
          '>' +
          esc(figure) +
          '</td>';
      }
      row += '</tr>';
      body += row;
    }

    var notes =
      '<div class="ag-spend-notes" data-testid="aggregate-spend-note">' +
      '<p class="ag-spend-line">Planned spend counts planned orders at cost in the month they arrive.</p>';
    if (allBudgetsNull(months)) {
      notes +=
        '<p class="ag-spend-line">No purchasing budget set ' + EM_DASH +
        ' an admin can set one in Settings.</p>';
    }
    var withoutCost = isNumber(payload.item_sites_without_unit_cost)
      ? Math.round(payload.item_sites_without_unit_cost)
      : 0;
    if (withoutCost > 0) {
      notes +=
        '<p class="ag-spend-line">' +
        wholeNumber(withoutCost) +
        ' item-sites have no unit cost and are left out.</p>';
    }
    notes += '</div>';

    return (
      '<section class="ag-spend" data-testid="aggregate-spend">' +
      spendTitleHtml() +
      '<div class="ag-table-wrap ag-spend-wrap">' +
      '<table class="ag-table ag-spend-table">' +
      '<thead>' + head + '</thead>' +
      '<tbody>' + body + '</tbody>' +
      '</table>' +
      '</div>' +
      notes +
      '</section>'
    );
  }

  // The spend block's state: hidden before the first fetch (the
  // pre-sign-in render), a skeleton while the spend fetch is out,
  // its own error (with its own Retry) on a failed or malformed
  // answer, and the table with its notes otherwise.
  function spendHtml() {
    if (!spendStarted) {
      return '';
    }
    if (state.spendLoading) {
      return spendSkeletonHtml();
    }
    if (state.spendError) {
      return spendErrorHtml();
    }
    if (!spendValid(state.spend)) {
      return '';
    }
    return spendTableHtml(state.spend);
  }

  // The "What to defer" block's title row, shared by every state of
  // the block.
  function deferralsTitleHtml() {
    return '<h2 class="ag-deferrals-title">What to defer</h2>';
  }

  // The block's own skeleton: the deferrals fetch's loading state,
  // independent of the spend block's and the grid's.
  function deferralsSkeletonHtml() {
    return (
      '<section class="ag-deferrals" data-testid="aggregate-deferrals">' +
      deferralsTitleHtml() +
      '<div class="ag-skel-wrap" data-testid="aggregate-deferrals-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel ag-deferrals-skel-block"></div>' +
      '</div>' +
      '</section>'
    );
  }

  // The failed or malformed deferrals answer: the line the failed
  // read set on state.deferralsError, shown in the
  // [data-testid="aggregate-deferrals-error-msg"] <p> through esc,
  // and a real Retry button that re-fetches only the deferrals —
  // the spend block and the site grid are untouched either way.
  function deferralsErrorHtml() {
    return (
      '<section class="ag-deferrals" data-testid="aggregate-deferrals">' +
      deferralsTitleHtml() +
      '<div class="ag-deferrals-error" role="alert" data-testid="aggregate-deferrals-error">' +
      '<p class="ag-deferrals-error-msg" data-testid="aggregate-deferrals-error-msg">' +
      esc(state.deferralsError) +
      '</p>' +
      '<button type="button" class="btn btn-secondary ag-deferrals-retry" data-testid="aggregate-deferrals-retry">Retry suggestions</button>' +
      '</div>' +
      '</section>'
    );
  }

  // The candidates of one over-budget month, in the answer's order.
  // Item codes and site codes are escaped to text; the figures are
  // whole units or whole dollars with separators, and the cover
  // reads one decimal (an em dash when the server carries no
  // figure).
  function deferralTableHtml(candidates) {
    var head =
      '<tr>' +
      '<th scope="col">Item \u00b7 site</th>' +
      '<th scope="col" class="ag-num">Quantity</th>' +
      '<th scope="col" class="ag-num">Value</th>' +
      '<th scope="col" class="ag-num">Cover if deferred (days)</th>' +
      '<th scope="col">Status</th>' +
      '</tr>';

    var body = '';
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i] && typeof candidates[i] === 'object' ? candidates[i] : {};
      var item = typeof c.item_code === 'string' ? c.item_code : '';
      var site = typeof c.site_code === 'string' ? c.site_code : '';
      var cover = isNumber(c.cover_days_if_deferred) ? c.cover_days_if_deferred.toFixed(1) : EM_DASH;
      var rowClass = '';
      var rowTestId = '';
      var status = '';
      if (c.suggested === true) {
        rowClass = 'ag-deferral-suggested';
        rowTestId = ' data-testid="aggregate-deferral-suggested"';
        status = 'Suggested';
      } else if (c.would_stock_out === true) {
        rowClass = 'ag-deferral-stockout';
        status = 'Would stock out';
      }
      body +=
        '<tr class="' + rowClass + '"' + rowTestId +
        '><td>' +
        esc(item) + ' \u00b7 ' + esc(site) +
        '</td>' +
        '<td class="ag-num">' + esc(wholeNumber(c.quantity)) + '</td>' +
        '<td class="ag-num">' + esc(wholeDollars(c.value)) + '</td>' +
        '<td class="ag-num">' + esc(cover) + '</td>' +
        '<td>' + esc(status) + '</td>' +
        '</tr>';
    }

    return (
      '<div class="ag-table-wrap ag-deferral-wrap">' +
      '<table class="ag-table ag-deferral-table">' +
      '<thead>' + head + '</thead>' +
      '<tbody>' + body + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // One over-budget month of the answer: its heading ("<month>:
  // over by $<overrun>"), its summary line, its following-month
  // warning (when the server sets next_month_over_after) and its
  // candidates table.
  function deferralMonthHtml(month) {
    var m = month && typeof month === 'object' ? month : {};
    var name = typeof m.month === 'string' ? m.month : '';
    var candidates = Array.isArray(m.candidates) ? m.candidates : [];
    var suggestedCount = 0;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i] && typeof candidates[i] === 'object' ? candidates[i] : {};
      if (c.suggested === true) {
        suggestedCount += 1;
      }
    }
    var orders = suggestedCount === 1 ? 'order' : 'orders';
    var summary =
      'Defer ' +
      wholeDollars(m.suggested_value) +
      ' across ' +
      suggestedCount +
      ' ' +
      orders +
      (isNumber(m.uncovered) && m.uncovered === 0
        ? ' to cover it.'
        : '; ' + wholeDollars(m.uncovered) + ' cannot be covered without a stockout.');

    var html =
      '<section class="ag-deferral-month" data-testid="aggregate-deferral-month">' +
      '<h3 class="ag-deferral-month-title">' +
      esc(name) +
      ': over by ' +
      esc(wholeDollars(m.overrun)) +
      '</h3>' +
      '<p class="ag-deferral-summary" data-testid="aggregate-deferral-summary">' +
      esc(summary) +
      '</p>';

    if (m.next_month_over_after === true) {
      var nextMonth = typeof m.next_month === 'string' ? m.next_month : '';
      html +=
        '<p class="ag-deferral-warning" data-testid="aggregate-deferral-warning">' +
        'Moving this spend into ' +
        esc(nextMonth) +
        ' puts that month over its budget.</p>';
    }

    html += deferralTableHtml(candidates);
    return html + '</section>';
  }

  // The "What to defer" block: directly under the Spend vs budget
  // block, only while the latest spend answer has an over-budget
  // month. A skeleton while the deferrals fetch is out, its own
  // error (with its own Retry suggestions) on a failed or malformed
  // answer, and one section per over-budget month in the answer's
  // order otherwise.
  function deferralsHtml() {
    if (!spendHasOverBudget) {
      return '';
    }
    if (state.deferralsLoading) {
      return deferralsSkeletonHtml();
    }
    if (state.deferralsError) {
      return deferralsErrorHtml();
    }
    if (!deferralsValid(state.deferrals)) {
      return '';
    }
    var months = state.deferrals.months;
    var html = '';
    for (var i = 0; i < months.length; i++) {
      html += deferralMonthHtml(months[i]);
    }
    return (
      '<section class="ag-deferrals" data-testid="aggregate-deferrals">' +
      deferralsTitleHtml() +
      html +
      '</section>'
    );
  }

  // GET /api/aggregate/spend with exactly the query string the
  // projection fetch carries. The answer is guarded by its own
  // sequence, so the spend block's fate never depends on the
  // projection's (and vice versa); a failed or malformed answer
  // shows the block's own error and Retry, which re-fetches only
  // the spend and leaves the site grid untouched.
  function loadSpend(query) {
    if (typeof query !== 'string') {
      query = projectionQuery();
    }
    spendStarted = true;
    state.spendLoading = true;
    state.spendError = null;
    state.spend = null;
    spendSeq += 1;
    var mySeq = spendSeq;
    render();
    global.Api.get(SPEND_PATH + query).then(
      function (payload) {
        if (mySeq !== spendSeq) {
          return; // a newer spend fetch was started: this answer is stale
        }
        if (!spendValid(payload)) {
          // A malformed (non-object, or no months array) payload is
          // a failed spend load: its own error with its own Retry.
          state.spend = null;
          state.spendLoading = false;
          state.spendError = global.Shared.loadErrorText(SPEND_LOAD_WHAT, null);
          render();
          return;
        }
        state.spend = payload;
        state.spendLoading = false;
        if (anyMonthOverBudget(payload.months)) {
          // The latest spend answer has an over-budget month: the
          // "What to defer" block shows, and its answer rides in
          // with exactly the query string this spend fetch carried.
          spendHasOverBudget = true;
          loadDeferrals(query); // renders with its own skeleton
          return;
        }
        spendHasOverBudget = false;
        state.deferrals = null;
        state.deferralsLoading = false;
        state.deferralsError = null;
        render();
      },
      function (error) {
        if (mySeq !== spendSeq) {
          return;
        }
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        state.spend = null;
        state.spendLoading = false;
        state.spendError = global.Shared.loadErrorText(SPEND_LOAD_WHAT, error);
        render();
      }
    );
  }

  // GET /api/aggregate/deferrals with exactly the query string the
  // spend fetch carries. The answer is guarded by its own sequence,
  // so only the newest deferrals answer renders; a failed or
  // malformed answer shows the block's own error and its own Retry,
  // which re-fetches only the deferrals — the spend block and the
  // site grid are untouched either way.
  function loadDeferrals(query) {
    if (typeof query !== 'string') {
      query = projectionQuery();
    }
    state.deferralsLoading = true;
    state.deferralsError = null;
    state.deferrals = null;
    defSeq += 1;
    var mySeq = defSeq;
    render();
    global.Api.get(DEFERRALS_PATH + query).then(
      function (payload) {
        if (mySeq !== defSeq) {
          return; // a newer deferrals fetch was started: this answer is stale
        }
        if (!deferralsValid(payload)) {
          // A malformed (non-object, or no months array) payload is
          // a failed deferrals load: its own error with its own Retry.
          state.deferrals = null;
          state.deferralsLoading = false;
          state.deferralsError = global.Shared.loadErrorText(DEFERRALS_LOAD_WHAT, null);
          render();
          return;
        }
        state.deferrals = payload;
        state.deferralsLoading = false;
        render();
      },
      function (error) {
        if (mySeq !== defSeq) {
          return;
        }
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        state.deferrals = null;
        state.deferralsLoading = false;
        state.deferralsError = global.Shared.loadErrorText(DEFERRALS_LOAD_WHAT, error);
        render();
      }
    );
  }

  // The blocks' Retry controls, delegated on the view's
  // root like the view's own click branches: the spend's
  // Retry re-fetches only the spend, the deferrals' Retry
  // only the deferrals.
  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="aggregate-spend-retry"]')) {
      loadSpend(); // re-fetch only the spend, on the current query
      return;
    }
    if (target.closest('[data-testid="aggregate-deferrals-retry"]')) {
      loadDeferrals(); // re-fetch only the deferrals, on the current query
      return;
    }
  }

  // Keyboard activation for the spend block's Retry: the control is
  // a span (the screen stays free of mutating controls), so its
  // button behaviour lives here — Enter and Space re-fetch only the
  // spend, as the click does, and Space's default (the page scroll)
  // is prevented. A held Space never re-activates it, as a held
  // button's Space never re-activates a button.
  function onRootKeydown(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (!target.closest('[data-testid="aggregate-spend-retry"]')) {
      return;
    }
    var isEnter = event.key === 'Enter' || event.keyCode === 13;
    var isSpace =
      event.key === ' ' || event.key === 'Spacebar' || event.keyCode === 32;
    if (!isEnter && !isSpace) {
      return;
    }
    if (isSpace) {
      event.preventDefault(); // the page's default scroll
    }
    if (isSpace && event.repeat) {
      return; // a held Space never re-activates a button
    }
    loadSpend(); // re-fetch only the spend, on the current query
  }

  // The view's host: the blocks' code binds to the view's
  // render, query and dollar-figure helpers, and the
  // blocks' controls listen on the view's root.
  function attach(host) {
    render = host.render;
    projectionQuery = host.projectionQuery;
    wholeDollars = host.wholeDollars;
    host.rootEl.addEventListener('click', onRootClick);
    host.rootEl.addEventListener('keydown', onRootKeydown);
  }

  // Sign-out, for the blocks: the sequences move on, the
  // flags clear and the six state fields blank; the view
  // renders after its own reset.
  function reset() {
    spendSeq += 1;
    defSeq += 1;
    spendStarted = false;
    spendHasOverBudget = false;
    state.spend = null;
    state.spendLoading = false;
    state.spendError = null;
    state.deferrals = null;
    state.deferralsLoading = false;
    state.deferralsError = null;
  }

  // The view finds the panel on window.AggregatePanels in the
  // order of its PANEL_NAMES; a registration made earlier
  // keeps the panel it made.
  global.AggregatePanels = global.AggregatePanels || {};
  if (!global.AggregatePanels.spend) {
    global.AggregatePanels.spend = {
      attach: attach,
      render: function () {
        return spendHtml() + deferralsHtml();
      },
      load: loadSpend,
      reset: reset,
    };
  }
})(window);
