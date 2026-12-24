// AIERP planner screen — the Overview view's work panel
// (#/overview, app/js/overview.js): the "Work scorecard" card, a
// card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name, "work",
// as an object with a string regionId — 'ov-region-work' — and four
// functions: attach(host), which binds the host's regionEls and
// countLabel to module variables of the same names, so the card's
// code reads the names it did in the view; ensure(), which creates
// the card if it is not in the DOM; remove(), which drops the card;
// and load(), which sends GET /api/work/scorecard through
// global.Api.get and answers that promise, which renders the answer
// through renderWork — a failed read rejects. The view attaches it
// at boot with one host object — the view's regionEls and
// countLabel — and calls it where it called the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the work
// card's region; and reset calls the panel's remove() ahead of its
// other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/work/scorecard, the "Work scorecard" card's answer,
//     the card's own read beside the Forecast overrides card: the
//     intro line and one row per usable entry in the answer's
//     order, each row the entry's step above its counts; an entry
//     may carry an automatic — a missing automatic and a null one
//     change nothing, a number for which isMoney holds is usable
//     only while it is no greater than the entry's decisions, and
//     an entry with any other automatic is left out, like any other
//     unusable entry, the failed-entry rule (its four counts all
//     null) unchanged; a row whose automatic is a number reads its
//     counts "Decisions: <decisions>; by a standing grant:
//     <automatic>; by a person: <decisions - automatic>", with
//     "; unchanged in the ERP: <at_proposal> of <with_proposal>
//     read back (<pct>%)" following while at_proposal is a number
//     and with_proposal is above 0, every number through countLabel,
//     "Not available" and "No decisions yet" unchanged, and every
//     other row reads exactly as before;
//     a failed read — any status, a network error, or a body that
//     is not an object whose processes is an array holding at least
//     one usable entry — removes the card — no error text, no
//     Retry, no skeleton survives.
//
//   * the "Work scorecard" card — GET /api/work/scorecard, the
//     card appended to .ov, after the Forecast overrides card and
//     before the Standing grants card: the intro line and one
//     row per usable entry in the answer's order, each row the
//     entry's step above its counts — "Not available" while the
//     entry's decisions is null, "No decisions yet" while it is 0,
//     otherwise "Decisions: <decisions>; with a proposal:
//     <with_proposal>", with "; proposal taken: <at_proposal>
//     (<pct>%)" following while at_proposal is a number and
//     with_proposal is above 0; a failed read removes the card —
//     no error text, no Retry, no skeleton survives;
(function (global) {
  'use strict';

  var WORK_SCORECARD_PATH = '/api/work/scorecard';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  /* --------------------------- work scorecard --------------------------- */

  // The "Work scorecard" card: appended to .ov, after the Forecast
  // overrides card and before the Standing grants card. A failed
  // read — any status, a
  // network error, or a body that is not an object whose processes
  // is an array holding at least one usable entry — removes the
  // card: no error text, no Retry and no skeleton survive; the next
  // load recreates the section appended to .ov, before the Standing
  // grants card if it stands. An entry
  // is usable when its key and step are non-empty strings and either
  // its decisions, with_proposal, at_proposal and without_proposal
  // are all null (a failed source), or its decisions, with_proposal
  // and without_proposal are each a number for which isMoney holds
  // and its at_proposal is null or such a number; the entry may
  // carry an automatic — a missing automatic and a null one change
  // nothing, a number for which isMoney holds is usable only while
  // it is no greater than the entry's decisions, and any other
  // automatic leaves the entry out, like any other unusable entry;
  // a row whose automatic is a number reads its counts "Decisions:
  // <decisions>; by a standing grant: <automatic>; by a person:
  // <decisions - automatic>", "Not available" and "No decisions
  // yet" unchanged and every other row exactly as before. Every
  // number goes through countLabel, the words stay the same for a
  // count of 1, and every API value is set as text.

  var WORK_REGION_ID = 'ov-region-work';

  function ensureWorkSection() {
    var existing = document.getElementById(WORK_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = WORK_REGION_ID;
    section.className = 'card ov-work';
    section.setAttribute('aria-label', 'Work scorecard');
    // Appended to .ov, after the Forecast overrides card and
    // before the Standing grants card if it stands.
    var container = document.querySelector('#view-overview .ov');
    if (container) {
      var grants = document.getElementById('ov-region-grants');
      if (grants && grants.parentNode === container) {
        grants.insertAdjacentElement('beforebegin', section);
      } else {
        container.appendChild(section);
      }
    }
    regionEls[WORK_REGION_ID] = section;
    return section;
  }

  function removeWorkSection() {
    var section = regionEls[WORK_REGION_ID];
    regionEls[WORK_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only when it is an object whose processes is
  // an array; an entry is usable as documented above the region id.
  function workEntryValid(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return false;
    }
    if (typeof entry.key !== 'string' || entry.key === '') {
      return false;
    }
    if (typeof entry.step !== 'string' || entry.step === '') {
      return false;
    }
    var countsUsable;
    if (
      entry.decisions === null && entry.with_proposal === null &&
      entry.at_proposal === null && entry.without_proposal === null
    ) {
      // A failed source: the rule is unchanged.
      countsUsable = true;
    } else {
      countsUsable =
        isMoney(entry.decisions) &&
        isMoney(entry.with_proposal) &&
        isMoney(entry.without_proposal) &&
        (entry.at_proposal === null || isMoney(entry.at_proposal));
    }
    if (!countsUsable) {
      return false;
    }
    // A missing automatic and a null one change nothing; any other
    // automatic than a number for which isMoney holds leaves the
    // entry out, and such a number is usable only while it is no
    // greater than the entry's decisions.
    return (
      entry.automatic === undefined || entry.automatic === null ||
      (isMoney(entry.automatic) && isMoney(entry.decisions) &&
        entry.automatic <= entry.decisions)
    );
  }

  // The row's counts: "Not available" while decisions is null
  // (a failed source), "No decisions yet" while it is 0, and for a
  // row whose automatic is a number "Decisions: <decisions>; by a
  // standing grant: <automatic>; by a person: <decisions -
  // automatic>", with "; unchanged in the ERP: <at_proposal> of
  // <with_proposal> read back (<pct>%)" following while at_proposal
  // is a number and with_proposal is above 0; every number through
  // countLabel; otherwise "Decisions: <decisions>; with a proposal:
  // <with_proposal>", with "; proposal taken: <at_proposal>
  // (<pct>%)" following while at_proposal is a number and
  // with_proposal is above 0 — pct, in both, the rounded share
  // 100 * at_proposal / with_proposal of the with-proposal
  // decisions. The words stay the same for a count of 1.
  function workCountsText(entry) {
    if (entry.decisions === null) {
      return 'Not available';
    }
    if (entry.decisions === 0) {
      return 'No decisions yet';
    }
    if (isMoney(entry.automatic)) {
      var text =
        'Decisions: ' + countLabel(entry.decisions) +
        '; by a standing grant: ' + countLabel(entry.automatic) +
        '; by a person: ' + countLabel(entry.decisions - entry.automatic);
      if (isMoney(entry.at_proposal) && entry.with_proposal > 0) {
        var pct = Math.round(100 * entry.at_proposal / entry.with_proposal);
        text +=
          '; unchanged in the ERP: ' + countLabel(entry.at_proposal) +
          ' of ' + countLabel(entry.with_proposal) +
          ' read back (' + countLabel(pct) + '%)';
      }
      return text;
    }
    var text =
      'Decisions: ' + countLabel(entry.decisions) +
      '; with a proposal: ' + countLabel(entry.with_proposal);
    if (isMoney(entry.at_proposal) && entry.with_proposal > 0) {
      var pct = Math.round(100 * entry.at_proposal / entry.with_proposal);
      text +=
        '; proposal taken: ' + countLabel(entry.at_proposal) +
        ' (' + countLabel(pct) + '%)';
    }
    return text;
  }

  function renderWork(answer) {
    if (
      !answer || typeof answer !== 'object' || Array.isArray(answer) ||
      !Array.isArray(answer.processes)
    ) {
      removeWorkSection();
      return;
    }
    var entries = [];
    for (var i = 0; i < answer.processes.length; i++) {
      if (workEntryValid(answer.processes[i])) {
        entries.push(answer.processes[i]);
      }
    }
    if (!entries.length) {
      removeWorkSection();
      return;
    }
    var section = ensureWorkSection();

    // Every API value is set as text: the DOM is built node by node,
    // nothing goes through innerHTML.
    while (section.firstChild) {
      section.removeChild(section.firstChild);
    }

    var title = document.createElement('h2');
    title.className = 'ov-work-title';
    title.textContent = 'Work scorecard';
    section.appendChild(title);

    var intro = document.createElement('p');
    intro.className = 'ov-work-intro';
    intro.setAttribute('data-testid', 'ov-work-intro');
    intro.textContent =
      'For each step: how many decisions were made, how many had a ' +
      'proposal, and how many took the proposal as it stood.';
    section.appendChild(intro);

    var list = document.createElement('ul');
    list.className = 'ov-work-list';
    list.setAttribute('data-testid', 'ov-work-list');
    entries.forEach(function (entry) {
      var row = document.createElement('li');
      row.className = 'ov-work-row';
      row.setAttribute('data-key', entry.key);

      var step = document.createElement('span');
      step.className = 'ov-work-step';
      step.textContent = entry.step;
      row.appendChild(step);

      var counts = document.createElement('span');
      counts.className = 'ov-work-counts';
      counts.textContent = workCountsText(entry);
      row.appendChild(counts);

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
    return global.Api.get(WORK_SCORECARD_PATH);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "work"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.work) {
    global.OverviewPanels.work = {
      regionId: WORK_REGION_ID,
      attach: attach,
      ensure: ensureWorkSection,
      remove: removeWorkSection,
      load: load,
      render: renderWork,
    };
  }
})(window);
