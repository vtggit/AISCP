// AIERP planner screen — the Overview view's abc panel
// (#/overview, app/js/overview.js): the "Value by class" card, a
// card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name, "abc",
// as an object with a string regionId — 'ov-region-abc' — and four
// functions: attach(host), which binds the host's regionEls and
// countLabel to module variables of the same names, so the card's
// code reads the names it did in the view; ensure(), which creates
// the card if it is not in the DOM; remove(), which drops the card;
// and load(), which sends GET /api/abc through global.Api.get and
// answers that promise, which renders the answer through renderAbc
// — a failed read rejects. The view attaches it at boot with one
// host object — the view's regionEls and countLabel — and calls it
// where it called the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the abc
// card's region; and reset calls the panel's remove() ahead of its
// other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/abc, the "Value by class" card's answer.
//
//   * the "Value by class" card — GET /api/abc, one row per class
//     (A, B, C): the item-site count, the class's annual value in
//     whole dollars and its share of the total annual value, plus a
//     note counting the unclassified item-sites; a failed read
//     removes the card — no error text, no Retry, no skeleton
//     survives;
(function (global) {
  'use strict';

  var ABC_PATH = '/api/abc';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var esc = window.Shared.esc;

  // Whole dollars with thousands separators: 18720 -> "$18,720".
  // null/undefined (the only "without-money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  /* --------------------------- value by class --------------------------- */

  // The "Value by class" card is a load region like the others, but its
  // failure mode is silent: a failed read — any status, a network error,
  // or a body without a numeric total_annual_value, counts and an array
  // of rows — removes the section from the DOM. No error text, no Retry
  // and no skeleton survive; the next load recreates the section after
  // the Released orders card. The card shows class aggregates only,
  // never an item code, and every value is inserted escaped.

  var ABC_REGION_ID = 'ov-region-abc';
  var ABC_CLASSES = ['A', 'B', 'C'];

  function ensureAbcSection() {
    var existing = document.getElementById(ABC_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = ABC_REGION_ID;
    section.className = 'card ov-abc';
    section.setAttribute('aria-label', 'Value by class');
    var releases = document.getElementById('ov-region-releases');
    if (releases && releases.parentNode) {
      releases.insertAdjacentElement('afterend', section);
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
    regionEls[ABC_REGION_ID] = section;
    return section;
  }

  function removeAbcSection() {
    var section = regionEls[ABC_REGION_ID];
    regionEls[ABC_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only with a numeric total_annual_value, a
  // counts object and an array of rows; anything else fails the region.
  function abcAnswerValid(answer) {
    return (
      !!answer && typeof answer === 'object' &&
      typeof answer.total_annual_value === 'number' &&
      isFinite(answer.total_annual_value) &&
      typeof answer.counts === 'object' && answer.counts !== null &&
      Array.isArray(answer.rows)
    );
  }

  // The class's annual value: the sum of that class's rows' finite
  // annual_value entries (unclassified and without-money rows add nothing).
  function abcClassSum(rows, cls) {
    var sum = 0;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object' || row.abc_class !== cls) {
        continue;
      }
      var value = row.annual_value;
      if (typeof value === 'number' && isFinite(value)) {
        sum += value;
      }
    }
    return sum;
  }

  function renderAbc(answer) {
    if (!abcAnswerValid(answer)) {
      removeAbcSection();
      return;
    }
    var section = ensureAbcSection();
    var total = answer.total_annual_value;
    var bodyRows = ABC_CLASSES.map(function (cls) {
      var sum = abcClassSum(answer.rows, cls);
      // total_annual_value 0: the shares read "0%", never a division by zero.
      var share = total > 0 ? Math.round((sum / total) * 100) : 0;
      return (
        '<tr>' +
          '<td class="ov-abc-class">' + esc(cls) + '</td>' +
          '<td class="ov-abc-count">' + countLabel(answer.counts[cls]) + '</td>' +
          '<td class="ov-abc-value">' + moneyLabel(sum) + '</td>' +
          '<td class="ov-abc-share">' + share + '%</td>' +
        '</tr>'
      );
    }).join('');

    section.innerHTML =
      '<h2 class="ov-abc-title">Value by class</h2>' +
      '<table class="ov-abc-table">' +
        '<colgroup>' +
          '<col class="ov-abc-col-class"><col class="ov-abc-col-count">' +
          '<col class="ov-abc-col-value"><col class="ov-abc-col-share">' +
        '</colgroup>' +
        '<thead><tr>' +
          '<th scope="col">Class</th>' +
          '<th scope="col" class="ov-th-num">Item-sites</th>' +
          '<th scope="col" class="ov-th-num">Annual value</th>' +
          '<th scope="col" class="ov-th-num">Share</th>' +
        '</tr></thead>' +
        '<tbody>' + bodyRows + '</tbody>' +
      '</table>' +
      '<p class="ov-abc-note">' + countLabel(answer.counts.unclassified) +
        ' item-sites have no class (no demand, no cost or no recommendation).</p>';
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
    return global.Api.get(ABC_PATH);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "abc"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.abc) {
    global.OverviewPanels.abc = {
      regionId: ABC_REGION_ID,
      attach: attach,
      ensure: ensureAbcSection,
      remove: removeAbcSection,
      load: load,
      render: renderAbc,
    };
  }
})(window);
