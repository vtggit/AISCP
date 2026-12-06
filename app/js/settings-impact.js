// AIERP planner screen — the impact panel of the Settings view
// (#/settings): the "Intermittent and lumpy items" card
// ([data-testid="intermittent-impact"]), a card in a module of its
// own, rendered under #settings-root after the purchasing budget card
// (a sibling of it, not a child of it).
//
// The panel registers on window.SettingsPanels under the name
// 'impact', as an object with six functions: attach(host);
// render(), load() and reset(); and click(button) and input(target),
// each answering true when the event was the card's — click for the
// card's Adopt and Withdraw buttons, input for none, the card has no
// field. The view attaches it at boot with one host object — the
// view's root element as rootEl, set at boot before the panels
// attach, and el, text, formatDate, normalizeRequestError, render,
// isWholeNumber, isPlainNumber, formatDollars, formatSignedDollars,
// formatUnits, ADMIN_NOTE, EM_DASH and ME_PATH — and the module
// binds the nine names it uses to variables of its own, so the
// card's code reads and calls them as it did in the view. The
// card's state is state.impact, guarded by impactLoadSeq; reset()
// bumps the sequence and starts the card from a new state, render()
// appends the card to #settings-root right after the budget card
// where the view calls it, and load() starts the card's read.
//
// Below it a fifth
// card —
// "Intermittent and lumpy items"
// ([data-testid="intermittent-impact"]) — rendered under #settings-root,
// after the purchasing budget card, shows the dollar impact of the
// empirical reorder points, fetched separately from
// GET /api/recommendations/intermittent-impact. The summary line
// ([data-testid="intermittent-impact-summary"]) carries the number of
// item-sites and the reorder-point value at unit cost, now and with the
// empirical reorder points — dollars with two decimals and thousands
// separators, the change signed "+" or the minus sign U+2212 before the
// "$" — and the switch line
// ([data-testid="intermittent-impact-switch"]) reads "The switch is on."
// or "The switch is off: these are shown for review only.". The table
// ([data-testid="intermittent-impact-table"]) has one row per item-site,
// the largest absolute dollar change first and a row without a dollar
// change last: Item, Site, Class, ERP reorder point, Empirical reorder
// point and Change ($) — the reorder points as plain whole numbers with
// thousands separators, the change in the signed dollar format, a null
// value shown as "—". When the read carries the rows' stored adoptions
// (a boolean adopted per row), the table gains a last "Adopted" column
// — "Yes" when the row's adopted is true, "No" otherwise — and, for a
// signed-in admin (the same GET /api/auth/me roles check), a final
// action column whose header carries no text: an "Adopt" button
// (class ii-adopt) on a row that is not adopted and a "Withdraw" button
// (class ii-withdraw) on an adopted one. Adopt sends
// PUT /api/empirical-adoptions with the row's item_code and site_code,
// Withdraw sends the DELETE with the pair as query parameters; the
// buttons stay disabled while a request is out, a success re-fetches
// the impact read, and a failure shows "Could not save: <message>" in
// [data-testid="intermittent-impact-msg"] with the table unchanged.
// When the summary counts item-sites without a unit
// cost, a note ([data-testid="intermittent-impact-nocost"]) says so.
// The table scrolls inside its own container, so the page never scrolls
// sideways. A non-200 answer, a network failure or a 200 whose body is
// missing a required field or carries a wrong type renders no card and
// no error message; every other card is untouched.
//
// Every call goes through app/js/api.js:
//   * GET /api/recommendations/intermittent-impact — the dollar impact
//     of the empirical reorder points (a summary plus one row per
//     item-site), the intermittent-impact card's own read;
//   * PUT /api/empirical-adoptions (body {item_code, site_code}) — an
//     admin adopts one item-site's empirical reorder point;
//   * DELETE /api/empirical-adoptions?item_code=…&site_code=… — an
//     admin withdraws one;
//
// Every value from the API is inserted as text (textContent), never as
// HTML.
(function (global) {
  'use strict';

  var IMPACT_PATH = '/api/recommendations/intermittent-impact';
  var ADOPTIONS_PATH = '/api/empirical-adoptions';
  var IMPACT_TITLE = 'Intermittent and lumpy items';
  // The inline card message after a failed adopt or withdraw: the
  // request's own message follows the prefix.
  var IMPACT_SAVE_FAILED_PREFIX = 'Could not save: ';

  // The nine names the view's attach(host) passes over: the
  // card's code reads and calls them by these names, exactly as
  // it did in the view.
  var el = null;
  var text = null;
  var render = null;
  var isWholeNumber = null;
  var isPlainNumber = null;
  var formatDollars = null;
  var formatSignedDollars = null;
  var formatUnits = null;
  var ME_PATH = '';

  var state = {
    impact: newImpactState(), // the intermittent-impact card's state
  };
  var impactLoadSeq = 0;

  // The intermittent-impact card's state: the validated payload as
  // served (the summary plus the item-site rows) or null, whether the
  // viewer is an admin (the same GET /api/auth/me roles check), one
  // in-flight flag shared by the adopt and the withdraw, and the last
  // failed save's message — a failed or invalid read renders no card
  // and no message.
  function newImpactState() {
    return {
      loading: false,
      data: null,
      isAdmin: false,
      busy: false,
      saveError: null,
    };
  }

  /* ----------------- intermittent and lumpy items ------------------- */

  // A well-formed item-site row as served: the three identifying
  // strings, the unit cost and the ERP reorder point null or a finite
  // number, the empirical units a whole number, the units delta a
  // finite number and the dollar change null or a finite number.
  function isImpactRow(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      typeof value.item_code === 'string' &&
      typeof value.site_code === 'string' &&
      typeof value.demand_class === 'string' &&
      (value.unit_cost === null || isPlainNumber(value.unit_cost)) &&
      (value.current_reorder_point === null || isPlainNumber(value.current_reorder_point)) &&
      isWholeNumber(value.empirical_reorder_point_units) &&
      isPlainNumber(value.reorder_point_units_delta) &&
      (value.dollar_delta === null || isPlainNumber(value.dollar_delta)) &&
      // adopted is optional: the endpoint carries it only when the
      // result read the stored adoptions. When present it is a boolean.
      (value.adopted === undefined ||
        value.adopted === null ||
        typeof value.adopted === 'boolean')
    );
  }

  // A well-formed impact answer as served: the summary's six fields
  // with their types and every item-site row well-formed. Anything
  // less is a failure — no card and no message, as a non-200 answer.
  function isImpactPayload(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    var summary = value.summary;
    if (!summary || typeof summary !== 'object' || Array.isArray(summary)) {
      return false;
    }
    if (!isWholeNumber(summary.item_sites)) {
      return false;
    }
    if (!isPlainNumber(summary.current_value)) {
      return false;
    }
    if (!isPlainNumber(summary.empirical_value)) {
      return false;
    }
    if (!isPlainNumber(summary.dollar_delta)) {
      return false;
    }
    if (!isWholeNumber(summary.item_sites_without_unit_cost)) {
      return false;
    }
    if (typeof summary.switch_on !== 'boolean') {
      return false;
    }
    if (!Array.isArray(value.item_sites)) {
      return false;
    }
    for (var i = 0; i < value.item_sites.length; i++) {
      if (!isImpactRow(value.item_sites[i])) {
        return false;
      }
    }
    return true;
  }

  // The rows in display order: the largest absolute dollar change
  // first, the rows without a dollar change after all of them (the
  // sort is stable, so a tie keeps the API's item_code / site_code
  // order).
  function orderedImpactRows(rows) {
    var ordered = rows.slice();
    ordered.sort(function (left, right) {
      var leftNull = left.dollar_delta === null;
      var rightNull = right.dollar_delta === null;
      if (leftNull || rightNull) {
        return leftNull === rightNull ? 0 : leftNull ? 1 : -1;
      }
      return Math.abs(right.dollar_delta) - Math.abs(left.dollar_delta);
    });
    return ordered;
  }

  // The read carries the rows' stored adoptions when any row has a
  // boolean adopted: the endpoint includes the field only when the
  // result read the stored adoptions, so without it the table renders
  // exactly as before — no Adopted column, no action column.
  function hasAdoptedInfo(rows) {
    for (var i = 0; i < rows.length; i++) {
      if (typeof rows[i].adopted === 'boolean') {
        return true;
      }
    }
    return false;
  }

  // The card: the heading, the summary line, the switch line, the
  // table, the message of a failed adopt or withdraw and — when the
  // summary counts them — the no-unit-cost note. A failed or invalid
  // read renders nothing at all: no card, no error message, and every
  // other card is untouched.
  function renderImpactCard() {
    var impact = state.impact;
    if (!impact.loading && impact.data === null) {
      return null;
    }
    var card = el('article', 'card settings-card intermittent-impact-card');
    card.setAttribute('data-testid', 'intermittent-impact');
    card.setAttribute('aria-label', IMPACT_TITLE);
    card.appendChild(el('h2', 'settings-card-title', IMPACT_TITLE));
    if (impact.loading) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row-skel'));
      card.appendChild(row);
      return card;
    }
    var summary = impact.data.summary;
    var summaryLine = el(
      'p',
      'intermittent-impact-summary',
      summary.item_sites +
        ' item-sites. Reorder-point value at unit cost: ' +
        formatDollars(summary.current_value) +
        ' now, ' +
        formatDollars(summary.empirical_value) +
        ' with the empirical reorder points (' +
        formatSignedDollars(summary.dollar_delta) +
        ').'
    );
    summaryLine.setAttribute('data-testid', 'intermittent-impact-summary');
    card.appendChild(summaryLine);
    var switchLine = el(
      'p',
      'intermittent-impact-switch',
      summary.switch_on === true
        ? 'The switch is on.'
        : 'The switch is off: these are shown for review only.'
    );
    switchLine.setAttribute('data-testid', 'intermittent-impact-switch');
    card.appendChild(switchLine);
    card.appendChild(renderImpactTable(orderedImpactRows(impact.data.item_sites)));
    if (impact.saveError !== null) {
      var message = el('p', 'intermittent-impact-msg', impact.saveError);
      message.setAttribute('data-testid', 'intermittent-impact-msg');
      message.setAttribute('role', 'status');
      card.appendChild(message);
    }
    if (summary.item_sites_without_unit_cost > 0) {
      var note = el(
        'p',
        'intermittent-impact-nocost',
        summary.item_sites_without_unit_cost +
          ' item-sites have no unit cost and are not in the dollar figures.'
      );
      note.setAttribute('data-testid', 'intermittent-impact-nocost');
      card.appendChild(note);
    }
    return card;
  }

  // The table in its own horizontal scroll container, so a narrow page
  // never scrolls sideways.
  function renderImpactTable(rows) {
    var impact = state.impact;
    var showAdopted = hasAdoptedInfo(rows);
    var showActions = showAdopted && impact.isAdmin;
    var wrap = el('div', 'intermittent-impact-table-wrap');
    var table = el('table', 'intermittent-impact-table');
    table.setAttribute('data-testid', 'intermittent-impact-table');

    var headRow = el('tr');
    var columns = [
      'Item',
      'Site',
      'Class',
      'ERP reorder point',
      'Empirical reorder point',
      'Change ($)',
    ];
    if (showAdopted) {
      columns.push('Adopted');
    }
    for (var i = 0; i < columns.length; i++) {
      headRow.appendChild(el('th', null, columns[i]));
    }
    if (showActions) {
      // The action column's header carries no text: its buttons are
      // labelled by their own text.
      var actionHead = el('th', null);
      actionHead.setAttribute('aria-label', 'Actions');
      headRow.appendChild(actionHead);
    }
    var thead = el('thead');
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    for (var j = 0; j < rows.length; j++) {
      tbody.appendChild(renderImpactRow(rows[j], showAdopted, showActions));
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    return wrap;
  }

  // One row per item-site: a null value shows "—", every cell text.
  // The adoption status ("Yes"/"No") and the admin-only action button
  // render only when the read carries them.
  function renderImpactRow(row, showAdopted, showActions) {
    var impact = state.impact;
    var tr = el('tr');
    tr.appendChild(el('td', 'intermittent-impact-item', text(row.item_code)));
    tr.appendChild(el('td', 'intermittent-impact-site', text(row.site_code)));
    tr.appendChild(el('td', 'intermittent-impact-class', text(row.demand_class)));
    tr.appendChild(
      el(
        'td',
        'intermittent-impact-erp',
        row.current_reorder_point === null
          ? '\u2014'
          : formatUnits(row.current_reorder_point)
      )
    );
    tr.appendChild(
      el('td', 'intermittent-impact-empirical', formatUnits(row.empirical_reorder_point_units))
    );
    tr.appendChild(
      el(
        'td',
        'intermittent-impact-change',
        row.dollar_delta === null ? '\u2014' : formatSignedDollars(row.dollar_delta)
      )
    );
    if (showAdopted) {
      tr.appendChild(
        el('td', 'intermittent-impact-adopted', row.adopted === true ? 'Yes' : 'No')
      );
    }
    if (showActions) {
      var adopted = row.adopted === true;
      var actionButton = el(
        'button',
        adopted ? 'btn btn-secondary ii-withdraw' : 'btn btn-secondary ii-adopt',
        adopted ? 'Withdraw' : 'Adopt'
      );
      actionButton.type = 'button';
      actionButton.setAttribute(
        'data-testid',
        adopted ? 'intermittent-impact-withdraw' : 'intermittent-impact-adopt'
      );
      actionButton.setAttribute('data-item-code', text(row.item_code));
      actionButton.setAttribute('data-site-code', text(row.site_code));
      actionButton.disabled = impact.busy;
      var actionCell = el('td', 'intermittent-impact-action');
      actionCell.appendChild(actionButton);
      tr.appendChild(actionCell);
    }
    return tr;
  }

  // The card's separate read, the way the purchasing budget card reads
  // its own data: its own state, its own sequence and its own
  // re-render. A non-200 answer, a network failure or a 200 with a
  // malformed body all end with no card and no message; an answer that
  // arrives after a reset (a stale sequence) is dropped.
  function startImpactLoad() {
    var impact = state.impact;
    if (impact.loading) {
      return;
    }
    impact.loading = true;
    impact.data = null;
    render();
    var seq = ++impactLoadSeq;
    // The same /api/auth/me roles check the mappings card uses: only a
    // signed-in user whose roles include "admin" gets the Adopt and
    // Withdraw buttons; a failed read leaves the card read-only, as the
    // mappings card does.
    var meCall = global.Api.get(ME_PATH).then(
      function (me) {
        return !!(
          me &&
          me.authenticated &&
          me.user &&
          Array.isArray(me.user.roles) &&
          me.user.roles.indexOf('admin') !== -1
        );
      },
      function () {
        return false;
      }
    );
    Promise.all([meCall, global.Api.get(IMPACT_PATH)]).then(
      function (results) {
        if (seq !== impactLoadSeq) {
          return;
        }
        impact.loading = false;
        impact.isAdmin = results[0];
        if (isImpactPayload(results[1])) {
          impact.data = results[1];
        }
        render();
      },
      function () {
        if (seq !== impactLoadSeq) {
          return;
        }
        impact.loading = false;
        impact.data = null;
        render();
      }
    );
  }

  // Adopt PUTs the row's pair to /api/empirical-adoptions; withdraw
  // DELETEs the same path with the pair as query parameters. One
  // in-flight flag is shared by both, so every button stays disabled
  // while a request is out. A success re-fetches the impact read — the
  // adoption state is the endpoint's to report — and a failure shows
  // the message inline and leaves the table as it was.
  function adoptImpactRow(itemCode, siteCode) {
    sendImpactAdoption(itemCode, siteCode, true);
  }

  function withdrawImpactRow(itemCode, siteCode) {
    sendImpactAdoption(itemCode, siteCode, false);
  }

  function sendImpactAdoption(itemCode, siteCode, isAdopt) {
    var impact = state.impact;
    if (impact.busy || impact.loading || impact.data === null) {
      return;
    }
    impact.busy = true;
    impact.saveError = null;
    render();
    var path;
    var options;
    if (isAdopt) {
      path = ADOPTIONS_PATH;
      options = {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_code: String(itemCode),
          site_code: String(siteCode),
        }),
      };
    } else {
      path =
        ADOPTIONS_PATH +
        '?item_code=' +
        encodeURIComponent(String(itemCode)) +
        '&site_code=' +
        encodeURIComponent(String(siteCode));
      options = { method: 'DELETE' };
    }
    global.Api.request(path, options).then(
      function () {
        impact.busy = false;
        startImpactLoad();
      },
      function (error) {
        impact.busy = false;
        impact.saveError = impactErrorMessage(error);
        render();
      }
    );
  }

  // The inline card message after a failed adopt or withdraw: the
  // request's own message after the fixed prefix — api.js puts an HTTP
  // answer's string detail into error.message verbatim.
  function impactErrorMessage(error) {
    var message = error && error.message ? String(error.message) : 'the request failed.';
    return IMPACT_SAVE_FAILED_PREFIX + message;
  }

  // The view's boot passes one host object: the nine names bind to
  // module variables of the same names, so the card's code reads
  // and calls them unchanged.
  function attach(host) {
    el = host.el;
    text = host.text;
    render = host.render;
    isWholeNumber = host.isWholeNumber;
    isPlainNumber = host.isPlainNumber;
    formatDollars = host.formatDollars;
    formatSignedDollars = host.formatSignedDollars;
    formatUnits = host.formatUnits;
    ME_PATH = host.ME_PATH;
  }

  // The view's activate calls load() in PANEL_NAMES order, right
  // after the budgets panel's: the card's own read.
  function load() {
    startImpactLoad();
  }

  // The view's reset calls reset(): bump the request sequence and
  // start the card from a new state.
  function reset() {
    impactLoadSeq += 1;
    state.impact = newImpactState();
  }

  // The view's render() calls render(): the card appends to
  // #settings-root right after the purchasing budget card, where the
  // view appended it before the panel took it over. A failed or
  // invalid read renders no card at all, so the append is conditional;
  // without the panel's script there is no card, and the cards after
  // it render as before.
  function appendPanel() {
    var card = renderImpactCard();
    if (!card) {
      return;
    }
    var root = document.getElementById('settings-root');
    if (!root) {
      return;
    }
    root.appendChild(card);
  }

  // The view's old adopt and withdraw branches: each answers true
  // when the button was the card's.
  function click(button) {
    if (button.classList.contains('ii-adopt')) {
      adoptImpactRow(
        button.getAttribute('data-item-code'),
        button.getAttribute('data-site-code')
      );
      return true;
    }
    if (button.classList.contains('ii-withdraw')) {
      withdrawImpactRow(
        button.getAttribute('data-item-code'),
        button.getAttribute('data-site-code')
      );
      return true;
    }
    return false;
  }

  // The card has no field: no input target is the card's.
  function input(target) {
    return false;
  }

  // The view finds the panel on window.SettingsPanels in the order of
  // its PANEL_NAMES; a registration made earlier keeps the panel it
  // made.
  global.SettingsPanels = global.SettingsPanels || {};
  if (!global.SettingsPanels.impact) {
    global.SettingsPanels.impact = {
      attach: attach,
      render: appendPanel,
      load: load,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
