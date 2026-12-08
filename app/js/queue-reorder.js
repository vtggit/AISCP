// AIERP planner screen — the Work queue's reorder panel
// (#/queue, app/js/queue.js): the detail pane's reorder section, a
// section in a module of its own, loaded right before the view. It
// registers itself on window.QueuePanels under its name, "reorder",
// as an object with seven functions: attach(host), which binds the
// host's selectedRow, kind and coverValue to module variables of the
// same names, so the section's code reads the names it did in the
// view; render(), which answers the section's markup for the
// selected row, or an empty string with no row selected; load(item,
// site), clear() and reset(), which do nothing — the section has no
// read, no state and no control of its own; and click(button) and
// input(target), which answer false — the section presses or changes
// no control. The view attaches the registered panels at boot with
// one host object — the view's selectedRow, kind and coverValue —
// and places this panel's section through panelHtml('reorder'),
// between the Why block and the Decision block, where it handled the
// section.
//
// The view's header, where it named the section, quoted:
//
// a service level line for a Reorder point row whose API data carries
// a finite service level (the level × 100 with up to two decimals and
// trailing zeros dropped, plus the class source when the row names
// one — built from the row's own data, no extra request), an Order
// quantity block for a Reorder point row whose API data carries a
// recommended order quantity (the quantity with its days of cover,
// the recommended max, the ERP's current order quantity and max, the
// basis line and the arithmetic — built from the row's own data, no
// extra request)
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var isMoney = window.Shared.isFiniteNumber;

  var moneyLabel = window.Shared.moneyLabel;

  var unitCount = window.Shared.wholeNumber;

  // The host's selectedRow, kind and coverValue, bound by attach to
  // the names the section's code reads.
  var selectedRow;
  var kind;
  var coverValue;

  // The annual holding rate as a percent: 0.25 -> "25%", 0.253 ->
  // "25.3%" (up to two decimals — a rate is a fraction, never whole
  // dollars). null/undefined renders as an em dash.
  function holdingRatePercent(value) {
    if (!isMoney(value)) {
      return '\u2014';
    }
    return (value * 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
  }

  // A service level as a percent: 0.95 -> "95%", 0.9999 ->
  // "99.99%" (the level × 100, up to two decimals, trailing zeros
  // dropped). A level is a fraction, never whole dollars.
  // null/undefined/non-finite returns null — no service level to
  // show at all then.
  function serviceLevelPercent(value) {
    if (!isMoney(value)) {
      return null;
    }
    return (value * 100).toLocaleString('en-US', { maximumFractionDigits: 2 }) + '%';
  }

  // The service level line of the Reorder points tab: a <p>
  // directly after the Why block (before the Order quantity block)
  // for a selected row whose API data carries a finite service_level
  // — "Service level <percent>". The source is named only when it is
  // one of the class levels: " · class A level" when the row's
  // service_level_source is class-sourced and its abc_class is an
  // A, B or C, " · class C, single level" when it is single-sourced —
  // nothing more otherwise. No element at all — a null or absent
  // service level, and the Excess and Stockout tabs. Built from the
  // row's own data: the queue makes no request for it.
  function serviceLevelHtml(row) {
    if (kind() !== 'drift') {
      return '';
    }
    var percent = serviceLevelPercent(row.service_level);
    if (percent === null) {
      return '';
    }
    var source = row.service_level_source;
    if (!source || typeof source !== 'object' || Array.isArray(source)) {
      source = null;
    }
    var abcClass = source ? source.abc_class : null;
    var suffix = '';
    if (abcClass === 'A' || abcClass === 'B' || abcClass === 'C') {
      if (source.source === 'class') {
        suffix = ' \u00b7 class ' + abcClass + ' level';
      } else if (source.source === 'single') {
        suffix = ' \u00b7 class ' + abcClass + ', single level';
      }
    }
    return '<p class="q-service-level">' + esc('Service level ' + percent + suffix) + '</p>';
  }

  // The "Order quantity" block of the Reorder points tab: it renders
  // directly after the Why block, for a selected Reorder point row whose
  // API data carries a non-null `order_quantity` object, and nothing at
  // all (no element) otherwise — a null or absent order quantity, and
  // the Excess and Stockout tabs. It is built entirely from the row's
  // own data: the queue makes no request for it. The facts, in order —
  // the recommended quantity with its days of cover, the recommended
  // max (the recommended reorder point plus the quantity), the ERP's
  // current order quantity and max (an em dash when the ERP has no
  // value) — then the basis line (the economic order quantity's inputs,
  // or the 30-days-of-demand assumption, plus which clamp held) and the
  // order-quantity arithmetic in monospace.
  function orderQuantityHtml(row) {
    if (kind() !== 'drift') {
      return '';
    }
    var oq = row.order_quantity;
    if (!oq || typeof oq !== 'object' || Array.isArray(oq)) {
      return '';
    }
    var basisText;
    if (oq.basis === 'eoq') {
      basisText =
        'Economic order quantity at ' +
        moneyLabel(oq.order_cost) +
        ' an order and ' +
        holdingRatePercent(oq.holding_rate) +
        ' a year holding cost.';
    } else if (oq.basis === 'assumed_30_days') {
      basisText = 'No unit cost on record: 30 days of demand is assumed.';
    } else {
      basisText = '';
    }
    if (oq.clamped === 'min_cover') {
      basisText += ' Held at the 7-day minimum.';
    } else if (oq.clamped === 'max_cover') {
      basisText += ' Held at the 365-day maximum.';
    }
    return (
      '<section class="q-orderqty" aria-label="Order quantity">' +
        '<h3>Order quantity</h3>' +
        '<dl class="q-oq-facts">' +
          '<div class="q-oq-fact">' +
            '<dt>Recommended order quantity</dt>' +
            '<dd>' +
            esc(
              unitCount(oq.order_quantity_units) +
                ' units \u00b7 ' +
                coverValue(oq.cover_days) +
                ' days of cover'
            ) +
            '</dd>' +
          '</div>' +
          '<div class="q-oq-fact">' +
            '<dt>Recommended max</dt>' +
            '<dd>' + esc(unitCount(oq.recommended_max_units) + ' units') + '</dd>' +
          '</div>' +
          '<div class="q-oq-fact">' +
            '<dt>ERP order quantity</dt>' +
            '<dd>' + esc(unitCount(oq.current_order_qty)) + '</dd>' +
          '</div>' +
          '<div class="q-oq-fact">' +
            '<dt>ERP max</dt>' +
            '<dd>' + esc(unitCount(oq.current_max_qty)) + '</dd>' +
          '</div>' +
        '</dl>' +
        (basisText
          ? '<p class="q-oq-basis">' + esc(basisText) + '</p>'
          : '') +
        '<pre class="q-oq-arithmetic">' + esc(oq.arithmetic || '') + '</pre>' +
      '</section>'
    );
  }

  // The section's markup for the selected row: the service level
  // line plus the Order quantity block — an empty string with no row
  // selected.
  function renderSection() {
    var row = selectedRow();
    if (!row) {
      return '';
    }
    return serviceLevelHtml(row) + orderQuantityHtml(row);
  }

  // The section has no read, no state and no control of its own:
  // load, clear and reset do nothing, and click and input answer
  // false.
  function load() {}
  function clear() {}
  function reset() {}
  function click() {
    return false;
  }
  function input() {
    return false;
  }

  // The host the view's attachPanels hands over: the view's
  // selectedRow, kind and coverValue, bound to the names above, so
  // the section's code reads the names it did in the view.
  function attach(host) {
    selectedRow = host.selectedRow;
    kind = host.kind;
    coverValue = host.coverValue;
  }

  // The view lists its panels by name and looks this one up as
  // "reorder". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.QueuePanels = global.QueuePanels || {};
  if (!global.QueuePanels.reorder) {
    global.QueuePanels.reorder = {
      attach: attach,
      render: renderSection,
      load: load,
      clear: clear,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
