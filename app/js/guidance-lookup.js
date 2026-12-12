// AIERP planner screen — the stamp-lookup panel of the Guidance view
// (#/guidance): a panel of its own, registered on
// window.GuidancePanels under the name "lookup" and loaded before
// app/js/guidance.js.
//
// When the trimmed find text is a stamp — an uppercase letter, one to
// seven more letters or digits, a dash, one of N, R, D or B, a dash,
// one to four digits, an @ and ten characters from 0 to 9 and a to f
// (^[A-Z][A-Z0-9]{1,7}-[NRDB]-[0-9]{1,4}@[0-9a-f]{10}$) — and no item
// of the current answer carries exactly that stamp, the panel sends
// GET /api/guidance/stamps/<stamp> once, the stamp URL-encoded,
// through app/js/api.js; a find that is not a stamp, and the stamp an
// item of the answer carries, send nothing, and the same stamp is not
// asked twice in a row while the find text stays the same. The answer
// shows in one block ([data-testid="guidance-lookup"]) above the item
// sections, in place of "No item matches.", headed "<stamp> is an
// earlier version of <key>." when the answer's current is false and
// "<stamp> is the current version of <key>." when it is true, showing
// the answer's title and statement. One line
// ([data-testid="guidance-lookup-state"]) reads "The item reads
// differently now." when superseded is true, "The item is no longer
// published." when current and superseded are both false, and is
// absent when current is true. Below, one row
// ([data-testid="guidance-lookup-version"]) per entry of versions, in
// the answer's order, each reading "In AISCP from <first date>
// (<first source>) to <last date> (<last source>).", a date the first
// ten characters of that publication's published_at. When superseded
// is true the block carries a button
// ([data-testid="guidance-lookup-current"]) reading "Show the item as
// it is now"; pressing it puts the answer's key into the find input
// and applies it, so the current item shows. While the answer is out
// the block reads "Looking up <stamp>...". A 404 shows "AISCP has
// never held the stamp <stamp>." in the block; an answer that is not
// a stamp's history shows "Couldn't load the stamp.", and any other
// failure shows the "Couldn't load the stamp" line
// Shared.loadErrorText writes, "Couldn't load the stamp: <message>."
// with the failure's message when it has one — both with a "Retry"
// button ([data-testid="guidance-lookup-retry"]) that sends the
// request again. A find that is no longer the stamp removes the
// block; an answer arriving after the find text changed, after a
// Refresh or after the sign-out, is discarded.
//
// The panel's face to the view, on the registered object, in this
// order: attach, render (the block, or nothing) and reset (the
// sign-out); and — findChanged (the find text or the answer changed),
// reloading (a re-read of the guidance starts) and click (a button
// the view does not handle itself was pressed; true when the button
// was the panel's own). The view attaches the panel at boot with one
// host object; the module binds the host's functions to variables of
// its own — the view's helpers (render, str, dateOf, statementHtml,
// historyValid and itemsOf) and the find text, its setter and the
// answer, as findText, setFind and answer, the host's find, setFind
// and data.
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  // The view's functions and values, bound by the host on attach: the
  // block renders through the view's helpers, and the find text and
  // the answer read through findText, setFind and answer.
  var render = null;
  var str = null;
  var dateOf = null;
  var statementHtml = null;
  var historyValid = null;
  var itemsOf = null;
  var findText = null;
  var setFind = null;
  var answer = null;

  // The stamp lookup: the find names a stamp the answer carries no
  // item with, and the block that shows what the stamp says now.
  var STAMP_PATTERN = /^[A-Z][A-Z0-9]{1,7}-[NRDB]-[0-9]{1,4}@[0-9a-f]{10}$/;
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line.
  var LOOKUP_LOAD_WHAT = 'the stamp';
  var LOOKUP_CURRENT_BUTTON = 'Show the item as it is now';
  var STATE_SUPERSEDED = 'The item reads differently now.';
  var STATE_WITHDRAWN = 'The item is no longer published.';

  // The stamp lookup, one at a time: the stamp asked for, an answer
  // out or a failure shown, the newest answer held, and the request's
  // sequence — an answer that is no longer the newest (the find moved
  // on, a Refresh, the sign-out) is discarded.
  var lookup = {
    stamp: null,
    loading: false,
    error: null, // 'not-held' (a 404) or 'failed' (any other failure)
    errorLine: null, // the failed lookup's line
    payload: null,
    seq: 0
  };

  // The find text's stamp, if any: the trimmed find, when it is a
  // stamp at all.
  function stampOfFind() {
    var text = findText().trim();
    return STAMP_PATTERN.test(text) ? text : null;
  }

  // Whether an item of the items carries exactly the stamp.
  function answerCarriesStamp(items, stamp) {
    for (var i = 0; i < items.length; i++) {
      if (items[i].stamp === stamp) {
        return true;
      }
    }
    return false;
  }

  // Forget the lookup: the block goes away, and an answer still out
  // the door belongs to the past.
  function clearLookup() {
    lookup.stamp = null;
    lookup.loading = false;
    lookup.error = null;
    lookup.errorLine = null;
    lookup.payload = null;
    lookup.seq += 1;
  }

  // The one request for the stamp, the way the screen asks for it:
  // GET /api/guidance/stamps/<stamp> through app/js/api.js, the stamp
  // URL-encoded. Only the newest request's answer renders — the find
  // moving on, a Refresh or the sign-out (a newer sequence) discards
  // it.
  function sendLookupRequest(stamp) {
    lookup.stamp = stamp;
    lookup.loading = true;
    lookup.error = null;
    lookup.errorLine = null;
    lookup.payload = null;
    lookup.seq += 1;
    var mySeq = lookup.seq;
    global.Api.get('/api/guidance/stamps/' + encodeURIComponent(stamp)).then(
      function (payload) {
        if (mySeq !== lookup.seq) {
          return; // the find moved, a Refresh, or the sign-out: stale
        }
        lookup.loading = false;
        if (!historyValid(payload)) {
          lookup.error = 'failed';
          lookup.errorLine = global.Shared.loadErrorText(LOOKUP_LOAD_WHAT, null);
          lookup.payload = null;
        } else {
          lookup.payload = payload;
          lookup.error = null;
        }
        render();
      },
      function (error) {
        if (mySeq !== lookup.seq) {
          return;
        }
        lookup.loading = false;
        if (error && error.unauthorized) {
          // A 401: the shell owns the sign-out — app/js/api.js cleared
          // the token and ran the unauthorized handler. No local error.
          clearLookup();
        } else if (error && error.status === 404) {
          lookup.error = 'not-held';
          lookup.payload = null;
        } else {
          lookup.error = 'failed';
          lookup.errorLine = global.Shared.loadErrorText(LOOKUP_LOAD_WHAT, error);
          lookup.payload = null;
        }
        render();
      }
    );
  }

  // The find's stamp, if any: a trimmed find that is a stamp no item
  // of the answer carries asks for its lookup once; every other find
  // text — and the stamp an item carries — asks nothing and forgets
  // the lookup. The same stamp is not asked twice in a row while the
  // find text stays the same.
  function maybeLookup() {
    var stamp = stampOfFind();
    if (
      stamp === null ||
      answerCarriesStamp(answer() ? itemsOf(answer()) : [], stamp)
    ) {
      clearLookup();
      return;
    }
    if (lookup.stamp === stamp) {
      return; // already asked for this stamp: no second request
    }
    sendLookupRequest(stamp);
  }

  // "Show the item as it is now": the answer's key into the find
  // input, applied — the current item of the answer shows, and the
  // key is no stamp, so the lookup forgets itself.
  function showCurrentItem() {
    var payload = lookup.payload;
    if (!payload) {
      return;
    }
    setFind(typeof payload.key === 'string' ? payload.key : '');
    maybeLookup();
  }

  // A re-read of the guidance starts: the in-flight answer is stale
  // and is forgotten — a held answer (a payload, a 404, a failure)
  // stays, so the same stamp is not asked twice in a row while the
  // find text stays the same.
  function reloading() {
    if (lookup.loading) {
      clearLookup();
    }
  }

  // A button the view does not handle itself was pressed: the
  // failure's "Retry" sends the same stamp's request again, and
  // "Show the item as it is now" applies the answer's key — both
  // render after. True when the button was the panel's own, false for
  // any other button.
  function click(testId) {
    if (testId === 'guidance-lookup-retry') {
      if (lookup.stamp) {
        sendLookupRequest(lookup.stamp);
        render();
      }
      return true;
    }
    if (testId === 'guidance-lookup-current') {
      showCurrentItem();
      render();
      return true;
    }
    return false;
  }

  // One row of the lookup: "In AIERP from <first date> (<first
  // source>) to <last date> (<last source>).", a date the first ten
  // characters of that publication's published_at.
  function lookupVersionLine(version) {
    var first = version.first && typeof version.first === 'object' ? version.first : {};
    var last = version.last && typeof version.last === 'object' ? version.last : {};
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

  // The stamp lookup's block, above the item sections while the find
  // names a stamp no item carries — in place of "No item matches."
  // when nothing matches: "Looking up <stamp>..." while the answer is
  // out, the 404's note, the failure with its "Retry", or the
  // answer — the heading, the title and the statement, the state line
  // (when there is one), one row per version, and the "Show the item
  // as it is now" button when superseded.
  function lookupBlockHtml() {
    if (!lookup.stamp) {
      return '';
    }
    if (lookup.loading) {
      return (
        '<section class="g-lookup" data-testid="guidance-lookup">' +
        '<p class="g-lookup-loading">Looking up ' +
        esc(lookup.stamp) +
        '...</p>' +
        '</section>'
      );
    }
    if (lookup.error === 'not-held') {
      return (
        '<section class="g-lookup" data-testid="guidance-lookup">' +
        '<p class="g-lookup-note">AISCP has never held the stamp ' +
        esc(lookup.stamp) +
        '.</p>' +
        '</section>'
      );
    }
    if (lookup.error === 'failed') {
      return (
        '<section class="g-lookup" data-testid="guidance-lookup">' +
        '<p class="g-lookup-error" role="alert">' + esc(lookup.errorLine) + '</p>' +
        '<button type="button" class="btn btn-secondary g-lookup-btn" ' +
        'data-testid="guidance-lookup-retry">Retry</button>' +
        '</section>'
      );
    }
    var payload = lookup.payload;
    if (!payload) {
      return '';
    }
    var heading =
      payload.current === true
        ? lookup.stamp + ' is the current version of ' + str(payload.key) + '.'
        : lookup.stamp + ' is an earlier version of ' + str(payload.key) + '.';
    var html =
      '<section class="g-lookup" data-testid="guidance-lookup">' +
      '<h3 class="g-lookup-head">' + esc(heading) + '</h3>' +
      '<h4 class="g-lookup-title">' + esc(str(payload.title)) + '</h4>' +
      '<p class="g-lookup-statement">' + statementHtml(payload.statement) + '</p>';
    if (payload.superseded === true) {
      html +=
        '<p class="g-lookup-state" data-testid="guidance-lookup-state">' +
        esc(STATE_SUPERSEDED) +
        '</p>';
    } else if (payload.current !== true) {
      html +=
        '<p class="g-lookup-state" data-testid="guidance-lookup-state">' +
        esc(STATE_WITHDRAWN) +
        '</p>';
    }
    var versions = Array.isArray(payload.versions) ? payload.versions : [];
    for (var i = 0; i < versions.length; i++) {
      var version = versions[i];
      if (version && typeof version === 'object' && !Array.isArray(version)) {
        html +=
          '<p class="g-lookup-version" data-testid="guidance-lookup-version">' +
          lookupVersionLine(version) +
          '</p>';
      }
    }
    if (payload.superseded === true) {
      html +=
        '<button type="button" class="btn btn-primary g-lookup-btn" ' +
        'data-testid="guidance-lookup-current">' +
        esc(LOOKUP_CURRENT_BUTTON) +
        '</button>';
    }
    return html + '</section>';
  }

  // The view's attach: the host's functions onto the module
  // variables — the block renders through the view's helpers, and the
  // find text, its setter and the answer read through the host's
  // find, setFind and data.
  function attach(host) {
    render = host.render;
    str = host.str;
    dateOf = host.dateOf;
    statementHtml = host.statementHtml;
    historyValid = host.historyValid;
    itemsOf = host.itemsOf;
    findText = host.find;
    setFind = host.setFind;
    answer = host.data;
  }

  // The panel, registered on window.GuidancePanels under its name, in
  // the order its functions read; a panel already registered stays —
  // a second load of this script leaves the first object in place.
  global.GuidancePanels = global.GuidancePanels || {};
  if (!global.GuidancePanels.lookup) {
    global.GuidancePanels.lookup = {
      attach: attach,
      render: lookupBlockHtml,
      reset: clearLookup,
      findChanged: maybeLookup,
      reloading: reloading,
      click: click
    };
  }
})(window);
