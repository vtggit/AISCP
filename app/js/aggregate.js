// AIERP planner screen — the Aggregate planning view (#/aggregate).
//
// #/aggregate is the read-only roll-forward: one block per site group,
// in the order GET /api/aggregate/projection returns them, each block
// labelled with the group's site code and showing the group's monthly
// buckets as columns — the rows Projected demand, Projected supply and
// Projected on-hand, in whole units or whole dollars per the toggle
// (on-hand has no dollar figure and reads as an em dash in dollars
// mode). A bucket the server marks projected_shortfall is flagged as a
// shortfall, and a bucket whose on-hand is at least the
// projected-excess multiple times its demand is flagged as excess;
// each flagged cell carries a leading
// marker (\u25bc shortfall, \u25b2 excess, drawn by CSS ::before so the
// figure is untouched) and the accessible name "Projected shortfall:
// <figure>" / "Projected excess: <figure>" in aria-label and title \u2014
// the figure is the units figure, so the name keeps its meaning while
// the cell reads as an em dash in dollars mode.
//
// The plan control ([data-testid="aggregate-plan-toggle"], "As is" by
// default / "With planned orders") re-renders the loaded answer
// without a new request: the on-hand rows become "Planned receipts"
// (planned_receipts_units, or planned_receipts_value as whole dollars
// in dollars mode) and "Planned on-hand" (planned_on_hand_units, an
// em dash in dollars mode as on-hand is today). The Planned on-hand
// cell carries the shortfall flag when the server marks
// planned_shortfall, and the excess flag when it is not short, the
// bucket's projected_demand_units is above zero and the planned
// on-hand is at least the projected-excess multiple times that demand
// \u2014 the same markers,
// classes, data-testids and accessible names as the as-is flags, the
// figure the planned on-hand in units, and the as-is on-hand flags
// never show in this view. A bucket whose planned fields are missing
// or not numbers reads an em dash in the planned cells and is never
// flagged. In the planned view a note under the legend
// ([data-testid="aggregate-plan-note"]) explains the planned orders;
// it does not show in As is. Below the controls a legend
// ([data-testid="aggregate-legend"]) gives each flag its swatch and
// plain-language meaning, shown whenever the grid has groups; above
// zero, each group notes the item-sites without a unit cost, excluded
// from the dollar figures.
//
// The months control ([data-testid="aggregate-months"], 3/6/9/12,
// default 6) re-fetches on change; the units/dollars toggle
// ([data-testid="aggregate-unit-toggle"]) switches the figures without
// a request, and the plan control switches the rows the same way \u2014
// the choice is kept across months re-fetches, and the select
// re-syncs to the state after every render. While a fetch is out a
// skeleton shows and the controls are disabled; every projection
// answer that is not the newest
// fetch's is ignored (a request sequence guard), so only the latest
// fetch's answer is rendered. Before any successful load — and on a
// load that returns no groups — the shared empty state shows alone
// in the body region, filling it and centred in it: its heading
// "Nothing to project yet", its sentence and its link to the Order
// plan; a failed load (or a malformed, non-object payload) shows an
// inline error with a Retry that re-fetches the current months, the
// line Shared.loadErrorText writes from "the projection" and the
// read's
// own message when it carries one — a malformed answer, which
// carries no message, reads "Couldn't load the projection."
//
// The scenario control ([data-testid="aggregate-scenario"], "Baseline"
// by default) offers one option per saved scenario, in the order
// GET /api/scenarios returns them: the option value the scenario's
// id, the text its name, inserted as text never HTML. The list is
// fetched once when the view activates; a failed or malformed answer
// leaves only "Baseline" and the grid keeps working. Choosing a
// scenario re-fetches the projection with each of that scenario's
// levers that is not null appended after months (service_level,
// demand_multiplier, lead_time_multiplier); choosing "Baseline"
// re-fetches with months only. The choice is kept when months
// changes (the re-fetch carries the same levers), Figures and Plan
// still switch without a request, and the select is disabled while a
// fetch is out and re-synced after every render like the other
// controls. While a scenario is chosen, a caption under the controls
// ([data-testid="aggregate-scenario-caption"]) names it and its
// levers: "Scenario: <name> \u2014 service level <p>%, demand <\u00b1q>%,
// lead time <\u00b1r>%", p the service level times 100 and q/r the
// multipliers minus one, times 100, each at most two decimals, a
// null lever left out; with Baseline no caption. A 422 from the
// projection shows the inline error with its Retry, the error text
// the server's detail string when there is one. Sign-out resets the
// choice to Baseline.
//
// The projected-excess multiple the excess flag and the legend's
// excess line use is a setting of its own,
// aggregate.projected_excess_multiple: the view reads GET
// /api/settings once per activation, before the saved-scenario read,
// and takes the entry's value when it is a finite number above zero
// \u2014 before any read has answered, on a failed read and on an
// entry whose value is not one, the multiple in force is the default
// the setting registers. The read is guarded by its own request
// sequence like the projection's, and a sign-out moves that sequence
// on and puts the multiple back to the default.
//
// Between the legend and notes and the site grid, the "Spend vs
// budget" and "What to defer" blocks are the spend panel's
// (app/js/aggregate-spend.js; see "Panels" at the end of this
// header).
//
// Directly under the "What to defer" block, the "Release to ERP"
// panel ([data-testid="aggregate-release"]) is the release panel's
// (app/js/aggregate-release.js; see "Panels" at the end of this
// header).
//
// The view activates and fetches only once the signed-in shell is
// visible: the pre-sign-in activation (the shell shows the view named
// by the hash before Auth.bootstrap has completed) renders the
// controls and the empty state but sends no request, and a
// MutationObserver on #app runs the first load when sign-in shows the
// shell. The controls survive every innerHTML re-render: the events
// are delegated on #aggregate-root (change and click, bound once at
// boot) and the handlers mutate only module state and trigger a
// single render().
//
// Every string from the API is HTML-escaped before it reaches the
// page; colours, radii and steps come from app/css/tokens.css via
// app/css/aggregate.css.
//
// Panels: a block can live in a module of its own — a panel —
// registered on window.AggregatePanels under its name. The view's
// are, in the order of PANEL_NAMES, ['spend', 'release'], the spend
// panel (app/js/aggregate-spend.js, the two blocks above) and the
// release panel (app/js/aggregate-release.js, the block above). At
// boot the view attaches each panel whose script loaded, with one
// host object: the view's root element as rootEl, and the view's
// state, render, projectionQuery and wholeDollars. A panel whose
// script did not load is left out, and the rest of the screen works
// without it. The panels' blocks render where the two blocks stood
// — between the legend and notes and the site grid — and the view
// calls each attached panel's load(query) with exactly the
// projection's query string on every projection fetch, and its
// reset() on sign-out, before it renders. A panel listens on the
// root for the events of its own controls. Two hooks are optional:
// activate() — the view calls it once per activation, after the
// saved-scenario read and before the projection fetch — and
// planChanged() — the view calls it when the plan view or the
// chosen scenario changes, before it renders or fetches.
(function (global) {
  'use strict';

  var PROJECTION_PATH = '/api/aggregate/projection';
  var SCENARIOS_PATH = '/api/scenarios';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the projection';
  // The texts of the shared empty state the body region shows before
  // any load and on a load that returns no groups: the state's
  // heading, its sentence and its link back to the Order plan.
  var EMPTY_TITLE = 'Nothing to project yet';
  var EMPTY_TEXT =
    'A site appears here, with its demand, supply and on-hand month by month, once the Order plan has a recommendation for one of its items.';
  var EMPTY_LINK = { href: '#/orders', label: 'Open the Order plan' };
  var EM_DASH = '\u2014';
  var ARROW_DOWN = '\u25bc'; // \u25bc the shortfall marker
  var ARROW_UP = '\u25b2'; // \u25b2 the excess marker
  var TIMES = '\u00d7'; // \u00d7 the excess rule ("at least 3\u00d7")
  var MONTH_OPTIONS = [3, 6, 9, 12];
  var DEFAULT_MONTHS = 6;

  // The metric rows of each plan view, in order; valueKey is the
  // dollar figure the server carries for the same bucket (on-hand and
  // planned on-hand have none: an em dash in dollars mode). The
  // "flags" key names which on-hand flags the row carries: 'as-is'
  // the projected on-hand flags, 'planned' the planned on-hand flags,
  // and null for the demand and supply rows.
  var METRICS_AS_IS = [
    {
      label: 'Projected demand',
      unitsKey: 'projected_demand_units',
      valueKey: 'projected_demand_value',
      flags: null,
    },
    {
      label: 'Projected supply',
      unitsKey: 'projected_supply_units',
      valueKey: 'projected_supply_value',
      flags: null,
    },
    {
      label: 'Projected on-hand',
      unitsKey: 'projected_on_hand_units',
      valueKey: null,
      flags: 'as-is',
    },
  ];

  var METRICS_PLANNED = [
    {
      label: 'Projected demand',
      unitsKey: 'projected_demand_units',
      valueKey: 'projected_demand_value',
      flags: null,
    },
    {
      label: 'Projected supply',
      unitsKey: 'projected_supply_units',
      valueKey: 'projected_supply_value',
      flags: null,
    },
    {
      label: 'Planned receipts',
      unitsKey: 'planned_receipts_units',
      valueKey: 'planned_receipts_value',
      flags: null,
    },
    {
      label: 'Planned on-hand',
      unitsKey: 'planned_on_hand_units',
      valueKey: null,
      flags: 'planned',
    },
  ];

  // The projected-excess multiple: how many times a month's projected
  // demand the on-hand must reach before the screen flags the month
  // as excess. The view reads it from the setting
  // EXCESS_MULTIPLE_KEY (GET /api/settings, once per activation);
  // while no read has answered and after a failed read, the multiple
  // in force is DEFAULT_EXCESS_MULTIPLE, the default the setting
  // registers.
  var SETTINGS_PATH = '/api/settings';
  var EXCESS_MULTIPLE_KEY = 'aggregate.projected_excess_multiple';
  var DEFAULT_EXCESS_MULTIPLE = 3; // the setting's registered default

  var state = {
    months: DEFAULT_MONTHS,
    unit: 'units', // 'units' | 'dollars'
    plan: 'as-is', // 'as-is' | 'planned'
    scenarioId: '', // the chosen saved scenario ('' = Baseline)
    excessMultiple: DEFAULT_EXCESS_MULTIPLE, // the projected-excess multiple in force
    groups: null, // the newest good payload (an array of groups)
    loading: false,
    error: null, // { status, message }
  };
  // The request sequence: every projection answer that is not the
  // newest fetch's is ignored, so a stale response can never change
  // what is rendered.
  var seq = 0;

  // The saved-scenario list the Scenario control offers: the fetched
  // rows (held so a choice can be re-read across renders) and their
  // own request sequence, guarded like the projection's.
  var scenarioRows = [];
  var scenarioSeq = 0;
  // The settings read's own request sequence, guarded like the
  // projection's: an answer or a failure that is no longer the
  // newest read's is dropped.
  var settingsSeq = 0;

  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the root and its tables

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;
  // Whole numbers with thousands separators (10460.7 -> "10,461");
  // a missing or non-numeric value renders as an em dash.
  var wholeNumber = window.Shared.wholeNumber;

  // Whole dollars with thousands separators (10460.7 -> "$10,461").
  var wholeDollars = window.Shared.moneyLabel;

  // One grid cell: the bucket's figure for the metric in the unit the
  // toggle shows; on-hand has no dollar figure (an em dash in dollars
  // mode).
  function cellText(bucket, metric) {
    if (state.unit === 'dollars') {
      if (metric.valueKey === null) {
        return EM_DASH;
      }
      return wholeDollars(bucket[metric.valueKey]);
    }
    return wholeNumber(bucket[metric.unitsKey]);
  }

  // The on-hand flags of a bucket: a shortfall when the server marks
  // it (the rolled on-hand is below zero), an excess when the on-hand
  // is at least the projected-excess multiple times the demand of the
  // same bucket.
  function onHandFlags(bucket) {
    var demand = isNumber(bucket.projected_demand_units) ? bucket.projected_demand_units : 0;
    var onHand = isNumber(bucket.projected_on_hand_units) ? bucket.projected_on_hand_units : 0;
    var shortfall = bucket.projected_shortfall === true;
    return {
      shortfall: shortfall,
      excess:
        !shortfall && demand > 0 && onHand >= state.excessMultiple * demand,
    };
  }

  // The planned on-hand flags of a bucket: a shortfall when the server
  // marks planned_shortfall, an excess when it is not short, the
  // bucket's projected_demand_units is above zero and the planned
  // on-hand is at least the projected-excess multiple times that
  // demand. A bucket whose
  // planned on-hand is missing or not a number is never flagged.
  function plannedOnHandFlags(bucket) {
    var hasPlannedOnHand = isNumber(bucket.planned_on_hand_units);
    var demand = isNumber(bucket.projected_demand_units) ? bucket.projected_demand_units : 0;
    var shortfall = bucket.planned_shortfall === true && hasPlannedOnHand;
    return {
      shortfall: shortfall,
      excess:
        !shortfall &&
        hasPlannedOnHand &&
        demand > 0 &&
        bucket.planned_on_hand_units >= state.excessMultiple * demand,
    };
  }

  // The accessible name a flagged on-hand cell carries (aria-label and
  // title): "Projected shortfall: -150" / "Projected excess: 300". The
  // figure is the units figure \u2014 in dollars mode the cell itself reads
  // as an em dash, but the name keeps the units figure.
  function flagCellAttrs(kind, figure) {
    var note = kind + figure;
    return ' aria-label="' + esc(note) + '" title="' + esc(note) + '"';
  }

  /* ------------------------------ markup ------------------------------ */

  // The Scenario control's options: "Baseline" (the empty value, the
  // default) first, then one option per fetched saved scenario in the
  // order GET /api/scenarios returned them — the id as value, the
  // name as text (escaped, so a hostile name is text never HTML).
  function scenarioOptionsHtml() {
    var html = '<option value="">Baseline</option>';
    for (var i = 0; i < scenarioRows.length; i++) {
      var row = scenarioRows[i];
      html += '<option value="' + esc(row.id) + '">' + esc(row.name) + '</option>';
    }
    return html;
  }

  function controlsHtml() {
    var disabled = state.loading ? ' disabled' : '';
    var monthsOptions = '';
    for (var i = 0; i < MONTH_OPTIONS.length; i++) {
      var months = MONTH_OPTIONS[i];
      monthsOptions += '<option value="' + months + '">' + months + ' months</option>';
    }
    return (
      '<div class="ag-controls" data-testid="aggregate-controls">' +
      '<div class="ag-field">' +
      '<label class="ag-label" for="ag-months">Months</label>' +
      '<select class="ag-select" id="ag-months" data-testid="aggregate-months"' + disabled + '>' +
      monthsOptions +
      '</select>' +
      '</div>' +
      '<div class="ag-field">' +
      '<label class="ag-label" for="ag-unit">Figures</label>' +
      '<select class="ag-select" id="ag-unit" data-testid="aggregate-unit-toggle"' + disabled + '>' +
      '<option value="units">Units</option>' +
      '<option value="dollars">Dollars</option>' +
      '</select>' +
      '</div>' +
      '<div class="ag-field">' +
      '<label class="ag-label" for="ag-plan">Plan</label>' +
      '<select class="ag-select" id="ag-plan" data-testid="aggregate-plan-toggle"' + disabled + '>' +
      '<option value="as-is">As is</option>' +
      '<option value="planned">With planned orders</option>' +
      '</select>' +
      '</div>' +
      '<div class="ag-field">' +
      '<label class="ag-label" for="ag-scenario">Scenario</label>' +
      '<select class="ag-select" id="ag-scenario" data-testid="aggregate-scenario"' + disabled + '>' +
      scenarioOptionsHtml() +
      '</select>' +
      '</div>' +
      '</div>'
    );
  }

  // The legend: one swatch and label per flag, in the same tokens the
  // cells use. Shown below the controls whenever the grid has groups.
  function legendHtml() {
    return (
      '<div class="ag-legend" data-testid="aggregate-legend">' +
      '<span class="ag-legend-item">' +
      '<span class="ag-legend-swatch ag-legend-shortfall" aria-hidden="true">' +
        ARROW_DOWN +
      '</span>' +
      'Shortfall: projected on-hand below zero' +
      '</span>' +
      '<span class="ag-legend-item">' +
      '<span class="ag-legend-swatch ag-legend-excess" aria-hidden="true">' +
        ARROW_UP +
      '</span>' +
      'Excess: on-hand at least ' +
      esc(String(state.excessMultiple)) +
      TIMES +
      ' the month\'s demand' +
      '</span>' +
      '</div>'
    );
  }

  // The plan note: what "With planned orders" means for the figures.
  // Shown under the legend, in the planned view only.
  function planNoteHtml() {
    return (
      '<p class="ag-plan-note" data-testid="aggregate-plan-note">' +
      'Planned orders: at each monthly review, an item-site whose stock position is below its reorder point plus that month\'s demand orders up to that level, arriving after its lead time.</p>'
    );
  }


  // A lever figure rounded to at most two decimals, trailing zeros
  // dropped (98 -> "98", 19.5 -> "19.5", 19.999999 -> "20").
  function percentFigure(value) {
    return String(Math.round(value * 100) / 100);
  }

  // A signed lever figure for the caption: "+20", "-15", "+0".
  function signedPercentFigure(value) {
    var rounded = Math.round(value * 100) / 100;
    return (rounded < 0 ? '' : '+') + String(rounded);
  }

  // The scenario caption: the line under the controls naming the
  // chosen scenario and its levers — "Scenario: Peak +20% \u2014 service
  // level 98%, demand +20%" — a null lever left out, the name escaped
  // to text. No caption while Baseline is chosen.
  function scenarioCaptionHtml() {
    var scenario = findScenario(state.scenarioId);
    if (!scenario) {
      return '';
    }
    var parts = [];
    if (isNumber(scenario.service_level)) {
      parts.push('service level ' + percentFigure(scenario.service_level * 100) + '%');
    }
    if (isNumber(scenario.demand_multiplier)) {
      parts.push('demand ' + signedPercentFigure((scenario.demand_multiplier - 1) * 100) + '%');
    }
    if (isNumber(scenario.lead_time_multiplier)) {
      parts.push('lead time ' + signedPercentFigure((scenario.lead_time_multiplier - 1) * 100) + '%');
    }
    var text =
      'Scenario: ' +
      scenario.name +
      (parts.length ? ' ' + EM_DASH + ' ' + parts.join(', ') : '');
    return (
      '<p class="ag-scenario-caption" data-testid="aggregate-scenario-caption">' +
      esc(text) +
      '</p>'
    );
  }

  function skeletonHtml() {
    return (
      '<div class="ag-skel-wrap" data-testid="aggregate-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel ag-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml() {
    return (
      '<div class="ag-error" role="alert" data-testid="aggregate-error">' +
      '<p class="ag-error-msg" data-testid="aggregate-error-msg">' + esc(state.error.message) + '</p>' +
      '<button type="button" class="btn btn-secondary ag-retry" data-testid="aggregate-retry">Retry</button>' +
      '</div>'
    );
  }

  // The shared empty state the body region shows before any load or
  // on a load that returned no groups: Shared.emptyStateHtml with the
  // state's test id, its heading, its sentence and its link.
  function emptyHtml() {
    return window.Shared.emptyStateHtml({
      testid: 'aggregate-empty',
      title: EMPTY_TITLE,
      text: EMPTY_TEXT,
      link: EMPTY_LINK,
    });
  }

  function exclusionNote(count) {
    if (count <= 0) {
      return '';
    }
    return (
      '<p class="ag-exclusion" data-testid="aggregate-exclusion-note">' +
      wholeNumber(count) +
      ' item-site' +
      (count === 1 ? ' is' : 's are') +
      ' excluded from the dollar figures.</p>'
    );
  }

  function groupHtml(group) {
    var key =
      group && typeof group === 'object' && group.group && typeof group.group === 'object'
        ? group.group
        : {};
    var code = typeof key.code === 'string' ? key.code : '';
    var buckets = group && Array.isArray(group.buckets) ? group.buckets : [];
    var withoutCost =
      group && isNumber(group.item_sites_without_unit_cost)
        ? Math.round(group.item_sites_without_unit_cost)
        : 0;

    var head = '<tr><th scope="col" class="ag-corner">Month</th>';
    for (var i = 0; i < buckets.length; i++) {
      var headBucket = buckets[i] && typeof buckets[i] === 'object' ? buckets[i] : {};
      head +=
        '<th scope="col" class="ag-num">' +
        esc(typeof headBucket.month === 'string' ? headBucket.month : '') +
        '</th>';
    }
    head += '</tr>';

    var body = '';
    var metrics = state.plan === 'planned' ? METRICS_PLANNED : METRICS_AS_IS;
    for (var m = 0; m < metrics.length; m++) {
      var metric = metrics[m];
      var row = '<tr><th scope="row" class="ag-rowhead">' + metric.label + '</th>';
      for (var j = 0; j < buckets.length; j++) {
        var bucket = buckets[j] && typeof buckets[j] === 'object' ? buckets[j] : {};
        var cellClass = 'ag-num';
        var cellTestId = '';
        var cellFlagAttrs = '';
        if (metric.flags === 'as-is') {
          var flags = onHandFlags(bucket);
          var onHandFigure = wholeNumber(bucket.projected_on_hand_units);
          if (flags.shortfall) {
            cellClass += ' ag-cell-shortfall';
            cellTestId = ' data-testid="aggregate-shortfall"';
            cellFlagAttrs = flagCellAttrs('Projected shortfall: ', onHandFigure);
          } else if (flags.excess) {
            cellClass += ' ag-cell-excess';
            cellTestId = ' data-testid="aggregate-excess"';
            cellFlagAttrs = flagCellAttrs('Projected excess: ', onHandFigure);
          }
        } else if (metric.flags === 'planned') {
          var plannedFlags = plannedOnHandFlags(bucket);
          var plannedFigure = wholeNumber(bucket.planned_on_hand_units);
          if (plannedFlags.shortfall) {
            cellClass += ' ag-cell-shortfall';
            cellTestId = ' data-testid="aggregate-shortfall"';
            cellFlagAttrs = flagCellAttrs('Projected shortfall: ', plannedFigure);
          } else if (plannedFlags.excess) {
            cellClass += ' ag-cell-excess';
            cellTestId = ' data-testid="aggregate-excess"';
            cellFlagAttrs = flagCellAttrs('Projected excess: ', plannedFigure);
          }
        }
        row +=
          '<td class="' +
          cellClass +
          '"' +
          cellTestId +
          cellFlagAttrs +
          '>' +
          esc(cellText(bucket, metric)) +
          '</td>';
      }
      row += '</tr>';
      body += row;
    }

    return (
      '<section class="ag-group" data-testid="aggregate-group" aria-label="Site ' + esc(code) + '">' +
      '<h2 class="ag-group-title">' + esc(code) + '</h2>' +
      '<div class="ag-table-wrap">' +
      '<table class="ag-table">' +
      '<thead>' + head + '</thead>' +
      '<tbody>' + body + '</tbody>' +
      '</table>' +
      '</div>' +
      exclusionNote(withoutCost) +
      '</section>'
    );
  }

  function gridHtml() {
    var html = '';
    for (var i = 0; i < state.groups.length; i++) {
      var group = state.groups[i] && typeof state.groups[i] === 'object' ? state.groups[i] : {};
      html += groupHtml(group);
    }
    return '<div class="ag-grid" data-testid="aggregate-grid">' + html + '</div>';
  }

  // The body region: skeleton while a fetch is out, the inline error
  // (with its Retry) on a failure, the empty state before any load or
  // on a load that returned no groups, and the grid otherwise — all
  // at the height of what they hold, inside the column's one bounded
  // scroll box: the region does not scroll down by itself, the view
  // owns the height and the document never does.
  // While it holds the state, the region also carries the class
  // is-empty: the state is Shared.emptyStateHtml's, and its
  // fill-and-centre rules (app.css) reach it only when the region is
  // a flex column, which app/css/aggregate.css gives it while
  // is-empty.
  function bodyHtml() {
    var content;
    var isEmpty = false;
    if (state.loading) {
      content = skeletonHtml();
    } else if (state.error) {
      content = errorHtml();
    } else if (!state.groups || state.groups.length === 0) {
      content = emptyHtml();
      isEmpty = true;
    } else {
      content = gridHtml();
    }
    return '<div class="ag-grid-region' + (isEmpty ? ' is-empty' : '') + '">' + content + '</div>';
  }

  function draw() {
    if (!rootEl) {
      return;
    }
    // A choice that outlived the fetched list (a row left it) goes
    // back to Baseline before the caption and the options are built.
    dropStaleScenarioChoice();
    // The caption shows below the controls while a scenario is chosen,
    // whatever the grid shows; the legend follows it, below the
    // controls, whenever the grid has groups — never with the
    // skeleton, the error or the empty state; the plan note follows
    // the legend, in the planned view only.
    var hasGroups =
      !state.loading && !state.error && !!state.groups && state.groups.length > 0;
    rootEl.innerHTML =
      controlsHtml() +
      scenarioCaptionHtml() +
      (hasGroups ? legendHtml() : '') +
      (hasGroups && state.plan === 'planned' ? planNoteHtml() : '') +
      panelsHtml() +
      bodyHtml();
    // The selects were just replaced: re-sync them to the module
    // state so a re-render never resets a control the user chose.
    var monthsEl = rootEl.querySelector('[data-testid="aggregate-months"]');
    if (monthsEl) {
      monthsEl.value = String(state.months);
    }
    var unitEl = rootEl.querySelector('[data-testid="aggregate-unit-toggle"]');
    if (unitEl) {
      unitEl.value = state.unit;
    }
    var planEl = rootEl.querySelector('[data-testid="aggregate-plan-toggle"]');
    if (planEl) {
      planEl.value = state.plan;
    }
    var scenarioEl = rootEl.querySelector('[data-testid="aggregate-scenario"]');
    if (scenarioEl) {
      scenarioEl.value = state.scenarioId;
    }
  }

  function render() {
    if (!rootEl) {
      return;
    }
    if (redraw) {
      redraw(draw);
    } else {
      draw();
    }
  }

  // The fetched row the control's value names, or null (Baseline, or
  // an id the fetched list does not offer).
  function findScenario(id) {
    if (id === '') {
      return null;
    }
    for (var i = 0; i < scenarioRows.length; i++) {
      if (scenarioRows[i].id === id) {
        return scenarioRows[i];
      }
    }
    return null;
  }

  // A choice whose row left the fetched list goes back to Baseline.
  function dropStaleScenarioChoice() {
    if (state.scenarioId !== '' && findScenario(state.scenarioId) === null) {
      state.scenarioId = '';
    }
  }

  // GET /api/scenarios, once per activation, guarded by its own
  // sequence: a failed or malformed answer leaves the control on
  // "Baseline" only, and a choice that outlived the answer goes back
  // to Baseline — the grid keeps working either way.
  function fetchScenarios() {
    scenarioSeq += 1;
    var mySeq = scenarioSeq;
    return global.Api.get(SCENARIOS_PATH).then(
      function (payload) {
        if (mySeq !== scenarioSeq) {
          return; // a newer list fetch was started: this answer is stale
        }
        var rows = [];
        if (Array.isArray(payload)) {
          for (var i = 0; i < payload.length; i++) {
            var row = payload[i];
            if (
              row &&
              typeof row === 'object' &&
              typeof row.id === 'string' &&
              row.id !== '' &&
              typeof row.name === 'string'
            ) {
              rows.push(row);
            }
          }
        }
        scenarioRows = rows;
        dropStaleScenarioChoice();
        render();
      },
      function (error) {
        if (mySeq !== scenarioSeq) {
          return;
        }
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        scenarioRows = [];
        dropStaleScenarioChoice();
        render();
      }
    );
  }

  // The projected-excess multiple a settings answer carries: the
  // value of the entry whose key is EXCESS_MULTIPLE_KEY, when that
  // value is a finite number above zero (isNumber) \u2014 the default
  // while the answer is not an array, has no such entry, or the value
  // is a string, zero, below zero, null or a boolean.
  function excessMultipleFrom(payload) {
    if (Array.isArray(payload)) {
      for (var i = 0; i < payload.length; i++) {
        var entry = payload[i];
        if (entry && typeof entry === 'object' && entry.key === EXCESS_MULTIPLE_KEY) {
          var value = entry.value;
          if (isNumber(value) && value > 0) {
            return value;
          }
        }
      }
    }
    return DEFAULT_EXCESS_MULTIPLE;
  }

  // GET /api/settings, once per activation, guarded by its own
  // sequence: an answer sets the projected-excess multiple from the
  // setting's entry and renders, a 401 is the global auth flow's
  // (the sign-out), and any other failure puts the multiple back to
  // the default and renders.
  function fetchSettings() {
    settingsSeq += 1;
    var mySeq = settingsSeq;
    return global.Api.get(SETTINGS_PATH).then(
      function (payload) {
        if (mySeq !== settingsSeq) {
          return; // a newer read was started: this answer is stale
        }
        state.excessMultiple = excessMultipleFrom(payload);
        render();
      },
      function (error) {
        if (mySeq !== settingsSeq) {
          return;
        }
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        state.excessMultiple = DEFAULT_EXCESS_MULTIPLE;
        render();
      }
    );
  }

  /* ------------------------------- fetch ------------------------------- */

  // The projection's query string: months first, then each of the
  // chosen scenario's levers that is not null, in the order
  // service_level, demand_multiplier, lead_time_multiplier — Baseline
  // sends months only.
  function projectionQuery() {
    var query = '?months=' + state.months;
    var scenario = findScenario(state.scenarioId);
    if (scenario) {
      if (isNumber(scenario.service_level)) {
        query += '&service_level=' + encodeURIComponent(scenario.service_level);
      }
      if (isNumber(scenario.demand_multiplier)) {
        query += '&demand_multiplier=' + encodeURIComponent(scenario.demand_multiplier);
      }
      if (isNumber(scenario.lead_time_multiplier)) {
        query += '&lead_time_multiplier=' + encodeURIComponent(scenario.lead_time_multiplier);
      }
    }
    return query;
  }

  function load() {
    var query = projectionQuery(); // the string every fetch carries
    state.loading = true;
    state.error = null;
    seq += 1;
    var mySeq = seq;
    render();
    loadPanels(query); // the panels ride every projection fetch
    global.Api.get(PROJECTION_PATH + query).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch was started: this answer is stale
        }
        if (!Array.isArray(payload)) {
          // A malformed (non-object) payload is a failed load: the
          // inline error with its Retry, never the empty state.
          state.groups = null;
          state.loading = false;
          state.error = {
            status: 0,
            message: global.Shared.loadErrorText(LOAD_WHAT, null),
          };
          render();
          return;
        }
        state.groups = payload;
        state.loading = false;
        render();
      },
      function (error) {
        if (mySeq !== seq) {
          return;
        }
        state.loading = false;
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        state.groups = null;
        state.error = {
          status: error && isNumber(error.status) ? error.status : 0,
          message: global.Shared.loadErrorText(LOAD_WHAT, error),
        };
        render();
      }
    );
  }

  /* -------------------------------- panels ------------------------------ */

  // The names of the view's panels, in the order their blocks
  // render: a panel is a module of its own, registered on
  // window.AggregatePanels under its name (see "Panels" at the end
  // of the header).
  var PANEL_NAMES = ['spend', 'release'];
  // The panels attached at boot, in PANEL_NAMES order — a name
  // whose module did not load, or whose registration is short one
  // of the four functions, is skipped, and the rest of the screen
  // works without it.
  var panels = [];

  // Attach each panel whose script loaded, with one host object the
  // panels share: the view's root element as rootEl, and the view's
  // state, render, query and dollar-figure helpers. A panel is the
  // registration on window.AggregatePanels under its name — an
  // object with attach, render, load and reset functions (and,
  // optionally, activate and planChanged); anything else is skipped.
  function attachPanels() {
    var host = {
      rootEl: rootEl,
      state: state,
      render: render,
      projectionQuery: projectionQuery,
      wholeDollars: wholeDollars,
      passOn: redraw ? redraw.passOn : function () {},
    };
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var name = PANEL_NAMES[i];
      var panel = (global.AggregatePanels && global.AggregatePanels[name]) || null;
      if (
        !panel ||
        typeof panel.attach !== 'function' ||
        typeof panel.render !== 'function' ||
        typeof panel.load !== 'function' ||
        typeof panel.reset !== 'function'
      ) {
        continue; // a panel whose script did not load
      }
      panel.attach(host);
      panels.push(panel);
    }
  }

  // The panels' blocks, in the kept panels' order: where the two
  // blocks stood, between the legend and notes and the site grid.
  function panelsHtml() {
    var html = '';
    for (var i = 0; i < panels.length; i++) {
      html += panels[i].render();
    }
    return html;
  }

  // Every projection fetch's query string, to every kept panel: the
  // panels ride the projection, on its exact query string.
  function loadPanels(query) {
    for (var i = 0; i < panels.length; i++) {
      panels[i].load(query);
    }
  }

  // Sign-out: each kept panel clears its own blocks, before the
  // view renders.
  function resetPanels() {
    for (var i = 0; i < panels.length; i++) {
      panels[i].reset();
    }
  }

  // Once per activation, after the saved-scenario read and before
  // the projection fetch: each kept panel that has an activate()
  // runs it.
  function activatePanels() {
    for (var i = 0; i < panels.length; i++) {
      if (typeof panels[i].activate === 'function') {
        panels[i].activate();
      }
    }
  }

  // When the plan view or the chosen scenario changes, before the
  // view renders or fetches: each kept panel that has a
  // planChanged() runs it.
  function planChangedPanels() {
    for (var i = 0; i < panels.length; i++) {
      if (typeof panels[i].planChanged === 'function') {
        panels[i].planChanged();
      }
    }
  }

  /* ------------------------------- events ------------------------------ */

  // Delegation on the root: the controls are re-created by every
  // render(), but these listeners outlive them. The handlers mutate
  // only the module state and trigger a single render() (or a
  // re-fetch) — no per-control re-binding after any innerHTML.
  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'aggregate-months') {
      var months = parseInt(target.value, 10);
      if (MONTH_OPTIONS.indexOf(months) === -1) {
        return; // a value the control cannot offer
      }
      state.months = months;
      load(); // the new window re-fetches
      return;
    }
    if (testId === 'aggregate-unit-toggle') {
      if (target.value !== 'units' && target.value !== 'dollars') {
        return;
      }
      state.unit = target.value;
      render(); // the figures switch without a request
      return;
    }
    if (testId === 'aggregate-plan-toggle') {
      if (target.value !== 'as-is' && target.value !== 'planned') {
        return;
      }
      state.plan = target.value;
      planChangedPanels(); // the panel's answer belongs to the other view
      render(); // the rows switch without a request
      return;
    }
    if (testId === 'aggregate-scenario') {
      if (typeof target.value !== 'string') {
        return;
      }
      if (target.value !== '' && findScenario(target.value) === null) {
        return; // an id the control cannot offer
      }
      state.scenarioId = target.value;
      planChangedPanels(); // the panel's answer belongs to the old plan
      load(); // the scenario's levers (or the bare baseline) re-fetch
    }
  }

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="aggregate-retry"]')) {
      load(); // re-fetch the current months (and the spend with them)
    }
  }

  /* -------------------------------- boot ------------------------------- */

  function aggregateActive() {
    var section = document.getElementById('view-aggregate');
    return section ? section.classList.contains('is-active') : false;
  }

  function activate() {
    if (!rootEl) {
      return;
    }
    if (!rootEl.firstElementChild) {
      render();
    }
    var appEl = document.getElementById('app');
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the empty state stays put.
      return;
    }
    fetchSettings(); // once per activation; the default is in force until it answers
    fetchScenarios(); // once per activation; a bad answer keeps Baseline
    activatePanels(); // once per activation; a bad answer stays read-only
    load();
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    scenarioSeq += 1; // ... and so does any saved-list answer
    settingsSeq += 1; // ... and so does any settings read
    scenarioRows = [];
    state.months = DEFAULT_MONTHS;
    state.unit = 'units';
    state.plan = 'as-is';
    state.scenarioId = '';
    state.excessMultiple = DEFAULT_EXCESS_MULTIPLE;
    state.groups = null;
    state.loading = false;
    state.error = null;
    resetPanels(); // the panels clear their blocks for the next session
    render();
  }

  (function boot() {
    rootEl = document.getElementById('aggregate-root');
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('click', onRootClick);
    redraw = window.Shared.placeKeeper(rootEl, '#aggregate-root', [
      '.ag-grid .ag-table-wrap',
      '.ag-spend-wrap',
      '.ag-deferral-wrap',
      '.ag-release-wrap',
    ]);
    attachPanels(); // the panels attach before the first render
    render();

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and the aggregate view is the
    // active one, the projection loads then — the pre-sign-in
    // activation (the shell shows the hash's view before
    // Auth.bootstrap has completed) could not fetch.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && aggregateActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && aggregateActive()) {
      activate();
    }
  })();

  global.Aggregate = {
    activate: activate,
    reset: reset,
  };
})(window);
