// AIERP planner screen — the Overview view's overrides panel
// (#/overview, app/js/overview.js): the "Forecast overrides" card,
// a card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name,
// "overrides", as an object with a string regionId —
// 'ov-region-overrides' — and four functions: attach(host), which
// binds the host's regionEls and countLabel to module variables of
// the same names, so the card's code reads the names it did in the
// view; ensure(), which creates the card if it is not in the DOM;
// remove(), which drops the card; and load(), which sends GET
// /api/forecast/overrides/proposals through global.Api.get and
// answers that promise, which renders the answer through
// renderOverrides — a failed read rejects. The view attaches it at
// boot with one host object — the view's regionEls and countLabel —
// and calls it where it called the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the overrides
// card's region; and reset calls the panel's remove() ahead of its
// other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/forecast/overrides/proposals, the "Forecast
//     overrides" card's answer; a failed read — any status, a
//     network error, or a body that is not an object whose
//     overrides, proposed, taken, same_direction and
//     without_proposal hold the finite numbers with taken and
//     same_direction each no greater than proposed and proposed no
//     greater than overrides — removes the card — no error text,
//     no Retry, no skeleton survives.
//
//   * the "Forecast overrides" card — GET
//     /api/forecast/overrides/proposals, the card's own read beside
//     the Supply this week card: the line ("Proposed quantity taken
//     in <taken> of <proposed> overrides (<pct>%)" while proposed
//     is above 0, "No proposed corrections measured yet." when it
//     is 0), the direction line ("Moved the same way as the
//     proposal in <same_direction> of <proposed>") while proposed
//     is above 0, the note ("Without a proposed correction:
//     <without_proposal> of <overrides>") while without_proposal
//     is above 0, and the link to #/demand; a failed read removes
//     the card — no error text, no Retry, no skeleton survives;
//
(function (global) {
  'use strict';

  var OVERRIDES_PROPOSALS_PATH = '/api/forecast/overrides/proposals';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  /* ------------------------ forecast overrides ------------------------ */

  // The "Forecast overrides" card is a load region like the "Supply
  // this week" card, with the same silent failure: a failed read —
  // any status, a network error, or a body that is not an object
  // whose overrides, proposed, taken, same_direction and
  // without_proposal hold the finite numbers with taken and
  // same_direction each no greater than proposed and proposed no
  // greater than overrides — removes the section from the DOM. No
  // error text, no Retry and no skeleton survive; the next load
  // recreates the section after the "Supply this week" card, or,
  // where that card would stand, using the Supply card's own
  // anchors in order: after the "Exceptions today" card, after the
  // "Value by class" card, after the Released orders card, or before
  // the attention region. Every number goes through countLabel, the
  // words stay the same for a count of 1, and every API value is
  // set as text.

  var OVERRIDES_REGION_ID = 'ov-region-overrides';

  function ensureOverridesSection() {
    var existing = document.getElementById(OVERRIDES_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = OVERRIDES_REGION_ID;
    section.className = 'card ov-overrides';
    section.setAttribute('aria-label', 'Forecast overrides');
    // After the "Supply this week" card when it is in the DOM,
    // otherwise where that card would stand: after the "Exceptions
    // today" card, after the "Value by class" card, after the
    // Released orders card, or before the attention region.
    var supply = document.querySelector('.ov-supply');
    var anchor = supply && supply.parentNode ? supply : null;
    if (!anchor) {
      var exceptions = document.querySelector('.ov-exceptions');
      anchor = exceptions && exceptions.parentNode ? exceptions : null;
    }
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
    regionEls[OVERRIDES_REGION_ID] = section;
    return section;
  }

  function removeOverridesSection() {
    var section = regionEls[OVERRIDES_REGION_ID];
    regionEls[OVERRIDES_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only with the finite numbers overrides,
  // proposed, taken, same_direction and without_proposal, taken and
  // same_direction each no greater than proposed and proposed no
  // greater than overrides; anything else fails the region.
  function overridesAnswerValid(answer) {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
      return false;
    }
    return (
      isMoney(answer.overrides) &&
      isMoney(answer.proposed) &&
      isMoney(answer.taken) &&
      isMoney(answer.same_direction) &&
      isMoney(answer.without_proposal) &&
      answer.taken <= answer.proposed &&
      answer.same_direction <= answer.proposed &&
      answer.proposed <= answer.overrides
    );
  }

  function renderOverrides(answer) {
    if (!overridesAnswerValid(answer)) {
      removeOverridesSection();
      return;
    }
    var section = ensureOverridesSection();

    // Every API value is set as text: the DOM is built node by node,
    // nothing goes through innerHTML.
    while (section.firstChild) {
      section.removeChild(section.firstChild);
    }

    var title = document.createElement('h2');
    title.className = 'ov-overrides-title';
    title.textContent = 'Forecast overrides';
    section.appendChild(title);

    // "Proposed quantity taken in <taken> of <proposed> overrides
    // (<pct>%)" while proposed is above 0 — pct the rounded share of
    // the proposed overrides whose quantity was taken — "No proposed
    // corrections measured yet." when it is 0. The words stay the
    // same for a count of 1.
    var line = document.createElement('p');
    line.className = 'ov-overrides-line';
    line.setAttribute('data-testid', 'ov-overrides-line');
    if (answer.proposed > 0) {
      var pct = Math.round(100 * answer.taken / answer.proposed);
      line.textContent =
        'Proposed quantity taken in ' +
        countLabel(answer.taken) +
        ' of ' +
        countLabel(answer.proposed) +
        ' overrides (' +
        countLabel(pct) +
        '%)';
    } else {
      line.textContent = 'No proposed corrections measured yet.';
    }
    section.appendChild(line);

    // The direction line: only while proposed is above 0 — "Moved
    // the same way as the proposal in <same_direction> of
    // <proposed>".
    if (answer.proposed > 0) {
      var direction = document.createElement('p');
      direction.className = 'ov-overrides-direction';
      direction.setAttribute('data-testid', 'ov-overrides-direction');
      direction.textContent =
        'Moved the same way as the proposal in ' +
        countLabel(answer.same_direction) +
        ' of ' +
        countLabel(answer.proposed);
      section.appendChild(direction);
    }

    // The note: only while without_proposal is above 0 — "Without a
    // proposed correction: <without_proposal> of <overrides>".
    if (answer.without_proposal > 0) {
      var note = document.createElement('p');
      note.className = 'ov-overrides-note';
      note.setAttribute('data-testid', 'ov-overrides-note');
      note.textContent =
        'Without a proposed correction: ' +
        countLabel(answer.without_proposal) +
        ' of ' +
        countLabel(answer.overrides);
      section.appendChild(note);
    }

    var open = document.createElement('a');
    open.className = 'ov-overrides-open';
    open.setAttribute('href', '#/demand');
    open.setAttribute('data-testid', 'ov-overrides-open');
    open.textContent = 'Open Demand';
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
    return global.Api.get(OVERRIDES_PROPOSALS_PATH);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "overrides"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.overrides) {
    global.OverviewPanels.overrides = {
      regionId: OVERRIDES_REGION_ID,
      attach: attach,
      ensure: ensureOverridesSection,
      remove: removeOverridesSection,
      load: load,
      render: renderOverrides,
    };
  }
})(window);
