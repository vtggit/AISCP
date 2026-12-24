// AIERP planner screen — the Buffers view (#/buffers).
//
// #/buffers shows the DDMRP plan — GET /api/ddmrp/plan through
// app/js/api.js — one row per designated item-site whose buffer zones
// could be computed, and the unsized designations —
// GET /api/ddmrp/zones — the rows whose zones carry a status other
// than "ok". Both are fetched on view activation and on the Refresh
// button ([data-testid="buffers-refresh"]); a request-sequence guard
// renders only the newest answers, and a skeleton shows while a fetch
// is out. Whether the viewer is an admin is read from
// GET /api/auth/me's roles, exactly as the Push to ERP view does: an
// unknown or failed read fails closed.
//
// The summary chips ([data-testid="buffers-filter"]) read "All",
// "Order signals <n>" and "On-hand alerts <n>"; the alert count is the
// plan summary's stocked_out plus critical plus low. Choosing a chip
// filters the table client-side, with no new request. An address
// naming an item-site (#/buffers?item=…&site=…) marks its row with
// is-asked and aria-current="true" and centres it in the scroll
// region once the table is drawn, giving way to "All" when a chip
// hides it; when the item-site is neither in the table nor among
// the unsized buffers, the line between the toolbar and the table
// says so. A later redraw, including a Refresh, keeps the region's
// place as it does today.
//
// The table ([data-testid="buffers-table"]) keeps its full height
// in the scroll region below the toolbar, in a region of its own
// that takes the sideways scroll at narrow widths, one row per plan
// row in the answer's order: Item and Site,
// Zones (a horizontal bar of red, amber and green segments whose
// widths are proportional to the red, yellow and green zones, a
// marker where the net flow sits against the top of green — capped at
// the bar's end — and the "TOR <n> · TOY <n> · TOG <n>" tops below,
// each short name spelled out on hover),
// Net flow (whole units), Zone (a "Red"/"Yellow"/"Green"/"Over"
// badge), Order ("Order <n>" on a signal, an em dash without), On hand
// (whole units, a "Stocked out"/"Critical"/"Low"/"OK" badge) and
// Priority ("<pct>%" of the top of green, an em dash without).
//
// The zone rows whose status is not "ok" are listed below the table
// ([data-testid="buffers-unsized"]) as "<item> / <site>: no demand"
// or "<item> / <site>: no lead time". A note reads "Qualified demand:
// no open sales-order demand in the feed yet — net flow is on hand
// plus open supply." whenever any plan row carries the feed's
// no-open-demand note.
//
// Admin designation controls: the "Add buffer" form
// ([data-testid="buffers-add"]) with item and site code inputs sends
// PUT /api/ddmrp/buffers. Its two codes live in the view's state
// (state.addDraft) from the first keystroke on — the root's input
// listener copies each value in as it is typed — so every rebuild
// re-types them, the add's own included and a failed add's, and a
// successful add clears them. Each row and each unsized line has a
// "Remove" button ([data-testid="buffers-remove"]) that, after the
// inline confirm reading "Stop buffering <item> / <site>?", sends
// the DELETE with the pair as query parameters. Both refetch
// afterwards. A 404 shows the server's detail inline; any other
// failure shows "The change could not be saved." Non-admins get
// neither the form nor the Remove buttons.
//
// A redraw keeps the admin's place: the two scrolls — the scroll
// region's top and the table region's sideways — are read from the
// old elements before each rebuild, except while the table region
// shows the skeleton (a reload's skeleton is shorter than the
// table, and the browser would cut the region's scroll to fit it),
// and put back on the new ones after it; a pressed chip is the one
// deliberate move, back to the region's top; the focus is followed
// by its name — the tag, the data-testid, the nearest ancestor's
// data-testid and the data-filter, data-key, data-id, data-index,
// data-item, data-site and name attributes, compared value by
// value — with a text field's caret; and sign-out forgets the
// place, so the next session opens at the top.
//
// Below the table, the unsized list and the admin's Add buffer form,
// three independent sections, each fetched through app/js/api.js on
// activation and on Refresh, alongside the plan and the zones:
//   * "Suggested buffers" ([data-testid="buffers-candidates"]), the
//     candidates panel's section
//     (app/js/buffers-candidates.js; see "Panels" at the end of this
//     header) — for an admin a "Designate" button
//     ([data-testid="buffers-designate"]) per row, the view's: it
//     sends PUT /api/ddmrp/buffers with the pair, under the lock the
//     add and remove forms share, and the view then refetches
//     everything.
//   * "Planned adjustments", the adjustments panel's section
//     (app/js/buffers-adjustments.js; see "Panels" at the end of
//     this header).
//   * "Buffer performance (last 90 days)", the performance panel's
//     section (app/js/buffers-performance.js; see "Panels" at the
//     end of this header).
// Each section fails on its own: a failed fetch shows that section's
// one-line note ("Couldn't load the suggested buffers." / "Couldn't
// load the planned adjustments." / "Couldn't load the buffer
// performance."), each with a Retry that sends that section's read
// again, and never blocks or replaces the main table, and never
// leaves a loading placeholder. A plan row whose zone carries an
// adjustment_factor
// other than 1 badges its zone bar with "×<factor>".
//
// With no designations the table region holds the shared empty
// state, alone, filling it and centred in it: its heading "No
// buffers yet" and its sentence — the admin's, "An item-site
// appears here, with its zones and signals, once you add it below
// or designate it under Suggested buffers.", for an admin, the
// other, "An item-site appears here, with its zones and signals,
// once an admin chooses to buffer it.", otherwise; it has no link,
// since the places to start are on this screen. A failed load
// shows the failed list — the "Couldn't load the buffers" line
// Shared.loadErrorText writes for LOAD_WHAT, with the failed
// read's message where there is one — carrying the plan's failure
// when the plan read failed and the zones' otherwise, with Retry.
// Every API value is inserted as text, never as markup. Sign-out
// resets the view to its first-load state.
//
// Panels: a section can live in a module of its own — a panel,
// registered on window.BuffersPanels under its name — today the
// candidates, the adjustments and the performance panels. The view
// lists its panels by name — PANEL_NAMES, today
// ['candidates', 'adjustments', 'performance'] — and at boot, right
// after it adds its three listeners and before its first render, it
// attaches each panel whose script loaded, with one host object:
// the view's render, sectionShellHtml, pairText, zoneValue and
// factorText and reloadEverything, its root element as rootEl, and
// isAdmin(), saving() and designateError(), functions that answer
// state.isAdmin, state.saving and state.designateError. The
// panels' sections come in that order right after the unsized list
// and the admin's Add buffer form, and each panel's load() is
// called right after the plan and zones read; a panel with
// controls listens for their events on rootEl itself. It calls
// each panel's reset() on sign-out, before it renders. A panel
// whose script did not load is left out, and the rest of the
// screen works without it.
(function (global) {
  'use strict';

  var PLAN_PATH = '/api/ddmrp/plan';
  var ZONES_PATH = '/api/ddmrp/zones';
  var BUFFERS_PATH = '/api/ddmrp/buffers';
  var ME_PATH = '/api/auth/me';

  var ROOT_ID = 'buffers-root';
  var VIEW_ID = 'view-buffers';
  var APP_ID = 'app';

  var EM_DASH = '\u2014';
  var MIDDLE_DOT = '\u00b7';
  var NO_DEMAND_NOTE = 'no open sales-order demand in the feed';
  var QUALIFIED_NOTE =
    'Qualified demand: no open sales-order demand in the feed yet \u2014 net flow is on hand plus open supply.';
  // The shared empty state's texts: the table region's state when
  // nothing is designated — its heading, its sentence for an admin
  // (the Add buffer form below and the Suggested buffers'
  // Designate are on this screen) and its sentence for a
  // non-admin; the state itself carries no link, since the places
  // to start are on this screen.
  var EMPTY_TITLE = 'No buffers yet';
  var EMPTY_TEXT_ADMIN =
    'An item-site appears here, with its zones and signals, once you add it below or designate it under Suggested buffers.';
  var EMPTY_TEXT_VIEWER =
    'An item-site appears here, with its zones and signals, once an admin chooses to buffer it.';
  // The thing the failed list's line names; Shared.loadErrorText
  // writes the line from it.
  var LOAD_WHAT = 'the buffers';
  var SAVE_FAILED = 'The change could not be saved.';
  var UNSIZED_TITLE = 'Unsized buffers';
  var TIMES = '\u00d7'; // ×

  // hasOwnProperty-guarded look-ups: a bare bracket read would hand
  // Object.prototype back for a "__proto__" status, and the badge
  // would read "[object Object]" instead of the raw value.
  var ZONE_LABEL = { red: 'Red', yellow: 'Yellow', green: 'Green', over: 'Over' };
  var ZONE_CLASS = { red: 'red', yellow: 'amber', green: 'green', over: 'over' };
  var ON_HAND_LABEL = {
    stocked_out: 'Stocked out',
    critical: 'Critical',
    low: 'Low',
    ok: 'OK',
  };
  var ON_HAND_CLASS = {
    stocked_out: 'stockout',
    critical: 'critical',
    low: 'low',
    ok: 'ok',
  };

  var rootEl = null;

  // The "Add buffer" form's draft: the two codes the admin is typing.
  // Fresh and empty; the root's input listener fills it as the admin
  // types, a successful add clears it and a failed one keeps it, so
  // a rebuild re-types the form from state instead of wiping it.
  function freshAddDraft() {
    return { item_code: '', site_code: '' };
  }

  function freshState() {
    return {
      isAdmin: false, // positive /api/auth/me answer only (fail closed)
      plan: null, // the newest successful plan answer
      zones: null, // the newest successful zones answer
      loading: false, // a plan/zones fetch is out
      error: null, // the newest failed load: { status, message }
      filter: 'all', // 'all' | 'signals' | 'alerts'
      scrollToTop: false, // a pressed chip: the next render opens at the region's top
      addDraft: freshAddDraft(), // the Add buffer form's two typed codes
      saving: false, // a PUT or DELETE is out
      addError: null, // the last failed add's message
      confirmRemove: null, // { key } the open remove confirm
      removeError: null, // the last failed remove's message
      designateError: null, // the last failed designation's message
      asked: null, // { item, site } from the address when opened, or null
    };
  }

  var state = freshState();

  // Whether the next table drawn should centre the address's row in
  // .bf-scroll: set when the view is opened with an item-site,
  // spent once the table draws it.
  var centerAsked = false;

  // The request-sequence guards: only the newest fetch of each kind
  // renders; anything still out the door after a newer fetch (or after
  // a reset) belongs to the past.
  var loadSeq = 0;
  var meSeq = 0;
  // The save generation: a reset (sign-out) invalidates a PUT/DELETE
  // still out the door, so it can neither render into the fresh
  // session's state nor trigger a follow-up fetch.
  var saveGen = 0;

  // The admin's place in the view, kept across rebuilds: the scroll
  // region's top and the table region's sideways. A rebuild reads
  // both from the old elements before it replaces them — a detached
  // element's scroll reads as 0 — and puts them back on the new
  // ones.
  var place = { top: 0, left: 0 };

  // Whether the last render's table region showed the skeleton:
  // while it did, the browser had cut the scroll region's scroll to
  // the shorter content, so the next rebuild reads the place
  // nowhere and keeps what it last read.
  var skeletonOnScreen = false;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isFiniteNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // Whole units with separators (30 -> "30"); an em dash when the
  // server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // "<planning_priority_pct>%" with one decimal (16 -> "16.0%"), an em
  // dash when the server carries no figure (top of green is 0).
  function priorityText(value) {
    if (typeof value === 'string') {
      value = value === '' ? NaN : Number(value);
    }
    if (!isFiniteNumber(value)) {
      return EM_DASH;
    }
    return value.toFixed(1) + '%';
  }

  // The adjustment factor, trimmed (1.5 -> "1.5", 2 -> "2"), an em
  // dash when the answer carries no usable figure.
  function factorText(value) {
    if (typeof value === 'string') {
      value = value === '' ? NaN : Number(value);
    }
    if (!isFiniteNumber(value)) {
      return EM_DASH;
    }
    return String(Math.round(value * 10000) / 10000);
  }

  // A zone width for the bar: whole units, never negative, zero when
  // the answer carries no usable figure.
  function zoneValue(value) {
    if (typeof value === 'string') {
      value = value === '' ? NaN : Number(value);
    }
    if (!isFiniteNumber(value) || value < 0) {
      return 0;
    }
    return value;
  }

  function pairKey(itemCode, siteCode) {
    return String(itemCode) + '\u0001' + String(siteCode);
  }

  function pairText(itemCode, siteCode) {
    var item = nonEmptyString(itemCode) || EM_DASH;
    var site = nonEmptyString(siteCode) || EM_DASH;
    return item + ' / ' + site;
  }

  // Whether the row is the address's item-site, by both codes as
  // non-empty strings.
  function isAskedRow(row) {
    return !!state.asked && !!row && typeof row === 'object' &&
      nonEmptyString(row.item_code) === state.asked.item &&
      nonEmptyString(row.site_code) === state.asked.site;
  }

  function zoneLabel(zone) {
    if (zone === null || zone === undefined) {
      return EM_DASH;
    }
    if (Object.prototype.hasOwnProperty.call(ZONE_LABEL, zone)) {
      return ZONE_LABEL[zone];
    }
    return String(zone);
  }

  function zoneClass(zone) {
    if (Object.prototype.hasOwnProperty.call(ZONE_CLASS, zone)) {
      return ZONE_CLASS[zone];
    }
    return 'other';
  }

  function onHandLabel(status) {
    if (status === null || status === undefined) {
      return EM_DASH;
    }
    if (Object.prototype.hasOwnProperty.call(ON_HAND_LABEL, status)) {
      return ON_HAND_LABEL[status];
    }
    return String(status);
  }

  function onHandClass(status) {
    if (Object.prototype.hasOwnProperty.call(ON_HAND_CLASS, status)) {
      return ON_HAND_CLASS[status];
    }
    return 'other';
  }

  // The row an inline confirm refers to, by pair key: the plan's rows
  // first, then the zones' (an unsized line has no plan row).
  function rowByKey(key) {
    var rows = planRows().concat(unsizedRows());
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row && pairKey(row.item_code, row.site_code) === key) {
        return row;
      }
    }
    return null;
  }

  /* ------------------------------ state reads -------------------------- */

  function planRows() {
    if (!state.plan || typeof state.plan !== 'object' || Array.isArray(state.plan)) {
      return [];
    }
    return Array.isArray(state.plan.rows) ? state.plan.rows : [];
  }

  function zoneRows() {
    if (!state.zones || typeof state.zones !== 'object' || Array.isArray(state.zones)) {
      return [];
    }
    return Array.isArray(state.zones.rows) ? state.zones.rows : [];
  }

  function unsizedRows() {
    var rows = zoneRows();
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row && typeof row === 'object' && row.status !== 'ok') {
        out.push(row);
      }
    }
    return out;
  }

  // The plan summary's counts; derived from the rows when the answer
  // carries no summary.
  function summaryCounts() {
    var rows = planRows();
    var summary = state.plan && typeof state.plan === 'object' ? state.plan.summary : null;
    var read = function (name) {
      if (summary && isFiniteNumber(summary[name])) {
        return Math.round(summary[name]);
      }
      return null;
    };
    var signals = read('signals');
    var stockedOut = read('stocked_out');
    var critical = read('critical');
    var low = read('low');
    if (signals === null) {
      signals = 0;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && typeof rows[i] === 'object' && rows[i].order_signal === true) {
          signals += 1;
        }
      }
    }
    if (stockedOut === null) {
      stockedOut = 0;
      for (var j = 0; j < rows.length; j++) {
        if (
          rows[j] &&
          typeof rows[j] === 'object' &&
          rows[j].on_hand_status === 'stocked_out'
        ) {
          stockedOut += 1;
        }
      }
    }
    if (critical === null) {
      critical = 0;
      for (var k = 0; k < rows.length; k++) {
        if (
          rows[k] &&
          typeof rows[k] === 'object' &&
          rows[k].on_hand_status === 'critical'
        ) {
          critical += 1;
        }
      }
    }
    if (low === null) {
      low = 0;
      for (var m = 0; m < rows.length; m++) {
        if (
          rows[m] &&
          typeof rows[m] === 'object' &&
          rows[m].on_hand_status === 'low'
        ) {
          low += 1;
        }
      }
    }
    return {
      signals: signals,
      alerts: stockedOut + critical + low,
    };
  }

  // The qualified-demand note is shown whenever any plan row carries
  // the feed's no-open-demand note.
  function hasQualifiedNote() {
    var rows = planRows();
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object' || !Array.isArray(row.notes)) {
        continue;
      }
      if (row.notes.indexOf(NO_DEMAND_NOTE) !== -1) {
        return true;
      }
    }
    return false;
  }

  function visibleRows() {
    var rows = planRows();
    if (state.filter === 'signals') {
      return rows.filter(function (row) {
        return row && typeof row === 'object' && row.order_signal === true;
      });
    }
    if (state.filter === 'alerts') {
      return rows.filter(function (row) {
        return (
          row &&
          typeof row === 'object' &&
          Object.prototype.hasOwnProperty.call(ON_HAND_LABEL, row.on_hand_status) &&
          row.on_hand_status !== 'ok'
        );
      });
    }
    return rows;
  }

  function noDesignations() {
    return planRows().length === 0 && zoneRows().length === 0;
  }

  /* ------------------------------ loading ------------------------------ */

  // GET /api/auth/me for the admin role, exactly as the Push to ERP
  // view reads it: only a positive answer with "admin" in the user's
  // roles enables the designation controls; any failure fails closed.
  function loadMe() {
    meSeq += 1;
    var mySeq = meSeq;
    global.Api.get(ME_PATH).then(
      function (me) {
        if (mySeq !== meSeq) {
          return;
        }
        state.isAdmin = window.Shared.isAdmin(me);
        render();
      },
      function () {
        if (mySeq !== meSeq) {
          return;
        }
        // A 401 already restarted the sign-in flow in api.js; any
        // other failure leaves the controls hidden.
        state.isAdmin = false;
        render();
      }
    );
  }

  // The plan and the zones load as one: both answers are required for
  // the screen, a request-sequence guard renders only the newest pair,
  // and a skeleton shows while either fetch is out. Each read keeps
  // its failure apart — a rejection's failure is the rejection's
  // value, an answer the view cannot use a failure with no value —
  // and once both have answered, a failed read shows the failed list:
  // the "Couldn't load the buffers" line Shared.loadErrorText writes
  // for LOAD_WHAT, with the failed read's message where there is one,
  // carrying the plan's failure when the plan read failed and the
  // zones' otherwise.
  function loadPlanAndZones() {
    loadSeq += 1;
    var mySeq = loadSeq;
    state.loading = true;
    state.error = null;
    state.removeError = null;
    state.confirmRemove = null;
    render();
    var pending = 2;
    var planFailed = false;
    var zonesFailed = false;
    var planFailure = null;
    var zonesFailure = null;
    var settle = function () {
      pending -= 1;
      if (pending !== 0 || mySeq !== loadSeq) {
        return; // a newer load is out: this answer is stale
      }
      state.loading = false;
      if (!planFailed && !zonesFailed && state.asked) {
        // A chip that hides the address's row gives way to "All".
        var inPlan = planRows().some(function (row) {
          return isAskedRow(row);
        });
        if (inPlan && state.filter !== 'all') {
          var shown = visibleRows();
          var anyShown = shown.some(function (row) {
            return isAskedRow(row);
          });
          if (!anyShown) {
            state.filter = 'all';
          }
        }
      }
      if (planFailed || zonesFailed) {
        // The line carries the plan's failure when the plan read
        // failed and the zones' otherwise.
        var failure = planFailed ? planFailure : zonesFailure;
        state.error = {
          status: failure && typeof failure.status === 'number' ? failure.status : 0,
          message: global.Shared.loadErrorText(LOAD_WHAT, failure),
        };
      }
      render();
    };
    global.Api.get(PLAN_PATH).then(
      function (payload) {
        if (mySeq !== loadSeq) {
          return;
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          !Array.isArray(payload.rows)
        ) {
          planFailed = true; // an answer the view cannot use: no value
        } else {
          state.plan = payload;
        }
        settle();
      },
      function (error) {
        if (mySeq !== loadSeq) {
          return;
        }
        planFailed = true;
        planFailure = error; // the rejection's value
        settle();
      }
    );
    global.Api.get(ZONES_PATH).then(
      function (payload) {
        if (mySeq !== loadSeq) {
          return;
        }
        if (
          !payload ||
          typeof payload !== 'object' ||
          Array.isArray(payload) ||
          !Array.isArray(payload.rows)
        ) {
          zonesFailed = true; // an answer the view cannot use: no value
        } else {
          state.zones = payload;
        }
        settle();
      },
      function (error) {
        if (mySeq !== loadSeq) {
          return;
        }
        zonesFailed = true;
        zonesFailure = error; // the rejection's value
        settle();
      }
    );
  }

  // Activation and Refresh both fetch everything again — the plan
  // and the zones, and the panels alongside them: each panel's read
  // has its own sequence guard and its own one-line note, so a
  // failing read never blocks or replaces the main table, or the
  // other sections.
  function loadAll() {
    loadMe();
    loadPlanAndZones();
    loadPanels();
  }

  // After a stored designation or adjustment changed: everything that
  // could have moved is fetched again — the plan and the zones, and
  // the panels' sections (a designation leaves the candidate pool;
  // an adjustment moves the plan rows' factors and the adjustments'
  // list).
  function reloadEverything() {
    loadPlanAndZones();
    loadPanels();
  }

  /* ------------------------------ saving ------------------------------- */

  // The "Add buffer" form: one PUT with the typed pair.
  function doAdd(itemCode, siteCode) {
    if (!state.isAdmin || state.saving) {
      return;
    }
    state.saving = true;
    state.addError = null;
    render();
    var myGen = saveGen;
    global.Api.request(BUFFERS_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_code: itemCode, site_code: siteCode }),
    }).then(
      function () {
        if (myGen !== saveGen) {
          return; // a reset happened: this answer belongs to a past session
        }
        state.saving = false;
        // A successful add starts the next draft empty before the
        // view draws again; a failed one keeps what was typed.
        state.addDraft = freshAddDraft();
        render();
        reloadEverything();
      },
      function (error) {
        if (myGen !== saveGen) {
          return;
        }
        state.saving = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        // The draft stays in state: a failed add keeps what was typed,
        // and the re-render below re-types the two codes into the form.
        state.addError = status === 404 ? error.message : SAVE_FAILED;
        render();
      }
    );
  }

  // The Remove button: the inline confirm opens, no request yet.
  function openRemoveConfirm(key) {
    if (!state.isAdmin || state.saving) {
      return;
    }
    if (!rowByKey(key)) {
      return; // a row that no longer exists cannot be removed
    }
    state.confirmRemove = { key: key };
    state.removeError = null;
    render();
  }

  function cancelRemoveConfirm() {
    if (state.saving) {
      return;
    }
    state.confirmRemove = null;
    state.removeError = null;
    render();
  }

  // The confirm: one DELETE with the pair as query parameters.
  function doRemove(key) {
    if (!state.isAdmin || state.saving) {
      return;
    }
    var row = rowByKey(key);
    if (!row) {
      state.confirmRemove = null;
      state.removeError = null;
      render();
      return;
    }
    state.saving = true;
    state.removeError = null;
    render();
    var myGen = saveGen;
    var path =
      BUFFERS_PATH +
      '?item_code=' +
      encodeURIComponent(String(row.item_code)) +
      '&site_code=' +
      encodeURIComponent(String(row.site_code));
    global.Api.request(path, { method: 'DELETE' }).then(
      function () {
        if (myGen !== saveGen) {
          return; // a reset happened: this answer belongs to a past session
        }
        state.saving = false;
        state.confirmRemove = null;
        state.removeError = null;
        render();
        reloadEverything();
      },
      function (error) {
        if (myGen !== saveGen) {
          return;
        }
        state.saving = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        // The confirm stays open with the failure: nothing was
        // removed, so the pair may be retried.
        state.removeError = status === 404 ? error.message : SAVE_FAILED;
        render();
      }
    );
  }

  // The candidates panel draws the Designate button, one per row for
  // an admin; this handler runs the PUT with the pair under the lock
  // the add and remove forms share, then a full refetch — the
  // designation just left the candidate pool.
  function doDesignate(itemCode, siteCode) {
    if (!state.isAdmin || state.saving) {
      return;
    }
    state.saving = true;
    state.designateError = null;
    render();
    var myGen = saveGen;
    global.Api.request(BUFFERS_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item_code: itemCode, site_code: siteCode }),
    }).then(
      function () {
        if (myGen !== saveGen) {
          return; // a reset happened: this answer belongs to a past session
        }
        state.saving = false;
        render();
        reloadEverything();
      },
      function (error) {
        if (myGen !== saveGen) {
          return;
        }
        state.saving = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        state.designateError = status === 404 ? error.message : SAVE_FAILED;
        render();
      }
    );
  }

  /* ------------------------------ events ------------------------------- */

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="buffers-refresh"]')) {
      loadAll();
      return;
    }
    if (target.closest('[data-testid="buffers-retry"]')) {
      loadPlanAndZones();
      return;
    }
    var chip = target.closest('[data-filter]');
    if (chip && chip.closest('[data-testid="buffers-filter"]')) {
      state.filter = chip.getAttribute('data-filter') || 'all';
      // A pressed chip is the one deliberate move: the narrowed
      // table shows from the region's top.
      state.scrollToTop = true;
      render();
      return;
    }
    if (target.closest('[data-testid="buffers-remove"]')) {
      openRemoveConfirm(target.closest('[data-testid="buffers-remove"]').getAttribute('data-key'));
      return;
    }
    if (target.closest('[data-testid="buffers-remove-confirm"]')) {
      doRemove(
        target.closest('[data-testid="buffers-remove-confirm"]').getAttribute('data-key')
      );
      return;
    }
    if (target.closest('[data-testid="buffers-remove-cancel"]')) {
      cancelRemoveConfirm();
    }
    var designate = target.closest('[data-testid="buffers-designate"]');
    if (designate) {
      doDesignate(designate.getAttribute('data-item'), designate.getAttribute('data-site'));
      return;
    }
  }

  function onRootSubmit(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (!target.closest('[data-testid="buffers-add"]')) {
      return;
    }
    event.preventDefault();
    var itemInput = target.querySelector('input[name="item_code"]');
    var siteInput = target.querySelector('input[name="site_code"]');
    if (!itemInput || !siteInput) {
      return;
    }
    state.addDraft = { item_code: itemInput.value, site_code: siteInput.value };
    doAdd(itemInput.value, siteInput.value);
  }

  // The "Add buffer" form's keystrokes: the root's input listener
  // copies each typed code into state.addDraft as it is typed, so a
  // rebuild re-types the form from state. The Plan adjustment form's
  // fields carry the same names; they live in the adjustments
  // panel's form, which this listener leaves alone.
  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (!target.closest('[data-testid="buffers-add"]')) {
      return;
    }
    var name = target.getAttribute ? target.getAttribute('name') : null;
    if (name !== 'item_code' && name !== 'site_code') {
      return;
    }
    state.addDraft[name] = typeof target.value === 'string' ? target.value : '';
  }

  /* ------------------------------ the kept focus ---------------------- */

  // The attributes that name the focused control for the kept focus,
  // in the order their values join the name after the tag, the
  // control's data-testid and its host's: a control with neither a
  // data-testid nor any of these is not kept at all.
  var FOCUS_NAMES = [
    'data-filter',
    'data-key',
    'data-id',
    'data-index',
    'data-item',
    'data-site',
    'name',
  ];

  // The data-testid of node's nearest ancestor inside the view that
  // carries one, null when none does — the chip's "buffers-filter",
  // a proposal line's "buffers-adjust-proposal": the name's one
  // value that says where the control sits.
  function hostTestid(node) {
    var ancestor = node.parentElement;
    while (ancestor && ancestor !== rootEl) {
      var testid = ancestor.getAttribute('data-testid');
      if (testid !== null) {
        return testid;
      }
      ancestor = ancestor.parentElement;
    }
    return null;
  }

  // The focused control's name, read before a rebuild: null when
  // the focus sits outside the view or on the view's root, and null
  // for a control with neither a data-testid nor any of
  // FOCUS_NAMES. Otherwise the name is the tag, the control's
  // data-testid, its host's and the FOCUS_NAMES attributes in
  // order — each null when absent — and a text input also keeps its
  // caret, selectionStart and selectionEnd.
  function captureFocus() {
    var active = document.activeElement;
    if (!active || active === rootEl || !rootEl.contains(active)) {
      return null;
    }
    var names = [active.tagName, active.getAttribute('data-testid'), hostTestid(active)];
    var named = false;
    for (var i = 0; i < FOCUS_NAMES.length; i++) {
      var value = active.getAttribute(FOCUS_NAMES[i]);
      if (value !== null) {
        named = true;
      }
      names.push(value);
    }
    if (names[1] === null && !named) {
      return null;
    }
    var focus = { names: names };
    if (active.tagName === 'INPUT' && active.type === 'text') {
      focus.selectionStart = active.selectionStart;
      focus.selectionEnd = active.selectionEnd;
    }
    return focus;
  }

  // The kept focus, put back on the rebuilt view: the elements of
  // the name's tag in document order, the first whose name matches
  // value by value — getAttribute against the name's values, never
  // a selector built from them — is the control. It is focused with
  // preventScroll unless it is disabled, and a text field's caret
  // goes back with setSelectionRange. No matching control leaves
  // the focus where the rebuild left it.
  function restoreFocus(focus) {
    if (!focus) {
      return;
    }
    var names = focus.names;
    var elements = rootEl.querySelectorAll(names[0]);
    for (var i = 0; i < elements.length; i++) {
      var node = elements[i];
      if (node.getAttribute('data-testid') !== names[1]) {
        continue;
      }
      if (hostTestid(node) !== names[2]) {
        continue;
      }
      var matches = true;
      for (var j = 0; j < FOCUS_NAMES.length; j++) {
        if (node.getAttribute(FOCUS_NAMES[j]) !== names[3 + j]) {
          matches = false;
          break;
        }
      }
      if (!matches) {
        continue;
      }
      if (node.disabled) {
        return; // a disabled control cannot take the focus back
      }
      node.focus({ preventScroll: true });
      if (node.tagName === 'INPUT' && node.type === 'text') {
        node.setSelectionRange(focus.selectionStart, focus.selectionEnd);
      }
      return;
    }
  }

  /* ------------------------------ rendering ---------------------------- */

  // The rebuild: the focus and the place are read from the old
  // elements first, the shell is replaced, and both are put back on
  // the new ones. While the table region shows the skeleton the
  // place is read nowhere — the browser had cut the region's scroll
  // to the shorter content — and a pressed chip's flag moves the
  // top back to the region's top.
  function render() {
    if (!rootEl) {
      return;
    }
    var focus = captureFocus();
    if (!skeletonOnScreen) {
      var scrollEl = rootEl.querySelector('.bf-scroll');
      var tableRegionEl = rootEl.querySelector('.bf-table-region');
      place.top = scrollEl ? scrollEl.scrollTop : 0;
      place.left = tableRegionEl ? tableRegionEl.scrollLeft : 0;
    }
    if (state.scrollToTop) {
      place.top = 0;
      state.scrollToTop = false;
    }
    rootEl.innerHTML = shellHtml();
    skeletonOnScreen = rootEl.querySelector('.bf-table-region .bf-skel-wrap') !== null;
    var newScrollEl = rootEl.querySelector('.bf-scroll');
    if (newScrollEl) {
      newScrollEl.scrollTop = place.top;
    }
    var newTableRegionEl = rootEl.querySelector('.bf-table-region');
    if (newTableRegionEl) {
      newTableRegionEl.scrollLeft = place.left;
    }
    if (centerAsked && newScrollEl) {
      var askedRowEl = newScrollEl.querySelector('.bf-table-region tr.is-asked');
      if (askedRowEl) {
        window.Shared.showRow(newScrollEl, askedRowEl);
        centerAsked = false;
      } else if (!state.loading && !state.error && state.plan && state.zones) {
        centerAsked = false;
      }
    }
    restoreFocus(focus);
  }

  function shellHtml() {
    return (
      '<div class="bf">' +
      barHtml() +
      askedNoteHtml() +
      (hasQualifiedNote() ? noteHtml() : '') +
      '<div class="bf-scroll">' +
      tableRegionHtml() +
      unsizedHtml() +
      (state.isAdmin ? addFormHtml() : '') +
      panelsHtml() +
      '</div>' +
      '</div>'
    );
  }

  // The line between the toolbar and the table when the address's
  // item-site is neither in the plan table nor among the unsized
  // buffers. An address without one, or one the plan or the zones
  // do hold, shows nothing.
  function askedNoteHtml() {
    if (!state.asked || state.loading || state.error || !state.plan || !state.zones) {
      return '';
    }
    var rows = planRows().concat(unsizedRows());
    for (var i = 0; i < rows.length; i++) {
      if (isAskedRow(rows[i])) {
        return '';
      }
    }
    return window.Shared.askedNoteHtml(state.asked);
  }

  function barHtml() {
    var counts = summaryCounts();
    return (
      '<div class="bf-toolbar">' +
      '<div class="bf-chips" data-testid="buffers-filter" role="group" ' +
      'aria-label="Filter buffers">' +
      chipHtml('all', 'All') +
      chipHtml('signals', 'Order signals ' + counts.signals) +
      chipHtml('alerts', 'On-hand alerts ' + counts.alerts) +
      '</div>' +
      '<button type="button" class="btn btn-secondary bf-refresh" ' +
      'data-testid="buffers-refresh"' +
      (state.loading ? ' disabled' : '') +
      '>Refresh</button>' +
      '</div>'
    );
  }

  function chipHtml(filter, label) {
    return (
      '<button type="button" class="bf-chip' +
      (state.filter === filter ? ' is-on' : '') +
      '" data-filter="' +
      esc(filter) +
      '" aria-pressed="' +
      (state.filter === filter ? 'true' : 'false') +
      '">' +
      esc(label) +
      '</button>'
    );
  }

  function noteHtml() {
    return '<p class="bf-note" data-testid="buffers-note">' + esc(QUALIFIED_NOTE) + '</p>';
  }

  function skeletonHtml() {
    return (
      '<div class="bf-skel-wrap" aria-hidden="true">' +
      '<div class="skel skel-line"></div>' +
      '<div class="skel skel-line skel-wide"></div>' +
      '<div class="skel bf-skel-block"></div>' +
      '</div>'
    );
  }

  function errorHtml(testid, retryTestid, message) {
    return (
      '<div class="bf-error" role="alert" data-testid="' + testid + '">' +
      '<p class="bf-error-msg">' + esc(message) + '</p>' +
      '<button type="button" class="btn btn-secondary" data-testid="' +
      retryTestid +
      '">Retry</button>' +
      '</div>'
    );
  }

  function tableRegionHtml() {
    var inner;
    var isEmpty = false;
    if (state.loading) {
      inner = skeletonHtml();
    } else if (state.error) {
      inner = errorHtml('buffers-error', 'buffers-retry', state.error.message);
    } else if (!state.plan || !state.zones) {
      // Never loaded yet (pre-sign-in activation, or right after a
      // reset): the first-load state is the skeleton.
      inner = skeletonHtml();
    } else if (noDesignations()) {
      // The state takes the region to itself, so the region
      // carries is-empty while it holds it: the rule then makes the
      // region the column, five rows tall, the state — styled by
      // app.css — fills and centres in.
      isEmpty = true;
      inner = emptyStateHtml();
    } else {
      inner = tableHtml(visibleRows());
    }
    return (
      '<div class="bf-table-region' +
      (isEmpty ? ' is-empty' : '') +
      '">' +
      inner +
      '</div>'
    );
  }

  // The shared empty state the region holds when nothing is
  // designated: Shared.emptyStateHtml with the state's test id,
  // its heading — the default h2 — and its sentence, the admin's
  // when state.isAdmin, the other otherwise; it carries no link,
  // the places to start are on this screen.
  function emptyStateHtml() {
    return window.Shared.emptyStateHtml({
      testid: 'buffers-empty',
      title: EMPTY_TITLE,
      text: state.isAdmin ? EMPTY_TEXT_ADMIN : EMPTY_TEXT_VIEWER,
    });
  }

  function tableHtml(rows) {
    var body = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (!row || typeof row !== 'object') {
        continue; // a malformed row never breaks the table
      }
      body.push(planRowHtml(row));
    }
    return (
      '<table class="bf-table" data-testid="buffers-table">' +
      '<thead><tr>' +
      '<th scope="col">Item and Site</th>' +
      '<th scope="col">Zones</th>' +
      '<th scope="col">Net flow</th>' +
      '<th scope="col">Zone</th>' +
      '<th scope="col">Order</th>' +
      '<th scope="col">On hand</th>' +
      '<th scope="col">Priority</th>' +
      '</tr></thead>' +
      '<tbody>' +
      body.join('') +
      '</tbody>' +
      '</table>'
    );
  }

  function zoneBarHtml(row) {
    var red = zoneValue(row.red);
    var yellow = zoneValue(row.yellow);
    var green = zoneValue(row.green);
    var topOfGreen = zoneValue(row.top_of_green);
    var netFlow = zoneValue(row.net_flow);
    var markerStyle;
    if (topOfGreen > 0) {
      var pct = (Math.min(netFlow, topOfGreen) / topOfGreen) * 100;
      if (pct >= 100) {
        // Capped at the bar's end, still visible.
        markerStyle = 'left: calc(100% - 2px);';
      } else {
        markerStyle = 'left: ' + pct.toFixed(2) + '%;';
      }
    } else {
      markerStyle = 'left: 0;';
    }
    return (
      '<div class="bf-barwrap">' +
      '<div class="bf-bar" data-testid="buffers-bar">' +
      '<div class="bf-bar-seg bf-bar-seg--red" style="flex-grow: ' +
      red +
      ';"></div>' +
      '<div class="bf-bar-seg bf-bar-seg--yellow" style="flex-grow: ' +
      yellow +
      ';"></div>' +
      '<div class="bf-bar-seg bf-bar-seg--green" style="flex-grow: ' +
      green +
      ';"></div>' +
      '<span class="bf-bar-marker" style="' + markerStyle + '"></span>' +
      '</div>' +
      '<span class="bf-tops">' +
      '<abbr class="bf-top-name" title="Top of red">TOR</abbr> ' +
      esc(wholeNumber(row.top_of_red)) +
      ' ' +
      MIDDLE_DOT +
      ' <abbr class="bf-top-name" title="Top of yellow">TOY</abbr> ' +
      esc(wholeNumber(row.top_of_yellow)) +
      ' ' +
      MIDDLE_DOT +
      ' <abbr class="bf-top-name" title="Top of green">TOG</abbr> ' +
      esc(wholeNumber(row.top_of_green)) +
      '</span>' +
      '</div>'
    );
  }

  function removeControlsHtml(row, key) {
    if (!state.isAdmin) {
      return '';
    }
    var pair = pairText(row.item_code, row.site_code);
    if (state.confirmRemove && state.confirmRemove.key === key) {
      return (
        '<span class="bf-confirm">' +
        '<span class="bf-confirm-msg">' +
        esc('Stop buffering ' + pair + '?') +
        '</span>' +
        '<span class="bf-confirm-actions">' +
        '<button type="button" class="btn btn-primary" data-testid="buffers-remove-confirm" ' +
        'data-key="' +
        esc(key) +
        '"' +
        (state.saving ? ' disabled' : '') +
        '>Confirm</button>' +
        '<button type="button" class="btn btn-secondary" data-testid="buffers-remove-cancel" ' +
        'data-key="' +
        esc(key) +
        '"' +
        (state.saving ? ' disabled' : '') +
        '>Cancel</button>' +
        '</span>' +
        (state.removeError
          ? '<span class="bf-remove-error" role="alert" data-testid="buffers-remove-error">' +
            esc(state.removeError) +
            '</span>'
          : '') +
        '</span>'
      );
    }
    return (
      '<button type="button" class="bf-remove" data-testid="buffers-remove" ' +
      'data-key="' +
      esc(key) +
      '"' +
      (state.saving ? ' disabled' : '') +
      '>Remove</button>'
    );
  }

  function planRowHtml(row) {
    var key = pairKey(row.item_code, row.site_code);
    var order =
      row.order_signal === true
        ? 'Order ' + wholeNumber(row.suggested_order_units)
        : EM_DASH;
    return (
      '<tr class="bf-row' + (isAskedRow(row) ? ' is-asked' : '') + '"' +
      (isAskedRow(row) ? ' aria-current="true"' : '') +
      '>' +
      '<td class="bf-cell-item">' +
      '<span class="bf-pair">' +
      esc(pairText(row.item_code, row.site_code)) +
      '</span>' +
      removeControlsHtml(row, key) +
      '</td>' +
      '<td class="bf-cell-zones">' +
      zoneBarHtml(row) +
      adjustmentBadgeHtml(row) +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(wholeNumber(row.net_flow)) +
      '</td>' +
      '<td>' +
      '<span class="bf-badge bf-badge--zone-' +
      esc(zoneClass(row.planning_zone)) +
      '">' +
      esc(zoneLabel(row.planning_zone)) +
      '</span>' +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(order) +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(wholeNumber(row.on_hand)) +
      ' ' +
      '<span class="bf-badge bf-badge--oh-' +
      esc(onHandClass(row.on_hand_status)) +
      '">' +
      esc(onHandLabel(row.on_hand_status)) +
      '</span>' +
      '</td>' +
      '<td class="bf-cell-num">' +
      esc(priorityText(row.planning_priority_pct)) +
      '</td>' +
      '</tr>'
    );
  }

  function unsizedReason(status) {
    if (status === 'no_demand') {
      return 'no demand';
    }
    if (status === 'no_lead_time') {
      return 'no lead time';
    }
    return nonEmptyString(status) || EM_DASH;
  }

  function unsizedHtml() {
    var rows = unsizedRows();
    if (rows.length === 0) {
      return '';
    }
    var lines = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var key = pairKey(row.item_code, row.site_code);
      lines.push(
        '<li class="bf-unsized-line">' +
        '<span class="bf-pair">' +
        esc(pairText(row.item_code, row.site_code)) +
        '</span>' +
        '<span class="bf-unsized-reason">: ' +
        esc(unsizedReason(row.status)) +
        '</span>' +
        removeControlsHtml(row, key) +
        '</li>'
      );
    }
    return (
      '<div class="bf-unsized" data-testid="buffers-unsized">' +
      '<h2 class="bf-unsized-title">' +
      esc(UNSIZED_TITLE) +
      '</h2>' +
      '<ul class="bf-unsized-list">' +
      lines.join('') +
      '</ul>' +
      '</div>'
    );
  }

  function addFormHtml() {
    var draft = state.addDraft;
    return (
      '<form class="bf-add" data-testid="buffers-add">' +
      '<span class="bf-add-label">Add buffer</span>' +
      '<label class="bf-add-field">Item code' +
      '<input type="text" name="item_code" autocomplete="off" spellcheck="false" ' +
      'required maxlength="64" value="' + esc(draft.item_code) + '"></label>' +
      '<label class="bf-add-field">Site code' +
      '<input type="text" name="site_code" autocomplete="off" spellcheck="false" ' +
      'required maxlength="64" value="' + esc(draft.site_code) + '"></label>' +
      '<button type="submit" class="btn btn-primary bf-add-submit" ' +
      'data-testid="buffers-add-submit"' +
      (state.saving ? ' disabled' : '') +
      '>Add buffer</button>' +
      (state.addError
        ? '<p class="bf-add-error" role="alert" data-testid="buffers-add-error">' +
          esc(state.addError) +
          '</p>'
        : '') +
      '</form>'
    );
  }

  // The adjustment factor badge next to a plan row's zone bar: shown
  // whenever the row's zone carries a factor other than 1.
  function adjustmentBadgeHtml(row) {
    var factor = row.adjustment_factor;
    if (typeof factor === 'string') {
      factor = factor === '' ? NaN : Number(factor);
    }
    if (!isFiniteNumber(factor) || factor === 1) {
      return '';
    }
    return (
      '<span class="bf-badge bf-badge--adjust" data-testid="buffers-adjust-badge">' +
      esc(TIMES + factorText(factor)) +
      '</span>'
    );
  }

  // --- the three independent sections ----------------------------------

  // Each section renders its own terminal state: the data (a table or
  // the empty note) once a successful answer has landed, its own
  // one-line note when the fetch failed, and nothing while the first
  // fetch is out — never a loading placeholder.
  function sectionShellHtml(testid, title, inner) {
    return (
      '<section class="bf-section" data-testid="' +
      testid +
      '">' +
      '<h2 class="bf-section-title">' +
      esc(title) +
      '</h2>' +
      inner +
      '</section>'
    );
  }

  /* ------------------------------ panels ------------------------------ */

  // The screen's panels, by name in the view's panel order.
  var PANEL_NAMES = ['candidates', 'adjustments', 'performance'];

  // The panels attached at boot, in the view's panel order: a name
  // with no registered panel, or a panel without the four functions
  // attach, render, load and reset, is left out, and the rest of the
  // screen works without it.
  var panels = [];

  // At boot, right after the root's three listeners and before the
  // first render: attach each registered panel with one host object
  // — the view's render, sectionShellHtml, pairText, zoneValue and
  // factorText and reloadEverything, its root element as rootEl,
  // and isAdmin(), saving() and designateError(), functions that
  // answer state.isAdmin, state.saving and state.designateError —
  // and keep the panel in the list; any other name is skipped.
  function attachPanels() {
    var host = {
      render: render,
      sectionShellHtml: sectionShellHtml,
      pairText: pairText,
      zoneValue: zoneValue,
      factorText: factorText,
      reloadEverything: reloadEverything,
      rootEl: rootEl,
      isAdmin: function () {
        return state.isAdmin;
      },
      saving: function () {
        return state.saving;
      },
      designateError: function () {
        return state.designateError;
      },
    };
    var registry = global.BuffersPanels;
    panels = [];
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var panel = registry && registry[PANEL_NAMES[i]];
      if (
        panel &&
        typeof panel.attach === 'function' &&
        typeof panel.render === 'function' &&
        typeof panel.load === 'function' &&
        typeof panel.reset === 'function'
      ) {
        panel.attach(host);
        panels.push(panel);
      }
    }
  }

  // The attached panels' sections, in the view's panel order: each
  // panel's render() joined — the screen's last sections, right
  // after the unsized list and the admin's Add buffer form: the
  // suggested buffers, then the planned adjustments, then the
  // performance.
  function panelsHtml() {
    var html = '';
    for (var i = 0; i < panels.length; i++) {
      html += panels[i].render();
    }
    return html;
  }

  // Each attached panel's read for the load of the screen, in the
  // view's panel order.
  function loadPanels() {
    for (var i = 0; i < panels.length; i++) {
      panels[i].load();
    }
  }

  // Each attached panel's reset, in the view's panel order: the
  // panel's state blanks and its sequence moves on, so any answer
  // still out the door belongs to a past session.
  function resetPanels() {
    for (var i = 0; i < panels.length; i++) {
      panels[i].reset();
    }
  }

  /* ------------------------------ lifecycle ---------------------------- */

  function viewActive() {
    var section = document.getElementById(VIEW_ID);
    return section ? section.classList.contains('is-active') : false;
  }

  function activate() {
    if (!rootEl) {
      return;
    }
    if (!viewActive()) {
      return;
    }
    if (state.saving) {
      // A PUT/DELETE is out the door: activating the view again must
      // not start a second change.
      return;
    }
    var appEl = document.getElementById(APP_ID);
    if (appEl && appEl.hidden) {
      // The shell is not signed in yet (Auth.bootstrap has not
      // completed): no request, the skeleton stays put.
      return;
    }
    state.asked = window.Shared.askedItemSite();
    centerAsked = !!state.asked;
    loadAll();
  }

  function reset() {
    loadSeq += 1; // any answer still out the door belongs to a past session
    meSeq += 1;
    saveGen += 1;
    state = freshState();
    resetPanels();
    render();
    centerAsked = false;
    // Sign-out forgets the place: the next session opens at the top.
    place.top = 0;
    place.left = 0;
  }

  (function boot() {
    rootEl = document.getElementById(ROOT_ID);
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('submit', onRootSubmit);
    rootEl.addEventListener('input', onRootInput);
    attachPanels();
    render();

    var appEl = document.getElementById(APP_ID);
    if (!appEl) {
      return;
    }
    // Sign-in shows #app: when it does and the buffers view is the
    // active one, the lists load then — the pre-sign-in activation
    // (the shell shows the hash's view before Auth.bootstrap has
    // completed) could not fetch.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && viewActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && viewActive()) {
      activate();
    }
  })();

  global.Buffers = {
    activate: activate,
    reset: reset,
  };
})(window);
