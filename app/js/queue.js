// AIERP planner screen — the Work queue view, the planner's page
// (docs/design/planner-screen.md, "Work queue (the planner's page)").
//
// #/queue is a split triage screen:
//   * a tab bar — Reorder points, Excess and dead stock and Stockout risk,
//     each with its count of rows whose `decision` is null — plus the
//     filter chips To decide, Decided and All (the pressed one is the
//     queue.default_filter setting — To decide while it is unset or the
//     settings read fails); the bar also carries the CSV download
//     buttons — "Download CSV" (the active tab's export: drift →
//     /api/drift/export.csv as drift.csv, excess →
//     /api/excess/export.csv as excess.csv, stockout →
//     /api/stockout/export.csv as stockout.csv) and "Planning sheet
//     (CSV)" (/api/recommendations/export.csv as
//     planning-parameters.csv), both fetched through Api.download;
//     while a download runs its button is disabled, and a failed one
//     shows "Download failed. <message>" in the bar's status region
//     (cleared by the next click; nothing is requested on load);
//   * a list pane (left, ~60%): a sticky column header and a body that
//     scrolls on its own; the columns are rank, item and site, the
//     kind's key figure, its money as whole dollars and the decision
//     badge (Undecided, Accepted, Applied, Dismissed or Snoozed); every
//     row is a button, and the selected row is tinted and carries
//     aria-current="true". When the API lists an item_description
//     for a row (a non-empty string), the item/site cell shows it on
//     its own line under the codes, in the secondary ink colour
//     token; a row without one renders no description.
//   * a detail pane (right, 440px, scrolling on its own): the kind label
//     and rank, the item code (its description, when listed, on the
//     line under the code) and site, the figures panel's section
//     (app/js/queue-why.js): two figure tiles, the remedy panel's
//     section (app/js/queue-remedy.js): a Proposed remedy section
//     for a Stockout risk row whose data carries a `remedy` key and
//     a Proposed action section for an Excess and dead stock row
//     whose data carries a `remedy` key (each right after the figure
//     tiles and right before the Decision block — built from the
//     row's own data, no extra request; see below), a Decision
//     block with the row's decision history, newest first — the
//     history panel's section (app/js/queue-history.js) —, the why
//     panel's section (app/js/queue-why.js): a Why block (a
//     one-sentence reason, the inputs as a single-column key/value
//     list, the arithmetic in monospace), and the reorder panel's
//     section (app/js/queue-reorder.js): a service level line for a
//     Reorder point row whose API data carries a finite service
//     level (the level × 100 with up to two decimals and trailing
//     zeros dropped, plus the class source when the row names one —
//     built from the row's own data, no extra request), an Order
//     quantity block for a Reorder point row whose API data carries
//     a recommended order quantity (the quantity with its days of
//     cover, the recommended max, the ERP's current order quantity
//     and max, the basis line and the arithmetic — built from the
//     row's own data, no extra request).
//
// The figures panel's section of the detail pane: the two figure
// tiles — the figures panel, app/js/queue-why.js, registered on
// window.QueuePanels as "figures". The module's header describes
// its section.
//
// The why panel's section of the detail pane: the Why block — the
// why panel, app/js/queue-why.js, registered on window.QueuePanels
// as "why". The module's header describes its section.
//
// The remedy panel's section of the detail pane: the "Proposed
// remedy" section of the Stockout risk tab and the "Proposed action"
// section of the Excess and dead stock tab — the remedy panel,
// app/js/queue-remedy.js, registered on window.QueuePanels as
// "remedy". The module's header describes its sections.
//
// The reorder panel's section of the detail pane: the service level
// line and the Order quantity block of the Reorder points tab — the
// reorder panel, app/js/queue-reorder.js, registered on
// window.QueuePanels as "reorder". The module's header describes its
// sections.
//
// The list cut line (issue #1600): the server lists at most 1,000
// rows per list, so a list whose answer is an array of exactly 1,000
// entries — counted on the answer as received, before any row is
// filtered out — may hold more than what loaded. While that list's
// tab is the active one, the list pane shows, directly before its
// .q-list-body, a status line reading "Showing the first 1,000 rows
// of this list. There may be more." It is decided again on every
// load of the three lists, and it does not depend on the decision
// filter chips or the ERP filter: it describes what was loaded.
//
// The answer of GET /api/erp-sources — fetched once with each load of
// the three lists, and the lists never wait for it — adds two things,
// only when its `sources` holds two or more entries: an ERP tag,
// reading "Acumatica" for acumatica, "Odoo" for odoo and otherwise
// the source code itself as text, on the item and site cell's
// "CODE · SITE" line — beside the codes while both fit, beneath them
// otherwise — and, beside the site, in the detail pane, for every row
// whose item-site the answer lists (a row whose item-site is not in
// the answer shows no tag); and a select in the tab bar — "All ERPs"
// first, then one option per source — that starts on "All ERPs" and
// narrows the list pane and the tab counts the same way the filter
// chips do, a row without a source showing only under "All ERPs".
// With one source or none, with the answer still out, or on a failed
// read, the view reads exactly as it does without the answer: no
// tag, no select, no error.
//
// The list pane's empty state: while no row is visible, the list
// body shows the column header and one empty state — the class
// empty-state, the test id queue-empty, drawn by
// Shared.emptyStateHtml — and it also carries the class is-empty.
// What it says depends on why the list is empty; the first case
// that holds wins: the tab's list has no row at all, whatever the
// chip and the ERP filter — the tab's own heading and sentence
// (drift "No reorder points to review", excess "No excess or dead
// stock", stockout "No stockout risk"), and no link; the list has
// rows, but none from the chosen ERP — "No rows from this ERP",
// and no link; the chip and the ERP filter leave rows, but the search
// matches none of them — "No matching rows", and no link; the chip is
// To decide — "Nothing to decide", with a link to #/log reading "Open
// the Decision log"; the chip is Decided — "No decisions yet", and no
// link.
//
// The search box of the tab bar (id q-search, test id queue-search),
// right after the chips, narrows the list pane to the rows whose item
// code, site code or item description holds its text, trimmed and in
// any case. It narrows what the chips and the ERP filter leave; the
// tab counts do not follow it, no request goes out for it, and typing
// moves neither the selection nor the detail pane. A new search shows
// its list from the top. The text survives the view's redraws, a tab
// switch and an ERP filter change; sign-out clears it.
//
// On a focused row of the list, ArrowDown and ArrowUp select the next
// or the previous row, as a click on it would, and move the focus to
// it, scrolled into sight. At either end nothing moves. A held key
// steps no faster than the browser draws, so the list stops when the
// key is released; with Alt, Ctrl, Meta or Shift the keys are left
// alone.
//
// Decisions are admin-only: only a user whose /api/auth/me roles include
// "admin" sees the decision controls; everyone else sees the row
// read-only. Accept, Dismiss (a non-blank reason is required) and Snooze
// (7, 14 or 90 days — 30 for stockout) post to the kind's
// POST …/decisions with item_code and site_code; a 4xx response shows
// its `detail` inline. On success the row's badge, the tab count and the
// history update without a page load, and the Overview's figures are
// marked stale by the API layer (api.js), so the Overview's next
// visit re-requests the summary and the lists.
//
// Admins also see an "Approve → draft PO" section at the end of
// the detail pane, for a selected Stockout risk or Reorder point
// row only (never
// Excess, never a non-admin) — the draft PO panel's, in
// app/js/queue-draftpo.js, a module of its own loaded right before
// the view.
//
// The queue's own settings (GET /api/settings) shape two of these
// behaviours: with decisions.require_action_choice true (the default) an
// excess or stockout row opens with no action pressed — Accept reads
// "Accept: choose an action" and stays disabled until one is, and the
// choice clears when another row is picked; with it false the first
// action is pre-selected instead. Reorder-point rows never carry an
// action, so they are unaffected. When the settings request fails the
// queue falls back to the defaults (choice required, To decide) and
// still loads.
//
// #/queue?kind=drift&item=<code>&site=<code> (the Overview links here)
// selects that row, clearing a search that hides it; otherwise the
// first row of the current filter is selected.
//
// Panels: the detail pane's sections the view no longer draws itself,
// one module of its own each, registered on window.QueuePanels under
// their names. The view lists its panels by name — PANEL_NAMES,
// ['remedy', 'reorder', 'draftPo', 'history', 'figures', 'why'] — and at boot,
// after it adds the root's four listeners, calls attachPanels(): it
// looks up each name on window.QueuePanels and attaches each
// registered panel in that order with one host object — the view's
// rootEl, render, selectedRow and coverValue, and five functions,
// isAdmin() answering state.isAdmin, kind() answering state.kind,
// actionButtonLabel(value) answering the selected kind's action
// button's label for value, mode() answering state.mode and
// decisionsPath() answering kindMeta(state.kind).decisionsPath; a
// name with no registered panel, or a panel without the seven
// functions attach, render, load, clear, reset, click and input, is
// left out, and the rest of the view works without it. The view keeps
// the attached panels in order, attachedPanels, and by name,
// attachedPanelsByName, and calls them, in that order, where it
// handled the section: renderDetail places each panel's section
// through panelHtml(name) as below — panelHtml('figures') right
// after the pane's header, then panelHtml('remedy'), then
// renderDecisionBlock(row, badge), then panelHtml('why'), then
// panelHtml('reorder'), then panelHtml('draftPo'), with
// panelHtml('history') at the foot of the Decision block;
// resolveSelection,
// selectFirstVisible and selectRow call each panel's load(item, site)
// with the selected row's codes, where they called the section's
// prefill, and a recorded decision calls each panel's load(item, site)
// again for the decided row while it is still the selected one; with
// no row to select, selectFirstVisible calls each panel's clear(),
// where it blanked the section's state; reset calls each panel's
// reset(), where it blanked the section's state; onRootClick offers
// the clicked button to each panel's click(button), right before its
// switch on the button's id, stopping at the first that answers true;
// and onRootInput offers the input's target to each panel's
// input(target), in place of the section's three field checks,
// stopping at the first that answers true.
//
// Every call goes through app/js/api.js:
//   * GET /api/drift?limit=1000&include_decided=true — and the matching
//     /api/excess and /api/stockout (the excess and stockout lists
//     additionally ask for the remedy: include_remedy=true) — for the
//     three tab lists,
//   * GET /api/auth/me for the admin role,
//   * GET /api/settings for the two queue settings,
//   * GET /api/erp-sources once with each load of the three lists (the
//     lists never wait for it) for the rows' ERP source tags and the
//     tab bar's ERP filter — only the newest answer renders, and a
//     failed read shows no tag, no filter and no error,
//   * POST /api/drift/decisions (or /api/excess, /api/stockout) to
//     record a decision,
//   * GET …/decisions?item_code=&site_code= for the selected row's
//     history, newest first — the history panel's read
//     (app/js/queue-history.js),
//   * GET /api/recommendations/by-key?item_code=&site_code= — the
//     draft PO panel's (app/js/queue-draftpo.js),
//   * GET /api/drift/export.csv (or the matching /api/excess and
//     /api/stockout) for the tab's "Download CSV" button and GET
//     /api/recommendations/export.csv for "Planning sheet (CSV)" —
//     both through Api.download (bearer token, Blob, a temporary
//     <a download> click),
//   * POST /api/replenishment/actions/draft-po — the draft PO panel's
//     (app/js/queue-draftpo.js).
//
// Every string from the API is HTML-escaped before it reaches the page.
// At 900px and below the list and detail panes stack; only the panes
// scroll, the document never does.
(function (global) {
  'use strict';

  var LIST_QUERY = 'limit=1000&include_decided=true';

  // The CSV exports the tab bar's download buttons fetch (issue #694):
  // the active tab's own list export, or the planning-parameter sheet
  // for every row. Nothing is requested until a button is clicked.
  var DOWNLOADS_BY_KIND = {
    drift: { path: '/api/drift/export.csv', filename: 'drift.csv' },
    excess: { path: '/api/excess/export.csv', filename: 'excess.csv' },
    stockout: { path: '/api/stockout/export.csv', filename: 'stockout.csv' },
  };
  var PLANNING_DOWNLOAD = {
    path: '/api/recommendations/export.csv',
    filename: 'planning-parameters.csv',
  };

  // The view's panels, by name: the view looks each up on
  // window.QueuePanels in this order; a name with no registered
  // panel is left out, and the rest of the view works without it.
  var PANEL_NAMES = ['remedy', 'reorder', 'draftPo', 'history', 'figures', 'why'];

  var KINDS = [
    {
      kind: 'drift',
      title: 'Reorder points',
      kindLabel: 'Reorder point',
      listPath: '/api/drift?' + LIST_QUERY,
      decisionsPath: '/api/drift/decisions',
      moneyField: 'money_at_stake',
      moneyLabel: 'Money at stake',
      figureLabel: 'Current \u2192 recommended',
      emptyTitle: 'No reorder points to review',
      emptyText:
        'Item-sites whose reorder point differs from the recommended one appear here after a sync, largest money at stake first.',
      snoozeMax: 90,
      actions: [],
    },
    {
      kind: 'excess',
      title: 'Excess and dead stock',
      kindLabel: 'Excess and dead stock',
      // The excess list additionally asks for the remedy
      // (issue #1335): the "Proposed action" section of the detail
      // pane is built from the row's own data — no extra request.
      listPath: '/api/excess?' + LIST_QUERY + '&include_remedy=true',
      decisionsPath: '/api/excess/decisions',
      moneyField: 'money_tied_up',
      moneyLabel: 'Money tied up',
      figureLabel: 'Excess units',
      emptyTitle: 'No excess or dead stock',
      emptyText:
        'Item-sites holding more stock than their demand justifies, or stock with no recent demand, appear here after a sync, largest money tied up first.',
      snoozeMax: 90,
      actions: [
        { value: 'stop_replenishing', label: 'Stop replenishing' },
        { value: 'reduce', label: 'Reduce' },
        { value: 'dispose', label: 'Dispose' },
      ],
    },
    {
      kind: 'stockout',
      title: 'Stockout risk',
      kindLabel: 'Stockout risk',
      // The stockout list additionally asks for the remedy
      // (issue #1315): the "Proposed remedy" section of the detail
      // pane is built from the row's own data — no extra request.
      listPath: '/api/stockout?' + LIST_QUERY + '&include_remedy=true',
      decisionsPath: '/api/stockout/decisions',
      moneyField: 'money_at_risk',
      moneyLabel: 'Money at risk',
      figureLabel: 'Chance of stockout',
      emptyTitle: 'No stockout risk',
      emptyText:
        'Item-sites likelier to run out within their lead time than their service level allows appear here after a sync, largest money at risk first.',
      snoozeMax: 30,
      actions: [
        { value: 'expedite', label: 'Expedite' },
        { value: 'raise_order', label: 'Raise order' },
        { value: 'transfer', label: 'Transfer' },
      ],
    },
  ];

  var KINDS_BY_KIND = {};
  KINDS.forEach(function (meta) {
    KINDS_BY_KIND[meta.kind] = meta;
  });

  var FILTERS = [
    { value: 'open', label: 'To decide' },
    { value: 'decided', label: 'Decided' },
    { value: 'all', label: 'All' },
  ];

  var DEFAULT_SNOOZE_DAYS = 14;

  // A queue whose lists loaded more than this long ago re-reads them
  // when it is shown again.
  var REFRESH_AFTER_MS = 300000;

  var state = {
    ready: false,
    loading: false,
    loadedAt: null, // Date.now() of the last successful load; null before the first one and after reset()
    loadError: null,
    isAdmin: false,
    kind: 'drift',
    filter: 'open',
    requireActionChoice: true, // decisions.require_action_choice, default true
    defaultFilter: 'open', // queue.default_filter, default "open"
    rows: { drift: null, excess: null, stockout: null },
    listFull: { drift: false, excess: false, stockout: false }, // issue #1600: per kind, true when the answer as received was an array of exactly 1,000 entries
    listRows: [], // the rows the list pane shows for kind + filter
    selected: null, // { item, site }
    pending: null, // { item, site } from the URL hash
    mode: 'none', // 'none' | 'dismiss' | 'snooze'
    actionDraft: null,
    reasonDraft: '',
    reasonError: false,
    snoozeDays: DEFAULT_SNOOZE_DAYS,
    postError: null,
    busy: false,
    downloadBusy: null, // 'list' | 'plan' while a download is running
    downloadError: null, // "Download failed. …" note after a failed download
    erpSources: null, // the newest applied GET /api/erp-sources answer
    erpSourceByItemSite: {}, // "item\0site" -> source code or null
    erpSourcesList: [], // [{ code, label }] the filter's sources, answer order
    erpFilter: 'all', // 'all' (All ERPs) or one listed source code
    erpSourcesSeq: 0, // bumped on every load and reset; kills stale answers
    decisionSeq: 0, // bumped on every decision save; a re-read that lands after a bump is dropped
    search: '', // the search box's text; narrows the list pane only, never the selection
  };

  var rootEl = null;

  // The panels attachPanels attached at boot, in PANEL_NAMES order,
  // and again under their names: the view calls them where it
  // handled the section.
  var attachedPanels = [];
  var attachedPanelsByName = {};

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  // The free-form item description the API may list alongside a row
  // (item_description): a non-empty string. Anything else — missing,
  // null, a number, an empty string — means "no description":
  // neither the list row nor the detail pane renders one then.
  function itemDescription(row) {
    var description = row.item_description;
    return typeof description === 'string' && description !== '' ? description : null;
  }

  var isMoney = window.Shared.isFiniteNumber;

  // Whole dollars with thousands separators: 18720.4 -> "$18,720".
  // null/undefined (the only "without money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  // Planner quantity precision tiers: whole units with en-US thousands
  // separators (10460.72 -> "10,461"), one decimal for days and months
  // of cover (12.94 -> "12.9") and two decimals for the service factor
  // k (1.987 -> "1.99"). Money keeps its whole-dollar format
  // (moneyLabel). Every tier renders null/undefined as an em dash.
  var unitCount = window.Shared.wholeNumber;

  function coverValue(value) {
    if (!isMoney(value)) {
      return '\u2014';
    }
    return value.toLocaleString('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }

  // The "#" column of the list pane: the rank number for ranked rows.
  // Only the Reorder points tab labels unranked rows by why they carry no
  // rank — "No ROP" for items the ERP has no reorder point for, "No cost"
  // for the rest (their money at stake is unknown, so there is nothing to
  // rank them by). The other tabs keep the bare dash for unranked rows.
  function rankLabel(kind, row) {
    if (isMoney(row.rank)) {
      return String(Math.round(row.rank));
    }
    if (kind !== 'drift') {
      return '\u2014';
    }
    if (row.category === 'no_reorder_point') {
      return 'No ROP';
    }
    return 'No cost';
  }

  function kindMeta(kind) {
    return KINDS_BY_KIND[kind] || KINDS[0];
  }

  function rowsFor(kind) {
    return Array.isArray(state.rows[kind]) ? state.rows[kind] : [];
  }

  function isUndecided(row) {
    return !!row && typeof row === 'object' && row.decision == null;
  }

  function hasDecision(row) {
    return !!row && typeof row === 'object' && row.decision != null;
  }

  function undecidedCount(kind) {
    var rows = erpFilterRows(rowsFor(kind));
    var count = 0;
    for (var i = 0; i < rows.length; i++) {
      if (isUndecided(rows[i])) {
        count += 1;
      }
    }
    return count;
  }

  function findRow(kind, item, site) {
    var rows = rowsFor(kind);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].item_code === item && rows[i].site_code === site) {
        return rows[i];
      }
    }
    return null;
  }

  function selectedRow() {
    if (!state.selected) {
      return null;
    }
    return findRow(state.kind, state.selected.item, state.selected.site);
  }

  // The list pane shows the rows the current kind + filter slice
  // picked. Deciding a row updates it in place (badge, tab count,
  // history) without re-slicing the list mid-triage; pressing a chip
  // or a tab re-slices it.
  function filterRows(kind, filter) {
    return sliceRows(kind, filter).filter(passesSearch);
  }

  // The rows the chip and the ERP filter leave, before the search.
  function sliceRows(kind, filter) {
    var rows = rowsFor(kind);
    if (filter === 'open') {
      rows = rows.filter(isUndecided);
    } else if (filter === 'decided') {
      rows = rows.filter(hasDecision);
    }
    return erpFilterRows(rows);
  }

  // The search text, trimmed and lower-cased for matching; a blank
  // search matches every row.
  function searchQuery() {
    return typeof state.search === 'string' ? state.search.trim().toLowerCase() : '';
  }

  // The search box narrows the list to rows whose item, site or item
  // description contains the text, case-insensitively. A row missing
  // a field, or carrying one that is not a string, matches on the
  // fields it does carry; a row that is not an object never matches
  // a non-blank search.
  function passesSearch(row) {
    var query = searchQuery();
    if (!query) {
      return true;
    }
    if (!row || typeof row !== 'object') {
      return false;
    }
    var fields = [row.item_code, row.site_code, itemDescription(row)];
    for (var i = 0; i < fields.length; i++) {
      if (typeof fields[i] === 'string' && fields[i].toLowerCase().indexOf(query) !== -1) {
        return true;
      }
    }
    return false;
  }

  // The ERP source of a row's item-site, from the newest applied
  // answer of GET /api/erp-sources (issue #1003): a non-empty source
  // code, or null — no answer yet, an answer whose sources hold
  // fewer than two entries (only with several ERPs: with one entry or
  // none the page reads as without the answer), the item-site not
  // listed in the answer, or a null source_system.
  function erpSourceOf(row) {
    if (!state.erpSources || state.erpSourcesList.length < 2 || !row) {
      return null;
    }
    var source = state.erpSourceByItemSite[row.item_code + '\u0000' + row.site_code];
    return typeof source === 'string' && source !== '' ? source : null;
  }

  function erpSourceListed(code) {
    for (var i = 0; i < state.erpSourcesList.length; i++) {
      if (state.erpSourcesList[i].code === code) {
        return true;
      }
    }
    return false;
  }

  // The ERP filter: 'all' (All ERPs) or one of the listed source
  // codes. A row passes when its item-site carries that source — a
  // row without a source (not listed, or a null source_system) passes
  // only 'all'.
  function passesErpFilter(row) {
    if (state.erpFilter === 'all' || !state.erpSources) {
      return true;
    }
    return erpSourceOf(row) === state.erpFilter;
  }

  function erpFilterRows(rows) {
    return rows.filter(passesErpFilter);
  }

  // The tag's reading: the display name for the two known sources,
  // otherwise the source code itself, always as escaped text.
  function erpLabelFor(code) {
    if (code === 'acumatica') {
      return 'Acumatica';
    }
    if (code === 'odoo') {
      return 'Odoo';
    }
    return code;
  }

  // The row's ERP tag (issue #1003): rendered only with several ERPs
  // — the same two-or-more-sources guard renderErpFilter carries,
  // so a single-source answer shows no tag in the list pane or the
  // detail pane. The reading is escaped text.
  function erpTagHtml(source) {
    if (!source || state.erpSourcesList.length < 2) {
      return '';
    }
    return (
      '<span class="q-erp-tag" data-testid="queue-erp-tag">' +
      esc(erpLabelFor(source)) +
      '</span>'
    );
  }

  function recomputeList() {
    state.listRows = filterRows(state.kind, state.filter);
  }

  function visibleRows() {
    return state.listRows;
  }

  function actionLabel(decision) {
    if (!decision || !decision.action) {
      return '';
    }
    var meta = kindMeta(state.kind);
    for (var i = 0; i < meta.actions.length; i++) {
      if (meta.actions[i].value === decision.action) {
        return meta.actions[i].label;
      }
    }
    return String(decision.action);
  }

  function actionLabelForValue(meta, value) {
    for (var i = 0; i < meta.actions.length; i++) {
      if (meta.actions[i].value === value) {
        return meta.actions[i].label;
      }
    }
    return '';
  }

  // What counts as applied, by list. Reorder points: the ERP reorder
  // point already matches the recommendation within one unit.
  // Excess and dead stock: an accepted decision whose row carries
  // decision_applied exactly true. Stockout risk: never while listed
  // — an accepted decision is applied only once the item-site is no
  // longer listed, so a listed stockout row is always outstanding.
  function isAppliedRow(row) {
    if (!row) {
      return false;
    }
    if (state.kind === 'drift') {
      var current = row.current_reorder_point;
      var recommended = row.reorder_point_units;
      return isMoney(current) && isMoney(recommended) && Math.abs(current - recommended) <= 1;
    }
    if (state.kind === 'excess') {
      return (
        !!row.decision &&
        row.decision.decision === 'accepted' &&
        row.decision_applied === true
      );
    }
    return false;
  }

  function badgeFor(row) {
    var decision = row && row.decision;
    if (!decision) {
      return { label: 'Undecided', cls: 'q-badge-undecided' };
    }
    if (decision.decision === 'accepted') {
      if (isAppliedRow(row)) {
        var appliedLabel = actionLabel(decision);
        return {
          label: appliedLabel ? 'Applied \u00b7 ' + appliedLabel : 'Applied',
          cls: 'q-badge-applied',
        };
      }
      var label = actionLabel(decision);
      return {
        label: label ? 'Accepted \u00b7 ' + label : 'Accepted',
        cls: 'q-badge-accepted',
      };
    }
    if (decision.decision === 'dismissed') {
      return { label: 'Dismissed', cls: 'q-badge-dismissed' };
    }
    if (decision.decision === 'snoozed') {
      return { label: 'Snoozed', cls: 'q-badge-snoozed' };
    }
    return { label: String(decision.decision), cls: 'q-badge-undecided' };
  }

  // The kind's key figure column of the list pane.
  function figureText(kind, row) {
    if (kind === 'drift') {
      var current = isMoney(row.current_reorder_point)
        ? unitCount(row.current_reorder_point)
        : 'not set';
      return current + ' \u2192 ' + unitCount(row.reorder_point_units);
    }
    if (kind === 'excess') {
      return unitCount(row.excess_units) + ' units';
    }
    return isMoney(row.p_stockout) ? Math.round(row.p_stockout * 100) + '%' : '\u2014';
  }

  // Today + n days as YYYY-MM-DD on the UTC calendar: the server
  // checks a snooze against its own date, the UTC one, which the
  // Exceptions view's snooze counts from too.
  function snoozeDate(days) {
    var date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    function pad(value) {
      return (value < 10 ? '0' : '') + value;
    }
    return (
      date.getUTCFullYear() +
      '-' +
      pad(date.getUTCMonth() + 1) +
      '-' +
      pad(date.getUTCDate())
    );
  }

  function snoozeOptions(meta) {
    var options = [7, 14];
    if (meta.snoozeMax !== 7 && meta.snoozeMax !== 14) {
      options.push(meta.snoozeMax);
    }
    return options;
  }

  /* ------------------------------ rendering ---------------------------- */

  function queueActive() {
    var active = document.querySelector('.view.is-active');
    return !!active && active.getAttribute('data-view') === 'queue';
  }

  // What the last full render put on screen: the list the list pane
  // shows, keyed by the three things that slice it (tab, decision
  // filter, ERP filter), and the row the detail pane shows, keyed by
  // its item and site. A re-render carries a pane's scroll forward
  // only when the pane's new content is the one already on screen —
  // compared against these, because the action that re-renders has
  // moved the state by the time render runs. Null before the first
  // full render and after reset(); the loading and error panes never
  // touch them.
  var onScreenList = null;
  var onScreenRow = null;

  function listKey() {
    return state.kind + '\u0000' + state.filter + '\u0000' + state.erpFilter;
  }

  function detailKey() {
    var row = selectedRow();
    return row ? row.item_code + '\u0000' + row.site_code : '';
  }

  function render() {
    if (!rootEl) {
      return;
    }
    if (!state.ready) {
      rootEl.innerHTML = renderLoadingOrError();
      return;
    }
    var focus = captureFocus();
    var oldList = rootEl.querySelector('.q-list-body');
    var oldDetail = rootEl.querySelector('.q-detail');
    // The old panes are detached by the rebuild below, and a detached
    // element's scroll reads as 0 — capture it before the swap.
    var oldListTop = oldList ? oldList.scrollTop : 0;
    var oldDetailTop = oldDetail ? oldDetail.scrollTop : 0;
    var meta = kindMeta(state.kind);
    rootEl.innerHTML =
      '<div class="q-bar">' +
        '<div class="q-tabs" role="tablist" aria-label="Recommendation lists">' +
          renderTabs() +
        '</div>' +
        '<div class="q-chips" role="group" aria-label="Decision filter">' +
          renderChips() +
        '</div>' +
        renderSearch() +
        renderErpFilter() +
        '<div class="q-downloads">' +
          renderDownloads() +
        '</div>' +
      '</div>' +
      '<div class="q-split">' +
        '<section class="q-list" aria-label="' + esc(meta.title) + ' rows">' +
          (state.listFull[state.kind] ? listCutHtml() : '') +
          '<div class="q-list-body' +
          (visibleRows().length === 0 ? ' is-empty' : '') +
          '">' +
          renderListBody() +
          '</div>' +
        '</section>' +
        '<aside class="q-detail" aria-label="Selected row">' +
          renderDetail() +
        '</aside>' +
      '</div>';
    var list = rootEl.querySelector('.q-list-body');
    if (list) {
      if (oldList && onScreenList !== null && onScreenList === listKey()) {
        list.scrollTop = oldListTop;
      }
      onScreenList = listKey();
    }
    var detail = rootEl.querySelector('.q-detail');
    if (detail) {
      var rowKey = detailKey();
      if (oldDetail && onScreenRow !== null && onScreenRow === rowKey) {
        detail.scrollTop = oldDetailTop;
      }
      onScreenRow = rowKey;
    }
    restoreFocus(focus);
  }

  // The control holding the keyboard focus inside the view, by the
  // name that survives a rebuild: its id, or the data attributes that
  // name it (data-kind, data-filter, data-action, or a row's
  // data-item and data-site), or the ERP filter's select. A control
  // with an id also keeps its caret, selectionStart and selectionEnd,
  // when the browser reports them as numbers. Null when the focus is
  // on the document or on an un-named control.
  function captureFocus() {
    var active = document.activeElement;
    if (!active || !rootEl || !rootEl.contains(active) || !active.hasAttribute) {
      return null;
    }
    if (active.id) {
      var focus = { id: active.id };
      if (typeof active.selectionStart === 'number') {
        focus.selectionStart = active.selectionStart;
      }
      if (typeof active.selectionEnd === 'number') {
        focus.selectionEnd = active.selectionEnd;
      }
      return focus;
    }
    if (active.hasAttribute('data-kind')) {
      return {
        name: 'data-kind',
        value: active.getAttribute('data-kind'),
        name2: null,
        value2: null,
      };
    }
    if (active.hasAttribute('data-filter')) {
      return {
        name: 'data-filter',
        value: active.getAttribute('data-filter'),
        name2: null,
        value2: null,
      };
    }
    if (active.hasAttribute('data-action')) {
      return {
        name: 'data-action',
        value: active.getAttribute('data-action'),
        name2: null,
        value2: null,
      };
    }
    if (active.hasAttribute('data-item') && active.hasAttribute('data-site')) {
      return {
        name: 'data-item',
        value: active.getAttribute('data-item'),
        name2: 'data-site',
        value2: active.getAttribute('data-site'),
      };
    }
    if (
      active.hasAttribute('data-testid') &&
      active.getAttribute('data-testid') === 'queue-erp-filter'
    ) {
      return { erp: true };
    }
    return null;
  }

  // After a rebuild, put the focus back on the control it was on —
  // found by the same name, and left alone when the control is gone
  // or now disabled. preventScroll keeps the pane scrolls the rebuild
  // just placed.
  function restoreFocus(focus) {
    if (!focus || !rootEl) {
      return;
    }
    var node = null;
    if (focus.id) {
      node = document.getElementById(focus.id);
      if (node && !rootEl.contains(node)) {
        node = null;
      }
    } else if (focus.erp) {
      node = rootEl.querySelector('select[data-testid="queue-erp-filter"]');
    } else {
      node = findNamedControl(focus);
    }
    if (node && !node.disabled) {
      node.focus({ preventScroll: true });
      if (
        (typeof focus.selectionStart === 'number' ||
          typeof focus.selectionEnd === 'number') &&
        typeof node.setSelectionRange === 'function'
      ) {
        var length =
          typeof node.value === 'string' ? node.value.length : Infinity;
        var start =
          typeof focus.selectionStart === 'number'
            ? Math.min(Math.max(0, focus.selectionStart), length)
            : typeof focus.selectionEnd === 'number'
              ? Math.min(Math.max(0, focus.selectionEnd), length)
              : 0;
        var end =
          typeof focus.selectionEnd === 'number'
            ? Math.min(Math.max(start, focus.selectionEnd), length)
            : start;
        try {
          node.setSelectionRange(start, end);
        } catch (selectionError) {
          // A control that reports a caret but refuses a range keeps
          // the focus the rebuild just placed.
        }
      }
    }
  }

  // Focus a control by id, when the rebuilt view holds it and it is
  // enabled. preventScroll leaves the pane scrolls the rebuild placed.
  function focusControlById(id) {
    if (!id || !rootEl) {
      return;
    }
    var node = document.getElementById(id);
    if (node && rootEl.contains(node) && !node.disabled) {
      node.focus({ preventScroll: true });
    }
  }

  // Scroll just far enough for the form to stand whole in the detail
  // pane: block 'nearest' leaves the pane where it is when the form
  // already fits.
  function scrollFormIntoView(formSelector) {
    if (!rootEl) {
      return;
    }
    var form = rootEl.querySelector(formSelector);
    if (form && typeof form.scrollIntoView === 'function') {
      form.scrollIntoView({ block: 'nearest' });
    }
  }

  // Focus the duration option the snooze form is showing as chosen.
  function focusChosenSnoozeDuration() {
    if (!rootEl) {
      return;
    }
    var options = rootEl.querySelectorAll('.q-snooze-options [data-days]');
    for (var i = 0; i < options.length; i++) {
      if (options[i].getAttribute('data-days') === String(state.snoozeDays)) {
        if (!options[i].disabled) {
          options[i].focus({ preventScroll: true });
        }
        return;
      }
    }
  }

  // Put the focus on the decided row, for the next Tab to lead on to
  // the next row — only when nothing on the page has the focus and
  // the queue is the screen shown, so a planner who has moved on
  // keeps their focus.
  function focusDecidedRow(item, site) {
    if (!rootEl || !queueActive() || document.activeElement !== document.body) {
      return;
    }
    var nodes = rootEl.querySelectorAll('.q-row');
    for (var i = 0; i < nodes.length; i++) {
      if (
        nodes[i].getAttribute('data-item') === item &&
        nodes[i].getAttribute('data-site') === site
      ) {
        nodes[i].focus({ preventScroll: true });
        return;
      }
    }
  }

  // Put the focus back on the button that sent a refused decision —
  // only when nothing on the page has the focus and the queue is the
  // screen shown, for the same reason as focusDecidedRow.
  function focusDecisionSender(id) {
    if (!id || !rootEl || !queueActive() || document.activeElement !== document.body) {
      return;
    }
    var node = document.getElementById(id);
    if (node && rootEl.contains(node) && !node.disabled) {
      node.focus({ preventScroll: true });
    }
  }

  // The rebuilt control a data attribute named, walked by attribute
  // so a hostile item or site code can never break a selector.
  function findNamedControl(focus) {
    var nodes = rootEl.querySelectorAll('[' + focus.name + ']');
    for (var i = 0; i < nodes.length; i++) {
      if (
        nodes[i].getAttribute(focus.name) !== focus.value ||
        (focus.name2 !== null && nodes[i].getAttribute(focus.name2) !== focus.value2)
      ) {
        continue;
      }
      return nodes[i];
    }
    return null;
  }

  function renderTabs() {
    return KINDS.map(function (meta) {
      var on = meta.kind === state.kind;
      return (
        '<button type="button" role="tab" class="q-tab' + (on ? ' is-on' : '') + '" ' +
        'aria-selected="' + (on ? 'true' : 'false') + '" data-kind="' + esc(meta.kind) + '">' +
        esc(meta.title) +
        ' <span class="q-tab-count">' + undecidedCount(meta.kind) + '</span>' +
        '</button>'
      );
    }).join('');
  }

  function renderChips() {
    return FILTERS.map(function (filter) {
      var on = filter.value === state.filter;
      return (
        '<button type="button" class="q-chip' + (on ? ' is-on' : '') + '" ' +
        'aria-pressed="' + (on ? 'true' : 'false') + '" data-filter="' + esc(filter.value) + '">' +
        esc(filter.label) +
        '</button>'
      );
    }).join('');
  }

  function renderDownloads() {
    var html =
      '<button type="button" class="btn btn-secondary q-download" ' +
      'data-testid="queue-download"' +
      (state.downloadBusy === 'list' ? ' disabled' : '') +
      '>Download CSV</button>' +
      '<button type="button" class="btn btn-secondary q-download-plan" ' +
      'data-testid="queue-download-plan"' +
      (state.downloadBusy === 'plan' ? ' disabled' : '') +
      '>Planning sheet (CSV)</button>';
    if (state.downloadError) {
      html +=
        '<span class="q-download-msg" data-testid="queue-download-msg" role="status">' +
        esc(state.downloadError) +
        '</span>';
    }
    return html;
  }

  // The search box of the tab bar, right after the chips: the
  // planner's text lives in module state, so a full render restores
  // it (and, through the focus capture, the caret). Typing itself
  // re-slices only the list body — see onSearchInput.
  function renderSearch() {
    return (
      '<div class="q-search">' +
        '<input id="q-search" class="q-search-input" data-testid="queue-search" ' +
        'type="search" aria-label="Search rows" ' +
        'placeholder="Search item, site or description" ' +
        'value="' + esc(state.search) + '" autocomplete="off" spellcheck="false">' +
      '</div>'
    );
  }

  // The ERP filter of the tab bar (issue #1003): a select with
  // "All ERPs" first and then one option per source, in the answer's
  // order — rendered only when the newest applied answer's sources
  // hold two or more entries (one entry or none, the answer still
  // out, or a failed read renders nothing at all). The chosen value
  // lives in module state, so it survives every re-render, and is
  // cleared on sign-out.
  function renderErpFilter() {
    if (!state.erpSources || state.erpSourcesList.length < 2) {
      return '';
    }
    var options = '<option value="all">All ERPs</option>';
    for (var i = 0; i < state.erpSourcesList.length; i++) {
      var source = state.erpSourcesList[i];
      options +=
        '<option value="' +
        esc(source.code) +
        '"' +
        (source.code === state.erpFilter ? ' selected' : '') +
        '>' +
        esc(source.label) +
        '</option>';
    }
    return (
      '<select class="q-erp-filter" data-testid="queue-erp-filter" ' +
      'aria-label="ERP filter">' + options + '</select>'
    );
  }

  function renderHead() {
    var meta = kindMeta(state.kind);
    return (
      '<div class="q-row-head">' +
        '<span class="q-h-rank">#</span>' +
        '<span class="q-h-item">Item \u00b7 site</span>' +
        '<span class="q-h-figure">' + esc(meta.figureLabel) + '</span>' +
        '<span class="q-h-money">' + esc(meta.moneyLabel) + '</span>' +
        '<span class="q-h-badge">Decision</span>' +
      '</div>'
    );
  }

  function rowHtml(row) {
    var meta = kindMeta(state.kind);
    var badge = badgeFor(row);
    var selected =
      !!state.selected &&
      state.selected.item === row.item_code &&
      state.selected.site === row.site_code;
    var description = itemDescription(row);
    return (
      '<button type="button" class="q-row' + (selected ? ' is-selected' : '') + '" ' +
      (selected ? 'aria-current="true" ' : '') +
      'data-item="' + esc(row.item_code) + '" data-site="' + esc(row.site_code) + '">' +
        '<span class="q-rank' +
        (state.kind === 'drift' && !isMoney(row.rank) ? ' is-unranked' : '') +
        '">' +
        rankLabel(state.kind, row) +
        '</span>' +
        '<span class="q-item-cell">' +
          '<span class="q-item-line">' +
            '<span class="q-item-site">' +
            esc(row.item_code) +
            ' \u00b7 ' +
            esc(row.site_code) +
            '</span>' +
            erpTagHtml(erpSourceOf(row)) +
          '</span>' +
          (description ? '<span class="q-item-desc">' + esc(description) + '</span>' : '') +
        '</span>' +
        '<span class="q-figure">' + esc(figureText(state.kind, row)) + '</span>' +
        '<span class="q-money">' + esc(moneyLabel(row[meta.moneyField])) + '</span>' +
        '<span class="q-row-badge"><span class="badge ' + badge.cls + '">' + esc(badge.label) + '</span></span>' +
      '</button>'
    );
  }

  // The cut line of the list pane (issue #1600): the server lists at
  // most 1,000 rows, so a full answer means the list may hold more
  // than what loaded. It shows while that kind is the active tab,
  // directly before the list body, and does not depend on the
  // decision filter chips or the ERP filter: it describes what was
  // loaded, not what the filters show.
  function listCutHtml() {
    return (
      '<p class="q-list-cut" data-testid="queue-list-cut" role="status">' +
      'Showing the first 1,000 rows of this list. There may be more.' +
      '</p>'
    );
  }

  // The list pane's empty state: Shared.emptyStateHtml's markup
  // (the class empty-state, the test id queue-empty) under the
  // column header, in place of a row. What it says depends on why
  // the list is empty — the first case that holds wins:
  //   * the tab's list has no row at all, whatever the chip and the
  //     ERP filter — the tab's own emptyTitle and emptyText, and no
  //     link;
  //   * the list has rows, but none from the chosen ERP — "No rows
  //     from this ERP", and no link;
  //   * the chip is To decide — "Nothing to decide", with a link to
  //     #/log reading "Open the Decision log";
  //   * the chip is Decided — "No decisions yet", and no link.
  function emptyListHtml() {
    var meta = kindMeta(state.kind);
    var rows = rowsFor(state.kind);
    if (!rows.length) {
      return window.Shared.emptyStateHtml({
        title: meta.emptyTitle,
        text: meta.emptyText,
        testid: 'queue-empty',
      });
    }
    // The search is what emptied the list only when the chip and the
    // ERP filter leave rows without it.
    if (searchQuery() && sliceRows(state.kind, state.filter).length) {
      return window.Shared.emptyStateHtml({
        title: 'No matching rows',
        text:
          'No row of this list matches "' +
          state.search.trim() +
          '". Clear the search to see the list again.',
        testid: 'queue-empty',
      });
    }
    var fromChosenErp = false;
    for (var i = 0; i < rows.length; i++) {
      if (passesErpFilter(rows[i])) {
        fromChosenErp = true;
        break;
      }
    }
    if (!fromChosenErp) {
      return window.Shared.emptyStateHtml({
        title: 'No rows from this ERP',
        text: 'None of the rows in this list come from this ERP; choose All ERPs to see every row.',
        testid: 'queue-empty',
      });
    }
    if (state.filter === 'open') {
      return window.Shared.emptyStateHtml({
        title: 'Nothing to decide',
        text: 'Every row in this list has a decision; rows a later sync finds appear here.',
        link: { href: '#/log', label: 'Open the Decision log' },
        testid: 'queue-empty',
      });
    }
    return window.Shared.emptyStateHtml({
      title: 'No decisions yet',
      text: 'Rows accepted, dismissed or snoozed in this list appear here.',
      testid: 'queue-empty',
    });
  }

  function renderListBody() {
    var rows = visibleRows();
    if (!rows.length) {
      return renderHead() + emptyListHtml();
    }
    var dividerIndex = -1;
    var dividerCount = 0;
    if (state.kind === 'drift') {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].category === 'no_reorder_point') {
          dividerCount += 1;
          if (dividerIndex === -1) {
            dividerIndex = i;
          }
        }
      }
    }
    var parts = [renderHead()];
    for (var j = 0; j < rows.length; j++) {
      if (j === dividerIndex) {
        parts.push(unrankedGroupHtml(dividerCount));
      }
      parts.push(rowHtml(rows[j]));
    }
    return parts.join('');
  }

  // The divider before the first unranked row of the Reorder points list:
  // a full-width group label — not a .q-row, and (see .q-group in
  // app.css) not focusable and not selectable.
  function unrankedGroupHtml(count) {
    return (
      '<div class="q-group">' +
      'Not ranked: no reorder point in the ERP (' + count + ')' +
      '</div>'
    );
  }

  function renderDetail() {
    var row = selectedRow();
    if (!row) {
      return (
        '<div class="q-detail-inner">' +
        '<p class="q-detail-empty">Pick a row to see why it is listed and to decide.</p>' +
        '</div>'
      );
    }
    var meta = kindMeta(state.kind);
    var badge = badgeFor(row);
    var rank = '';
    if (isMoney(row.rank)) {
      rank = ' \u00b7 rank ' + Math.round(row.rank);
    } else if (row.category === 'no_reorder_point') {
      rank = ' \u00b7 not ranked';
    }
    return (
      '<div class="q-detail-inner">' +
        '<header class="q-detail-head">' +
          '<span class="q-detail-kind">' + esc(meta.kindLabel) + esc(rank) + '</span>' +
          '<h2 class="q-detail-title">' + esc(row.item_code) + '</h2>' +
          (itemDescription(row)
            ? '<p class="q-detail-desc">' + esc(itemDescription(row)) + '</p>'
            : '') +
          '<span class="q-detail-site">site ' +
          esc(row.site_code) +
          erpTagHtml(erpSourceOf(row)) +
          '</span>' +
        '</header>' +
        panelHtml('figures') +
        panelHtml('remedy') +
        renderDecisionBlock(row, badge) +
        panelHtml('why') +
        panelHtml('reorder') +
        panelHtml('draftPo') +
      '</div>'
    );
  }

  function renderDecisionBlock(row, badge) {
    var parts = [
      '<section class="q-decision" aria-label="Decision">',
      '<header class="q-decision-head"><h3>Decision</h3>' +
        '<span class="badge ' + badge.cls + '">' + esc(badge.label) + '</span>' +
        '</header>',
    ];
    if (state.kind === 'excess' && isAppliedRow(row)) {
      parts.push(
        '<p class="q-decision-note" data-testid="queue-applied-note">' +
          'The ERP no longer buys this item for this site. The stock that is left keeps it on this list.' +
          '</p>'
      );
    }
    if (state.isAdmin) {
      parts.push(renderDecisionControls());
    }
    if (state.postError) {
      parts.push('<p class="q-post-error" role="alert">' + esc(state.postError) + '</p>');
    }
    parts.push(panelHtml('history'));
    parts.push('</section>');
    return parts.join('');
  }

  function renderDecisionControls() {
    var meta = kindMeta(state.kind);
    var parts = [];
    if (state.mode === 'none') {
      if (meta.actions.length) {
        parts.push(
          '<div class="q-action-pick" role="group" aria-label="Accept with an action">'
        );
        meta.actions.forEach(function (action) {
          var on = state.actionDraft === action.value;
          parts.push(
            '<button type="button" class="q-option' + (on ? ' is-on' : '') + '" ' +
            'aria-pressed="' + (on ? 'true' : 'false') + '" data-action="' + esc(action.value) + '">' +
            esc(action.label) +
            '</button>'
          );
        });
        parts.push('</div>');
      }
      var acceptLabel =
        meta.kind === 'drift'
          ? 'Accept new reorder point'
          : 'Accept: ' + (actionLabelForValue(meta, state.actionDraft) || 'choose an action');
      // No action pressed (decisions.require_action_choice): the button
      // is disabled and reads "Accept: choose an action"; pressing an
      // action enables it as "Accept: <action label>".
      var needsChoice = meta.actions.length > 0 && !state.actionDraft;
      parts.push(
        '<div class="q-decision-buttons">' +
          '<button type="button" class="btn btn-primary" id="q-accept"' +
            (state.busy || needsChoice ? ' disabled' : '') + '>' + esc(acceptLabel) + '</button>' +
          '<button type="button" class="btn btn-secondary" id="q-dismiss"' +
            (state.busy ? ' disabled' : '') + '>Dismiss</button>' +
          '<button type="button" class="btn btn-secondary" id="q-snooze"' +
            (state.busy ? ' disabled' : '') + '>Snooze</button>' +
        '</div>'
      );
    } else if (state.mode === 'dismiss') {
      parts.push(
        '<div class="q-dismiss">' +
          '<label class="q-field-label" for="q-reason">Why dismiss? A reason is required.</label>' +
          '<textarea id="q-reason" class="q-reason" rows="3" ' +
            'placeholder="e.g. seasonal stock, strategic spare">' +
            esc(state.reasonDraft) +
          '</textarea>' +
          '<div class="q-decision-buttons">' +
            '<button type="button" class="btn btn-primary" id="q-dismiss-confirm"' +
              (state.busy ? ' disabled' : '') + '>Dismiss row</button>' +
            '<button type="button" class="btn btn-secondary" id="q-dismiss-cancel">Cancel</button>' +
          '</div>' +
          (state.reasonError
            ? '<span class="q-post-error q-reason-error" role="alert">Add a reason before dismissing.</span>'
            : '') +
        '</div>'
      );
    } else if (state.mode === 'snooze') {
      parts.push(
        '<div class="q-snooze">' +
          '<span class="q-field-label">Snooze until (at most ' + meta.snoozeMax + ' days)</span>' +
          '<div class="q-snooze-options" role="group" aria-label="Snooze duration">' +
          snoozeOptions(meta)
            .map(function (days) {
              var on = state.snoozeDays === days;
              return (
                '<button type="button" class="q-option' + (on ? ' is-on' : '') + '" ' +
                'aria-pressed="' + (on ? 'true' : 'false') + '" data-days="' + days + '">' +
                days + ' days</button>'
              );
            })
            .join('') +
          '</div>' +
          '<div class="q-decision-buttons">' +
            '<button type="button" class="btn btn-primary" id="q-snooze-confirm"' +
              (state.busy ? ' disabled' : '') + '>Snooze row</button>' +
            '<button type="button" class="btn btn-secondary" id="q-snooze-cancel">Cancel</button>' +
          '</div>' +
        '</div>'
      );
    }
    return parts.join('');
  }

  function renderLoadingOrError() {
    if (!state.loading && state.loadError) {
      return (
        '<div class="q-error" role="alert">' +
          '<p class="q-error-msg">' +
            esc(window.Shared.loadErrorText('the work queue', state.loadError)) +
          '</p>' +
          '<button type="button" class="btn btn-secondary" id="q-retry">Retry</button>' +
        '</div>'
      );
    }
    var rows = '';
    for (var i = 0; i < 6; i++) {
      rows += '<span class="skel skel-q-row" aria-hidden="true"></span>';
    }
    return (
      '<div class="q-bar" aria-hidden="true">' +
        '<span class="skel skel-q-bar"></span>' +
      '</div>' +
      '<div class="q-split">' +
        '<section class="q-list" aria-label="Rows">' +
          '<div class="q-list-body">' + rows + '</div>' +
        '</section>' +
        '<aside class="q-detail">' +
          '<div class="q-detail-inner" aria-hidden="true">' +
            '<span class="skel skel-line"></span>' +
            '<span class="skel skel-value"></span>' +
            '<span class="skel skel-figures"></span>' +
          '</div>' +
        '</aside>' +
      '</div>'
    );
  }

  /* -------------------------------- data -------------------------------- */

  // The three kinds' list answers: an array of row objects. A list
  // element that is not an object (a null the server may list, an
  // array or a scalar) is dropped — the queue renders the rows it has
  // and a null list element never crashes the render.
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

  // The settings the queue applies on load (GET /api/settings). Only a
  // well-formed entry with a value the queue understands is applied;
  // anything else (missing, huge, non-boolean, off-enum, NUL bytes)
  // leaves the default in place.
  function applySettings(entries) {
    if (!Array.isArray(entries)) {
      return;
    }
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      if (entry.key === 'decisions.require_action_choice') {
        if (entry.value === true || entry.value === false) {
          state.requireActionChoice = entry.value;
        }
      } else if (entry.key === 'queue.default_filter') {
        if (entry.value === 'open' || entry.value === 'decided' || entry.value === 'all') {
          state.defaultFilter = entry.value;
        }
      }
    }
  }

  // The answer of GET /api/erp-sources (issue #1003). Only a
  // well-formed payload is applied: the sources with a non-empty
  // source code feed the filter's options, and the item-sites'
  // (item_code, site_code) pairs feed the rows' tags. With fewer than
  // two source entries nothing is applied — one entry or none reads
  // as no answer at all: no tag, no filter. A malformed answer never
  // errors and never changes the page.
  function applyErpSources(payload) {
    var byItemSite = {};
    var list = [];
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
      var itemSites = Array.isArray(payload.item_sites) ? payload.item_sites : [];
      for (var i = 0; i < itemSites.length; i++) {
        var entry = itemSites[i];
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          continue;
        }
        var item = typeof entry.item_code === 'string' ? entry.item_code : '';
        var site = typeof entry.site_code === 'string' ? entry.site_code : '';
        if (item === '' || site === '') {
          continue;
        }
        var source =
          typeof entry.source_system === 'string' && entry.source_system !== ''
            ? entry.source_system
            : null;
        byItemSite[item + '\u0000' + site] = source;
      }
      var sources = Array.isArray(payload.sources) ? payload.sources : [];
      for (var j = 0; j < sources.length; j++) {
        var src = sources[j];
        var code =
          src && typeof src === 'object' && !Array.isArray(src) && typeof src.source_system === 'string'
            ? src.source_system
            : '';
        if (code !== '') {
          list.push({ code: code, label: erpLabelFor(code) });
        }
      }
    }
    if (list.length < 2) {
      // Only with several ERPs: one entry or none means no tag and no
      // filter — the page reads exactly as it does without the
      // answer.
      clearErpSources();
      return;
    }
    state.erpSources = payload;
    state.erpSourceByItemSite = byItemSite;
    state.erpSourcesList = list;
    if (state.erpFilter !== 'all' && !erpSourceListed(state.erpFilter)) {
      state.erpFilter = 'all';
    }
    recomputeList();
  }

  // Drop the applied answer — a failed read, or an answer with fewer
  // than two sources: the tags and the filter vanish and the filter
  // falls back to "All ERPs". The page reads as it does today, with
  // no error.
  function clearErpSources() {
    state.erpSources = null;
    state.erpSourceByItemSite = {};
    state.erpSourcesList = [];
    if (state.erpFilter !== 'all') {
      state.erpFilter = 'all';
      recomputeList();
    }
  }

  function startLoad() {
    if (state.loading) {
      return;
    }
    // The first load opens the queue on the stored default filter; a
    // re-read of an already-ready queue keeps the tab and the chip the
    // planner left pressed.
    var firstLoad = !state.ready;
    var decisionSeq = state.decisionSeq;
    state.loading = true;
    state.loadError = null;
    render();
    var meCall = global.Api.get('/api/auth/me')
      .then(function (me) {
        state.isAdmin = window.Shared.isAdmin(me);
        return null;
      })
      .catch(function () {
        // A 401 already restarted the sign-in flow in api.js; any other
        // failure leaves the queue read-only.
        state.isAdmin = false;
        return null;
      });
    // The ERP sources (issue #1003): fetched once with the three
    // lists, but the lists never wait for it — it is not part of the
    // Promise.all. The sequence guard renders only the newest answer
    // (a sign-out or a newer load supersedes it); a failed read leaves
    // the page exactly as it reads without sources: no tag, no filter,
    // no error.
    state.erpSourcesSeq += 1;
    var erpSeq = state.erpSourcesSeq;
    global.Api.get('/api/erp-sources').then(
      function (payload) {
        if (erpSeq !== state.erpSourcesSeq) {
          return;
        }
        applyErpSources(payload);
        if (state.mode === 'none') {
          render();
        }
      },
      function () {
        if (erpSeq !== state.erpSourcesSeq) {
          return;
        }
        clearErpSources();
        if (state.mode === 'none') {
          render();
        }
      }
    );
    var calls = [
      meCall,
      // Settings never block the load: a failed read keeps the defaults
      // (choice required, To decide) — the queue still loads.
      global.Api.get('/api/settings').then(
        function (entries) {
          applySettings(entries);
        },
        function () {}
      ),
      global.Api.get(KINDS[0].listPath),
      global.Api.get(KINDS[1].listPath),
      global.Api.get(KINDS[2].listPath),
    ];
    Promise.all(calls).then(
      function (results) {
        if (!firstLoad && (decisionSeq !== state.decisionSeq || state.busy || state.mode !== 'none')) {
          // A decision saved, or a form opened, while the re-read was out makes its answer stale: drop it, leave the lists, the selection, the open form and loadedAt untouched, so a later stale activation re-reads.
          state.loading = false;
          return;
        }
        // issue #1600: a list is full when its answer as received is
        // an array of exactly 1,000 entries — counted before asRows
        // drops anything, and re-decided on every load.
        state.listFull = {
          drift: Array.isArray(results[2]) && results[2].length === 1000,
          excess: Array.isArray(results[3]) && results[3].length === 1000,
          stockout: Array.isArray(results[4]) && results[4].length === 1000,
        };
        state.rows = {
          drift: asRows(results[2]),
          excess: asRows(results[3]),
          stockout: asRows(results[4]),
        };
        state.loading = false;
        state.ready = true;
        state.loadedAt = Date.now();
        if (firstLoad) {
          // queue.default_filter: the chip the queue opens with. The
          // chips are absent while the skeleton shows, so no chip can
          // have been pressed yet — the stored value wins on a fresh
          // load. A re-read never resets the chip.
          state.filter = state.defaultFilter;
        }
        recomputeList();
        resolveSelection();
      },
      function (error) {
        state.loading = false;
        if (firstLoad) {
          state.loadError =
            error && error.message ? error.message : 'the server could not be reached';
          render();
        }
        // A failed re-read leaves the lists on screen as they are, with
        // no error: loadedAt stays stale, so a later stale activation
        // tries again.
      }
    );
  }

  // Apply the URL hash to the queue state: ?kind=… picks the tab, and
  // ?item=…&site=… marks the row to select once the lists are in hand.
  function applyUrl() {
    var hash = global.location.hash || '';
    var queryIndex = hash.indexOf('?');
    if (queryIndex === -1) {
      return;
    }
    var params = new URLSearchParams(hash.slice(queryIndex + 1));
    var kind = params.get('kind');
    if (kind && KINDS_BY_KIND[kind] && kind !== state.kind) {
      state.kind = kind;
      state.selected = null;
      state.mode = 'none';
      state.postError = null;
      state.reasonError = false;
      state.reasonDraft = '';
      recomputeList();
    }
    var item = params.get('item');
    var site = params.get('site');
    if (item && site) {
      state.pending = { item: item, site: site };
    }
  }

  function defaultActionDraft() {
    var meta = kindMeta(state.kind);
    if (!meta.actions.length) {
      return null;
    }
    // decisions.require_action_choice (the default) opens the pane with
    // no action pressed; only the explicit false pre-selects the first
    // action, as before.
    if (state.requireActionChoice) {
      return null;
    }
    return meta.actions[0].value;
  }

  // Choose the selected row: the URL's row when it exists (clearing
  // the search, switching the decision filter to All and the ERP
  // filter to All ERPs when one of them would hide it, and centring
  // the row in the drawn list),
  // else the current selection when it is still valid, else the first
  // row of the current filter (or of every row when the filter is empty).
  function resolveSelection() {
    state.actionDraft = defaultActionDraft();
    if (state.pending) {
      var target = findRow(state.kind, state.pending.item, state.pending.site);
      state.pending = null;
      if (target) {
        state.selected = { item: target.item_code, site: target.site_code };
        if (!passesSearch(target)) {
          state.search = '';
          recomputeList();
        }
        if (
          state.filter !== 'all' &&
          !visibleRows().some(function (row) {
            return row === target;
          })
        ) {
          state.filter = 'all';
          recomputeList();
        }
        if (
          state.erpFilter !== 'all' &&
          !visibleRows().some(function (row) {
            return row === target;
          })
        ) {
          state.erpFilter = 'all';
          recomputeList();
        }
        loadPanels(target.item_code, target.site_code);
        render();
        showRowInList(target.item_code, target.site_code);
        return;
      }
    }
    var row = selectedRow();
    if (row) {
      loadPanels(row.item_code, row.site_code);
      render();
      return;
    }
    selectFirstVisible();
  }

  // Centre the drawn row in the list pane, walked by attribute so a
  // hostile item or site code can never break a selector; a row the
  // drawn list does not hold stands nowhere.
  function showRowInList(item, site) {
    if (!rootEl || typeof window.Shared.showRow !== 'function') {
      return;
    }
    var list = rootEl.querySelector('.q-list-body');
    if (!list) {
      return;
    }
    var nodes = rootEl.querySelectorAll('.q-row');
    for (var i = 0; i < nodes.length; i++) {
      if (
        nodes[i].getAttribute('data-item') === item &&
        nodes[i].getAttribute('data-site') === site
      ) {
        window.Shared.showRow(list, nodes[i]);
        return;
      }
    }
  }

  function selectFirstVisible() {
    var rows = visibleRows();
    var pick = null;
    if (rows.length) {
      pick = rows[0];
    } else {
      // No row shows: the first row the chip and the ERP filter leave
      // when only the search hides them, else the tab's first row.
      var hidden = sliceRows(state.kind, state.filter);
      var all = hidden.length ? hidden : rowsFor(state.kind);
      if (all.length) {
        pick = all[0];
      }
    }
    state.actionDraft = defaultActionDraft();
    if (pick) {
      state.selected = { item: pick.item_code, site: pick.site_code };
      loadPanels(pick.item_code, pick.site_code);
      render();
    } else {
      state.selected = null;
      clearPanels();
      render();
    }
  }

  /* -------------------------------- panels ------------------------------ */

  // The detail pane's panels, in PANEL_NAMES order, attach at boot
  // with one host object — the view's rootEl, render, selectedRow
  // and coverValue, and five functions answering the view's isAdmin,
  // kind, actionButtonLabel, mode and decisionsPath; a name with no
  // registered panel, or a panel without the seven functions attach,
  // render, load, clear, reset, click and input, is left out, and the
  // rest of the view works without it.
  function attachPanels() {
    window.QueuePanels = window.QueuePanels || {};
    var host = {
      rootEl: rootEl,
      render: render,
      selectedRow: selectedRow,
      coverValue: coverValue,
      isAdmin: function () {
        return state.isAdmin;
      },
      kind: function () {
        return state.kind;
      },
      actionButtonLabel: function (value) {
        return actionLabelForValue(kindMeta(state.kind), value);
      },
      mode: function () {
        return state.mode;
      },
      decisionsPath: function () {
        return kindMeta(state.kind).decisionsPath;
      },
    };
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var name = PANEL_NAMES[i];
      var panel = window.QueuePanels[name];
      if (
        !panel ||
        typeof panel.attach !== 'function' ||
        typeof panel.render !== 'function' ||
        typeof panel.load !== 'function' ||
        typeof panel.clear !== 'function' ||
        typeof panel.reset !== 'function' ||
        typeof panel.click !== 'function' ||
        typeof panel.input !== 'function'
      ) {
        continue;
      }
      panel.attach(host);
      attachedPanels.push(panel);
      attachedPanelsByName[name] = panel;
    }
  }

  // The attached panel's section for the detail pane under its name:
  // the panel's render(), or an empty string when no panel is
  // attached under the name.
  function panelHtml(name) {
    var panel = attachedPanelsByName[name];
    return panel ? panel.render() : '';
  }

  // Each attached panel's read for a selected row's codes, in the
  // view's panel order.
  function loadPanels(item, site) {
    for (var i = 0; i < attachedPanels.length; i++) {
      attachedPanels[i].load(item, site);
    }
  }

  // Each attached panel's clear: a list with no row.
  function clearPanels() {
    for (var i = 0; i < attachedPanels.length; i++) {
      attachedPanels[i].clear();
    }
  }

  // Each attached panel's reset: the view's reset.
  function resetPanels() {
    for (var i = 0; i < attachedPanels.length; i++) {
      attachedPanels[i].reset();
    }
  }

  /* ------------------------------- actions ------------------------------ */

  function resetTransient() {
    state.mode = 'none';
    state.postError = null;
    state.reasonError = false;
    state.reasonDraft = '';
    state.actionDraft = defaultActionDraft();
    state.snoozeDays = DEFAULT_SNOOZE_DAYS;
  }

  function selectTab(kind) {
    if (!state.ready || !KINDS_BY_KIND[kind] || kind === state.kind) {
      return;
    }
    state.kind = kind;
    state.pending = null;
    state.selected = null;
    resetTransient();
    recomputeList();
    selectFirstVisible();
  }

  function setFilter(filter) {
    if (!state.ready || filter !== 'open' && filter !== 'decided' && filter !== 'all') {
      return;
    }
    state.filter = filter;
    state.mode = 'none';
    state.postError = null;
    state.reasonError = false;
    state.reasonDraft = '';
    recomputeList();
    render();
  }

  // The ERP filter's select (issue #1003): the same re-slice the
  // chips run — the list pane and the tab counts follow it, and a
  // row without a source shows only under "All ERPs". When the new
  // filter hides the selected row, the first row of the new list is
  // selected, the same way a chip press behaves. No request goes out.
  function setErpFilter(source) {
    if (!state.ready) {
      return;
    }
    if (source !== 'all' && !erpSourceListed(source)) {
      return;
    }
    state.erpFilter = source;
    state.mode = 'none';
    state.postError = null;
    state.reasonError = false;
    state.reasonDraft = '';
    recomputeList();
    var selected = state.selected;
    var rows = visibleRows();
    var stillVisible = false;
    if (selected) {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].item_code === selected.item && rows[i].site_code === selected.site) {
          stillVisible = true;
          break;
        }
      }
    }
    if (stillVisible) {
      render();
    } else {
      selectFirstVisible();
    }
  }

  function selectRow(item, site) {
    if (!state.ready) {
      return;
    }
    state.selected = { item: item, site: site };
    state.pending = null;
    resetTransient();
    loadPanels(item, site);
    render();
  }

  function openMode(mode, returnId) {
    state.mode = mode;
    state.postError = null;
    state.reasonError = false;
    if (mode === 'dismiss') {
      state.reasonDraft = '';
    }
    render();
    if (mode === 'dismiss') {
      focusControlById('q-reason');
      scrollFormIntoView('.q-dismiss');
    } else if (mode === 'snooze') {
      focusChosenSnoozeDuration();
      scrollFormIntoView('.q-snooze');
    } else if (returnId) {
      focusControlById(returnId);
    }
  }

  function postDecision(decision, extra) {
    var row = selectedRow();
    if (!row || state.busy) {
      return;
    }
    var senderId =
      decision === 'accepted'
        ? 'q-accept'
        : decision === 'dismissed'
          ? 'q-dismiss-confirm'
          : decision === 'snoozed'
            ? 'q-snooze-confirm'
            : null;
    var meta = kindMeta(state.kind);
    var body = {
      item_code: row.item_code,
      site_code: row.site_code,
      decision: decision,
    };
    if (extra) {
      for (var key in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, key)) {
          body[key] = extra[key];
        }
      }
    }
    state.busy = true;
    state.postError = null;
    render();
    state.decisionSeq += 1;
    global.Api.request(meta.decisionsPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(
      function (stored) {
        state.busy = false;
        row.decision =
          stored && typeof stored === 'object' ? stored : { decision: decision };
        row.decision_applied = false;
        resetTransient();
        render();
        // The panels' reload follows the selection, not the decision:
        // it runs only while the decided row is still the selected
        // one, so a planner who has moved on keeps that row's own
        // panels.
        if (
          state.selected &&
          state.selected.item === row.item_code &&
          state.selected.site === row.site_code
        ) {
          loadPanels(row.item_code, row.site_code);
        }
        focusDecidedRow(row.item_code, row.site_code);
      },
      function (error) {
        state.busy = false;
        var clientError =
          error && typeof error.status === 'number' && error.status >= 400 && error.status < 500;
        state.postError = clientError
          ? error.message
          : 'The decision could not be saved. Please try again.';
        render();
        focusDecisionSender(senderId);
      }
    );
  }

  function confirmAccept() {
    var meta = kindMeta(state.kind);
    // No action chosen: nothing to send. The disabled button already
    // keeps a click away; the guard keeps a forced one harmless too.
    if (meta.actions.length && !state.actionDraft) {
      return;
    }
    if (meta.actions.length) {
      postDecision('accepted', { action: state.actionDraft });
    } else {
      postDecision('accepted');
    }
  }

  function confirmDismiss() {
    var reason = state.reasonDraft.trim();
    if (!reason) {
      state.reasonError = true;
      render();
      focusControlById('q-reason');
      return;
    }
    postDecision('dismissed', { reason: reason });
  }

  function confirmSnooze() {
    postDecision('snoozed', { snooze_until: snoozeDate(state.snoozeDays) });
  }

  /* ------------------------------- downloads ---------------------------- */

  // Put the focus back on the button that started a download, only
  // when the download's rebuild left it on the document body: a
  // focus the user has moved to another control stays there.
  function regainFocus(button) {
    if (document.activeElement === document.body && button && typeof button.focus === 'function') {
      button.focus();
    }
  }

  // Start a CSV download: the active tab's own export (which) is
  // 'list', or the planning-parameter sheet ('plan'). The clicked
  // button is disabled while the fetch runs; on failure the bar shows
  // "Download failed. <message>" in its status region, cleared by the
  // next click. When the download ends, the button that started it
  // takes the focus again if the focus has fallen to the body.
  // No request goes out until a button is clicked.
  async function startDownload(which) {
    if (state.downloadBusy === which) {
      return;
    }
    var target =
      which === 'plan'
        ? PLANNING_DOWNLOAD
        : DOWNLOADS_BY_KIND[state.kind] || DOWNLOADS_BY_KIND.drift;
    var testid = which === 'plan' ? 'queue-download-plan' : 'queue-download';
    state.downloadBusy = which;
    state.downloadError = null;
    render();
    try {
      await global.Api.download(target.path, target.filename);
      state.downloadBusy = null;
      render();
    } catch (error) {
      state.downloadBusy = null;
      state.downloadError =
        'Download failed.' + (error && error.message ? ' ' + error.message : '');
      render();
    } finally {
      regainFocus(rootEl ? rootEl.querySelector('[data-testid="' + testid + '"]') : null);
    }
  }

  /* -------------------------------- events ------------------------------ */

  function onRootClick(event) {
    var button = event.target && event.target.closest ? event.target.closest('button') : null;
    if (!button || !rootEl.contains(button)) {
      return;
    }
    if (button.hasAttribute('data-kind')) {
      selectTab(button.getAttribute('data-kind'));
      return;
    }
    if (button.hasAttribute('data-filter')) {
      setFilter(button.getAttribute('data-filter'));
      return;
    }
    if (button.hasAttribute('data-action')) {
      state.actionDraft = button.getAttribute('data-action');
      render();
      return;
    }
    if (button.hasAttribute('data-days')) {
      state.snoozeDays = Number(button.getAttribute('data-days'));
      render();
      return;
    }
    if (button.classList && button.classList.contains('q-row')) {
      selectRow(button.getAttribute('data-item'), button.getAttribute('data-site'));
      return;
    }
    if (button.classList && button.classList.contains('q-download')) {
      startDownload('list');
      return;
    }
    if (button.classList && button.classList.contains('q-download-plan')) {
      startDownload('plan');
      return;
    }
    // The panels' sections: the clicked button is offered to the
    // attached panels in the view's panel order; the first that
    // answers true has taken it.
    for (var pi = 0; pi < attachedPanels.length; pi++) {
      if (attachedPanels[pi].click(button)) {
        return;
      }
    }
    switch (button.id) {
      case 'q-accept':
        confirmAccept();
        break;
      case 'q-dismiss':
        openMode('dismiss');
        break;
      case 'q-snooze':
        openMode('snooze');
        break;
      case 'q-dismiss-confirm':
        confirmDismiss();
        break;
      case 'q-dismiss-cancel':
        openMode('none', 'q-dismiss');
        break;
      case 'q-snooze-confirm':
        confirmSnooze();
        break;
      case 'q-snooze-cancel':
        openMode('none', 'q-snooze');
        break;
      case 'q-retry':
        startLoad();
        break;
      default:
        break;
    }
  }

  function onRootInput(event) {
    var target = event.target;
    if (!target) {
      return;
    }
    if (target.id === 'q-search') {
      onSearchInput(target);
      return;
    }
    // The panels' draft fields: the target is offered to the attached
    // panels in the view's panel order; the first that answers true
    // has taken it.
    for (var pi = 0; pi < attachedPanels.length; pi++) {
      if (attachedPanels[pi].input(target)) {
        return;
      }
    }
    if (target.id !== 'q-reason') {
      return;
    }
    state.reasonDraft = target.value;
    // Clear the blank-reason alert as soon as a reason exists, without a
    // re-render that would steal focus from the textarea.
    if (state.reasonError && state.reasonDraft.trim()) {
      state.reasonError = false;
      var alert = rootEl.querySelector('.q-reason-error');
      if (alert && alert.parentNode) {
        alert.parentNode.removeChild(alert);
      }
    }
  }

  // Typing in the search box re-slices the list from the rows
  // already loaded — no request goes out — and rebuilds only the
  // list body, so the input keeps its focus and caret and the
  // selection and detail pane are untouched, even when the selected
  // row drops out of the list. The new list shows from its top.
  function onSearchInput(target) {
    if (!state.ready) {
      return;
    }
    state.search = typeof target.value === 'string' ? target.value : '';
    recomputeList();
    var list = rootEl ? rootEl.querySelector('.q-list-body') : null;
    if (!list) {
      render();
      return;
    }
    list.innerHTML = renderListBody();
    if (visibleRows().length === 0) {
      list.classList.add('is-empty');
    } else {
      list.classList.remove('is-empty');
    }
    list.scrollTop = 0;
  }

  // Put the focus on a drawn row and scroll it into sight, walked by
  // attribute so a hostile item or site code can never break a
  // selector.
  function focusRow(item, site) {
    if (!rootEl) {
      return;
    }
    var nodes = rootEl.querySelectorAll('.q-row');
    for (var i = 0; i < nodes.length; i++) {
      if (
        nodes[i].getAttribute('data-item') === item &&
        nodes[i].getAttribute('data-site') === site
      ) {
        nodes[i].focus({ preventScroll: true });
        keepRowInSight(nodes[i]);
        return;
      }
    }
  }

  // Scroll just enough that a drawn row stands in sight: inside the
  // list pane, below its sticky column header, and — 900px wide and
  // less, where the page itself scrolls — inside the window.
  function keepRowInSight(rowEl) {
    var list = rowEl.closest('.q-list-body');
    if (!list) {
      return;
    }
    var head = list.querySelector('.q-row-head');
    var pane = list.getBoundingClientRect();
    var box = rowEl.getBoundingClientRect();
    var top = head ? head.getBoundingClientRect().bottom : pane.top;
    if (box.top < top) {
      list.scrollTop -= top - box.top;
    } else if (box.bottom > pane.bottom) {
      list.scrollTop += box.bottom - pane.bottom;
    }
    rowEl.scrollIntoView({ block: 'nearest' });
  }

  // True from an arrow step until the browser has drawn it.
  var stepDrawing = false;

  function markStep() {
    stepDrawing = true;
    global.requestAnimationFrame(function () {
      global.setTimeout(function () {
        stepDrawing = false;
      }, 0);
    });
  }

  // Up and Down step to the previous or next row of the list as
  // drawn — the rows the search and filters leave in force — and
  // open it as a click would, keeping it in sight. Only a focus on
  // a list row steps: anywhere else, including the search box, the
  // keys keep their native behaviour, and so do Up and Down held
  // with a modifier key. At either end there is no next row, so the
  // selection stays put. The repeats of a held key that come before
  // the last step is drawn are dropped, so they never queue up.
  function onRootKeydown(event) {
    if (!event || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || !state.ready) {
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }
    var target = event.target;
    if (!target || typeof target.closest !== 'function' || !rootEl.contains(target)) {
      return;
    }
    var rowEl = target.closest('.q-row');
    if (!rowEl || !rootEl.contains(rowEl)) {
      return;
    }
    var item = rowEl.getAttribute('data-item');
    var site = rowEl.getAttribute('data-site');
    var rows = visibleRows();
    var index = -1;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].item_code === item && rows[i].site_code === site) {
        index = i;
        break;
      }
    }
    if (index === -1) {
      return;
    }
    event.preventDefault();
    if (event.repeat && stepDrawing) {
      return;
    }
    var nextIndex = event.key === 'ArrowDown' ? index + 1 : index - 1;
    if (nextIndex < 0 || nextIndex >= rows.length) {
      return;
    }
    var next = rows[nextIndex];
    if (typeof next.item_code !== 'string' || typeof next.site_code !== 'string') {
      return;
    }
    markStep();
    selectRow(next.item_code, next.site_code);
    focusRow(next.item_code, next.site_code);
  }

  // The ERP filter's select (issue #1003): a change re-slices the
  // list and the tab counts — no request goes out for it.
  function onRootChange(event) {
    var target = event.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }
    var select = target.closest('select[data-testid="queue-erp-filter"]');
    if (select && rootEl.contains(select)) {
      setErpFilter(select.value);
    }
  }

  /* --------------------------------- boot ------------------------------- */

  function activate() {
    var appEl = document.getElementById('app');
    if (!appEl || appEl.hidden || !queueActive()) {
      return;
    }
    applyUrl();
    if (state.ready) {
      resolveSelection();
      // Stale lists re-read when the queue is shown — the queue may have moved while the planner was elsewhere, but a fresh read never starts under a load, a save, or an open form.
      if (
        !state.loading &&
        !state.busy &&
        state.mode === 'none' &&
        Date.now() - state.loadedAt >= REFRESH_AFTER_MS
      ) {
        startLoad();
      }
    } else if (!state.loading) {
      startLoad();
    }
  }

  function reset() {
    state.ready = false;
    state.loading = false;
    state.loadedAt = null;
    state.loadError = null;
    state.isAdmin = false;
    state.kind = 'drift';
    state.filter = 'open';
    state.requireActionChoice = true;
    state.defaultFilter = 'open';
    state.rows = { drift: null, excess: null, stockout: null };
    state.listFull = { drift: false, excess: false, stockout: false };
    state.listRows = [];
    state.selected = null;
    state.pending = null;
    state.mode = 'none';
    state.actionDraft = null;
    state.reasonDraft = '';
    state.reasonError = false;
    state.snoozeDays = DEFAULT_SNOOZE_DAYS;
    state.postError = null;
    state.busy = false;
    state.downloadBusy = null;
    state.downloadError = null;
    resetPanels();
    state.decisionSeq = 0;
    state.erpSources = null;
    state.erpSourceByItemSite = {};
    state.erpSourcesList = [];
    state.erpFilter = 'all';
    state.erpSourcesSeq += 1;
    state.search = '';
    onScreenList = null;
    onScreenRow = null;
    if (rootEl) {
      rootEl.innerHTML = '';
    }
  }

  (function boot() {
    rootEl = document.getElementById('q-root');
    if (!rootEl) {
      return;
    }
    rootEl.addEventListener('click', onRootClick);
    rootEl.addEventListener('input', onRootInput);
    rootEl.addEventListener('keydown', onRootKeydown);
    rootEl.addEventListener('change', onRootChange);
    attachPanels();

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // The queue loads once the signed-in shell is visible and the queue
    // view is the active one; the sign-in flow (auth.js) shows #app and
    // the hashchange handler (app.js) calls activate() on every switch.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && queueActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && queueActive()) {
      activate();
    }
  })();

  global.Queue = {
    activate: activate,
    reset: reset,
  };
})(window);
