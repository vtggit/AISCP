// AIERP planner screen — the release panel of the Aggregate
// planning view (#/aggregate): the "Release to ERP" panel, in a
// module of its own.
//
// The "Release to ERP" panel ([data-testid="aggregate-release"])
// sits directly under the "What to defer" block, and only in the
// "With planned orders" view. While a saved scenario is chosen it
// carries the baseline-only message and no controls: "Releasing
// uses the baseline plan. Switch Scenario to Baseline to release."
// Otherwise the month select ([data-testid="aggregate-release-month"],
// the current month and the next two as YYYY-MM labels on the UTC
// calendar — the server's own, which it reads the released month
// against, so a browser east or west of UTC offers its month —
// defaulting to the current month) and a real "Preview release" button
// ([data-testid="aggregate-release-preview"]) that POSTs
// /api/aggregate/release with {"month": <month>}. The answer renders
// a summary line ("<n> purchase orders, $<total_value> in total",
// the total in whole dollars from its decimal string), a table
// ([data-testid="aggregate-release-table"], scrolling within its own
// region) with one row per group — Warehouse (the warehouse code,
// else the site code), Vendor (the vendor code, else the supplier
// code), Lines (the line count), Value (whole dollars from the
// group's decimal string) and Status ("Will create" for
// would_create, "Already in ERP <order_nbr>" for exists,
// "Created <order_nbr>" for created, "Error: <error>" for error,
// empty when the outcome is null) — and, when the answer's
// unreleasable is non-empty, a note listing "<item_code> ·
// <site_code>" for each, with its reason. An answer with
// acumatica_available false carries the note "The ERP connection is
// not configured; this is the plan only." While the answer has at
// least one would_create group, a user whose roles include "admin"
// (GET /api/auth/me, once per activation) gets the "Release <k>
// purchase orders to the ERP" button ([data-testid=
// "aggregate-release-confirm"], "order" when k is 1); clicking it
// asks once more with an inline "Confirm release" / "Cancel" pair
// and nothing is sent until Confirm, which POSTs
// {"month": <month>, "confirm": true} and renders the answer the
// same way; a non-admin sees "Only an admin can release." instead
// of the button. Changing the month clears the shown answer. A
// failed request keeps the last shown answer and shows the
// server's detail inline for 409, 422, 502 and 503 and "The release
// could not be completed." for anything else. While a request is
// out the panel's controls are disabled, and a request-sequence
// guard renders only the newest answer. Choosing a different
// scenario or switching the plan view clears the shown answer the
// same way (the month select keeps its month), resets the panel's
// loading state and advances the release sequence, so a preview
// still in flight from before the change is ignored as stale.
//
// The panel's five fields live on the view's state, in the view's
// state literal: releaseMonth (the panel's month, null: the current
// month), releaseAnswer (the newest well-formed release answer),
// releaseLoading, releaseError (the release request's failure
// message) and confirmAsk (the inline Confirm release / Cancel pair
// is open).
//
// The panel registers on window.AggregatePanels under the name
// 'release', as an object with its six functions: attach(host);
// render(), the panel's block; load(query), which does nothing —
// the panel sends no request with the projection; reset();
// activate(), the role read, once per activation; and
// planChanged(), the answer's clear for a new plan view or chosen
// scenario. The view attaches it at boot with one host object —
// the view's root element as rootEl, and the view's state and
// render — and the module binds those host names to module
// variables of the same names, so the panel's code reads and calls
// them as it did in the view. The panel listens on the view's root
// for the events of its own controls: the month select's change,
// and the Preview release, release, Cancel and Confirm release
// buttons' clicks. attach() calls reset() first, so the five fields
// are set before the view's first render; reset() moves the two
// sequences on, forgets the role and clears the five fields to the
// values the view's reset used, without rendering — the view
// renders after its own reset.
(function (global) {
  'use strict';

  var RELEASE_PATH = '/api/aggregate/release';
  var ME_PATH = '/api/auth/me';

  // The release answer's own request sequence, guarded like
  // the deferrals': a release answer that is not the newest
  // release request's is ignored, so only the newest answer
  // renders.
  var releaseSeq = 0;
  // The viewer's admin role from GET /api/auth/me (once per
  // activation, its own sequence): null while the request is
  // out or before the first one — the release control shows
  // neither the button nor the note until the role is known;
  // a failed answer leaves the viewer read-only.
  var releaseAdmin = null;
  var releaseMeSeq = 0;

  // The view's host, bound by attach: the panel's code reads
  // and calls these by the names it did in the view.
  var state = null;
  var render = null;
  var passOn = null;

  // Name the element that takes the keyboard on the next redraw.
  function passOnTarget(selector) {
    if (typeof passOn === 'function') {
      passOn(selector);
    }
  }

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // The YYYY-MM label of the month ``offset`` months from the
  // current one (offset 0 the current month itself), counted from
  // the UTC year and month of now: the release panel's month options
  // are the current month and the next two on the UTC calendar — the
  // server's own, which it reads the released month against, so a
  // browser east or west of UTC never offers the server's month
  // shifted by its timezone.
  function monthLabel(offset) {
    var now = new Date();
    var index = now.getUTCFullYear() * 12 + now.getUTCMonth() + offset;
    var year = Math.floor(index / 12);
    var month = (index % 12) + 1;
    return String(year).padStart(4, '0') + '-' + String(month).padStart(2, '0');
  }

  // The release panel's month options: the current month and the
  // next two, as YYYY-MM labels.
  function releaseMonths() {
    return [monthLabel(0), monthLabel(1), monthLabel(2)];
  }

  // A well-formed release answer: an object (never an array or a
  // bare value) whose groups is an array — one entry per (site,
  // supplier) group, in the answer's order. Anything else is a
  // failed release.
  function releaseValid(payload) {
    return (
      !!payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.groups)
    );
  }

  // Whole dollars from a monetary figure the server carries as a
  // decimal string ("513.50" -> "$514"); a missing or unparsable
  // figure renders as an em dash.
  var moneyWholeDollars = window.Shared.parsedMoneyLabel;

  // The status cell of one release group, from its outcome: "Will
  // create" for would_create, "Already in ERP <order_nbr>" for
  // exists, "Created <order_nbr>" for created, "Error: <error>" for
  // error, and empty when the outcome is null (the bare plan, and a
  // preview with an incomplete Acumatica configuration).
  function releaseGroupStatus(group) {
    if (group.outcome === 'would_create') {
      return 'Will create';
    }
    if (group.outcome === 'exists') {
      return 'Already in ERP ' + (typeof group.order_nbr === 'string' ? group.order_nbr : '');
    }
    if (group.outcome === 'created') {
      return 'Created ' + (typeof group.order_nbr === 'string' ? group.order_nbr : '');
    }
    if (group.outcome === 'error') {
      return 'Error: ' + (typeof group.error === 'string' ? group.error : '');
    }
    return '';
  }

  /* ---------------------------- release panel -------------------------- */

  // The panel's title row, shared by every state of the panel.
  function releaseTitleHtml() {
    return '<h2 class="ag-release-title">Release to ERP</h2>';
  }

  // The groups table: one row per group in the answer's order —
  // Warehouse (the warehouse code, else the site code), Vendor (the
  // vendor code, else the supplier code), Lines (the line count),
  // Value (whole dollars from the group's decimal string) and the
  // outcome's Status. Every server string is escaped to text, never
  // markup, and the table scrolls within its own region.
  function releaseTableHtml(groups) {
    var head =
      '<tr>' +
      '<th scope="col">Warehouse</th>' +
      '<th scope="col">Vendor</th>' +
      '<th scope="col" class="ag-num">Lines</th>' +
      '<th scope="col" class="ag-num">Value</th>' +
      '<th scope="col">Status</th>' +
      '</tr>';

    var body = '';
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i] && typeof groups[i] === 'object' ? groups[i] : {};
      var lines = Array.isArray(group.lines) ? group.lines : [];
      var warehouse =
        typeof group.warehouse_code === 'string' && group.warehouse_code !== ''
          ? group.warehouse_code
          : typeof group.site_code === 'string'
            ? group.site_code
            : '';
      var vendor =
        typeof group.vendor_code === 'string' && group.vendor_code !== ''
          ? group.vendor_code
          : typeof group.supplier_code === 'string'
            ? group.supplier_code
            : '';
      body +=
        '<tr>' +
        '<td>' + esc(warehouse) + '</td>' +
        '<td>' + esc(vendor) + '</td>' +
        '<td class="ag-num">' + lines.length + '</td>' +
        '<td class="ag-num">' + esc(moneyWholeDollars(group.value)) + '</td>' +
        '<td>' + esc(releaseGroupStatus(group)) + '</td>' +
        '</tr>';
    }

    return (
      '<div class="ag-table-wrap ag-release-wrap" data-list="' +
      esc(typeof state.releaseMonth === 'string' ? state.releaseMonth : '') +
      '">' +
      '<table class="ag-table ag-release-table" data-testid="aggregate-release-table">' +
      '<thead>' + head + '</thead>' +
      '<tbody>' + body + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  // The release control under the answer: while the newest answer
  // has at least one would_create group, an admin gets the "Release
  // <k> purchase orders to the ERP" button (the inline Confirm
  // release / Cancel pair once it is clicked — nothing is sent until
  // Confirm) and a non-admin the note that only an admin can
  // release; while the role is still unknown, neither shows.
  function releaseConfirmHtml(answer) {
    var wouldCreate = 0;
    for (var i = 0; i < answer.groups.length; i++) {
      var group = answer.groups[i] && typeof answer.groups[i] === 'object' ? answer.groups[i] : {};
      if (group.outcome === 'would_create') {
        wouldCreate += 1;
      }
    }
    if (wouldCreate === 0) {
      return '';
    }
    if (releaseAdmin === false) {
      return (
        '<p class="ag-release-admin-note" data-testid="aggregate-release-admin-note">' +
        'Only an admin can release.</p>'
      );
    }
    if (releaseAdmin !== true) {
      return ''; // the role is still unknown: neither the button nor the note
    }
    var noun = wouldCreate === 1 ? 'order' : 'orders';
    if (state.confirmAsk) {
      return (
        '<div class="ag-release-confirm-ask" data-testid="aggregate-release-confirm-ask">' +
        '<span class="ag-release-confirm-text">Release ' +
        wouldCreate +
        ' purchase ' +
        noun +
        ' to the ERP?</span>' +
        '<button type="button" class="btn btn-primary" data-testid="aggregate-release-confirm-yes">Confirm release</button>' +
        '<button type="button" class="btn btn-secondary" data-testid="aggregate-release-confirm-no">Cancel</button>' +
        '</div>'
      );
    }
    return (
      '<button type="button" class="btn btn-primary" data-testid="aggregate-release-confirm">' +
      'Release ' +
      wouldCreate +
      ' purchase ' +
      noun +
      ' to the ERP</button>'
    );
  }

  // The newest answer: the summary line, the groups table, the
  // not-configured note (when acumatica_available is false), the
  // unreleasable note (when the answer carries one) and the release
  // control.
  function releaseAnswerHtml(answer) {
    var groups = answer.groups;
    var orders = groups.length === 1 ? 'order' : 'orders';
    var html =
      '<p class="ag-release-summary" data-testid="aggregate-release-summary">' +
      groups.length +
      ' purchase ' +
      orders +
      ', ' +
      esc(moneyWholeDollars(answer.total_value)) +
      ' in total</p>' +
      releaseTableHtml(groups);
    if (answer.acumatica_available === false) {
      html +=
        '<p class="ag-release-note" data-testid="aggregate-release-not-configured">' +
        'The ERP connection is not configured; this is the plan only.</p>';
    }
    var unreleasable = Array.isArray(answer.unreleasable) ? answer.unreleasable : [];
    if (unreleasable.length > 0) {
      var items = [];
      for (var i = 0; i < unreleasable.length; i++) {
        var item = unreleasable[i] && typeof unreleasable[i] === 'object' ? unreleasable[i] : {};
        var code = typeof item.item_code === 'string' ? item.item_code : '';
        var site = typeof item.site_code === 'string' ? item.site_code : '';
        var reason = typeof item.reason === 'string' ? item.reason : '';
        items.push(esc(code) + ' \u00b7 ' + esc(site) + (reason !== '' ? ': ' + esc(reason) : ''));
      }
      html +=
        '<p class="ag-release-unreleasable" data-testid="aggregate-release-unreleasable">' +
        'Cannot release: ' +
        items.join('; ') +
        '.</p>';
    }
    html += releaseConfirmHtml(answer);
    return html;
  }

  // The "Release to ERP" panel: directly under the "What to defer"
  // block, in the "With planned orders" view only. While a saved
  // scenario is chosen it carries the baseline-only message and no
  // controls; otherwise the month select (the current month and the
  // next two, defaulting to the current month) and the Preview
  // release button, and — once a request has answered — the
  // answer's summary, table and notes and the release control. A
  // failed request keeps the last shown answer and shows its own
  // error. While a request is out (or the inline confirm ask is
  // open) the panel's controls are disabled.
  function releaseHtml() {
    if (state.plan !== 'planned') {
      return '';
    }
    var html = '<section class="ag-release" data-testid="aggregate-release">' + releaseTitleHtml();
    if (state.scenarioId !== '') {
      html +=
        '<p class="ag-release-baseline-note" data-testid="aggregate-release-baseline-note">' +
        'Releasing uses the baseline plan. Switch Scenario to Baseline to release.</p>';
      return html + '</section>';
    }
    var months = releaseMonths();
    if (typeof state.releaseMonth !== 'string' || months.indexOf(state.releaseMonth) === -1) {
      state.releaseMonth = months[0];
    }
    var disabled = state.releaseLoading || state.confirmAsk ? ' disabled' : '';
    var options = '';
    for (var i = 0; i < months.length; i++) {
      options +=
        '<option value="' +
        esc(months[i]) +
        '"' +
        (state.releaseMonth === months[i] ? ' selected' : '') +
        '>' +
        months[i] +
        '</option>';
    }
    html +=
      '<div class="ag-release-controls">' +
      '<div class="ag-field">' +
      '<label class="ag-label" for="ag-release-month">Month</label>' +
      '<select class="ag-select" id="ag-release-month" data-testid="aggregate-release-month"' +
      disabled +
      '>' +
      options +
      '</select>' +
      '</div>' +
      '<div class="ag-field">' +
      '<button type="button" class="btn btn-primary" data-testid="aggregate-release-preview"' +
      disabled +
      '>Preview release</button>' +
      '</div>' +
      '</div>';
    if (state.releaseLoading) {
      html +=
        '<p class="ag-release-note" data-testid="aggregate-release-loading">Preparing the release\u2026</p>';
    } else {
      if (state.releaseError) {
        html +=
          '<p class="ag-release-error" role="alert" data-testid="aggregate-release-error">' +
          esc(state.releaseError) +
          '</p>';
      }
      if (releaseValid(state.releaseAnswer)) {
        html += releaseAnswerHtml(state.releaseAnswer);
      }
    }
    return html + '</section>';
  }

  // POST /api/aggregate/release with the panel's selected month:
  // confirm false for the preview, true once the inline ask is
  // confirmed. The answer is guarded by its own sequence, so only
  // the newest answer renders; a failed request keeps the last
  // shown answer and shows its own error — the server's detail for
  // 409, 422, 502 and 503, a plain message for anything else.
  function startRelease(confirm) {
    state.releaseLoading = true;
    state.releaseError = null;
    state.confirmAsk = false;
    releaseSeq += 1;
    var mySeq = releaseSeq;
    if (confirm) {
      passOnTarget('[data-testid="aggregate-release-loading"]');
    }
    render();
    var body = { month: state.releaseMonth };
    if (confirm) {
      body.confirm = true; // the preview sends the month alone
    }
    global.Api.request(RELEASE_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(
      function (payload) {
        if (mySeq !== releaseSeq) {
          return; // a newer release request was started: this answer is stale
        }
        state.releaseLoading = false;
        if (!releaseValid(payload)) {
          // A malformed (non-object, or no groups array) payload is a
          // failed release: its own error, the last answer kept.
          state.releaseError = 'The release could not be completed.';
          if (confirm) {
            passOnTarget('[data-testid="aggregate-release-error"]');
          }
          render();
          return;
        }
        state.releaseAnswer = payload;
        if (confirm) {
          passOnTarget('[data-testid="aggregate-release-summary"]');
        }
        render();
      },
      function (error) {
        if (mySeq !== releaseSeq) {
          return;
        }
        state.releaseLoading = false;
        if (error && error.unauthorized) {
          return; // a 401 is the global auth flow's (the sign-out)
        }
        var status = error && isNumber(error.status) ? error.status : 0;
        if (status === 409 || status === 422 || status === 502 || status === 503) {
          state.releaseError =
            error && error.message ? error.message : 'The release could not be completed.';
        } else {
          state.releaseError = 'The release could not be completed.';
        }
        if (confirm) {
          passOnTarget('[data-testid="aggregate-release-error"]');
        }
        render();
      }
    );
  }

  // A scenario choice or a plan-view switch invalidates the release
  // panel's answer the way a month change does: the shown answer
  // belongs to the old context, so it is cleared and the inline ask
  // closes (the month select keeps its month), while the panel's
  // loading state resets and the release request sequence advances,
  // so a preview still in flight from before the change is stale and
  // ignored when it arrives — the panel can never sit "Preparing the
  // release…" for a context that no longer exists.
  function clearReleaseState() {
    state.releaseAnswer = null;
    state.releaseError = null;
    state.confirmAsk = false;
    state.releaseLoading = false;
    releaseSeq += 1; // a newer context: the in-flight answer is stale
  }

  // The viewer's admin role, from GET /api/auth/me once per
  // activation: only a signed-in admin gets the release control; a
  // failed answer leaves the viewer read-only.
  function startMeLoad() {
    releaseAdmin = null;
    var mySeq = ++releaseMeSeq;
    global.Api.get(ME_PATH).then(
      function (me) {
        if (mySeq !== releaseMeSeq) {
          return; // a newer view load was started: this answer is stale
        }
        releaseAdmin = window.Shared.isAdmin(me);
        render();
      },
      function () {
        if (mySeq !== releaseMeSeq) {
          return;
        }
        releaseAdmin = false;
        render();
      }
    );
  }

  // The month select's change, delegated on the view's root: the
  // panel clears its shown answer for the new month, without a
  // request.
  function onReleaseChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var testId = target.getAttribute('data-testid');
    if (testId === 'aggregate-release-month') {
      var releaseOptions = releaseMonths();
      if (typeof target.value !== 'string' || releaseOptions.indexOf(target.value) === -1) {
        return; // a value the control cannot offer
      }
      state.releaseMonth = target.value;
      state.releaseAnswer = null; // the shown answer is for the old month
      state.releaseError = null;
      state.confirmAsk = false;
      render(); // the panel clears its answer without a request
      return;
    }
  }

  // The panel's four buttons, delegated on the view's root: the
  // Preview release, the release button (the inline ask), Cancel
  // and Confirm release.
  function onReleaseClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="aggregate-release-preview"]')) {
      startRelease(false); // preview the selected month
      return;
    }
    if (target.closest('[data-testid="aggregate-release-confirm"]')) {
      state.confirmAsk = true; // ask once more; nothing is sent until Confirm
      passOnTarget('[data-testid="aggregate-release-confirm-ask"]');
      render();
      return;
    }
    if (target.closest('[data-testid="aggregate-release-confirm-no"]')) {
      state.confirmAsk = false; // Cancel: the ask closes, nothing is sent
      passOnTarget('[data-testid="aggregate-release-confirm"]');
      render();
      return;
    }
    if (target.closest('[data-testid="aggregate-release-confirm-yes"]')) {
      startRelease(true); // confirmed: the month's release goes to the ERP
    }
  }

  // The view's host: the panel's code binds to the view's state
  // and render, and the panel's controls listen on the view's
  // root.
  function attach(host) {
    state = host.state;
    render = host.render;
    passOn = typeof host.passOn === 'function' ? host.passOn : null;
    reset(); // the fields are set before the first render
    host.rootEl.addEventListener('change', onReleaseChange);
    host.rootEl.addEventListener('click', onReleaseClick);
  }

  // The view's projection fetch's query string, to the panel: the
  // panel sends no request with the projection.
  function load() {}

  // Sign-out, for the panel: the two sequences move on, the role
  // is forgotten and the five fields clear; the view renders
  // after its own reset.
  function reset() {
    releaseSeq += 1;
    releaseMeSeq += 1;
    releaseAdmin = null;
    state.releaseMonth = null;
    state.releaseAnswer = null;
    state.releaseLoading = false;
    state.releaseError = null;
    state.confirmAsk = false;
  }

  // The view finds the panel on window.AggregatePanels in the
  // order of its PANEL_NAMES; a registration made earlier keeps
  // the panel it made.
  global.AggregatePanels = global.AggregatePanels || {};
  if (!global.AggregatePanels.release) {
    global.AggregatePanels.release = {
      attach: attach,
      render: releaseHtml,
      load: load,
      reset: reset,
      activate: startMeLoad,
      planChanged: clearReleaseState,
    };
  }
})(window);
