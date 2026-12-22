// AIERP planner screen — the mappings panel of the Settings view
// (#/settings): the third card, "ERP code mappings"
// ([data-testid="erp-mappings"]), a card in a module of its own.
//
// The panel registers on window.SettingsPanels under the name
// 'mappings', as an object with six functions: attach(host);
// render(), load() and reset(); and click(button) and input(target),
// each answering true when the event was the card's — click for the
// card's Retry, Save, Delete and Confirm buttons, input for the kind,
// AIERP-code and Odoo-code fields. The view attaches it at boot with
// one host object — the view's root element as rootEl and el, text,
// formatDate, normalizeRequestError, render, ADMIN_NOTE, EM_DASH and
// ME_PATH — and the module binds those nine names to variables of its
// own, so the card's code reads rootEl and calls el, render and the
// rest as it did in the view. The card's state is state.mappings,
// guarded by mappingsLoadSeq and suggestionsLoadSeq; reset() bumps
// both and starts the card from a new state, render() appends the
// card to the view's .settings wrap where the view calls it, and
// load() starts the card's read.
//
// The card — "ERP code mappings" ([data-testid="erp-mappings"]) — lists
// the stored cross-ERP code mappings, one row per mapping in the order
// the API returns them: the kind (Item / Site / Vendor), the AIERP
// code, the Odoo code and when the mapping was last updated; with no
// mappings an empty note. Whenever at least one mapping is stored, a
// header row labels the four columns directly above the rows — the
// rows and the header share the same fixed column template, so each
// label sits above its values — and is hidden with the list empty or
// at narrow widths, where the row stacks its values left-aligned and
// each code cell keeps its aria-label ("AIERP code: <code>" / "Odoo
// code: <code>", the values as text) so the codes stay identifiable.
// Whether the viewer is an admin is read from
// GET /api/auth/me roles exactly as queue.js does. For an admin the
// card carries an add form ([data-testid="erp-mapping-form"] — a kind
// select of item/site/vendor, a labelled AIERP-code input and a
// labelled Odoo-code input, each limited to 255 characters, and a Save
// button) that PUTs {kind, target_system: "odoo", source_code,
// target_code} and then shows the stored row (a second save of the same
// kind and AIERP code updates that row instead of adding one), and each
// row a Delete button that DELETEs /api/erp-mappings/{id} and removes
// the row; Save stays disabled while either code is blank or a request
// is out, and a failed save or delete shows the response's detail
// inline and leaves the card usable. For a non-admin the card is
// read-only — no form and no Delete — and reads "Only an admin can
// change this." A failed load shows an inline error with a Retry.
// Below the stored mappings, a "Suggested matches" section
// ([data-testid="erp-suggestions"]) lists the API's suggested item
// mappings for every signed-in user, one row per suggestion
// ([data-testid="erp-suggestion-row", with data-source-code and
// data-target-code]): the AIERP code, the Odoo code, both descriptions
// (an em dash when null) and why it matched — "Same code" or "Same
// description"; a suggestion the API flags as ambiguous also reads
// "More than one possible match". The section is fetched with the card:
// once when the card loads, and again after each successful confirm,
// under its own request-sequence guard — the card's own requests are
// unchanged. With no suggestions it reads "No suggested matches."; a
// failed fetch reads "Suggested matches could not be loaded." and the
// rest of the card works as before. For an admin the section first
// reads "Confirming tells AIERP these are the same item. Draft purchase
// orders use this match too, so check it first." and each row carries a
// "Confirm match" button ([data-testid="erp-suggestion-confirm"], no
// code attributes of its own, so a locator by code finds exactly the
// row) that PUTs {kind: "item", target_system: "odoo", source_code,
// target_code} to /api/erp-mappings — nothing is sent until a person
// presses it, the button stays disabled while the request is out, so a
// double click sends one request — and a success re-loads the stored
// mappings and the suggestions while a failure shows the response's
// detail inline and leaves the row in place. For a non-admin the
// section shows the list, with no buttons and no warning.
//
// Every call goes through app/js/api.js:
//   * GET /api/erp-mappings — the stored cross-ERP code mappings;
//   * GET /api/erp-mappings/suggestions — the suggested item mappings,
//     the "Suggested matches" section's own read, for every signed-in
//     user;
//   * PUT /api/erp-mappings (body {kind, target_system, source_code,
//     target_code}) — an admin stores one mapping;
//   * DELETE /api/erp-mappings/{id} — an admin removes one;
//   * GET /api/auth/me — the admin role, read exactly as queue.js does.
//
// Every value from the API is inserted as text (textContent), never as
// HTML.
(function (global) {
  'use strict';

  var MAPPINGS_PATH = '/api/erp-mappings';
  var MAPPINGS_TITLE = 'ERP code mappings';
  var MAPPINGS_EMPTY_NOTE = 'No ERP code mappings yet.';
  // The inline card message when a save or delete fails and the answer
  // carries no detail of its own.
  var MAPPING_FAILED_MESSAGE = 'The mapping could not be saved. Try again.';
  // Display labels for the mapping kinds; the raw value is the label
  // for any other kind.
  var MAPPING_KIND_LABELS = { item: 'Item', site: 'Site', vendor: 'Vendor' };
  var SUGGESTIONS_PATH = '/api/erp-mappings/suggestions';
  var SUGGESTIONS_TITLE = 'Suggested matches';
  var SUGGESTIONS_EMPTY_NOTE = 'No suggested matches.';
  // The section message when the suggestions read fails.
  var SUGGESTIONS_LOAD_ERROR = 'Suggested matches could not be loaded.';
  // The admin's warning, above the rows: confirming stores a match and
  // stored matches are what draft purchase orders use.
  var SUGGESTION_CONFIRM_WARNING =
    'Confirming tells AISCP these are the same item. Draft purchase orders use this match too, so check it first.';
  // A suggestion the API flags as ambiguous: more than one side could
  // match the code.
  var SUGGESTION_AMBIGUOUS_NOTE = 'More than one possible match';
  // Display labels for matched_on; isSuggestion admits only the two.
  var SUGGESTION_REASON_LABELS = { code: 'Same code', description: 'Same description' };

  // The ten names the view's attach(host) passes over: the card's
  // code reads and calls them by these names, exactly as it did in
  // the view.
  var rootEl = null;
  var el = null;
  var text = null;
  var formatDate = null;
  var normalizeRequestError = null;
  var render = null;
  var passOn = null;
  var ADMIN_NOTE = '';
  var EM_DASH = '';
  var ME_PATH = '';

  var state = {
    mappings: newMappingsState(), // the ERP code mappings card's state
  };
  var mappingsLoadSeq = 0;
  var suggestionsLoadSeq = 0;

  // The ERP code mappings card's state: the rows as served, whether the
  // viewer is an admin (the GET /api/auth/me roles check queue.js uses),
  // one in-flight flag shared by the save and the delete, and the add
  // form's draft — kept across re-loads so a view switch does not lose
  // what the planner typed.
  function newMappingsState() {
    return {
      loading: false,
      error: null,
      rows: [],
      isAdmin: false,
      busy: false,
      saveError: null,
      draft: { kind: 'item', source: '', target: '' },
      // The "Suggested matches" section of the same card: its rows as
      // served, its own in-flight flag (a confirm) and the message of
      // the last failed confirm.
      suggestions: newSuggestionsState(),
    };
  }

  // The suggestions section's state: its own load flag, error and rows,
  // one in-flight flag for the confirm and the last failed confirm's
  // message — kept out of the card's busy flag, so a confirm in flight
  // does not touch the add form's or the Delete buttons' state.
  function newSuggestionsState() {
    return {
      loading: false,
      error: null,
      rows: [],
      busy: false,
      confirmError: null,
    };
  }

  /* --------------------- erp code mappings ---------------------------- */

  // A code as served: the API types it as a string, but a purely
  // numeric code (a site's "154") can arrive as a JSON number — both
  // shapes are codes, so both stay. An empty string or a NaN is not a
  // code.
  function isCode(value) {
    if (typeof value === 'string') {
      return value !== '';
    }
    return typeof value === 'number' && isFinite(value);
  }

  // A well-formed mapping row as served: an id, a non-blank kind, and
  // the two codes as strings or numbers. Anything else is dropped, as
  // with the settings entries.
  function isMapping(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      (typeof value.id === 'number' || (typeof value.id === 'string' && value.id !== '')) &&
      typeof value.kind === 'string' &&
      value.kind !== '' &&
      isCode(value.source_code) &&
      isCode(value.target_code)
    );
  }

  // The row with its codes as strings: the upsert's and the delete's
  // matches compare codes as strings, so a numeric code (a site's 154)
  // normalizes once, at the two entry points — the load and the saved
  // row the PUT response carries. A served "__proto__" key is dropped:
  // row[key] = ... with that key would run the prototype setter and
  // re-point the row's prototype at the served object, whose fields
  // the row would then inherit.
  function normalizeMapping(value) {
    var row = {};
    for (var key in value) {
      if (key !== '__proto__' && Object.prototype.hasOwnProperty.call(value, key)) {
        row[key] = value[key];
      }
    }
    row.source_code = String(value.source_code);
    row.target_code = String(value.target_code);
    return row;
  }

  function mappingKindLabel(kind) {
    var key = String(kind).toLowerCase();
    return Object.prototype.hasOwnProperty.call(MAPPING_KIND_LABELS, key)
      ? MAPPING_KIND_LABELS[key]
      : String(kind);
  }

  // A well-formed suggestion as served: the two codes, one of the two
  // matched_on values, a boolean ambiguous, and a description per side
  // (a string or null). Anything else is dropped, as with the mappings.
  function isSuggestion(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      isCode(value.source_code) &&
      isCode(value.target_code) &&
      (value.matched_on === 'code' || value.matched_on === 'description') &&
      typeof value.ambiguous === 'boolean' &&
      (value.source_description === null || typeof value.source_description === 'string') &&
      (value.target_description === null || typeof value.target_description === 'string')
    );
  }

  // The row with its codes as strings: the data attributes and the
  // confirm's body carry codes as strings, so a numeric code
  // normalizes once, at the load.
  function normalizeSuggestion(value) {
    return {
      source_code: String(value.source_code),
      target_code: String(value.target_code),
      matched_on: value.matched_on,
      source_description: value.source_description,
      target_description: value.target_description,
      ambiguous: value.ambiguous,
    };
  }

  function suggestionReasonLabel(matchedOn) {
    return Object.prototype.hasOwnProperty.call(SUGGESTION_REASON_LABELS, matchedOn)
      ? SUGGESTION_REASON_LABELS[matchedOn]
      : text(matchedOn);
  }

  function mappingSaveDisabled() {
    var mappings = state.mappings;
    return (
      mappings.busy ||
      mappings.draft.source.trim() === '' ||
      mappings.draft.target.trim() === ''
    );
  }

  // Toggle the Save button in place — a re-render would rebuild the
  // inputs and steal focus mid-typing.
  function syncMappingSave() {
    if (!rootEl) {
      return;
    }
    var save = rootEl.querySelector('#erp-mapping-save');
    if (save) {
      save.disabled = mappingSaveDisabled();
    }
  }

  function renderMappingsCard() {
    var mappings = state.mappings;
    var card = el('article', 'card settings-card erp-mappings-card');
    card.setAttribute('data-testid', 'erp-mappings');
    card.setAttribute('aria-label', MAPPINGS_TITLE);
    card.appendChild(el('h2', 'settings-card-title', MAPPINGS_TITLE));
    if (mappings.loading) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row-skel'));
      card.appendChild(row);
      return card;
    }
    if (mappings.error) {
      // A failed read: the same inline error shape as the settings
      // list, with its own Retry.
      var box = el('div', 'settings-load-error');
      box.setAttribute('role', 'alert');
      box.appendChild(el('p', 'settings-load-error-msg', mappings.error));
      var retry = el('button', 'btn btn-secondary erp-mappings-retry', 'Retry');
      retry.type = 'button';
      box.appendChild(retry);
      card.appendChild(box);
      return card;
    }
    if (mappings.isAdmin) {
      card.appendChild(renderMappingsForm());
      if (mappings.saveError) {
        var error = el('p', 'settings-row-error', mappings.saveError);
        error.setAttribute('role', 'alert');
        card.appendChild(error);
      }
    }
    // The header row labels the columns directly above the rows, in
    // the rows' own column template; it is not shown while the list is
    // empty (there is nothing to label).
    if (mappings.rows.length > 0) {
      card.appendChild(renderMappingsHead());
    }
    for (var i = 0; i < mappings.rows.length; i++) {
      card.appendChild(renderMappingRow(mappings.rows[i], mappings.isAdmin));
    }
    if (mappings.rows.length === 0) {
      card.appendChild(el('p', 'settings-row-note erp-mappings-empty', MAPPINGS_EMPTY_NOTE));
    }
    // The "Suggested matches" section: below the stored mappings, for
    // every signed-in user, driven by its own load state.
    card.appendChild(renderSuggestionsSection(mappings.isAdmin));
    if (!mappings.isAdmin) {
      card.appendChild(el('p', 'settings-row-note', ADMIN_NOTE));
    }
    return card;
  }

  function renderMappingsForm() {
    var draft = state.mappings.draft;

    var form = el('form', 'erp-mappings-form settings-row');
    form.setAttribute('data-testid', 'erp-mapping-form');
    form.noValidate = true;

    var fields = el('div', 'erp-mappings-fields');

    var kindField = el('div', 'erp-mapping-field');
    var kindLabel = el('label', 'erp-mapping-label', 'Kind');
    kindLabel.setAttribute('for', 'erp-mapping-kind');
    var kindSelect = el('select', 'erp-mapping-select');
    kindSelect.id = 'erp-mapping-kind';
    kindSelect.setAttribute('data-testid', 'erp-mapping-kind');
    var kinds = [
      { value: 'item', label: 'Item' },
      { value: 'site', label: 'Site' },
      { value: 'vendor', label: 'Vendor' },
    ];
    for (var i = 0; i < kinds.length; i++) {
      var option = el('option', null, kinds[i].label);
      option.value = kinds[i].value;
      kindSelect.appendChild(option);
    }
    kindSelect.value =
      kinds.some(function (kind) {
        return kind.value === draft.kind;
      }) && draft.kind
        ? draft.kind
        : 'item';
    kindField.appendChild(kindLabel);
    kindField.appendChild(kindSelect);
    fields.appendChild(kindField);

    var sourceField = el('div', 'erp-mapping-field');
    var sourceLabel = el('label', 'erp-mapping-label', 'AISCP code');
    sourceLabel.setAttribute('for', 'erp-mapping-source');
    var sourceInput = el('input', 'erp-mapping-input');
    sourceInput.id = 'erp-mapping-source';
    sourceInput.setAttribute('type', 'text');
    sourceInput.setAttribute('maxlength', '255');
    sourceInput.setAttribute('autocomplete', 'off');
    sourceInput.setAttribute('spellcheck', 'false');
    sourceInput.setAttribute('data-testid', 'erp-mapping-source');
    sourceInput.value = draft.source;
    sourceField.appendChild(sourceLabel);
    sourceField.appendChild(sourceInput);
    fields.appendChild(sourceField);

    var targetField = el('div', 'erp-mapping-field');
    var targetLabel = el('label', 'erp-mapping-label', 'Odoo code');
    targetLabel.setAttribute('for', 'erp-mapping-target');
    var targetInput = el('input', 'erp-mapping-input');
    targetInput.id = 'erp-mapping-target';
    targetInput.setAttribute('type', 'text');
    targetInput.setAttribute('maxlength', '255');
    targetInput.setAttribute('autocomplete', 'off');
    targetInput.setAttribute('spellcheck', 'false');
    targetInput.setAttribute('data-testid', 'erp-mapping-target');
    targetInput.value = draft.target;
    targetField.appendChild(targetLabel);
    targetField.appendChild(targetInput);
    fields.appendChild(targetField);

    form.appendChild(fields);

    var save = el('button', 'btn btn-primary erp-mapping-save', 'Save');
    save.id = 'erp-mapping-save';
    save.type = 'button';
    save.setAttribute('data-testid', 'erp-mapping-save');
    save.disabled = mappingSaveDisabled();
    form.appendChild(save);
    return form;
  }

  // The header row that labels the row's columns: it reuses the
  // row's cell classes — and hence the CSS column template — so each
  // label lines up with its values, and it carries no aria-labels of
  // its own (the row's code cells do).
  function renderMappingsHead() {
    var head = el('div', 'erp-mapping-head');
    head.setAttribute('data-testid', 'erp-mapping-head');
    head.appendChild(el('span', 'erp-mapping-kind', 'Kind'));
    head.appendChild(el('span', 'erp-mapping-code', 'AISCP code'));
    head.appendChild(el('span', 'erp-mapping-code', 'Odoo code'));
    head.appendChild(el('span', 'erp-mapping-updated', 'Updated'));
    return head;
  }

  function renderMappingRow(mapping, isAdmin) {
    var mappings = state.mappings;

    var row = el('div', 'settings-row erp-mapping-row');
    row.setAttribute('data-testid', 'erp-mapping-row');
    row.setAttribute('data-mapping-id', String(mapping.id));
    row.setAttribute('data-row', 'mapping ' + String(mapping.id));

    // One cell per column of the shared template; the code cells are
    // labelled for assistive tech — the value inserted as text, never
    // as HTML — so a code stays identifiable when the header is
    // hidden (narrow).
    row.appendChild(el('span', 'erp-mapping-kind', mappingKindLabel(mapping.kind)));

    var sourceCell = el('span', 'erp-mapping-code', text(mapping.source_code));
    sourceCell.setAttribute('aria-label', 'AISCP code: ' + text(mapping.source_code));
    row.appendChild(sourceCell);

    var targetCell = el('span', 'erp-mapping-code erp-mapping-target-code', text(mapping.target_code));
    targetCell.setAttribute('aria-label', 'Odoo code: ' + text(mapping.target_code));
    row.appendChild(targetCell);

    var updated = formatDate(mapping.updated_at);
    row.appendChild(el('span', 'erp-mapping-updated', updated !== '' ? 'Updated ' + updated : 'Updated'));

    if (isAdmin) {
      var deleteButton = el('button', 'btn btn-secondary erp-mapping-delete', 'Delete');
      deleteButton.type = 'button';
      deleteButton.setAttribute('data-id', String(mapping.id));
      deleteButton.disabled = mappings.busy;
      row.appendChild(deleteButton);
    }
    return row;
  }

  // The "Suggested matches" section: the heading, the admin's warning
  // above the rows, one row per suggestion (an empty note with none, a
  // load error on a failed fetch) and, after a failed confirm, the
  // response's detail inline — the rows stay.
  function renderSuggestionsSection(isAdmin) {
    var suggestions = state.mappings.suggestions;

    var section = el('section', 'erp-suggestions');
    section.setAttribute('data-testid', 'erp-suggestions');
    section.appendChild(el('h3', 'erp-suggestions-title', SUGGESTIONS_TITLE));
    if (isAdmin) {
      var warning = el('p', 'erp-suggestions-warning', SUGGESTION_CONFIRM_WARNING);
      warning.setAttribute('role', 'note');
      section.appendChild(warning);
    }
    if (suggestions.loading) {
      var row = el('div', 'settings-row');
      row.appendChild(el('span', 'settings-row-skel'));
      section.appendChild(row);
      return section;
    }
    if (suggestions.error) {
      // The section's own error shape: no role of its own, so a failed
      // suggestions read never reads as the card's (or another card's)
      // error state to a viewer of the rest of the page.
      var error = el('p', 'erp-suggestions-error', suggestions.error);
      section.appendChild(error);
      return section;
    }
    for (var i = 0; i < suggestions.rows.length; i++) {
      section.appendChild(renderSuggestionRow(suggestions.rows[i], isAdmin));
    }
    if (suggestions.rows.length === 0) {
      section.appendChild(el('p', 'settings-row-note erp-suggestions-empty', SUGGESTIONS_EMPTY_NOTE));
    }
    if (suggestions.confirmError) {
      var confirmError = el(
        'p',
        'settings-row-error erp-suggestions-confirm-error',
        suggestions.confirmError
      );
      confirmError.setAttribute('role', 'alert');
      section.appendChild(confirmError);
    }
    return section;
  }

  function renderSuggestionRow(suggestion, isAdmin) {
    var suggestions = state.mappings.suggestions;

    var row = el('div', 'settings-row erp-suggestion-row');
    row.setAttribute('data-testid', 'erp-suggestion-row');
    row.setAttribute('data-source-code', suggestion.source_code);
    row.setAttribute('data-target-code', suggestion.target_code);
    row.setAttribute('data-row', 'suggestion ' + suggestion.source_code + ' ' + suggestion.target_code);

    // Every value as text: the AIERP code, the Odoo code, both
    // descriptions — an em dash when the API answers null — and why it
    // matched; the ambiguous flag adds its note.
    row.appendChild(el('span', 'erp-suggestion-code', suggestion.source_code));
    row.appendChild(el('span', 'erp-suggestion-code', suggestion.target_code));
    row.appendChild(
      el(
        'span',
        'erp-suggestion-desc',
        suggestion.source_description === null ? EM_DASH : suggestion.source_description
      )
    );
    row.appendChild(
      el(
        'span',
        'erp-suggestion-desc',
        suggestion.target_description === null ? EM_DASH : suggestion.target_description
      )
    );
    row.appendChild(el('span', 'erp-suggestion-reason', suggestionReasonLabel(suggestion.matched_on)));
    if (suggestion.ambiguous) {
      row.appendChild(el('span', 'erp-suggestion-ambiguous', SUGGESTION_AMBIGUOUS_NOTE));
    }
    if (isAdmin) {
      // The Confirm button carries no code attributes of its own, so a
      // locator by code finds exactly one element: the row.
      var confirm = el('button', 'btn btn-secondary erp-suggestion-confirm', 'Confirm match');
      confirm.type = 'button';
      confirm.setAttribute('data-testid', 'erp-suggestion-confirm');
      confirm.disabled = suggestions.busy;
      row.appendChild(confirm);
    }
    return row;
  }

  function startMappingsLoad() {
    var mappings = state.mappings;
    if (mappings.loading) {
      return;
    }
    mappings.loading = true;
    mappings.error = null;
    mappings.rows = [];
    mappings.saveError = null;
    render();
    var seq = ++mappingsLoadSeq;
    // The suggestions load with the card — once per card load (the
    // initial load and each Retry), and again after each successful
    // confirm, which re-loads the card — under their own sequence
    // guard. The card's own requests are unchanged.
    startSuggestionsLoad();
    // The same /api/auth/me roles check queue.js uses: only a signed-in
    // user whose roles include "admin" gets the add form and the
    // Delete; a failed read leaves the card read-only, as the queue
    // does.
    var meCall = global.Api.get(ME_PATH).then(
      function (me) {
        return window.Shared.isAdmin(me);
      },
      function () {
        return false;
      }
    );
    Promise.all([meCall, global.Api.get(MAPPINGS_PATH)]).then(
      function (results) {
        if (seq !== mappingsLoadSeq) {
          return;
        }
        var rows = Array.isArray(results[1]) ? results[1] : [];
        var valid = [];
        for (var i = 0; i < rows.length; i++) {
          if (isMapping(rows[i])) {
            valid.push(normalizeMapping(rows[i]));
          }
        }
        mappings.isAdmin = results[0];
        mappings.rows = valid;
        mappings.loading = false;
        render();
      },
      function (error) {
        if (seq !== mappingsLoadSeq) {
          return;
        }
        mappings.loading = false;
        mappings.error =
          error && error.message
            ? String(error.message)
            : 'The mappings could not be loaded. Please try again.';
        render();
      }
    );
  }

  // The section's own read, fetched with the card: a failed fetch
  // leaves the section's error in place and the rest of the card
  // working as before; a late answer (a newer load superseded it) is
  // discarded by the sequence guard.
  function startSuggestionsLoad() {
    var suggestions = state.mappings.suggestions;
    suggestions.loading = true;
    suggestions.error = null;
    suggestions.rows = [];
    suggestions.confirmError = null;
    render();
    var seq = ++suggestionsLoadSeq;
    global.Api.get(SUGGESTIONS_PATH).then(
      function (answer) {
        if (seq !== suggestionsLoadSeq) {
          return;
        }
        var rows = [];
        if (Array.isArray(answer)) {
          for (var i = 0; i < answer.length; i++) {
            if (isSuggestion(answer[i])) {
              rows.push(normalizeSuggestion(answer[i]));
            }
          }
        }
        suggestions.loading = false;
        suggestions.rows = rows;
        render();
      },
      function () {
        if (seq !== suggestionsLoadSeq) {
          return;
        }
        suggestions.loading = false;
        suggestions.error = SUGGESTIONS_LOAD_ERROR;
        render();
      }
    );
  }

  // The stored row the save response carries: a row with the same kind
  // and AIERP code is updated in place (a second save of the same kind
  // and code updates that row instead of adding one), anything else is
  // appended.
  function upsertMappingRow(stored) {
    var rows = state.mappings.rows;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].kind === stored.kind && rows[i].source_code === stored.source_code) {
        rows[i] = stored;
        return;
      }
    }
    rows.push(stored);
  }

  // Save PUTs {kind, target_system, source_code, target_code}; a 200
  // whose body is the stored row shows it (and clears the codes), a
  // failed save or a 200 without the row shows the detail inline and
  // leaves the card usable — the codes stay, the Save re-enables.
  function saveMapping() {
    var mappings = state.mappings;
    if (
      !mappings.isAdmin ||
      mappings.busy ||
      mappings.loading ||
      mappings.error !== null ||
      mappingSaveDisabled()
    ) {
      return;
    }
    var kind = mappings.draft.kind;
    var sourceCode = mappings.draft.source.trim();
    var targetCode = mappings.draft.target.trim();
    mappings.busy = true;
    mappings.saveError = null;
    render();
    global.Api.request(MAPPINGS_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: kind,
        target_system: 'odoo',
        source_code: sourceCode,
        target_code: targetCode,
      }),
    }).then(
      function (stored) {
        mappings.busy = false;
        if (isMapping(stored)) {
          upsertMappingRow(normalizeMapping(stored));
          mappings.draft.source = '';
          mappings.draft.target = '';
          if (typeof passOn === 'function') {
            passOn('#erp-mapping-source');
          }
        } else {
          mappings.saveError = MAPPING_FAILED_MESSAGE;
        }
        render();
      },
      function (error) {
        mappings.busy = false;
        mappings.saveError = mappingErrorMessage(error);
        render();
      }
    );
  }

  function deleteMapping(id) {
    var mappings = state.mappings;
    if (mappings.busy || mappings.loading || mappings.error !== null) {
      return;
    }
    mappings.busy = true;
    mappings.saveError = null;
    render();
    global.Api.request(MAPPINGS_PATH + '/' + encodeURIComponent(String(id)), {
      method: 'DELETE',
    }).then(
      function () {
        mappings.busy = false;
        mappings.rows = mappings.rows.filter(function (row) {
          return String(row.id) !== String(id);
        });
        render();
      },
      function (error) {
        mappings.busy = false;
        mappings.saveError = mappingErrorMessage(error);
        render();
      }
    );
  }

  // The inline card message after a failed save or delete: the
  // response's detail when an HTTP error answer carried one — api.js
  // puts a detail into error.message as text: a string as it is, a
  // validation list as <field>: <message> entries, an object's
  // message, anything else as its JSON — the fixed message otherwise.
  function mappingErrorMessage(error) {
    var normalized = normalizeRequestError(error);
    if (
      normalized.status !== null &&
      normalized.message !== '' &&
      !/^Request failed \(\d+\)\.$/.test(normalized.message)
    ) {
      return normalized.message;
    }
    return MAPPING_FAILED_MESSAGE;
  }

  // Confirming a suggestion stores it as a mapping the same way the add
  // form does: PUT /api/erp-mappings with {kind: "item", target_system:
  // "odoo", source_code, target_code} — these are item suggestions.
  // Nothing is sent until a person presses the button; the button stays
  // disabled while the request is out, so a double click sends one
  // request. A success re-loads the card — the stored mappings and the
  // suggestions — and a failure shows the response's detail inline and
  // leaves the row in place.
  function confirmSuggestion(sourceCode, targetCode) {
    var mappings = state.mappings;
    var suggestions = mappings.suggestions;
    if (
      !mappings.isAdmin ||
      mappings.busy ||
      mappings.loading ||
      mappings.error !== null ||
      suggestions.busy
    ) {
      return;
    }
    suggestions.busy = true;
    suggestions.confirmError = null;
    render();
    global.Api.request(MAPPINGS_PATH, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'item',
        target_system: 'odoo',
        source_code: sourceCode,
        target_code: targetCode,
      }),
    }).then(
      function () {
        suggestions.busy = false;
        // Both lists reload: the stored mappings and the suggestions.
        startMappingsLoad();
      },
      function (error) {
        suggestions.busy = false;
        suggestions.confirmError = mappingErrorMessage(error);
        render();
      }
    );
  }

  // The view's boot passes one host object: the ten names bind to
  // module variables of the same names, so the card's code reads and
  // calls them unchanged.
  function attach(host) {
    rootEl = host.rootEl;
    el = host.el;
    text = host.text;
    formatDate = host.formatDate;
    normalizeRequestError = host.normalizeRequestError;
    render = host.render;
    passOn = host.passOn;
    ADMIN_NOTE = host.ADMIN_NOTE;
    EM_DASH = host.EM_DASH;
    ME_PATH = host.ME_PATH;
  }

  // The view's activate calls load() right after it starts the
  // settings list read: the card's own read.
  function load() {
    startMappingsLoad();
  }

  // The view's reset calls reset(): bump both request sequences and
  // start the card from a new state.
  function reset() {
    mappingsLoadSeq += 1;
    suggestionsLoadSeq += 1;
    state.mappings = newMappingsState();
  }

  // The view's render calls render(): the wrap is cleared and rebuilt
  // before the call, so the card appends after the System and
  // Personal cards — where it was before the panel took it over —
  // without removing any card the wrap already holds.
  function renderPanel() {
    var wrap = rootEl ? rootEl.querySelector('.settings') : null;
    if (!wrap) {
      return;
    }
    wrap.appendChild(renderMappingsCard());
  }

  // The view's old mapping branches: each answers true when the event
  // was the card's.
  function click(button) {
    if (button.classList.contains('erp-mappings-retry')) {
      startMappingsLoad();
      return true;
    }
    if (button.id === 'erp-mapping-save') {
      saveMapping();
      return true;
    }
    if (button.classList.contains('erp-mapping-delete')) {
      deleteMapping(button.getAttribute('data-id'));
      return true;
    }
    if (button.classList.contains('erp-suggestion-confirm')) {
      // The button carries no code attributes: the row is the
      // locator's target, and it carries the codes.
      var suggestionRowEl = button.closest('[data-testid="erp-suggestion-row"]');
      if (suggestionRowEl) {
        confirmSuggestion(
          suggestionRowEl.getAttribute('data-source-code'),
          suggestionRowEl.getAttribute('data-target-code')
        );
      }
      return true;
    }
    return false;
  }

  function input(target) {
    var draft = state.mappings.draft;
    if (target.id === 'erp-mapping-kind') {
      draft.kind = target.value === 'site' || target.value === 'vendor' ? target.value : 'item';
      syncMappingSave();
      return true;
    }
    if (target.id === 'erp-mapping-source') {
      draft.source = target.value;
      syncMappingSave();
      return true;
    }
    if (target.id === 'erp-mapping-target') {
      draft.target = target.value;
      syncMappingSave();
      return true;
    }
    return false;
  }

  // The view finds the panel on window.SettingsPanels in the order of
  // its PANEL_NAMES; a registration made earlier keeps the panel it
  // made.
  global.SettingsPanels = global.SettingsPanels || {};
  if (!global.SettingsPanels.mappings) {
    global.SettingsPanels.mappings = {
      attach: attach,
      render: renderPanel,
      load: load,
      reset: reset,
      click: click,
      input: input,
    };
  }
})(window);
