// AIERP planner screen — the shared view helpers (issue #1620):
// Shared.esc, Shared.nonEmptyString, Shared.asNumber,
// Shared.isFiniteNumber, Shared.wholeNumber,
// Shared.parsedWholeNumber, Shared.moneyLabel,
// Shared.parsedMoneyLabel, Shared.isAdmin,
// Shared.isReturnAddress,
// Shared.loadErrorText, Shared.emptyStateHtml,
// Shared.erpLabel, Shared.erpSourceIndex and
// Shared.placeKeeper.
//
// Shared.esc is the one HTML escaper for the whole screen. Each of
// the fifteen views used to carry its own copy of this function; now
// every view binds its local esc to Shared.esc, so the escaping rules
// live in exactly one place:
//
//   Shared.esc turns any value into a string with String(value) and
//   replaces &, <, >, " and ' with &amp;, &lt;, &gt;, &quot; and
//   &#39; — the same five replacements every copy made, in the same
//   order (& first, so an already-escaped &lt; becomes &amp;lt;).
//
// Shared.nonEmptyString is the "is this field present" test the
// views share: it returns the value when it is a string other than
// the empty string, and null otherwise.
//
// Shared.asNumber is a usable finite number, or NaN: a number is
// returned as is when it is finite and NaN otherwise; a string is
// trimmed, an empty result is NaN, otherwise the result is
// Number(text) when that is finite, else NaN; any other value is NaN.
//
// Shared.isFiniteNumber is the "is this value a usable number" test
// the views share: true only for a value of the number type that is
// finite — a numeric string ("3"), NaN, Infinity, -Infinity and
// every non-number are all false.
//
// Shared.wholeNumber is the whole-figure formatter the views share:
// a finite number becomes Math.round(value) with en-US thousands
// separators (10460.7 -> "10,461"), a negative result with its
// minus before the digits (-5.2 -> "-5") and a figure that rounds
// to zero as "0" (-0.4 and -0.5 -> "0", not "-0"); any other
// value — a numeric string included — renders as an em dash.
//
// Shared.parsedWholeNumber is that formatter for figures the server
// may carry as text: the value goes through Shared.asNumber first,
// so a string is trimmed and a blank one is NaN; the result then
// formats exactly like Shared.wholeNumber ("12" -> "12", " 7 "
// -> "7", "" and " " -> an em dash, where Number(" ") read "0").
//
// Shared.moneyLabel is the whole-dollar formatter the views share:
// a finite number becomes Math.round(value) with en-US thousands
// separators, a negative result with its minus before the dollar
// sign (-91852.6 -> "-$91,853") and a figure that rounds to zero
// as "$0" (-0.4 and -0.5 -> "$0"; 18720.4 -> "$18,720"); any
// other value — a numeric string included — renders as an em dash.
//
// Shared.parsedMoneyLabel is that formatter for dollar figures the
// server may carry as text: the value goes through Shared.asNumber
// first, so a string is trimmed and a blank one is NaN; the result
// then formats exactly like Shared.moneyLabel ("12" -> "$12",
// " 7 " -> "$7", "-3.6" -> "-$4"; " ", true, [5] and {} -> an em
// dash).
//
// Shared.isAdmin is the "is this who-am-I answer an admin" test
// the views share: it answers true only when the answer is
// authenticated — authenticated is exactly the boolean true —
// carries a user, and the user's roles are an array that holds the
// exact string 'admin'; a truthy non-boolean authenticated, a
// missing user or roles, non-array roles, or a role that is not
// 'admin' answer false. The eleven views and cards that read the
// admin role each wrote the test themselves: three of them never
// looked at authenticated at all, and four of them took any truthy
// value for it. Each view still sends its own /api/auth/me read
// and keeps its own answer for a failed read.
//
// Shared.loadErrorText is the "couldn't load" line the views share
// for a failed read: "Couldn't load " (the apostrophe is U+2019),
// the thing that failed to load, ": " and the message when there is
// one — the message is the failure itself when it is a string, else
// the failure's message when that is a string, else nothing — and a
// full stop at the end, unless the line already ends in a full
// stop, a question mark, an exclamation mark or an ellipsis (U+2026):
// a server detail often carries its own ending, and the line must
// not read with the full stop doubled. The message is trimmed
// before it joins the line and the finished line is trimmed too; an
// empty result is none. The helper does not escape: the caller
// escapes what it inserts.
//
// Shared.emptyStateHtml draws an empty state's markup as a string:
// one <div class="empty-state"> holding, in order, the heading —
// <h2 class="empty-state-title"> with the state's title, or an
// <h3> with the same class when the state's level is 3, any other
// level or none giving an h2 — then the sentence,
// <p class="empty-state-text"> with its text, and last a link,
// <a class="empty-state-link" href="…"> with its label, drawn only
// when the link carries both a non-empty href and a non-empty
// label — the state has no <a> otherwise. The div carries the
// state's test id as data-testid when the test id is a non-empty
// value. The state it takes is the object { title, text, link,
// level, testid }, read as {} when it is missing, and every value
// goes through Shared.esc, so markup in any of them — title, text,
// link.href, link.label and testid — shows as text.
//
// Shared.erpLabel is the display name of an ERP source code: it
// answers "Acumatica" for acumatica, "Odoo" for odoo, and
// otherwise the code itself — the reading the ERP tags and the ERP
// filters share, so the two known spellings live in exactly one
// place.
//
// Shared.erpSourceIndex indexes the answer of GET /api/erp-sources
// for the views that tag their rows by source: it answers
// {sources, sourceOf}, or null when the payload is not an object —
// an array included — or when the payload's sources name fewer
// than two ERPs. sources holds one {code, label} for each entry of
// the payload's sources whose source_system is a non-empty string,
// in the payload's order, the label Shared.erpLabel of the code;
// a malformed entry is skipped. sourceOf(itemCode, siteCode)
// answers that item-site's source code, or null when the
// payload's item_sites does not list it or lists it without a
// source; a malformed item-site entry is skipped, and a call with
// a non-string or empty argument answers null. No payload makes it
// throw.
//
// Shared.placeKeeper is the scroll-and-focus keeper the list views
// share across their rebuilds: placeKeeper(root, scroller) takes
// the view's root element and a CSS selector and answers a
// redraw(rebuild, listKey) function. redraw runs rebuild() — the
// caller's rebuild of root's contents — and then puts two things
// back.
//
// The scroller's height. The scroller is the element inside root
// that the selector finds. While the listKey stays the same it goes
// back to the scrollTop it had before the rebuild; with another
// listKey it starts at its top.
//
// The keyboard focus. The control inside root that held it gets it
// back, without scrolling (preventScroll). It is known by its tag,
// its id, its name attribute, its data-* attributes and the
// data-row of the row it stands in, so two rows whose controls look
// alike keep their own focus apart. A text field also gets its
// caret back, its selectionStart and selectionEnd, when they still
// fit its value. When the row is still drawn but no longer has that
// control, the row itself takes the focus, given a tabindex of -1;
// when the row is gone, the row now in its place takes it, or the
// last row when the list got shorter. Those fallbacks always land
// on a row and never on one of its controls, so a second press of
// Enter cannot act on it.
//
// While a placeholder stands in for the list (nothing inside root
// has a data-row) or while the control is disabled, the height and
// the focus wait for a later redraw: they are kept and placed at
// the next redraw that draws the list again. A focus the user has
// moved to another control in the meantime stays there.
//
// index.html loads this script immediately after js/api.js and before
// every view script, so the Shared helpers exist before any view
// binds them.
(function (global) {
  'use strict';

  global.Shared = global.Shared || {};

  global.Shared.esc = function (value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  global.Shared.nonEmptyString = function (value) {
    return typeof value === 'string' && value !== '' ? value : null;
  };

  global.Shared.asNumber = function (value) {
    if (typeof value === 'number') {
      return isFinite(value) ? value : NaN;
    }
    if (typeof value === 'string') {
      var text = value.trim();
      if (text === '') {
        return NaN;
      }
      var parsed = Number(text);
      return isFinite(parsed) ? parsed : NaN;
    }
    return NaN;
  };

  global.Shared.isFiniteNumber = function (value) {
    return typeof value === 'number' && isFinite(value);
  };

  global.Shared.wholeNumber = function (value) {
    if (typeof value !== 'number' || !isFinite(value)) {
      return '\u2014';
    }
    var whole = Math.round(value);
    return (whole < 0 ? '-' : '') + Math.abs(whole).toLocaleString('en-US');
  };

  global.Shared.parsedWholeNumber = function (value) {
    return global.Shared.wholeNumber(global.Shared.asNumber(value));
  };

  global.Shared.moneyLabel = function (value) {
    if (typeof value !== 'number' || !isFinite(value)) {
      return '\u2014';
    }
    var whole = Math.round(value);
    return (whole < 0 ? '-$' : '$') + Math.abs(whole).toLocaleString('en-US');
  };

  global.Shared.parsedMoneyLabel = function (value) {
    return global.Shared.moneyLabel(global.Shared.asNumber(value));
  };

  global.Shared.isAdmin = function (me) {
    return !!me &&
      me.authenticated === true &&
      !!me.user &&
      Array.isArray(me.user.roles) &&
      me.user.roles.indexOf('admin') !== -1;
  };

  // The shape of a stored return address: a hash route of small
  // letters and digits, with an optional query string. Anything
  // else — an absolute or external URL, a bare path, a token
  // fragment, control characters — is not a return address.
  global.Shared.isReturnAddress = function (value) {
    return (
      typeof value === 'string' &&
      /^#\/[a-z0-9]+(\?[^?#\s\u0000-\u001f\u007f]+)?$/.test(value)
    );
  };

  global.Shared.loadErrorText = function (what, failure) {
    var message =
      typeof failure === 'string'
        ? failure
        : failure && typeof failure.message === 'string'
          ? failure.message
          : '';
    var line = 'Couldn\u2019t load ' + what;
    if (message.trim() !== '') {
      line += ': ' + message.trim();
    }
    line = line.trim();
    var last = line.charAt(line.length - 1);
    if (line !== '' && last !== '.' && last !== '?' && last !== '!' && last !== '\u2026') {
      line += '.';
    }
    return line === '' ? null : line;
  };

  global.Shared.emptyStateHtml = function (state) {
    var s = state && typeof state === 'object' ? state : {};
    var testid = Shared.nonEmptyString(s.testid);
    var headingTag = s.level === 3 ? 'h3' : 'h2';
    var html =
      '<div class="empty-state"' +
      (testid ? ' data-testid="' + Shared.esc(testid) + '"' : '') +
      '>' +
      '<' +
      headingTag +
      ' class="empty-state-title">' +
      Shared.esc(s.title) +
      '</' +
      headingTag +
      '>' +
      '<p class="empty-state-text">' +
      Shared.esc(s.text) +
      '</p>';
    var link = s.link;
    var href = link && typeof link === 'object' ? Shared.nonEmptyString(link.href) : null;
    var label = link && typeof link === 'object' ? Shared.nonEmptyString(link.label) : null;
    if (href && label) {
      html +=
        '<a class="empty-state-link" href="' +
        Shared.esc(href) +
        '">' +
        Shared.esc(label) +
        '</a>';
    }
    return html + '</div>';
  };

  global.Shared.erpLabel = function (code) {
    if (code === 'acumatica') {
      return 'Acumatica';
    }
    if (code === 'odoo') {
      return 'Odoo';
    }
    return code;
  };

  global.Shared.erpSourceIndex = function (payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return null;
    }
    var entries = Array.isArray(payload.sources) ? payload.sources : [];
    var sources = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        continue; // a malformed entry is skipped, never a throw
      }
      var code = Shared.nonEmptyString(entry.source_system);
      if (code === null) {
        continue; // no source named: the entry feeds nothing
      }
      sources.push({ code: code, label: Shared.erpLabel(code) });
    }
    if (sources.length < 2) {
      return null; // one ERP or none: the view reads as without the answer
    }
    // The key of an item-site pair: each part first escapes its
    // backslashes and its NULs before the two join on a raw NUL, so
    // a code that carries either character can never run into the
    // other part's key — two different pairs never share a key.
    function sourceKey(item, site) {
      function part(text) {
        return text.replace(/\\/g, '\\\\').replace(/\u0000/g, '\\0');
      }
      return part(item) + '\u0000' + part(site);
    }
    var byItemSite = {};
    var sites = Array.isArray(payload.item_sites) ? payload.item_sites : [];
    for (var j = 0; j < sites.length; j++) {
      var site = sites[j];
      if (!site || typeof site !== 'object' || Array.isArray(site)) {
        continue; // a malformed entry is skipped, never a throw
      }
      var item = Shared.nonEmptyString(site.item_code);
      var siteCode = Shared.nonEmptyString(site.site_code);
      if (item === null || siteCode === null) {
        continue; // no usable pair: the entry lists nothing
      }
      byItemSite[sourceKey(item, siteCode)] =
        Shared.nonEmptyString(site.source_system);
    }
    return {
      sources: sources,
      sourceOf: function (itemCode, siteCode) {
        var item = Shared.nonEmptyString(itemCode);
        var site = Shared.nonEmptyString(siteCode);
        if (item === null || site === null) {
          return null;
        }
        var key = sourceKey(item, site);
        if (!Object.prototype.hasOwnProperty.call(byItemSite, key)) {
          return null;
        }
        return byItemSite[key];
      },
    };
  };

  global.Shared.placeKeeper = function (root, scroller) {
    var lastKey = null; // the listKey of the last list drawn
    var held = null; // {top, key, focus} waiting for the list to be drawn again

    // An element's data-* attributes, as a plain object.
    function dataMap(node) {
      var data = {};
      if (node && node.attributes) {
        for (var i = 0; i < node.attributes.length; i++) {
          var attr = node.attributes[i];
          if (attr && attr.name.indexOf('data-') === 0) {
            data[attr.name] = attr.value;
          }
        }
      }
      return data;
    }

    function sameData(a, b) {
      var name;
      for (name in a) {
        if (
          Object.prototype.hasOwnProperty.call(a, name) &&
          (!Object.prototype.hasOwnProperty.call(b, name) || a[name] !== b[name])
        ) {
          return false;
        }
      }
      for (name in b) {
        if (
          Object.prototype.hasOwnProperty.call(b, name) &&
          !Object.prototype.hasOwnProperty.call(a, name)
        ) {
          return false;
        }
      }
      return true;
    }

    // The row an element stands in: the nearest ancestor within root
    // (itself included) with a data-row attribute, or null.
    function rowOf(node) {
      var current = node;
      while (current && current !== root) {
        if (current.hasAttribute && current.hasAttribute('data-row')) {
          return current;
        }
        current = current.parentElement;
      }
      return null;
    }

    // The rows root draws, in document order.
    function drawnRows() {
      return root.querySelectorAll('[data-row]');
    }

    // The control holding the keyboard focus inside root, by the
    // name that survives a rebuild: its tag, id, name and data-*
    // attributes, the data-row of the row it stands in and that
    // row's place among the drawn rows. Null when the focus is on
    // the document or on a control root does not hold.
    function captureFocus() {
      var active = document.activeElement;
      if (!active || !root.contains(active) || !active.tagName) {
        return null;
      }
      var identity = {
        tag: active.tagName,
        id: active.id || null,
        name: active.hasAttribute('name') ? active.getAttribute('name') : null,
        data: dataMap(active),
        row: null,
        rowIndex: null,
        selStart: null,
        selEnd: null,
      };
      var row = rowOf(active);
      if (row) {
        identity.row = row.getAttribute('data-row');
        var rows = drawnRows();
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] === row) {
            identity.rowIndex = i;
            break;
          }
        }
      }
      if (
        typeof active.selectionStart === 'number' &&
        typeof active.selectionEnd === 'number'
      ) {
        identity.selStart = active.selectionStart;
        identity.selEnd = active.selectionEnd;
      }
      return identity;
    }

    function sameIdentity(a, b) {
      if (!a || !b) {
        return false;
      }
      return (
        a.tag === b.tag &&
        a.id === b.id &&
        a.name === b.name &&
        a.row === b.row &&
        a.rowIndex === b.rowIndex &&
        sameData(a.data, b.data)
      );
    }

    function matches(candidate, identity) {
      if (candidate.tagName !== identity.tag) {
        return false;
      }
      if ((candidate.id || null) !== identity.id) {
        return false;
      }
      if (
        (candidate.hasAttribute('name') ? candidate.getAttribute('name') : null) !==
        identity.name
      ) {
        return false;
      }
      if (!sameData(dataMap(candidate), identity.data)) {
        return false;
      }
      var row = rowOf(candidate);
      return (row ? row.getAttribute('data-row') : null) === identity.row;
    }

    // The drawn row with a data-row, or null.
    function findRow(value) {
      var rows = drawnRows();
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-row') === value) {
          return rows[i];
        }
      }
      return null;
    }

    // The rebuilt control an identity names, or null when it is
    // gone — a control that stood in a row can only come back in
    // the row with the same data-row.
    function findControl(identity) {
      var row = null;
      if (identity.row !== null) {
        row = findRow(identity.row);
        if (!row) {
          return null; // the row is gone, so is the control
        }
      }
      var candidates = (row || root).querySelectorAll(identity.tag);
      for (var i = 0; i < candidates.length; i++) {
        if (matches(candidates[i], identity)) {
          return candidates[i];
        }
      }
      // The focus may have stood on the row itself.
      if (row && row.tagName === identity.tag && matches(row, identity)) {
        return row;
      }
      return null;
    }

    // Focus a rebuilt node without scrolling. A row that takes the
    // focus gets its tabindex of -1 back with it — a rebuilt row
    // without one is not focusable, and the focus would land
    // nowhere. A text field also gets its caret back when it still
    // fits its value.
    function placeFocus(node, identity) {
      if (node.hasAttribute && node.hasAttribute('data-row')) {
        node.setAttribute('tabindex', '-1');
      }
      node.focus({ preventScroll: true });
      if (
        identity.selStart !== null &&
        identity.selEnd !== null &&
        node.setSelectionRange &&
        typeof node.value === 'string' &&
        identity.selStart >= 0 &&
        identity.selEnd >= identity.selStart &&
        identity.selStart <= node.value.length &&
        identity.selEnd <= node.value.length
      ) {
        node.setSelectionRange(identity.selStart, identity.selEnd);
      }
    }

    // The row that takes a focus its control no longer can: the row
    // itself when it is still drawn, the row now in its place when
    // it is gone, or the last row when the list got shorter. The
    // focus always lands on a row, never on one of its controls, so
    // a second press of Enter cannot act on it.
    function placeFocusOnRow(identity) {
      var rows = drawnRows();
      var target = null;
      if (identity.row !== null) {
        target = findRow(identity.row);
      }
      if (!target && identity.rowIndex !== null && identity.rowIndex < rows.length) {
        target = rows[identity.rowIndex];
      }
      if (!target && rows.length > 0) {
        target = rows[rows.length - 1];
      }
      if (target) {
        target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    }

    return function redraw(rebuild, listKey) {
      // What the rebuild is about to take away: the scroller's
      // height and the keyboard focus.
      var oldScroller = root.querySelector(scroller);
      var top = oldScroller ? oldScroller.scrollTop : 0;
      var focus = captureFocus();

      rebuild();

      if (drawnRows().length === 0) {
        // A placeholder stands in for the list: the height and the
        // focus wait for a later redraw. A focus the user has moved
        // on to meanwhile takes its place in the waiting; a focus
        // the rebuild dropped on the document leaves it as it is.
        if (!held) {
          held = { top: top, key: listKey, focus: focus };
        } else if (focus && !sameIdentity(focus, held.focus)) {
          held.focus = focus;
        }
        return;
      }

      var waitTop = held ? held.top : top;
      var waitKey = held ? held.key : lastKey;
      var wanted = held ? held.focus : focus;
      if (focus && (!wanted || !sameIdentity(focus, wanted))) {
        // The user moved the focus to another control in the
        // meantime: it stays there.
        wanted = focus;
      }

      var node = wanted ? findControl(wanted) : null;
      if (node && node.disabled === true) {
        // The control is disabled: the height and the focus wait
        // for a later redraw.
        held = { top: waitTop, key: listKey, focus: wanted };
        lastKey = listKey;
        return;
      }

      var fresh = root.querySelector(scroller);
      if (fresh) {
        fresh.scrollTop = waitKey === listKey ? waitTop : 0;
      }
      if (wanted) {
        if (node) {
          placeFocus(node, wanted);
        } else if (wanted.row !== null) {
          placeFocusOnRow(wanted);
        }
      }
      held = null;
      lastKey = listKey;
    };
  };
})(window);
