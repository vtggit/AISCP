// AIERP planner screen — the Overview view's grants panel
// (#/overview, app/js/overview.js): the "Standing grants" card, a
// card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name,
// "grants", as an object with a string regionId —
// 'ov-region-grants' — and four functions: attach(host), which
// binds the host's regionEls and countLabel to module variables of
// the same names, so the card's code reads the names it did in the
// view; ensure(), which creates the card if it is not in the DOM;
// remove(), which drops the card; and load(), which sends GET
// /api/standing-grants/record through global.Api.get and answers
// that promise, which renders the answer through renderGrants — a
// failed read rejects. The view attaches it at boot with one host
// object — the view's regionEls and countLabel — and calls it
// where it called the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the grants
// card's region; and reset calls the panel's remove() ahead of its
// other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/standing-grants/record, the "Standing grants"
//     card's answer, the card's own read beside the Work scorecard
//     card, sent when the scorecard read is sent: the intro line and
//     one row per usable entry in the answer's order, each row the
//     grant's step above its counts, with the last run's held-back
//     line while that run held anything back; an entry is usable
//     while its process is order_plan_release or transfer_release,
//     its runs, sent_everything and nothing_due are each a number
//     for which isMoney holds, its rate is null or such a number
//     and its latest is null or an object whose held_back and
//     held_back_value are such numbers; a failed read — any status,
//     a network error, or a body that is not an object whose
//     processes is an array holding at least one usable entry —
//     removes the card — no error text, no Retry, no skeleton
//     survives.
//
//   * the "Standing grants" card — GET
//     /api/standing-grants/record, the card's own read beside the
//     Work scorecard card, directly after it and the last card
//     above the attention region: the intro line and one row per
//     usable entry in the answer's order, each row the grant's step
//     above its counts — "No runs yet" while the entry's runs is 0,
//     "Runs: <runs>; nothing was due" while runs - nothing_due is
//     0, otherwise "Runs: <runs>; sent everything due:
//     <sent_everything> of <runs - nothing_due>", with " (<pct>%)"
//     following while the rate is a number — and, while the
//     entry's latest is an object whose held_back is above 0, the
//     held-back line "Last run held back <held_back> worth
//     <moneyLabel(held_back_value)>"; every number through
//     countLabel; a failed read removes the card — no error text,
//     no Retry, no skeleton survives;
(function (global) {
  'use strict';

  var STANDING_GRANTS_PATH = '/api/standing-grants/record';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  // Whole dollars with thousands separators: 18720 -> "$18,720".
  // null/undefined (the only "without money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  /* --------------------------- standing grants -------------------------- */

  // The "Standing grants" card: directly after the Work scorecard
  // card and directly before the attention region, so that it is the
  // last card above it; with no attention region in .ov it is
  // appended to .ov. A failed read — any status, a network error,
  // or a body that is not an object whose processes is an array
  // holding at least one usable entry — removes the card: no error
  // text, no Retry and no skeleton survive; the next load recreates
  // the section directly before the attention region. An entry is
  // usable while its process is order_plan_release or
  // transfer_release, its runs, sent_everything and nothing_due are
  // each a number for which isMoney holds, its rate is null or such
  // a number and its latest is null or an object whose held_back
  // and held_back_value are such numbers; any other entry is left
  // out. Each row reads the grant's step above its counts — "No
  // runs yet" while the entry's runs is 0, "Runs: <runs>; nothing
  // was due" while runs - nothing_due is 0, otherwise "Runs:
  // <runs>; sent everything due: <sent_everything> of <runs -
  // nothing_due>", with " (<pct>%)" following while the rate is a
  // number — and, while the entry's latest is an object whose
  // held_back is above 0, the held-back line "Last run held back
  // <held_back> worth <moneyLabel(held_back_value)>". Every number
  // goes through countLabel, and every API value is set as text.

  var GRANTS_REGION_ID = 'ov-region-grants';

  function ensureGrantsSection() {
    var existing = document.getElementById(GRANTS_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = GRANTS_REGION_ID;
    section.className = 'card ov-grants';
    section.setAttribute('aria-label', 'Standing grants');
    // Directly after the Work scorecard card and directly before the
    // attention region, so that it is the last card above it; with
    // no attention region in .ov, appended to .ov.
    var container = document.querySelector('#view-overview .ov');
    if (container) {
      var attention = container.querySelector('.ov-attention');
      if (attention) {
        attention.insertAdjacentElement('beforebegin', section);
      } else {
        container.appendChild(section);
      }
    }
    regionEls[GRANTS_REGION_ID] = section;
    return section;
  }

  function removeGrantsSection() {
    var section = regionEls[GRANTS_REGION_ID];
    regionEls[GRANTS_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only when it is an object whose processes is
  // an array; an entry is usable as documented above the region id.
  function grantsEntryValid(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return false;
    }
    if (
      entry.process !== 'order_plan_release' &&
      entry.process !== 'transfer_release'
    ) {
      return false;
    }
    if (
      !isMoney(entry.runs) || !isMoney(entry.sent_everything) ||
      !isMoney(entry.nothing_due)
    ) {
      return false;
    }
    if (entry.rate !== null && !isMoney(entry.rate)) {
      return false;
    }
    if (entry.latest !== null) {
      if (
        !entry.latest || typeof entry.latest !== 'object' ||
        Array.isArray(entry.latest) ||
        !isMoney(entry.latest.held_back) ||
        !isMoney(entry.latest.held_back_value)
      ) {
        return false;
      }
    }
    return true;
  }

  // The row's counts: "No runs yet" while runs is 0, "Runs: <runs>;
  // nothing was due" while runs - nothing_due is 0, otherwise
  // "Runs: <runs>; sent everything due: <sent_everything> of
  // <runs - nothing_due>", with " (<pct>%)" following while the
  // rate is a number — every number through countLabel.
  function grantsCountsText(entry) {
    if (entry.runs === 0) {
      return 'No runs yet';
    }
    var due = entry.runs - entry.nothing_due;
    if (due === 0) {
      return 'Runs: ' + countLabel(entry.runs) + '; nothing was due';
    }
    var text =
      'Runs: ' + countLabel(entry.runs) +
      '; sent everything due: ' + countLabel(entry.sent_everything) +
      ' of ' + countLabel(due);
    if (isMoney(entry.rate)) {
      text += ' (' + Math.round(100 * entry.rate) + '%)';
    }
    return text;
  }

  function renderGrants(answer) {
    if (
      !answer || typeof answer !== 'object' || Array.isArray(answer) ||
      !Array.isArray(answer.processes)
    ) {
      removeGrantsSection();
      return;
    }
    var entries = [];
    for (var i = 0; i < answer.processes.length; i++) {
      if (grantsEntryValid(answer.processes[i])) {
        entries.push(answer.processes[i]);
      }
    }
    if (!entries.length) {
      removeGrantsSection();
      return;
    }
    var section = ensureGrantsSection();

    // Every API value is set as text: the DOM is built node by node,
    // nothing goes through innerHTML.
    while (section.firstChild) {
      section.removeChild(section.firstChild);
    }

    var title = document.createElement('h2');
    title.className = 'ov-grants-title';
    title.textContent = 'Standing grants';
    section.appendChild(title);

    var intro = document.createElement('p');
    intro.className = 'ov-grants-intro';
    intro.setAttribute('data-testid', 'ov-grants-intro');
    intro.textContent =
      'For each standing grant: how many runs sent everything that ' +
      'was due, and what the last run held back for a person.';
    section.appendChild(intro);

    var list = document.createElement('ul');
    list.className = 'ov-grants-list';
    list.setAttribute('data-testid', 'ov-grants-list');
    entries.forEach(function (entry) {
      var row = document.createElement('li');
      row.className = 'ov-grants-row';
      row.setAttribute('data-process', entry.process);

      var step = document.createElement('span');
      step.className = 'ov-grants-step';
      step.textContent = entry.process === 'order_plan_release'
        ? 'Release purchase orders to the ERP'
        : 'Release transfers to the ERP';
      row.appendChild(step);

      var counts = document.createElement('span');
      counts.className = 'ov-grants-counts';
      counts.textContent = grantsCountsText(entry);
      row.appendChild(counts);

      // The held-back line: only while the last run held something
      // back — the runs through countLabel, the value through
      // moneyLabel.
      if (
        entry.latest && typeof entry.latest === 'object' &&
        isMoney(entry.latest.held_back) && entry.latest.held_back > 0
      ) {
        var held = document.createElement('span');
        held.className = 'ov-grants-held';
        held.textContent =
          'Last run held back ' + countLabel(entry.latest.held_back) +
          ' worth ' + moneyLabel(entry.latest.held_back_value);
        row.appendChild(held);
      }

      list.appendChild(row);
    });
    section.appendChild(list);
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
    return global.Api.get(STANDING_GRANTS_PATH);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "grants"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.grants) {
    global.OverviewPanels.grants = {
      regionId: GRANTS_REGION_ID,
      attach: attach,
      ensure: ensureGrantsSection,
      remove: removeGrantsSection,
      load: load,
      render: renderGrants,
    };
  }
})(window);
