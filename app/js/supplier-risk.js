// AIERP planner screen — the supplier-risk rating shared by the
// three scripts that read it: the Order plan's risk panel
// (app/js/orders-risk.js), the Expedite view (app/js/expedite.js)
// and the Suppliers view's risk section (app/js/suppliers-risk.js).
// Each binds this module off window.SupplierRisk; index.html loads
// this script right after js/shared.js and before every view
// script, so the module exists before any of them reads it.
//
// The module's four members:
//
//   path: the risk read's path, GET /api/supplier-risk.
//
//   answerValid: the answer's check — a well-formed risk answer is
//   an object (never an array or a bare value) with a suppliers
//   array; anything else is a failed read.
//
//   signs: the entry's true signs in display order, each with its
//   wording — "Late deliveries" when the entry's late sign is the
//   boolean true, "Variable lead times" when its variable sign is,
//   and "Only supplier of <N> item(s)" (the word item singular
//   when N is 1) when its sole-source sign is, N the entry's
//   sole-source count as a whole number (0 when it carries no
//   usable figure); an empty list with no sign.
//
//   badge: the badge of one supplier code in a risk answer. It
//   finds the supplier's entry as the first one whose
//   supplier_code, compared as text, equals the code, skipping a
//   malformed entry (falsy or not an object) and one without a
//   supplier_code. It is null when the answer is not a well-formed
//   one, the code is null or undefined, no entry matches, or the
//   first matching entry's rating is neither "high" nor "medium" —
//   otherwise it is { text, cls, title }: "High risk" with
//   is-high, "Medium risk" with is-medium, the title the entry's
//   signs joined by a comma and a space.
(function (global) {
  'use strict';

  var RISK_PATH = '/api/supplier-risk';

  var isNumber = window.Shared.isFiniteNumber;

  // A well-formed risk answer: an object (never an array or a bare
  // value) with a suppliers array. Anything else is a failed read —
  // the blocks keep rendering, without badges.
  function riskAnswerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suppliers)
    );
  }

  // The entry's sole-source count as a whole number: the answer
  // carries it as a number or a numeric string; 0 when it carries no
  // usable figure.
  function riskSoleSourceItems(entry) {
    var items = entry.sole_source_items;
    if (typeof items === 'string') {
      items = items === '' ? NaN : Number(items);
    }
    if (!isNumber(items)) {
      return 0;
    }
    return Math.round(items);
  }

  // The entry's true signs in display order — the late sign, the
  // variable sign and the sole-source sign with its count (the word
  // item singular when the count is 1); an empty list with no sign.
  function riskSigns(entry) {
    var signs = [];
    if (entry.late === true) {
      signs.push('Late deliveries');
    }
    if (entry.variable === true) {
      signs.push('Variable lead times');
    }
    if (entry.sole_source === true) {
      var items = riskSoleSourceItems(entry);
      signs.push('Only supplier of ' + items + (items === 1 ? ' item' : ' items'));
    }
    return signs;
  }

  // The entry of one supplier code in a risk answer: the first
  // entry whose supplier_code, compared as text, equals the code —
  // a malformed entry (falsy or not an object) and one without a
  // supplier_code are skipped — and null when the answer is not a
  // well-formed one, the code is null or undefined, or no entry
  // matches.
  function riskEntry(answer, code) {
    if (!riskAnswerValid(answer) || code === null || code === undefined) {
      return null;
    }
    var suppliers = answer.suppliers;
    for (var i = 0; i < suppliers.length; i++) {
      var entry = suppliers[i];
      if (!entry || typeof entry !== 'object') {
        continue; // a malformed entry never breaks the readers
      }
      var entryCode = entry.supplier_code;
      if (entryCode === null || entryCode === undefined) {
        continue;
      }
      if (String(entryCode) === String(code)) {
        return entry;
      }
    }
    return null;
  }

  // The badge of one supplier code in a risk answer: null when the
  // entry is null or its rating is neither "high" (is-high,
  // "High risk") nor "medium" (is-medium, "Medium risk") —
  // otherwise { text, cls, title }, the title the entry's signs
  // joined by a comma and a space.
  function riskBadge(answer, code) {
    var entry = riskEntry(answer, code);
    if (!entry || (entry.risk !== 'high' && entry.risk !== 'medium')) {
      return null;
    }
    var title = riskSigns(entry).join(', ');
    if (entry.risk === 'high') {
      return { text: 'High risk', cls: 'is-high', title: title };
    }
    return { text: 'Medium risk', cls: 'is-medium', title: title };
  }

  // A second load of the script leaves the first object in place:
  // the existing object is left untouched, so a duplicate load
  // never replaces the members the readers bound and never raises a
  // page error.
  if (!global.SupplierRisk) {
    global.SupplierRisk = {
      path: RISK_PATH,
      answerValid: riskAnswerValid,
      signs: riskSigns,
      badge: riskBadge,
    };
  }
})(window);
