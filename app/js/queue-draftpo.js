// AIERP planner screen — the Work queue's draft PO panel
// (#/queue, app/js/queue.js): the "Approve → draft PO" section of
// the detail pane, a section in a module of its own, loaded right
// before the view. It registers itself on window.QueuePanels under
// its name, "draftPo", as an object with seven functions:
// attach(host), which binds the host's rootEl, render, selectedRow,
// isAdmin and kind to module variables of the same names, so the
// section's code reads the names it did in the view; render(), which
// answers the section's markup when the section is eligible and an
// empty string otherwise; load(item, site), the section's by-key
// prefill for a newly selected row; clear(), a blank form for a list
// with no row, keeping any in-flight request's busy; reset(), a
// blank form for the view's reset; click(button), the section's two
// buttons, answering true when the button is one of them and false
// for any other button; and input(target), the section's three
// fields, answering true when the target is one of them and false
// for any other target. The view attaches the registered panels at
// boot with one host object — the view's rootEl, render and
// selectedRow, and two functions answering the view's isAdmin and
// kind — and calls the attached panels, in its panel order, where it
// handled the section: render() after the decision block of the
// detail pane, load(item, site) where a row is selected, clear()
// where no row can be selected, reset() where the view's reset ran,
// click(button) offered before the view's own button switch and
// input(target) where the view checked the section's three fields,
// stopping at the first that answers true.
//
// The view's header, where it named the section, quoted:
//
// Admins also see an "Approve → draft PO" section under the decision
// block, for a selected Stockout risk or Reorder point row only (never
// Excess, never a non-admin): a supplier, a quantity and a unit price,
// prefilled from GET /api/recommendations/by-key (the suggested order
// quantity and the unit cost, when each is a finite number), and a
// Preview (confirm false) / Create (confirm true) pair posting to
// POST /api/replenishment/actions/draft-po. The outcome — a
// would-create with the origin, an already-exists with the existing
// order's name from the Preview's (confirm false) answer's `existing`
// object, an already-existed with the top-level name from the
// Create's (confirm true) answer's `already_existed` boolean, a
// created with the new order's name, or the server's 409 / 502 / 422
// detail — renders in the section's own status region; no decision or
// row state is touched by it. When the answer carries
// `target` — the Odoo item, site and vendor codes the client was
// actually called with — the status region also shows them in their
// own line, "Odoo item <item_code> · site <site_code> · vendor
// <supplier_code>" ([data-testid="queue-draftpo-target"]); an answer
// without `target` renders exactly as before.
//
//   * GET /api/recommendations/by-key?item_code=&site_code= to prefill
//     the draft PO section (admin, stockout or drift rows only),
//
//   * POST /api/replenishment/actions/draft-po to preview (confirm
//     false) or draft (confirm true) a purchase order.
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var isMoney = window.Shared.isFiniteNumber;

  // The host's rootEl, render, selectedRow, isAdmin and kind, bound
  // by attach to the names the section's code reads.
  var rootEl;
  var render;
  var selectedRow;
  var isAdmin;
  var kind;

  // The section's own state, out of the view's: the form the three
  // fields edit, the row the current prefill belongs to and the
  // sequence that kills a stale prefill.
  var state = {
    draftPo: { supplier: '', qty: '', price: '', busy: false, resultHtml: '' },
    draftPoFor: null, // { item, site } the current draft-po prefill belongs to
    draftPoSeq: 0, // bumped on every draft-po reset; kills stale prefills
  };

  /* ------------------------- approve → draft PO ----------------------- */

  // The admin-only "Approve → draft PO" section of the detail pane:
  // it renders only for a signed-in admin (the same /api/auth/me roles
  // check the decision controls use) and only for a selected Stockout
  // risk or Reorder point row — never for Excess, never for a
  // non-admin. It drafts one Odoo purchase order through
  // POST /api/replenishment/actions/draft-po; it records no decision
  // and never touches the row's triage state.

  function draftPoEligible() {
    return isAdmin() && (kind() === 'drift' || kind() === 'stockout');
  }

  // typedNumber answers, for a string, its trimmed text as a number,
  // or NaN when that text is empty; for anything else, NaN.
  function typedNumber(value) {
    if (typeof value !== 'string') {
      return NaN;
    }
    var text = value.trim();
    return text === '' ? NaN : Number(text);
  }

  // The three editable values as they would be sent: the supplier as
  // text, the quantity and the unit price as numbers — a blank
  // quantity or unit price is missing, so it never counts as 0. The
  // buttons stay disabled until the supplier is non-blank, the
  // quantity is a number of at least 1 and the unit price a number
  // of at least 0.
  function draftPoInput() {
    var supplier = state.draftPo.supplier.trim();
    var qty = typedNumber(state.draftPo.qty);
    var price = typedNumber(state.draftPo.price);
    return {
      supplier: supplier,
      qty: qty,
      price: price,
      valid:
        supplier !== '' &&
        isFinite(qty) &&
        qty >= 1 &&
        isFinite(price) &&
        price >= 0,
    };
  }

  // Update the two buttons' disabled state in place — a re-render
  // would rebuild the inputs and steal focus mid-typing.
  function syncDraftPoButtons() {
    if (!rootEl) {
      return;
    }
    var disabled = state.draftPo.busy || !draftPoInput().valid;
    var preview = rootEl.querySelector('#q-draftpo-preview');
    var confirm = rootEl.querySelector('#q-draftpo-confirm');
    if (preview) {
      preview.disabled = disabled;
    }
    if (confirm) {
      confirm.disabled = disabled;
    }
  }

  // A newly selected row starts with a blank form; the by-key
  // recommendation (GET /api/recommendations/by-key) prefills the
  // quantity and the unit price when each is a finite number. A failed
  // or 404 read leaves the fields blank — the section stays fully
  // usable — and never throws. Re-selecting the same row (a
  // hashchange reactivation) does not re-fetch or clear anything.
  function loadDraftPoPrefill(item, site) {
    var same =
      !!state.draftPoFor && state.draftPoFor.item === item && state.draftPoFor.site === site;
    if (same) {
      return;
    }
    state.draftPoSeq += 1;
    state.draftPoFor = { item: item, site: site };
    // A draft-po request still in flight keeps the buttons disabled
    // across the row switch (any Preview or Create in flight); it
    // releases itself when it settles.
    state.draftPo = { supplier: '', qty: '', price: '', busy: state.draftPo.busy, resultHtml: '' };
    if (!draftPoEligible()) {
      return;
    }
    var seq = state.draftPoSeq;
    var path =
      '/api/recommendations/by-key?item_code=' +
      encodeURIComponent(item) +
      '&site_code=' +
      encodeURIComponent(site);
    global.Api.get(path).then(
      function (rec) {
        if (seq !== state.draftPoSeq) {
          return; // a newer row was selected while this read was out
        }
        var changed = false;
        if (rec && typeof rec === 'object') {
          // Only a still-blank field is prefilled: a value the planner
          // already typed wins over the late read.
          if (state.draftPo.qty === '' && isMoney(rec.suggested_order_quantity)) {
            state.draftPo.qty = String(rec.suggested_order_quantity);
            changed = true;
          }
          if (state.draftPo.price === '' && isMoney(rec.unit_cost)) {
            state.draftPo.price = String(rec.unit_cost);
            changed = true;
          }
        }
        if (changed) {
          render();
        }
      },
      function () {
        // A failed or 404 by-key leaves the (already blank) fields as
        // they are; the section stays usable.
      }
    );
  }

  // The result region's text for a successful answer. The Create's
  // answer (confirm true) carries the already-existed signal in its
  // `already_existed` boolean — true reads the already-existed text,
  // any other value the created text — with the top-level name, and
  // it never reads `existing`; the Preview's answer (confirm false)
  // carries the already-exists signal in an `existing` object, whose
  // name (the top-level one when it has none) is the existing
  // order's, and otherwise reads the would-create text with the
  // origin. Every string is escaped before it reaches the page.
  function draftPoResultHtml(confirm, data) {
    data = data && typeof data === 'object' ? data : {};
    var name = typeof data.name === 'string' ? data.name : '';
    if (confirm) {
      if (data.already_existed === true) {
        return (
          'Draft purchase order already existed: ' +
          esc(name) +
          '. Its unit price was left as it was.'
        );
      }
      return 'Draft purchase order created: ' + esc(name);
    }
    var existing = data.existing;
    if (existing && typeof existing === 'object') {
      var existingName = typeof existing.name === 'string' ? existing.name : '';
      var shown = existingName !== '' ? existingName : name;
      return 'A draft purchase order already exists: ' + esc(shown);
    }
    var origin = typeof data.origin === 'string' ? data.origin : '';
    return (
      'Would create a draft purchase order' +
      (origin !== '' ? ' (origin: ' + esc(origin) + ')' : '')
    );
  }

  // The Odoo target codes the answer carried under `target` (the codes
  // the Odoo client was actually called with): a second line in the
  // result region, every value escaped before it reaches the page. An
  // answer without a `target` object renders exactly as before — this
  // returns ''.
  function draftPoTargetHtml(data) {
    var target =
      data &&
      typeof data === 'object' &&
      typeof data.target === 'object' &&
      !Array.isArray(data.target) &&
      data.target
        ? data.target
        : null;
    if (target === null) {
      return '';
    }
    var item = typeof target.item_code === 'string' ? target.item_code : '';
    var site = typeof target.site_code === 'string' ? target.site_code : '';
    var supplier = typeof target.supplier_code === 'string' ? target.supplier_code : '';
    return (
      ' <span class="q-draftpo-target" data-testid="queue-draftpo-target">Odoo item ' +
      esc(item) +
      ' \u00b7 site ' +
      esc(site) +
      ' \u00b7 vendor ' +
      esc(supplier) +
      '</span>'
    );
  }

  function draftPoErrorText(error) {
    var status = error && typeof error.status === 'number' ? error.status : null;
    var hasDetail = error && typeof error.message === 'string' && error.message !== '';
    if (hasDetail && (status === 502 || (status >= 400 && status < 500))) {
      // A 409's "Odoo writes are disabled", a 502's upstream detail and
      // a 422's validation detail: the server's own message.
      return error.message;
    }
    return 'The draft purchase order could not be created. Please try again.';
  }

  function renderDraftPoBlock() {
    var disabled = state.draftPo.busy || !draftPoInput().valid;
    return (
      '<section class="q-draftpo" data-testid="queue-draftpo" aria-label="Approve as a draft purchase order">' +
        '<header class="q-draftpo-head">' +
          '<h3>Approve → draft PO</h3>' +
        '</header>' +
        '<div class="q-draftpo-fields">' +
          '<div class="q-draftpo-field">' +
            '<label class="q-field-label" for="queue-draftpo-supplier">Supplier</label>' +
            '<input id="queue-draftpo-supplier" data-testid="queue-draftpo-supplier" type="text" ' +
              'class="q-draftpo-input" autocomplete="off" spellcheck="false" ' +
              'value="' + esc(state.draftPo.supplier) + '">' +
          '</div>' +
          '<div class="q-draftpo-field">' +
            '<label class="q-field-label" for="queue-draftpo-qty">Quantity</label>' +
            '<input id="queue-draftpo-qty" data-testid="queue-draftpo-qty" type="number" ' +
              'min="1" step="1" class="q-draftpo-input" value="' + esc(state.draftPo.qty) + '">' +
          '</div>' +
          '<div class="q-draftpo-field">' +
            '<label class="q-field-label" for="queue-draftpo-price">Unit price</label>' +
            '<input id="queue-draftpo-price" data-testid="queue-draftpo-price" type="number" ' +
              'min="0" step="0.01" class="q-draftpo-input" value="' + esc(state.draftPo.price) + '">' +
          '</div>' +
        '</div>' +
        '<div class="q-draftpo-buttons">' +
          '<button type="button" class="btn btn-secondary" id="q-draftpo-preview" ' +
            'data-testid="queue-draftpo-preview"' + (disabled ? ' disabled' : '') + '>Preview</button>' +
          '<button type="button" class="btn btn-primary" id="q-draftpo-confirm" ' +
            'data-testid="queue-draftpo-confirm"' + (disabled ? ' disabled' : '') + '>Create draft PO</button>' +
        '</div>' +
        '<p class="q-draftpo-result" role="status" data-testid="queue-draftpo-result">' +
          state.draftPo.resultHtml +
        '</p>' +
      '</section>'
    );
  }

  // Preview (confirm false) and Create (confirm true) send the same
  // body: the selected row's item and site, the supplier as text and
  // the quantity and unit price as numbers. The answer — success or
  // the server's 409 / 502 / 422 detail — renders in the section's
  // own status region; the decision and row state is untouched either
  // way, and a failed read never disables the section.
  function postDraftPo(confirm) {
    if (!draftPoEligible() || state.draftPo.busy) {
      return;
    }
    var row = selectedRow();
    var input = draftPoInput();
    if (!row || !input.valid) {
      return;
    }
    var item = row.item_code;
    var site = row.site_code;
    var body = {
      item_code: item,
      site_code: site,
      supplier_code: input.supplier,
      quantity: input.qty,
      unit_price: input.price,
      confirm: confirm,
    };
    state.draftPo.busy = true;
    state.draftPo.resultHtml = '';
    render();
    global.Api.request('/api/replenishment/actions/draft-po', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(
      function (data) {
        var wasCurrent =
          state.draftPoFor && state.draftPoFor.item === item && state.draftPoFor.site === site;
        state.draftPo.busy = false;
        if (wasCurrent) {
          // When the answer carries `target`, the target line is part
          // of the result region's markup, right after the outcome
          // text; an answer without it renders exactly as before.
          state.draftPo.resultHtml =
            draftPoResultHtml(confirm, data) + draftPoTargetHtml(data);
        }
        render();
      },
      function (error) {
        var wasCurrent =
          state.draftPoFor && state.draftPoFor.item === item && state.draftPoFor.site === site;
        state.draftPo.busy = false;
        if (wasCurrent) {
          state.draftPo.resultHtml =
            '<span class="q-draftpo-error">' + esc(draftPoErrorText(error)) + '</span>';
        }
        render();
      }
    );
  }

  // The section's markup for the detail pane: the block when the
  // section is eligible, an empty string otherwise.
  function renderSection() {
    return draftPoEligible() ? renderDraftPoBlock() : '';
  }

  // A list with no row: drop the prefill and blank the form, keeping
  // any in-flight draft-po request's busy (it releases itself when it
  // settles); the sequence bump kills the prefill still out.
  function clear() {
    state.draftPoFor = null;
    state.draftPoSeq += 1;
    state.draftPo = { supplier: '', qty: '', price: '', busy: state.draftPo.busy, resultHtml: '' };
  }

  // The view's reset: a blank form with nothing in flight, no
  // prefill, and the sequence bumped so a prefill still out dies.
  function reset() {
    state.draftPo = { supplier: '', qty: '', price: '', busy: false, resultHtml: '' };
    state.draftPoFor = null;
    state.draftPoSeq += 1;
  }

  // The section's two buttons, offered by the view's onRootClick
  // before its own button switch: Preview posts confirm false, Create
  // posts confirm true; any other button is not the section's.
  function click(button) {
    var id = button && button.id;
    if (id === 'q-draftpo-preview') {
      postDraftPo(false);
      return true;
    }
    if (id === 'q-draftpo-confirm') {
      postDraftPo(true);
      return true;
    }
    return false;
  }

  // The section's three fields, offered by the view's onRootInput in
  // place of its own field checks: each keystroke updates the form
  // and re-evaluates the two buttons only; any other target is not
  // the section's.
  function input(target) {
    var id = target && target.id;
    if (id === 'queue-draftpo-supplier') {
      state.draftPo.supplier = target.value;
      syncDraftPoButtons();
      return true;
    }
    if (id === 'queue-draftpo-qty') {
      state.draftPo.qty = target.value;
      syncDraftPoButtons();
      return true;
    }
    if (id === 'queue-draftpo-price') {
      state.draftPo.price = target.value;
      syncDraftPoButtons();
      return true;
    }
    return false;
  }

  // The host the view's attachPanels hands over: the view's rootEl,
  // render, selectedRow, isAdmin and kind, bound to the names above,
  // so the section's code reads the names it did in the view.
  function attach(host) {
    rootEl = host.rootEl;
    render = host.render;
    selectedRow = host.selectedRow;
    isAdmin = host.isAdmin;
    kind = host.kind;
  }

  // The view lists its panels by name and looks this one up as
  // "draftPo". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection never
  // replaces the object the view attached and never raises a page
  // error.
  global.QueuePanels = global.QueuePanels || {};
  if (!global.QueuePanels.draftPo) {
    global.QueuePanels.draftPo = {
      attach: attach,
      render: renderSection,
      load: loadDraftPoPrefill,
      clear: clear,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
