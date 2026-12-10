// AIERP planner screen — the Overview view's supply panel
// (#/overview, app/js/overview.js): the "Supply this week" card, a
// card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name,
// "supply", as an object with a string regionId —
// 'ov-region-supply' — and four functions: attach(host), which
// binds the host's regionEls and countLabel to module variables of
// the same names, so the card's code reads the names it did in the
// view; ensure(), which creates the card if it is not in the DOM;
// remove(), which drops the card; and load(), which sends GET
// /api/supply-plan/summary through global.Api.get and answers that
// promise, which renders the answer through renderSupply — a failed
// read rejects. The view attaches it at boot with one host object —
// the view's regionEls and countLabel — and calls it where it
// called the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the supply
// card's region; and reset calls the panel's remove() ahead of its
// other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/supply-plan/summary, the "Supply this week" card's answer.
//
//   * the "Supply this week" card — GET /api/supply-plan/summary:
//     the orders line (the lines, the whole-dollar value and the
//     suppliers), the transfers line ("No transfers suggested"
//     without any), the in-flight line while transfers are in flight
//     and the link to #/orders;
//     a failed read removes the card — no error text, no Retry, no
//     skeleton survives;
//
(function (global) {
  'use strict';

  var SUPPLY_PATH = '/api/supply-plan/summary';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  // Whole dollars with thousands separators: 18720 -> "$18,720".
  // null/undefined (the only "without money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  /* --------------------------- supply this week ------------------------- */

  // The "Supply this week" card is a load region like the "Exceptions
  // today" card, with the same silent failure: a failed read — any
  // status, a network error, or a body without numeric line_count,
  // supplier_count and transfer_count — removes the section from the
  // DOM. No error text, no Retry and no skeleton survive; the next
  // load recreates the section after the "Exceptions today" card, or
  // where that card would stand. The whole-dollar figures come from
  // the answer's total_value and transfer_value (a number or its
  // numeric string), and every API value is set as text.

  var SUPPLY_REGION_ID = 'ov-region-supply';

  function ensureSupplySection() {
    var existing = document.getElementById(SUPPLY_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = SUPPLY_REGION_ID;
    section.className = 'card ov-supply';
    section.setAttribute('aria-label', 'Supply this week');
    // After the "Exceptions today" card when it is in the DOM,
    // otherwise where that card would stand: after the "Value by
    // class" card, after the Released orders card, or before the
    // attention region.
    var exceptions = document.querySelector('.ov-exceptions');
    var anchor = exceptions && exceptions.parentNode ? exceptions : null;
    if (!anchor) {
      var abc = document.querySelector('.ov-abc');
      anchor = abc && abc.parentNode ? abc : null;
    }
    if (!anchor) {
      var releases = document.getElementById('ov-region-releases');
      anchor = releases && releases.parentNode ? releases : null;
    }
    if (anchor) {
      anchor.insertAdjacentElement('afterend', section);
    } else {
      var container = document.querySelector('#view-overview .ov');
      if (container) {
        var attention = container.querySelector('.ov-attention');
        if (attention) {
          attention.insertAdjacentElement('beforebegin', section);
        } else {
          container.appendChild(section);
        }
      }
    }
    regionEls[SUPPLY_REGION_ID] = section;
    return section;
  }

  function removeSupplySection() {
    var section = regionEls[SUPPLY_REGION_ID];
    regionEls[SUPPLY_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only with numeric line_count, supplier_count
  // and transfer_count; anything else fails the region.
  function supplyAnswerValid(answer) {
    return (
      !!answer && typeof answer === 'object' && !Array.isArray(answer) &&
      isMoney(answer.line_count) &&
      isMoney(answer.supplier_count) &&
      isMoney(answer.transfer_count)
    );
  }

  // The card's whole-dollar figure: the answer carries the money as a
  // number or its numeric string, and anything else is without a
  // figure (moneyLabel then renders the em dash).
  function supplyMoney(value) {
    if (typeof value === 'number') {
      return isFinite(value) ? value : null;
    }
    if (typeof value === 'string') {
      var text = value.trim();
      if (text === '') {
        return null;
      }
      var parsed = Number(text);
      return isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  function renderSupply(answer) {
    if (!supplyAnswerValid(answer)) {
      removeSupplySection();
      return;
    }
    var section = ensureSupplySection();

    // Every API value is set as text: the DOM is built node by node,
    // nothing goes through innerHTML.
    while (section.firstChild) {
      section.removeChild(section.firstChild);
    }

    var title = document.createElement('h2');
    title.className = 'ov-supply-title';
    title.textContent = 'Supply this week';
    section.appendChild(title);

    // "<n> lines · $<value> across <n> suppliers", with "1 line"
    // and "1 supplier" when a count is exactly 1.
    var ordersLine = document.createElement('p');
    ordersLine.className = 'ov-supply-orders';
    ordersLine.textContent =
      countLabel(answer.line_count) +
      (answer.line_count === 1 ? ' line' : ' lines') +
      ' · ' +
      moneyLabel(supplyMoney(answer.total_value)) +
      ' across ' +
      countLabel(answer.supplier_count) +
      (answer.supplier_count === 1 ? ' supplier' : ' suppliers');
    section.appendChild(ordersLine);

    // "<n> transfers could cover $<value>", "1 transfer could cover
    // $<value>" for exactly one, "No transfers suggested" without any.
    var transfersLine = document.createElement('p');
    transfersLine.className = 'ov-supply-transfers';
    if (answer.transfer_count > 0) {
      transfersLine.textContent =
        countLabel(answer.transfer_count) +
        (answer.transfer_count === 1 ? ' transfer could cover' : ' transfers could cover') +
        ' ' +
        moneyLabel(supplyMoney(answer.transfer_value));
    } else {
      transfersLine.textContent = 'No transfers suggested';
    }
    section.appendChild(transfersLine);

    // The in-flight line: only while the answer carries transfers in
    // flight — a missing or non-numeric count renders nothing.
    var inFlight = isMoney(answer.transfers_in_flight) ? answer.transfers_in_flight : 0;
    if (inFlight > 0) {
      var inflightLine = document.createElement('p');
      inflightLine.className = 'ov-supply-inflight';
      inflightLine.textContent =
        countLabel(inFlight) +
        (inFlight === 1 ? ' transfer in flight' : ' transfers in flight') +
        ' · ' +
        countLabel(answer.transfers_awaiting_release) +
        ' awaiting release';
      section.appendChild(inflightLine);
    }

    var open = document.createElement('a');
    open.className = 'ov-supply-open';
    open.setAttribute('href', '#/orders');
    open.textContent = 'Open the order plan';
    section.appendChild(open);
  }

  // The host the view's attachPanels hands over: the view's
  // regionEls and countLabel, bound to the names above.
  function attach(host) {
    regionEls = host.regionEls;
    countLabel = host.countLabel;
  }

  // The card's read: it answers the read's promise, settled with
  // the read's answer, and draws nothing; a failed read still
  // rejects. The view draws the answer through the panel's render
  // while the read is the card's latest.
  function load() {
    return global.Api.get(SUPPLY_PATH);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "supply"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.supply) {
    global.OverviewPanels.supply = {
      regionId: SUPPLY_REGION_ID,
      attach: attach,
      ensure: ensureSupplySection,
      remove: removeSupplySection,
      load: load,
      render: renderSupply,
    };
  }
})(window);
