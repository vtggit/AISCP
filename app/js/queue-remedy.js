// AIERP planner screen — the Work queue's remedy panel
// (#/queue, app/js/queue.js): the detail pane's remedy sections,
// sections in a module of its own, loaded right before the view. It
// registers itself on window.QueuePanels under its name, "remedy",
// as an object with seven functions: attach(host), which binds the
// host's selectedRow, kind and actionButtonLabel to module variables
// of the same names, so the sections' code reads the names it did in
// the view; render(), which answers the sections' markup for the
// selected row; load(item, site), clear() and reset(), which do
// nothing — the sections have no read, no state and no control of
// their own; and click(button) and input(target), which answer false
// — the sections press or change no control. The view attaches the
// registered panels at boot with one host object — the view's
// selectedRow, kind and actionButtonLabel — and places this panel's
// section through panelHtml('remedy'), right after the figure tiles
// and right before the Decision block, where it handled the sections.
//
// The view's header, where it named the sections, quoted:
//
// The "Proposed remedy" section of the detail pane (issue #1315):
// for a selected Stockout risk row whose data carries a `remedy` key,
// right after the figure tiles and right before the Decision block
// — built from the row's own data, no request. The proposal line
// starts with
// the label of the matching action button: "Expedite: order
// <order_nbr> line <line_nbr> from <supplier>, <units> units expected
// <expected_on>." for an expedite with a line, "Expedite: order
// <order_nbr> from <supplier>, <units> units expected
// <expected_on>." for an expedite whose order_type is exactly
// "purchase" (without a line), "Expedite: approve
// order <order_nbr> from <supplier> in the ERP, <units> units." for
// an expedite whose order_nbr is present but whose line_nbr is null
// or missing — the order is released, there is no line to expedite —
// "Transfer: <units> units from site <from_site>." or "Raise order:
// <units> units from <supplier>, order by <order_by>.": <supplier>
// the supplier_name, else the supplier_code (the " from <supplier>"
// part left out when both are missing), <units> whole units with
// thousands separators the way the queue writes units elsewhere; an
// expedite whose order_nbr is missing or an empty string keeps the
// open-line reading, its order an em dash; the reason line shows the
// remedy's reason.
// A remedy that is null, not an object, or of any other kind shows
// the section with the single line "No remedy proposed."; a row
// without the key (an older server) shows no section, and the
// Reorder points and Excess tabs never show one. Every value from
// the API is HTML-escaped and a missing code or date reads as an em
// dash. The section presses or changes no action button — the
// decision is unchanged.
//
// The "Proposed action" section of the detail pane (issue #1335):
// for a selected Excess and dead stock row whose data carries a
// `remedy` key, right after the figure tiles and right before the
// Decision block — built from the row's own data, no request. The
// proposal line reads the label of the matching action button,
// followed by a
// full stop: "Stop replenishing.", "Reduce." or "Dispose."; the
// reason line shows the remedy's reason. A remedy that is null, not
// an object, or of a kind other than the three excess actions shows
// the section with the single line "No action proposed."; a row
// without the key (an older server) shows no section, and the
// Reorder points and Stockout risk tabs never show one (the
// stockout "Proposed remedy" section is exactly as today). Every
// value from the API is HTML-escaped. The section reuses the
// stockout section's classes (q-remedy and friends), so
// app/css/queue.css needs no change, and it presses or changes no
// action button — the decision is unchanged.
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var unitCount = window.Shared.wholeNumber;

  // The host's selectedRow, kind and actionButtonLabel, bound by
  // attach to the names the sections' code reads.
  var selectedRow;
  var kind;
  var actionButtonLabel;

  // A remedy's text value, or an em dash when it is missing — null,
  // undefined or the empty string, the file's
  // empty-string-as-missing convention: a missing code or date reads
  // as an em dash, the way the queue writes every other missing
  // figure.
  function remedyValue(value) {
    if (value == null || value === '') {
      return '\u2014';
    }
    return String(value);
  }

  // The remedy's supplier reading: the supplier_name when it is a
  // non-empty string, else the supplier_code; null when both are
  // missing — the " from <supplier>" part of the line is left out
  // then.
  function remedySupplier(remedy) {
    var name = remedy.supplier_name;
    if (typeof name === 'string' && name !== '') {
      return name;
    }
    var code = remedy.supplier_code;
    if (typeof code === 'string' && code !== '') {
      return code;
    }
    return null;
  }

  // The expedite of a released order: its order_nbr is present —
  // anything but null, undefined and the empty string, which reads
  // as missing — and its line_nbr is null or missing, so the line
  // reads as approving the order in the ERP.
  function remedyReleasedOrder(remedy) {
    var order = remedy.order_nbr;
    if (order == null || order === '') {
      return false;
    }
    return remedy.line_nbr == null;
  }

  // The proposal line's text (issue #1315): it starts with the label
  // of the matching action button — "Expedite: order <order_nbr> line
  // <line_nbr> from <supplier>, <units> units expected
  // <expected_on>.", "Expedite: order <order_nbr> from
  // <supplier>, <units> units expected <expected_on>." for an
  // expedite whose order_type is exactly "purchase", checked before
  // the released-order reading, without a line, "Expedite: approve
  // order <order_nbr> from
  // <supplier> in the ERP, <units> units." for an expedite whose
  // order_nbr is present but whose line_nbr is null or missing (the
  // order is released; there is no line to name), "Transfer: <units>
  // units from site <from_site>." or "Raise order: <units> units from
  // <supplier>, order by <order_by>.". <supplier> is the
  // supplier_name, else the supplier_code (the " from <supplier>"
  // part left out when both are missing); <units> is whole units with
  // thousands separators, the way the queue writes units elsewhere.
  // An expedite whose order_nbr is missing or an empty string keeps
  // the open-line reading, its order an em dash. null for a remedy of
  // any other kind — the section then shows "No remedy proposed.".
  function remedyProposalText(remedy) {
    var label = actionButtonLabel(remedy.kind);
    if (label === '') {
      return null;
    }
    var supplier = remedySupplier(remedy);
    var fromSupplier = supplier === null ? '' : ' from ' + supplier;
    if (remedy.kind === 'expedite') {
      if (remedy.order_type === 'purchase') {
        return (
          label +
          ': order ' +
          remedyValue(remedy.order_nbr) +
          fromSupplier +
          ', ' +
          unitCount(remedy.units) +
          ' units expected ' +
          remedyValue(remedy.expected_on) +
          '.'
        );
      }
      if (remedyReleasedOrder(remedy)) {
        return (
          label +
          ': approve order ' +
          remedyValue(remedy.order_nbr) +
          fromSupplier +
          ' in the ERP, ' +
          unitCount(remedy.units) +
          ' units.'
        );
      }
      return (
        label +
        ': order ' +
        remedyValue(remedy.order_nbr) +
        ' line ' +
        remedyValue(remedy.line_nbr) +
        fromSupplier +
        ', ' +
        unitCount(remedy.units) +
        ' units expected ' +
        remedyValue(remedy.expected_on) +
        '.'
      );
    }
    if (remedy.kind === 'transfer') {
      return (
        label +
        ': ' +
        unitCount(remedy.units) +
        ' units from site ' +
        remedyValue(remedy.from_site) +
        '.'
      );
    }
    return (
      label +
      ': ' +
      unitCount(remedy.units) +
      ' units' +
      fromSupplier +
      ', order by ' +
      remedyValue(remedy.order_by) +
      '.'
    );
  }

  // The "Proposed remedy" section of the detail pane (issue #1315):
  // for a selected Stockout risk row whose data carries a `remedy`
  // key, right after the figure tiles and right before the Decision
  // block.
  // The heading reads "Proposed remedy" (the section's aria-label for
  // assistive technology); the proposal line and the remedy's reason
  // follow, every value from the API HTML-escaped. A `remedy` that is
  // null, not an object, or of any other kind shows the section with
  // the single line "No remedy proposed." and no proposal or reason
  // line; a row without the key (an older server) shows no section,
  // and the Reorder points and Excess tabs never show one. Built from
  // the row's own data — the queue makes no request for it — and the
  // section presses or changes no action button.
  function remedyHtml(row) {
    if (
      kind() !== 'stockout' ||
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row)
    ) {
      return '';
    }
    if (!Object.prototype.hasOwnProperty.call(row, 'remedy')) {
      return '';
    }
    var remedy = row.remedy;
    var proposal =
      remedy && typeof remedy === 'object' && !Array.isArray(remedy)
        ? remedyProposalText(remedy)
        : null;
    var body =
      proposal === null
        ? '<p class="q-remedy-none" data-testid="queue-remedy-none">' +
          'No remedy proposed.' +
          '</p>'
        : '<p class="q-remedy-proposal" data-testid="queue-remedy-proposal">' +
          esc(proposal) +
          '</p>' +
          '<p class="q-remedy-reason" data-testid="queue-remedy-reason">' +
          esc(remedyValue(remedy.reason)) +
          '</p>';
    return (
      '<section class="q-remedy" aria-label="Proposed remedy" ' +
      'data-testid="queue-remedy">' +
      '<h3>Proposed remedy</h3>' +
      body +
      '</section>'
    );
  }

  // The excess "Proposed action" section's proposal line (issue
  // #1335): the label of the matching action button — "Stop
  // replenishing", "Reduce" or "Dispose" — followed by a full stop.
  // null for a remedy of any other kind — the section then shows
  // "No action proposed.".
  function excessRemedyProposalText(remedy) {
    var label = actionButtonLabel(remedy.kind);
    if (label === '') {
      return null;
    }
    return label + '.';
  }

  // The "Proposed action" section of the detail pane (issue #1335):
  // for a selected Excess and dead stock row whose data carries a
  // `remedy` key, right after the figure tiles and right before the
  // Decision block. The heading reads "Proposed action" (the
  // section's aria-label for assistive technology); the proposal
  // line reads the label of the matching action button, followed by
  // a full stop — "Stop replenishing.", "Reduce." or "Dispose." —
  // and the remedy's reason follows, every value from the API
  // HTML-escaped. A `remedy` that is null, not an object, or of a
  // kind other than the three excess actions shows the section with
  // the single line "No action proposed." and no proposal or reason
  // line; a row without the key (an older server) shows no section,
  // and the Reorder points and Stockout risk tabs never show one.
  // It reuses the stockout "Proposed remedy" section's classes
  // (q-remedy and friends), so app/css/queue.css needs no change.
  // Built from the row's own data — the queue makes no request for
  // it — and the section presses or changes no action button.
  function excessRemedyHtml(row) {
    if (
      kind() !== 'excess' ||
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row)
    ) {
      return '';
    }
    if (!Object.prototype.hasOwnProperty.call(row, 'remedy')) {
      return '';
    }
    var remedy = row.remedy;
    var proposal =
      remedy && typeof remedy === 'object' && !Array.isArray(remedy)
        ? excessRemedyProposalText(remedy)
        : null;
    var body =
      proposal === null
        ? '<p class="q-remedy-none" data-testid="queue-excess-remedy-none">' +
          'No action proposed.' +
          '</p>'
        : '<p class="q-remedy-proposal" data-testid="queue-excess-remedy-proposal">' +
          esc(proposal) +
          '</p>' +
          '<p class="q-remedy-reason" data-testid="queue-excess-remedy-reason">' +
          esc(remedyValue(remedy.reason)) +
          '</p>';
    return (
      '<section class="q-remedy" aria-label="Proposed action" ' +
      'data-testid="queue-excess-remedy">' +
      '<h3>Proposed action</h3>' +
      body +
      '</section>'
    );
  }

  // The sections' markup for the selected row: the stockout
  // "Proposed remedy" section plus the excess "Proposed action"
  // section — each answers an empty string for the other kinds, and
  // a null selected row answers an empty string.
  function renderSection() {
    var row = selectedRow();
    return remedyHtml(row) + excessRemedyHtml(row);
  }

  // The sections have no read, no state and no control of their own:
  // load, clear and reset do nothing, and click and input answer
  // false.
  function load() {}
  function clear() {}
  function reset() {}
  function click() {
    return false;
  }
  function input() {
    return false;
  }

  // The host the view's attachPanels hands over: the view's
  // selectedRow, kind and actionButtonLabel, bound to the names
  // above, so the sections' code reads the names it did in the view.
  function attach(host) {
    selectedRow = host.selectedRow;
    kind = host.kind;
    actionButtonLabel = host.actionButtonLabel;
  }

  // The view lists its panels by name and looks this one up as
  // "remedy". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.QueuePanels = global.QueuePanels || {};
  if (!global.QueuePanels.remedy) {
    global.QueuePanels.remedy = {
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
