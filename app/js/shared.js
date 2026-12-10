// AIERP planner screen — the shared view helpers (issue #1620):
// Shared.esc, Shared.nonEmptyString, Shared.asNumber,
// Shared.isFiniteNumber, Shared.wholeNumber,
// Shared.parsedWholeNumber, Shared.moneyLabel,
// Shared.parsedMoneyLabel and
// Shared.isAdmin.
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
// Shared.loadErrorText is the one line every view shows when a read
// fails (#2061): "Couldn't load <what>: <message>." with exactly one
// full stop — a message that already ends in one keeps just that one
// (the spec's example: a failed answer whose message ends in a full
// stop, "The database is unavailable.", reads "Couldn't load the
// exceptions: The database is unavailable."), and a failure carrying
// no message at all reads "Couldn't load <what>." The failure may be
// the read's own error (an Error, whose message is used), a bare
// message string, or null for an answer that is not what the read
// asked for; anything else (an empty message, a non-string) reads
// without one. The views keep their own words for <what>; the line
// itself is written here only, so spec #2062's Exceptions view and
// the Overview/Work-queue lines that already write it read alike.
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

  global.Shared.loadErrorText = function (what, failure) {
    var message = null;
    if (typeof failure === 'string') {
      message = failure;
    } else if (
      failure &&
      typeof failure === 'object' &&
      typeof failure.message === 'string'
    ) {
      message = failure.message;
    }
    var line = "Couldn't load " + what;
    if (message) {
      // Exactly one full stop: a message ending in one keeps it, and
      // the line adds none of its own.
      line += ': ' + message;
      if (message.charAt(message.length - 1) !== '.') {
        line += '.';
      }
    } else {
      line += '.';
    }
    return line;
  };

  global.Shared.isAdmin = function (me) {
    return !!me &&
      me.authenticated === true &&
      !!me.user &&
      Array.isArray(me.user.roles) &&
      me.user.roles.indexOf('admin') !== -1;
  };
})(window);
