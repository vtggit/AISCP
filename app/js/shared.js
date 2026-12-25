// AIERP planner screen — the shared view helpers (issue #1620):
// Shared.esc, Shared.nonEmptyString, Shared.asNumber,
// Shared.isFiniteNumber, Shared.wholeNumber,
// Shared.parsedWholeNumber, Shared.moneyLabel,
// Shared.parsedMoneyLabel, Shared.isAdmin,
// Shared.isReturnAddress,
// Shared.loadErrorText, Shared.emptyStateHtml,
// Shared.utcDate, Shared.utcDateTime,
// Shared.erpLabel, Shared.erpSourceIndex,
// Shared.methodLabel,
// Shared.askedItemSite, Shared.askedNoteHtml and Shared.showRow and
// Shared.placeKeeper and Shared.forgetPlaces.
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

// Shared.utcDate and Shared.utcDateTime are the UTC readings of an
// ISO-8601 timestamp the views share for a stored answer's
// checked_at: utcDate answers the UTC calendar date
// ("2026-11-20"), utcDateTime the UTC date and time
// ("2026-11-20 03:02 UTC"), whatever offset the timestamp was
// written in. A timestamp with no offset is read as UTC. A
// non-string, a blank string or an unparseable timestamp answers
// null, so a caller can fall back to its "no time" wording.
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
// Shared.methodLabel is the plain-word name of a forecast method
// code, matched case-insensitively: mean, ses, damped_trend,
// seasonal and sba. A code with no plain-word name answers itself,
// so a method that the screens do not know yet can still be read;
// the caller escapes it. A missing or empty value and one that is
// not a string answer an em dash. The lookup table is
// null-prototype, so an inherited name such as "toString" or
// "constructor" is never mistaken for a known method.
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
// Shared.askedItemSite reads the address: { item, site } from
// "#/<view>?item=…&site=…", with each code percent-decoded, or null
// unless the hash names a view and both codes are non-empty.
//
// Shared.askedNoteHtml is the line for an item-site the address
// names but the list does not hold: a <p class="asked-note"
// role="status" data-testid="asked-note"> reading "<item> / <site>"
// is not on this list., each code escaped. An asked value without
// both codes answers ''.
//
// Shared.showRow scrolls one region so the given row stands in its
// middle, changing region.scrollTop and nothing else — a row's
// position is read from the bounding boxes of the region and the
// row, so a row nested in a table or a list centres the same way.
//
// Shared.placeKeeper is the scroll-and-focus keeper the list views
// share across their rebuilds: placeKeeper(root, scroller, others)
// takes the view's root element and a CSS selector and answers a
// redraw(rebuild, listKey) function. others, when given, is an
// array of further selectors; each selector names boxes that
// scroll — the elements it finds inside root (more than one may
// be found there), the root itself when it matches, or the box
// around the root that root.closest(selector) finds. redraw runs
// rebuild() — the caller's rebuild of root's contents — and then
// puts the boxes' places and the keyboard focus back.
//
// Every box keeps its place down and across, its scrollTop and
// scrollLeft. The first selector's boxes start at their tops when
// the listKey changes, and any box starts at its top when its
// data-list attribute changes; the other boxes keep their places.
// A place that has no room for a while, because a placeholder or a
// shorter list stands there, is not lost: the box stands as near
// that place as it has room for, the keeper notes where it left
// the box, and the box gets its place back at a later redraw that
// has room for it when it still stands where the keeper left it;
// a box that stands anywhere else, its top included, was moved by
// the user, and that place counts instead. A box that a redraw
// leaves out keeps the place it had before that redraw, and gets
// it back when a later redraw draws it again and has room for it;
// a box whose data-list has changed by then starts at its top.
// While an element with "skel" in its class is inside the root a
// placeholder shows and the places wait for a later redraw; a
// control that the rebuild disables keeps its boxes' places
// meanwhile. A hidden screen, where every box reads 0, changes
// nothing: a redraw while root's getClientRects() is empty
// captures and applies nothing, and a box around the root is left
// alone while the root is hidden.
//
// The keyboard focus. The control inside root that held it gets
// it back, without scrolling (preventScroll), unless the rebuild
// left that control itself in place, in which case it and its
// caret are left alone. It is known by its tag, its id, its name
// attribute, its data-* attributes, the data-row of the row it
// stands in, and the nearest ancestor around it that has an id or
// a data-testid (its id, or else its data-testid), so two forms of
// one screen can have a field of the same name and two rows whose
// controls look alike keep their own focus apart. It is looked
// for in every row whose data-row is that of its row, wherever
// that row stands, or anywhere in the root when it stood in no
// row; the nearest element with an id or a data-testid is
// compared by that id or data-testid, as before, but is no longer
// looked up first. Of several controls that are known alike, the
// focus goes back to the one at the same place among them, in
// document order, as the one that had it. A text field also gets
// its caret back, its selectionStart and selectionEnd, when they
// still fit its value; a number field gets the caret at the end
// of its number, the keeper empties the field and gives it its own
// number again (the same number alone moves no caret), and a
// number field whose number is empty is left as it is. A
// control that the rebuild disables where it stands waits for a
// later redraw that has enabled it; a focus the user has moved to
// another control in the meantime stays there.
//
// A control that is gone takes the focus through the first of
// these that applies, given a tabindex of -1 when it needs one:
// the element the selector finds that the caller gave to
// redraw.passOn(selector) before the redraw, which counts until
// the focus has been given the next time, whoever got it; then
// the row it stood in, or the row now in its place among the rows
// of the part around it — the nearest ancestor with an id or a
// data-testid that stands around the row, or else the root — or
// its last row, so a list that has lost its last row does not
// hand the focus to the next list; then the most recent of the
// last five controls that still stands in that part; then that
// part itself. Its part is its own: of several parts of one name
// the part is the one at the same place among them as before,
// and the row's place is counted among that part's rows. A part
// that stood inside the control's row goes with that row, so the
// row takes the focus while it is still there. A named element
// takes the focus of a control that is still there but disabled
// too. While a placeholder shows, the fallbacks wait as a
// disabled control waits, so the control may come back.
//
// Shared.forgetPlaces tells every place keeper that the session
// has ended. Each keeper then knows none of its places, no
// control that is owed the focus, no named element and none of
// the last five controls, and the first redraw while its root
// shows puts each box to its top, down and across; a control
// that has the focus at that redraw keeps it. A redraw while the
// root is hidden does not spend that first redraw.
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

  // A finite number with thousands separators, grouped in threes
  // with commas from 1,000 upward and with no locale involved: the
  // integer part is grouped by hand, a fractional part is kept as
  // written. A non-number or a non-finite number reads as null.
  function groupedNumberText(value) {
    if (typeof value !== 'number' || !isFinite(value)) {
      return null;
    }
    var text = String(value);
    if (text.indexOf('e') !== -1 || text.indexOf('E') !== -1) {
      return text; // exponent form: no integer part to group
    }
    var sign = '';
    if (text.charAt(0) === '-') {
      sign = '-';
      text = text.slice(1);
    }
    var dot = text.indexOf('.');
    var integerPart = dot === -1 ? text : text.slice(0, dot);
    var fraction = dot === -1 ? '' : text.slice(dot);
    var grouped = '';
    while (integerPart.length > 3) {
      grouped = ',' + integerPart.slice(-3) + grouped;
      integerPart = integerPart.slice(0, -3);
    }
    return sign + integerPart + grouped + fraction;
  }

  // A number token from an arithmetic line, grouped commas and all,
  // or null when it is not a finite number.
  function arithmeticNumber(token) {
    if (typeof token !== 'string' || token === '') {
      return null;
    }
    var parsed = Number(token.replace(/,/g, ''));
    return isFinite(parsed) ? parsed : null;
  }

  // A daily rate for reading: two decimals at most, one figure
  // below 0.1, and "about" before a rounded one, so 8.2109... reads
  // "about 8.21" and 0.0027... "about 0.003".
  function dailyRateText(value) {
    var rounded =
      Math.abs(value) < 0.1
        ? Number(value.toPrecision(1))
        : Math.round(value * 100) / 100;
    return (rounded === value ? '' : 'about ') + groupedNumberText(rounded);
  }

  // One fitting step: the words with the supplier's figure, and the
  // quantity after the step when that is another number.
  function fittingStepText(words, figure, after) {
    return (
      words + ' ' + groupedNumberText(figure) +
      (after === figure ? '.' : ': ' + groupedNumberText(after) + '.')
    );
  }

  // The plain-words explanation of one order-plan line's quantity,
  // or null when the line's arithmetic is not the plan's own
  // "raw <n> (<label>) …: <quantity>" form. The first sentence
  // names what set the quantity and the number it set, from the
  // arithmetic's label — a shortfall below the reorder point (the
  // reorder point and what is on hand and on order, from the line),
  // the economic order quantity (with the 7-day or 365-day limit
  // when that set it), the assumed 30 days of demand, a DDMRP buffer
  // signal (top of green minus net flow, rounded up), an order-up-to
  // level, or the recommended quantity. Each fitting step that
  // changes the quantity follows in the order the steps run —
  // minimum, then lots, then maximum — replayed from the
  // line's terms, with the quantity after the step; a step that
  // keeps the quantity is left out. After a step the last sentence
  // states the result; without one the first sentence has said it.
  // Every number carries thousands separators from 1,000
  // upward. A replay that does not land on the line's final
  // quantity is not trusted, and neither is a derivation whose
  // numbers do not set the raw quantity — a reorder point minus
  // a position, 30 days at a daily demand, or a top of green
  // minus a net flow, signed or not, but for what the line's own
  // rounding explains: the net flow is written with one decimal,
  // and a position below zero without its fraction — nor a label that names no
  // origin, nor a set of intermediate steps in the arithmetic
  // that is not exactly the replay's steps — same steps, same
  // parameters, same order: all answer null, so the caller shows
  // the arithmetic.
  global.Shared.quantityExplanation = function (line) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) {
      return null;
    }
    if (typeof line.arithmetic !== 'string' || line.arithmetic.trim() === '') {
      return null;
    }
    var match = /^raw\s+(\S+)\s*\(([^()]*)\)(?:\s+→\s+(.+))?:\s*(\S+)$/.exec(
      line.arithmetic.trim()
    );
    if (!match) {
      return null;
    }
    var raw = arithmeticNumber(match[1]);
    var finalQuantity = arithmeticNumber(match[4]);
    if (raw === null || finalQuantity === null) {
      return null;
    }
    var label = match[2];
    var origin = null;
    if (label.indexOf('buffer signal:') === 0) {
      var signal = /top of green\s+(-?[0-9][0-9,]*\.?[0-9]*)\s+minus net flow\s+(-?[0-9][0-9,]*\.?[0-9]*)/.exec(label);
      var topOfGreen = signal ? arithmeticNumber(signal[1]) : null;
      var netFlow = signal ? arithmeticNumber(signal[2]) : null;
      if (topOfGreen !== null && netFlow !== null) {
        var need = topOfGreen - netFlow;
        if (
          raw < Math.ceil(need - 0.05 - 1e-9) ||
          raw > Math.ceil(need + 0.05 + 1e-9)
        ) {
          return null;
        }
        origin =
          'The DDMRP buffer signal set the quantity to ' +
          groupedNumberText(raw) +
          ': top of green ' +
          groupedNumberText(topOfGreen) +
          ' minus net flow ' +
          groupedNumberText(netFlow) +
          (need === raw ? '.' : ', rounded up.');
      } else {
        origin =
          'The DDMRP buffer signal set the quantity to ' +
          groupedNumberText(raw) +
          ', rounded up.';
      }
    } else if (label === 'shortfall below reorder point') {
      var reorderPoint = global.Shared.asNumber(line.reorder_point_units);
      var position = global.Shared.asNumber(line.position_units);
      if (isFinite(reorderPoint) && isFinite(position)) {
        var shortBy = Math.ceil(reorderPoint - position - 1e-9);
        if (shortBy !== raw && !(position <= 0 && shortBy + 1 === raw)) {
          return null;
        }
        origin =
          'The shortfall below the reorder point set the quantity to ' +
          groupedNumberText(raw) +
          ': reorder point ' +
          groupedNumberText(reorderPoint) +
          ' minus ' +
          groupedNumberText(position) +
          ' on hand and on order' +
          (shortBy === raw ? '.' : ', rounded up.');
      } else {
        origin =
          'The shortfall below the reorder point set the quantity to ' +
          groupedNumberText(raw) +
          '.';
      }
    } else if (/^EOQ(,|$)/.test(label)) {
      // "EOQ", or "EOQ, held at the 365-day maximum" when a limit
      // set the quantity.
      origin =
        'The economic order quantity (EOQ)' +
        (label === 'EOQ' ? '' : label.slice('EOQ'.length) + ',') +
        ' set the quantity to ' +
        groupedNumberText(raw) +
        '.';
    } else if (label === 'assumed 30 days') {
      var dailyDemand = global.Shared.asNumber(line.daily_demand);
      if (isFinite(dailyDemand)) {
        if (Math.ceil(30 * dailyDemand - 1e-9) !== raw) {
          return null;
        }
        origin =
          'With no positive unit cost, the assumed 30 days of demand ' +
          'set the quantity to ' +
          groupedNumberText(raw) +
          ': 30 days at ' +
          dailyRateText(dailyDemand) +
          ' per day.';
      } else {
        origin =
          'With no positive unit cost, the assumed 30 days of demand ' +
          'set the quantity to ' +
          groupedNumberText(raw) +
          '.';
      }
    } else if (/order[- ]up[- ]to/i.test(label) || label === 'S') {
      origin =
        'The order-up-to level (S) set the quantity to ' +
        groupedNumberText(raw) +
        '.';
    } else if (label === 'recommended') {
      origin =
        'The recommended order quantity set the quantity to ' +
        groupedNumberText(raw) +
        '.';
    } else {
      return null;
    }
    var terms =
      line.terms && typeof line.terms === 'object' && !Array.isArray(line.terms)
        ? line.terms
        : null;
    var current = Math.ceil(raw);
    var steps = [];
    var expectedSegments = [];
    if (terms) {
      var minimum = global.Shared.asNumber(terms.min_order_qty);
      if (isFinite(minimum) && current < minimum) {
        var raised = Math.ceil(minimum);
        if (raised !== current) {
          expectedSegments.push(['minimum', minimum]);
          steps.push(
            fittingStepText('Raised to the supplier minimum of', minimum, raised)
          );
          current = raised;
        }
      }
      var lot = global.Shared.asNumber(terms.lot_size);
      if (isFinite(lot) && lot > 0) {
        expectedSegments.push(['lot', lot]);
        // Without the float noise of a broken lot (330 lots of 1.1).
        var rounded = Number(
          (Math.ceil(current / lot - 1e-9) * lot).toFixed(6)
        );
        if (rounded !== current) {
          steps.push(fittingStepText('Rounded up to lots of', lot, rounded));
          current = rounded;
        }
      }
      var maximum = global.Shared.asNumber(terms.max_order_qty);
      if (isFinite(maximum) && current > maximum) {
        var capped = Math.floor(maximum);
        if (capped !== current) {
          expectedSegments.push(['maximum', maximum]);
          steps.push(
            fittingStepText('Capped at the supplier maximum of', maximum, capped)
          );
          current = capped;
        }
      }
    }
    if (Math.trunc(current) !== finalQuantity) {
      return null;
    }
    if (current !== finalQuantity) {
      steps.push('Cut to whole units.');
    }
    // The intermediate steps the arithmetic itself names, between
    // the raw quantity and the result, must be exactly the steps
    // the replay ran — the same steps, parameters and order. A
    // lot step is named even when it kept the quantity; a minimum
    // or maximum step only when it changed it.
    var arithmeticSegments = [];
    if (typeof match[3] === 'string') {
      var segmentParts = match[3].split(/\s*→\s*/);
      for (var segmentIndex = 0; segmentIndex < segmentParts.length; segmentIndex++) {
        var segmentMatch = /^(raised to minimum|rounded to lot|capped at maximum)\s+(\S+)$/.exec(
          segmentParts[segmentIndex].trim()
        );
        if (!segmentMatch) {
          return null;
        }
        var segmentValue = arithmeticNumber(segmentMatch[2]);
        if (segmentValue === null) {
          return null;
        }
        arithmeticSegments.push([
          segmentMatch[1] === 'raised to minimum'
            ? 'minimum'
            : segmentMatch[1] === 'rounded to lot'
              ? 'lot'
              : 'maximum',
          segmentValue,
        ]);
      }
    }
    if (arithmeticSegments.length !== expectedSegments.length) {
      return null;
    }
    for (var checkIndex = 0; checkIndex < expectedSegments.length; checkIndex++) {
      if (
        arithmeticSegments[checkIndex][0] !== expectedSegments[checkIndex][0] ||
        arithmeticSegments[checkIndex][1] !== expectedSegments[checkIndex][1]
      ) {
        return null;
      }
    }
    if (steps.length === 0) {
      return origin;
    }
    return (
      origin +
      ' ' +
      steps.join(' ') +
      ' Final quantity: ' +
      groupedNumberText(finalQuantity) +
      '.'
    );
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

  // The UTC parts of an ISO-8601 timestamp, or null when it is not
  // a usable timestamp: a timestamp with no offset reads as UTC,
  // and every other value — a non-string, a blank string, an
  // unparseable string — answers null.
  function utcParts(value) {
    if (typeof value !== 'string' || value.trim() === '') {
      return null;
    }
    var text = value.trim();
    if (/[Tt ]\d{2}:\d{2}/.test(text) && !/(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(text)) {
      text += 'Z';
    }
    var date = new Date(text);
    if (isNaN(date.getTime())) {
      return null;
    }
    function pad(number, width) {
      var digits = String(number);
      while (digits.length < width) {
        digits = '0' + digits;
      }
      return digits;
    }
    var day = pad(date.getUTCFullYear(), 4) + '-' + pad(date.getUTCMonth() + 1, 2) + '-' + pad(date.getUTCDate(), 2);
    var time = pad(date.getUTCHours(), 2) + ':' + pad(date.getUTCMinutes(), 2);
    return { date: day, time: time, dateTime: day + ' ' + time + ' UTC' };
  }

  global.Shared.utcDate = function (value) {
    var parts = utcParts(value);
    return parts ? parts.date : null;
  };

  global.Shared.utcDateTime = function (value) {
    var parts = utcParts(value);
    return parts ? parts.dateTime : null;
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

  global.Shared.methodLabel = function (value) {
    if (typeof value !== 'string' || value.trim() === '') {
      return '\u2014';
    }
    var labels = Object.create(null);
    labels.mean = 'Average';
    labels.ses = 'Simple smoothing';
    labels.damped_trend = 'Damped trend';
    labels.seasonal = 'Seasonal';
    labels.sba = 'Irregular demand';
    var label = labels[value.trim().toLowerCase()];
    return label === undefined ? value : label;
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

  global.Shared.askedItemSite = function () {
    var hash = global.location && typeof global.location.hash === 'string'
      ? global.location.hash
      : '';
    if (!/^#\/[^?#\s]+\?/.test(hash)) {
      return null;
    }
    var params = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
    var item = Shared.nonEmptyString(params.get('item'));
    var site = Shared.nonEmptyString(params.get('site'));
    return item && site ? { item: item, site: site } : null;
  };

  global.Shared.askedNoteHtml = function (asked) {
    if (!asked || typeof asked !== 'object' || Array.isArray(asked)) {
      return '';
    }
    var item = Shared.nonEmptyString(asked.item);
    var site = Shared.nonEmptyString(asked.site);
    if (!item || !site) {
      return '';
    }
    return (
      '<p class="asked-note" role="status" data-testid="asked-note">' +
      Shared.esc(item) + ' / ' + Shared.esc(site) +
      ' is not on this list.</p>'
    );
  };

  global.Shared.showRow = function (region, row) {
    if (!region || !row || typeof region.getBoundingClientRect !== 'function' ||
        typeof row.getBoundingClientRect !== 'function') {
      return;
    }
    var regionRect = region.getBoundingClientRect();
    var rowRect = row.getBoundingClientRect();
    var rowHeight = row.offsetHeight || rowRect.height;
    region.scrollTop = Math.max(
      0,
      region.scrollTop + (rowRect.top - regionRect.top) -
        (region.clientHeight - rowHeight) / 2
    );
  };

  var placeKeepers = []; // the forget functions of every keeper made

  global.Shared.forgetPlaces = function () {
    for (var i = 0; i < placeKeepers.length; i++) {
      placeKeepers[i]();
    }
  };

  global.Shared.placeKeeper = function (root, scroller, others) {
    var selectors = [scroller];
    if (Array.isArray(others)) {
      for (var o = 0; o < others.length; o++) {
        if (typeof others[o] === 'string' && others[o] !== '') {
          selectors.push(others[o]);
        }
      }
    }
    var lastKey = null; // the listKey of the last redraw that applied places
    var hasAppliedKey = false;
    var boxState = {}; // "selectorIndex:ordinal" -> {top, left, dataList, hasPlace}
    var heldFocus = null; // focus identity waiting for a later redraw
    var heldPointer = false; // the held focus came from a pointer press
    var pendingPassOn = null; // selector from redraw.passOn, until focus is given
    var recent = []; // the last five focused controls, most recent first
    var freshPending = false; // forgetPlaces: the next visible redraw resets
    var pointerTarget = null; // the last control a pointer press landed in
    if (!root) {
      var noopRedraw = function (rebuild) {
        if (typeof rebuild === 'function') rebuild();
      };
      noopRedraw.passOn = function () {};
      return noopRedraw;
    }

    // A press that lands in a control focuses it; remembering
    // where the last press landed tells a pointer focus from a
    // keyboard one, and a pointer focus is not owed back.
    function notePointer(event) {
      if (event && event.target && root.contains(event.target)) {
        pointerTarget = event.target;
      }
    }
    root.addEventListener('pointerdown', notePointer, true);
    root.addEventListener('mousedown', notePointer, true);

    function forget() {
      boxState = {};
      lastKey = null;
      hasAppliedKey = false;
      heldFocus = null;
      heldPointer = false;
      pendingPassOn = null;
      recent = [];
      freshPending = true;
      pointerTarget = null;
    }
    placeKeepers.push(forget);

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

    function isVisible(node) {
      return !!(node && node.getClientRects && node.getClientRects().length > 0);
    }

    // A placeholder shows while any element inside root carries
    // "skel" in its class.
    function hasSkel() {
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var cls = all[i].getAttribute ? all[i].getAttribute('class') : null;
        if (typeof cls === 'string' && cls.indexOf('skel') !== -1) {
          return true;
        }
      }
      return false;
    }

    // The nearest ancestor around node, up to and including root,
    // that has an id or a data-testid and is not the row the node
    // stands in: {kind, value}, or null.
    function scopeOf(node) {
      var current = node ? node.parentElement : null;
      while (current) {
        if (current.hasAttribute && current.hasAttribute('data-row')) {
          // The row itself is named by its data-row, not its part.
          if (current === root) break;
          current = current.parentElement;
          continue;
        }
        var id = current.id || null;
        if (id) {
          return { kind: 'id', value: id };
        }
        var testid = current.hasAttribute && current.hasAttribute('data-testid')
          ? current.getAttribute('data-testid')
          : null;
        if (testid) {
          return { kind: 'testid', value: testid };
        }
        if (current === root) {
          break;
        }
        current = current.parentElement;
      }
      return null;
    }

    function sameScope(a, b) {
      if (!a || !b) {
        return a === b;
      }
      return a.kind === b.kind && a.value === b.value;
    }

    // Every ancestor around node, up to and including root, that
    // has an id or a data-testid, nearest first — the parts a
    // fallback may land in when the nearest one is gone. Each
    // entry carries its place among the elements with the same
    // id or data-testid, and whether it stood inside the row the
    // node stands in.
    function scopeChainOf(node) {
      var chain = [];
      var seenRow = false;
      var current = node ? node.parentElement : null;
      while (current) {
        if (current.hasAttribute && current.hasAttribute('data-row')) {
          if (!seenRow) {
            // Ancestors already seen stand inside this row.
            for (var p = 0; p < chain.length; p++) {
              chain[p].insideRow = true;
            }
            seenRow = true;
          }
        } else {
          var id = current.id || null;
          if (id) {
            chain.push({
              kind: 'id',
              value: id,
              insideRow: false,
              index: scopeIndexOf(current, 'id', id),
            });
          } else {
            var testid = current.hasAttribute('data-testid')
              ? current.getAttribute('data-testid')
              : null;
            if (testid) {
              chain.push({
                kind: 'testid',
                value: testid,
                insideRow: false,
                index: scopeIndexOf(current, 'testid', testid),
              });
            }
          }
        }
        if (current === root) {
          break;
        }
        current = current.parentElement;
      }
      return chain;
    }

    // Every element in root, root itself first, whose id or
    // data-testid is the given one, in document order.
    function scopeElements(kind, value) {
      var attr = kind === 'id' ? 'id' : 'data-testid';
      var result = [];
      if (root && root.getAttribute && root.getAttribute(attr) === value) {
        result.push(root);
      }
      var all = [];
      try {
        all = root.querySelectorAll('[' + attr + ']');
      } catch (error) {
        all = [];
      }
      for (var i = 0; i < all.length; i++) {
        if (all[i].getAttribute(attr) === value) {
          result.push(all[i]);
        }
      }
      return result;
    }

    function scopeIndexOf(element, kind, value) {
      var elements = scopeElements(kind, value);
      for (var i = 0; i < elements.length; i++) {
        if (elements[i] === element) {
          return i;
        }
      }
      return 0;
    }

    // The element a scope names, root itself included, or null.
    // With an index, the one at that place among the elements
    // with the same id or data-testid; without one, the first.
    function findScopeElement(scope, index) {
      if (!scope) {
        return null;
      }
      var elements = scopeElements(scope.kind, scope.value);
      if (typeof index === 'number' && index >= 0 && index < elements.length) {
        return elements[index];
      }
      return elements.length > 0 ? elements[0] : null;
    }

    function needsTabindex(node) {
      if (!node || !node.hasAttribute || node.hasAttribute('tabindex')) {
        return false;
      }
      if (node.isContentEditable) {
        return false;
      }
      var tag = node.tagName;
      if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
        return false;
      }
      if (tag === 'A' && node.hasAttribute('href')) {
        return false;
      }
      return true;
    }

    // Every box the selectors name, in selector order: the matches
    // inside root, else the root itself, else root.closest(selector).
    function findBoxes() {
      var boxes = [];
      for (var s = 0; s < selectors.length; s++) {
        var inside = [];
        try {
          inside = root.querySelectorAll(selectors[s]);
        } catch (error) {
          inside = [];
        }
        if (inside.length > 0) {
          for (var i = 0; i < inside.length; i++) {
            boxes.push({
              selectorIndex: s,
              ordinal: i,
              el: inside[i],
              key: s + ':' + i,
              dataList: inside[i].hasAttribute('data-list')
                ? inside[i].getAttribute('data-list')
                : null,
            });
          }
          continue;
        }
        var matched = false;
        try {
          matched = !!root.matches(selectors[s]);
        } catch (error) {
          matched = false;
        }
        if (matched) {
          boxes.push({
            selectorIndex: s,
            ordinal: 0,
            el: root,
            key: s + ':0',
            dataList: root.hasAttribute('data-list')
              ? root.getAttribute('data-list')
              : null,
          });
          continue;
        }
        var around = null;
        try {
          around = root.closest ? root.closest(selectors[s]) : null;
        } catch (error) {
          around = null;
        }
        if (around) {
          boxes.push({
            selectorIndex: s,
            ordinal: 0,
            el: around,
            key: s + ':0',
            dataList: around.hasAttribute('data-list')
              ? around.getAttribute('data-list')
              : null,
          });
        }
      }
      return boxes;
    }

    function snapshotBox(box) {
      return {
        top: box.el.scrollTop,
        left: box.el.scrollLeft,
        maxTop: box.el.scrollHeight - box.el.clientHeight,
        maxLeft: box.el.scrollWidth - box.el.clientWidth,
        dataList: box.dataList,
      };
    }

    function hasRoom(node, top, left) {
      return node.scrollHeight - node.clientHeight >= top && node.scrollWidth - node.clientWidth >= left;
    }

    // The place as near top and left as node has room for, each
    // axis clamped on its own.
    function clampToRoom(node, top, left) {
      return {
        top: Math.max(0, Math.min(top, node.scrollHeight - node.clientHeight)),
        left: Math.max(0, Math.min(left, node.scrollWidth - node.clientWidth)),
      };
    }

    // The place a redraw should give a box: the place captured just
    // before the rebuild, unless the box still stands where the
    // keeper last left it — then the stored place. A box that
    // stands anywhere else was
    // moved by the user, its top included, and that place counts.
    function desiredFor(pre, stored) {
      if (!stored || !stored.hasPlace) {
        return { top: pre.top, left: pre.left };
      }
      if (typeof stored.leftTop === 'number' && typeof stored.leftLeft === 'number') {
        if (pre.top === stored.leftTop && pre.left === stored.leftLeft) {
          return { top: stored.top, left: stored.left };
        }
        return { top: pre.top, left: pre.left };
      }
      if (!stored.applied && pre.top === 0 && pre.left === 0) {
        return { top: stored.top, left: stored.left };
      }
      return { top: pre.top, left: pre.left };
    }

    function recordFocus(identity) {
      if (!identity) {
        return;
      }
      for (var i = 0; i < recent.length; i++) {
        if (sameIdentity(recent[i], identity)) {
          recent.splice(i, 1);
          break;
        }
      }
      recent.unshift(identity);
      if (recent.length > 5) {
        recent.length = 5;
      }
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
    // row's place among the drawn rows, and its scope. Null when
    // the focus is on the document or on a control root does not
    // hold. Answers {identity, node}; node is the live element.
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
        scope: scopeOf(active),
        scopeChain: scopeChainOf(active),
        scopeIndex: null,
        outerScope: null,
        outerScopeIndex: null,
        matchIndex: null,
        selStart: null,
        selEnd: null,
        // The focus came from a pointer press when the last press
        // landed in this control: such a focus is left where the
        // rebuild leaves it, as before places were kept.
        pointer: !!(pointerTarget && (pointerTarget === active || active.contains(pointerTarget))),
      };
      if (identity.scopeChain.length > 0) {
        identity.scopeIndex = identity.scopeChain[0].index;
      }
      for (var c = 0; c < identity.scopeChain.length; c++) {
        if (!identity.scopeChain[c].insideRow) {
          identity.outerScope = {
            kind: identity.scopeChain[c].kind,
            value: identity.scopeChain[c].value,
          };
          identity.outerScopeIndex = identity.scopeChain[c].index;
          break;
        }
      }
      var row = rowOf(active);
      if (row) {
        identity.row = row.getAttribute('data-row');
        var part = identity.outerScope
          ? findScopeElement(identity.outerScope, identity.outerScopeIndex)
          : null;
        var rows = (part || root).querySelectorAll('[data-row]');
        for (var i = 0; i < rows.length; i++) {
          if (rows[i] === row) {
            identity.rowIndex = i;
            break;
          }
        }
      }
      // The place among the controls known alike, in document order.
      var all = root.querySelectorAll('*');
      var alike = 0;
      for (var m = 0; m < all.length; m++) {
        if (matches(all[m], identity)) {
          if (all[m] === active) {
            identity.matchIndex = alike;
            break;
          }
          alike += 1;
        }
      }
      if (
        typeof active.selectionStart === 'number' &&
        typeof active.selectionEnd === 'number'
      ) {
        identity.selStart = active.selectionStart;
        identity.selEnd = active.selectionEnd;
      }
      return { identity: identity, node: active };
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
        a.scopeIndex === b.scopeIndex &&
        sameScope(a.outerScope, b.outerScope) &&
        a.outerScopeIndex === b.outerScopeIndex &&
        a.matchIndex === b.matchIndex &&
        sameScope(a.scope, b.scope) &&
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
      return (
        (row ? row.getAttribute('data-row') : null) === identity.row &&
        sameScope(scopeOf(candidate), identity.scope)
      );
    }

    // The row with a data-row value inside container, or null.
    function findRowIn(container, value) {
      var rows = container.querySelectorAll('[data-row]');
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].getAttribute('data-row') === value) {
          return rows[i];
        }
      }
      return null;
    }

    function findRow(value) {
      return findRowIn(root, value);
    }

    // The rebuilt control an identity names, or null when it is
    // gone. It is looked for in every row whose data-row is that
    // of its row, wherever that row stands, or anywhere in the
    // root when it stood in no row; the nearest element with an
    // id or a data-testid is compared, not looked up first. Of
    // several controls known alike, the one at the same place
    // among them as before, in document order.
    function findControl(identity) {
      var all = root.querySelectorAll('*');
      var alike = [];
      for (var i = 0; i < all.length; i++) {
        if (matches(all[i], identity)) {
          alike.push(all[i]);
        }
      }
      if (
        typeof identity.matchIndex === 'number' &&
        identity.matchIndex >= 0 &&
        identity.matchIndex < alike.length
      ) {
        return alike[identity.matchIndex];
      }
      return alike.length > 0 ? alike[0] : null;
    }

    // Focus a node without scrolling, giving it a tabindex of -1
    // when it needs one — a rebuilt row or list without one is not
    // focusable, and the focus would land nowhere.
    function placeTarget(node) {
      if (!node || node.disabled === true) {
        return false;
      }
      if (node.hasAttribute && node.hasAttribute('data-row')) {
        node.setAttribute('tabindex', '-1');
      } else if (needsTabindex(node)) {
        node.setAttribute('tabindex', '-1');
      }
      node.focus({ preventScroll: true });
      return true;
    }

    // Focus a rebuilt node without scrolling. A row that takes the
    // focus gets its tabindex of -1 back with it. A text field
    // also gets its caret back when it still fits its value; a
    // number field gets the caret at the end of its number by
    // being emptied and given its own number again (the same
    // number alone moves no caret), and an empty number field is
    // left as it is.
    function placeFocus(node, identity) {
      placeTarget(node);
      if (node.type === 'number') {
        if (typeof node.value === 'string' && node.value !== '') {
          var number = node.value;
          node.value = '';
          node.value = number;
        }
      } else if (
        identity.selStart !== null &&
        identity.selEnd !== null &&
        node.setSelectionRange &&
        typeof node.value === 'string' &&
        identity.selStart >= 0 &&
        identity.selEnd >= identity.selStart &&
        identity.selStart <= node.value.length &&
        identity.selEnd <= node.value.length
      ) {
        try {
          node.setSelectionRange(identity.selStart, identity.selEnd);
        } catch (error) {
          // A field that refuses a caret keeps the focus.
        }
      }
    }

    // The element a pending passOn names, root itself included.
    function findPassOnTarget() {
      if (!pendingPassOn) {
        return null;
      }
      var found = null;
      try {
        found = root.querySelector(pendingPassOn);
      } catch (error) {
        found = null;
      }
      if (found) {
        return found;
      }
      try {
        if (root.matches(pendingPassOn)) {
          return root;
        }
      } catch (error) {
        // An unusable selector finds nothing.
      }
      return null;
    }

    function placePassOn() {
      var target = findPassOnTarget();
      if (target && target.disabled !== true && placeTarget(target)) {
        pendingPassOn = null;
        return true;
      }
      return false;
    }

    // The most recent of the last five controls that still stands
    // in part, or null.
    function findHistoryTarget(identity, part) {
      for (var i = 0; i < recent.length; i++) {
        if (sameIdentity(recent[i], identity)) {
          continue;
        }
        var candidate = findControl(recent[i]);
        if (
          candidate &&
          candidate.disabled !== true &&
          (candidate === part || part.contains(candidate))
        ) {
          return candidate;
        }
      }
      return null;
    }

    // The fallback for a control that is gone: its row when it
    // stood in one — the row itself when still drawn, the row now
    // in its place among the rows of the part around it, or its
    // last row — then the most recent previous control in that
    // part, then that part itself. Its part is its own: of
    // several parts of one name, the part at the same place among
    // them as before, and the row's place is counted among that
    // part's rows. A part that stood inside the control's row
    // goes with that row, so the row takes the focus while it is
    // still there; the part around the row is the part around it.
    // Landing on a row or a part, never on one of its controls,
    // keeps a second press of Enter from acting.
    function placeFallback(identity) {
      var chain = Array.isArray(identity.scopeChain) && identity.scopeChain.length > 0
        ? identity.scopeChain
        : identity.scope
          ? [identity.scope]
          : [];
      var part = root;
      if (identity.row !== null) {
        var container = null;
        if (identity.outerScope) {
          container = findScopeElement(identity.outerScope, identity.outerScopeIndex);
        }
        if (!container && !identity.outerScope) {
          container = root;
        }
        if (container) {
          part = container;
          var rows = container.querySelectorAll('[data-row]');
          var target = findRowIn(container, identity.row);
          if (!target && identity.rowIndex !== null && identity.rowIndex < rows.length) {
            target = rows[identity.rowIndex];
          }
          if (!target && rows.length > 0) {
            target = rows[rows.length - 1];
          }
          if (target) {
            return placeTarget(target);
          }
        } else {
          // The part around the row is gone with it: the part
          // that is still there, nearest first, may still hold
          // a previous control.
          for (var i = 0; i < chain.length; i++) {
            var found = findScopeElement(chain[i], chain[i].index);
            if (found) {
              part = found;
              break;
            }
          }
        }
      } else {
        for (var j = 0; j < chain.length; j++) {
          var nearest = findScopeElement(chain[j], chain[j].index);
          if (nearest) {
            part = nearest;
            break;
          }
        }
      }
      var previous = findHistoryTarget(identity, part);
      if (previous) {
        return placeTarget(previous);
      }
      return placeTarget(part);
    }

    var redraw = function (rebuild, listKey) {
      if (typeof rebuild !== 'function') {
        return;
      }
      var hidden = !isVisible(root);
      var preFocus = null;
      var focusNode = null;
      var preMap = {};
      if (!hidden) {
        var captured = captureFocus();
        if (captured) {
          preFocus = captured.identity;
          focusNode = captured.node;
          recordFocus(preFocus);
        }
        var preBoxes = findBoxes();
        for (var p = 0; p < preBoxes.length; p++) {
          preMap[preBoxes[p].key] = snapshotBox(preBoxes[p]);
        }
      }
      rebuild();
      if (hidden) {
        // A hidden screen reads 0 everywhere: capture nothing,
        // apply nothing, and spend no first redraw after a forget.
        // The boxes the rebuild made were never given their places,
        // so the next visible redraw restores the stored places
        // instead of trusting their 0s.
        var hiddenBoxes = findBoxes();
        for (var h = 0; h < hiddenBoxes.length; h++) {
          var storedHidden = boxState[hiddenBoxes[h].key];
          if (storedHidden) {
            storedHidden.applied = false;
            storedHidden.leftTop = 0;
            storedHidden.leftLeft = 0;
          }
        }
        return;
      }
      var staying = !!(focusNode && document.activeElement === focusNode);
      var isFresh = freshPending;
      if (isFresh) {
        freshPending = false;
        heldFocus = null;
        heldPointer = false;
        var freshBoxes = findBoxes();
        for (var f = 0; f < freshBoxes.length; f++) {
          freshBoxes[f].el.scrollTop = 0;
          freshBoxes[f].el.scrollLeft = 0;
          boxState[freshBoxes[f].key] = {
            top: 0,
            left: 0,
            dataList: freshBoxes[f].dataList,
            hasPlace: true,
            applied: true,
            leftTop: 0,
            leftLeft: 0,
          };
        }
        lastKey = listKey;
        hasAppliedKey = true;
        if (staying) {
          pendingPassOn = null;
          return;
        }
        if (hasSkel()) {
          if (preFocus) heldFocus = preFocus;
          return;
        }
        if (preFocus) {
          var freshNode = findControl(preFocus);
          if (freshNode && freshNode.disabled !== true) {
            placeFocus(freshNode, preFocus);
            pendingPassOn = null;
          } else if (freshNode) {
            if (!placePassOn()) heldFocus = preFocus;
          } else if (placePassOn()) {
            // A named element takes it.
          } else if (placeFallback(preFocus)) {
            pendingPassOn = null;
          } else {
            heldFocus = preFocus;
          }
        }
        return;
      }
      if (staying) {
        heldFocus = null;
        heldPointer = false;
        pendingPassOn = null;
        // Places still come back; only the focus is left alone.
        applyPlaces(preMap, listKey);
        return;
      }
      var skel = hasSkel();
      // The focus the rebuild owes: a held focus, unless the user
      // has moved the focus to another control in the meantime.
      var wanted = heldFocus;
      if (preFocus && (!wanted || !sameIdentity(preFocus, wanted))) {
        wanted = preFocus;
        // The user has moved on: the press that held the old focus
        // says nothing about the control that has the focus now.
        heldPointer = false;
      }
      if (skel) {
        // A placeholder shows: a control that is still drawn gets
        // its focus back, but a gone or disabled control waits for
        // the placeholder to clear, so it may come back.
        var skelNode = wanted ? findControl(wanted) : null;
        if (skelNode && skelNode.disabled !== true) {
          holdPlaces(preMap);
          placeFocus(skelNode, wanted);
          heldFocus = null;
          heldPointer = false;
          pendingPassOn = null;
          return;
        }
        holdPlaces(preMap);
        // A placeholder holds the focus for every origin.
        heldPointer = false;
        if (preFocus) heldFocus = preFocus;
        return;
      }
      var node = wanted ? findControl(wanted) : null;
      if (node && node.disabled === true) {
        // Disabled where it stands: a named element takes it, and
        // otherwise the focus waits for a redraw that has enabled
        // it, while the boxes keep their places meanwhile.
        var passTarget = findPassOnTarget();
        if (passTarget && passTarget.disabled !== true) {
          placePassOn();
          heldFocus = null;
          heldPointer = false;
          applyPlaces(preMap, listKey);
          return;
        }
        applyPlaces(preMap, listKey);
        heldFocus = wanted;
        // A button that a pointer pressed waits out its disabled
        // spell without being owed its focus back; a field's
        // focus, and a keyboard focus, are owed back.
        heldPointer = !!(wanted && wanted.pointer && wanted.tag === 'BUTTON');
        return;
      }
      applyPlaces(preMap, listKey);
      if (wanted) {
        if (node) {
          if (heldPointer) {
            pendingPassOn = null;
            heldFocus = null;
            heldPointer = false;
            return;
          }
          placeFocus(node, wanted);
          heldFocus = null;
          heldPointer = false;
          pendingPassOn = null;
        } else if (placePassOn()) {
          heldFocus = null;
          heldPointer = false;
        } else if (placeFallback(wanted)) {
          heldFocus = null;
          heldPointer = false;
          pendingPassOn = null;
        } else {
          heldFocus = wanted;
        }
        return;
      }
      // No focus is owed; a named element still takes the focus
      // when the screen gave one for this redraw.
      placePassOn();
    };

    // Store the desired places without applying them, for a
    // redraw whose boxes or focus have to wait.
    function holdPlaces(preMap) {
      var post = findBoxes();
      var postKeys = {};
      for (var p = 0; p < post.length; p++) {
        postKeys[post[p].key] = true;
      }
      for (var i = 0; i < post.length; i++) {
        var pre = preMap[post[i].key];
        if (!pre) continue;
        var stored = boxState[post[i].key];
        var desired = desiredFor(pre, stored);
        boxState[post[i].key] = {
          top: desired.top,
          left: desired.left,
          dataList: stored && stored.hasPlace ? stored.dataList : post[i].dataList,
          hasPlace: true,
          applied: false,
          leftTop: post[i].el.scrollTop,
          leftLeft: post[i].el.scrollLeft,
        };
      }
      // A box the rebuild has not drawn yet keeps the place it
      // held before the rebuild, so it comes back where it was.
      var key;
      for (key in preMap) {
        if (!Object.prototype.hasOwnProperty.call(preMap, key) || postKeys[key]) {
          continue;
        }
        var preOnly = preMap[key];
        var storedOnly = boxState[key];
        var desiredOnly = desiredFor(preOnly, storedOnly);
        boxState[key] = {
          top: desiredOnly.top,
          left: desiredOnly.left,
          dataList: storedOnly && storedOnly.hasPlace ? storedOnly.dataList : preOnly.dataList,
          hasPlace: true,
          applied: false,
          leftTop: storedOnly && typeof storedOnly.leftTop === 'number' ? storedOnly.leftTop : preOnly.top,
          leftLeft: storedOnly && typeof storedOnly.leftLeft === 'number' ? storedOnly.leftLeft : preOnly.left,
        };
      }
    }

    // Put each box back at its place, resetting a first-selector
    // box when the listKey changed and any box when its data-list
    // changed, and standing as near a place that the new box has
    // no room for as it has room for. A box that was not drawn
    // before the rebuild keeps its stored place when it returns,
    // under the same resets, and a box the rebuild leaves out
    // keeps the place it had before the rebuild. Updates lastKey
    // only when no place had to wait.
    function applyPlaces(preMap, key) {
      var post = findBoxes();
      var anyHeld = false;
      for (var i = 0; i < post.length; i++) {
        var box = post[i];
        var pre = preMap[box.key];
        var stored = boxState[box.key];
        if (!pre) {
          if (stored && stored.hasPlace) {
            var dataChanged =
              box.dataList !== stored.dataList;
            var keyChanged =
              box.selectorIndex === 0 && hasAppliedKey && key !== lastKey;
            if (dataChanged || keyChanged) {
              box.el.scrollTop = 0;
              box.el.scrollLeft = 0;
              boxState[box.key] = { top: 0, left: 0, dataList: box.dataList, hasPlace: true, applied: true, leftTop: 0, leftLeft: 0 };
              continue;
            }
            if (!hasRoom(box.el, stored.top, stored.left)) {
              anyHeld = true;
              var clampedBack = clampToRoom(box.el, stored.top, stored.left);
              box.el.scrollTop = clampedBack.top;
              box.el.scrollLeft = clampedBack.left;
              boxState[box.key] = {
                top: stored.top,
                left: stored.left,
                dataList: stored.dataList,
                hasPlace: true,
                applied: false,
                leftTop: clampedBack.top,
                leftLeft: clampedBack.left,
              };
              continue;
            }
            box.el.scrollTop = stored.top;
            box.el.scrollLeft = stored.left;
            boxState[box.key] = {
              top: stored.top,
              left: stored.left,
              dataList: box.dataList,
              hasPlace: true,
              applied: true,
              leftTop: stored.top,
              leftLeft: stored.left,
            };
            continue;
          }
          boxState[box.key] = {
            top: box.el.scrollTop,
            left: box.el.scrollLeft,
            dataList: box.dataList,
            hasPlace: true,
            applied: true,
            leftTop: box.el.scrollTop,
            leftLeft: box.el.scrollLeft,
          };
          continue;
        }
        var dataChanged = !!(stored && stored.hasPlace && box.dataList !== stored.dataList);
        var keyChanged =
          box.selectorIndex === 0 && hasAppliedKey && key !== lastKey;
        if (dataChanged || keyChanged) {
          box.el.scrollTop = 0;
          box.el.scrollLeft = 0;
          boxState[box.key] = { top: 0, left: 0, dataList: box.dataList, hasPlace: true, applied: true, leftTop: 0, leftLeft: 0 };
          continue;
        }
        var desired = desiredFor(pre, stored);
        if (!hasRoom(box.el, desired.top, desired.left)) {
          anyHeld = true;
          var clamped = clampToRoom(box.el, desired.top, desired.left);
          box.el.scrollTop = clamped.top;
          box.el.scrollLeft = clamped.left;
          boxState[box.key] = {
            top: desired.top,
            left: desired.left,
            dataList: stored && stored.hasPlace ? stored.dataList : box.dataList,
            hasPlace: true,
            applied: false,
            leftTop: clamped.top,
            leftLeft: clamped.left,
          };
          continue;
        }
        box.el.scrollTop = desired.top;
        box.el.scrollLeft = desired.left;
        boxState[box.key] = {
          top: desired.top,
          left: desired.left,
          dataList: box.dataList,
          hasPlace: true,
          applied: true,
          leftTop: desired.top,
          leftLeft: desired.left,
        };
      }
      // A box the rebuild has not drawn yet keeps the place it
      // had before the rebuild, so it comes back where it was.
      var postKeys = {};
      for (var q = 0; q < post.length; q++) {
        postKeys[post[q].key] = true;
      }
      var absentKey;
      for (absentKey in preMap) {
        if (!Object.prototype.hasOwnProperty.call(preMap, absentKey) || postKeys[absentKey]) {
          continue;
        }
        var preOnly = preMap[absentKey];
        var storedOnly = boxState[absentKey];
        var desiredOnly = desiredFor(preOnly, storedOnly);
        boxState[absentKey] = {
          top: desiredOnly.top,
          left: desiredOnly.left,
          dataList: storedOnly && storedOnly.hasPlace ? storedOnly.dataList : preOnly.dataList,
          hasPlace: true,
          applied: false,
          leftTop: storedOnly && typeof storedOnly.leftTop === 'number' ? storedOnly.leftTop : preOnly.top,
          leftLeft: storedOnly && typeof storedOnly.leftLeft === 'number' ? storedOnly.leftLeft : preOnly.left,
        };
      }
      if (!anyHeld) {
        lastKey = key;
        hasAppliedKey = true;
      }
    };

    redraw.passOn = function (selector) {
      if (typeof selector === 'string' && selector !== '') {
        pendingPassOn = selector;
      }
    };

    return redraw;
  };
})(window);
