// AIERP planner screen — the Overview view, the manager's page
// (docs/design/planner-screen.md, "Overview (the manager's page)").
//
// #/overview loads, every call through app/js/api.js:
//   * GET /api/decisions/summary, and
//   * the three decision lists with decided rows included:
//     GET /api/drift?limit=1000&include_decided=true,
//     GET /api/excess?limit=1000&include_decided=true,
//     GET /api/stockout?limit=1000&include_decided=true, and
//   * GET /api/drift/decisions/acceptance, the Reorder points
//     card's "acceptance" block: the block's read, beside that
//     card's summary and list reads; the block is a module of its
//     own, app/js/overview-blocks.js,
//   * GET /api/parameter-writeback/record, the Reorder points
//     card's "pushes" block: the block's read, beside that card's
//     summary, list and acceptance reads; the block is a module of
//     its own, app/js/overview-blocks.js,
//   * GET /api/stockout/proposals, the Stockout risk card's
//     "proposed remedy" block: the block's read, beside that card's
//     summary and list reads; the block is a module of its own,
//     app/js/overview-blocks.js,
//   * GET /api/excess/proposals, the Excess and dead stock card's
//     "proposed action" block: the block's read, beside that card's
//     summary and list reads; the block is a module of its own,
//     app/js/overview-blocks.js,
//   * GET /api/aggregate/releases, the Released orders card's answer.
//   * GET /api/abc — the abc panel's read; the panel is a module of
//     its own, app/js/overview-abc.js,
//   * GET /api/exceptions — the exceptions panel's read; the panel
//     is a module of its own, app/js/overview-exceptions.js,
//   * GET /api/exceptions/proposals — the exceptions panel's read;
//     the panel is a module of its own,
//     app/js/overview-exceptions.js,
//   * GET /api/supply-plan/summary — the supply panel's read; the
//     panel is a module of its own, app/js/overview-supply.js,
//   * GET /api/forecast/overrides/proposals — the overrides
//     panel's read; the panel is a module of its own,
//     app/js/overview-overrides.js,
//   * GET /api/work/scorecard — the work panel's read; the panel is
//     a module of its own, app/js/overview-work.js,
//   * GET /api/standing-grants/record — the grants panel's read; the
//     panel is a module of its own, app/js/overview-grants.js,
//
// The figures load the first time the view becomes the active view. A
// successful write made on any view marks them stale through the API
// layer (api.js), so the next time the Overview is the active view
// every region re-requests the summary and the lists and shows the
// new figures — no page reload.
//
// The view is split into load regions so a rejected call or a non-2xx
// response fails only the regions that needed the endpoint:
//   * the value tiles region — the summary's `total` buckets (accepted
//     money + count, applied money with the progress bar, outstanding
//     money + count);
//   * one region per list card — that kind's summary buckets (accepted
//     money, applied money, dismissed count) plus the "N to decide"
//     count of that list — the count that card's own list read
//     holds, the undecided rows of it; the list read is limited to
//     1,000 entries, so when the answer arrives as an array of
//     exactly 1,000, the count can only cover what was loaded and
//     the label reads "at least N to decide" — a shorter answer,
//     or a non-array, reads "N to decide" exactly as before; the
//     Reorder points card carries its
//     "acceptance" block (GET /api/drift/decisions/acceptance) and
//     its "pushes" block (GET /api/parameter-writeback/record,
//     directly after the acceptance block when that block shows,
//     otherwise directly after the figures row, and left out while
//     the answer's pushed is 0), the Stockout risk card its
//     "proposed remedy" block (GET /api/stockout/proposals) and the
//     Excess and dead stock card its "proposed action" block (GET
//     /api/excess/proposals), each directly after its figures row and
//     directly before its Open button; a failed read leaves the block
//     out — the card renders exactly as before, no error text, no
//     Retry, no new [role="alert"];
//   * the attention region — "Needs a decision, largest money first",
//     the five undecided rows with the most money across the three
//     lists; it renders only when all three lists loaded, never from
//     partial list data;
//   * the Released orders card — GET /api/aggregate/releases: the four
//     state counts (Late, Awaiting approval, Partly received,
//     Received), the oldest waiting approval order and the link to
//     #/releases; with no orders it reads "Nothing has been released
//     to the ERP yet."; when the answer carries a non-empty
//     erp_error, the card ends with a stored note
//     ([data-testid="ov-releases-stored"]) — "The ERP can't be
//     read. As last read on <checked_at UTC date>." or, without a
//     usable checked_at, "The ERP can't be read. As they were
//     released." — after the figures and the oldest waiting note,
//     and after the empty note when there are no orders.
//   * Value by class — the abc panel's card; the panel is a module
//     of its own, app/js/overview-abc.js,
//   * Exceptions today — the exceptions panel's card; the panel is
//     a module of its own, app/js/overview-exceptions.js,
//   * Supply this week — the supply panel's card; the panel is a
//     module of its own, app/js/overview-supply.js,
//   * Forecast overrides — the overrides panel's card; the panel
//     is a module of its own, app/js/overview-overrides.js,
//   * Work — the work panel's card; the panel is a module of its
//     own, app/js/overview-work.js,
//   * Standing grants — the grants panel's card; the panel is a
//     module of its own, app/js/overview-grants.js.
//
// While a region loads it shows a quiet skeleton. A failed load shows
// an inline message with a Retry button in the failed region; Retry
// re-fetches only that region's endpoints. A failed load never leaves
// a blank page: every region ends in data, a skeleton or an error.
//
// Panels: a panel is a card in a module of its own. It registers
// itself on window.OverviewPanels under its name, as an object with
// a string regionId and five functions: attach(host), which binds
// the host's regionEls and countLabel to module variables of the
// same names; ensure(), which creates the card if it is not in the
// DOM; remove(), which drops the card from the DOM; load(), which
// starts the card's read and answers that read's promise, settled
// with the read's answer, and draws nothing; and render(answer),
// which draws the card from that answer.
// The view lists its panels by name — PANEL_NAMES, today
// ['abc', 'exceptions', 'supply', 'overrides', 'work', 'grants']
// — and holds the attached panels in panelsByRegion, by their
// region's id: PANEL_NAMES lists the panels in the order their
// cards stand — the abc panel's card after the Released orders
// card, the exceptions panel's card after the abc panel's, the
// supply panel's card after the exceptions panel's, the overrides
// panel's card after the supply panel's, the work panel's card
// appended to .ov after the overrides panel's card, the grants
// panel's card appended to .ov after the work panel's. At boot,
// where it ensured the supply
// card's section, the view calls attachPanels(): it
// looks up each name on
// window.OverviewPanels and attaches each registered panel in that
// order with one host object — the view's regionEls and
// countLabel; a name with no registered panel, or a panel without a
// string regionId and the five functions attach, ensure, remove,
// load and render, is left out, and the rest of the view works
// without it. It
// records each attached panel in panelsByRegion under its regionId
// and calls the panel's ensure(). For a region with an attached
// panel, the region dispatch calls the panel in place of the work
// card's branches: showSkeleton calls the panel's ensure() before
// its other branches; loadRegion takes the panel's load() as the
// region's read ahead of its other branches and draws the read's
// answer through the panel's render() while the read is the
// region's latest; the read's failure handler calls the panel's
// remove() ahead of its other branches;
// activate loads the region on every activation where it named the
// work card's region; and reset calls the panel's remove() ahead of
// its other branches.
//
// A region's reads are numbered as the view starts them: readCount
// counts the reads, one per loadRegion call, and latestRead holds,
// by the region's id, the number of the region's latest read. Only
// a region's latest read counts: an answer draws, and a failure
// shows its error, only while latestRead still holds that read's
// number — a read that started earlier and settles after the
// region re-loaded draws nothing, and its failure handler does
// nothing while the read is not the region's latest. The count
// never restarts: reset() sets latestRead back to {} with the rest
// of the view's state but leaves readCount where it stands, so a
// read started before a sign-out settles with a number no region
// of the next session holds, and counts as none of the next
// session's.
//
// Blocks: a block is a card's own read, a module of its own,
// app/js/overview-blocks.js. It registers itself on
// window.OverviewBlocks under its name, as an object with a string
// kind — the kind of the card the block stands in — a string path,
// the block's read, and the functions attach(host), which binds the
// host's countLabel to a module variable of the same name; usable,
// which answers whether the block's answer stands; and element,
// which builds the block's element from its answer. The view lists
// its blocks by name — BLOCK_NAMES, today
// ['acceptance', 'pushes', 'remedy', 'action'] — in the order the
// blocks stand in within one card — and holds the attached blocks
// in blocksByKind, by their card's kind, each kind's in
// BLOCK_NAMES order. At boot, after it calls attachPanels(), the
// view calls attachBlocks(): it looks up each name on
// window.OverviewBlocks, a missing object it takes as empty without
// creating it, and attaches each registered block in that order
// with one host object — the view's countLabel; a name with no
// registered block, or a block without a kind naming one of the
// three list cards, a string path and the three functions attach,
// usable and element, is left out, and the rest of the view works
// without it. It records each attached block in blocksByKind under
// its kind. For a list card, loadRegion sends the card's blocks'
// reads beside the summary and the list, each with its own catch
// that answers null, and renderCard stands each block whose usable
// holds its answer, in BLOCK_NAMES order, directly after the
// figures row and directly before the card's Open button; a failed
// read or an unusable body leaves the block out — the card renders
// exactly as before, no error text, no Retry, no new
// [role="alert"].
(function (global) {
  'use strict';

  var SUMMARY_PATH = '/api/decisions/summary';
  var LIST_QUERY = 'limit=1000&include_decided=true';
  var RELEASES_PATH = '/api/aggregate/releases';

  // The view's panels, by name: the view looks each up on
  // window.OverviewPanels in this order; a name with no registered
  // panel is left out, and the rest of the view works without it.
  var PANEL_NAMES = ['abc', 'exceptions', 'supply', 'overrides', 'work', 'grants'];

  // The view's blocks, by name: the view looks each up on
  // window.OverviewBlocks in this order, and within one card the
  // blocks stand in this order; a name with no registered block is
  // left out, and the rest of the view works without it.
  var BLOCK_NAMES = ['acceptance', 'pushes', 'remedy', 'action'];

  var KINDS = [
    {
      kind: 'drift',
      title: 'Reorder points',
      badge: 'Reorder',
      blurb: 'ERP reorder points that have drifted from the recommended one.',
      endpoint: '/api/drift?' + LIST_QUERY,
      moneyField: 'money_at_stake',
    },
    {
      kind: 'excess',
      title: 'Excess and dead stock',
      badge: 'Excess',
      blurb: 'Money sitting in stock beyond justified cover, plus dead lines.',
      endpoint: '/api/excess?' + LIST_QUERY,
      moneyField: 'money_tied_up',
    },
    {
      kind: 'stockout',
      title: 'Stockout risk',
      badge: 'Stockout',
      blurb: 'Item-sites likely to run out before open supply lands.',
      endpoint: '/api/stockout?' + LIST_QUERY,
      moneyField: 'money_at_risk',
    },
  ];

  var KINDS_BY_KIND = {};
  KINDS.forEach(function (kindMeta) {
    KINDS_BY_KIND[kindMeta.kind] = kindMeta;
  });

  var KIND_ORDER = { drift: 0, excess: 1, stockout: 2 };
  var ATTENTION_LIMIT = 5;

  var REGION_IDS = [
    'ov-region-tiles',
    'ov-region-card-drift',
    'ov-region-card-excess',
    'ov-region-card-stockout',
    'ov-region-releases',
    'ov-region-abc',
    'ov-region-exceptions',
    'ov-region-supply',
    'ov-region-overrides',
    'ov-region-work',
    'ov-region-grants',
    'ov-attention-body',
  ];

  var REGION_LABELS = {
    'ov-region-tiles': 'the value tiles',
    'ov-region-card-drift': 'the Reorder points list card',
    'ov-region-card-excess': 'the Excess and dead stock list card',
    'ov-region-card-stockout': 'the Stockout risk list card',
    'ov-region-releases': 'the Released orders card',
    'ov-attention-body': 'the attention list',
  };

  var regionEls = {};
  // The attached panels, by their region's id: the region dispatch
  // calls them in place of the work card's branches.
  var panelsByRegion = {};
  // The attached blocks, by their card's kind, each kind's in
  // BLOCK_NAMES order: the card's loadRegion sends their reads and
  // its renderCard stands them.
  var blocksByKind = {};
  var started = false;
  var stale = false;
  // latestRead holds, by the region's id, the number of that
  // region's latest read; readCount counts the reads the view has
  // started, one per loadRegion call, and never restarts.
  var latestRead = {};
  var readCount = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isMoney = window.Shared.isFiniteNumber;

  // Whole dollars with thousands separators: 18720 -> "$18,720".
  // null/undefined (the only "without money" values) renders as an em dash.
  var moneyLabel = window.Shared.moneyLabel;

  function countLabel(value) {
    if (!isMoney(value)) {
      return '0';
    }
    return Math.round(value).toLocaleString('en-US');
  }

  // "N% of accepted money has reached the ERP": 0 when nothing is accepted.
  function appliedPct(acceptedMoney, appliedMoney) {
    if (!isMoney(acceptedMoney) || acceptedMoney <= 0) {
      return 0;
    }
    if (!isMoney(appliedMoney)) {
      return 0;
    }
    var pct = Math.round((appliedMoney / acceptedMoney) * 100);
    return Math.min(100, Math.max(0, pct));
  }

  // The share's words, from the rounded pct the progress bar keeps:
  // "Less than 1%" when the pct rounds to 0 but accepted and applied
  // money are both above 0, "More than 99%" when the pct rounds to
  // 100 but applied money is still below accepted money, and the pct
  // itself otherwise — a true 0% or 100% reads as its pct. The tile
  // note and the progress bar's aria-valuetext both take these
  // words, so they never differ.
  function appliedShareWords(acceptedMoney, appliedMoney, pct) {
    if (
      pct === 0 &&
      isMoney(acceptedMoney) &&
      acceptedMoney > 0 &&
      isMoney(appliedMoney) &&
      appliedMoney > 0
    ) {
      return 'Less than 1%';
    }
    if (
      pct === 100 &&
      isMoney(acceptedMoney) &&
      acceptedMoney > 0 &&
      isMoney(appliedMoney) &&
      appliedMoney < acceptedMoney
    ) {
      return 'More than 99%';
    }
    return pct + '%';
  }

  function isUndecided(row) {
    return !!row && typeof row === 'object' && row.decision == null;
  }

  // Planner quantity precision tiers: whole units with en-US thousands
  // separators (1465.42 -> "1,465") and one decimal for days
  // (12.94 -> "12.9"). Money keeps its whole-dollar format (moneyLabel).
  // Every tier renders null/undefined as an em dash.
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

  function reasonFor(kind, row) {
    if (!row || typeof row !== 'object') {
      return 'Needs a decision';
    }
    if (kind === 'drift') {
      if (row.category === 'no_reorder_point') {
        return 'No reorder point in the ERP yet';
      }
      // The direction word already conveys the sign, so the gap is shown
      // as an unsigned magnitude: a -1465.42 under-protected point reads
      // "ERP point 1,465 units below the recommended point", never
      // "ERP point -1465.42 units below". A null gap keeps the direction
      // word and shows an em dash.
      var side = row.direction === 'over' ? 'above' : 'below';
      var gap = isMoney(row.units_gap)
        ? unitCount(Math.abs(row.units_gap))
        : '\u2014';
      return 'ERP point ' + gap + ' units ' + side + ' the recommended point';
    }
    if (kind === 'excess') {
      if (row.category === 'dead') {
        return row.dead_reason === 'stopped'
          ? 'Dead stock: demand has stopped'
          : 'Dead stock: never moved';
      }
      return unitCount(row.excess_units) + ' units beyond justified cover';
    }
    if (kind === 'stockout' && isMoney(row.p_stockout)) {
      var lead = isMoney(row.lead_time_days)
        ? ' within ' + coverValue(row.lead_time_days) + ' days'
        : '';
      return Math.round(row.p_stockout * 100) + '% chance of stockout' + lead;
    }
    return 'Needs a decision';
  }

  /* --------------------------- attention list --------------------------- */

  // The undecided rows (decision null) across the three lists, ordered:
  // money first — a row has money when its kind's money field is a number
  // (including 0); only null/undefined counts as without money and comes
  // after every row with money. Money descending, then the fixed kind
  // order (drift, excess, stockout), then item_code, then site_code.
  function attentionRows(lists) {
    var candidates = [];
    KINDS.forEach(function (kindMeta) {
      var rows = lists && Array.isArray(lists[kindMeta.kind]) ? lists[kindMeta.kind] : [];
      rows.forEach(function (row) {
        if (!isUndecided(row)) {
          return;
        }
        candidates.push({
          kind: kindMeta.kind,
          badge: kindMeta.badge,
          itemCode: typeof row.item_code === 'string' ? row.item_code : '',
          siteCode: typeof row.site_code === 'string' ? row.site_code : '',
          money: row[kindMeta.moneyField],
          reason: reasonFor(kindMeta.kind, row),
        });
      });
    });
    candidates.sort(attentionCompare);
    return candidates.slice(0, ATTENTION_LIMIT);
  }

  function attentionCompare(a, b) {
    var aHasMoney = isMoney(a.money);
    var bHasMoney = isMoney(b.money);
    if (aHasMoney !== bHasMoney) {
      return aHasMoney ? -1 : 1;
    }
    if (aHasMoney && a.money !== b.money) {
      return b.money - a.money;
    }
    if (KIND_ORDER[a.kind] !== KIND_ORDER[b.kind]) {
      return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
    }
    if (a.itemCode !== b.itemCode) {
      return a.itemCode < b.itemCode ? -1 : 1;
    }
    if (a.siteCode !== b.siteCode) {
      return a.siteCode < b.siteCode ? -1 : 1;
    }
    return 0;
  }

  function attentionRowHtml(row) {
    var target =
      '#/queue?kind=' + encodeURIComponent(row.kind) +
      '&item=' + encodeURIComponent(row.itemCode) +
      '&site=' + encodeURIComponent(row.siteCode);
    return (
      '<button type="button" class="attn-row" data-target="' + esc(target) + '">' +
        '<span class="badge badge-' + esc(row.kind) + '">' + esc(row.badge) + '</span>' +
        '<span class="attn-main">' +
          '<span class="attn-item">' +
            esc(row.itemCode) + ' \u00b7 ' + esc(row.siteCode) +
          '</span>' +
          '<span class="attn-why">' + esc(row.reason) + '</span>' +
        '</span>' +
        '<span class="attn-money">' + moneyLabel(row.money) + '</span>' +
        '<svg class="attn-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" ' +
          'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
          'aria-hidden="true"><path d="M9 6l6 6-6 6"></path></svg>' +
      '</button>'
    );
  }

  /* ------------------------------ regions ------------------------------- */

  function overviewActive() {
    var active = document.querySelector('.view.is-active');
    return !!active && active.getAttribute('data-view') === 'overview';
  }

  // The panels attach with one host object — the view's regionEls
  // and countLabel, the names the panels' code reads. A name
  // PANEL_NAMES lists with no registered panel, or a panel without a
  // string regionId and the five functions attach, ensure, remove,
  // load and render, is left out. Each attached panel is recorded in
  // panelsByRegion under its regionId, and its ensure() runs, so
  // its section stands before the first skeleton.
  function attachPanels() {
    window.OverviewPanels = window.OverviewPanels || {};
    var host = {
      regionEls: regionEls,
      countLabel: countLabel,
    };
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var name = PANEL_NAMES[i];
      var panel = window.OverviewPanels[name];
      if (
        !panel ||
        typeof panel.regionId !== 'string' ||
        typeof panel.attach !== 'function' ||
        typeof panel.ensure !== 'function' ||
        typeof panel.remove !== 'function' ||
        typeof panel.load !== 'function' ||
        typeof panel.render !== 'function'
      ) {
        continue;
      }
      panel.attach(host);
      panelsByRegion[panel.regionId] = panel;
      panel.ensure();
    }
  }

  // The blocks attach with one host object — the view's countLabel,
  // the name the blocks' code reads. A name BLOCK_NAMES lists with
  // no registered block, or a block without a kind naming one of
  // the three list cards, a string path and the three functions
  // attach, usable and element, is left out. Each attached block is
  // recorded in blocksByKind under its kind, each kind's in
  // BLOCK_NAMES order.
  function attachBlocks() {
    var registered = window.OverviewBlocks || {};
    var host = {
      countLabel: countLabel,
    };
    for (var i = 0; i < BLOCK_NAMES.length; i++) {
      var name = BLOCK_NAMES[i];
      var block = registered[name];
      if (
        !block ||
        typeof block.kind !== 'string' ||
        !Object.prototype.hasOwnProperty.call(KINDS_BY_KIND, block.kind) ||
        typeof block.path !== 'string' ||
        typeof block.attach !== 'function' ||
        typeof block.usable !== 'function' ||
        typeof block.element !== 'function'
      ) {
        continue;
      }
      block.attach(host);
      if (!blocksByKind[block.kind]) {
        blocksByKind[block.kind] = [];
      }
      blocksByKind[block.kind].push(block);
    }
  }

  function showSkeleton(regionId) {
    // A region with an attached panel — the work panel's, today:
    // the panel's section stands before the skeleton.
    var panel = panelsByRegion[regionId];
    if (panel) {
      panel.ensure();
    }
    if (regionId === 'ov-region-tiles') {
      var tiles = '';
      for (var i = 0; i < 3; i++) {
        tiles +=
          '<div class="card ov-tile">' +
            '<span class="skel skel-line"></span>' +
            '<span class="skel skel-value"></span>' +
            '<span class="skel skel-line skel-wide"></span>' +
          '</div>';
      }
      regionEls[regionId].innerHTML =
        '<div class="ov-tiles" aria-hidden="true">' + tiles + '</div>';
      return;
    }
    if (regionId === 'ov-attention-body') {
      var rows = '';
      for (var j = 0; j < ATTENTION_LIMIT; j++) {
        rows += '<span class="skel skel-attn-row"></span>';
      }
      regionEls[regionId].innerHTML = '<div aria-hidden="true">' + rows + '</div>';
      return;
    }
    regionEls[regionId].innerHTML =
      '<span class="skel skel-line" aria-hidden="true"></span>' +
      '<span class="skel skel-line skel-wide" aria-hidden="true"></span>' +
      '<span class="skel skel-figures" aria-hidden="true"></span>' +
      '<span class="skel skel-button" aria-hidden="true"></span>';
  }

  function showError(regionId, error) {
    regionEls[regionId].innerHTML =
      '<div class="ov-error" role="alert">' +
        '<p class="ov-error-msg">' +
          esc(window.Shared.loadErrorText(REGION_LABELS[regionId], error)) +
        '</p>' +
        '<button type="button" class="btn btn-secondary ov-retry">Retry</button>' +
      '</div>';
    regionEls[regionId]
      .querySelector('.ov-retry')
      .addEventListener('click', function () {
        loadRegion(regionId);
      });
  }

  // The Released orders card's error: the shared line the Releases
  // view shows for a failed read. The block stays a single row
  // (message and Retry side by side) so a failed card grows the
  // Overview no taller than a row of figures.
  function showReleasesError(error) {
    var text = window.Shared.loadErrorText(REGION_LABELS['ov-region-releases'], error);
    regionEls['ov-region-releases'].innerHTML =
      '<div class="ov-releases-error" role="alert">' +
        '<p class="ov-releases-error-msg">' + esc(text) + '</p>' +
        '<button type="button" class="btn btn-secondary ov-retry">Retry</button>' +
      '</div>';
    regionEls['ov-region-releases']
      .querySelector('.ov-retry')
      .addEventListener('click', function () {
        loadRegion('ov-region-releases');
      });
  }

  function loadRegion(regionId) {
    // This read's number: the view's next read, and the region's
    // latest while latestRead[regionId] still holds it.
    readCount += 1;
    var number = readCount;
    latestRead[regionId] = number;
    showSkeleton(regionId);
    // A region with an attached panel — the work panel's, today —
    // takes the panel's load() as the region's read, and the view
    // draws the read's answer through the panel's render().
    var panel = panelsByRegion[regionId];
    var work;
    if (panel) {
      work = panel.load().then(function (answer) {
        // The answer draws only while the read is the region's latest.
        if (latestRead[regionId] === number) {
          panel.render(answer);
        }
      });
    } else if (regionId === 'ov-region-tiles') {
      work = global.Api.get(SUMMARY_PATH).then(function (summary) {
        if (latestRead[regionId] === number) {
          renderTiles(summary);
        }
      });
    } else if (regionId === 'ov-region-releases') {
      work = global.Api.get(RELEASES_PATH).then(function (answer) {
        if (latestRead[regionId] === number) {
          renderReleases(answer);
        }
      });
    } else if (regionId === 'ov-attention-body') {
      work = Promise.all([
        global.Api.get(KINDS_BY_KIND.drift.endpoint),
        global.Api.get(KINDS_BY_KIND.excess.endpoint),
        global.Api.get(KINDS_BY_KIND.stockout.endpoint),
      ]).then(function (results) {
        if (latestRead[regionId] === number) {
          renderAttention({
            drift: results[0],
            excess: results[1],
            stockout: results[2],
          });
        }
      });
    } else {
      var kind = regionId.slice('ov-region-card-'.length);
      // The card's blocks, in BLOCK_NAMES order: none when the kind
      // has no attached block.
      var blocks = blocksByKind[kind] || [];
      var reads = [
        global.Api.get(SUMMARY_PATH),
        global.Api.get(KINDS_BY_KIND[kind].endpoint),
      ];
      // Each block's read goes out beside the summary and the list
      // with its own catch that answers null, so a failed read never
      // fails the card — it only leaves the block out.
      for (var i = 0; i < blocks.length; i++) {
        (function (block) {
          reads.push(
            global.Api.get(block.path).catch(function () {
              return null;
            })
          );
        })(blocks[i]);
      }
      work = Promise.all(reads).then(function (results) {
        if (latestRead[regionId] === number) {
          renderCard(KINDS_BY_KIND[kind], results[0], results[1], results.slice(2));
        }
      });
    }
    work.catch(function (error) {
      // The read is no longer the region's latest: its failure
      // shows nothing.
      if (latestRead[regionId] !== number) {
        return;
      }
      // A region with an attached panel — the work panel's, today —
      // drops the panel's card when its read fails.
      if (panel) {
        panel.remove();
      } else if (regionId === 'ov-region-releases') {
        showReleasesError(error);
      } else {
        showError(regionId, error);
      }
    });
  }

  function activate() {
    var appEl = document.getElementById('app');
    if (!appEl || appEl.hidden || !overviewActive()) {
      return;
    }
    // Already loaded and nothing has changed: the figures stay as they
    // are. A successful write made on any view sets stale through the
    // API layer (api.js), and the next activation then re-requests
    // the summary and the lists.
    if (started && !stale) {
      return;
    }
    started = true;
    stale = false;
    REGION_IDS.forEach(function (regionId) {
      // The attached panels' regions — the abc panel's and the
      // exceptions panel's, the supply panel's and the overrides
      // panel's, the work panel's and the grants panel's — are
      // dropped from the DOM when their read fails, so they are
      // (re)created on every activation.
      if (panelsByRegion[regionId] || regionEls[regionId]) {
        loadRegion(regionId);
      }
    });
  }

  // A successful write made on any view makes the figures stale,
  // through the API layer (api.js): the next time the Overview becomes
  // the active view it re-requests the summary and the lists and shows
  // the new figures, without a page reload.
  function invalidate() {
    stale = true;
  }

  // Sign out drops the session: the next sign-in re-loads the
  // Overview. latestRead goes back to {} with the rest of the
  // view's state, but readCount stands: a read started before the
  // sign-out settles with a number no region of the next session
  // holds, and draws nothing.
  function reset() {
    started = false;
    stale = false;
    latestRead = {};
    REGION_IDS.forEach(function (regionId) {
      // A region with an attached panel — the work panel's, today —
      // drops the panel's card with the rest.
      var panel = panelsByRegion[regionId];
      if (panel) {
        panel.remove();
      } else if (regionEls[regionId]) {
        regionEls[regionId].innerHTML = '';
      }
    });
  }

  /* ------------------------------ rendering ----------------------------- */

  function renderTiles(summary) {
    var total =
      summary && typeof summary === 'object' && summary.total &&
      typeof summary.total === 'object'
        ? summary.total
        : {};
    var accepted = total.accepted || {};
    var applied = total.applied || {};
    var outstanding = total.outstanding || {};
    var pct = appliedPct(accepted.money, applied.money);
    var shareWords = appliedShareWords(accepted.money, applied.money, pct);

    regionEls['ov-region-tiles'].innerHTML =
      '<div class="ov-tiles">' +
        '<div class="card ov-tile">' +
          '<span class="ov-tile-label">Accepted, money at stake</span>' +
          '<span class="ov-tile-value">' + moneyLabel(accepted.money) + '</span>' +
          '<span class="ov-tile-note">' +
            countLabel(accepted.count) +
            ' accepted decisions across all three lists' +
          '</span>' +
        '</div>' +
        '<div class="card ov-tile">' +
          '<span class="ov-tile-label">Applied in the ERP</span>' +
          '<span class="ov-tile-value is-accent">' + moneyLabel(applied.money) + '</span>' +
          '<span class="ov-progress" role="progressbar" ' +
            'aria-label="Accepted money that has reached the ERP" ' +
            'aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" ' +
            'aria-valuetext="' + shareWords + '">' +
            '<span class="ov-progress-fill"></span>' +
          '</span>' +
          '<span class="ov-tile-note">' +
            shareWords + ' of accepted money has reached the ERP' +
          '</span>' +
        '</div>' +
        '<div class="card ov-tile">' +
          '<span class="ov-tile-label">Accepted, still outstanding</span>' +
          '<span class="ov-tile-value is-risk">' + moneyLabel(outstanding.money) + '</span>' +
          '<span class="ov-tile-note">' +
            countLabel(outstanding.count) +
            ' accepted changes not yet seen in the ERP' +
          '</span>' +
        '</div>' +
      '</div>';

    var fill = regionEls['ov-region-tiles'].querySelector('.ov-progress-fill');
    if (fill) {
      fill.style.width = pct + '%';
    }
  }

  function figureHtml(label, valueHtml, valueClass) {
    return (
      '<span class="ov-figure">' +
        '<span class="ov-figure-label">' + esc(label) + '</span>' +
        '<span class="ov-figure-value' + (valueClass ? ' ' + valueClass : '') + '">' +
          valueHtml +
        '</span>' +
      '</span>'
    );
  }

  function renderCard(kindMeta, summary, list, blockAnswers) {
    var kind = kindMeta.kind;
    var buckets =
      summary && typeof summary === 'object' && summary[kind] &&
      typeof summary[kind] === 'object'
        ? summary[kind]
        : {};
    var rows = Array.isArray(list) ? list : [];
    var toDecide = 0;
    rows.forEach(function (row) {
      if (isUndecided(row)) {
        toDecide += 1;
      }
    });

    // The list read is limited to 1,000 entries: when the answer
    // arrives as an array of exactly that many, the count covers
    // only what was loaded, so the label says "at least" — a
    // shorter answer, or a non-array, reads exactly as before.
    var listFull = Array.isArray(list) && list.length === 1000;

    var region = regionEls['ov-region-card-' + kind];
    region.innerHTML =
      '<div class="ov-card-head">' +
        '<h2 class="ov-card-title">' + esc(kindMeta.title) + '</h2>' +
        '<span class="ov-card-to-decide">' +
          (listFull ? 'at least ' : '') +
          countLabel(toDecide) + ' to decide</span>' +
      '</div>' +
      '<span class="ov-card-blurb">' + esc(kindMeta.blurb) + '</span>' +
      '<div class="ov-card-figures">' +
        figureHtml('Accepted', moneyLabel(buckets.accepted ? buckets.accepted.money : null)) +
        figureHtml('Applied', moneyLabel(buckets.applied ? buckets.applied.money : null), 'is-accent') +
        figureHtml('Dismissed', countLabel(buckets.dismissed ? buckets.dismissed.count : null)) +
      '</div>' +
      '<button type="button" class="btn btn-secondary ov-open" data-kind="' +
        esc(kind) + '">Open ' + esc(kindMeta.title) + ' list</button>';

    region.querySelector('.ov-open').addEventListener('click', function () {
      global.location.hash = '#/queue?kind=' + kind;
    });

    // The card's blocks, in BLOCK_NAMES order: each block whose
    // usable holds its answer stands directly after the one before
    // it — the first, directly after the figures row — and directly
    // before the card's Open button; a failed read, an unusable
    // body, or a block whose condition does not hold leaves it out
    // and the card renders exactly as before.
    var blocks = blocksByKind[kind] || [];
    var anchor = region.querySelector('.ov-card-figures');
    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];
      if (!block.usable(blockAnswers[i])) {
        continue;
      }
      var element = block.element(blockAnswers[i]);
      anchor.insertAdjacentElement('afterend', element);
      anchor = element;
    }
  }

  function renderAttention(lists) {
    var rows = attentionRows(lists);
    if (!rows.length) {
      regionEls['ov-attention-body'].innerHTML =
        '<p class="ov-attention-empty">Nothing needs a decision right now.</p>';
      return;
    }
    regionEls['ov-attention-body'].innerHTML = rows.map(attentionRowHtml).join('');
    var buttons = regionEls['ov-attention-body'].querySelectorAll('.attn-row');
    for (var i = 0; i < buttons.length; i++) {
      (function (button) {
        button.addEventListener('click', function () {
          var target = button.getAttribute('data-target');
          if (target) {
            global.location.hash = target;
          }
        });
      })(buttons[i]);
    }
  }

  /* --------------------------- released orders --------------------------- */

  // "Oldest waiting <n> d (<order_nbr>)": the largest days_waiting among
  // the awaiting_approval orders; the first one in the answer's order
  // wins a tie. An order without a finite numeric days_waiting never
  // qualifies.
  function oldestWaiting(orders) {
    var best = null;
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      if (!order || typeof order !== 'object' || order.state !== 'awaiting_approval') {
        continue;
      }
      var days = order.days_waiting;
      if (typeof days !== 'number' || !isFinite(days)) {
        continue;
      }
      if (best === null || days > best.days) {
        best = {
          days: days,
          orderNbr: order.order_nbr == null ? '' : order.order_nbr,
        };
      }
    }
    return best;
  }

  function releasesCount(counts, key) {
    var value = counts[key];
    return isMoney(value) ? value : 0;
  }

  // One of the card's four counts: the number with its label. Late
  // carries the leading \u25bc marker and the risk colour while above 0.
  function releaseFigureHtml(label, value, isLate) {
    var valueClass = '';
    var marker = '';
    if (isLate && value > 0) {
      valueClass = ' is-risk';
      marker = '\u25bc ';
    }
    return (
      '<span class="ov-figure">' +
        '<span class="ov-figure-label">' + esc(label) + '</span>' +
        '<span class="ov-figure-value' + valueClass + '">' +
          esc(marker + countLabel(value)) +
        '</span>' +
      '</span>'
    );
  }

  function renderReleases(answer) {
    var region = regionEls['ov-region-releases'];
    var orders = answer && Array.isArray(answer.orders) ? answer.orders : [];
    var counts =
      answer && typeof answer.counts === 'object' && answer.counts !== null
        ? answer.counts
        : {};

    var head =
      '<div class="ov-releases-head">' +
        '<h2 class="ov-releases-title">Released orders</h2>' +
        '<a class="ov-releases-open" href="#/releases" ' +
          'data-testid="ov-releases-open">Open Releases</a>' +
      '</div>';

    // With no orders the card keeps its title and link and shows the
    // first-load note instead of the counts.
    if (!orders.length) {
      region.innerHTML =
        head +
        '<p class="ov-releases-empty">Nothing has been released to the ERP yet.</p>' +
        storedNoteHtml(answer);
      return;
    }

    var body =
      '<div class="ov-releases-figures">' +
        releaseFigureHtml('Late', releasesCount(counts, 'late'), true) +
        releaseFigureHtml('Awaiting approval', releasesCount(counts, 'awaiting_approval'), false) +
        releaseFigureHtml('Partly received', releasesCount(counts, 'partly_received'), false) +
        releaseFigureHtml('Received', releasesCount(counts, 'received'), false) +
      '</div>';

    var oldest = oldestWaiting(orders);
    if (oldest) {
      body +=
        '<p class="ov-releases-note">Oldest waiting ' + esc(oldest.days) +
        ' d (' + esc(oldest.orderNbr) + ')</p>';
    }

    body += storedNoteHtml(answer);

    region.innerHTML = head + body;
  }

  // The stored answer's note, the card's last note: present only
  // when the answer carries a non-empty erp_error, carrying the
  // answer's checked_at as a UTC date, or the "as they were
  // released" wording when there is no usable checked_at.
  function storedNoteHtml(answer) {
    if (!answer || typeof answer.erp_error !== 'string' || answer.erp_error === '') {
      return '';
    }
    var date = window.Shared.utcDate(answer.checked_at);
    var text = date
      ? 'The ERP can\'t be read. As last read on ' + date + '.'
      : 'The ERP can\'t be read. As they were released.';
    return (
      '<p class="ov-releases-stored" data-testid="ov-releases-stored">' +
      esc(text) +
      '</p>'
    );
  }

  /* -------------------------------- boot -------------------------------- */

  (function boot() {
    REGION_IDS.forEach(function (regionId) {
      var regionEl = document.getElementById(regionId);
      if (regionEl) {
        regionEls[regionId] = regionEl;
      }
    });
    // The six cards — the "Value by class" card, the "Exceptions
    // today" card, the supply panel's card, the overrides panel's
    // card, the work panel's card and the grants panel's card —
    // are not in the markup: they are created after the Released
    // orders card (the abc panel's card there, the exceptions
    // panel's card after it, where that card would stand when its
    // read failed; the supply card after the exceptions card, where
    // that card would stand when its read failed; the overrides card
    // after the supply card, where that card would stand when its
    // read failed; the work panel's card appended to .ov after the
    // overrides card, the grants panel's card appended to .ov after
    // the work panel's) and again after any
    // failed read removed them (see attachPanels).
    attachPanels();
    attachBlocks();

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // The Overview loads once the signed-in shell is visible; the sign-in
    // flow (auth.js) shows #app, this observer starts the regions.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && overviewActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && overviewActive()) {
      activate();
    }
  })();

  global.Overview = {
    activate: activate,
    invalidate: invalidate,
    reset: reset,
  };
})(window);
