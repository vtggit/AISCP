// AIERP planner screen — the statement forms of the Guidance view
// (#/guidance): the statement forms module, registered on window as
// window.GuidanceStatement with one member, html, which is
// statementHtml; the page loads it before app/js/guidance-lookup.js
// and app/js/guidance.js, and the view renders every statement it
// shows — the statement of each item, the statement of each row of
// an item's history and the statement in the looked-up block of a
// stamp — through it.
//
// html(value) answers the statement's html, value's text — null and
// undefined read as an empty string — escaped first, with the
// statement's three forms applied: a code run (a backtick, one or
// more characters that are not a backtick, a backtick) shows as a
// code element, its content exactly as written, asterisks included;
// a bold run (two asterisks, one or more characters that do not
// include two asterisks in a row, two asterisks) shows as a strong
// element and may hold a code run; an italic run (one asterisk, then
// text that starts and ends with a character that is neither a space
// nor an asterisk, then one asterisk) shows as an em element. The
// markers themselves are not shown, and a marker that does not close
// a run is shown as it is: an unpaired backtick or asterisk, a lone
// asterisk between spaces as in "2 * 3 * 4". The statement's text is
// escaped before the forms are applied, so the only elements a
// statement can produce are strong, em and code, none with an
// attribute, and every other value is shown as text exactly as
// before.
//
// The module holds no state, sends no request and reads nothing from
// the page; a second load of the file leaves the first object in
// place.
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  /* --------------------- the statement's forms ----------------------- */

  // The statement's characters, each { ch, code }: the code runs (a
  // backtick, one or more characters that are not a backtick, a
  // backtick) are found first and their content is kept exactly as
  // written, asterisks included; an unpaired backtick stays text.
  function statementChars(value) {
    var text = esc(value === null || value === undefined ? '' : value);
    var chars = [];
    var i = 0;
    while (i < text.length) {
      if (text.charAt(i) === '`') {
        var close = text.indexOf('`', i + 1);
        if (close > i + 1) {
          var c;
          for (c = i + 1; c < close; c++) {
            chars.push({ ch: text.charAt(c), code: true });
          }
          i = close + 1;
          continue;
        }
      }
      chars.push({ ch: text.charAt(i), code: false });
      i += 1;
    }
    return chars;
  }

  // Whether the character at the index is a space or an asterisk — the
  // edge a bold or italic run's text may not start or end with.
  function edgeChar(chars, index) {
    if (index < 0 || index >= chars.length) {
      return true;
    }
    var ch = chars[index].ch;
    return ch === ' ' || ch === '*';
  }

  // The earliest run at or after pos, { type, start, end } on the
  // character list, or null: a code run (found first, its content as
  // written); a bold run — two asterisks, one or more characters that
  // do not include two asterisks in a row, two asterisks, a code run
  // may sit inside; or an italic run — one asterisk, then text that
  // starts and ends with a character that is neither a space nor an
  // asterisk, then one asterisk. A marker that does not close a run is
  // no run: it stays text.
  function findRun(chars, pos) {
    var n = chars.length;
    var p;
    for (p = pos; p < n; p++) {
      if (chars[p].code && (p === 0 || !chars[p - 1].code)) {
        var end = p;
        while (end < n && chars[end].code) {
          end += 1;
        }
        return { type: 'code', start: p, end: end };
      }
      if (chars[p].code || chars[p].ch !== '*') {
        continue;
      }
      if (p + 1 < n && !chars[p + 1].code && chars[p + 1].ch === '*') {
        var close = -1;
        var c;
        for (c = p + 2; c + 1 < n; c++) {
          if (
            !chars[c].code &&
            chars[c].ch === '*' &&
            !chars[c + 1].code &&
            chars[c + 1].ch === '*'
          ) {
            close = c;
            break;
          }
        }
        if (close >= p + 3) {
          return { type: 'strong', start: p, end: close + 2 };
        }
        continue; // the ** never closes: the asterisks stay text
      }
      if (p > 0 && !chars[p - 1].code && chars[p - 1].ch === '*') {
        continue; // part of a **: not a single asterisk
      }
      if (p + 1 >= n || edgeChar(chars, p + 1)) {
        continue;
      }
      var italicClose = -1;
      var k;
      for (k = p + 2; k < n; k++) {
        if (!chars[k].code && chars[k].ch === '*' && !edgeChar(chars, k - 1)) {
          italicClose = k;
          break;
        }
      }
      if (italicClose !== -1) {
        return { type: 'em', start: p, end: italicClose + 1 };
      }
    }
    return null;
  }

  // The characters from from to to (or to the end) as plain text: they
  // are already escaped, and no code character reaches this path,
  // because a code run always becomes a run of its own.
  function charsText(chars, from, to) {
    var end = to === undefined ? chars.length : to;
    var out = '';
    var i;
    for (i = from; i < end; i++) {
      out += chars[i].ch;
    }
    return out;
  }

  // A slice of the statement with its code runs shown as code elements
  // and everything else as text: the italic run's content.
  function renderCodeOnly(chars) {
    var html = '';
    var pos = 0;
    while (pos < chars.length) {
      if (!chars[pos].code) {
        var end = pos;
        while (end < chars.length && !chars[end].code) {
          end += 1;
        }
        html += charsText(chars, pos, end);
        pos = end;
        continue;
      }
      var codeEnd = pos;
      while (codeEnd < chars.length && chars[codeEnd].code) {
        codeEnd += 1;
      }
      html += '<code>' + charsText(chars, pos, codeEnd) + '</code>';
      pos = codeEnd;
    }
    return html;
  }

  // A slice of the statement with all three forms applied: the
  // character list renders as text plus strong, em and code elements,
  // none with an attribute.
  function renderRuns(chars) {
    var html = '';
    var pos = 0;
    while (pos < chars.length) {
      var run = findRun(chars, pos);
      if (!run) {
        html += charsText(chars, pos);
        break;
      }
      if (run.start > pos) {
        html += charsText(chars, pos, run.start);
      }
      if (run.type === 'code') {
        html += '<code>' + charsText(chars, run.start, run.end) + '</code>';
      } else if (run.type === 'strong') {
        html +=
          '<strong>' +
          renderRuns(chars.slice(run.start + 2, run.end - 2)) +
          '</strong>';
      } else {
        html +=
          '<em>' +
          renderCodeOnly(chars.slice(run.start + 1, run.end - 1)) +
          '</em>';
      }
      pos = run.end;
    }
    return html;
  }

  // The statement's html: the escaped text with its forms applied. The
  // only elements it can produce are strong, em and code, none with an
  // attribute; a value without any marker reads as before.
  function statementHtml(value) {
    return renderRuns(statementChars(value));
  }


  // The module, registered on window under its name: one member,
  // html, which is statementHtml. A module already registered stays —
  // a second load of this file leaves the first object in place.
  global.GuidanceStatement = global.GuidanceStatement || {
    html: statementHtml
  };
})(window);
