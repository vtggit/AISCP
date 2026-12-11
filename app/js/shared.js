// AIERP planner screen — the shared view helpers (issue #1620):
// Shared.esc, Shared.nonEmptyString, Shared.asNumber,
// Shared.isFiniteNumber, Shared.wholeNumber,
// Shared.parsedWholeNumber, Shared.moneyLabel,
// Shared.parsedMoneyLabel, Shared.isAdmin and
// Shared.loadErrorText.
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
})(window);
