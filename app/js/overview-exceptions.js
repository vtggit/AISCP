// AIERP planner screen — the Overview view's exceptions panel
// (#/overview, app/js/overview.js): the "Exceptions today" card, a
// card in a module of its own, loaded right before the view. It
// registers itself on window.OverviewPanels under its name,
// "exceptions", as an object with a string regionId —
// 'ov-region-exceptions' — and four functions: attach(host), which
// binds the host's regionEls and countLabel to module variables of
// the same names, so the card's code reads the names it did in the
// view; ensure(), which creates the card if it is not in the DOM;
// remove(), which drops the card; and load(), which makes the
// card's two reads — GET /api/exceptions and, beside it, GET
// /api/exceptions/proposals with its own catch that answers null —
// joined in one Promise.all, and answers that promise, which
// renders the two answers through renderExceptions: a failed list
// read rejects, and a failed measure read only leaves the measure
// line out. The view attaches it at boot with one host object — the
// view's regionEls and countLabel — and calls it where it called
// the card:
// showSkeleton calls the panel's ensure() before its other
// branches; loadRegion takes the panel's load() as the region's
// read ahead of its other branches; the read's failure handler
// calls the panel's remove() ahead of its other branches; activate
// loads the region on every activation where it named the
// exceptions card's region; and reset calls the panel's remove()
// ahead of its other branches.
//
// The view's header, where it named the card, quoted:
//
//   * GET /api/exceptions, the "Exceptions today" card's answer.
//
//   * GET /api/exceptions/proposals, the "Exceptions today" card's
//     measure line, the card's own read beside its list read; a
//     failed read — any status, a network error, or a body that is
//     not an object whose acknowledged and proposed hold the finite
//     numbers with proposed no greater than acknowledged — leaves
//     the line out, the card renders exactly as before;
//
//   * the "Exceptions today" card — GET /api/exceptions, the counts
//     line, the "<n> new today" line when the answer's counts.new is
//     a number above 0, up to three of the unacknowledged rows (the
//     answer's order), the measure line from GET
//     /api/exceptions/proposals — "AISCP had proposed the answer for
//     <proposed> of <acknowledged> acknowledgements (<pct>%)" when
//     acknowledged is above 0, "No acknowledgements measured yet."
//     when it is 0 — directly before the link, the link to
//     #/exceptions and the partial-failure note; a failed measure
//     read leaves the line out — the card renders exactly as
//     before, no error text, no Retry, no skeleton survives;
//     a failed list read removes the card — no error text, no
//     Retry, no skeleton survives;
(function (global) {
  'use strict';

  var EXCEPTIONS_PATH = '/api/exceptions';
  var EXCEPTIONS_PROPOSALS_PATH = '/api/exceptions/proposals';

  // The view's regionEls and countLabel, bound by attach to the
  // names the card's code reads.
  var regionEls;
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  /* --------------------------- exceptions today ------------------------- */

  // The "Exceptions today" card is a load region like the "Value by
  // class" card, with the same silent failure: a failed read — any
  // status, a network error, or a body that is not an object with
  // numeric counts.high / counts.medium / counts.acknowledged and an
  // array rows — removes the section from the DOM. No error text, no
  // Retry and no skeleton survive; the next load recreates the section
  // after the "Value by class" card, or after the Released orders card
  // when that card is absent. The card shows the counts line, up to
  // three of the unacknowledged rows (the answer's order) and the link
  // to the inbox; every API value is inserted as text. When the
  // answer's counts.new is a number above 0, the card shows the
  // "<n> new today" line directly after the counts line; otherwise
  // there is no such element. The measure line comes from the
  // card's own read (GET /api/exceptions/proposals) and stands
  // directly before the link: "AISCP had proposed the answer for
  // <proposed> of <acknowledged> acknowledgements (<pct>%)" when
  // acknowledged is above 0, "No acknowledgements measured yet."
  // when it is 0. A failed measure read — any status, a network
  // error, or a body that is not an object whose acknowledged and
  // proposed are finite numbers with proposed no greater than
  // acknowledged — leaves the line out; the card renders exactly
  // as without the line.

  var EXCEPTIONS_REGION_ID = 'ov-region-exceptions';
  var EXCEPTIONS_TOP_LIMIT = 3;

  function ensureExceptionsSection() {
    var existing = document.getElementById(EXCEPTIONS_REGION_ID);
    if (existing) {
      return existing;
    }
    var section = document.createElement('section');
    section.id = EXCEPTIONS_REGION_ID;
    section.className = 'card ov-exceptions';
    section.setAttribute('aria-label', 'Exceptions today');
    // After the "Value by class" card when it is in the DOM, otherwise
    // after the Released orders card.
    var abc = document.querySelector('.ov-abc');
    var anchor = abc && abc.parentNode ? abc : null;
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
    regionEls[EXCEPTIONS_REGION_ID] = section;
    return section;
  }

  function removeExceptionsSection() {
    var section = regionEls[EXCEPTIONS_REGION_ID];
    regionEls[EXCEPTIONS_REGION_ID] = null;
    if (section && section.parentNode) {
      section.parentNode.removeChild(section);
    }
  }

  // The answer is usable only with an object counts whose high, medium
  // and acknowledged entries are finite numbers, and an array of rows;
  // anything else fails the region.
  function exceptionsAnswerValid(answer) {
    if (!answer || typeof answer !== 'object') {
      return false;
    }
    var counts = answer.counts;
    if (!counts || typeof counts !== 'object') {
      return false;
    }
    return (
      isMoney(counts.high) &&
      isMoney(counts.medium) &&
      isMoney(counts.acknowledged) &&
      Array.isArray(answer.rows)
    );
  }

  // "<title> — <item_code> / <site_code>: <detail>", with the
  // " — <item_code> / <site_code>" part left out when both codes are
  // null (the row is not item-specific).
  function exceptionsRowText(row) {
    var title = row.title == null ? '' : String(row.title);
    var detail = row.detail == null ? '' : String(row.detail);
    var itemCode = row.item_code;
    var siteCode = row.site_code;
    if (itemCode == null && siteCode == null) {
      return title + ': ' + detail;
    }
    return (
      title + ' \u2014 ' +
      (itemCode == null ? '' : String(itemCode)) + ' / ' +
      (siteCode == null ? '' : String(siteCode)) + ': ' + detail
    );
  }

  // The measure is usable only with an object whose acknowledged and
  // proposed entries are finite numbers, proposed no greater than
  // acknowledged; anything else leaves the line out.
  function exceptionsMeasureValid(measure) {
    if (!measure || typeof measure !== 'object' || Array.isArray(measure)) {
      return false;
    }
    return (
      isMoney(measure.acknowledged) &&
      isMoney(measure.proposed) &&
      measure.proposed <= measure.acknowledged
    );
  }

  // "AISCP had proposed the answer for <proposed> of
  // <acknowledged> acknowledgements (<pct>%)" — every number through
  // countLabel, the words the same for a count of 1 — or "No
  // acknowledgements measured yet." when acknowledged is 0.
  function exceptionsMeasureText(measure) {
    if (measure.acknowledged <= 0) {
      return 'No acknowledgements measured yet.';
    }
    var pct = Math.round(100 * measure.proposed / measure.acknowledged);
    return (
      'AISCP had proposed the answer for ' +
      countLabel(measure.proposed) +
      ' of ' +
      countLabel(measure.acknowledged) +
      ' acknowledgements (' +
      countLabel(pct) +
      '%)'
    );
  }

  function renderExceptions(answer, measure) {
    if (!exceptionsAnswerValid(answer)) {
      removeExceptionsSection();
      return;
    }
    var section = ensureExceptionsSection();

    // The top rows: the unacknowledged ones, in the answer's order, up
    // to EXCEPTIONS_TOP_LIMIT.
    var topRows = [];
    for (var i = 0; i < answer.rows.length && topRows.length < EXCEPTIONS_TOP_LIMIT; i++) {
      var row = answer.rows[i];
      if (!row || typeof row !== 'object' || row.acknowledged) {
        continue;
      }
      topRows.push(exceptionsRowText(row));
    }

    // Every API value is inserted as text: the DOM is built node by
    // node, nothing goes through innerHTML.
    while (section.firstChild) {
      section.removeChild(section.firstChild);
    }

    var title = document.createElement('h2');
    title.className = 'ov-exceptions-title';
    title.textContent = 'Exceptions today';
    section.appendChild(title);

    var countsLine = document.createElement('p');
    countsLine.className = 'ov-exceptions-counts';
    countsLine.textContent =
      countLabel(answer.counts.high) + ' high \u00b7 ' +
      countLabel(answer.counts.medium) + ' medium \u00b7 ' +
      countLabel(answer.counts.acknowledged) + ' acknowledged';
    section.appendChild(countsLine);

    // The "new today" line: directly after the counts line, only when
    // the answer's counts.new is a number above 0 — a missing or
    // non-numeric field renders nothing.
    if (isMoney(answer.counts.new) && answer.counts.new > 0) {
      var newLine = document.createElement('p');
      newLine.className = 'ov-exceptions-new';
      newLine.textContent = countLabel(answer.counts.new) + ' new today';
      section.appendChild(newLine);
    }

    if (topRows.length) {
      var list = document.createElement('ul');
      list.className = 'ov-exceptions-top';
      for (var j = 0; j < topRows.length; j++) {
        var item = document.createElement('li');
        item.textContent = topRows[j];
        list.appendChild(item);
      }
      section.appendChild(list);
    } else {
      var none = document.createElement('p');
      none.className = 'ov-exceptions-none';
      none.textContent = 'Nothing waiting.';
      section.appendChild(none);
    }

    // The measure line, directly before the link: the card's own
    // read's answer, set as text like the rest of the card. A
    // failed read — a null catch or a not-usable body — leaves
    // the line out; the card renders exactly as without it.
    if (exceptionsMeasureValid(measure)) {
      var measureLine = document.createElement('p');
      measureLine.className = 'ov-exceptions-measure';
      measureLine.setAttribute('data-testid', 'ov-exceptions-measure');
      measureLine.textContent = exceptionsMeasureText(measure);
      section.appendChild(measureLine);
    }

    var open = document.createElement('a');
    open.className = 'ov-exceptions-open';
    open.setAttribute('href', '#/exceptions');
    open.textContent = 'Open the inbox';
    section.appendChild(open);

    var sourcesFailed = Array.isArray(answer.sources_failed) ? answer.sources_failed : [];
    if (sourcesFailed.length) {
      var partial = document.createElement('p');
      partial.className = 'ov-exceptions-partial';
      partial.textContent = 'Some signals could not be read.';
      section.appendChild(partial);
    }
  }

  // The host the view's attachPanels hands over: the view's
  // regionEls and countLabel, bound to the names above.
  function attach(host) {
    regionEls = host.regionEls;
    countLabel = host.countLabel;
  }

  // The card's two reads, as the view's loadRegion made them: the
  // list, and beside it the measure with its own catch that answers
  // null, joined in one Promise.all. The read's promise settles
  // with [list, measure] and draws nothing; a failed list read
  // still rejects, and a failed measure read only leaves the
  // measure line out. The view draws the answer through the
  // panel's render while the read is the card's latest.
  function load() {
    return Promise.all([
      global.Api.get(EXCEPTIONS_PATH),
      global.Api.get(EXCEPTIONS_PROPOSALS_PATH).catch(function () {
        return null;
      }),
    ]);
  }

  // The view's draw of the card from the read's answer: the list
  // and the measure, as load() settled them.
  function render(results) {
    renderExceptions(results[0], results[1]);
  }

  // The view looks the panel up on window.OverviewPanels under its
  // name, "exceptions"; a panel already registered there is kept.
  global.OverviewPanels = global.OverviewPanels || {};
  if (!global.OverviewPanels.exceptions) {
    global.OverviewPanels.exceptions = {
      regionId: EXCEPTIONS_REGION_ID,
      attach: attach,
      ensure: ensureExceptionsSection,
      remove: removeExceptionsSection,
      load: load,
      render: render,
    };
  }
})(window);
