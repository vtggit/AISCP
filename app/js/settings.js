// AIERP planner screen — the Settings view (#/settings).
//
// #/settings lists every registered setting in two cards — System
// (scope "system") and Personal (scope "user") — one row per setting
// (docs/design/planner-screen.md, "Settings"), and below them a
// third card — "ERP code mappings" — the card of the mappings panel,
// a module of its own (app/js/settings-mappings.js) that registers
// itself on window.SettingsPanels; the panel's module carries the
// card's description.
//
// Above the cards, as #settings-root's first child, a tools block
// (div.settings-tools): a "Find a setting" input whose text is kept
// in the view's state across redraws and re-reads, and an index of
// the cards that show, one button per card in page order, named by
// the card's title. Typing in the input leaves a System or Personal
// row only when its description holds the text, drops a card left
// with no row, and hides a panel's card whose text does not hold
// it; with no card showing once the list has loaded, the block
// shows "No setting matches." in place of the index. A click on an
// index button scrolls the view until the card's top meets the
// view's top and focuses the card's title. A failed settings-list
// read shows no tools block. reset() clears the input's text.
//
// Panels: a panel is a card in a module of its own — the mappings
// panel (app/js/settings-mappings.js), the budgets panel
// (app/js/settings-budgets.js), the impact panel
// (app/js/settings-impact.js), the curve panel
// (app/js/settings-curve.js) and the basis panel
// (app/js/settings-basis.js). It registers itself on
// window.SettingsPanels under its name, as an object with six
// functions: attach(host); render(), load() and reset(); and
// click(button) and input(target), each answering true when the event
// was the panel's, and an optional keydown(event) the root's keydown
// listener hands each keydown to, in the panels' order, until one
// answers true. The view lists its panels by name, PANEL_NAMES
// (now 'mappings', 'budgets', 'impact', 'curve' and 'basis'), and
// finds the ones in that order, calling the panels in that order; a
// name with no registered panel reads null on window.SettingsPanels
// and is left out, and the rest of the view works without it. At
// boot, once it has found #settings-root, the view attaches
// each registered panel with one host object: the host holds the
// view's root element as rootEl, set at boot before the panels
// attach, and entryByKey, el, text, formatDate,
// normalizeRequestError, render, isWholeNumber, isPlainNumber,
// formatDollars, formatSignedDollars, formatUnits, ADMIN_NOTE,
// EM_DASH, ME_PATH and passOn. The view calls the panels in that order,
// where it called the cards: render() appends the mappings panel's
// card to the .settings wrap after the System and Personal cards,
// the budgets panel's card to #settings-root right after the wrap,
// the impact panel's card to #settings-root right after the budget
// card, the curve panel's card to #settings-root right after the
// intermittent-impact card and the basis panel's card to
// #settings-root right after the service-level card, where the cards
// were; activate() calls each panel's load() right after it starts
// the settings list read; reset() calls each panel's reset(); the
// root's click handler gives each enabled button to the panels'
// click before its own settings branches, and stops when one
// answers true; the root's input handler gives each target with an
// id to the panels' input, and stops when one answers true.
// Below the .settings wrap a fourth card — "Purchasing budget"
// ([data-testid="purchase-budgets"]) — the card of the budgets panel,
// a module of its own (app/js/settings-budgets.js) that registers
// itself on window.SettingsPanels; the panel's module carries the
// card's description. Below it a fifth card —
// "Intermittent and lumpy items"
// ([data-testid="intermittent-impact"]) — the card of the impact
// panel, a module of its own (app/js/settings-impact.js) that
// registers itself on window.SettingsPanels; the panel's module
// carries the card's description.
// Below it a sixth card —
// "Service levels and their cost"
// ([data-testid="service-curve"]) — the card of the curve panel, a
// module of its own (app/js/settings-curve.js) that registers itself
// on window.SettingsPanels; the panel's module carries the card's
// description.
// Below it a seventh card — "Demand basis: history or forecast"
// ([data-testid="demand-basis"]) — the card of the basis panel,
// a module of its own (app/js/settings-basis.js) that registers
// itself on window.SettingsPanels; the panel's module carries the
// card's description.
//
// Every call goes through app/js/api.js:
//   * GET /api/settings — every registered setting with its effective
//     value for the caller;
//   * PUT /api/settings/{key} (body {"value": ...}) — a change;
//   * DELETE /api/settings/{key} — a reset to the default.
//   * GET /api/service-levels/curve — the service-level cost curve
//     per ABC class (the by-class switch, the annual holding rate
//     and the classes' points), the service-curve card's own read;
//   * GET /api/service-levels/suggestion?target_fill_rate=… — the
//     cheapest per-class levels reaching a target fill rate (the
//     current and highest combinations, the suggested one or null
//     and the holding-cost delta), the suggestion block's own read;
//   * GET /api/service-levels/reached — the service levels actually
//     reached per ABC class over the trailing window (as_of, the
//     window's days, the snapshot dates' count, each class' level,
//     counted item-sites, item-site days, days in stock and their
//     share, and the unclassified item-sites' count), the reached
//     block's own read, sent with no query so the route's default
//     window of 30 days applies;
//   * GET /api/forecast/accuracy/basis?bucket_index=1 — the realised
//     value of the stored history basis against the forecast (the
//     compared buckets, the two wapes, the value added and one
//     measure per item-site), the demand-basis card's own read;
//
// Each row shows the setting's description, its control — a switch
// (role="switch", aria-checked) for a boolean, one aria-pressed button
// per allowed value for an enum (To decide, Decided and All for
// queue.default_filter), a number input with a Save button and the
// allowed range ("Between <min> and <max>") for a number —, where the
// value comes from ("Default" or
// "Set by <updated_by_name> on <date>", falling back to <updated_by>
// when the name is null, empty or whitespace only) and a "Reset to
// default" button
// while the value differs from the default. A change or a reset
// updates the row from the response without a page load; a failed
// change shows its `detail` inline under that row and the previous
// value stays. When `editable` is false the control and the reset are
// disabled and the row reads "Only an admin can change this." A
// number save that is blank, not a number or out of range sends no
// request and shows "Enter a number between <min> and <max>." under
// the row; a valid one goes through the same change path (a PUT of
// {"value": <number>}) as a switch or a choice.
// Text typed in a number row's input is kept by the row's key while
// the row is being edited: a re-render shows that text in the input
// instead of the stored value, and a save (the Save button or an
// Enter in the input), a reset of the row or the view's reset ends
// the edit; a value the row refuses without a request keeps the
// typed text with its row error. Every redraw goes through
// Shared.placeKeeper, bound to the intermittent-impact table wrap
// and the service-curve and
// demand-basis table wraps: it puts each wrap's scroll back and
// gives the keyboard focus back to the control that held it, found
// by its row's data-row, or to that row when the control is gone,
// without scrolling the view.
//
// Every value from the API is inserted as text (textContent), never as
// HTML. The view scrolls inside the page, never the page.
(function (global) {
  'use strict';

  var LIST_PATH = '/api/settings';
  var ME_PATH = '/api/auth/me';
  // The view's panels, by name: the view finds each on
  // window.SettingsPanels in this order; a name with no registered
  // panel is left out, and the rest of the view works without it.
  var PANEL_NAMES = ['mappings', 'budgets', 'impact', 'curve', 'basis'];

  // Display labels for the enum values of queue.default_filter; the raw
  // value is the label for any other enum value.
  var ENUM_LABELS = {
    'queue.default_filter': {
      open: 'To decide',
      decided: 'Decided',
      all: 'All',
    },
  };

  var ADMIN_NOTE = 'Only an admin can change this.';
  var RESET_LABEL = 'Reset to default';
  var DEFAULT_SOURCE = 'Default';
  // The inline row message when a change or reset fails and the answer
  // carries no detail of its own.
  var CHANGE_FAILED_MESSAGE = 'The change could not be saved. Try again.';
  // A null value reads as an em dash.
  var EM_DASH = '\u2014';

  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var LOAD_WHAT = 'the settings';

  var state = {
    loading: false,
    error: null,
    entries: [], // the GET /api/settings rows, as served
    updating: {}, // key: true while its PUT or DELETE is in flight
    errors: {}, // key: the message of the last failed change
    drafts: {}, // key: the text a number row's input keeps while it is edited
    findText: '', // the find input's text, kept across redraws and re-reads
  };
  var loadSeq = 0;
  var rootEl = null;
  var redraw = null; // Shared.placeKeeper on the three table wraps
  // The registered panels, in PANEL_NAMES order: attached at boot
  // with the view's host object and called where the cards were
  // called.
  var panels = [];

  /* ------------------------------ helpers ------------------------------ */

  function isEntry(value) {
    return !!value && typeof value === 'object' && typeof value.key === 'string' && value.key !== '';
  }

  function entryByKey(key) {
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].key === key) {
        return state.entries[i];
      }
    }
    return null;
  }

  // "Default" or "Set by <who> on <date>", where <who> is
  // updated_by_name, falling back to updated_by when the name is
  // absent, null, empty or whitespace only (rows written before names
  // were recorded).
  function sourceText(entry) {
    if (entry.source === 'default' || entry.source === null || entry.source === undefined) {
      return DEFAULT_SOURCE;
    }
    var by = sourceBy(entry);
    var date = formatDate(entry.updated_at);
    if (by === '' && date === '') {
      return DEFAULT_SOURCE;
    }
    var text = 'Set by';
    if (by !== '') {
      text += ' ' + by;
    }
    if (date !== '') {
      text += ' on ' + date;
    }
    return text;
  }

  // The person the source line names: updated_by_name, falling back
  // to updated_by when the name is absent, null, empty or whitespace
  // only (rows written before names were recorded).
  function sourceBy(entry) {
    var name =
      entry.updated_by_name === null || entry.updated_by_name === undefined
        ? ''
        : String(entry.updated_by_name);
    if (name.trim() !== '') {
      return name;
    }
    return entry.updated_by === null || entry.updated_by === undefined ? '' : String(entry.updated_by);
  }

  // "2026-10-09" from an API timestamp; the raw text when it does not
  // carry a parseable date; '' when absent.
  function formatDate(value) {
    var text = value === null || value === undefined ? '' : String(value);
    if (text === '') {
      return '';
    }
    var match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
    return match ? match[1] : text;
  }

  function enumLabel(key, value) {
    var labels = ENUM_LABELS[key];
    var text = String(value);
    if (labels && Object.prototype.hasOwnProperty.call(labels, text)) {
      return labels[text];
    }
    return text;
  }

  // Every value from the API reaches the page through textContent — as
  // text, never as HTML.
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = text;
    }
    return node;
  }

  function text(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  // A finite number: the bounds a number row validates against (and
  // shows) and the value it saves must both be finite to be usable.
  var finiteNumber = window.Shared.isFiniteNumber;

  // The number helpers the cards share: the view hands them to its
  // panels, so a panel's card reads and calls them by these names.
  // A finite whole number: the summary's counts and the row's empirical
  // units. A boolean is not a number here.
  function isWholeNumber(value) {
    return typeof value === 'number' && isFinite(value) && Math.floor(value) === value;
  }

  // A finite number: the summary's dollar figures and the row's deltas.
  var isPlainNumber = window.Shared.isFiniteNumber;
  // "$115,281.00" — dollars with two decimals and thousands
  // separators.
  function formatDollars(value) {
    return '$' + value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  // "+$1,615,212.00" or "−$23,822.25" — the signed dollar change of the
  // summary and of the Change ($) column: "+" for zero or a gain, the
  // minus sign U+2212 (not a hyphen) for a loss, placed before the "$".
  function formatSignedDollars(value) {
    var sign = value < 0 ? '\u2212$' : '+$';
    return sign + Math.abs(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  // "75" or "1,234" — a reorder point as a plain whole number with
  // thousands separators: no dollar sign, no decimals.
  function formatUnits(value) {
    return value.toLocaleString('en-US');
  }

  /* ------------------------------- render ------------------------------ */

  function findQuery() {
    return text(state.findText).trim().toLowerCase();
  }

  function descriptionMatches(entry) {
    var query = findQuery();
    return query === '' || text(entry && entry.description).toLowerCase().indexOf(query) !== -1;
  }

  function renderTools() {
    var tools = el('div', 'settings-tools');
    tools.setAttribute('data-testid', 'settings-tools');
    var find = el('div', 'settings-find');
    var label = el('label', 'settings-find-label', 'Find a setting');
    label.setAttribute('for', 'settings-find-input');
    var input = el('input', 'settings-find-input');
    input.type = 'text';
    input.id = 'settings-find-input';
    input.setAttribute('data-testid', 'settings-find');
    input.value = state.findText;
    find.appendChild(label);
    find.appendChild(input);
    tools.appendChild(find);
    return tools;
  }

  function visibleCards() {
    var all = rootEl.querySelectorAll('article.settings-card');
    var visible = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].hidden) {
        visible.push(all[i]);
      }
    }
    return visible;
  }

  function applyFindToPanelCards() {
    var query = findQuery();
    if (query === '') {
      return;
    }
    var all = rootEl.querySelectorAll('article.settings-card');
    for (var i = 0; i < all.length; i++) {
      var card = all[i];
      if (card.hasAttribute('data-scope')) {
        continue;
      }
      card.hidden = (card.textContent || '').toLowerCase().indexOf(query) === -1;
    }
  }

  function finishTools(tools) {
    applyFindToPanelCards();
    var cards = visibleCards();
    if (cards.length === 0) {
      if (!state.loading) {
        var none = el('p', 'settings-nomatch', 'No setting matches.');
        none.setAttribute('data-testid', 'settings-nomatch');
        tools.appendChild(none);
      }
      return;
    }
    var nav = el('nav', 'settings-index');
    nav.setAttribute('aria-label', 'Sections');
    nav.setAttribute('data-testid', 'settings-index');
    for (var i = 0; i < cards.length; i++) {
      var titleEl = cards[i].querySelector('.settings-card-title');
      var button = el('button', 'settings-index-link', titleEl ? titleEl.textContent : '');
      button.type = 'button';
      nav.appendChild(button);
    }
    tools.appendChild(nav);
  }

  function handleIndexClick(button) {
    var links = rootEl.querySelectorAll('.settings-index-link');
    var index = -1;
    for (var i = 0; i < links.length; i++) {
      if (links[i] === button) {
        index = i;
        break;
      }
    }
    if (index < 0) {
      return;
    }
    var card = visibleCards()[index];
    if (!card) {
      return;
    }
    var view = document.getElementById('view-settings');
    if (view) {
      view.scrollTop += card.getBoundingClientRect().top - view.getBoundingClientRect().top;
    }
    var title = card.querySelector('.settings-card-title');
    if (title) {
      title.setAttribute('tabindex', '-1');
      title.focus({ preventScroll: true });
    }
  }

  function render() {
    if (!rootEl || !redraw) {
      return;
    }
    redraw(function () {
      rootEl.textContent = '';
      // A failed settings-list read keeps its own error card, as before.
      if (state.error) {
        rootEl.appendChild(renderError());
        return;
      }
      var tools = renderTools();
      rootEl.appendChild(tools);
      var wrap = el('div', 'settings');
      if (state.loading) {
        renderLoading(wrap);
      } else {
        var query = findQuery();
        var cards = cardsFor(state.entries);
        for (var i = 0; i < cards.length; i++) {
          if (query !== '' && cards[i].entries.length === 0) {
            continue;
          }
          wrap.appendChild(renderCard(cards[i]));
        }
      }
      rootEl.appendChild(wrap);
      // The panels' cards, in PANEL_NAMES order — the mappings panel's
      // card in the .settings wrap after the System and Personal
      // cards, the budgets panel's card under #settings-root right
      // after the wrap, the impact panel's card under #settings-root
      // right after the budget card, the curve panel's card under
      // #settings-root right after the intermittent-impact card and
      // the basis panel's card under #settings-root right after the
      // service-level card — where the cards were before the panels
      // took them over: the wrap is cleared and rebuilt above, so a
      // panel appends its card without removing any card the wrap
      // already holds, and without a panel's script the rest of the
      // view renders as is.
      for (var i = 0; i < panels.length; i++) {
        panels[i].render();
      }
      finishTools(tools);
    });
  }

  function cardsFor(entries) {
    var system = [];
    var user = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!descriptionMatches(entry)) {
        continue;
      }
      if (entry.scope === 'system') {
        system.push(entry);
      } else if (entry.scope === 'user') {
        user.push(entry);
      }
    }
    return [
      { title: 'System', scope: 'system', entries: system },
      { title: 'Personal', scope: 'user', entries: user },
    ];
  }

  function renderCard(card) {
    var article = el('article', 'card settings-card');
    article.setAttribute('data-scope', card.scope);
    article.setAttribute('aria-label', card.title);
    article.appendChild(el('h2', 'settings-card-title', card.title));
    for (var i = 0; i < card.entries.length; i++) {
      article.appendChild(renderRow(card.entries[i]));
    }
    return article;
  }

  function renderRow(entry) {
    var disabled = !!state.updating[entry.key] || entry.editable !== true;

    var row = el('div', 'settings-row');
    row.setAttribute('data-key', entry.key);
    row.setAttribute('data-row', 'setting ' + entry.key);

    var head = el('div', 'settings-row-head');
    head.appendChild(el('p', 'settings-desc', text(entry.description)));
    head.appendChild(el('span', 'settings-source', sourceText(entry)));
    row.appendChild(head);

    var controls = el('div', 'settings-row-controls');
    if (entry.type === 'boolean') {
      controls.appendChild(renderSwitch(entry, disabled));
    } else if (entry.type === 'enum') {
      controls.appendChild(renderChoices(entry, disabled));
    } else if (entry.type === 'number') {
      controls.appendChild(renderNumberForm(entry, disabled));
    }
    if (entry.source !== 'default' && entry.source !== null && entry.source !== undefined) {
      var resetButton = el('button', 'btn btn-secondary settings-reset', RESET_LABEL);
      resetButton.type = 'button';
      resetButton.setAttribute('data-key', entry.key);
      resetButton.setAttribute('data-testid', 'settings-reset');
      resetButton.disabled = disabled;
      controls.appendChild(resetButton);
    }
    row.appendChild(controls);

    if (entry.editable !== true) {
      row.appendChild(el('p', 'settings-row-note', ADMIN_NOTE));
    }

    var errorText = state.errors[entry.key];
    if (errorText) {
      var error = el('p', 'settings-row-error', errorText);
      error.setAttribute('role', 'alert');
      row.appendChild(error);
    }
    return row;
  }

  function renderSwitch(entry, disabled) {
    var on = entry.value === true;
    var switchButton = el('button', 'settings-switch');
    switchButton.type = 'button';
    switchButton.setAttribute('role', 'switch');
    switchButton.setAttribute('aria-checked', on ? 'true' : 'false');
    switchButton.setAttribute('data-key', entry.key);
    switchButton.setAttribute('aria-label', text(entry.description) || entry.key);
    switchButton.appendChild(el('span', 'settings-switch-knob'));
    switchButton.disabled = disabled;
    return switchButton;
  }

  function renderChoices(entry, disabled) {
    var group = el('div', 'settings-choices');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', text(entry.description) || entry.key);
    var allowed = Array.isArray(entry.allowed) ? entry.allowed : [];
    for (var i = 0; i < allowed.length; i++) {
      var value = allowed[i];
      var button = el('button', 'settings-choice', enumLabel(entry.key, value));
      button.type = 'button';
      button.setAttribute('aria-pressed', entry.value === value ? 'true' : 'false');
      button.setAttribute('data-key', entry.key);
      button.setAttribute('data-value', text(value));
      button.disabled = disabled;
      group.appendChild(button);
    }
    return group;
  }

  // The number control: a form holding a number input (step "any",
  // the entry's min and max as attributes, the current value — or the
  // typed text kept by the row's key while the row is edited —, the
  // description as aria-label), a Save button and the allowed range.
  // The form carries no per-row listener of its own: the delegated
  // submit listener (boot) validates the value and sends it through
  // changeValue, so the in-flight flag, the row error on failure and
  // the row update from the response work exactly as for a switch or
  // a choice.
  function renderNumberForm(entry, disabled) {
    var form = el('form', 'settings-number');
    form.setAttribute('data-key', entry.key);
    form.noValidate = true;

    var input = el('input', 'settings-number-input');
    input.type = 'number';
    input.step = 'any';
    if (finiteNumber(entry.min)) {
      input.setAttribute('min', text(entry.min));
    }
    if (finiteNumber(entry.max)) {
      input.setAttribute('max', text(entry.max));
    }
    var draft = state.drafts[entry.key];
    input.value = draft !== undefined ? draft : text(entry.value);
    input.setAttribute('aria-label', text(entry.description));
    input.disabled = disabled;
    form.appendChild(input);

    var save = el('button', 'btn btn-secondary settings-number-save', 'Save');
    save.type = 'submit';
    save.disabled = disabled;
    form.appendChild(save);

    if (finiteNumber(entry.min) && finiteNumber(entry.max)) {
      form.appendChild(
        el(
          'span',
          'settings-number-range',
          'Between ' + text(entry.min) + ' and ' + text(entry.max)
        )
      );
    }
    return form;
  }

  function renderLoading(wrap) {
    var titles = [
      { title: 'System', scope: 'system' },
      { title: 'Personal', scope: 'user' },
    ];
    for (var i = 0; i < titles.length; i++) {
      var card = el('article', 'card settings-card');
      card.setAttribute('data-scope', titles[i].scope);
      card.setAttribute('aria-label', titles[i].title);
      card.appendChild(el('h2', 'settings-card-title', titles[i].title));
      for (var j = 0; j < 2; j++) {
        var row = el('div', 'settings-row');
        row.appendChild(el('span', 'settings-row-skel'));
        card.appendChild(row);
      }
      wrap.appendChild(card);
    }
  }

  function renderError() {
    var wrap = el('div', 'settings');
    var card = el('article', 'card settings-card');
    card.appendChild(el('h2', 'settings-card-title', 'Settings'));
    var box = el('div', 'settings-load-error');
    box.setAttribute('role', 'alert');
    box.appendChild(el('p', 'settings-load-error-msg', state.error));
    var retry = el('button', 'btn btn-secondary settings-retry', 'Retry');
    retry.type = 'button';
    box.appendChild(retry);
    card.appendChild(box);
    wrap.appendChild(card);
    return wrap;
  }

  /* -------------------------------- load ------------------------------- */

  function startLoad() {
    if (state.loading) {
      return;
    }
    state.loading = true;
    state.error = null;
    state.entries = [];
    render();
    var seq = ++loadSeq;
    global.Api.get(LIST_PATH).then(
      function (entries) {
        if (seq !== loadSeq) {
          return;
        }
        var rows = [];
        if (Array.isArray(entries)) {
          for (var i = 0; i < entries.length; i++) {
            if (isEntry(entries[i])) {
              rows.push(entries[i]);
            }
          }
        }
        state.entries = rows;
        state.loading = false;
        render();
      },
      function (error) {
        if (seq !== loadSeq) {
          return;
        }
        state.loading = false;
        state.error = global.Shared.loadErrorText(LOAD_WHAT, error);
        render();
      }
    );
  }

  /* ------------------------------- changes ----------------------------- */

  // The submitted text of a number row as a finite number within
  // [min, max] — a bound applies only when the entry carries it — or
  // null when the text is blank, not a number or out of range: those
  // are refused locally, with no request.
  function parseNumberValue(raw, entry) {
    var trimmed = text(raw).trim();
    if (trimmed === '') {
      return null;
    }
    var value = Number(trimmed);
    if (!isFinite(value)) {
      return null;
    }
    if (finiteNumber(entry.min) && value < entry.min) {
      return null;
    }
    if (finiteNumber(entry.max) && value > entry.max) {
      return null;
    }
    return value;
  }

  // The row error for a refused number save: the entry's bounds when
  // it carries them, a plain number ask otherwise.
  function numberRejectMessage(entry) {
    if (finiteNumber(entry.min) && finiteNumber(entry.max)) {
      return (
        'Enter a number between ' + text(entry.min) + ' and ' + text(entry.max) + '.'
      );
    }
    return 'Enter a number.';
  }

  // A change PUTs the new value; a reset DELETEs the key. Both drop
  // the number row's typed text and replace the row from the response
  // — the previous entry stays in state while the request is in
  // flight, so a failed change or reset ends with the previous value
  // restored and the control and its Reset enabled again (unless the
  // entry was not editable before) and the message inline.
  function changeValue(key, newValue) {
    if (state.updating[key] || !entryByKey(key)) {
      return;
    }
    state.updating[key] = true;
    state.errors[key] = null;
    render();
    requestSetting(key, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: newValue }),
    });
  }

  function resetValue(key) {
    if (state.updating[key] || !entryByKey(key)) {
      return;
    }
    delete state.drafts[key];
    state.updating[key] = true;
    state.errors[key] = null;
    render();
    requestSetting(key, { method: 'DELETE' });
  }

  // Error normalization for an Api.request rejection: the status and
  // the message derive from error.status and error.message — never
  // from error.detail, which the HTTP layer does not carry.
  function normalizeRequestError(error) {
    var status = error && typeof error.status === 'number' ? error.status : null;
    var message = error && error.message ? String(error.message) : '';
    return { status: status, message: message };
  }

  // The inline message under a row after a failed change or reset: the
  // response's detail when an HTTP error answer carried one — api.js
  // puts a detail into error.message as text: a string as it is, a
  // validation list as <field>: <message> entries, an object's
  // message, anything else as its JSON — the fixed message otherwise:
  // an HTTP answer without a detail (api.js' "Request failed
  // (<status>)"), a 200 whose body is not the setting entry, or no
  // HTTP answer at all.
  function changeErrorMessage(error) {
    var normalized = normalizeRequestError(error);
    if (
      normalized.status !== null &&
      normalized.message !== '' &&
      !/^Request failed \(\d+\)\.$/.test(normalized.message)
    ) {
      return normalized.message;
    }
    return CHANGE_FAILED_MESSAGE;
  }

  // A 200 updates the row only when its body is a setting entry for
  // the key: an object carrying key, value and source. Anything else
  // ends the change as a failure.
  function isEntryFor(key, candidate) {
    return (
      !!candidate &&
      typeof candidate === 'object' &&
      typeof candidate.key === 'string' &&
      candidate.key === key &&
      candidate.value !== undefined &&
      candidate.value !== null &&
      candidate.source !== undefined &&
      candidate.source !== null
    );
  }

  function requestSetting(key, options) {
    return global.Api.request('/api/settings/' + encodeURIComponent(key), options).then(
      function (updated) {
        if (isEntryFor(key, updated)) {
          replaceEntry(updated);
        } else {
          state.errors[key] = CHANGE_FAILED_MESSAGE;
        }
        finishChange(key);
      },
      function (error) {
        state.errors[key] = changeErrorMessage(error);
        finishChange(key);
      }
    );
  }

  // The end of a change or reset, success or failure: the in-flight
  // flag comes off and the row re-renders. On a failure state still
  // holds the previous entry, so the value it showed before the change
  // is back and the control and its Reset are enabled again — unless
  // the entry was not editable before the change.
  function finishChange(key) {
    delete state.updating[key];
    render();
  }

  function replaceEntry(updated) {
    for (var i = 0; i < state.entries.length; i++) {
      if (state.entries[i].key === updated.key) {
        state.entries[i] = updated;
        return;
      }
    }
    state.entries.push(updated);
  }

  /* -------------------------------- boot ------------------------------- */

  function settingsActive() {
    var active = document.querySelector('.view.is-active');
    return !!active && active.getAttribute('data-view') === 'settings';
  }

  function activate() {
    var appEl = document.getElementById('app');
    if (!appEl || appEl.hidden || !settingsActive()) {
      return;
    }
    startLoad();
    // The panels' loads — the mappings panel's card read, the
    // budgets panel's, the impact panel's, the curve panel's and the
    // basis panel's — right after the settings list read starts.
    for (var i = 0; i < panels.length; i++) {
      panels[i].load();
    }
  }

  function reset() {
    loadSeq += 1;
    // The panels' resets — each panel bumps its request sequences
    // and starts its card from a new state.
    for (var i = 0; i < panels.length; i++) {
      panels[i].reset();
    }
    state.loading = false;
    state.error = null;
    state.entries = [];
    state.updating = {};
    state.errors = {};
    state.drafts = {};
    state.findText = '';
    if (rootEl) {
      rootEl.textContent = '';
    }
  }

  (function boot() {
    rootEl = document.getElementById('settings-root');
    if (!rootEl) {
      return;
    }
    redraw = window.Shared.placeKeeper(rootEl, '.intermittent-impact-table-wrap', [
      '.service-curve-table-wrap',
      '.demand-basis-table-wrap',
    ]);

    // The panels attach with one host object: the view's root element
    // as rootEl, set now, before the attach, and the helpers and
    // constants the panels read by the same names. A name
    // PANEL_NAMES lists with no registered panel reads null on
    // window.SettingsPanels once the boot has looked it up.
    var host = {
      rootEl: rootEl,
      entryByKey: entryByKey,
      el: el,
      text: text,
      formatDate: formatDate,
      normalizeRequestError: normalizeRequestError,
      render: render,
      isWholeNumber: isWholeNumber,
      isPlainNumber: isPlainNumber,
      formatDollars: formatDollars,
      formatSignedDollars: formatSignedDollars,
      formatUnits: formatUnits,
      ADMIN_NOTE: ADMIN_NOTE,
      EM_DASH: EM_DASH,
      ME_PATH: ME_PATH,
      passOn: redraw.passOn,
    };
    window.SettingsPanels = window.SettingsPanels || {};
    for (var i = 0; i < PANEL_NAMES.length; i++) {
      var name = PANEL_NAMES[i];
      var panel = window.SettingsPanels[name];
      if (
        !panel ||
        typeof panel.attach !== 'function' ||
        typeof panel.render !== 'function' ||
        typeof panel.load !== 'function' ||
        typeof panel.reset !== 'function' ||
        typeof panel.click !== 'function' ||
        typeof panel.input !== 'function'
      ) {
        window.SettingsPanels[name] = null;
        continue;
      }
      panel.attach(host);
      panels.push(panel);
    }

    rootEl.addEventListener('click', function (event) {
      var target = event.target;
      if (!target || !target.closest) {
        return;
      }
      var button = target.closest('button');
      if (!button || button.disabled) {
        return;
      }
      if (button.classList.contains('settings-index-link')) {
        handleIndexClick(button);
        return;
      }
      // The panels' buttons — the mappings card's, the budgets card's
      // and the impact card's among them — before the view's own
      // settings branches: a panel that answers true took the click.
      for (var i = 0; i < panels.length; i++) {
        if (panels[i].click(button)) {
          return;
        }
      }
      if (button.classList.contains('settings-retry')) {
        startLoad();
        return;
      }
      var key = button.getAttribute('data-key');
      if (!key) {
        return;
      }
      if (button.classList.contains('settings-reset')) {
        resetValue(key);
        return;
      }
      if (button.classList.contains('settings-switch')) {
        var entry = entryByKey(key);
        if (!entry) {
          return;
        }
        changeValue(key, entry.value === true ? false : true);
        return;
      }
      if (button.classList.contains('settings-choice')) {
        changeValue(key, button.getAttribute('data-value'));
      }
    });

    rootEl.addEventListener('input', function (event) {
      var target = event.target;
      if (!target) {
        return;
      }
      if (target.id === 'settings-find-input') {
        state.findText = target.value;
        render();
        return;
      }
      // A number row's input has no id: the typed text is kept by the
      // row's key, not by the input.
      var numberForm =
        target.classList && target.classList.contains('settings-number-input')
          ? target.closest('form.settings-number')
          : null;
      if (numberForm && numberForm.getAttribute('data-key')) {
        state.drafts[numberForm.getAttribute('data-key')] = target.value;
        return;
      }
      if (!target.id) {
        return;
      }
      // The panels' inputs — the mappings form's and the budgets
      // form's among them — before the view's own branches: a panel
      // that answers true took the input.
      for (var i = 0; i < panels.length; i++) {
        if (panels[i].input(target)) {
          return;
        }
      }
    });

    // The number rows' forms submit here, never through a per-row
    // listener: a Save click and an Enter in the input both fire the
    // form's submit, so both take the same path — a refused value
    // shows the row error without a request (the typed text stays), a
    // valid one drops the typed text and goes to changeValue exactly
    // like a switch or a choice.
    rootEl.addEventListener('submit', function (event) {
      var target = event.target;
      if (!target || !target.classList || !target.classList.contains('settings-number')) {
        return;
      }
      event.preventDefault();
      var key = target.getAttribute('data-key');
      var entry = key ? entryByKey(key) : null;
      if (!entry) {
        return;
      }
      var input = target.querySelector('.settings-number-input');
      var value = parseNumberValue(input ? input.value : '', entry);
      if (value === null) {
        state.errors[key] = numberRejectMessage(entry);
        render();
        return;
      }
      delete state.drafts[key];
      changeValue(key, value);
    });

    // The panels' keys — the curve panel's among them, its
    // suggestion block's Enter — each keydown goes to the registered
    // panels that carry a keydown, in PANEL_NAMES order, until one
    // answers true.
    rootEl.addEventListener('keydown', function (event) {
      for (var i = 0; i < panels.length; i++) {
        if (typeof panels[i].keydown === 'function' && panels[i].keydown(event)) {
          return;
        }
      }
    });

    var appEl = document.getElementById('app');
    if (!appEl) {
      return;
    }
    // The settings load once the signed-in shell is visible and the
    // settings view is the active one; the hashchange handler (app.js)
    // calls activate() on every switch to #/settings.
    var observer = new MutationObserver(function () {
      if (!appEl.hidden && settingsActive()) {
        activate();
      }
    });
    observer.observe(appEl, { attributes: true, attributeFilter: ['hidden'] });
    if (!appEl.hidden && settingsActive()) {
      activate();
    }
  })();

  global.Settings = {
    activate: activate,
    reset: reset,
  };
})(window);
