// AIERP planner screen — the Demand view's "Reorder point from past
// demand" panel: a section of the Demand view's detail pane
// (#/demand, app/js/demand.js) in a module of its own, loaded right
// before the view. It registers itself on window.DemandPanels under
// its name, "empirical", as an object with six functions —
// attach(host); render(detail), which takes the detail the pane
// renders and returns the section's HTML; reset() and closeForms();
// click(target) and input(target), each answering true when the event
// was the section's — plus the seventh, load(item, site), which
// starts the section's read for the chosen item-site. At boot, once
// the view has found #demand-root and added its listeners, the view
// attaches the panel with one host object: the view's state (the
// panel's fields live there), EM_DASH, render, the view's sameCode
// and quantityText. The view calls the panel where it called the
// section: its render(detail) through the view's panelHtml, last in
// the detail pane; its load(item, site) through the view's
// loadPanels, from startDetailLoad where the view used to start the
// section's read; its reset() where the view used to bump the
// section's sequence and clear its state fields — a new choice, a
// filter that moves the choice, a list with no rows and sign-out.
// The section has no forms and no controls: its closeForms() does
// nothing, and its click and input answer false.
//
// The "Reorder point from past demand" section: for a chosen
// item-site whose demand class is "intermittent" or "lumpy" only, the
// empirical block of
// GET /api/recommendations/by-key (the row's item_code and site_code,
// through app/js/api.js, with each detail load — the selectRow and
// the setFilter selection paths alike). The section goes after every
// existing section of the pane and holds "Reorder point
// <reorder_point_units> \u00b7 safety stock <safety_stock_units> \u00b7
// service level <percent>" (the service_level \u00d7 100, trailing
// zeros dropped), "ERP reorder point now: <n>" from the answer's
// current settings' reorder_point — "not set" when it is not a
// number — the empirical arithmetic string, and "For review:
// <spans_with_demand> of <spans> spans had demand. Not yet used as
// the recommendation." Every value reaches the page escaped. The
// request never delays or changes the rendering of any existing
// element; an answer for a superseded item-site changes nothing on
// screen; a non-200 answer, a network failure or a null empirical
// renders no element and no message at all.
//
// The panel's fields, on the view's state:
//
//   empirical: the by-key recommendation answer for empiricalFor
//   empiricalFor: { item, site } that answer belongs to
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  var units = window.Shared.wholeNumber;

  var empiricalSeq = 0; // an empirical answer after a newer detail load is ignored

  // The view's names, bound by attach before the panel is called: the
  // panel reads and clears the view's state, renders through the
  // view's render, and compares and formats through the view's
  // helpers.
  var state = null;
  var EM_DASH = null;
  var render = null;
  var sameCode = null;
  var quantityText = null;

  // Bind the host's names to module variables of the same names, then
  // clear the fields through resetEmpiricalState.
  function attach(host) {
    state = host.state;
    EM_DASH = host.EM_DASH;
    render = host.render;
    sameCode = host.sameCode;
    quantityText = host.quantityText;
    resetEmpiricalState();
  }

  /* ------------------------------ render ------------------------------ */

  // A service level as a percent with trailing zeros dropped:
  // 0.95 -> "95%", 0.975 -> "97.5%" (the level × 100, up to two
  // decimals — a level is a fraction, never whole units).
  // null/undefined renders an em dash.
  function serviceLevelText(value) {
    if (!isNumber(value)) {
      return EM_DASH;
    }
    return (value * 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
  }

  // The empirical reorder point section (issue #684): the pane's
  // last section, drawn only for a 200 answer whose empirical block
  // is an object and only while the pane shows the item-site the
  // answer belongs to. A non-200 answer, a network failure or a null
  // empirical renders no element and no message at all — the state
  // is cleared when the load starts, so there is nothing to draw
  // until the answer lands.
  function renderEmpirical(detail) {
    var rec = state.empirical;
    var forPair = state.empiricalFor;
    if (!rec || !forPair) {
      return '';
    }
    if (
      !sameCode(forPair.item, detail.item_code) ||
      !sameCode(forPair.site, detail.site_code)
    ) {
      return '';
    }
    var block = rec.empirical;
    if (!block || typeof block !== 'object' || Array.isArray(block)) {
      return '';
    }
    var current =
      rec.current && typeof rec.current === 'object' && !Array.isArray(rec.current)
        ? rec.current
        : null;
    var currentRop = current ? current.reorder_point : null;
    return (
      '<section class="d-section d-empirical" data-testid="demand-empirical" ' +
        'aria-label="Reorder point from past demand">' +
        '<h3>Reorder point from past demand</h3>' +
        '<p data-testid="demand-empirical-summary">' +
          esc(
            'Reorder point ' +
              units(block.reorder_point_units) +
              ' \u00b7 safety stock ' +
              units(block.safety_stock_units) +
              ' \u00b7 service level ' +
              serviceLevelText(block.service_level)
          ) +
        '</p>' +
        '<p data-testid="demand-empirical-current">' +
          esc('ERP reorder point now: ' + (isNumber(currentRop) ? quantityText(currentRop) : 'not set')) +
        '</p>' +
        '<pre class="d-arithmetic" data-testid="demand-empirical-arithmetic">' +
          esc(block.arithmetic == null ? '' : String(block.arithmetic)) +
        '</pre>' +
        '<p class="d-empirical-note" data-testid="demand-empirical-note">' +
          esc(
            'For review: ' +
              units(block.spans_with_demand) +
              ' of ' +
              units(block.spans) +
              ' spans had demand. Not yet used as the recommendation.'
          ) +
        '</p>' +
      '</section>'
    );
  }

  /* -------------------------------- data -------------------------------- */

  // Clear the empirical section of the chosen item-site: no answer
  // and no item-site, and an answer for the earlier pair stale.
  function resetEmpiricalState() {
    empiricalSeq += 1;
    state.empirical = null;
    state.empiricalFor = null;
  }

  // The chosen item-site's empirical reorder point
  // (GET /api/recommendations/by-key with the row's item_code and
  // site_code): one request per detail load, through the shared API
  // layer, for an "intermittent" or a "lumpy" demand class only —
  // the class of the list row the selection came from. The detail
  // never waits for the answer; an answer that arrives after another
  // item-site has been chosen changes nothing on screen; a failed
  // answer or a null empirical shows no section and no message.
  function startEmpiricalLoad(item, site) {
    state.empirical = null;
    state.empiricalFor = null;
    var seq = ++empiricalSeq;
    var row = null;
    for (var i = 0; i < state.rows.length; i++) {
      if (
        sameCode(state.rows[i].item_code, item) &&
        sameCode(state.rows[i].site_code, site)
      ) {
        row = state.rows[i];
        break;
      }
    }
    var cls = row && row.demand_class == null ? '' : String(row.demand_class);
    if (cls !== 'intermittent' && cls !== 'lumpy') {
      return; // no request for any other demand class
    }
    var path =
      '/api/recommendations/by-key?item_code=' +
      encodeURIComponent(String(item)) +
      '&site_code=' +
      encodeURIComponent(String(site));
    global.Api.get(path).then(
      function (payload) {
        if (seq !== empiricalSeq) {
          return; // another item-site was chosen in the meantime
        }
        var block =
          payload && typeof payload === 'object' && !Array.isArray(payload)
            ? payload.empirical
            : null;
        if (!block || typeof block !== 'object' || Array.isArray(block)) {
          return; // a null empirical shows nothing at all
        }
        state.empirical = payload;
        state.empiricalFor = { item: item, site: site };
        render();
      },
      function () {
        if (seq !== empiricalSeq) {
          return; // another item-site was chosen in the meantime
        }
        // A failed request shows no section and no message; the
        // state was cleared when this load started.
      }
    );
  }

  // The section has no forms and no controls: closing its forms does
  // nothing, and a click or an input is never the section's.
  function closeEmpiricalForms() {}

  function onPanelClick(target) {
    return false;
  }

  function onPanelInput(target) {
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "empirical". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection never
  // replaces the object the view attached and never raises a page
  // error.
  global.DemandPanels = global.DemandPanels || {};
  if (!global.DemandPanels.empirical) {
    global.DemandPanels.empirical = {
      attach: attach,
      render: renderEmpirical,
      reset: resetEmpiricalState,
      closeForms: closeEmpiricalForms,
      click: onPanelClick,
      input: onPanelInput,
      load: startEmpiricalLoad,
    };
  }
})(window);
