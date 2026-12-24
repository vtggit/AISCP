// AIERP planner screen — the Guidance view (#/guidance).
//
// #/guidance is the place in AIERP's screens where the guidance the
// product is built under can be read: GET /api/guidance through
// app/js/api.js, fetched only while the view is active — on view
// activation and on the Refresh button
// ([data-testid="guidance-refresh"]). A request-sequence guard renders
// only the newest answer, and a skeleton shows while a fetch is out.
//
// Above the items, the source line ([data-testid="guidance-source"])
// reads "Published <date> from <source> by <published_by>.", <date>
// the first ten characters of publication.published_at.
//
// The items with status active or proposed show in sections by type,
// in the fixed order direction "Direction", boundary "Boundaries",
// roadmap "Roadmap" and design "Design guidance" — a type without such
// items has no section. Inside a section the items are grouped by
// area, the groups in the order their first item has in the answer,
// each under its area_title, the items of a group in the answer's
// order. The items with status retired are listed apart, in a last
// section headed "Retired", in the answer's order and without area
// sub-headings; with no retired item there is no such section.
//
// One block per item ([data-testid="guidance-item"], the key in its
// data-key attribute): the title; the stamp
// ([data-testid="guidance-stamp"], the answer's stamp as text, such
// as SHOP-D-2@caddbcd58d); the statement; and one line
// ([data-testid="guidance-decided"]) reading "Decided by <decided_by>
// on <decided_on>", followed by " under <decided_under>" when that is
// not null, then " (<decided_ref>)" when that is not null, then a
// full stop, then " Changing it takes: <authority>." when authority is
// not null, then " In AIERP since <date>.", <date> the first ten
// characters of since. A proposed item carries a tag
// ([data-testid="guidance-status"]) reading "Proposed", a retired
// item one reading "Retired"; an active item has no tag. The word
// carries the meaning, the colour is only a second signal.
//
// The statement of each item, the statement of each row of an item's
// history and the statement in the looked-up block of a stamp render
// through the statement forms module, app/js/guidance-statement.js,
// which the page loads before this file: its
// window.GuidanceStatement.html applies the statement's three forms
// (code, bold and italic runs; its header has the rules) to the
// escaped text, so the only elements a statement can produce are
// strong, em and code, none with an attribute. The view looks the
// module up at each statement. Without it, a statement shows as its
// escaped text, markers included, and the rest of the view works as
// before. The find input still matches the statement as published,
// markers included.
//
// Every item block carries a "History" button
// ([data-testid="guidance-history"], aria-expanded false while
// closed). Pressing it sends GET /api/guidance/items/<key> once, the
// key URL-encoded, through app/js/api.js, marks the button
// aria-expanded true and opens the item's history — a list
// ([data-testid="guidance-versions"]) inside the block that holds the
// skeleton rows and carries aria-busy="true" while its read is out.
// One row
// ([data-testid="guidance-version"]) per entry of the answer's
// versions, in the answer's order (the newest first): the version's
// stamp, its statement, the line "Decided by <decided_by> on
// <decided_on>", and its period — "In AIERP since <first date>
// (<first source>). Current." for a version with current true,
// "In AIERP from <first date> (<first source>) to <last date>
// (<last source>)." for any other, a date the first ten characters of
// that publication's published_at. A version whose status is proposed
// or retired also carries the word "Proposed" or "Retired". When the
// answer's current is false, a line
// ([data-testid="guidance-withdrawn"]) above the rows reads "This item
// is no longer published.". Pressing the button again closes the list
// without a request; opening it again sends the request again. A
// failed read shows Shared.loadErrorText's line for "the history" in
// the list's place, with a Retry that sends the request again, as a
// close and open again does — except a 401, which shows no local
// error and leaves the sign-out to the shell. Only the newest answer
// renders: one arriving after the
// list was closed, after a newer request for the same item, after a
// Refresh or after the sign-out is discarded, and a Refresh and the
// sign-out close every open history. A re-render of the list (a find
// keystroke or a Refresh) never leaves an item marked expanded while
// its history is absent.
//
// The find input ([data-testid="guidance-find"]), labelled "Find a key
// or a word", narrows the screen as the user types: an item stays
// when its key, its stamp, its title or its statement contains the
// typed text, compared without regard to case and after trimming the
// typed text; a section or an area group with no item left is not
// shown. The count ([data-testid="guidance-count"]) reads "<M> items"
// while the input is empty and "<N> of <M> items" otherwise, M the
// number of items in the answer and N the number shown; when nothing
// matches the screen reads "No item matches." in place of the
// sections. When the hash carries a find value in its query string,
// as in #/guidance?find=SHOP-D-2, the screen opens with that text,
// URL-decoded, in the find input and already applied — the hash is
// read the way app/js/queue.js reads its own query string. A
// keystroke's re-render leaves the typing where it is: the place
// keeper notes the input and its caret, and the new input takes the
// focus and the same caret; a redraw for any other reason leaves
// the focus where the user left it.
//
// When the trimmed find text is a stamp no item of the answer carries
// exactly, the stamp lookup's block
// ([data-testid="guidance-lookup"]) shows above the item sections, in
// place of "No item matches." when nothing matches. The lookup is a
// panel of its own in app/js/guidance-lookup.js, whose header says
// what it asks and shows (see "Panels" below).
//
// Above every other body, in every state — loading, a failed load,
// nothing published and published alike — stands the terms glossary
// ([data-testid="guidance-glossary"]): one collapsible panel, closed
// by default, whose button ([data-testid="guidance-glossary-toggle"])
// opens a list of every term the planner screens use, in
// alphabetical order by display term, each with a plain sentence or
// two. The glossary is static client-side content shipped with this
// file: it reads no API answer and no publication state, the find
// text neither filters nor marks its terms, and its open or closed
// state lives in module state, so a find keystroke or a Refresh
// re-render leaves the terms and the panel's state as they were.
// Only the toggle changes the state, and a sign-out closes it. An
// open panel takes at most two fifths of the window and scrolls in
// itself, so the matches of a search and the line of a failed load
// stay in view beneath it; it keeps its place across a redraw.
//
// With publication null the screen reads "No guidance has been
// published to AIERP yet." and shows no source line, no find input
// and no count. A failed fetch, or an answer answerValid refuses,
// shows the "Couldn't load the guidance" line Shared.loadErrorText
// writes, with the read's own message when there is one, with a
// "Retry" button that sends the request again, and the rest of the
// app works as before.
//
// The screen is read-only: it has no control that writes, and it
// sends no POST, PUT or DELETE. Every API value is set as text, never
// as markup, the colours come only from tokens.css, the answer lives
// in module state, sign-out clears the answer and the find text, and
// an answer arriving after sign-out is discarded.
//
// Panels: a part of the screen can live in a module of its own, a
// panel, registered on window.GuidancePanels under its name. Today
// that is the stamp lookup, "lookup", loaded before this file. The
// view lists its panels in PANEL_NAMES. At boot it attaches each one
// whose script loaded, handing it one host object, and names the
// host's functions as below. A panel has attach, render (its block,
// or nothing) and reset (the sign-out). It may have findChanged (the
// find text or the answer changed), reloading (a re-read of the
// guidance starts) and click (a button the view does not handle
// itself was pressed; true when the button was the panel's own). The
// panels' blocks render in the view's panel order, above the item
// sections. When nothing matches and a panel has a block, they show
// in place of "No item matches.". A panel whose script did not load
// is absent: the screen works without it and asks nothing for it.
(function (global) {
  'use strict';

  var VIEW_ID = 'view-guidance';
  var ROOT_ID = 'guidance-root';
  var APP_ID = 'app';
  var LIST_PATH = '/api/guidance';

  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the guidance';
  var NOT_PUBLISHED = 'No guidance has been published to AISCP yet.';
  var NO_MATCH = 'No item matches.';
  var FIND_LABEL = 'Find a key or a word';

  var HISTORY_BUTTON = 'History';
  // The thing the failed history read's line names; Shared.loadErrorText
  // writes the list's line from it.
  var HISTORY_WHAT = 'the history';
  var WITHDRAWN_LINE = 'This item is no longer published.';

  var GLOSSARY_TOGGLE = 'Terms and abbreviations';
  // The glossary, static client-side content: the terms the planner
  // screens use, in alphabetical order by display term, each with a
  // plain sentence or two. The panel renders from this list alone,
  // never from an API answer.
  var GLOSSARY_TERMS = [
    {
      term: 'ABC class',
      definition:
        'A, B or C by annual value, which is a year of demand times the unit cost. The item-sites that make up the first 80% of the total value are A, the next 15% are B and the rest are C; one without demand, a cost or a recommendation has no class.'
    },
    {
      term: 'ADU',
      definition:
        'Average daily usage: the demand of the last 90 days divided by 90, unless a setting gives another number of days. The levels of a buffer are worked out from it.'
    },
    {
      term: 'Average',
      definition:
        'A forecast method: the average of the last 12 buckets, the same for every bucket ahead.'
    },
    {
      term: 'Bias',
      definition:
        'How far the forecasts were off in total, as a share of the actual demand. Above zero they were too high, below zero too low.'
    },
    {
      term: 'Bucket',
      definition:
        'A period of 30 days. The demand history and the forecasts are counted in buckets.'
    },
    {
      term: 'Damped trend',
      definition:
        'A forecast method: it follows the recent rise or fall in demand, which levels off in the buckets further ahead.'
    },
    {
      term: 'DDMRP',
      definition:
        'Demand-driven material requirements planning: planning with stock buffers. A buffered item-site is ordered when its net flow falls to the top of yellow, not from a forecast.'
    },
    {
      term: 'Demand pattern',
      definition:
        'How demand comes: smooth (often, in steady amounts), erratic (often, in uneven amounts), intermittent (now and then, in steady amounts) or lumpy (now and then, in uneven amounts). Often means in more than three of four buckets, and uneven means that the amounts spread by 70% of their average or more.'
    },
    {
      term: 'DLT',
      definition:
        'Decoupled lead time: the days a buffer is sized to cover. It is the average lead time of the item\u2019s receipts in the last two years or, when there are none, the lead time set in the ERP.'
    },
    {
      term: 'EOQ',
      definition:
        'Economic order quantity: the order size at which the yearly cost of placing orders and holding the stock is lowest. It counts $50 for an order and 25% of the unit cost for a year of holding, unless set otherwise, and stays between 7 and 365 days of demand.'
    },
    {
      term: 'Fill rate',
      definition:
        'The share of demand that is served straight from stock. A setting can make the service levels mean this share.'
    },
    {
      term: 'Forecast methods',
      definition:
        'Average, Simple smoothing, Damped trend, Seasonal and Irregular demand, each explained here under its own name. Of those that suit its demand pattern, an item-site gets the one with the smallest error over its last 6 buckets; with fewer than 12 buckets of history it gets Average.'
    },
    {
      term: 'Irregular demand',
      definition:
        'A forecast method for intermittent and lumpy demand: the usual amount spread over the usual time between two demands.'
    },
    {
      term: 'MAE',
      definition:
        'Mean absolute error: by how many units, on average, the forecast missed a bucket\u2019s demand over the last 6 buckets. The baseline beside it is the error that Average would have had.'
    },
    {
      term: 'Net flow',
      definition:
        'Stock on hand plus open supply minus qualified demand, which is the sales orders due by now and the unusually large ones within the lead time. At or below the top of yellow, the buffer asks for an order up to the top of green.'
    },
    {
      term: 'P90 lead time',
      definition:
        'The days within which nine out of ten of a supplier\u2019s receipts arrived.'
    },
    {
      term: 'Reorder point',
      definition:
        'The stock level, on hand plus on order, below which a new order is due: the demand expected during the lead time plus safety stock. The screens also call it ROP or RPO.'
    },
    {
      term: 'Safety stock',
      definition:
        'The stock held on top of the expected demand, for when demand is higher or a supplier later than usual. The service level sets how much.'
    },
    {
      term: 'Seasonal',
      definition:
        'A forecast method: it repeats the shape of the past years, each of 12 buckets. An item-site needs 30 buckets of history before it can get this method.'
    },
    {
      term: 'Service level',
      definition:
        'The chance that the stock lasts until a new order arrives, which safety stock is set to reach. The defaults are 95% or, with a level per class switched on, 98% for class A, 95% for B and 90% for C.'
    },
    {
      term: 'Simple smoothing',
      definition:
        'A forecast method: an average in which the recent buckets count more than the older ones.'
    },
    {
      term: 'Standing grant',
      definition:
        'An admin\u2019s permission to send the due orders of the order plan, or the due transfers, to the ERP without a person confirming each run. It sets a highest value per order and per day and a highest age of the data, and what it sends lands on hold in the ERP.'
    },
    {
      term: 'TOG',
      definition:
        'Top of green: the highest level of a buffer, in whole units. An order fills the net flow up to this level.'
    },
    {
      term: 'TOR',
      definition:
        'Top of red: the lowest level of a buffer, in whole units. Below it the stock may run out before the next order arrives.'
    },
    {
      term: 'TOY',
      definition:
        'Top of yellow: the middle level of a buffer, in whole units. When the net flow is at or below it, the buffer asks for an order.'
    }
  ];

  // The glossary panel's own state: open or closed. It lives here,
  // in module state, so a find keystroke and a Refresh re-render
  // leave it as it is; only the panel's toggle changes it.
  var glossaryOpen = false;

  // The type sections in the order they render, with their headings.
  // The retired items are not a type: they get the last section.
  var TYPE_SECTIONS = [
    { type: 'direction', heading: 'Direction' },
    { type: 'boundary', heading: 'Boundaries' },
    { type: 'roadmap', heading: 'Roadmap' },
    { type: 'design', heading: 'Design guidance' }
  ];
  var RETIRED_HEADING = 'Retired';

  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the body

  var state = {
    data: null, // the newest successful answer
    loading: false, // a fetch is out
    error: null, // the newest failed load's line
    find: '' // the find input's text, as typed
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0;

  // The per-item history: the key maps to its own little state — the
  // list is open or closed, an answer is out, the failed read's line
  // (or null), the newest answer held, and the request's sequence, so
  // an answer that is no longer the newest for its item is discarded.
  // The state is kept across the find keystrokes' re-renders, so an
  // open list survives them.
  var historyState = {};

  // Bumped on a Refresh and on the sign-out: every in-flight history
  // answer belongs to the past session then, and every open list
  // closes.
  var historyEpoch = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  // A value to set as text: null and undefined read as nothing, every
  // other value through String.
  function str(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  // The first ten characters of a date-time string: the date part.
  function dateOf(value) {
    return typeof value === 'string' ? value.slice(0, 10) : '';
  }

  /* --------------------- the statement's forms ----------------------- */

  // The statement's html: the statement forms module,
  // window.GuidanceStatement, which the page loads before this file,
  // is looked up at each call; when it holds a function html it
  // answers html(value) — the escaped text with the statement's three
  // forms applied — and without it the statement shows as its escaped
  // text, markers included.
  function statementHtml(value) {
    var forms = window.GuidanceStatement;
    if (forms && typeof forms.html === 'function') {
      return forms.html(value);
    }
    return esc(str(value));
  }

  function answerValid(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return false;
    }
    var publication = payload.publication;
    if (
      publication !== null &&
      (typeof publication !== 'object' || Array.isArray(publication))
    ) {
      return false;
    }
    return Array.isArray(payload.items);
  }

  // The items the screen can show: the answer's items that are
  // objects, in the answer's order.
  function itemsOf(payload) {
    var items = payload.items;
    var usable = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (item && typeof item === 'object' && !Array.isArray(item)) {
        usable.push(item);
      }
    }
    return usable;
  }

  // The find text an item answers to: its key, stamp, title or
  // statement contains the typed text, without regard to case and
  // after trimming the typed text.
  function matches(item, needle) {
    if (needle === '') {
      return true;
    }
    var fields = [item.key, item.stamp, item.title, item.statement];
    for (var i = 0; i < fields.length; i++) {
      var value = fields[i];
      if (typeof value === 'string' && value.toLowerCase().indexOf(needle) !== -1) {
        return true;
      }
    }
    return false;
  }

  // The decided line of one item, word for word.
  function decidedLine(item) {
    var line =
      'Decided by ' + esc(str(item.decided_by)) + ' on ' + esc(str(item.decided_on));
    if (item.decided_under !== null && item.decided_under !== undefined) {
      line += ' under ' + esc(str(item.decided_under));
    }
    if (item.decided_ref !== null && item.decided_ref !== undefined) {
      line += ' (' + esc(str(item.decided_ref)) + ')';
    }
    line += '.';
    if (item.authority !== null && item.authority !== undefined) {
      line += ' Changing it takes: ' + esc(str(item.authority)) + '.';
    }
    line += ' In AISCP since ' + esc(dateOf(item.since)) + '.';
    return line;
  }

  // The history state of one item, created on first touch.
  function historyOf(key) {
    if (!Object.prototype.hasOwnProperty.call(historyState, key)) {
      historyState[key] = {
        open: false,
        loading: false,
        error: null,
        payload: null,
        seq: 0
      };
    }
    return historyState[key];
  }

  function historyValid(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return false;
    }
    if (!Array.isArray(payload.versions)) {
      return false;
    }
    for (var i = 0; i < payload.versions.length; i++) {
      var version = payload.versions[i];
      if (!version || typeof version !== 'object' || Array.isArray(version)) {
        return false;
      }
    }
    return true;
  }

  // The period line of one version, word for word.
  function periodLine(version) {
    var first = version.first && typeof version.first === 'object' ? version.first : {};
    var last = version.last && typeof version.last === 'object' ? version.last : {};
    if (version.current === true) {
      return (
        'In AISCP since ' +
        esc(dateOf(first.published_at)) +
        ' (' +
        esc(str(first.source)) +
        '). Current.'
      );
    }
    return (
      'In AISCP from ' +
      esc(dateOf(first.published_at)) +
      ' (' +
      esc(str(first.source)) +
      ') to ' +
      esc(dateOf(last.published_at)) +
      ' (' +
      esc(str(last.source)) +
      ').'
    );
  }

  /* ------------------------------ building ----------------------------- */

  // One row of the item's history, one per version of the answer.
  function versionRowHtml(version) {
    var tag = '';
    if (version.status === 'proposed') {
      tag =
        '<span class="g-status g-status-proposed" data-testid="guidance-version-status">Proposed</span>';
    } else if (version.status === 'retired') {
      tag =
        '<span class="g-status g-status-retired" data-testid="guidance-version-status">Retired</span>';
    }
    return (
      '<div class="g-version" data-testid="guidance-version">' +
      '<div class="g-version-head">' +
      '<span class="g-version-stamp">' + esc(str(version.stamp)) + '</span>' +
      tag +
      '</div>' +
      '<p class="g-version-statement">' + statementHtml(version.statement) + '</p>' +
      '<p class="g-version-decided">Decided by ' +
      esc(str(version.decided_by)) +
      ' on ' +
      esc(str(version.decided_on)) +
      '</p>' +
      '<p class="g-version-period">' + periodLine(version) + '</p>' +
      '</div>'
    );
  }

  // The skeleton rows of the item's history while its read is out.
  function historySkeletonHtml() {
    return (
      '<div class="g-history-skel" data-testid="guidance-versions-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel skel-line"></div>' +
      '</div>'
    );
  }

  // The history of one item, below its lines: the "History" button and
  // the list it opens, hidden while the history is closed.
  function historyHtml(item) {
    var history = historyOf(item.key);
    var body = '';
    if (history.open) {
      if (history.loading) {
        body = historySkeletonHtml();
      } else if (history.error) {
        body =
          '<div class="g-history-error" role="alert">' +
          '<p class="g-history-error-msg" data-testid="guidance-history-error">' +
          esc(history.error) +
          '</p>' +
          '<button type="button" class="btn btn-secondary g-history-retry" ' +
          'data-testid="guidance-history-retry">Retry</button>' +
          '</div>';
      } else {
        var payload = history.payload;
        if (payload && payload.current === false) {
          body +=
            '<p class="g-history-withdrawn" data-testid="guidance-withdrawn">' +
            esc(WITHDRAWN_LINE) +
            '</p>';
        }
        var versions = payload && Array.isArray(payload.versions) ? payload.versions : [];
        for (var i = 0; i < versions.length; i++) {
          var version = versions[i];
          if (version && typeof version === 'object' && !Array.isArray(version)) {
            body += versionRowHtml(version);
          }
        }
      }
    }
    return (
      '<div class="g-history">' +
      '<button type="button" class="btn btn-secondary g-history-btn" ' +
      'data-testid="guidance-history" aria-expanded="' +
      (history.open ? 'true' : 'false') +
      '">' +
      esc(HISTORY_BUTTON) +
      '</button>' +
      '<div class="g-history-body" data-testid="guidance-versions"' +
      (history.open ? '' : ' hidden') +
      (history.open && history.loading ? ' aria-busy="true"' : '') +
      '>' +
      body +
      '</div>' +
      '</div>'
    );
  }

  function itemHtml(item) {
    var tag = '';
    if (item.status === 'proposed') {
      tag =
        '<span class="g-status g-status-proposed" data-testid="guidance-status">Proposed</span>';
    } else if (item.status === 'retired') {
      tag =
        '<span class="g-status g-status-retired" data-testid="guidance-status">Retired</span>';
    }
    return (
      '<article class="g-item" data-testid="guidance-item" data-row="' +
      esc(item.key) +
      '" data-key="' +
      esc(item.key) +
      '">' +
      '<header class="g-item-head">' +
      '<h4 class="g-item-title">' + esc(str(item.title)) + '</h4>' +
      tag +
      '<span class="g-stamp" data-testid="guidance-stamp">' +
      esc(str(item.stamp)) +
      '</span>' +
      '</header>' +
      '<p class="g-item-statement">' + statementHtml(item.statement) + '</p>' +
      '<p class="g-item-decided" data-testid="guidance-decided">' +
      decidedLine(item) +
      '</p>' +
      historyHtml(item) +
      '</article>'
    );
  }

  // The area groups of one type section: the groups in the order their
  // first item has in the answer, each under its area_title, the
  // items of a group in the answer's order.
  function areaGroupsHtml(typeItems) {
    var groups = [];
    var byArea = {};
    for (var i = 0; i < typeItems.length; i++) {
      var item = typeItems[i];
      var areaId = typeof item.area === 'string' ? item.area : '\u0000' + str(item.area);
      if (!Object.prototype.hasOwnProperty.call(byArea, areaId)) {
        byArea[areaId] = { areaTitle: item.area_title, items: [] };
        groups.push(byArea[areaId]);
      }
      byArea[areaId].items.push(item);
    }
    var html = '';
    for (var g = 0; g < groups.length; g++) {
      var group = groups[g];
      var itemsHtml = '';
      for (var j = 0; j < group.items.length; j++) {
        itemsHtml += itemHtml(group.items[j]);
      }
      html +=
        '<div class="g-area">' +
        '<h3 class="g-area-title">' + esc(str(group.areaTitle)) + '</h3>' +
        '<div class="g-items">' + itemsHtml + '</div>' +
        '</div>';
    }
    return html;
  }

  // The sections of the content: the active and proposed items by
  // type (a type without such items has no section), then the retired
  // items apart, in the answer's order and without area sub-headings.
  // The find text narrows: a section or an area group with no item
  // left is not shown.
  function sectionsHtml(items) {
    var needle = state.find.trim().toLowerCase();
    var html = '';
    var visibleCount = 0;

    for (var s = 0; s < TYPE_SECTIONS.length; s++) {
      var meta = TYPE_SECTIONS[s];
      var typeItems = [];
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        if (
          item.type === meta.type &&
          (item.status === 'active' || item.status === 'proposed') &&
          matches(item, needle)
        ) {
          typeItems.push(item);
        }
      }
      if (typeItems.length === 0) {
        continue; // a type without such items has no section
      }
      html +=
        '<section class="g-section">' +
        '<h2 class="g-section-title">' + esc(meta.heading) + '</h2>' +
        areaGroupsHtml(typeItems) +
        '</section>';
      visibleCount += typeItems.length;
    }

    var retired = [];
    for (var r = 0; r < items.length; r++) {
      var retiredItem = items[r];
      if (retiredItem.status === 'retired' && matches(retiredItem, needle)) {
        retired.push(retiredItem);
      }
    }
    if (retired.length > 0) {
      var retiredHtml = '';
      for (var k = 0; k < retired.length; k++) {
        retiredHtml += itemHtml(retired[k]);
      }
      html +=
        '<section class="g-section g-section-retired">' +
        '<h2 class="g-section-title">' + esc(RETIRED_HEADING) + '</h2>' +
        '<div class="g-items">' + retiredHtml + '</div>' +
        '</section>';
      visibleCount += retired.length;
    }

    return { html: html, visibleCount: visibleCount };
  }

  function barHtml(total, visible, showControls) {
    var findHtml = '';
    if (showControls) {
      var text =
        state.find.trim() === ''
          ? total + ' items'
          : visible + ' of ' + total + ' items';
      findHtml =
        '<div class="g-find">' +
        '<label class="g-find-label" for="guidance-find-input">' +
        esc(FIND_LABEL) +
        '</label>' +
        '<input id="guidance-find-input" type="text" class="g-find-input" ' +
        'data-testid="guidance-find" value="' +
        esc(state.find) +
        '" placeholder="' +
        esc(FIND_LABEL) +
        '">' +
        '</div>' +
        '<span class="g-count" data-testid="guidance-count">' + esc(text) + '</span>';
    }
    return (
      '<div class="g-bar">' +
      findHtml +
      '<button type="button" class="btn btn-secondary g-refresh" data-testid="guidance-refresh">Refresh</button>' +
      '</div>'
    );
  }

  function skeletonHtml() {
    return (
      '<div class="g-skel" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel g-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml() {
    return (
      '<div class="g-error" role="alert">' +
      '<p class="g-error-msg" data-testid="guidance-error">' + esc(state.error) + '</p>' +
      '<button type="button" class="btn btn-secondary g-retry" data-testid="guidance-retry">Retry</button>' +
      '</div>'
    );
  }

  function notPublishedHtml() {
    return (
      '<p class="g-note" data-testid="guidance-nopub">' + esc(NOT_PUBLISHED) + '</p>'
    );
  }

  function noMatchHtml() {
    return '<p class="g-note" data-testid="guidance-nomatch">' + esc(NO_MATCH) + '</p>';
  }

  // The terms glossary: one collapsible panel above the body, closed
  // by default. It renders from GLOSSARY_TERMS alone — no API answer,
  // no find text — so it stands in every state and its terms are
  // unchanged by a find keystroke or a Refresh. The body is drawn
  // but hidden while the panel is closed, and shown whole while it
  // is open.
  function glossaryHtml() {
    var body = '<dl class="g-glossary-list">';
    for (var i = 0; i < GLOSSARY_TERMS.length; i++) {
      body +=
        '<div class="g-glossary-term" data-testid="guidance-glossary-term" data-term="' +
        esc(GLOSSARY_TERMS[i].term) +
        '">' +
        '<dt class="g-glossary-term-name" data-testid="guidance-glossary-term-name">' +
        esc(GLOSSARY_TERMS[i].term) +
        '</dt>' +
        '<dd class="g-glossary-definition" data-testid="guidance-glossary-definition">' +
        esc(GLOSSARY_TERMS[i].definition) +
        '</dd></div>';
    }
    body += '</dl>';
    return (
      '<section class="g-glossary" data-testid="guidance-glossary">' +
      '<button type="button" class="btn btn-secondary g-glossary-toggle" ' +
      'data-testid="guidance-glossary-toggle" aria-expanded="' +
      (glossaryOpen ? 'true' : 'false') +
      '" aria-controls="guidance-glossary-body">' +
      esc(GLOSSARY_TOGGLE) +
      '</button>' +
      '<div class="g-glossary-body" id="guidance-glossary-body" ' +
      'data-testid="guidance-glossary-body" tabindex="0" role="region" aria-label="' +
      esc(GLOSSARY_TOGGLE) +
      '"' +
      (glossaryOpen ? '' : ' hidden') +
      '>' +
      body +
      '</div></section>'
    );
  }

  // The content: the source line above the items, the panels' blocks
  // above the sections while a panel has one, and — with the find
  // text narrowing away every item — "No item matches." in place of
  // the sections, a panel's block standing in for the note when out.
  function contentHtml(payload, sections) {
    var publication = payload.publication;
    var source =
      '<p class="g-source" data-testid="guidance-source">Published ' +
      esc(dateOf(publication.published_at)) +
      ' from ' +
      esc(str(publication.source)) +
      ' by ' +
      esc(str(publication.published_by)) +
      '.</p>';
    if (sections.visibleCount === 0 && state.find.trim() !== '') {
      // Nothing matches: a panel's block stands in for the note.
      var panelHtml = panelsHtml();
      if (panelHtml !== '') {
        return source + panelHtml;
      }
      return source + noMatchHtml();
    }
    // Sections visible: the panels' blocks, when out, render above them.
    return (
      source +
      panelsHtml() +
      '<div class="g-sections">' +
      sections.html +
      '</div>'
    );
  }

  function shellHtml() {
    var bar;
    var body;
    if (state.error) {
      // A failed load, on the first read or a re-read: the error box.
      bar = barHtml(0, 0, false);
      body = glossaryHtml() + errorHtml();
    } else if (!state.data || state.loading) {
      // The first read is out, or a re-read of an answer already held:
      // the bar without the find controls and the skeleton.
      bar = barHtml(0, 0, false);
      body = glossaryHtml() + skeletonHtml();
    } else if (!state.data.publication) {
      // Nothing published: the note, and no source line, find input or
      // count.
      bar = barHtml(0, 0, false);
      body = glossaryHtml() + notPublishedHtml();
    } else {
      var items = itemsOf(state.data);
      var sections = sectionsHtml(items);
      bar = barHtml(items.length, sections.visibleCount, true);
      body = glossaryHtml() + contentHtml(state.data, sections);
    }
    return '<div class="g">' + bar + '<div class="g-body">' + body + '</div></div>';
  }

  function draw() {
    if (!rootEl) {
      return;
    }
    rootEl.innerHTML = shellHtml();
  }

  function render() {
    if (!rootEl) {
      return;
    }
    if (redraw) {
      redraw(draw, state.find.trim().toLowerCase());
    } else {
      draw();
    }
  }

  /* ------------------------------ loading ------------------------------ */

  function load() {
    seq += 1;
    var mySeq = seq;
    // A re-read (a Refresh, or the view's activation) closes every
    // open history and makes its in-flight answers stale.
    historyEpoch += 1;
    historyState = {};
    // And a panel that still holds an in-flight answer forgets it —
    // an answer it already holds stays.
    reloadingPanels();
    state.loading = true;
    state.error = null;
    render();
    global.Api.get(LIST_PATH).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch is out, or signed out: this answer is stale
        }
        state.loading = false;
        if (!answerValid(payload)) {
          state.data = null;
          state.error = global.Shared.loadErrorText(LOAD_WHAT, null);
        } else {
          state.data = payload;
          // The answer changed: a panel may now look something up, or
          // forget what it was looking up.
          findChangedPanels();
        }
        render();
      },
      function (error) {
        if (mySeq !== seq) {
          return;
        }
        state.loading = false;
        state.error = global.Shared.loadErrorText(LOAD_WHAT, error);
        render();
      }
    );
  }

  /* ------------------------------ history ----------------------------- */

  // The "History" button of one item: closed, open the list and send
  // the request; open, close it again without a request.
  function toggleHistory(key) {
    var history = historyOf(key);
    if (history.open) {
      closeHistory(key);
      return;
    }
    history.open = true;
    requestHistory(key);
  }

  // The item's history read: the list marked loading, its error and
  // its answer cleared and its sequence stepped, then the request
  // sent. The open and the Retry both go through it.
  function requestHistory(key) {
    var history = historyOf(key);
    history.loading = true;
    history.error = null;
    history.payload = null;
    history.seq += 1;
    var mySeq = history.seq;
    var myEpoch = historyEpoch;
    render();
    global.Api.get('/api/guidance/items/' + encodeURIComponent(key)).then(
      function (payload) {
        // A Refresh or the sign-out (a newer epoch), or a close or a
        // newer request for this item (a newer sequence), made this
        // answer stale: it is discarded.
        if (myEpoch !== historyEpoch || mySeq !== history.seq) {
          return;
        }
        history.loading = false;
        if (!historyValid(payload)) {
          history.error = global.Shared.loadErrorText(HISTORY_WHAT, null);
          history.payload = null;
        } else {
          history.payload = payload;
        }
        render();
      },
      function (error) {
        if (myEpoch !== historyEpoch || mySeq !== history.seq) {
          return;
        }
        history.loading = false;
        if (error && error.unauthorized) {
          // A 401: the shell owns the sign-out — app/js/api.js cleared
          // the token and ran the unauthorized handler. No local error,
          // and the list closes quietly behind the sign-in screen.
          history.open = false;
          history.payload = null;
        } else {
          history.error = global.Shared.loadErrorText(HISTORY_WHAT, error);
          history.payload = null;
        }
        render();
      }
    );
  }

  function closeHistory(key) {
    var history = historyOf(key);
    history.open = false;
    history.loading = false;
    history.error = null;
    history.payload = null;
    history.seq += 1; // an answer still out the door is stale now
    render();
  }

  /* ------------------------------ panels ------------------------------ */

  // The view's panels, by name, in the order their blocks render:
  // each is a module registered on window.GuidancePanels under its
  // name, its script loaded before this file.
  var PANEL_NAMES = ['lookup'];

  // The attached panels, empty at first: attachPanels fills them at
  // boot, in the view's panel order.
  var panels = [];

  // Attach the panels whose script loaded: for each name in the
  // view's panel order, the panel registered under it on
  // window.GuidancePanels — when it has attach, render and reset — is
  // attached, handed one host object, and added to the list. The
  // host's functions: the view's own render, str, dateOf,
  // statementHtml, historyValid and itemsOf; find, which answers
  // state.find; setFind, which sets it; and data, which answers
  // state.data. A panel whose script did not load is simply absent:
  // the screen works without it and asks nothing for it.
  function attachPanels() {
    var host = {
      render: render,
      str: str,
      dateOf: dateOf,
      statementHtml: statementHtml,
      historyValid: historyValid,
      itemsOf: itemsOf,
      find: function () {
        return state.find;
      },
      setFind: function (text) {
        state.find = text;
      },
      data: function () {
        return state.data;
      }
    };
    var registered = global.GuidancePanels || {};
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = registered[PANEL_NAMES[i]];
      if (
        panel &&
        typeof panel.attach === 'function' &&
        typeof panel.render === 'function' &&
        typeof panel.reset === 'function'
      ) {
        panel.attach(host);
        panels.push(panel);
      }
    }
  }

  // The panels' blocks, in the view's panel order: each attached
  // panel's render(), a panel without a block adds nothing.
  function panelsHtml() {
    var html = '';
    for (var i = 0; i < panels.length; i++) {
      html += panels[i].render();
    }
    return html;
  }

  // The sign-out: every attached panel forgets its state.
  function resetPanels() {
    for (var i = 0; i < panels.length; i++) {
      panels[i].reset();
    }
  }

  // The find text or the answer changed: every panel that has a
  // findChanged runs it.
  function findChangedPanels() {
    for (var i = 0; i < panels.length; i++) {
      if (typeof panels[i].findChanged === 'function') {
        panels[i].findChanged();
      }
    }
  }

  // A re-read of the guidance starts: every panel that has a
  // reloading runs it.
  function reloadingPanels() {
    for (var i = 0; i < panels.length; i++) {
      if (typeof panels[i].reloading === 'function') {
        panels[i].reloading();
      }
    }
  }

  // A button the view does not handle itself: the panels' click, in
  // order, until the first that answers true — the button was its
  // own.
  function clickPanels(testId) {
    for (var i = 0; i < panels.length; i++) {
      if (typeof panels[i].click !== 'function') {
        continue;
      }
      if (panels[i].click(testId) === true) {
        return;
      }
    }
  }

  /* ------------------------------ events ------------------------------- */

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    var button = target.closest('button');
    if (!button || !rootEl.contains(button)) {
      return;
    }
    var testId = button.getAttribute('data-testid');
    if (testId === 'guidance-refresh' || testId === 'guidance-retry') {
      load();
    } else if (testId === 'guidance-glossary-toggle') {
      // The glossary panel's own toggle: the panel opens or closes,
      // and nothing else changes — no request, no find change.
      glossaryOpen = !glossaryOpen;
      render();
    } else if (testId === 'guidance-history') {
      var item = button.closest('[data-testid="guidance-item"]');
      var key = item ? item.getAttribute('data-key') : null;
      if (typeof key === 'string' && key !== '') {
        toggleHistory(key);
      }
    } else if (testId === 'guidance-history-retry') {
      // The failed read's Retry: the item's key the way the History
      // button's branch finds it; while the item's list is open, the
      // read goes out again.
      var retryItem = button.closest('[data-testid="guidance-item"]');
      var retryKey = retryItem ? retryItem.getAttribute('data-key') : null;
      if (
        typeof retryKey === 'string' &&
        retryKey !== '' &&
        historyOf(retryKey).open
      ) {
        requestHistory(retryKey);
      }
    } else {
      // A button the view does not handle itself: the panels' click,
      // in order, until one says it was its own.
      clickPanels(testId);
    }
  }

  function onRootInput(event) {
    var target = event.target;
    if (!target || target.getAttribute('data-testid') !== 'guidance-find') {
      return;
    }
    state.find = typeof target.value === 'string' ? target.value : '';
    findChangedPanels(); // the find text changed: a panel reacts
    render();
  }

  /* ------------------------------ activation --------------------------- */

  // The find the URL hash carries, if any: ?find=... after the view's
  // own hash part, read the way app/js/queue.js reads its own query
  // string — URLSearchParams URL-decodes the value.
  function findFromHash() {
    var hash = global.location.hash || '';
    var queryIndex = hash.indexOf('?');
    if (queryIndex === -1) {
      return null;
    }
    var params = new URLSearchParams(hash.slice(queryIndex + 1));
    return params.get('find');
  }

  function viewActive() {
    var view = document.getElementById(VIEW_ID);
    return !!view && view.classList.contains('is-active');
  }

  function activate() {
    if (!rootEl) {
      return;
    }
    // A link into the view: the hash's find value, URL-decoded, opens
    // in the find input and already applied. A hash without one keeps
    // the find as it is (sign-out clears it, the way the queue keeps
    // its filter across views).
    var linked = findFromHash();
    if (linked !== null) {
      state.find = linked;
    }
    if (!rootEl.firstElementChild) {
      render();
    }
    var appEl = document.getElementById(APP_ID);
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the skeleton stays put.
      return;
    }
    load();
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    historyEpoch += 1; // and so does every in-flight history answer
    historyState = {};
    resetPanels(); // and so does every panel's in-flight answer
    state.data = null;
    state.loading = false;
    state.error = null;
    state.find = ''; // sign-out clears the find text
    glossaryOpen = false; // and closes the terms
    render();
  }

  function onAppVisibility() {
    var appEl = document.getElementById(APP_ID);
    if (!appEl || appEl.hidden) {
      return;
    }
    if (viewActive()) {
      activate();
    }
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('input', onRootInput);
    redraw = window.Shared.placeKeeper(rootEl, '.g-body', ['.g-glossary-body']);
    attachPanels();
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and Guidance is the active
    // view, the guidance loads then — the pre-sign-in activation (the
    // shell shows the hash's view before Auth.bootstrap has completed)
    // could not fetch.
    var observer = new MutationObserver(function () {
      onAppVisibility();
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden) {
      onAppVisibility();
    }
  })();

  global.Guidance = {
    activate: activate,
    reset: reset
  };
})(window);
