// AIERP planner screen — the Work queue's history panel
// (#/queue, app/js/queue.js): the "History" section of the detail
// pane's Decision block, the row's decision history newest first, a
// section in a module of its own, loaded right before the view. It
// registers itself on window.QueuePanels under its name, "history",
// as an object with seven functions: attach(host), which binds the
// host's render, selectedRow, actionButtonLabel, decisionsPath and
// mode to module variables of the same names, so the section's code
// reads the names it did in the view; render(), which answers the
// section's markup while its entries are the selected row's and an
// empty string otherwise; load(item, site), the selected row's
// history read; clear(), nothing held for a list with no row;
// reset(), nothing held for the view's reset; and click(button) and
// input(target), which answer false — the section presses or changes
// no control. The view attaches the registered panels at boot with
// one host object — the view's render and selectedRow, and functions
// answering its actionButtonLabel, decisionsPath and mode — and
// places this panel's section through panelHtml('history'), at the
// foot of the Decision block, where it handled the section:
// load(item, site) where a row is selected — resolveSelection,
// selectFirstVisible and selectRow — and again after a recorded
// decision, for the decided row while it is still the selected one;
// clear() where no row can be selected; reset() where the view's
// reset ran.
//
// The section: the row's decisions newest first, one line each — the
// entry's date as "YYYY-MM-DD HH:MM UTC" (the raw text when it names
// no such date, nothing when it names no date), the decision's label
// with the decider named — the entry's decided_by_name, falling back
// to its decided_by id when the name is absent, empty or only blanks,
// and no " by …" clause at all with neither — Accepted with its
// action's button label when the entry names an action (the raw
// action text when the selected kind's action buttons name no such
// label), Dismissed with its reason in parentheses, Snoozed with its
// until date in parentheses — and every string from the API escaped.
//
// The read: the row's history on the selected kind's decisions path,
// GET …/decisions?item_code=&site_code=. A read for a row, site or
// path the section does not hold for nulls the entries before it goes
// out, while a history held for the same row on the same path stays
// until the answer lands. Each read records the row and the path and
// bumps a sequence: an answer that lands while the sequence is
// unchanged sets the entries — a failed read sets none — and
// re-renders the view, only while the view's mode is 'none'; an
// answer that lands after the sequence moved is dropped.
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  // The host's render, selectedRow, actionButtonLabel, decisionsPath
  // and mode, bound by attach to the names the section's code reads.
  var render;
  var selectedRow;
  var actionButtonLabel;
  var decisionsPath;
  var mode;

  // The section's state, out of the view's: the entries the section
  // holds (null while nothing is held), the row and the decisions path
  // they are for, and the sequence that kills a stale read.
  var entries = null;
  var forItem = null;
  var forSite = null;
  var forPath = null;
  var seq = 0;

  /* ------------------------------ helpers ----------------------------- */

  // The read's answer: an array of entry objects. An answer that is
  // not an array holds no entry, and an element that is not an object
  // (a null the server may list, an array or a scalar) is dropped —
  // the section renders the entries it has and a null list element
  // never crashes the render.
  function asRows(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    var rows = [];
    for (var i = 0; i < value.length; i++) {
      var row = value[i];
      if (row && typeof row === 'object' && !Array.isArray(row)) {
        rows.push(row);
      }
    }
    return rows;
  }

  // An entry's action as the section's line reads it: the selected
  // kind's action button's label for the entry's action, or the raw
  // action text when the buttons name no such label. An entry that
  // names no action reads nothing.
  function actionLabel(entry) {
    if (!entry || !entry.action) {
      return '';
    }
    var label = actionButtonLabel(entry.action);
    return label || String(entry.action);
  }

  // The entry's decided_at as the section's line reads it: "YYYY-MM-DD
  // HH:MM UTC" for a date the server names in ISO shape (a 'T' or a
  // space between date and time), the raw text otherwise — a null or
  // missing date reads as nothing.
  function formatDecidedAt(value) {
    var text = value == null ? '' : String(value);
    var match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(text);
    if (match) {
      return match[1] + ' ' + match[2] + ' UTC';
    }
    return text;
  }

  // The decider the line names, the Decision log's rule: the
  // entry's decided_by_name when it is present and not only blanks,
  // else its decided_by id, else nothing — with nothing the line
  // carries no " by …" clause at all.
  function deciderName(entry) {
    var name = entry.decided_by_name == null ? '' : String(entry.decided_by_name);
    if (name.trim() !== '') {
      return name;
    }
    return entry.decided_by == null ? '' : String(entry.decided_by);
  }

  // One entry's line: the date, the decision's label — Accepted with
  // its action's label when the entry names one — the decider's name
  // (its id when the entry names no name), and the entry's extras in
  // parentheses, its reason and its snooze until.
  function historyItemHtml(entry) {
    var label = 'Undecided';
    if (entry.decision === 'accepted') {
      label = 'Accepted';
      var action = actionLabel(entry);
      if (action) {
        label += ' \u00b7 ' + action;
      }
    } else if (entry.decision === 'dismissed') {
      label = 'Dismissed';
    } else if (entry.decision === 'snoozed') {
      label = 'Snoozed';
    } else {
      label = String(entry.decision);
    }
    var decider = deciderName(entry);
    var by = decider ? ' by ' + esc(decider) : '';
    var extras = [];
    if (entry.reason) {
      extras.push('reason: ' + esc(entry.reason));
    }
    if (entry.snooze_until) {
      extras.push('until ' + esc(String(entry.snooze_until)));
    }
    var extraHtml = extras.length ? ' <span class="q-history-extra">(' + extras.join('; ') + ')</span>' : '';
    return (
      '<li class="q-history-item">' +
        '<span class="q-history-date">' + esc(formatDecidedAt(entry.decided_at)) + '</span> ' +
        esc(label) + by + extraHtml +
      '</li>'
    );
  }

  /* ------------------------------- section ---------------------------- */

  // The "History" section of the Decision block, newest first: the
  // entries the section holds, one line each. It answers an empty
  // string while nothing is held, or the held entries are for a row
  // that is not the selected one — the section belongs to the row its
  // read was for, so a read for a row the planner has moved on from
  // never paints under another row, and the pane shows nothing until
  // the selected row's own read lands.
  function renderSection() {
    if (!entries || !entries.length) {
      return '';
    }
    var row = selectedRow();
    if (!row || row.item_code !== forItem || row.site_code !== forSite) {
      return '';
    }
    return (
      '<div class="q-history">' +
        '<span class="q-history-title">History</span>' +
        '<ul class="q-history-list">' +
        entries.map(historyItemHtml).join('') +
        '</ul>' +
      '</div>'
    );
  }

  // The selected row's history read on the selected kind's decisions
  // path: GET …/decisions?item_code=&site_code=. A read for a row,
  // site or path the section does not hold for nulls the entries
  // first; a history held for the same row on the same path stays
  // until the answer lands. The read records the row and the path and
  // bumps the sequence, and an answer that lands while the sequence is
  // unchanged sets the entries — a failed read sets none — and
  // re-renders the view, only while the view's mode is 'none'; an
  // answer that lands after the sequence moved is dropped.
  function load(item, site) {
    var path = decisionsPath();
    if (forItem !== item || forSite !== site || forPath !== path) {
      entries = null;
    }
    forItem = item;
    forSite = site;
    forPath = path;
    seq += 1;
    var current = seq;
    global.Api.get(
      path +
        '?item_code=' +
        encodeURIComponent(item) +
        '&site_code=' +
        encodeURIComponent(site)
    ).then(
      function (answer) {
        if (seq !== current) {
          return;
        }
        entries = asRows(answer);
        if (mode() === 'none') {
          render();
        }
      },
      function () {
        if (seq !== current) {
          return;
        }
        entries = [];
        if (mode() === 'none') {
          render();
        }
      }
    );
  }

  // A list with no row: nothing held, and the sequence bumped so a
  // read still out dies.
  function clear() {
    entries = null;
    forItem = null;
    forSite = null;
    forPath = null;
    seq += 1;
  }

  // The view's reset: nothing held, no read in flight.
  function reset() {
    entries = null;
    forItem = null;
    forSite = null;
    forPath = null;
    seq += 1;
  }

  // The section presses no control: any button is not its.
  function click() {
    return false;
  }

  // The section changes no field: any target is not its.
  function input() {
    return false;
  }

  // The host the view's attachPanels hands over: the view's render,
  // selectedRow, actionButtonLabel, decisionsPath and mode, bound to
  // the names above, so the section's code reads the names it did in
  // the view.
  function attach(host) {
    render = host.render;
    selectedRow = host.selectedRow;
    actionButtonLabel = host.actionButtonLabel;
    decisionsPath = host.decisionsPath;
    mode = host.mode;
  }

  // The view lists its panels by name and looks this one up as
  // "history". A second registration of the same name is a no-op: the
  // first registration wins and the existing object is left
  // untouched, so a duplicate script load never replaces the object
  // the view attached and never raises a page error.
  global.QueuePanels = global.QueuePanels || {};
  if (!global.QueuePanels.history) {
    global.QueuePanels.history = {
      attach: attach,
      render: renderSection,
      load: load,
      clear: clear,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
