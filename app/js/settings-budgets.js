// AIERP planner screen — the budgets panel of the Settings view
// (#/settings): the "Purchasing budget" card
// ([data-testid="purchase-budgets"]), a card in a module of its own,
// rendered under #settings-root after the .settings wrap (a sibling
// of it, not a child of it, so the wrap keeps exactly the System,
// Personal and mappings cards).
//
// The panel registers on window.SettingsPanels under the name
// 'budgets', as an object with six functions: attach(host);
// render(), load() and reset(); and click(button) and input(target),
// each answering true when the event was the card's — click for the
// card's Retry, Save, Delete and Use buttons, input for the month
// and amount fields. The view attaches it at boot with one host
// object — the view's root element as rootEl and el, text,
// formatDate, normalizeRequestError, render, ADMIN_NOTE and ME_PATH —
// and the module binds the seven names it uses to variables of its
// own, so the card's code reads and calls them as it did in the
// view. The card's state is state.budgets, guarded by
// budgetsLoadSeq; reset() bumps the sequence and starts the card
// from a new state, its draft included, render() appends the card to
// #settings-root right after the .settings wrap where the view calls
// it, and load() starts the card's read.
//
// The card — "Purchasing budget" ([data-testid="purchase-budgets"]) —
// lists the stored per-month purchasing budgets, one row per stored
// month in the order the API returns them: the month ("Nov 2026"),
// the amount in whole dollars with thousands separators ("$250,001")
// and when the budget was last updated ("Updated 2026-10-17 by
// jason"); with no budgets an empty note. Whenever at least one
// budget is stored, a header row labels the three columns directly
// above the rows — the rows and the header share the same fixed
// column template, so each label sits above its values — and is
// hidden with the list empty or at narrow widths, where the row
// stacks its values left-aligned. Whether the viewer is an admin is
// read from GET /api/auth/me roles exactly as the mappings card
// does. For an admin the card carries a set form
// ([data-testid="purchase-budget-form"] — a labelled month input and
// a labelled amount input, and a Save button) that PUTs
// {"amount": <number>} to /api/purchase-budgets/{month} and then
// reloads the list; an empty month, an empty amount or a negative
// amount sends nothing and shows an inline message, and a failed save
// or delete shows the response's detail inline and leaves the form's
// values. Each row carries a Delete button that DELETEs
// /api/purchase-budgets/{month} and reloads the list. For a non-admin
// the card is read-only — no form and no Delete — and reads "Only an
// admin can change this." A failed load shows an inline error with a
// Retry. Below the stored rows (or the empty note), the proposals
// section ([data-testid="purchase-budget-proposals"]) shows the
// plan's proposed budgets, read from
// GET /api/purchase-budgets/proposals beside the card's other load
// reads: the note
// ([data-testid="purchase-budget-proposals-note"]) reads "Proposed
// from the plan's committed and planned spend, plus
// <margin times 100, at most one decimal>%", directly after the note
// the record line
// ([data-testid="purchase-budget-proposals-record"]) — while the
// answer's record.with_proposal is above 0 it reads "Budgets saved
// at the proposal: <taken> of <with_proposal>", gaining
// " (<below> below, <above> above)" when below or above is above 0,
// and with with_proposal at 0 it reads "No budget saved against a
// proposal yet."; the line is left out when the answer carries no
// record or its saved, with_proposal, taken, below and above are not
// all finite numbers — and one row per used
// month in the answer's order
// ([data-testid="purchase-budget-proposal", with data-month]) — the
// month formatted like the stored rows', "Proposed
// $<proposed_budget>" and "Spend $<total_spend>" in the stored
// rows' amount format — reusing the stored rows' column template
// where it fits, so at 390x844 the page does not scroll sideways.
// For an admin each row also carries a Use button
// ([data-testid="purchase-budget-use"]) that sets the set form's
// month and amount to the row's month and proposed budget, sends no
// request and leaves the form showing them; for a non-admin there is
// no Use button. The answer is usable only when it is an object
// whose margin is a finite number and whose months is an array; a
// month entry is used only when its month is a YYYY-MM string and
// its proposed_budget and total_spend are finite numbers — any other
// entry is skipped, and with no entry left the section is left out.
// A failed read (any status or a network error) or an unusable body
// leaves the proposals out and the card renders exactly as before:
// the read runs under its own catch, which answers null, beside the
// roles read and the budgets read, and it is re-read with every
// reload of the card, after a save or a delete too.
//
// Every call goes through app/js/api.js:
//   * GET /api/purchase-budgets — the stored per-month budgets;
//   * GET /api/purchase-budgets/proposals — the proposed budgets of
//     the projected spend horizon (the margin and one entry per
//     month), the purchasing budget card's proposals read, sent
//     beside the card's other load reads (the roles read and the
//     budgets read) and re-sent on every reload of the card, after a
//     save or a delete too; it has its own catch that answers null,
//     so a failed read (any status or a network error) or an
//     unusable body leaves the proposals out and the card renders
//     as before; a usable body is an object whose margin is a finite
//     number and whose months is an array, a month entry used only
//     when its month is a YYYY-MM string and its proposed_budget and
//     total_spend are finite numbers, any other entry skipped, and
//     with no entry left the proposals left out; the answer's record
//     is used for the record line only when its saved, with_proposal,
//     taken, below and above are all finite numbers — a missing or
//     unusable record leaves only the line out;
//   * PUT /api/purchase-budgets/{month} (body {"amount": <number>}) —
//     an admin stores one month's budget;
//   * DELETE /api/purchase-budgets/{month} — an admin removes one;
//   * GET /api/auth/me — the admin role, read exactly as queue.js does.
//
// Every value from the API is inserted as text (textContent), never as
// HTML.
(function (global) {
  'use strict';

  var BUDGETS_PATH = '/api/purchase-budgets';
  var PROPOSALS_PATH = '/api/purchase-budgets/proposals';
  var BUDGETS_TITLE = 'Purchasing budget';
  var BUDGETS_EMPTY_NOTE = 'No purchasing budget set.';
  // The inline card message when a save or delete fails and the answer
  // carries no detail of its own.
  var BUDGET_FAILED_MESSAGE = 'The budget could not be saved. Try again.';
  // The inline form messages for a save that must not go out.
  var BUDGET_MONTH_REQUIRED = 'Choose a month.';
  var BUDGET_AMOUNT_REQUIRED = 'Enter an amount.';
  var BUDGET_AMOUNT_NOT_A_NUMBER = 'The amount must be a number.';
  var BUDGET_AMOUNT_NEGATIVE = "The amount can't be negative.";
  // The short month names of "Nov 2026" (January is index 0).
  var MONTH_ABBREV = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // The seven names the view's attach(host) passes over: the
  // card's code reads and calls them by these names, exactly as
  // it did in the view.
  var el = null;
  var text = null;
  var formatDate = null;
  var normalizeRequestError = null;
  var render = null;
  var ADMIN_NOTE = '';
  var ME_PATH = '';

  var state = {
    budgets: newBudgetsState(), // the purchasing budget card's state
  };
  var budgetsLoadSeq = 0;

  // The purchasing budget card's state: the rows as served, the
  // validated proposals answer (null while the read is out, after a
  // failed or unusable read and after a reset), whether the viewer is
  // an admin (the same GET /api/auth/me roles check), one in-flight
  // flag shared by the save and the delete, and the set form's draft
  // — kept across re-loads so a view switch does not lose what the
  // planner typed.
  function newBudgetsState() {
    return {
      loading: false,
      error: null,
      rows: [],
      proposals: null,
      isAdmin: false,
      busy: false,
      saveError: null,
      draft: { month: '', amount: '' },
    };
  }

  /* --------------------- purchasing budgets -------------------------- */

  // A well-formed budget row as served: a non-blank month and a
  // finite amount. Anything else is dropped, as with the mappings.
  function isBudget(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      typeof value.month === 'string' &&
      value.month !== '' &&
      typeof value.amount === 'number' &&
      isFinite(value.amount)
    );
  }

  // "Nov 2026" from a stored "YYYY-MM" month; the raw text when it is
  // not a parseable month.
  function formatBudgetMonth(month) {
    var text = String(month);
    var match = /^(\d{4})-(\d{2})$/.exec(text);
    if (!match) {
      return text;
    }
    var monthNumber = parseInt(match[2], 10);
    if (monthNumber < 1 || monthNumber > 12) {
      return text;
    }
    return MONTH_ABBREV[monthNumber - 1] + ' ' + match[1];
  }

  // "$250,001" — the amount in whole dollars with thousands
  // separators (250000.5 rounds to 250001).
  function formatBudgetAmount(amount) {
    return '$' + Math.round(amount).toLocaleString('en-US');
  }

  // "Updated 2026-10-17 by jason" — the date and the person fall away
  // independently when the API does not carry them.
  function budgetUpdatedText(row) {
    var date = formatDate(row.updated_at);
    var by = row.updated_by === null || row.updated_by === undefined ? '' : String(row.updated_by);
    if (date !== '' && by.trim() !== '') {
      return 'Updated ' + date + ' by ' + by;
    }
    if (date !== '') {
      return 'Updated ' + date;
    }
    if (by.trim() !== '') {
      return 'Updated by ' + by;
    }
    return 'Updated';
  }

  // One month entry of the proposals answer, as used: the month a
  // YYYY-MM string (the API's own month pattern) and the proposed
  // budget and the total spend finite numbers. Any other entry is
  // skipped by the caller.
  function isProposalMonth(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      typeof value.month === 'string' &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(value.month) &&
      typeof value.proposed_budget === 'number' &&
      isFinite(value.proposed_budget) &&
      typeof value.total_spend === 'number' &&
      isFinite(value.total_spend)
    );
  }

  // The record measure of the proposals answer, as used: an object
  // whose saved, with_proposal, taken, below and above are all
  // finite numbers. Anything else — no record at all, a non-object,
  // or one of the five not a finite number — answers null and the
  // record line is left out, the rest of the section rendering as
  // before.
  function usableRecord(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      return null;
    }
    var keys = ['saved', 'with_proposal', 'taken', 'below', 'above'];
    for (var i = 0; i < keys.length; i++) {
      var value = record[keys[i]];
      if (typeof value !== 'number' || !isFinite(value)) {
        return null;
      }
    }
    return {
      saved: record.saved,
      with_proposal: record.with_proposal,
      taken: record.taken,
      below: record.below,
      above: record.above,
    };
  }

  // A usable proposals answer: an object whose margin is a finite
  // number and whose months is an array, with at least one usable
  // month entry. Anything less answers null — the card renders as
  // before, with no proposals section.
  function usableProposals(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return null;
    }
    if (typeof body.margin !== 'number' || !isFinite(body.margin)) {
      return null;
    }
    if (!Array.isArray(body.months)) {
      return null;
    }
    var months = [];
    for (var i = 0; i < body.months.length; i++) {
      var entry = body.months[i];
      if (isProposalMonth(entry)) {
        months.push({
          month: entry.month,
          proposed_budget: entry.proposed_budget,
          total_spend: entry.total_spend,
        });
      }
    }
    if (months.length === 0) {
      return null;
    }
    return { margin: body.margin, months: months, record: usableRecord(body.record) };
  }

  // "5" for 0.05 and "12.5" for 0.125 — the margin as a percent with
  // at most one decimal (no trailing .0).
  function proposalMarginPercent(margin) {
    var text = (margin * 100).toFixed(1);
    if (text.charAt(text.length - 2) === '.' && text.charAt(text.length - 1) === '0') {
      return text.slice(0, -2);
    }
    return text;
  }

  function renderBudgetsCard() {
    var budgets = state.budgets;
    var card = el('article', 'card settings-card purchase-budgets-card');
    card.setAttribute('data-testid', 'purchase-budgets');
    card.setAttribute('aria-label', BUDGETS_TITLE);
    card.appendChild(el('h2', 'settings-card-title', BUDGETS_TITLE));
    if (budgets.loading) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row-skel'));
      card.appendChild(row);
      return card;
    }
    if (budgets.error) {
      // A failed read: the same inline error shape as the settings
      // list, with its own Retry.
      var box = el('div', 'settings-load-error');
      box.setAttribute('role', 'alert');
      box.appendChild(el('p', 'settings-load-error-msg', budgets.error));
      var retry = el('button', 'btn btn-secondary purchase-budgets-retry', 'Retry');
      retry.type = 'button';
      box.appendChild(retry);
      card.appendChild(box);
      return card;
    }
    if (budgets.isAdmin) {
      card.appendChild(renderBudgetsForm());
      if (budgets.saveError) {
        var error = el('p', 'settings-row-error', budgets.saveError);
        error.setAttribute('role', 'alert');
        card.appendChild(error);
      }
    }
    // The header row labels the columns directly above the rows, in
    // the rows' own column template; it is not shown while the list is
    // empty (there is nothing to label).
    if (budgets.rows.length > 0) {
      card.appendChild(renderBudgetsHead());
    }
    for (var i = 0; i < budgets.rows.length; i++) {
      card.appendChild(renderBudgetRow(budgets.rows[i], budgets.isAdmin));
    }
    if (budgets.rows.length === 0) {
      card.appendChild(el('p', 'settings-row-note purchase-budgets-empty', BUDGETS_EMPTY_NOTE));
    }
    if (budgets.proposals) {
      card.appendChild(renderBudgetProposals(budgets.isAdmin));
    }
    if (!budgets.isAdmin) {
      card.appendChild(el('p', 'settings-row-note', ADMIN_NOTE));
    }
    return card;
  }

  // The header row that labels the row's columns: it reuses the
  // row's cell classes — and hence the CSS column template — so each
  // label lines up with its values.
  function renderBudgetsHead() {
    var head = el('div', 'purchase-budget-head');
    head.setAttribute('data-testid', 'purchase-budget-head');
    head.appendChild(el('span', 'purchase-budget-month', 'Month'));
    head.appendChild(el('span', 'purchase-budget-amount', 'Budget'));
    head.appendChild(el('span', 'purchase-budget-updated', 'Updated'));
    return head;
  }

  function renderBudgetRow(row, isAdmin) {
    var budgets = state.budgets;

    var budgetRow = el('div', 'settings-row purchase-budget-row');
    budgetRow.setAttribute('data-testid', 'purchase-budget-row');
    budgetRow.setAttribute('data-month', row.month);
    budgetRow.setAttribute('data-row', 'budget ' + row.month);

    budgetRow.appendChild(el('span', 'purchase-budget-month', formatBudgetMonth(row.month)));
    budgetRow.appendChild(el('span', 'purchase-budget-amount', formatBudgetAmount(row.amount)));
    budgetRow.appendChild(el('span', 'purchase-budget-updated', budgetUpdatedText(row)));

    if (isAdmin) {
      var deleteButton = el('button', 'btn btn-secondary purchase-budget-delete', 'Delete');
      deleteButton.type = 'button';
      deleteButton.setAttribute('data-month', row.month);
      deleteButton.disabled = budgets.busy;
      budgetRow.appendChild(deleteButton);
    }
    return budgetRow;
  }

  // The proposals section: the note, the record line (while the
  // answer's record is usable) and one row per used month, in the
  // answer's order. Every node is built with textContent, so no
  // answer value ever becomes an HTML string. It sits in the card
  // after the stored rows (or the empty note) and before the
  // non-admin note.
  function renderBudgetProposals(isAdmin) {
    var proposals = state.budgets.proposals;

    var block = el('div', 'purchase-budget-proposals');
    block.setAttribute('data-testid', 'purchase-budget-proposals');
    var note = el(
      'p',
      'settings-row-note purchase-budget-proposals-note',
      "Proposed from the plan's committed and planned spend, plus " +
        proposalMarginPercent(proposals.margin) +
        '%.'
    );
    note.setAttribute('data-testid', 'purchase-budget-proposals-note');
    block.appendChild(note);
    if (proposals.record) {
      block.appendChild(renderBudgetProposalRecord(proposals.record));
    }
    for (var i = 0; i < proposals.months.length; i++) {
      block.appendChild(renderBudgetProposalRow(proposals.months[i], isAdmin));
    }
    return block;
  }

  // The record line, directly after the note: while with_proposal is
  // above 0 it reads "Budgets saved at the proposal: <taken> of
  // <with_proposal>", gaining " (<below> below, <above> above)" when
  // below or above is above 0, and with with_proposal at 0 it reads
  // "No budget saved against a proposal yet." Built with textContent,
  // so no record value ever becomes an HTML string.
  function renderBudgetProposalRecord(record) {
    var line;
    if (record.with_proposal > 0) {
      line = 'Budgets saved at the proposal: ' + record.taken + ' of ' + record.with_proposal;
      if (record.below > 0 || record.above > 0) {
        line = line + ' (' + record.below + ' below, ' + record.above + ' above)';
      }
    } else {
      line = 'No budget saved against a proposal yet.';
    }
    var node = el('p', 'settings-row-note purchase-budget-proposals-record', line);
    node.setAttribute('data-testid', 'purchase-budget-proposals-record');
    return node;
  }

  // One proposals row, reusing the stored rows' column template where
  // it fits: the month formatted like the stored rows', the proposed
  // budget and the total spend in the stored rows' amount format, and
  // — for an admin — the Use button where the Delete sits.
  function renderBudgetProposalRow(entry, isAdmin) {
    var budgets = state.budgets;

    var proposalRow = el('div', 'settings-row purchase-budget-row purchase-budget-proposal');
    proposalRow.setAttribute('data-testid', 'purchase-budget-proposal');
    proposalRow.setAttribute('data-month', entry.month);
    proposalRow.setAttribute('data-row', 'proposal ' + entry.month);

    proposalRow.appendChild(el('span', 'purchase-budget-month', formatBudgetMonth(entry.month)));
    proposalRow.appendChild(
      el('span', 'purchase-budget-amount', 'Proposed ' + formatBudgetAmount(entry.proposed_budget))
    );
    proposalRow.appendChild(
      el('span', 'purchase-budget-updated', 'Spend ' + formatBudgetAmount(entry.total_spend))
    );

    if (isAdmin) {
      var useButton = el('button', 'btn btn-secondary purchase-budget-use', 'Use');
      useButton.type = 'button';
      useButton.setAttribute('data-testid', 'purchase-budget-use');
      useButton.setAttribute('data-month', entry.month);
      useButton.disabled = budgets.busy;
      proposalRow.appendChild(useButton);
    }
    return proposalRow;
  }

  function renderBudgetsForm() {
    var draft = state.budgets.draft;

    var form = el('form', 'purchase-budgets-form settings-row');
    form.setAttribute('data-testid', 'purchase-budget-form');
    form.noValidate = true;

    var fields = el('div', 'purchase-budgets-fields');

    var monthField = el('div', 'purchase-budget-field');
    var monthLabel = el('label', 'purchase-budget-label', 'Month');
    monthLabel.setAttribute('for', 'purchase-budget-month');
    var monthInput = el('input', 'purchase-budget-input');
    monthInput.id = 'purchase-budget-month';
    monthInput.setAttribute('type', 'month');
    monthInput.setAttribute('data-testid', 'purchase-budget-month');
    monthInput.value = draft.month;
    monthField.appendChild(monthLabel);
    monthField.appendChild(monthInput);
    fields.appendChild(monthField);

    var amountField = el('div', 'purchase-budget-field');
    var amountLabel = el('label', 'purchase-budget-label', 'Amount');
    amountLabel.setAttribute('for', 'purchase-budget-amount');
    var amountInput = el('input', 'purchase-budget-input');
    amountInput.id = 'purchase-budget-amount';
    amountInput.setAttribute('type', 'number');
    amountInput.setAttribute('min', '0');
    amountInput.setAttribute('step', '0.01');
    amountInput.setAttribute('data-testid', 'purchase-budget-amount');
    amountInput.value = draft.amount;
    amountField.appendChild(amountLabel);
    amountField.appendChild(amountInput);
    fields.appendChild(amountField);

    form.appendChild(fields);

    // Save stays enabled while the inputs are invalid: a click with an
    // empty month, an empty amount or a negative amount must send
    // nothing but still show its inline message. It disables only
    // while a request is out.
    var save = el('button', 'btn btn-primary purchase-budget-save', 'Save');
    save.id = 'purchase-budget-save';
    save.type = 'button';
    save.setAttribute('data-testid', 'purchase-budget-save');
    save.disabled = state.budgets.busy;
    form.appendChild(save);
    return form;
  }

  function startBudgetsLoad() {
    var budgets = state.budgets;
    if (budgets.loading) {
      return;
    }
    budgets.loading = true;
    budgets.error = null;
    budgets.rows = [];
    budgets.saveError = null;
    render();
    var seq = ++budgetsLoadSeq;
    // The same /api/auth/me roles check the mappings card uses: only a
    // signed-in user whose roles include "admin" gets the set form and
    // the Delete; a failed read leaves the card read-only, as the
    // mappings card does.
    var meCall = global.Api.get(ME_PATH).then(
      function (me) {
        return window.Shared.isAdmin(me);
      },
      function () {
        return false;
      }
    );
    // The proposals' own read, beside the roles read and the budgets
    // read: its own catch answers null, so a failed read (any status
    // or a network error) or an unusable body leaves the proposals
    // out and the card renders as before.
    var proposalsCall = global.Api.get(PROPOSALS_PATH).then(
      function (body) {
        return usableProposals(body);
      },
      function () {
        return null;
      }
    );
    Promise.all([meCall, global.Api.get(BUDGETS_PATH), proposalsCall]).then(
      function (results) {
        if (seq !== budgetsLoadSeq) {
          return;
        }
        var rows = Array.isArray(results[1]) ? results[1] : [];
        var valid = [];
        for (var i = 0; i < rows.length; i++) {
          if (isBudget(rows[i])) {
            valid.push(rows[i]);
          }
        }
        budgets.isAdmin = results[0];
        budgets.rows = valid;
        budgets.proposals = results[2];
        budgets.loading = false;
        render();
      },
      function (error) {
        if (seq !== budgetsLoadSeq) {
          return;
        }
        budgets.loading = false;
        budgets.error =
          error && error.message
            ? String(error.message)
            : 'The budgets could not be loaded. Please try again.';
        render();
      }
    );
  }

  // Save validates locally first — an empty month, an empty amount or
  // a negative amount sends nothing and shows its message inline —
  // then PUTs {"amount": <number>} to the month's path and reloads
  // the list. A failed save shows the detail inline and leaves the
  // form's values.
  function saveBudget() {
    var budgets = state.budgets;
    if (!budgets.isAdmin || budgets.busy || budgets.loading || budgets.error !== null) {
      return;
    }
    var month = budgets.draft.month.trim();
    var amountText = budgets.draft.amount.trim();
    if (month === '') {
      budgets.saveError = BUDGET_MONTH_REQUIRED;
      render();
      return;
    }
    if (amountText === '') {
      budgets.saveError = BUDGET_AMOUNT_REQUIRED;
      render();
      return;
    }
    var amount = Number(amountText);
    if (!isFinite(amount)) {
      budgets.saveError = BUDGET_AMOUNT_NOT_A_NUMBER;
      render();
      return;
    }
    if (amount < 0) {
      budgets.saveError = BUDGET_AMOUNT_NEGATIVE;
      render();
      return;
    }
    budgets.busy = true;
    budgets.saveError = null;
    render();
    global.Api.request(BUDGETS_PATH + '/' + encodeURIComponent(month), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amount }),
    }).then(
      function () {
        budgets.busy = false;
        startBudgetsLoad();
      },
      function (error) {
        budgets.busy = false;
        budgets.saveError = budgetErrorMessage(error);
        render();
      }
    );
  }

  // Delete DELETEs the month's path and reloads the list; a failed
  // delete shows the detail inline and leaves the card usable.
  function deleteBudget(month) {
    var budgets = state.budgets;
    if (budgets.busy || budgets.loading || budgets.error !== null) {
      return;
    }
    budgets.busy = true;
    budgets.saveError = null;
    render();
    global.Api.request(BUDGETS_PATH + '/' + encodeURIComponent(String(month)), {
      method: 'DELETE',
    }).then(
      function () {
        budgets.busy = false;
        startBudgetsLoad();
      },
      function (error) {
        budgets.busy = false;
        budgets.saveError = budgetErrorMessage(error);
        render();
      }
    );
  }

  // The Use button of a proposals row: it sets the set form's month
  // and amount to the row's month and proposed budget and re-renders,
  // so the form shows them. It sends no request.
  function useBudgetProposal(month) {
    var budgets = state.budgets;
    if (!budgets.isAdmin || !budgets.proposals) {
      return;
    }
    for (var i = 0; i < budgets.proposals.months.length; i++) {
      var entry = budgets.proposals.months[i];
      if (entry.month === month) {
        budgets.draft.month = entry.month;
        budgets.draft.amount = String(entry.proposed_budget);
        render();
        return;
      }
    }
  }

  // The inline card message after a failed save or delete: the
  // response's detail when an HTTP error answer carried one — api.js
  // puts a detail into error.message as text: a string as it is, a
  // validation list as <field>: <message> entries, an object's
  // message, anything else as its JSON — the fixed message otherwise.
  function budgetErrorMessage(error) {
    var normalized = normalizeRequestError(error);
    if (
      normalized.status !== null &&
      normalized.message !== '' &&
      !/^Request failed \(\d+\)\.$/.test(normalized.message)
    ) {
      return normalized.message;
    }
    return BUDGET_FAILED_MESSAGE;
  }

  // The view's boot passes one host object: the seven names bind to
  // module variables of the same names, so the card's code reads
  // and calls them unchanged.
  function attach(host) {
    el = host.el;
    text = host.text;
    formatDate = host.formatDate;
    normalizeRequestError = host.normalizeRequestError;
    render = host.render;
    ADMIN_NOTE = host.ADMIN_NOTE;
    ME_PATH = host.ME_PATH;
  }

  // The view's activate calls load() in PANEL_NAMES order, right
  // after the mappings panel's: the card's own read.
  function load() {
    startBudgetsLoad();
  }

  // The view's reset calls reset(): bump the request sequence and
  // start the card from a new state, its draft included.
  function reset() {
    budgetsLoadSeq += 1;
    state.budgets = newBudgetsState();
  }

  // The view's render calls render(): the card appends under
  // #settings-root right after the .settings wrap, where the
  // view appended it before the panel took it over.
  function renderPanel() {
    var root = document.getElementById('settings-root');
    if (!root) {
      return;
    }
    if (!root.querySelector('.settings')) {
      return;
    }
    root.appendChild(renderBudgetsCard());
  }

  // The view's old budget branches: each answers true when the
  // event was the card's.
  function click(button) {
    if (button.classList.contains('purchase-budgets-retry')) {
      startBudgetsLoad();
      return true;
    }
    if (button.id === 'purchase-budget-save') {
      saveBudget();
      return true;
    }
    if (button.classList.contains('purchase-budget-delete')) {
      deleteBudget(button.getAttribute('data-month'));
      return true;
    }
    if (button.classList.contains('purchase-budget-use')) {
      useBudgetProposal(button.getAttribute('data-month'));
      return true;
    }
    return false;
  }

  function input(target) {
    if (target.id === 'purchase-budget-month') {
      state.budgets.draft.month = target.value;
      return true;
    }
    if (target.id === 'purchase-budget-amount') {
      state.budgets.draft.amount = target.value;
      return true;
    }
    return false;
  }

  // The view finds the panel on window.SettingsPanels in the order of
  // its PANEL_NAMES; a registration made earlier keeps the panel it
  // made.
  global.SettingsPanels = global.SettingsPanels || {};
  if (!global.SettingsPanels.budgets) {
    global.SettingsPanels.budgets = {
      attach: attach,
      render: renderPanel,
      load: load,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
