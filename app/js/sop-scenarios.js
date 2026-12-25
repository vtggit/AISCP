// AIERP planner screen — the S&OP review view's "Scenarios"
// panel: a section of the S&OP review screen (#/sop, app/js/sop.js)
// in a module of its own, loaded right before the view. It
// registers itself on window.SopPanels under its name, "scenarios",
// as an object with three functions: attach(host), which binds the
// host's render, chosenMonths, wholeNumber, wholeDollars,
// deltaDollars and isUsable to module variables of the same names
// and adds the module's own click listener to the host's root
// element; render(), which returns the section's HTML; and reset(),
// which moves the section's sequence on by one and blanks its
// state, without rendering. At boot, right after the view adds its
// three listeners and before its first render, the view attaches the
// panel with one host object holding the view's rootEl, render,
// chosenMonths, wholeDollars, deltaDollars, isUsable, wholeNumber
// and displayValue. The view puts the panel's section where the
// section stood, directly above the Sign-offs section, and on
// sign-out it calls the panel's reset() before it renders. The
// view's header names the section: "Directly above the Sign-offs
// section, the Scenarios section is the scenarios panel's section
// (app/js/sop-scenarios.js; see "Panels" at the end of this
// header)."
//
// Directly above the Sign-offs section, the Scenarios section
// ([data-testid="sop-scenarios"]), headed "Scenarios", is visible to
// every signed-in user, whether or not the review has loaded. Its
// "Compare saved scenarios" / "Refresh the comparison" button
// ([data-testid="sop-scenarios-show"]) is the only trigger of
// GET /api/sop/scenarios?months=<the chosen horizon> through
// app/js/api.js — opening the view and changing the horizon send no
// such request — and once an answer has landed the button reads
// "Refresh the comparison". While a request is out the button is
// disabled and reads "Comparing…", so a double click sends one
// request, and a request-sequence guard renders only the newest
// answer. After the horizon changes, an answer already showing stays
// and its heading says which horizon it covers:
// [data-testid="sop-scenarios-heading"] reads "Over
// <horizon_months> months, compared with the plan". The table
// ([data-testid="sop-scenarios-table"]) has a first row "Plan" from
// the baseline, then one row per scenario in the answer's order,
// with the columns "Scenario" (the name), "Demand value", "Change",
// "Total spend", "Change", "Months over budget" and "Months short
// with plan" — whole dollars, a change reading with a leading "+"
// or "-" ("No change" when it rounds to zero), the Plan row's change
// cells an em dash. Under each scenario's name,
// [data-testid="sop-scenarios-levers"] lists the levers that are
// set, as "Service level 95.0%", "Demand × 1.50" and "Lead time
// × 1.20"; a scenario with no lever set reads "Same as the plan".
// A scenario whose error is not null shows its name and, across the
// figure cells, reads "Could not be compared: <error>". When
// scenarios_total is above the number of rows,
// [data-testid="sop-scenarios-more"] reads "Showing the newest <n>
// of <scenarios_total> saved scenarios."; with no scenarios,
// [data-testid="sop-scenarios-empty"] reads "No saved scenarios
// yet. Save one on the Scenario screen." (the "Scenario screen"
// linking #/scenario) and the Plan row is not shown. A failed read
// — whatever its status — or an answer that is not a comparison,
// shows the "Couldn't load the scenario comparison" line
// Shared.loadErrorText writes, with the read's own message when
// there is one, in [data-testid="sop-scenarios-error"] with a Retry
// button ([data-testid="sop-scenarios-retry"]) right after the line
// that sends the comparison again, and leaves the review and any
// earlier comparison unchanged. The answer, the error and the
// pending flag live in module state and survive a re-render;
// sign-out clears them, and an answer arriving after sign-out is
// discarded. Every API value is inserted as text, the colours come
// only from tokens.css, the table scrolls inside its own region,
// and at 390x844 the page does not scroll sideways.
(function (global) {
  'use strict';

  var SCENARIOS_PATH = '/api/sop/scenarios';

  var EM_DASH = '\u2014';
  var MIDDLE_DOT = '\u00b7';

  var SCENARIOS_TITLE = 'Scenarios';
  var SCENARIOS_SHOW = 'Compare saved scenarios';
  var SCENARIOS_REFRESH = 'Refresh the comparison';
  var SCENARIOS_BUSY = 'Comparing\u2026';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var SCENARIOS_LOAD_WHAT = 'the scenario comparison';
  var SCENARIOS_SAME_AS_PLAN = 'Same as the plan';

  // The section's own state: the newest comparison answer, the
  // newest failed load, whether an answer has landed at least once
  // and whether a request is out. Sign-out blanks it.
  var state = {
    scenariosAnswer: null, // the newest successful comparison answer
    scenariosError: null, // the newest failed comparison load
    scenariosLoaded: false, // a comparison answer has landed at least once
    scenariosPending: false, // a comparison request is out
  };

  // The scenarios comparison's own sequence: sign-out advances it,
  // so a comparison answer arriving after sign-out is discarded.
  var scenariosSeq = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;
  var asNumber = window.Shared.asNumber;
  var nonEmptyString = window.Shared.nonEmptyString;

  // The host's render, chosenMonths, wholeNumber, wholeDollars,
  // deltaDollars and isUsable, bound by attach before the panel is
  // called: the moved code calls the names it did in the view.
  var render = null;
  var chosenMonths = null;
  var wholeNumber = null;
  var wholeDollars = null;
  var deltaDollars = null;
  var isUsable = null;

  /* ------------------------- the scenarios comparison ------------------ */

  // The scenarios comparison, fetched on demand only: the
  // Compare/Refresh button is the sole trigger, through app/js/api.js,
  // with the screen's chosen horizon — opening the view and changing
  // the horizon send no request. The pending flag (the button's
  // disabled state) makes a double click send one request, a
  // request-sequence guard renders only the newest answer, and an
  // answer arriving after sign-out is discarded. After the horizon
  // changes, the answer already showing stays — its heading still
  // says which horizon it covers. A failed load shows the error with
  // the review above and any earlier comparison untouched.
  function loadScenarios() {
    if (state.scenariosPending) {
      return; // a request is already out the door: one at a time
    }
    scenariosSeq += 1;
    var mySeq = scenariosSeq;
    state.scenariosPending = true;
    state.scenariosError = null;
    render();
    global.Api.get(SCENARIOS_PATH + '?months=' + encodeURIComponent(chosenMonths())).then(
      function (payload) {
        if (mySeq !== scenariosSeq) {
          return; // signed out in the meantime: the answer is discarded
        }
        state.scenariosPending = false;
        if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
          state.scenariosAnswer = payload;
          state.scenariosLoaded = true;
        } else {
          state.scenariosError = global.Shared.loadErrorText(SCENARIOS_LOAD_WHAT, null);
        }
        render();
      },
      function (error) {
        if (mySeq !== scenariosSeq) {
          return;
        }
        state.scenariosPending = false;
        state.scenariosError = global.Shared.loadErrorText(SCENARIOS_LOAD_WHAT, error);
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  // The Scenarios section: directly above the Sign-offs section, for
  // every signed-in user, whether or not the review has loaded. The
  // button's label stands for the module state (an answer that has
  // landed reads "Refresh the comparison"), the pending flag
  // disables it, and the answer, the error and the label survive a
  // re-render — a review refresh or a horizon change re-renders the
  // section as it was.
  function scenariosHtml() {
    var label;
    if (state.scenariosPending) {
      label = SCENARIOS_BUSY;
    } else if (state.scenariosLoaded) {
      label = SCENARIOS_REFRESH;
    } else {
      label = SCENARIOS_SHOW;
    }
    var disabled = state.scenariosPending ? ' disabled' : '';
    var error = state.scenariosError
      ? '<p class="sop-scenarios-error" role="alert" data-testid="sop-scenarios-error">' +
        esc(state.scenariosError) + '</p>' +
        '<button type="button" class="btn btn-secondary sop-scenarios-retry" data-testid="sop-scenarios-retry">Retry</button>'
      : '';
    var content = state.scenariosAnswer ? scenariosAnswerHtml(state.scenariosAnswer) : '';
    return (
      '<section class="sop-card sop-scenarios" data-testid="sop-scenarios" aria-label="' +
      esc(SCENARIOS_TITLE) + '">' +
      '<div class="sop-scenarios-head">' +
      '<h2 class="sop-card-title">' + esc(SCENARIOS_TITLE) + '</h2>' +
      '<button type="button" class="btn btn-secondary sop-scenarios-show" data-testid="sop-scenarios-show"' +
      disabled + '>' +
      esc(label) + '</button>' +
      '</div>' +
      error + content +
      '</section>'
    );
  }

  // The answer: the heading, which horizon it covers, the table —
  // the Plan row from the baseline, then one row per scenario in the
  // answer's order — and, when scenarios_total is above the number of
  // rows, the "more than shown" note. With no scenarios the empty
  // note takes the table's place and the Plan row is not shown.
  function scenariosAnswerHtml(answer) {
    var horizon = asNumber(answer.horizon_months);
    var heading =
      'Over ' +
      (isFinite(horizon) ? String(Math.round(horizon)) : EM_DASH) +
      ' months, compared with the plan';
    var headingHtml =
      '<p class="sop-scenarios-heading" data-testid="sop-scenarios-heading">' +
      esc(heading) + '</p>';
    var scenarios = Array.isArray(answer.scenarios) ? answer.scenarios : [];
    if (scenarios.length === 0) {
      return (
        headingHtml +
        '<p class="sop-scenarios-empty" data-testid="sop-scenarios-empty">No saved scenarios yet. Save one on the <a class="sop-scenarios-link" href="#/scenario">Scenario screen</a>.</p>'
      );
    }
    var rows = [planRowHtml(answer.baseline)];
    for (var i = 0; i < scenarios.length; i++) {
      rows.push(scenarioRowHtml(scenarios[i]));
    }
    var total = asNumber(answer.scenarios_total);
    var more =
      isFinite(total) && total > scenarios.length
        ? '<p class="sop-scenarios-more" data-testid="sop-scenarios-more">Showing the newest ' +
          scenarios.length + ' of ' + Math.round(total) + ' saved scenarios.</p>'
        : '';
    return (
      headingHtml +
      '<div class="sop-scenarios-region" role="region" aria-label="' +
      esc(SCENARIOS_TITLE) + ' comparison">' +
      '<table class="sop-scenarios-table" data-testid="sop-scenarios-table">' +
      '<thead><tr>' +
      '<th scope="col">Scenario</th>' +
      '<th class="sop-th-num" scope="col">Demand value</th>' +
      '<th class="sop-th-num" scope="col">Change</th>' +
      '<th class="sop-th-num" scope="col">Total spend</th>' +
      '<th class="sop-th-num" scope="col">Change</th>' +
      '<th class="sop-th-num" scope="col">Months over budget</th>' +
      '<th class="sop-th-num" scope="col">Months short with plan</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>' +
      more
    );
  }

  // The Plan row: the baseline's figures, whole dollars; its change
  // cells read an em dash — the plan is what the scenarios compare
  // against, not the other way round.
  function planRowHtml(baseline) {
    var b = baseline && typeof baseline === 'object' ? baseline : {};
    return (
      '<tr class="sop-scenarios-plan">' +
      '<td class="sop-scenarios-name">' + esc('Plan') + '</td>' +
      '<td class="sop-scenarios-money">' + esc(wholeDollars(b.demand_value)) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(EM_DASH) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(wholeDollars(b.total_spend)) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(EM_DASH) + '</td>' +
      '<td class="sop-scenarios-num">' + esc(wholeNumber(b.months_over_budget)) + '</td>' +
      '<td class="sop-scenarios-num">' + esc(wholeNumber(b.months_short_planned)) + '</td>' +
      '</tr>'
    );
  }

  // One scenario's levers that are set — a lever is set when it
  // carries a usable number: "Service level 95.0%", "Demand × 1.50",
  // "Lead time × 1.20"; without a lever set, "Same as the plan".
  function leversText(scenario) {
    var parts = [];
    if (isUsable(scenario.service_level)) {
      parts.push('Service level ' + (asNumber(scenario.service_level) * 100).toFixed(1) + '%');
    }
    if (isUsable(scenario.demand_multiplier)) {
      parts.push('Demand \u00d7 ' + asNumber(scenario.demand_multiplier).toFixed(2));
    }
    if (isUsable(scenario.lead_time_multiplier)) {
      parts.push('Lead time \u00d7 ' + asNumber(scenario.lead_time_multiplier).toFixed(2));
    }
    return parts.length > 0 ? parts.join(' ' + MIDDLE_DOT + ' ') : SCENARIOS_SAME_AS_PLAN;
  }

  // One row per scenario, in the answer's order: the name with its
  // levers below it, the figures in whole dollars and the deltas
  // signed — or, with an error set, the name and "Could not be
  // compared: <error>" across the figure cells. A malformed row
  // renders as an unknown scenario and nothing throws.
  function scenarioRowHtml(scenario) {
    var s = scenario && typeof scenario === 'object' ? scenario : {};
    var name = nonEmptyString(s.name) || EM_DASH;
    var nameCell =
      '<td class="sop-scenarios-name">' +
      esc(name) +
      '<div class="sop-scenarios-levers" data-testid="sop-scenarios-levers">' +
      esc(leversText(s)) +
      '</div>' +
      '</td>';
    if (s.error !== null && s.error !== undefined) {
      var errorText = typeof s.error === 'string' ? s.error : String(s.error);
      return (
        '<tr class="sop-scenarios-bad">' +
        nameCell +
        '<td class="sop-scenarios-bad-cell" colspan="6">' +
        esc('Could not be compared: ' + errorText) +
        '</td>' +
        '</tr>'
      );
    }
    return (
      '<tr>' +
      nameCell +
      '<td class="sop-scenarios-money">' + esc(wholeDollars(s.demand_value)) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(deltaDollars(s.demand_value_delta)) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(wholeDollars(s.total_spend)) + '</td>' +
      '<td class="sop-scenarios-money">' + esc(deltaDollars(s.total_spend_delta)) + '</td>' +
      '<td class="sop-scenarios-num">' + esc(wholeNumber(s.months_over_budget)) + '</td>' +
      '<td class="sop-scenarios-num">' + esc(wholeNumber(s.months_short_planned)) + '</td>' +
      '</tr>'
    );
  }

  /* ------------------------------- events ------------------------------ */

  // The section's own click on the host's root element, after the
  // guard on the event's target: the Compare/Refresh button's
  // branch, unchanged, then the Retry button's branch, which
  // re-sends the comparison after a failed read.
  function onRootClick(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }
    if (target.closest('[data-testid="sop-scenarios-show"]')) {
      loadScenarios();
      return;
    }
    if (target.closest('[data-testid="sop-scenarios-retry"]')) {
      // The Retry: the failed comparison, sent again.
      loadScenarios();
      return;
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render, chosenMonths, wholeNumber,
  // wholeDollars, deltaDollars and isUsable to module variables of
  // the same names, then add the module's own click listener to the
  // host's root element.
  function attach(host) {
    render = host.render;
    chosenMonths = host.chosenMonths;
    wholeNumber = host.wholeNumber;
    wholeDollars = host.wholeDollars;
    deltaDollars = host.deltaDollars;
    isUsable = host.isUsable;
    host.rootEl.addEventListener('click', onRootClick);
  }

  // The section's part of the view's reset: the sequence moves on
  // by one and the four state fields blank with the values the
  // view's reset used. It does not render.
  function reset() {
    scenariosSeq += 1;
    state.scenariosAnswer = null;
    state.scenariosError = null;
    state.scenariosLoaded = false;
    state.scenariosPending = false;
  }

  // The view lists its panels by name and looks this one up as
  // "scenarios". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.SopPanels = global.SopPanels || {};
  if (!global.SopPanels.scenarios) {
    global.SopPanels.scenarios = {
      attach: attach,
      render: scenariosHtml,
      reset: reset,
    };
  }
})(window);
