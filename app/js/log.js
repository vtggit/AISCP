// AIERP planner screen — the Decision log view (#/log).
//
// #/log is a single card holding a table of every recorded decision
// across the three lists, merged and sorted newest first by
// decided_at. The data comes, every call through app/js/api.js, from:
//   * GET /api/drift/decisions?limit=1000,
//   * GET /api/excess/decisions?limit=1000,
//   * GET /api/stockout/decisions?limit=1000.
//
// The columns are:
//   * List — "Reorder point", "Excess and dead stock" or
//     "Stockout risk";
//   * Item and site — "<item_code> · <site_code>", as a link to
//     #/queue?kind=<kind>&item=<item_code>&site=<site_code>;
//   * Decision — the reason after a dismissal, "until <snooze_until>"
//     after a snooze, and the action label (Stop replenishing, Reduce,
//     Dispose, Expedite, Raise order or Transfer) after an accept that
//     recorded an action; an em dash when nothing was recorded;
//   * Money — money_at_stake, money_tied_up or money_at_risk
//     respectively, formatted exactly as the Overview's moneyLabel
//     (copied here; overview.js is not changed), an em dash when null;
//   * Outcome — a badge reading Accepted, Dismissed or Snoozed, styled
//     as the design's Status badges table says;
//   * Decided — the decider's display name (decided_by_name,
//     falling back to decided_by for rows written before names
//     were recorded) and the decided_at date.
//
// The table header stays in place while the body scrolls inside its
// own region; the page itself never scrolls, and at narrow widths the
// table scrolls sideways inside its card. With no decisions the card
// centres an empty state on both axes: the heading "No decisions
// recorded yet", a sentence pointing at the Work queue, and an
// "Open the Work queue" link to #/queue. A failed load shows an
// inline error with a Retry button that repeats the three requests,
// the line Shared.loadErrorText writes from "the decision log" and
// the read's own message when it carries one.
//
// The find box: when the loaded log holds rows, the card's first
// child is a bar holding a labelled search input. Its text lives in
// module state, as typed, and narrows the table to the rows whose
// list name, item code, site code, Decision text as the column
// shows it, Outcome word or decider's name as the Decided column
// shows it holds the text, trimmed, in any case, without reading
// any list again. When no row holds the find, the scrolling region
// holds a "No decisions match" block instead of the table. Every
// redraw goes through Shared.placeKeeper on the root and the
// scrolling region, keyed by the trimmed find, so the text and
// caret survive a redraw and a changed find returns the table to
// its top. A return to #/log keeps the find; sign-out clears it.
//
// The Download CSV button: in the bar after the find box, at the
// bar's right end, shown with the bar when the loaded log holds
// rows and enabled for every signed-in user. It is disabled when
// the find leaves no row. A click builds "decision-log.csv" from
// the rows the table shows, in their order, with no request: the
// header "List,Item,Site,Decision,Money,Outcome,Decided by,
// Decided at", then one row per shown decision — the list name,
// item code and site code, the Decision text as the column shows
// it (an empty cell where it shows an em dash), the money as a
// plain number (an empty cell without money), the Outcome word,
// the decider's name as the Decided column shows it, and
// decided_at as the API gives it. A text cell starting with "=",
// "+", "-", "@", a tab or a CR gets a leading single quote; a
// cell holding a comma, a double quote, a CR or an LF is wrapped
// in double quotes with inner double quotes doubled. Every row,
// the header included, ends with CRLF. The file goes out through
// a text/csv Blob and an object URL, a temporary <a download>
// that is removed afterwards and the URL revoked.
//
// The list cut line (issue #1600): the server lists at most 1,000
// decisions per list, so when one or more of the three answers is an
// array of exactly 1,000 entries — counted on the answers as
// received — the log card shows, directly before the table's
// scrolling region, a status line reading "Showing the first 1,000
// decisions of: <names>. There may be more.", <names> the full
// answers' list names (Reorder point, Excess and dead stock, Stockout
// risk) in that order, joined by ", ". Decided again on every load;
// with no full answer, and in the loading, error and empty states, no
// line at all.
//
// The view is read-only and is shown to any signed-in user. Every
// string from the API is HTML-escaped before it reaches the page.
(function (global) {
  'use strict';

  var EM_DASH = '\u2014';

  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the decision log';

  var ENDPOINTS = [
    {
      kind: 'drift',
      list: 'Reorder point',
      endpoint: '/api/drift/decisions?limit=1000',
      moneyField: 'money_at_stake',
    },
    {
      kind: 'excess',
      list: 'Excess and dead stock',
      endpoint: '/api/excess/decisions?limit=1000',
      moneyField: 'money_tied_up',
    },
    {
      kind: 'stockout',
      list: 'Stockout risk',
      endpoint: '/api/stockout/decisions?limit=1000',
      moneyField: 'money_at_risk',
    },
  ];

  // The action labels of an accept that recorded an action
  // (docs/design/planner-screen.md).
  var ACTION_LABELS = {
    stop_replenishing: 'Stop replenishing',
    reduce: 'Reduce',
    dispose: 'Dispose',
    expedite: 'Expedite',
    raise_order: 'Raise order',
    transfer: 'Transfer',
  };

  var state = {
    loading: false,
    error: null,
    rows: [], // [{ meta, entry }] newest first
    cutLists: [], // issue #1600: list names of the answers that arrived with exactly 1,000 entries, in endpoint order
    find: '', // the find input's text, as typed
  };
  var loadSeq = 0;
  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the root and .log-scroll

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isMoney = window.Shared.isFiniteNumber;

  var asNumber = window.Shared.asNumber;

  // Whole dollars with thousands separators: 18720 -> "$18,720".
  // null/undefined (the only "without money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  // "2026-09-18 09:00 UTC" from an API timestamp; the raw text when it
  // does not carry a parseable date.
  function formatDecidedAt(value) {
    var text = value == null ? '' : String(value);
    var match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(text);
    if (match) {
      return match[1] + ' ' + match[2] + ' UTC';
    }
    return text;
  }

  // The name the Decided column shows: decided_by_name, falling back
  // to decided_by when the name is absent, null, empty or whitespace
  // only (rows written before names were recorded).
  function decidedByName(entry) {
    var name = entry.decided_by_name == null ? '' : String(entry.decided_by_name);
    if (name.trim() !== '') {
      return name;
    }
    return entry.decided_by == null ? '' : String(entry.decided_by);
  }

  function decidedAtMs(value) {
    if (value == null) {
      return -Infinity;
    }
    var ms = Date.parse(String(value));
    return isNaN(ms) ? -Infinity : ms;
  }

  function actionLabel(value) {
    return Object.prototype.hasOwnProperty.call(ACTION_LABELS, value)
      ? ACTION_LABELS[value]
      : value;
  }

  /* ------------------------------ content ------------------------------ */

  function decisionText(entry) {
    if (entry.decision === 'dismissed') {
      var reason = entry.reason == null ? '' : String(entry.reason);
      return reason.trim() ? reason : EM_DASH;
    }
    if (entry.decision === 'snoozed') {
      return entry.snooze_until == null ? EM_DASH : 'until ' + String(entry.snooze_until);
    }
    if (entry.decision === 'accepted') {
      return entry.action ? actionLabel(String(entry.action)) : EM_DASH;
    }
    return EM_DASH;
  }

  function statusBadge(entry) {
    if (entry.decision === 'accepted') {
      return { text: 'Accepted', className: 'q-badge-accepted' };
    }
    if (entry.decision === 'dismissed') {
      return { text: 'Dismissed', className: 'q-badge-dismissed' };
    }
    if (entry.decision === 'snoozed') {
      return { text: 'Snoozed', className: 'q-badge-snoozed' };
    }
    return null;
  }

  // Merge the three decision lists, newest first by decided_at (the id
  // breaking ties, mirroring the API's own ordering).
  function mergeDecisions(lists) {
    var merged = [];
    for (var i = 0; i < ENDPOINTS.length; i++) {
      var meta = ENDPOINTS[i];
      var list = lists[i];
      if (!Array.isArray(list)) {
        continue;
      }
      for (var j = 0; j < list.length; j++) {
        var entry = list[j];
        if (entry && typeof entry === 'object') {
          merged.push({ meta: meta, entry: entry });
        }
      }
    }
    merged.sort(function (a, b) {
      var diff = decidedAtMs(b.entry.decided_at) - decidedAtMs(a.entry.decided_at);
      if (diff !== 0) {
        return diff;
      }
      return String(b.entry.id || '').localeCompare(String(a.entry.id || ''));
    });
    return merged;
  }

  function rowHtml(item) {
    var meta = item.meta;
    var entry = item.entry;
    var itemCode = entry.item_code == null ? '' : String(entry.item_code);
    var siteCode = entry.site_code == null ? '' : String(entry.site_code);
    var href =
      '#/queue?kind=' +
      encodeURIComponent(meta.kind) +
      '&item=' +
      encodeURIComponent(itemCode) +
      '&site=' +
      encodeURIComponent(siteCode);
    var badge = statusBadge(entry);
    return (
      '<tr class="log-row">' +
        '<td class="log-list">' + esc(meta.list) + '</td>' +
        '<td class="log-item">' +
          '<a class="log-item-link" href="' + esc(href) + '">' +
            esc(itemCode) + ' \u00b7 ' + esc(siteCode) +
          '</a>' +
        '</td>' +
        '<td class="log-decision">' + esc(decisionText(entry)) + '</td>' +
        '<td class="log-money">' + moneyLabel(entry[meta.moneyField]) + '</td>' +
        '<td class="log-status">' +
          (badge
            ? '<span class="badge ' + badge.className + '">' + badge.text + '</span>'
            : esc(EM_DASH)) +
        '</td>' +
        '<td class="log-decided">' +
          '<span class="log-decided-by">' + esc(decidedByName(entry)) + '</span>' +
          '<span class="log-decided-at">' + esc(formatDecidedAt(entry.decided_at)) + '</span>' +
        '</td>' +
      '</tr>'
    );
  }

  // The cut line of the log card (issue #1600): the server lists at
  // most 1,000 decisions per list, so a full answer means the log
  // may hold more than what loaded. It names the full answers' lists
  // in the endpoint order and sits directly before the table's
  // scrolling region; with no full answer it does not render at all.
  function cutLineHtml() {
    return (
      '<p class="log-cut" data-testid="log-cut" role="status">' +
      'Showing the first 1,000 decisions of: ' +
      state.cutLists.join(', ') +
      '. There may be more.' +
      '</p>'
    );
  }

  function headRow() {
    return (
      '<tr>' +
        '<th scope="col">List</th>' +
        '<th scope="col">Item and site</th>' +
        '<th scope="col">Decision</th>' +
        '<th scope="col">Money</th>' +
        '<th scope="col">Outcome</th>' +
        '<th scope="col">Decided</th>' +
      '</tr>'
    );
  }

  function findHtml(visibleRows) {
    return (
      '<div class="log-bar">' +
        '<div class="log-find">' +
          '<label class="log-find-label" for="log-find-input">Find</label>' +
          '<input id="log-find-input" class="log-find-input" type="search" ' +
          'data-testid="log-find" placeholder="Item, site, decision or name" ' +
          'value="' + esc(state.find) + '" autocomplete="off" spellcheck="false">' +
        '</div>' +
        '<button type="button" class="btn btn-secondary log-download" ' +
        'data-testid="log-download"' +
        (!visibleRows || !visibleRows.length ? ' disabled' : '') +
        '>Download CSV</button>' +
      '</div>'
    );
  }

  function noMatchHtml() {
    return (
      '<div class="log-no-match" data-testid="log-no-match">' +
        '<h2 class="log-no-match-title">No decisions match</h2>' +
        '<p class="log-no-match-text">No decision in the log matches the find. Clear it to see every decision.</p>' +
      '</div>'
    );
  }

  // The loaded rows the find leaves: every row when the trimmed
  // find is empty, otherwise the rows whose list name, item code,
  // site code, Decision text, Outcome word or decider's name holds
  // the trimmed find in any case.
  function filteredRows() {
    var needle = state.find.trim().toLowerCase();
    if (!needle) {
      return state.rows;
    }
    return state.rows.filter(function (item) {
      var entry = item.entry || {};
      var badge = statusBadge(entry);
      var fields = [
        item.meta && item.meta.list,
        entry.item_code,
        entry.site_code,
        decisionText(entry),
        badge ? badge.text : null,
        decidedByName(entry),
      ];
      for (var i = 0; i < fields.length; i++) {
        if (fields[i] != null && String(fields[i]).toLowerCase().indexOf(needle) !== -1) {
          return true;
        }
      }
      return false;
    });
  }

  /* --------------------------------- CSV --------------------------------- */

  var CSV_HEADER = 'List,Item,Site,Decision,Money,Outcome,Decided by,Decided at';

  // The CSV text cell: an empty cell for null and undefined, the
  // string otherwise; a hostile non-string (a number, a boolean)
  // carries its plain string form.
  function csvText(value) {
    if (value === null || value === undefined) {
      return '';
    }
    return typeof value === 'string' ? value : String(value);
  }

  // The CSV number cell: an empty cell for null and for anything
  // that is not a usable number, a plain number (no dollar sign or
  // thousands separators) otherwise.
  function csvNumber(value) {
    var number = asNumber(value);
    return isNaN(number) ? '' : String(number);
  }

  // The spreadsheet formula guard: a text field that starts with
  // "=", "+", "-", "@", a tab or a CR would run as a formula when
  // the file is opened in a spreadsheet; a leading single quote
  // keeps it text.
  function csvGuard(text) {
    var first = text.charAt(0);
    if (
      first === '=' ||
      first === '+' ||
      first === '-' ||
      first === '@' ||
      first === '\t' ||
      first === '\r'
    ) {
      return "'" + text;
    }
    return text;
  }

  // One CSV field: a field containing a comma, a double quote, a CR
  // or an LF is wrapped in double quotes, inner double quotes
  // doubled; an empty field stays an empty cell.
  function csvField(text) {
    if (/[",\r\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  // A text column's cell: the formula guard, then the quoting.
  function csvTextField(value) {
    var text = csvText(value);
    if (text !== '') {
      text = csvGuard(text);
    }
    return csvField(text);
  }

  // The Decision column's CSV cell: the text as the column shows
  // it, an empty cell where the column shows an em dash.
  function decisionCsvText(entry) {
    var text = decisionText(entry);
    return text === EM_DASH ? '' : text;
  }

  // The log's CSV document: the header row, then one row per row
  // the table shows, in that order, every row, the header
  // included, ending with CRLF.
  function logCsvText(rows) {
    var lines = [CSV_HEADER];
    for (var i = 0; i < rows.length; i++) {
      var meta = rows[i].meta || {};
      var entry = rows[i].entry || {};
      var badge = statusBadge(entry);
      lines.push(
        [
          csvTextField(meta.list),
          csvTextField(entry.item_code),
          csvTextField(entry.site_code),
          csvTextField(decisionCsvText(entry)),
          csvNumber(entry[meta.moneyField]),
          csvTextField(badge ? badge.text : ''),
          csvTextField(decidedByName(entry)),
          csvTextField(entry.decided_at),
        ].join(',')
      );
    }
    return lines.join('\r\n') + '\r\n';
  }

  // The "Download CSV" action: the file is built from the rows the
  // table shows — no request — and saved through a Blob and an
  // object URL with a temporary <a download>, the anchor removed
  // and the URL revoked afterwards.
  function downloadLogCsv() {
    var visible = filteredRows();
    if (!visible.length) {
      return;
    }
    var blob = new Blob([logCsvText(visible)], { type: 'text/csv' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'decision-log.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  function skeletonRows(count) {
    var rows = [];
    for (var i = 0; i < count; i++) {
      rows.push(
        '<tr class="log-skel-row">' +
          '<td colspan="6"><span class="log-skel"></span></td>' +
        '</tr>'
      );
    }
    return rows.join('');
  }

  /* ------------------------------- render ------------------------------ */

  function draw() {
    if (!rootEl) {
      return;
    }
    if (state.loading) {
      rootEl.innerHTML =
        '<article class="card log-card" data-panel="log" aria-label="Decision log">' +
          '<div class="log-scroll">' +
            '<table class="log-table">' +
              '<thead>' + headRow() + '</thead>' +
              '<tbody>' + skeletonRows(6) + '</tbody>' +
            '</table>' +
          '</div>' +
        '</article>';
      return;
    }
    if (state.error) {
      rootEl.innerHTML =
        '<article class="card log-card" data-panel="log" aria-label="Decision log">' +
          '<div class="log-error" role="alert">' +
            '<p class="log-error-msg">' + esc(state.error) + '</p>' +
            '<button type="button" class="btn btn-secondary log-retry" id="log-retry">Retry</button>' +
          '</div>' +
        '</article>';
      return;
    }
    if (!state.rows.length) {
      rootEl.innerHTML =
        '<article class="card log-card" data-panel="log" aria-label="Decision log">' +
          '<div class="log-empty">' +
            '<h2 class="log-empty-title">No decisions recorded yet</h2>' +
            '<p class="log-empty-text">Decisions you accept, dismiss or snooze in the Work queue appear here, newest first.</p>' +
            '<a class="log-empty-link" href="#/queue">Open the Work queue</a>' +
          '</div>' +
        '</article>';
      return;
    }
    var visible = filteredRows();
    rootEl.innerHTML =
      '<article class="card log-card" data-panel="log" aria-label="Decision log">' +
        findHtml(visible) +
        (state.cutLists.length ? cutLineHtml() : '') +
        '<div class="log-scroll">' +
          (visible.length
            ? '<table class="log-table">' +
                '<thead>' + headRow() + '</thead>' +
                '<tbody>' + visible.map(rowHtml).join('') + '</tbody>' +
              '</table>'
            : noMatchHtml()) +
        '</div>' +
      '</article>';
  }

  function render() {
    if (!rootEl) {
      return;
    }
    if (redraw) {
      redraw(draw, state.find.trim());
    } else {
      draw();
    }
  }

  /* -------------------------------- load ------------------------------- */

  function startLoad() {
    if (state.loading) {
      return;
    }
    state.loading = true;
    state.error = null;
    render();
    var seq = ++loadSeq;
    Promise.all(
      ENDPOINTS.map(function (meta) {
        return global.Api.get(meta.endpoint);
      })
    )
      .then(function (lists) {
        if (seq !== loadSeq) {
          return;
        }
        // issue #1600: a list is cut when its answer as received is
        // an array of exactly 1,000 entries — counted before
        // mergeDecisions drops anything, re-decided on every load.
        var cutLists = [];
        for (var i = 0; i < ENDPOINTS.length; i++) {
          if (Array.isArray(lists[i]) && lists[i].length === 1000) {
            cutLists.push(ENDPOINTS[i].list);
          }
        }
        state.cutLists = cutLists;
        state.rows = mergeDecisions(lists);
        state.loading = false;
        render();
      })
      .catch(function (error) {
        if (seq !== loadSeq) {
          return;
        }
        state.loading = false;
        state.error = global.Shared.loadErrorText(LOAD_WHAT, error);
        render();
      });
  }

  /* -------------------------------- boot ------------------------------- */

  function logActive() {
    var active = document.querySelector('.view.is-active');
    return !!active && active.getAttribute('data-view') === 'log';
  }

  function activate() {
    var appEl = document.getElementById('app');
    if (!appEl || appEl.hidden || !logActive()) {
      return;
    }
    startLoad();
  }

  function reset() {
    loadSeq += 1;
    state.loading = false;
    state.error = null;
    state.rows = [];
    state.cutLists = [];
    state.find = '';
    if (rootEl) {
      rootEl.innerHTML = '';
    }
  }

  (function boot() {
    rootEl = document.getElementById('log-root');
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('button') : null;
      if (button && button.id === 'log-retry') {
        startLoad();
      } else if (
        button &&
        button.getAttribute &&
        button.getAttribute('data-testid') === 'log-download'
      ) {
        downloadLogCsv();
      }
    });
    rootEl.addEventListener('input', function (event) {
      var target = event.target;
      if (!target || target.getAttribute('data-testid') !== 'log-find') {
        return;
      }
      state.find = typeof target.value === 'string' ? target.value : '';
      render();
    });
    redraw = window.Shared.placeKeeper(rootEl, '.log-scroll');

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // The log loads once the signed-in shell is visible and the log
    // view is the active one; the hashchange handler (app.js) calls
    // activate() on every switch to #/log.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && logActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && logActive()) {
      activate();
    }
  })();

  global.Log = {
    activate: activate,
    reset: reset,
  };
})(window);
