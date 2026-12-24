// AIERP planner screen — the Buffers view's "Planned adjustments"
// panel: a section of the Buffers view (#/buffers, app/js/buffers.js)
// in a module of its own, loaded right before the view. It registers
// itself on window.BuffersPanels under its name, "adjustments", as
// an object with four functions: attach(host), which binds the
// host's render, sectionShellHtml, pairText, factorText,
// reloadEverything and isAdmin to module variables of the same
// names and adds the panel's own click, submit and input listeners
// to the host's root element; render(), which returns the
// section's HTML; load(), which sends the section's three reads;
// and reset(), which moves the section's three sequences and its
// save generation on by one and puts its state back to a fresh
// state, without rendering. At boot, right after the view adds its
// three listeners and before
// its first render, the view attaches the panel with one host object
// holding the view's render, sectionShellHtml, pairText, zoneValue
// and factorText and reloadEverything, its root element as rootEl,
// and isAdmin(), a function that answers the view's state.isAdmin.
// The view calls the panel where it handled the section: its render()
// right after the suggested buffers section, where the section
// rendered; its load() right after the suggested buffers' read; and
// its reset() where the view blanked the section's state, before its
// render(). A panel with controls listens for their events on rootEl
// itself. The view's header quotes the section as: "Planned
// adjustments", the adjustments panel's section
// (app/js/buffers-adjustments.js; see "Panels" at the end of this
// header).
//
// The section ([data-testid="buffers-adjustments"]) is GET
// /api/ddmrp/adjustments: one line per adjustment (the scope
// "All buffers" or item / site, the window "<start> – <end>",
// "×<factor>", the note); for an admin an add form
// ([data-testid="buffers-adjust-add"]) with optional item and
// site, start and end dates, factor and note, that sends POST
// /api/ddmrp/adjustments. The six-field draft follows each
// keystroke — the panel's input listener on the view's root copies
// every field's value into it as it is typed — so a rebuild before
// the save keeps what was typed, and a 409, 422 or 404 shows the
// server's detail inline and keeps the draft. A Delete per line
// ([data-testid="buffers-adjust-delete"]) that, after the inline
// "Delete this adjustment?", sends the DELETE with the id. Any
// other failure shows "The change could not be saved.".
// While an add or a delete is out, the form's six fields, its
// "Add adjustment" button, every line's Delete and every
// proposal's Use are disabled, and a Use that still arrives does
// nothing: a refusal then shows against the values that were sent,
// and a success clears only those.
// Directly after the stored lines (or their empty note), and
// before the add form, a proposals block
// ([data-testid="buffers-adjust-proposals"]) — GET
// /api/ddmrp/adjustments/proposals, fetched with the sections on
// activation and Refresh under its own request-sequence guard
// (proposalsSeq, advanced by the sign-out reset) and with no
// note and no loading placeholder: a failed read (any status or
// a network error) or any body that is not an object whose
// "proposals" is an array with at least one well-formed line
// (string item_code, site_code, start_on and end_on; finite
// factor, forecast_daily and adu_base) leaves the block out and
// the section renders exactly as before. Shown, the block leads
// "Proposed from the forecast" and lists one line per proposal
// ([data-testid="buffers-adjust-proposal"]) in the answer's
// order, reusing the adjustments' list classes: the pair, the
// window "<start_on> – <end_on>", "×<factor>", "forecast
// <forecast_daily>/day against <adu_base>/day" (one decimal
// each; a numeric uncorrected_daily adds "(corrected from
// <uncorrected_daily>)" after the forecast figure) and, when
// existing_factor is not null, "now ×<existing_factor>". For an
// admin each line ends with a "Use" button
// ([data-testid="buffers-adjust-use"]) that types the proposal
// into the add form's draft — item and site, start and end dates,
// the factor as String(factor) and the note "Proposed from the
// forecast: <forecast_daily>/day against <adu_base>/day" (with
// the same corrected-from figure, when the proposal carries
// one) — and clears a previous add error, without sending
// anything; the admin saves with "Add adjustment" as before. The
// button is disabled while an add or a delete is out.
// After the proposals block (or where the block would sit
// without it), and before the add form, a record line
// ([data-testid="buffers-adjust-record"]) — GET
// /api/ddmrp/adjustments/record, fetched with the sections on
// activation and Refresh under its own request-sequence guard
// (recordSeq, advanced by the sign-out reset) and with no note
// and no loading placeholder: a failed read (any status or a
// network error) or any body that is not an object whose
// "saved", "with_proposal", "taken", "below" and "above" are
// all whole numbers of zero or more, of the number type (a
// numeric string is not usable), leaves the line out and the
// section renders exactly as before. Shown, it reuses the note
// class and reads, in whole numbers with separators, "Saved at
// the proposal: <taken> of <with_proposal> adjustments saved
// where a factor was proposed (<below> below it, <above> above
// it)" for a with_proposal above zero, or "No adjustment has
// been saved where a factor was proposed yet." without.
//
// The three reads go out on view activation and on the Refresh
// button, with the view's other section reads, through
// app/js/api.js, under their own request-sequence guards, so a
// stale answer never renders into a newer load; a failed or
// malformed adjustments answer shows the section's line — the
// "Couldn't load the planned adjustments" line
// Shared.loadErrorText writes from the failure, with the failure's
// message when there is one — with a Retry button
// ([data-testid="buffers-adjustments-retry"]) that sends the
// section's read, GET /api/ddmrp/adjustments, again alone — not
// the proposals or the record reads — and nothing else; the
// section never blocks or replaces the main table. A saved change
// (the add form's POST or a line's DELETE)
// refetches the view's everything through the host's
// reloadEverything. Sign-out's reset moves the three sequences
// and the save generation on and puts the state back to a fresh
// state; it does not render — the view renders after it resets
// the panel.
(function (global) {
  'use strict';

  var ADJUSTMENTS_PATH = '/api/ddmrp/adjustments';
  var PROPOSALS_PATH = '/api/ddmrp/adjustments/proposals';
  var RECORD_PATH = '/api/ddmrp/adjustments/record';

  var ADJUSTMENTS_TITLE = 'Planned adjustments';
  var PROPOSALS_LEAD = 'Proposed from the forecast';
  var ADJUSTMENTS_EMPTY = 'No planned adjustments.';
  // Shared.loadErrorText writes the line from it.
  var ADJUSTMENTS_LOAD_WHAT = 'the planned adjustments';
  var ALL_BUFFERS_SCOPE = 'All buffers';
  var DELETE_ADJUSTMENT_QUESTION = 'Delete this adjustment?';

  // The add form's six fields, by name, in the form's order: the
  // draft's keys and the input listener's names.
  var ADJUST_DRAFT_FIELDS = [
    'item_code',
    'site_code',
    'start_on',
    'end_on',
    'factor',
    'note',
  ];

  var EM_DASH = '\u2014';
  var SAVE_FAILED = 'The change could not be saved.';
  var TIMES = '\u00d7'; // ×
  var EN_DASH = '\u2013'; // –

  // The "Planned adjustments" add form's draft: six fields, item and
  // site optional. It follows each keystroke — the panel's input
  // listener on the view's root copies every field's value into it
  // as it is typed — so a rebuild before the save keeps what was
  // typed, and a failed save (the 409 conflict above all) keeps the
  // object, so the re-render re-types the six fields into the form
  // instead of wiping them.
  function freshAdjustDraft() {
    return {
      item_code: '',
      site_code: '',
      start_on: '',
      end_on: '',
      factor: '',
      note: '',
    };
  }

  function freshState() {
    return {
      adjustments: null, // the newest successful adjustments answer
      adjustmentsLoading: false, // an adjustments fetch is out
      adjustmentsError: null, // the newest failed adjustments fetch's note
      adjustDraft: freshAdjustDraft(), // the six in-progress form fields
      adjustSaving: false, // an adjustment POST or DELETE is out
      adjustError: null, // the last failed adjustment add's message
      confirmAdjustDelete: null, // { id } the open adjustment delete confirm
      adjustDeleteError: null, // the last failed adjustment delete's message
      proposals: null, // the newest usable proposals answer (well-formed lines)
      record: null, // the newest usable record answer (whole figures)
    };
  }

  var state = freshState();

  // The save generation: a reset (sign-out) invalidates a POST or
  // DELETE still out the door, so it can neither render into the
  // fresh session's state nor trigger a follow-up fetch.
  var saveGen = 0;

  // The section request-sequence guards: one per read, so a stale
  // answer from one read can never render into, or blank, the
  // section.
  var adjustmentsSeq = 0;
  var proposalsSeq = 0;
  var recordSeq = 0;

  var esc = window.Shared.esc;

  var isFiniteNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // Whole units with separators (30 -> "30"); an em dash when the
  // server carries no usable figure.
  var wholeNumber = window.Shared.parsedWholeNumber;

  // The view's names, bound by attach before the panel is called:
  // the moved code calls the names it did, and the section shells
  // and renders through the view's own functions.
  var render = null;
  var sectionShellHtml = null;
  var pairText = null;
  var factorText = null;
  var reloadEverything = null;
  var isAdmin = null;

  function attach(host) {
    render = host.render;
    sectionShellHtml = host.sectionShellHtml;
    pairText = host.pairText;
    factorText = host.factorText;
    reloadEverything = host.reloadEverything;
    isAdmin = host.isAdmin;
    host.rootEl.addEventListener('click', onRootClick);
    host.rootEl.addEventListener('submit', onRootSubmit);
    host.rootEl.addEventListener('input', onRootInput);
  }

  /* ------------------------------ events ------------------------------- */

  function onRootClick(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    // The section's Retry, checked first: the section's read sent
    // again — the adjustments alone, not the proposals or the
    // record reads.
    if (target.closest('[data-testid="buffers-adjustments-retry"]')) {
      loadAdjustments();
      return;
    }
    var adjustDelete = target.closest('[data-testid="buffers-adjust-delete"]');
    if (adjustDelete) {
      openAdjustDeleteConfirm(adjustDelete.getAttribute('data-id'));
      return;
    }
    if (target.closest('[data-testid="buffers-adjust-delete-confirm"]')) {
      doDeleteAdjustment(
        target.closest('[data-testid="buffers-adjust-delete-confirm"]').getAttribute('data-id')
      );
      return;
    }
    if (target.closest('[data-testid="buffers-adjust-delete-cancel"]')) {
      cancelAdjustDeleteConfirm();
    }
    var useProposal = target.closest('[data-testid="buffers-adjust-use"]');
    if (useProposal) {
      useProposalAdjustment(useProposal.getAttribute('data-index'));
      return;
    }
  }

  function onRootSubmit(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (target.closest('[data-testid="buffers-adjust-add"]')) {
      event.preventDefault();
      readAdjustDraft(target);
      doAddAdjustment(state.adjustDraft);
      return;
    }
  }

  // The add form's keystrokes: the panel's input listener on the
  // view's root copies each field's value into the draft as it is
  // typed, so a rebuild re-types the form from the draft. The Add
  // buffer form's two fields carry the same names but live in the
  // view's own form, whose listener keeps them.
  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.closest) {
      return;
    }
    if (!target.closest('[data-testid="buffers-adjust-add"]')) {
      return;
    }
    var name = target.getAttribute ? target.getAttribute('name') : null;
    if (ADJUST_DRAFT_FIELDS.indexOf(name) === -1) {
      return;
    }
    if (!state.adjustDraft) {
      state.adjustDraft = freshAdjustDraft();
    }
    state.adjustDraft[name] = typeof target.value === 'string' ? target.value : '';
  }

  // The adjust form's six fields, read as plain strings: the draft
  // lives in state from here on, so a re-render (a failed save above
  // all) re-types the form exactly as the user left it.
  function readAdjustDraft(form) {
    var draft = {};
    for (var i = 0; i < ADJUST_DRAFT_FIELDS.length; i++) {
      var input = form.querySelector('input[name="' + ADJUST_DRAFT_FIELDS[i] + '"]');
      draft[ADJUST_DRAFT_FIELDS[i]] =
        input && typeof input.value === 'string' ? input.value : '';
    }
    state.adjustDraft = draft;
  }

  // A proposals line's Use button: it types the proposal into the
  // add form's draft — item and site, the window, the factor as
  // String(factor) and the note with the line's one-decimal figures
  // — and clears a previous add error. It renders and sends
  // nothing; the admin saves with "Add adjustment" as before.
  // While an add or a delete is out it does nothing: the button is
  // disabled, and a Use that still arrives types nothing in.
  function useProposalAdjustment(index) {
    if (!isAdmin() || !state.proposals) {
      return;
    }
    if (state.adjustSaving) {
      return; // an add or a delete is out the door: nothing is typed in
    }
    var proposal = state.proposals[Number(index)];
    if (!isUsableProposal(proposal)) {
      return; // a line that no longer exists cannot be used
    }
    state.adjustDraft = {
      item_code: proposal.item_code,
      site_code: proposal.site_code,
      start_on: proposal.start_on,
      end_on: proposal.end_on,
      factor: String(proposal.factor),
      note: PROPOSALS_LEAD + ': ' + forecastFigures(proposal),
    };
    state.adjustError = null;
    render();
  }

  // The proposal's forecast figures, one decimal each: the
  // forecast daily figure, "(corrected from <uncorrected_daily>)"
  // when that figure is a number, and the base daily figure.
  function forecastFigures(proposal) {
    var figures = proposal.forecast_daily.toFixed(1) + '/day';
    if (isFiniteNumber(proposal.uncorrected_daily)) {
      figures += ' (corrected from ' + proposal.uncorrected_daily.toFixed(1) + ')';
    }
    return figures + ' against ' + proposal.adu_base.toFixed(1) + '/day';
  }

  /* ------------------------------ state reads -------------------------- */

  // The adjustments answer is a bare list (GET /api/ddmrp/adjustments
  // returns the rows, not a { rows } envelope); the envelope form is
  // tolerated as well.
  function adjustmentRows() {
    if (Array.isArray(state.adjustments)) {
      return state.adjustments;
    }
    if (state.adjustments && typeof state.adjustments === 'object') {
      return Array.isArray(state.adjustments.rows) ? state.adjustments.rows : [];
    }
    return [];
  }

  function adjustmentById(id) {
    var rows = adjustmentRows();
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (row && typeof row === 'object' && String(row.id) === String(id)) {
        return row;
      }
    }
    return null;
  }

  /* ------------------------------ loading ------------------------------ */

  // The section's read: one GET under its own request-sequence
  // guard, so a stale answer never renders into a newer load; a
  // failed or malformed answer leaves the section's line — the
  // "Couldn't load the planned adjustments" line
  // Shared.loadErrorText writes from the failure — with the Retry
  // that sends this read again, and not the proposals or the record
  // reads.
  function loadAdjustments() {
    adjustmentsSeq += 1;
    var mySeq = adjustmentsSeq;
    state.adjustmentsLoading = true;
    state.adjustmentsError = null;
    render();
    global.Api.get(ADJUSTMENTS_PATH).then(
      function (payload) {
        if (mySeq !== adjustmentsSeq) {
          return;
        }
        var rows = null;
        if (Array.isArray(payload)) {
          rows = payload;
        } else if (
          payload &&
          typeof payload === 'object' &&
          Array.isArray(payload.rows)
        ) {
          rows = payload.rows;
        }
        if (rows === null) {
          state.adjustmentsError = global.Shared.loadErrorText(ADJUSTMENTS_LOAD_WHAT, null);
        } else {
          state.adjustments = payload;
        }
        state.adjustmentsLoading = false;
        render();
      },
      function (failure) {
        if (mySeq !== adjustmentsSeq) {
          return;
        }
        state.adjustmentsError = global.Shared.loadErrorText(ADJUSTMENTS_LOAD_WHAT, failure);
        state.adjustmentsLoading = false;
        render();
      }
    );
  }

  // The proposals' read, beside the sections' own reads: unlike them
  // it carries no note and no loading placeholder — a failed read
  // (any status or a network error) or any body that is not an
  // object whose "proposals" is an array with at least one
  // well-formed line simply leaves the block out, and the section
  // renders exactly as before. Its own sequence guard keeps a stale
  // answer from rendering into a newer load.
  function loadProposals() {
    proposalsSeq += 1;
    var mySeq = proposalsSeq;
    global.Api.get(PROPOSALS_PATH).then(
      function (payload) {
        if (mySeq !== proposalsSeq) {
          return; // a newer read is out: this answer is stale
        }
        var usable = usableProposals(payload);
        if (state.proposals !== usable) {
          state.proposals = usable;
          render();
        }
      },
      function () {
        if (mySeq !== proposalsSeq) {
          return;
        }
        if (state.proposals !== null) {
          state.proposals = null;
          render();
        }
      }
    );
  }

  // The record's read, beside the sections' own reads: unlike them
  // it carries no note and no loading placeholder — a failed read
  // (any status or a network error) or any body that is not an
  // object whose "saved", "with_proposal", "taken", "below" and
  // "above" are all whole numbers of zero or more, of the number
  // type, simply leaves the line out, and the section renders
  // exactly as before. Its own sequence guard keeps a stale answer
  // from rendering into a newer load.
  function loadRecord() {
    recordSeq += 1;
    var mySeq = recordSeq;
    global.Api.get(RECORD_PATH).then(
      function (payload) {
        if (mySeq !== recordSeq) {
          return; // a newer read is out: this answer is stale
        }
        var usable = usableRecord(payload);
        if (state.record !== usable) {
          state.record = usable;
          render();
        }
      },
      function () {
        if (mySeq !== recordSeq) {
          return;
        }
        if (state.record !== null) {
          state.record = null;
          render();
        }
      }
    );
  }

  // A usable record answer: an object whose "saved", "with_proposal",
  // "taken", "below" and "above" are all whole numbers of zero or
  // more, of the number type — a numeric string is not usable.
  // Anything less answers null and the line stays out.
  function usableRecord(body) {
    var fields = ['saved', 'with_proposal', 'taken', 'below', 'above'];
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return null;
    }
    for (var i = 0; i < fields.length; i++) {
      var value = body[fields[i]];
      if (
        typeof value !== 'number' ||
        !isFinite(value) ||
        value < 0 ||
        Math.round(value) !== value
      ) {
        return null;
      }
    }
    return body;
  }

  // The panel's read for the screen's load: the section's three
  // reads, in order.
  function load() {
    loadAdjustments();
    loadProposals();
    loadRecord();
  }

  /* ------------------------------ saving ------------------------------- */

  // The "Planned adjustments" add form: one POST with the typed
  // window, factor and note; item and site are optional, both or
  // neither (a lone code is the server's 422 to show). A 409, 422 or
  // 404 shows the server's detail inline and keeps the six-field
  // draft; any other failure shows the generic message.
  function doAddAdjustment(draft) {
    if (!isAdmin() || state.adjustSaving) {
      return;
    }
    // The factor, as typed: a blank (or all-whitespace) field is an
    // invalid draft, never a zero — a bare Number('') would coerce
    // the empty field to 0 and send that to the server.
    var factorRaw = typeof draft.factor === 'string' ? draft.factor.trim() : '';
    var factor = factorRaw === '' ? NaN : Number(factorRaw);
    if (draft.start_on === '' || draft.end_on === '' || !isFiniteNumber(factor)) {
      state.adjustError = SAVE_FAILED;
      render();
      return;
    }
    state.adjustSaving = true;
    state.adjustError = null;
    render();
    var myGen = saveGen;
    global.Api.request(ADJUSTMENTS_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item_code: draft.item_code === '' ? null : draft.item_code,
        site_code: draft.site_code === '' ? null : draft.site_code,
        start_on: draft.start_on,
        end_on: draft.end_on,
        factor: factor,
        note: draft.note === '' ? null : draft.note,
      }),
    }).then(
      function () {
        if (myGen !== saveGen) {
          return;
        }
        state.adjustSaving = false;
        state.adjustDraft = freshAdjustDraft();
        state.adjustError = null;
        render();
        reloadEverything();
      },
      function (error) {
        if (myGen !== saveGen) {
          return;
        }
        state.adjustSaving = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        // The draft stays in state: the re-render below re-types the
        // six fields into the form, so a conflict never wipes them.
        state.adjustError =
          status === 409 || status === 422 || status === 404 ? error.message : SAVE_FAILED;
        render();
      }
    );
  }

  // The adjustments' Delete: the inline confirm opens, no request yet.
  function openAdjustDeleteConfirm(id) {
    if (!isAdmin() || state.adjustSaving) {
      return;
    }
    if (!adjustmentById(id)) {
      return; // a line that no longer exists cannot be deleted
    }
    state.confirmAdjustDelete = { id: String(id) };
    state.adjustDeleteError = null;
    render();
  }

  function cancelAdjustDeleteConfirm() {
    if (state.adjustSaving) {
      return;
    }
    state.confirmAdjustDelete = null;
    state.adjustDeleteError = null;
    render();
  }

  // The confirm: one DELETE with the adjustment's id.
  function doDeleteAdjustment(id) {
    if (!isAdmin() || state.adjustSaving) {
      return;
    }
    if (!adjustmentById(id)) {
      state.confirmAdjustDelete = null;
      state.adjustDeleteError = null;
      render();
      return;
    }
    state.adjustSaving = true;
    state.adjustDeleteError = null;
    render();
    var myGen = saveGen;
    global.Api.request(ADJUSTMENTS_PATH + '/' + encodeURIComponent(String(id)), {
      method: 'DELETE',
    }).then(
      function () {
        if (myGen !== saveGen) {
          return;
        }
        state.adjustSaving = false;
        state.confirmAdjustDelete = null;
        state.adjustDeleteError = null;
        render();
        reloadEverything();
      },
      function (error) {
        if (myGen !== saveGen) {
          return;
        }
        state.adjustSaving = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        // The confirm stays open with the failure: nothing was
        // removed, so the line may be retried.
        state.adjustDeleteError =
          status === 409 || status === 422 || status === 404 ? error.message : SAVE_FAILED;
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  // A well-formed proposal line: an object with string item_code,
  // site_code, start_on and end_on and finite factor, forecast_daily
  // and adu_base (existing_factor is free to be null or a figure).
  function isUsableProposal(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      return false;
    }
    if (
      typeof entry.item_code !== 'string' ||
      entry.item_code === '' ||
      typeof entry.site_code !== 'string' ||
      entry.site_code === '' ||
      typeof entry.start_on !== 'string' ||
      entry.start_on === '' ||
      typeof entry.end_on !== 'string' ||
      entry.end_on === ''
    ) {
      return false;
    }
    return (
      isFiniteNumber(entry.factor) &&
      isFiniteNumber(entry.forecast_daily) &&
      isFiniteNumber(entry.adu_base)
    );
  }

  // A usable proposals answer: an object whose "proposals" is an
  // array with at least one well-formed line; anything less — a
  // bare list, an object without the array, or an array with no
  // usable line — answers null and the block stays out.
  function usableProposals(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return null;
    }
    if (!Array.isArray(body.proposals)) {
      return null;
    }
    var lines = [];
    for (var i = 0; i < body.proposals.length; i++) {
      if (isUsableProposal(body.proposals[i])) {
        lines.push(body.proposals[i]);
      }
    }
    return lines.length === 0 ? null : lines;
  }

  // The proposals block, inside the "Planned adjustments" section,
  // directly after the stored lines (or their empty note) and before
  // the add form: the lead line, then one line per well-formed
  // proposal in the answer's order, reusing the adjustments' list
  // classes — the pair, the window, "×<factor>", "forecast
  // <f>/day against <a>/day" (one decimal each) and, when
  // existing_factor is not null, "now ×<existing_factor>". Every
  // value is inserted as text, never as markup.
  function proposalsBlockHtml() {
    var lines = [];
    for (var i = 0; i < state.proposals.length; i++) {
      lines.push(proposalLineHtml(state.proposals[i], i));
    }
    return (
      '<div class="bf-adjust-proposals" data-testid="buffers-adjust-proposals">' +
      '<p class="bf-note" data-testid="buffers-adjust-proposals-lead">' +
      esc(PROPOSALS_LEAD) +
      '</p>' +
      '<ul class="bf-adjust-list">' +
      lines.join('') +
      '</ul>' +
      '</div>'
    );
  }

  function proposalLineHtml(proposal, index) {
    return (
      '<li class="bf-adjust-line" data-testid="buffers-adjust-proposal" data-index="' +
      String(index) +
      '" data-row="' +
      esc(
        'proposal ' +
          (proposal.item_code === null || proposal.item_code === undefined ? '' : String(proposal.item_code)) +
          ' ' +
          (proposal.site_code === null || proposal.site_code === undefined ? '' : String(proposal.site_code)) +
          ' ' +
          (proposal.start_on === null || proposal.start_on === undefined ? '' : String(proposal.start_on))
      ) +
      '">' +
      '<span class="bf-pair">' +
      esc(pairText(proposal.item_code, proposal.site_code)) +
      '</span>' +
      '<span class="bf-adjust-window">' +
      esc(proposal.start_on + ' ' + EN_DASH + ' ' + proposal.end_on) +
      '</span>' +
      '<span class="bf-adjust-factor">' +
      esc(TIMES + factorText(proposal.factor)) +
      '</span>' +
      '<span class="bf-adjust-note">' +
      esc('forecast ' + forecastFigures(proposal)) +
      '</span>' +
      existingFactorSpanHtml(proposal.existing_factor) +
      (isAdmin() ? proposalUseButtonHtml(index) : '') +
      '</li>'
    );
  }

  // The "now ×<existing_factor>" span: only when existing_factor
  // is not null and carries a usable figure.
  function existingFactorSpanHtml(existing) {
    if (existing === null || existing === undefined) {
      return '';
    }
    if (typeof existing === 'string') {
      existing = existing === '' ? NaN : Number(existing);
    }
    if (!isFiniteNumber(existing)) {
      return '';
    }
    return (
      '<span class="bf-adjust-factor">' +
      esc('now ' + TIMES + factorText(existing)) +
      '</span>'
    );
  }

  function proposalUseButtonHtml(index) {
    return (
      '<button type="button" class="btn btn-secondary bf-adjust-use" ' +
      'data-testid="buffers-adjust-use" data-index="' +
      String(index) +
      '"' +
      (state.adjustSaving ? ' disabled' : '') +
      '>Use</button>'
    );
  }

  // The record line, inside the "Planned adjustments" section,
  // directly after the proposals block (or where the block would
  // sit without it) and before the add form: shown whenever the
  // section has its adjustments answer and the record answer is
  // usable. It reuses the note class, sets the sentence as text,
  // never as markup, and carries no colour outside tokens.css.
  function recordLineHtml() {
    var record = state.record;
    if (!record) {
      return '';
    }
    var text;
    if (record.with_proposal > 0) {
      text =
        'Saved at the proposal: ' +
        wholeNumber(record.taken) +
        ' of ' +
        wholeNumber(record.with_proposal) +
        ' adjustments saved where a factor was proposed (' +
        wholeNumber(record.below) +
        ' below it, ' +
        wholeNumber(record.above) +
        ' above it)';
    } else {
      text = 'No adjustment has been saved where a factor was proposed yet.';
    }
    return (
      '<p class="bf-note" data-testid="buffers-adjust-record">' +
      esc(text) +
      '</p>'
    );
  }

  function adjustmentsSectionHtml() {
    var inner;
    if (state.adjustmentsError) {
      inner =
        '<p class="bf-section-error" role="alert" data-testid="buffers-adjustments-error">' +
        '<span class="bf-section-msg">' +
        esc(state.adjustmentsError) +
        '</span> ' +
        '<button type="button" class="btn btn-secondary" data-testid="buffers-adjustments-retry">Retry</button>' +
        '</p>';
    } else if (state.adjustments) {
      var rows = adjustmentRows();
      var proposals =
        state.proposals && state.proposals.length > 0 ? proposalsBlockHtml() : '';
      var record = recordLineHtml();
      if (rows.length === 0) {
        inner =
          '<ul class="bf-adjust-list" data-testid="buffers-adjust-stored">' +
          '<li class="bf-section-empty" data-testid="buffers-adjustments-empty" data-row="no adjustment">' +
          esc(ADJUSTMENTS_EMPTY) +
          '</li>' +
          '</ul>' +
          proposals +
          record +
          (isAdmin() ? adjustFormHtml() : '');
      } else {
        var lines = [];
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i];
          if (!row || typeof row !== 'object') {
            continue; // a malformed line never breaks the list
          }
          lines.push(adjustmentLineHtml(row));
        }
        inner =
          '<ul class="bf-adjust-list" data-testid="buffers-adjust-stored">' +
          lines.join('') +
          '</ul>' +
          proposals +
          record +
          (isAdmin() ? adjustFormHtml() : '');
      }
    } else {
      inner = '';
    }
    return sectionShellHtml('buffers-adjustments', ADJUSTMENTS_TITLE, inner);
  }

  function adjustmentLineHtml(row) {
    var scope =
      row.item_code === null && row.site_code === null
        ? ALL_BUFFERS_SCOPE
        : pairText(row.item_code, row.site_code);
    var windowText = windowDate(row.start_on) + ' ' + EN_DASH + ' ' + windowDate(row.end_on);
    var note = nonEmptyString(row.note);
    return (
      '<li class="bf-adjust-line" data-row="' +
      esc('adjustment ' + String(row.id)) +
      '">' +
      '<span class="bf-pair">' +
      esc(scope) +
      '</span>' +
      '<span class="bf-adjust-window">' +
      esc(windowText) +
      '</span>' +
      '<span class="bf-adjust-factor">' +
      esc(TIMES + factorText(row.factor)) +
      '</span>' +
      (note ? '<span class="bf-adjust-note">' + esc(note) + '</span>' : '') +
      adjustDeleteControlsHtml(row) +
      '</li>'
    );
  }

  // A window bound as the server wrote it, an em dash without.
  function windowDate(value) {
    return nonEmptyString(value) || EM_DASH;
  }

  function adjustDeleteControlsHtml(row) {
    if (!isAdmin()) {
      return '';
    }
    var id = String(row.id);
    if (state.confirmAdjustDelete && state.confirmAdjustDelete.id === id) {
      return (
        '<span class="bf-confirm">' +
        '<span class="bf-confirm-msg">' +
        esc(DELETE_ADJUSTMENT_QUESTION) +
        '</span>' +
        '<span class="bf-confirm-actions">' +
        '<button type="button" class="btn btn-primary" data-testid="buffers-adjust-delete-confirm" ' +
        'data-id="' +
        esc(id) +
        '"' +
        (state.adjustSaving ? ' disabled' : '') +
        '>Confirm</button>' +
        '<button type="button" class="btn btn-secondary" data-testid="buffers-adjust-delete-cancel" ' +
        'data-id="' +
        esc(id) +
        '"' +
        (state.adjustSaving ? ' disabled' : '') +
        '>Cancel</button>' +
        '</span>' +
        (state.adjustDeleteError
          ? '<span class="bf-remove-error" role="alert" data-testid="buffers-adjust-delete-error">' +
            esc(state.adjustDeleteError) +
            '</span>'
          : '') +
        '</span>'
      );
    }
    return (
      '<button type="button" class="bf-remove" data-testid="buffers-adjust-delete" ' +
      'data-id="' +
      esc(id) +
      '"' +
      (state.adjustSaving ? ' disabled' : '') +
      '>Delete</button>'
    );
  }

  // The admin's add form: the six fields in the form's order (item,
  // site, start, end, factor, note) and the "Add adjustment"
  // button. While an add or a delete is out the six fields and the
  // button carry disabled, so the in-flight draft cannot be edited
  // or re-sent and a Use that still arrives types nothing in.
  function adjustFormHtml() {
    var draft = state.adjustDraft || freshAdjustDraft();
    return (
      '<form class="bf-add bf-adjust-add" data-testid="buffers-adjust-add">' +
      '<span class="bf-add-label">Plan adjustment</span>' +
      '<label class="bf-add-field">Item code (optional)' +
      '<input type="text" name="item_code" autocomplete="off" spellcheck="false"' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.item_code) +
      '" maxlength="64"></label>' +
      '<label class="bf-add-field">Site code (optional)' +
      '<input type="text" name="site_code" autocomplete="off" spellcheck="false"' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.site_code) +
      '" maxlength="64"></label>' +
      '<label class="bf-add-field">Start date' +
      '<input type="date" name="start_on" required' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.start_on) +
      '"></label>' +
      '<label class="bf-add-field">End date' +
      '<input type="date" name="end_on" required' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.end_on) +
      '"></label>' +
      '<label class="bf-add-field">Factor' +
      '<input type="number" name="factor" step="any" min="0" max="10" required' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.factor) +
      '"></label>' +
      '<label class="bf-add-field">Note (optional)' +
      '<input type="text" name="note" autocomplete="off"' +
      (state.adjustSaving ? ' disabled' : '') +
      ' value="' +
      esc(draft.note) +
      '" maxlength="200"></label>' +
      '<button type="submit" class="btn btn-primary bf-add-submit" ' +
      'data-testid="buffers-adjust-submit"' +
      (state.adjustSaving ? ' disabled' : '') +
      '>Add adjustment</button>' +
      (state.adjustError
        ? '<p class="bf-add-error" role="alert" data-testid="buffers-adjust-error">' +
          esc(state.adjustError) +
          '</p>'
        : '') +
      '</form>'
    );
  }

  /* ------------------------------ reset ------------------------------ */

  function reset() {
    adjustmentsSeq += 1; // any answer out the door belongs to a past session
    proposalsSeq += 1;
    recordSeq += 1;
    saveGen += 1;
    state = freshState();
  }

  // The view lists its panels by name and looks this one up as
  // "adjustments". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection
  // never replaces the object the view attached and never raises a
  // page error.
  global.BuffersPanels = global.BuffersPanels || {};
  if (!global.BuffersPanels.adjustments) {
    global.BuffersPanels.adjustments = {
      attach: attach,
      render: adjustmentsSectionHtml,
      load: load,
      reset: reset,
    };
  }
})(window);
