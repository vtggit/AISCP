// AIERP planner screen — the Order plan view's risk panel
// (#/orders, app/js/orders.js) in a module of its own, loaded right
// before the view. It registers itself on window.OrdersPanels under
// its name, "risk", as an object with the four functions the view
// attaches — attach(host); render(), which answers the empty string,
// the panel has no section of its own; reset(), which clears the
// panel's fields on the view's state; and click(target), which
// answers false, the panel takes no click — plus the two optional
// functions the view's helpers call: load(), the panel's own risk
// read beside the plan's (the view's loadPanels() calls it on every
// load, in the panel order), and groupBadge(group), the badge of
// one supplier block's head (the view's panelBadgesHtml(group)
// joins it into the block's head, after the vendor code, where the
// risk badge used to sit). At boot, once the view has found
// #orders-root and before it adds its listeners, the view attaches
// the panel with one host object — the view's state (the panel's
// fields live there, read as state by the names the view's state
// literal's notes carried), render and hasSupplier — and the
// panel's attach binds those names to module variables and then
// clears the fields through reset().
//
// The panel's fields, on the view's state:
//
//   risk: the newest valid supplier-risk answer
//   riskLoading: a risk fetch is out
//
// The supplier risk badge (issue #1060): whenever the screen
// fetches GET /api/supply-plan it sends one GET
// /api/supplier-risk beside it, through app/js/api.js, under its
// own request-sequence guard — a late answer from an older fetch or
// from before sign-out is dropped, and sign-out clears it. The
// supply-plan read, its order and its count are unchanged. In a
// supplier block's head (.op-supplier-head), after the title and
// the vendor code, a span ([data-testid="orders-supplier-risk"],
// class op-supplier-risk) shows when the risk answer rates that
// block's supplier_code "high" or "medium": it reads "High risk"
// with the class is-high or "Medium risk" with is-medium, and its
// title lists the true signs — Late deliveries, Variable lead
// times, Only supplier of <N> item(s), the word item when N is 1 —
// joined by a comma and a space. A supplier rated "low", one
// missing from the answer, the block without supplier terms, a
// failed or malformed risk answer, and the time before the answer
// arrives all show no badge; the block's title, vendor code,
// totals and lines are exactly as before. Every value is escaped,
// and the screen sends no new POST, PUT or DELETE (the release flow
// is untouched).
(function (global) {
  'use strict';

  var RISK_PATH = '/api/supplier-risk';

  // The view's state, bound by attach: the panel's fields live on it,
  // and the moved code reads them by the same names the view's state
  // literal's notes carry (the header above names them).
  var state = null;

  // The view's names, bound by attach before the panel is called: the
  // panel renders through the view's render and asks the view's
  // hasSupplier which block carries supplier terms.
  var render = null;
  var hasSupplier = null;

  // The supplier-risk sequence: a reset (sign-out) or a newer plan
  // read invalidates a risk answer still out the door, so it can
  // neither render into the fresh state nor badge a stale block.
  var riskSeq = 0;

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  // Bind the host's names to module variables of the same names, so
  // the moved code calls the names it did, then clear the panel's
  // fields as reset() does.
  function attach(host) {
    state = host.state;
    render = host.render;
    hasSupplier = host.hasSupplier;
    reset();
  }

  // Clear the panel's fields on the view's state, as the view's
  // reset() did: bump the sequence, so a risk answer still out the
  // door belongs to a past session, and clear the two fields. It
  // does not render.
  function reset() {
    riskSeq += 1;
    state.risk = null;
    state.riskLoading = false;
  }

  /* --------------------------- supplier risk --------------------------- */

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

  // The risk read: one GET /api/supplier-risk per plan read, under
  // its own request-sequence guard — a late answer from an older
  // read or from before sign-out is dropped. A failed or malformed
  // answer clears the stored answer (no badge), without a page
  // error; the plan itself is never touched by it.
  function loadRisk() {
    riskSeq += 1;
    var mySeq = riskSeq;
    state.riskLoading = true;
    global.Api.get(RISK_PATH).then(
      function (payload) {
        if (mySeq !== riskSeq) {
          return; // an older read or the sign-out: this answer is stale
        }
        state.riskLoading = false;
        state.risk = riskAnswerValid(payload) ? payload : null;
        render();
      },
      function () {
        if (mySeq !== riskSeq) {
          return;
        }
        state.riskLoading = false;
        state.risk = null;
        render();
      }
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

  // The badge of one supplier block: nothing for the block without
  // supplier terms, before a valid risk answer has landed, for a
  // supplier missing from the answer or rated "low" — and "High
  // risk" (is-high) or "Medium risk" (is-medium) when the answer
  // rates the block's supplier_code high or medium, its title the
  // true signs joined by a comma and a space.
  function supplierRiskBadgeHtml(group) {
    if (!hasSupplier(group) || !riskAnswerValid(state.risk)) {
      return '';
    }
    var code = group.supplier_code;
    var suppliers = state.risk.suppliers;
    for (var i = 0; i < suppliers.length; i++) {
      var entry = suppliers[i];
      if (!entry || typeof entry !== 'object') {
        continue; // a malformed entry never breaks the blocks
      }
      var entryCode = entry.supplier_code;
      if (entryCode === null || entryCode === undefined) {
        continue;
      }
      if (String(entryCode) !== String(code)) {
        continue;
      }
      if (entry.risk !== 'high' && entry.risk !== 'medium') {
        return ''; // rated low (or unrateable): no badge
      }
      var level =
        entry.risk === 'high'
          ? { text: 'High risk', cls: 'is-high' }
          : { text: 'Medium risk', cls: 'is-medium' };
      return (
        '<span class="op-supplier-risk ' + level.cls + '" data-testid="orders-supplier-risk"' +
        ' title="' + esc(riskSigns(entry).join(', ')) + '">' +
        esc(level.text) +
        '</span>'
      );
    }
    return '';
  }

  // The panel's section: none — the badge sits in the supplier
  // blocks' heads, which the view renders.
  function renderPanel() {
    return '';
  }

  // The panel takes no click: every target is not its.
  function clickPanel() {
    return false;
  }

  // The view lists its panels by name and looks this one up as
  // "risk". A second registration of the same name is a no-op: the
  // first registration wins and the existing object is left
  // untouched, so a duplicate script load never replaces the object
  // the view attached and never raises a page error.
  global.OrdersPanels = global.OrdersPanels || {};
  if (!global.OrdersPanels.risk) {
    global.OrdersPanels.risk = {
      attach: attach,
      render: renderPanel,
      reset: reset,
      click: clickPanel,
      load: loadRisk,
      groupBadge: supplierRiskBadgeHtml,
    };
  }
})(window);
