// AIERP planner screen — the Order plan view (#/orders).
//
// #/orders shows the supply plan — GET /api/supply-plan?horizon_days=<n>
// through app/js/api.js: what to order, from whom and by when, fitted
// to each supplier's ordering terms. It is fetched only while the view
// is active — on view activation, on the Refresh button
// ([data-testid="orders-refresh"]) and when the horizon select
// ([data-testid="orders-horizon"], "7 days" (the default), "14 days"
// or "30 days") changes. A request-sequence guard renders only the
// newest answer, and a skeleton shows while a fetch is out.
//
// The summary ([data-testid="orders-summary"]) reads "<line_count>
// lines (a count of exactly 1 reads "1 line") · <total_value as
// whole dollars> across <n> suppliers", where
// n counts the groups with a non-null supplier_code. One block per
// supplier group ([data-testid="orders-supplier"]), in the answer's
// order: a heading with the supplier's name (the supplier_code when
// the name is null) and its vendor_code, "<line_count> lines (a
// count of exactly 1 reads "1 line") · <total_value>", and the
// lines' table ([data-testid="orders-lines"])
// with the columns Item and Site, Due ("Now" when due_in_days is 0,
// else "in <n> days"), Order by, Arrives, Quantity (the fitted
// quantity, a note per adjustment — "raised to minimum", "rounded to
// lot", "capped at maximum" — and "short of need" on a line whose
// short_of_need is true, which also carries data-short="true"), Value
// (whole dollars, an em dash when null) and Why (the line's
// quantity in plain words — what set it, each fitting step that
// changed it and the result, each with its number, built from the
// line's arithmetic and terms by Shared.quantityExplanation; the
// arithmetic itself when that cannot be built — and, after it, the
// line's supplier reason when the plan carries one, see below). The
// group without supplier terms (null
// supplier_code) is headed "No supplier terms" and comes last, as
// the answer orders it.
//
// With no lines the screen reads "Nothing to order in the next <n>
// days."; a failed fetch shows the "Couldn't load the order plan"
// line Shared.loadErrorText writes, with the read's own message when
// there is one, without a page error. Every API value is inserted as
// text, never as markup. Sign-out resets the view to its first-load
// state.
//
// The release control (admin only): the admin role is the shared
// Auth identity's, read without the screen's own request — the shell
// gates [data-admin-only] elements from the sign-in's
// /api/auth/me answer (the same roles check the Work queue and Push
// to ERP run), and the screen keeps a zero-size [data-admin-only]
// probe in its first-load render until the sign-in's role lands on
// it; an identity that is not resolved before the release control
// renders fails closed (no control at all). For a resolved admin,
// each supplier block whose group source_system is "acumatica"
// gains a "Release to Acumatica" button
// ([data-testid="orders-release"]); a block whose source_system is
// "odoo" shows instead a note
// ([data-testid="orders-release-note"]) reading "Odoo lines are
// released through Odoo draft purchase orders."; the null-supplier
// block shows neither, and a non-admin sees neither either. A
// block whose supplier_code is blank shows no control at all:
// its Release button could not name the supplier, and a button
// that could not send would be dead.
//
// Release preview: the button POSTs /api/supply-plan/release
// through app/js/api.js with {"horizon_days": <the screen's
// horizon>, "supplier_codes": [<that block's supplier_code>]}
// (the block's ticked top-ups as "top_ups", the chosen top-ups'
// note) and no confirm; the preview's request body is kept with the
// block's release state, and the answer's panel
// ([data-testid="orders-release-panel"]) lists each returned
// group's site, its line count and its total (whole dollars), each
// unreleasable line's item and reason, and the "Confirm release"
// ([data-testid="orders-release-confirm"]) and "Cancel"
// ([data-testid="orders-release-cancel"]) buttons. With no groups
// it reads "Nothing to release for this supplier." and has no
// Confirm. Confirm sends the preview's own body with "confirm":
// true added — whatever has been ticked, unticked or chosen since
// the preview, nothing else in the body changes — and the panel
// then shows each group's outcome
// ([data-testid="orders-release-outcome"]): "created" reads "Draft
// PO <order_nbr> created on hold", "exists" "Already released as
// <order_nbr>", "error" "Failed: <error>". Both buttons are
// disabled while a request is out, so a double click sends one
// request; Cancel closes the panel and sends nothing. Ticking or
// unticking one of the block's top-ups closes the block's release
// the same way — the panel goes, no request is sent — whether the
// panel is open or the preview's request is still out, in which
// case the preview's answer is dropped when it lands and the admin
// previews again; choosing another horizon does it for every block,
// and a tick in one block leaves the other blocks' panels open. A
// confirm in flight holds the block still: from the click on its
// Confirm button until the confirm answers, the horizon select,
// the Refresh button and every top-up checkbox of that block are
// disabled, and their change and click handlers do nothing — a
// preview in flight disables none of them (the block's busy flag
// covers the preview, so the confirm carries its own marker), the
// other blocks' top-up checkboxes stay live and a tick in one
// never touches the block that is confirming, and when the confirm
// answers the block shows its outcome or error exactly as before,
// and the controls are enabled again. A
// 403 shows
// "Only an admin can release orders.", a 409 or 503 the server's
// detail, any other failure "The release could not be completed." —
// each in [data-testid="orders-release-error"], and none changes
// the plan view, which is never refetched by the release. The
// per-supplier panel state lives in module state
// (state.release[supplier_code]) and survives a full re-render.
//
// The transfer suggestions section, the plan rows' transfer marks
// and the transfer release control are the view's transfers panel:
// a module of its own, app/js/orders-transfers.js (loaded right
// before this view), registered on window.OrdersPanels under the
// name "transfers"; that module's header describes them.
//
// Panels: a panel is a section of this screen in a module of its
// own. It registers itself on window.OrdersPanels under its name, as
// an object with the four functions the view attaches: attach(host),
// which binds the host's names to the panel's own; render(), which
// returns the section's HTML; reset(), which clears the panel's
// fields on the view's state; and click(target), which answers true
// when the event was the section's, false otherwise. The panel may
// also carry lineMarks(), which answers the plan rows' marks — null
// when there are none, else a function that takes a plan line and
// answers the row's note element, or the empty string for a line no
// suggestion receives at — load(), the panel's own read beside the
// plan's, groupBadge(group), the badge of one supplier block's head,
// groupSection(group), the panel's section of one supplier block —
// the top-ups panel's, the block's suggested top-ups —
// planSettled(answer, moved), the panel's settling of a plan read —
// the malformed answer and the failed read settle as null with no
// move, the valid answer with its moved flag — and
// addReleaseFields(supplierCode, body), the panel's fields of the
// release body. The view lists its panels by name — PANEL_NAMES,
// today ['risk', 'transfers', 'topups'] — and at boot, once it has
// found #orders-root and before it adds its listeners, attaches each
// registered panel in that order with one host object: the view's
// state (the panel's fields live there), render, hasSupplier,
// wholeDollars, linesWord, EM_DASH, MIDDLE_DOT and ROLE_ADMIN, and —
// for the top-ups panel — dollarsCents, pairText, dateText, groupsOf,
// answerValid, groupMinimum, groupShortfall, blockConfirming,
// closeRelease and rootEl — a name with no registered panel, or a
// panel without the four functions, is left out, and the rest of the
// screen works without it. The view keeps the attached transfers
// panel as transfersPanel when it also has lineMarks, null otherwise
// — it looks the panel up by its name, never by its place among the
// panels that registered. load() calls loadPanels(), which calls
// load() on each attached panel that has one, in the panel order,
// where the risk read used to go, and settlePanels(answer, moved),
// which calls planSettled(answer, moved) on each attached panel that
// has one, in the panel order, where the top-ups read used to go;
// panelBadgesHtml(group) joins groupBadge(group) over each attached
// panel that has one, in the panel order, and groupHtml puts it in
// the block's head, after the vendor code, where the risk badge used
// to sit; panelSectionsHtml(group) joins groupSection(group) over
// each attached panel that has one, in the panel order, and
// groupHtml puts it right after the lines' table, where the top-ups
// section used to sit; panelReleaseFields(supplierCode, body) calls
// addReleaseFields(supplierCode, body) on each attached panel that
// has one, in the panel order, and releaseBody calls it where it
// added the block's ticked top-ups. shellHtml adds panelsHtml() —
// each attached panel's render(), in order — where the transfer
// suggestions section used to sit, under the same condition (a
// landed plan answer, no load error); groupsHtml takes its marks
// from transfersPanel.lineMarks(), or null when transfersPanel is
// null; lineHtml asks the marks for the row's note — marks(line),
// the empty string when the marks are null — and the row carries
// data-transfer="true" when the note is not empty, which quantityHtml
// appends as it is in the Quantity cell. reset() calls resetPanels(),
// each attached panel's reset(), in order, right before its render(),
// and the root's click handler gives the target to each attached
// panel's click(target), in order, where it handled the section's
// four buttons, stopping when one answers true.
//
// The "Download CSV" button (issue #876): in the bar, next to
// Refresh ([data-testid="orders-download"]), shown only while a
// plan answer with at least one line is loaded — hidden on the
// first-load skeleton, on the empty note, on the load error and
// while a refresh is out the door — and enabled for every
// signed-in user, admin or not. A click builds the file from the
// loaded plan answer (no request of any kind) and saves it through
// a Blob and an object URL as
// "order-plan-<as_of>-<horizon_days>d.csv". The header row is
// "Supplier,Vendor code,Supplier code,Item,Site,Due in days,Order
// by,Arrives,Quantity,Unit cost,Value,Short of need,Why"; one row
// per plan line, in the screen's order, the group without supplier
// terms last. The supplier is the group's name, else its supplier
// code, else "No supplier terms"; "Short of need" reads "yes" or
// "no"; a null number is an empty cell and "Why" is the line's
// arithmetic (an empty cell when null). Fields are
// comma-separated and rows end with CRLF; a field containing a
// comma, a double quote, a CR or an LF is wrapped in double quotes
// with inner double quotes doubled; a text field starting with
// "=", "+", "-", "@", a tab or a CR gets a leading single quote so
// a spreadsheet never runs it as a formula; numbers are plain
// numbers without thousands separators.
//
// In the supplier blocks, the Due column reads "in 1 day" for a
// due of 1 day (it read "in 1 days"); "Now" for 0 and "in <n>
// days" otherwise.
//
// The supplier risk badge is the view's risk panel: a module of its
// own, app/js/orders-risk.js (loaded right before this view),
// registered on window.OrdersPanels under the name "risk"; that
// module's header describes it.
//
// The supplier reason (issue #1077): a plan line whose
// supplier_reason is a non-empty string shows it in its Why cell
// (.op-cell-why), after the arithmetic text — one element
// ([data-testid="orders-line-supplier-reason"], class
// op-supplier-reason) holding the reason, escaped. A line whose
// supplier_reason is missing, null, empty or not a string shows no
// such element, and its Why cell reads exactly the arithmetic, as
// before. Every other cell, the supplier blocks, the risk badges,
// the release flow and its requests are unchanged, and the screen
// sends no new request — no new POST, PUT or DELETE.
//
// The buffer source badge (issue #1542): a plan line whose
// source is exactly the string "buffer" shows, in its Item
// and Site cell (.op-cell-pair), right after the item and
// site text, one element ([data-testid="orders-line-source"],
// class op-line-source) reading "Buffer" with the title
// "Planned from its DDMRP buffer's order signal". A line
// whose source is anything else — "reorder_point",
// missing, null or another value — shows no such element,
// and its cell reads exactly as before. Every other cell,
// the Why text, the supplier blocks, the CSV download, the
// release flow and the screen's requests are unchanged, and
// the screen sends no new request.
//
// The supplier minimum line and the short badge (issue #1167): a
// supplier block whose group carries a `minimum` that is a usable
// number (a number or a numeric string) shows, right after its
// totals line, a line ([data-testid="orders-supplier-minimum"],
// class op-supplier-minimum) reading "Supplier minimum
// <minimum>", dollars and cents with thousands separators; a group
// without a usable minimum — and the block without supplier terms —
// shows no line and renders exactly as before. When the group's
// `shortfall` is a usable number above 0, the block's head
// (.op-supplier-head) also shows, after the risk badge, a span
// ([data-testid="orders-supplier-short"], class op-supplier-short)
// reading "Below minimum by <shortfall>", dollars and cents; a
// shortfall of 0, a missing or unusable shortfall, and the block
// without supplier terms show no badge. Every value is inserted as
// text.
//
// The suggested top-ups and the chosen top-ups are the view's
// top-ups panel: a module of its own, app/js/orders-topups.js
// (loaded right before this view), registered on
// window.OrdersPanels under the name "topups"; that module's
// header describes them.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/supply-plan';
  var ROOT_ID = 'orders-root';
  var VIEW_ID = 'view-orders';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  var MIDDLE_DOT = '\u00b7';
  var RELEASE_PATH = '/api/supply-plan/release';

  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the order plan';
  var NO_TERMS_HEADING = 'No supplier terms';
  var SHORT_NOTE = 'short of need';
  var RELEASE_BUTTON_LABEL = 'Release to Acumatica';
  var RELEASE_403 = 'Only an admin can release orders.';
  var RELEASE_FAILED = 'The release could not be completed.';
  var NOTHING_TO_RELEASE = 'Nothing to release for this supplier.';
  var ODOO_NOTE = 'Odoo lines are released through Odoo draft purchase orders.';

  // The names of the view's panels, in the order they render: the
  // view looks each up on window.OrdersPanels at boot and leaves out
  // a name with no registered panel.
  var PANEL_NAMES = ['risk', 'transfers', 'topups'];

  var DOWNLOAD_LABEL = 'Download CSV';
  var CSV_HEADER =
    'Supplier,Vendor code,Supplier code,Item,Site,Due in days,Order by,Arrives,Quantity,Unit cost,Value,Short of need,Why';

  // The shared Auth identity's role, as resolved by the shell's
  // sign-in: only a positive /api/auth/me answer with "admin" in the
  // user's roles enables the release control; anything else — and an
  // identity not resolved yet — fails closed.
  var ROLE_UNRESOLVED = 'unresolved';
  var ROLE_ADMIN = 'admin';
  var ROLE_OTHER = 'other';

  // The outcome tokens the release answer carries, and the outcome
  // line each one renders.
  var OUTCOME_CLASS = {
    created: 'op-release-outcome--created',
    exists: 'op-release-outcome--exists',
    error: 'op-release-outcome--error',
  };

  // The adjustment tokens the fitting step can raise, and the note each
  // one renders. An unknown token renders no note.
  var ADJUSTMENT_NOTES = {
    raised_to_minimum: 'raised to minimum',
    rounded_to_lot: 'rounded to lot',
    capped_at_maximum: 'capped at maximum',
  };

  // The horizons the select offers, in display order; 7 days is the
  // default and matches the server's own default.
  var HORIZONS = [
    { days: 7, label: '7 days' },
    { days: 14, label: '14 days' },
    { days: 30, label: '30 days' },
  ];
  var DEFAULT_HORIZON_DAYS = 7;

  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the body, then its table regions
  // The attached transfers panel, when it also carries lineMarks (the
  // plan rows' marks): null otherwise.
  var transfersPanel = null;

  var state = {
    data: null, // the newest successful answer
    loading: false, // a fetch is out
    error: null, // the newest failed load: { status, message }
    horizonDays: DEFAULT_HORIZON_DAYS,
    role: ROLE_UNRESOLVED, // the shared Auth identity's role
    // supplier_code -> that block's release control state; the table is
    // null-prototype, so a reserved supplier_code ("__proto__",
    // "constructor") is a key of the table, never a read of (or a
    // write onto) the table's own prototype
    release: Object.create(null),
  };

  // The request-sequence guard: only the newest fetch's answer renders.
  var seq = 0;
  // The release generation: a reset (sign-out) invalidates a release
  // answer still out the door, so it can neither render into the
  // fresh session's state nor flip its buttons.
  var releaseGen = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  // A usable finite number, or NaN: a numeric string ("3", "0") counts
  // as its number; null, blank or non-numeric values never do.
  var asNumber = window.Shared.asNumber;

  // Whole dollars with separators (18720.4 -> "$18,720"); an em dash
  // when the server carries no usable figure.
  var wholeDollars = window.Shared.parsedMoneyLabel;

  // The plain-words explanation of a line's quantity, or null
  // when the line's arithmetic is not the plan's own form; the
  // Why cell and the CSV fall back to the arithmetic itself.
  var quantityExplanation = window.Shared.quantityExplanation;

  // The Why text of one plan line: its plain-words quantity
  // explanation when one can be built from the line, else its
  // arithmetic as carried.
  function whyText(line) {
    var explanation =
      typeof quantityExplanation === 'function' ? quantityExplanation(line) : null;
    return typeof explanation === 'string' && explanation !== ''
      ? explanation
      : line.arithmetic;
  }

  // Whole units (12 -> "12"); an em dash without a usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // Dollars and cents with separators (2500 -> "$2,500.00"); an
  // em dash when the server carries no usable figure.
  function dollarsCents(value) {
    var number = asNumber(value);
    if (isNaN(number)) {
      return EM_DASH;
    }
    return (
      '$' +
      number.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    );
  }

  // The word for a plan line count: a count of exactly 1 reads
  // "line", every other count reads "lines". Numeric strings coerce
  // to their number first (asNumber), and a count without a usable
  // figure keeps the plural.
  function linesWord(count) {
    return asNumber(count) === 1 ? 'line' : 'lines';
  }

  var nonEmptyString = window.Shared.nonEmptyString;

  // "item / site", keeping whatever the line carries; an em dash when
  // it carries nothing at all.
  function pairText(itemCode, siteCode) {
    var item = nonEmptyString(itemCode);
    var site = nonEmptyString(siteCode);
    if (item && site) {
      return item + ' / ' + site;
    }
    return item || site || EM_DASH;
  }

  // The Due cell: "Now" at 0, "in 1 day" at 1, else "in <n> days".
  // The days are Math.round(asNumber(...)), so a numeric string
  // ("3") carries the same meaning as its number.
  function dueText(dueInDays) {
    var days = Math.round(asNumber(dueInDays));
    if (isNaN(days)) {
      return EM_DASH;
    }
    if (days === 0) {
      return 'Now';
    }
    if (days === 1) {
      return 'in 1 day';
    }
    return 'in ' + days + ' days';
  }

  function dateText(value) {
    return nonEmptyString(value) || EM_DASH;
  }

  function groupsOf(data) {
    return data && Array.isArray(data.suppliers) ? data.suppliers : [];
  }

  function groupLines(group) {
    return group && Array.isArray(group.lines) ? group.lines : [];
  }

  // The groups the summary counts: a supplier_code the answer carries
  // — anything but a null. An empty string is a carried code: it
  // counts, and it is not the no-terms group; only a null code marks
  // the group without supplier terms.
  function hasSupplier(group) {
    return group.supplier_code !== null && group.supplier_code !== undefined;
  }

  // A well-formed answer: an object (never an array or a bare value)
  // with a suppliers array. Anything else is a failed load.
  function answerValid(payload) {
    return (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Array.isArray(payload.suppliers)
    );
  }

  /* ------------------------------ loading ------------------------------ */

  function load() {
    seq += 1;
    var mySeq = seq;
    state.loading = true;
    state.error = null;
    render();
    global.Api.get(LIST_PATH + '?horizon_days=' + encodeURIComponent(state.horizonDays)).then(
      function (payload) {
        if (mySeq !== seq) {
          return; // a newer fetch is out: this answer is stale
        }
        state.loading = false;
        if (!answerValid(payload)) {
          state.error = {
            status: 0,
            message: global.Shared.loadErrorText(LOAD_WHAT, null),
          };
          settlePanels(null, false); // a failed plan read carries no top-ups
        } else {
          // A new plan answer — one the screen does not already
          // hold — may have moved the suggestions: the chosen
          // top-ups, keyed to the held answer's rows, clear with
          // it. An answer the screen already holds (a view
          // re-activation's re-read) moves nothing.
          var planMoved = JSON.stringify(payload) !== JSON.stringify(state.data);
          state.data = payload;
          settlePanels(payload, planMoved); // the panels settle it, their own guards
        }
        render();
      },
      function (error) {
        if (mySeq !== seq) {
          return;
        }
        state.loading = false;
        state.error = {
          status: error && typeof error.status === 'number' ? error.status : 0,
          message: global.Shared.loadErrorText(LOAD_WHAT, error),
        };
        settlePanels(null, false); // a failed plan read carries no top-ups
        render();
      }
    );
    loadPanels(); // each attached panel's own read, beside the plan read
  }

  /* ------------------------- supplier minimums ------------------------- */

  // The group's usable minimum, or NaN: a number or a numeric
  // string; null, blank or non-numeric values never do.
  function groupMinimum(group) {
    return asNumber(group.minimum);
  }

  // The group's usable shortfall, or NaN: the same reading as the
  // minimum — a number or a numeric string.
  function groupShortfall(group) {
    return asNumber(group.shortfall);
  }

  // The minimum line of one supplier block: right after the
  // totals' line, "Supplier minimum <minimum in dollars and
  // cents>", only when the group carries a usable minimum —
  // otherwise nothing, and the block reads exactly as before. The
  // block without supplier terms never carries the line.
  function supplierMinimumLineHtml(group) {
    if (!hasSupplier(group)) {
      return '';
    }
    var minimum = groupMinimum(group);
    if (isNaN(minimum)) {
      return '';
    }
    return (
      '<p class="op-supplier-minimum" data-testid="orders-supplier-minimum">' +
      'Supplier minimum ' +
      esc(dollarsCents(minimum)) +
      '</p>'
    );
  }

  // The short badge of one supplier block: in the block's head,
  // after the risk badge, "Below minimum by <shortfall in dollars
  // and cents>" when the group's shortfall is a usable number above
  // 0 — a shortfall of 0, a missing or unusable shortfall, and the
  // block without supplier terms all show no badge, exactly as
  // before.
  function supplierShortBadgeHtml(group) {
    if (!hasSupplier(group)) {
      return '';
    }
    var shortfall = groupShortfall(group);
    if (isNaN(shortfall) || shortfall <= 0) {
      return '';
    }
    return (
      '<span class="op-supplier-short" data-testid="orders-supplier-short">' +
      'Below minimum by ' +
      esc(dollarsCents(shortfall)) +
      '</span>'
    );
  }


  /* ------------------------------ panels ------------------------------ */

  // The registered panel of one name: the object window.OrdersPanels
  // carries under that name when it has the four functions the view
  // attaches — attach, render, reset and click — and null otherwise.
  function panelNamed(name) {
    var registry = window.OrdersPanels;
    var panel = registry && registry[name];
    if (
      !panel ||
      typeof panel.attach !== 'function' ||
      typeof panel.render !== 'function' ||
      typeof panel.reset !== 'function' ||
      typeof panel.click !== 'function'
    ) {
      return null;
    }
    return panel;
  }

  // The screen's panels, by name in the view's panel order: a name
  // with no registered panel, or a panel without the four functions
  // the view attaches, is left out, and the rest of the screen works
  // without it.
  function panels() {
    var found = [];
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = panelNamed(PANEL_NAMES[i]);
      if (panel) {
        found.push(panel);
      }
    }
    return found;
  }

  // At boot, once the root is found and before the view's listeners:
  // attach each registered panel in the panel order with one host
  // object — the view's state (the panel's fields live there),
  // render, hasSupplier, wholeDollars, linesWord, EM_DASH,
  // MIDDLE_DOT and ROLE_ADMIN, and — for the top-ups panel —
  // dollarsCents, pairText, dateText, groupsOf, answerValid,
  // groupMinimum, groupShortfall, blockConfirming, closeRelease and
  // the root element itself — and keep the attached transfers panel,
  // looked up by its name, as transfersPanel when it also carries
  // lineMarks.
  function attachPanels() {
    transfersPanel = null;
    var host = {
      state: state,
      render: render,
      hasSupplier: hasSupplier,
      wholeDollars: wholeDollars,
      linesWord: linesWord,
      EM_DASH: EM_DASH,
      MIDDLE_DOT: MIDDLE_DOT,
      ROLE_ADMIN: ROLE_ADMIN,
      dollarsCents: dollarsCents,
      pairText: pairText,
      dateText: dateText,
      groupsOf: groupsOf,
      answerValid: answerValid,
      groupMinimum: groupMinimum,
      groupShortfall: groupShortfall,
      blockConfirming: blockConfirming,
      closeRelease: closeRelease,
      rootEl: rootEl,
    };
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].attach(host);
    }
    var transfers = panelNamed('transfers');
    if (transfers && typeof transfers.lineMarks === 'function') {
      transfersPanel = transfers;
    }
  }

  // Each attached panel's section, in the panel order: below the
  // last supplier block, where the transfer suggestions section used
  // to sit.
  function panelsHtml() {
    var found = panels();
    var html = '';
    for (var i = 0; i < found.length; i++) {
      html += found[i].render();
    }
    return html;
  }

  // Each attached panel's reset, in the panel order: sign-out — the
  // panel clears its own fields on the view's state.
  function resetPanels() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      found[i].reset();
    }
  }

  // Each attached panel's load, in the panel order, on each panel
  // that has one: the panels' own reads beside the plan's, each
  // under its own guard.
  function loadPanels() {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].load === 'function') {
        found[i].load();
      }
    }
  }

  // Each attached panel's badge for one supplier group, in the panel
  // order, over each panel that has groupBadge: the joined badges,
  // the empty string while no panel badges the group.
  function panelBadgesHtml(group) {
    var found = panels();
    var html = '';
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].groupBadge === 'function') {
        html += found[i].groupBadge(group);
      }
    }
    return html;
  }

  // Each attached panel's section for one supplier group, in the
  // panel order, over each panel that has groupSection: the joined
  // sections, the empty string while no panel sections the group —
  // the top-ups panel's, the block's suggested top-ups.
  function panelSectionsHtml(group) {
    var found = panels();
    var html = '';
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].groupSection === 'function') {
        html += found[i].groupSection(group);
      }
    }
    return html;
  }

  // Each attached panel's settling of a plan read's answer, in the
  // panel order, on each panel that has planSettled: the malformed
  // answer and the failed read settle as null with no move, the
  // valid answer with its moved flag — the top-ups read, its own
  // guard, settles through its panel.
  function settlePanels(answer, moved) {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].planSettled === 'function') {
        found[i].planSettled(answer, moved);
      }
    }
  }

  // Each attached panel's fields of the release body, in the panel
  // order, on each panel that has addReleaseFields: the top-ups
  // panel adds the block's ticked top-ups, where the view used to
  // add them itself.
  function panelReleaseFields(supplierCode, body) {
    var found = panels();
    for (var i = 0; i < found.length; i++) {
      if (typeof found[i].addReleaseFields === 'function') {
        found[i].addReleaseFields(supplierCode, body);
      }
    }
  }

  /* ------------------------------ release ------------------------------ */

  // The per-supplier release control state (AC: module state, keyed by
  // supplier_code, surviving a full re-render of #orders-root).
  //   answered — a preview or confirm answer has landed (the panel's
  //              group listing is the answer's, not a guess)
  //   busy     — a preview or confirm request is out (buttons disabled)
  //   confirming — the confirm's request is out: the block's own
  //              marker (busy covers the preview too) — while it is
  //              set the horizon select, the Refresh button and the
  //              block's top-up checkboxes are disabled, and their
  //              change and click handlers do nothing
  //   body     — the preview's request body, kept with the state so
  //              the confirm sends it back with only "confirm": true
  //   confirmed — a confirm answer has landed (the outcome lines show)
  //   error    — the newest failed request's message, or null
  function freshRelease() {
    return {
      answered: false,
      busy: false,
      confirming: false,
      body: null,
      confirmed: false,
      groups: [],
      unreleasable: [],
      error: null,
    };
  }

  // The panel is up once it has something to show: an answered preview
  // (even an empty one) or a failed request's error.
  function releasePanelOpen(rel) {
    return !!rel && (rel.answered || !!rel.error);
  }

  // The block's own confirm marker: the confirm's request is out
  // the door. A preview in flight sets no marker — it disables
  // none of the horizon select, the Refresh button or the block's
  // top-up checkboxes.
  function blockConfirming(supplierCode) {
    var rel = state.release[supplierCode];
    return !!(rel && rel.confirming);
  }

  // Any block's confirm out the door: the horizon select and the
  // Refresh button hold still while one is, whatever block it is.
  function anyConfirming() {
    for (var code in state.release) {
      if (Object.prototype.hasOwnProperty.call(state.release, code)) {
        var rel = state.release[code];
        if (rel && rel.confirming) {
          return true;
        }
      }
    }
    return false;
  }

  function groupValue(group) {
    return group && typeof group === 'object' ? group.value : null;
  }

  function groupLinesOf(group) {
    return group && Array.isArray(group.lines) ? group.lines.length : 0;
  }

  function groupSite(group) {
    var site = nonEmptyString(group && group.site_code);
    return site || EM_DASH;
  }

  // The outcome line of a confirmed group; an em dash for an outcome
  // the answer does not name.
  function outcomeText(group) {
    var outcome = group && typeof group.outcome === 'string' ? group.outcome : null;
    var orderNbr = nonEmptyString(group && group.order_nbr) || EM_DASH;
    if (outcome === 'created') {
      return 'Draft PO ' + orderNbr + ' created on hold';
    }
    if (outcome === 'exists') {
      return 'Already released as ' + orderNbr;
    }
    if (outcome === 'error') {
      return 'Failed: ' + (nonEmptyString(group.error) || EM_DASH);
    }
    return EM_DASH;
  }

  function outcomeClass(group) {
    var outcome = group && typeof group.outcome === 'string' ? group.outcome : null;
    return Object.prototype.hasOwnProperty.call(OUTCOME_CLASS, outcome)
      ? OUTCOME_CLASS[outcome]
      : '';
  }

  // The error of a failed release request: a 403 is the admin gate, a
  // 409 or 503 carries the server's own detail, everything else the
  // generic message.
  function releaseErrorMessage(error) {
    var status = error && typeof error.status === 'number' ? error.status : 0;
    if (status === 403) {
      return RELEASE_403;
    }
    if (status === 409 || status === 503) {
      var detail = error && typeof error.message === 'string' ? error.message : '';
      return detail !== '' ? detail : RELEASE_FAILED;
    }
    return RELEASE_FAILED;
  }

  // The preview body: the screen's horizon and that block's supplier
  // code, then whatever the attached panels add to it — the top-ups
  // panel adds the block's ticked top-ups, in the table's order, as
  // "top_ups", absent with no row ticked, so the body stays
  // byte-for-byte what it was. Kept with the block's release state
  // when the preview sends it, the confirm's body is that body with
  // only "confirm": true added.
  function releaseBody(supplierCode) {
    var body = {
      horizon_days: state.horizonDays,
      supplier_codes: [supplierCode],
    };
    panelReleaseFields(supplierCode, body);
    return body;
  }

  // The confirm body: the preview's own body, kept with the block's
  // release state, with only "confirm": true added — whatever has
  // been ticked, unticked or chosen since the preview, nothing else
  // in the body changes. A state without a preview body (no Confirm
  // renders without one) falls back to the fields the release always
  // sends, with the flag.
  function confirmBodyOf(supplierCode, rel) {
    var body = null;
    var held = rel && rel.body && typeof rel.body === 'object' ? rel.body : null;
    if (held && !Array.isArray(held)) {
      body = {};
      for (var key in held) {
        if (Object.prototype.hasOwnProperty.call(held, key)) {
          body[key] = held[key];
        }
      }
    }
    if (!body) {
      body = {
        horizon_days: state.horizonDays,
        supplier_codes: [supplierCode],
      };
    }
    body.confirm = true;
    return body;
  }

  // One release request, the body built by the caller: the preview
  // passes its own body (kept with the state), the confirm the
  // preview's body with "confirm": true added. The state's identity
  // guard drops an answer that lands after a reset or after the
  // block's release was closed (a moved tick or a horizon change).
  function sendRelease(supplierCode, body, confirm) {
    var rel = state.release[supplierCode];
    var myGen = releaseGen;
    global.Api.request(RELEASE_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(
      function (data) {
        if (myGen !== releaseGen || state.release[supplierCode] !== rel) {
          return; // a reset or a closed release: this answer belongs to a past state
        }
        rel.busy = false;
        rel.confirming = false;
        rel.answered = true;
        if (confirm) {
          rel.confirmed = true;
        }
        rel.groups = data && Array.isArray(data.groups) ? data.groups : [];
        rel.unreleasable =
          data && Array.isArray(data.unreleasable) ? data.unreleasable : [];
        render();
      },
      function (error) {
        if (myGen !== releaseGen || state.release[supplierCode] !== rel) {
          return; // a reset or a closed release: this answer belongs to a past state
        }
        rel.busy = false;
        rel.confirming = false;
        rel.error = releaseErrorMessage(error);
        render();
      }
    );
  }

  // The preview: one POST without confirm, its body kept with the
  // block's release state for the confirm; the panel opens on the
  // answer (or on the failure's error).
  function startPreview(supplierCode) {
    if (state.role !== ROLE_ADMIN || !supplierCode) {
      return; // fail closed, and nothing to release for
    }
    var rel = state.release[supplierCode] || (state.release[supplierCode] = freshRelease());
    if (rel.busy) {
      return; // a request is already out: one request per click pair
    }
    rel.busy = true;
    rel.error = null;
    rel.confirmed = false;
    rel.body = releaseBody(supplierCode); // the preview's body, kept with the state
    render();
    sendRelease(supplierCode, rel.body, false);
  }

  // The confirm: the preview's own body, kept with the state, with
  // only "confirm": true added — the screen's choosing since the
  // preview never changes the body.
  function doConfirm(supplierCode) {
    if (state.role !== ROLE_ADMIN || !supplierCode) {
      return;
    }
    var rel = state.release[supplierCode];
    if (!rel || rel.busy || rel.groups.length === 0) {
      return;
    }
    rel.busy = true;
    rel.confirming = true; // the confirm's own marker: the block holds still
    rel.error = null;
    render();
    sendRelease(supplierCode, confirmBodyOf(supplierCode, rel), true);
  }

  // Cancel closes the panel and sends nothing; it is a no-op while a
  // request is out (its button is disabled then).
  function cancelRelease(supplierCode) {
    if (!supplierCode) {
      return;
    }
    var rel = state.release[supplierCode];
    if (!rel || rel.busy) {
      return;
    }
    delete state.release[supplierCode];
    render();
  }

  // The block's release, closed by a moved choosing: a tick of (or
  // untick of) one of the block's top-ups clears the block's release
  // state the way "Cancel" closes it — the panel goes, no request is
  // sent — and it also applies while a preview request is still out
  // the door, in which case the deleted state is what makes the
  // request's own guard drop the preview's answer when it lands; the
  // admin previews again. A tick in one block leaves the other
  // blocks' release state, and their open panels, untouched.
  function closeRelease(supplierCode) {
    if (!supplierCode) {
      return;
    }
    delete state.release[supplierCode];
  }

  // The block's supplier code, from the release control's own marker:
  // the value the server carried, read back as a string.
  function releaseCodeOf(element) {
    var wrap = element && element.closest ? element.closest('[data-supplier-code]') : null;
    return wrap ? wrap.getAttribute('data-supplier-code') : null;
  }

  /* ------------------------------ rendering ---------------------------- */

  function render() {
    if (!rootEl) {
      return;
    }
    if (!redraw) {
      return;
    }
    redraw(function () {
      rootEl.innerHTML = shellHtml();
    });
  }

  // The answer has no lines: its own line_count is 0 (a numeric "0"
  // included). The number of groups never decides this — a group list
  // whose lines are all empty still means nothing to order.
  function answerHasNoLines(data) {
    return asNumber(data && data.line_count) === 0;
  }

  // The shell gates [data-admin-only] elements from the sign-in's
  // /api/auth/me answer. This zero-size probe sits in the render until
  // the sign-in's role lands on it: the shell leaves it hidden for a
  // non-admin and un-hides it for an admin — the screen's only read of
  // the shared identity, no request of its own.
  function roleProbeHtml() {
    if (state.role !== ROLE_UNRESOLVED) {
      return '';
    }
    return '<span class="op-role-probe" data-admin-only hidden aria-hidden="true"></span>';
  }

  function shellHtml() {
    var probe = roleProbeHtml();
    // First load (no answer, no failure yet) and every in-flight
    // fetch of it: the skeleton.
    if (!state.data && !state.error) {
      return '<div class="op">' + probe + skeletonHtml() + '</div>';
    }
    var noLines = answerHasNoLines(state.data);
    var html = '<div class="op">' + probe + barHtml();
    if (state.data && !state.loading && !state.error && !noLines) {
      html += summaryHtml();
    }
    var body;
    if (state.loading) {
      body = skeletonHtml();
    } else if (state.error) {
      body = errorHtml();
    } else if (noLines) {
      body = emptyHtml();
    } else {
      body = groupsHtml();
    }
    // The panels live below the last supplier block (below the empty
    // note when the plan carries no lines): their state is module
    // state, so they survive the plan's re-renders untouched. They
    // never render while the plan itself has failed.
    if (state.data && !state.error) {
      body += panelsHtml();
    }
    html += '<div class="op-body">' + body + '</div></div>';
    return html;
  }

  function barHtml() {
    var options = HORIZONS.map(function (horizon) {
      return (
        '<option value="' + horizon.days + '"' +
        (state.horizonDays === horizon.days ? ' selected' : '') + '>' +
        esc(horizon.label) +
        '</option>'
      );
    }).join('');
    // The Download CSV button shows only while a plan answer with
    // at least one line is loaded: off on the first-load skeleton
    // (no bar then), the empty note, the load error and while a
    // refresh is out the door. Every signed-in user sees it, admin
    // or not — the file is built from the loaded answer, so there
    // is nothing to gate.
    var showDownload =
      state.data && !state.loading && !state.error && !answerHasNoLines(state.data);
    return (
      '<div class="op-bar">' +
      '<label class="op-horizon-label" for="orders-horizon">Horizon</label>' +
      '<select class="op-horizon" id="orders-horizon" data-testid="orders-horizon"' +
      (state.loading || anyConfirming() ? ' disabled' : '') + '>' +
      options +
      '</select>' +
      '<button type="button" class="btn btn-secondary op-refresh"' +
      ' data-testid="orders-refresh"' +
      (state.loading || anyConfirming() ? ' disabled' : '') +
      '>Refresh</button>' +
      (showDownload
        ? '<button type="button" class="btn btn-secondary op-download"' +
          ' data-testid="orders-download"' +
          '>' + esc(DOWNLOAD_LABEL) + '</button>'
        : '') +
      '</div>'
    );
  }

  function summaryHtml() {
    var suppliers = groupsOf(state.data);
    var withSupplier = 0;
    for (var i = 0; i < suppliers.length; i++) {
      if (suppliers[i] && typeof suppliers[i] === 'object' && hasSupplier(suppliers[i])) {
        withSupplier += 1;
      }
    }
    var text =
      wholeNumber(state.data.line_count) +
      ' ' +
      linesWord(state.data.line_count) +
      ' ' +
      MIDDLE_DOT +
      ' ' +
      wholeDollars(state.data.total_value) +
      ' across ' +
      withSupplier +
      ' suppliers';
    return (
      '<p class="op-summary" data-testid="orders-summary">' +
      esc(text) +
      '</p>'
    );
  }

  function skeletonHtml() {
    return (
      '<div class="op-skel-wrap" data-testid="orders-skeleton" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel op-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml() {
    return (
      '<div class="op-error" role="alert" data-testid="orders-error">' +
      '<p class="op-error-msg" data-testid="orders-error-msg">' +
        esc(state.error.message) +
      '</p>' +
      '<button type="button" class="btn btn-secondary" data-testid="orders-retry">Retry</button>' +
      '</div>'
    );
  }

  function emptyHtml() {
    return (
      '<p class="op-empty" data-testid="orders-empty">' +
      esc('Nothing to order in the next ' + state.horizonDays + ' days.') +
      '</p>'
    );
  }

  // The release control of one supplier block: nothing for a
  // non-admin or an unresolved identity (fail closed), nothing for the
  // group without supplier terms, the note for "odoo", the button (and
  // the open panel) for "acumatica" — and no control at all for a
  // group whose supplier_code is blank: a Release button without a
  // code could not send, so it renders none.
  function releaseControlHtml(group) {
    if (state.role !== ROLE_ADMIN || !hasSupplier(group)) {
      return '';
    }
    var source = nonEmptyString(group.source_system);
    var code = nonEmptyString(group.supplier_code);
    if (source === 'odoo') {
      return (
        '<p class="op-release-note" data-testid="orders-release-note">' +
        esc(ODOO_NOTE) +
        '</p>'
      );
    }
    if (source !== 'acumatica' || code === null) {
      return '';
    }
    var rel = state.release[code];
    var html =
      '<div class="op-release" data-supplier-code="' + esc(code) + '">' +
      '<button type="button" class="btn btn-primary op-release-btn"' +
      ' data-testid="orders-release"' +
      (rel && rel.busy ? ' disabled' : '') +
      '>' + esc(RELEASE_BUTTON_LABEL) + '</button>' +
      (releasePanelOpen(rel) ? releasePanelHtml(code, rel) : '') +
      '</div>';
    return html;
  }

  // The preview/confirm panel of one supplier, from module state only:
  // the group listing (site, line count, total), the outcome lines of
  // a confirmed release, the unreleasable lines' item and reason, the
  // newest error, and the buttons — disabled while a request is out.
  function releasePanelHtml(code, rel) {
    var html =
      '<div class="op-release-panel" data-testid="orders-release-panel">';
    if (rel.groups.length > 0) {
      html += '<ul class="op-release-groups">';
      for (var i = 0; i < rel.groups.length; i++) {
        var group = rel.groups[i];
        if (!group || typeof group !== 'object') {
          continue; // a malformed group never breaks the panel
        }
        html +=
          '<li class="op-release-group">' +
          '<span class="op-release-group-site">' + esc(groupSite(group)) + '</span>' +
          '<span class="op-release-group-lines">' +
          esc(
            wholeNumber(groupLinesOf(group)) +
            ' ' +
            linesWord(groupLinesOf(group))
          ) +
          '</span>' +
          '<span class="op-release-group-value">' +
          esc(wholeDollars(groupValue(group))) +
          '</span>';
        if (rel.confirmed) {
          html +=
            '<span class="op-release-outcome ' + outcomeClass(group) + '"' +
            ' data-testid="orders-release-outcome">' +
            esc(outcomeText(group)) +
            '</span>';
        }
        html += '</li>';
      }
      html += '</ul>';
    } else if (rel.answered) {
      html +=
        '<p class="op-release-none" data-testid="orders-release-none">' +
        esc(NOTHING_TO_RELEASE) +
        '</p>';
    }
    if (rel.unreleasable.length > 0) {
      html +=
        '<ul class="op-release-unreleasable" data-testid="orders-release-unreleasable">';
      for (var j = 0; j < rel.unreleasable.length; j++) {
        var item = rel.unreleasable[j];
        if (!item || typeof item !== 'object') {
          continue;
        }
        html +=
          '<li class="op-release-unreleasable-item">' +
          esc(nonEmptyString(item.item_code) || EM_DASH) +
          ' ' + EM_DASH + ' ' +
          esc(nonEmptyString(item.reason) || EM_DASH) +
          '</li>';
      }
      html += '</ul>';
    }
    html += '<div class="op-release-actions">';
    if (rel.groups.length > 0) {
      html +=
        '<button type="button" class="btn btn-primary op-release-confirm"' +
        ' data-testid="orders-release-confirm"' +
        (rel.busy ? ' disabled' : '') +
        '>Confirm release</button>';
    }
    html +=
      '<button type="button" class="btn btn-secondary op-release-cancel"' +
      ' data-testid="orders-release-cancel"' +
      (rel.busy ? ' disabled' : '') +
      '>Cancel</button>' +
      '</div>';
    if (rel.error) {
      html +=
        '<p class="op-release-error" role="alert" data-testid="orders-release-error">' +
        esc(rel.error) +
        '</p>';
    }
    html += '</div>';
    return html;
  }

  function groupsHtml() {
    // The marks the rows carry from a landed transfers answer,
    // derived once per render from module state — no new
    // transfers request.
    var marks = transfersPanel ? transfersPanel.lineMarks() : null;
    var groups = groupsOf(state.data);
    var blocks = [];
    for (var i = 0; i < groups.length; i++) {
      var group = groups[i];
      if (!group || typeof group !== 'object') {
        continue; // a malformed group never breaks the screen
      }
      blocks.push(groupHtml(group, marks));
    }
    return blocks.join('');
  }

  // One block per supplier group, in the answer's order: the heading
  // (the name, the supplier_code when the name is null, "No supplier
  // terms" for the group without supplier terms), the group's totals
  // and the lines' table.
  function groupHtml(group, marks) {
    var heading;
    if (!hasSupplier(group)) {
      heading = NO_TERMS_HEADING;
    } else {
      heading =
        nonEmptyString(group.name) ||
        nonEmptyString(group.supplier_code) ||
        EM_DASH;
    }
    var vendor = nonEmptyString(group.vendor_code);
    var source = nonEmptyString(group.source_system) || '';
    var codeText =
      group.supplier_code === null || group.supplier_code === undefined
        ? ''
        : String(group.supplier_code);
    return (
      '<section class="op-supplier" data-row="' +
      esc(encodeURIComponent(source) + '/' + encodeURIComponent(codeText)) +
      '" data-testid="orders-supplier">' +
      '<header class="op-supplier-head">' +
      '<h2 class="op-supplier-title">' + esc(heading) + '</h2>' +
      (vendor ? '<span class="op-supplier-vendor">' + esc(vendor) + '</span>' : '') +
      panelBadgesHtml(group) +
      supplierShortBadgeHtml(group) +
      '</header>' +
      '<p class="op-supplier-totals" data-testid="orders-supplier-totals">' +
      esc(
        wholeNumber(group.line_count) +
        ' ' +
        linesWord(group.line_count) +
        ' ' +
        MIDDLE_DOT +
        ' ' +
        wholeDollars(group.total_value)
      ) +
      '</p>' +
      supplierMinimumLineHtml(group) +
      releaseControlHtml(group) +
      groupTableHtml(group, marks) +
      panelSectionsHtml(group) +
      '</section>'
    );
  }

  function groupTableHtml(group, marks) {
    var lines = groupLines(group);
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || typeof line !== 'object') {
        continue; // a malformed line never breaks the table
      }
      rows.push(lineHtml(line, marks));
    }
    return (
      '<div class="op-lines-region">' +
      '<table class="op-table" data-testid="orders-lines">' +
      '<thead><tr>' +
      '<th scope="col">Item and Site</th>' +
      '<th scope="col">Due</th>' +
      '<th scope="col">Order by</th>' +
      '<th scope="col">Arrives</th>' +
      '<th scope="col" class="op-th-num">Quantity</th>' +
      '<th scope="col" class="op-th-num">Value</th>' +
      '<th scope="col">Why</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  function lineHtml(line, marks) {
    var short = line.short_of_need === true;
    var transfer = marks ? marks(line) : '';
    return (
      '<tr class="op-row"' +
      (short ? ' data-short="true"' : '') +
      (transfer ? ' data-transfer="true"' : '') +
      '>' +
      '<td class="op-cell-pair">' +
      esc(pairText(line.item_code, line.site_code)) +
      bufferSourceHtml(line) +
      '</td>' +
      '<td class="op-cell-due">' + esc(dueText(line.due_in_days)) + '</td>' +
      '<td class="op-cell-date">' + esc(dateText(line.order_by)) + '</td>' +
      '<td class="op-cell-date">' + esc(dateText(line.arrives_on)) + '</td>' +
      '<td class="op-cell-qty">' + quantityHtml(line, transfer) + '</td>' +
      '<td class="op-cell-money">' + esc(wholeDollars(line.value)) + '</td>' +
      '<td class="op-cell-why">' + esc(whyText(line)) + supplierReasonHtml(line) + '</td>' +
      '</tr>'
    );
  }

  // The supplier reason in the Why cell (issue #1077): one element
  // after the arithmetic text when the line's supplier_reason is a
  // non-empty string (holding it, escaped) — a missing, null, empty
  // or non-string reason leaves the cell exactly as before.
  function supplierReasonHtml(line) {
    var reason = line.supplier_reason;
    if (typeof reason !== 'string' || reason === '') {
      return '';
    }
    return (
      '<span class="op-supplier-reason" data-testid="orders-line-supplier-reason">' +
      esc(reason) +
      '</span>'
    );
  }

  // The buffer source badge in the Item and Site cell
  // (issue #1542): one element right after the item and
  // site text when the line's source is exactly the string
  // "buffer" — the line the plan drew from its DDMRP
  // buffer's order signal. Any other source ("reorder_point",
  // missing, null or another value) leaves the cell exactly
  // as before.
  function bufferSourceHtml(line) {
    if (line.source !== 'buffer') {
      return '';
    }
    return (
      '<span class="op-line-source" data-testid="orders-line-source"' +
      ' title="Planned from its DDMRP buffer\'s order signal">Buffer</span>'
    );
  }

  // The Quantity cell: the fitted quantity, then a note per adjustment
  // ("raised to minimum", "rounded to lot", "capped at maximum") and
  // "short of need" on a short line, and the transfer note when a
  // landed transfers answer receives at the line's item-site.
  function quantityHtml(line, transfer) {
    var notes = [];
    var adjustments = Array.isArray(line.adjustments) ? line.adjustments : [];
    for (var i = 0; i < adjustments.length; i++) {
      var token = adjustments[i];
      var label =
        Object.prototype.hasOwnProperty.call(ADJUSTMENT_NOTES, token)
          ? ADJUSTMENT_NOTES[token]
          : null;
      if (label) {
        notes.push('<span class="op-note">' + esc(label) + '</span>');
      }
    }
    if (line.short_of_need === true) {
      notes.push('<span class="op-note op-note--short">' + esc(SHORT_NOTE) + '</span>');
    }
    if (transfer) {
      notes.push(transfer);
    }
    return (
      '<span class="op-cell-qty-num">' + esc(wholeNumber(line.quantity)) + '</span>' +
      notes.join('')
    );
  }

  /* --------------------------------- CSV --------------------------------- */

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
  // that is not a usable number, a plain number (no thousands
  // separators) otherwise.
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

  // The plan's CSV document: the header row, then one row per plan
  // line in the screen's order — the groups with supplier terms in
  // the answer's order, the group without supplier terms last —
  // every row, the header included, ending with CRLF.
  function planCsvText(data) {
    var groups = groupsOf(data);
    var ordered = [];
    for (var i = 0; i < groups.length; i++) {
      var termsGroup = groups[i];
      if (termsGroup && typeof termsGroup === 'object' && hasSupplier(termsGroup)) {
        ordered.push(termsGroup);
      }
    }
    for (var j = 0; j < groups.length; j++) {
      var noTermsGroup = groups[j];
      if (noTermsGroup && typeof noTermsGroup === 'object' && !hasSupplier(noTermsGroup)) {
        ordered.push(noTermsGroup);
      }
    }
    var rows = [CSV_HEADER];
    for (var k = 0; k < ordered.length; k++) {
      var group = ordered[k];
      var supplier =
        nonEmptyString(group.name) ||
        nonEmptyString(group.supplier_code) ||
        NO_TERMS_HEADING;
      var lines = groupLines(group);
      for (var m = 0; m < lines.length; m++) {
        var line = lines[m];
        if (!line || typeof line !== 'object') {
          continue; // a malformed line never breaks the export
        }
        rows.push(
          [
            csvTextField(supplier),
            csvTextField(group.vendor_code),
            csvTextField(group.supplier_code),
            csvTextField(line.item_code),
            csvTextField(line.site_code),
            csvNumber(line.due_in_days),
            csvTextField(line.order_by),
            csvTextField(line.arrives_on),
            csvNumber(line.quantity),
            csvNumber(line.unit_cost),
            csvNumber(line.value),
            line.short_of_need === true ? 'yes' : 'no',
            csvTextField(whyText(line)),
          ].join(',')
        );
      }
    }
    return rows.join('\r\n') + '\r\n';
  }

  // The "Download CSV" action: the file is built from the loaded
  // plan answer — no request — and saved through a Blob and an
  // object URL, the same temporary-<a download> click the API
  // download uses, with the anchor removed and the URL revoked
  // afterwards.
  function downloadPlanCsv() {
    if (!state.data) {
      return;
    }
    var asOf = state.data.as_of;
    var asOfText = asOf === null || asOf === undefined ? '' : String(asOf);
    var filename = 'order-plan-' + asOfText + '-' + state.horizonDays + 'd.csv';
    var blob = new Blob([planCsvText(state.data)], { type: 'text/csv' });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  /* ------------------------------ events ------------------------------- */

  function onRootChange(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    if (target.getAttribute('data-testid') !== 'orders-horizon') {
      return;
    }
    if (anyConfirming()) {
      return; // a held confirm: the horizon change does nothing
    }
    var days = parseInt(target.value, 10);
    if (!isFinite(days) || days <= 0) {
      return;
    }
    state.horizonDays = days;
    state.release = Object.create(null); // a new horizon: every block's preview is stale
    load();
  }

  function onRootClick(event) {
    if (!event.target || !event.target.closest) {
      return;
    }
    if (event.target.closest('[data-testid="orders-release"]')) {
      startPreview(releaseCodeOf(event.target));
      return;
    }
    if (event.target.closest('[data-testid="orders-release-confirm"]')) {
      doConfirm(releaseCodeOf(event.target));
      return;
    }
    if (event.target.closest('[data-testid="orders-release-cancel"]')) {
      cancelRelease(releaseCodeOf(event.target));
      return;
    }
    if (event.target.closest('[data-testid="orders-download"]')) {
      downloadPlanCsv();
      return;
    }
    if (event.target.closest('[data-testid="orders-refresh"]')) {
      if (anyConfirming()) {
        return; // a held confirm: the refresh does nothing
      }
      load();
      return;
    }
    var foundPanels = panels();
    for (var pi = 0; pi < foundPanels.length; pi++) {
      if (foundPanels[pi].click(event.target)) {
        return;
      }
    }
    if (event.target.closest('[data-testid="orders-retry"]')) {
      load();
    }
  }

  /* ------------------------------ lifecycle ---------------------------- */

  function viewActive() {
    var section = document.getElementById(VIEW_ID);
    return section ? section.classList.contains('is-active') : false;
  }

  // The sign-in's role, read off the probe the shell just gated. Only
  // a probe that is in the DOM can have been gated, so a missing probe
  // means the identity is not resolved: the release control stays off.
  function captureRole() {
    if (state.role !== ROLE_UNRESOLVED) {
      return; // already resolved for this session
    }
    var probe = rootEl ? rootEl.querySelector('.op-role-probe') : null;
    if (!probe) {
      return; // not resolved: fail closed
    }
    state.role = probe.hasAttribute('hidden') ? ROLE_OTHER : ROLE_ADMIN;
    render();
  }

  function onAppVisibility() {
    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    if (appEl.hidden) {
      // Signed out: the identity is not resolved any more, and a stale
      // role must not outlive the session. Fail closed; the probe comes
      // back so the next sign-in's role can be read.
      if (state.role !== ROLE_UNRESOLVED) {
        state.role = ROLE_UNRESOLVED;
        render();
      }
      return;
    }
    captureRole();
    if (viewActive()) {
      activate();
    }
  }

  function activate() {
    if (!rootEl) {
      return;
    }
    if (!rootEl.firstElementChild) {
      render();
    }
    var appEl = document.getElementById(APP_ID);
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the skeleton stays put.
      return;
    }
    load();
  }

  function reset() {
    seq += 1; // any answer still out the door belongs to a past session
    releaseGen += 1; // any release answer out the door belongs to a past session
    state.data = null;
    state.loading = false;
    state.error = null;
    state.horizonDays = DEFAULT_HORIZON_DAYS;
    state.role = ROLE_UNRESOLVED; // the identity is unknown again
    state.release = Object.create(null);
    resetPanels();
    render();
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    attachPanels();
    rootEl.addEventListener('change', onRootChange);
    rootEl.addEventListener('click', onRootClick);
    redraw = window.Shared.placeKeeper(rootEl, '.op-body', [
      '.op-lines-region',
      '.op-top-ups-region',
      '.op-transfers-region',
    ]);
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and the orders view is the
    // active one, the plan loads then — the pre-sign-in activation
    // (the shell shows the hash's view before Auth.bootstrap has
    // completed) could not fetch.
    var observer = new MutationObserver(function () {
      onAppVisibility();
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden) {
      onAppVisibility();
    }
  })();

  global.Orders = {
    activate: activate,
    reset: reset,
  };
})(window);
