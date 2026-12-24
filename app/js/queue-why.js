// AIERP planner screen — the Work queue's figures and why panels
// (#/queue, app/js/queue.js): the detail pane's figure tiles and
// its Why block, two sections in a module of its own, loaded right
// before the view. It registers two panels on window.QueuePanels:
// "figures", which draws the q-figures block — the two figure tiles
// for the selected row — and "why", which draws the Why block alone
// — its heading, reason, inputs, basis lines and arithmetic. Each
// panel is an object with seven functions: attach(host), which
// binds the host's selectedRow, kind and coverValue to module
// variables of the same names, so the sections' code reads the
// names it did in the view; render(), which answers the section's
// markup for the selected row and the selected kind, or an empty
// string with no row selected; load(item, site), clear() and
// reset(), which do nothing — the sections have no read, no state
// and no control of their own; and click(button) and input(target),
// which answer false — the sections press or change no control. The
// view attaches the registered panels at boot with one host object
// — the view's selectedRow, kind and coverValue — and places the
// figures panel's section through panelHtml('figures'), right after
// the pane's header, and the why panel's section through
// panelHtml('why'), after the Decision block, where it handled the
// sections.
//
// The view's header, where it named the section, quoted:
//
// the figures panel's section (app/js/queue-why.js): two figure
// tiles; the why panel's section (app/js/queue-why.js): a Why block
// (a one-sentence reason, the inputs as a single-column key/value
// list, the arithmetic in monospace)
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

  function factorValue(value) {
    if (!isMoney(value)) {
      return '\u2014';
    }
    return value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function figureTiles(kind, row) {
    if (kind === 'drift') {
      return [
        {
          label: 'ERP reorder point',
          value: isMoney(row.current_reorder_point)
            ? unitCount(row.current_reorder_point)
            : 'not set',
        },
        { label: 'Recommended', value: unitCount(row.reorder_point_units), accent: true },
      ];
    }
    if (kind === 'excess') {
      return [
        { label: 'On hand', value: unitCount(row.on_hand_units) },
        { label: 'Excess units', value: unitCount(row.excess_units), accent: true },
      ];
    }
    return [
      {
        label: 'On hand + open supply',
        value: unitCount(row.on_hand_units) + ' + ' + unitCount(row.open_supply_units),
      },
      {
        label: 'Chance of stockout',
        value: isMoney(row.p_stockout) ? Math.round(row.p_stockout * 100) + '%' : '\u2014',
        accent: true,
      },
    ];
  }

  // The Why block's one-sentence reason, built from the row's data.
  function whyText(kind, row) {
    if (kind === 'drift') {
      if (row.category === 'no_reorder_point') {
        return (
          'The ERP has no reorder point yet; demand over the lead time justifies ' +
          unitCount(row.reorder_point_units) +
          ' units. It is listed for confirmation rather than ranked: items without ' +
          'a reorder point are often deliberately not stocked, for example made to order.'
        );
      }
      var gap = isMoney(row.units_gap) ? unitCount(Math.abs(row.units_gap)) : '\u2014';
      var side = row.direction === 'over' ? 'above' : 'below';
      return 'The ERP reorder point sits ' + gap + ' units ' + side + ' the recommended point.';
    }
    if (kind === 'excess') {
      if (row.category === 'dead') {
        return row.dead_reason === 'stopped'
          ? 'Dead stock: demand has stopped.'
          : 'Dead stock: the item has never moved.';
      }
      return 'Stock on hand is ' + unitCount(row.excess_units) + ' units beyond justified cover.';
    }
    if (isMoney(row.p_stockout)) {
      var within = isMoney(row.lead_time_days)
        ? ' within ' + coverValue(row.lead_time_days) + ' days'
        : '';
      return Math.round(row.p_stockout * 100) + '% chance of stockout' + within + '.';
    }
    return 'Stock is likely to run out before open supply lands.';
  }

  // The inputs as a single-column list (label on the left, value on the
  // right). The drift labels read in planner language, and the service
  // level the ERP point gives (k) is named as such so it is not confused
  // with the z of the recommended-point formula below the list.
  function inputList(kind, row) {
    if (kind === 'drift') {
      return [
        { label: 'Average lead-time demand', value: unitCount(row.mu_l) },
        { label: 'Lead-time demand variability (std dev)', value: unitCount(row.sigma_l) },
        { label: 'Service level the ERP point gives (k)', value: factorValue(row.k) },
        { label: 'Recommended safety stock', value: unitCount(row.safety_stock) },
        { label: 'Money at stake', value: moneyLabel(row.money_at_stake) },
      ];
    }
    if (kind === 'excess') {
      return [
        { label: 'On hand', value: unitCount(row.on_hand_units) },
        { label: 'Justified units', value: unitCount(row.justified_units) },
        { label: 'Months of cover', value: coverValue(row.months_of_cover) },
        { label: 'Money tied up', value: moneyLabel(row.money_tied_up) },
      ];
    }
    return [
      {
        label: 'Lead time',
        value: isMoney(row.lead_time_days) ? coverValue(row.lead_time_days) + ' days' : '\u2014',
      },
      { label: 'Days of cover', value: coverValue(row.days_of_cover) },
      { label: 'Expected units short', value: unitCount(row.expected_units_short) },
      { label: 'Money at risk', value: moneyLabel(row.money_at_risk) },
    ];
  }

  // The demand-basis lines of the Reorder points tab, under the inputs:
  // where the row's recommended point was built from, and the other
  // basis' whole-unit results with the signed difference against the
  // shown point. Excess and stockout rows have no basis, and a server
  // that sends no demand_basis (an older deploy) shows neither line.
  function basisLines(kind, row) {
    if (kind !== 'drift') {
      return '';
    }
    var basis = row.demand_basis;
    if (basis !== 'history' && basis !== 'forecast') {
      return '';
    }
    var parts = [
      '<div class="q-basis-lines">',
      '<p class="q-basis" data-testid="q-basis">' +
        (basis === 'history' ? 'Built on history' : 'Built on the forecast') +
        '</p>',
    ];
    var other = row.other_basis;
    if (other && typeof other === 'object') {
      var otherBasis =
        other.basis === 'history' || other.basis === 'forecast'
          ? other.basis
          : basis === 'history'
            ? 'forecast'
            : 'history';
      var text = otherBasis === 'forecast' ? 'On the forecast:' : 'On history:';
      if (isMoney(other.reorder_point_units)) {
        text += ' reorder point ' + unitCount(other.reorder_point_units) + ' units';
      }
      if (isMoney(other.safety_stock_units)) {
        text += ', safety stock ' + unitCount(other.safety_stock_units) + ' units';
      }
      if (isMoney(other.reorder_point_units) && isMoney(row.reorder_point_units)) {
        var difference = Math.round(other.reorder_point_units - row.reorder_point_units);
        if (difference !== 0) {
          text +=
            ' (' +
            (difference < 0 ? '\u2212' : '+') +
            Math.abs(difference).toLocaleString('en-US') +
            ')';
        }
      }
      parts.push(
        '<p class="q-other-basis" data-testid="q-other-basis">' + esc(text) + '</p>'
      );
    }
    parts.push('</div>');
    return parts.join('');
  }

  /* ------------------------------- sections --------------------------- */

  // The detail pane's figures section for the selected row and the
  // selected kind: the q-figures block — a q-figure-tile per tile of
  // figureTiles, the second one carrying the accent. An empty string
  // with no row selected.
  function renderFigures() {
    var row = selectedRow();
    if (!row) {
      return '';
    }
    var tiles = figureTiles(kind(), row);
    return (
      '<div class="q-figures">' +
        tiles
          .map(function (tile) {
            return (
              '<div class="q-figure-tile">' +
                '<span class="q-figure-label">' + esc(tile.label) + '</span>' +
                '<span class="q-figure-value' + (tile.accent ? ' is-accent' : '') + '">' +
                  esc(tile.value) +
                '</span>' +
              '</div>'
            );
          })
          .join('') +
      '</div>'
    );
  }

  // The detail pane's Why block for the selected row and the selected
  // kind: a section labelled "Why" with its heading, the reason, the
  // inputs, the basis lines when there are any and the arithmetic.
  // An empty string with no row selected.
  function renderWhy() {
    var row = selectedRow();
    if (!row) {
      return '';
    }
    var inputs = inputList(kind(), row);
    return (
      '<section class="q-why" aria-label="Why">' +
        '<h3>Why</h3>' +
        '<p class="q-why-text">' + esc(whyText(kind(), row)) + '</p>' +
        '<dl class="q-inputs">' +
          inputs
            .map(function (input) {
              return (
                '<div class="q-input">' +
                  '<dt>' + esc(input.label) + '</dt>' +
                  '<dd>' + esc(input.value) + '</dd>' +
                '</div>'
              );
            })
            .join('') +
        '</dl>' +
        basisLines(kind(), row) +
        '<pre class="q-arithmetic">' + esc(row.arithmetic || '') + '</pre>' +
      '</section>'
    );
  }

  // The sections have no read, no state and no control of their own:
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
  // the sections' code reads the names it did in the view.
  function attach(host) {
    selectedRow = host.selectedRow;
    kind = host.kind;
    coverValue = host.coverValue;
  }

  // The view lists its panels by name and looks these two up as
  // "figures" and "why". A second registration of either name is a
  // no-op: the first registration wins and the existing object is
  // left untouched, so a duplicate script load or a test
  // re-injection never replaces the object the view attached and
  // never raises a page error.
  global.QueuePanels = global.QueuePanels || {};
  if (!global.QueuePanels.figures) {
    global.QueuePanels.figures = {
      attach: attach,
      render: renderFigures,
      load: load,
      clear: clear,
      reset: reset,
      click: click,
      input: input,
    };
  }
  if (!global.QueuePanels.why) {
    global.QueuePanels.why = {
      attach: attach,
      render: renderWhy,
      load: load,
      clear: clear,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
