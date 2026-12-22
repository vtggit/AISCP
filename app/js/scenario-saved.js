// AIERP planner screen — the Scenario view's saved-scenarios panel
// (#/scenario, app/js/scenario.js): the screen's saved-scenarios
// control, a part of the screen in a module of its own, loaded right
// before the view. It registers itself on window.ScenarioPanels under
// its name, "saved", as an object with seven functions: attach(host),
// which binds the host's rootEl, buildBody, roundLever and
// clearClassGate to module variables of the same names, so the
// control's code reads the names it did in the view; render(), which
// answers the control's markup; mount(), which finds the control's
// five elements under the host's root and draws its first state;
// load(), which sends the saved-list read; reset(), which moves the
// saved-list sequence on by one and blanks the control's state;
// click(target), the control's two buttons, answering true when the
// target is one of them and false for any other target; and
// change(target), the control's select, answering true when the
// target is it and false for any other target. At boot, right after
// the view adds the root's four listeners and before its first
// render, the view attaches the panel with one host object — the
// view's rootEl, buildBody, roundLever and clearClassGate — and calls
// the panel where it handled the control: its render() through the
// view's panelHtml('saved'), where the control drew; its mount()
// where the view found the control's elements and first drew them;
// its load() where every activation refreshed the saved list; its
// reset() where the view's reset blanked the control's state;
// click(target) offered by the view's onRootClick after its Retry,
// and change(target) by its onRootChange, each stopping at the first
// that answers true.
//
// Picking a saved scenario and Save read from the view: a selection
// fills the three lever fields under the host's root from the stored
// row and blanks the three class-level inputs, and takes the class-
// level gate line away through the host's clearClassGate; Save posts
// the current levers — the host's buildBody, the same body a run
// sends — under the trimmed name from the control's own input.
//
// The view's header, where it named the control, quotes the bullet:
//
//   * the saved-scenarios control ([data-testid="scenario-saved"])
//     sits alongside the levers: a labelled select
//     ([data-testid="scenario-saved-select"]) whose first option is a
//     non-selectable placeholder and whose remaining options are the
//     saved scenarios in the order GET /api/scenarios returns them
//     (newest first), held in memory so selecting one needs no further
//     request; a labelled name input
//     ([data-testid="scenario-name"]) and Save
//     ([data-testid="scenario-save"]) / Delete
//     ([data-testid="scenario-delete"], disabled on the placeholder)
//     over the control's own status region
//     ([data-testid="scenario-save-msg"], role="status"); picking a
//     saved scenario fills the three fields from it and runs nothing,
//     Save posts the current levers under the trimmed name (a blank
//     name sends nothing and shows "Enter a name to save"), Delete
//     deletes the selected scenario; a failed or empty list load
//     leaves the levers fully runnable, Save and Delete are disabled
//     while a save, load or delete is out, and no save, load or delete
//     ever touches the run status; a separate savedSeq keeps a stale
//     saved-list GET from overwriting newer local state — the control
//     is the saved panel's section (app/js/scenario-saved.js; see
//     "Panels" below);
(function (global) {
  'use strict';

  var esc = window.Shared.esc;

  var SAVED_PATH = '/api/scenarios';

  // The host's rootEl, buildBody, roundLever, clearClassGate, redraw
  // and passOn, bound by attach to the names the control's code reads.
  var rootEl;
  var buildBody;
  var roundLever;
  var clearClassGate;
  var redraw = null;
  var passOn = null;

  // Name the element that takes the keyboard on the next redraw.
  function passOnTarget(selector) {
    if (typeof passOn === 'function') {
      passOn(selector);
    }
  }

  // The saved-scenario control: the fetched rows (held so selecting
  // one needs no request), the selected id ('' = the placeholder),
  // whether a save, load or delete is out, and the control's own
  // short message (the run status region is never touched).
  var savedRows = [];
  var savedSelectedId = '';
  var savedBusy = false;
  var savedMessage = '';
  // The saved-list sequence, distinct from the run seq: every saved
  // list answer that is not the newest fetch's is ignored, so a stale
  // GET can never overwrite newer local state.
  var savedSeq = 0;

  var savedSelectEl = null;
  var savedNameEl = null;
  var savedSaveBtn = null;
  var savedDeleteBtn = null;
  var savedMsgEl = null;

  /* ------------------------- saved scenarios ------------------------- */

  // A stored lever set to what the three fields read: the service
  // level as a percentage (blank while null), each multiplier as
  // (m - 1) * 100 ("0" while null) — both through roundLever
  // (0.98 -> "98", 1.2 -> "20"). A hostile row (missing or non-
  // numeric levers) reads like a null lever: the view never throws.
  function leverFieldValues(row) {
    var source = row && typeof row === 'object' ? row : {};
    function given(value) {
      return typeof value === 'number' && isFinite(value) ? value : null;
    }
    var serviceLevel = given(source.service_level);
    var demand = given(source.demand_multiplier);
    var leadTime = given(source.lead_time_multiplier);
    return {
      serviceLevel: serviceLevel === null ? '' : String(roundLever(serviceLevel * 100)),
      demandChange: demand === null ? '0' : String(roundLever((demand - 1) * 100)),
      leadTimeChange: leadTime === null ? '0' : String(roundLever((leadTime - 1) * 100)),
    };
  }

  function savedControlHtml() {
    return (
      '<section class="card sc-saved" data-testid="scenario-saved" aria-label="Saved scenarios">' +
      '<div class="sc-saved-row">' +
      '<div class="sc-field">' +
      '<label class="sc-label" for="sc-saved-select">Saved scenario</label>' +
      '<select class="sc-select" id="sc-saved-select" data-testid="scenario-saved-select">' +
      '<option value="" disabled selected>Load a saved scenario\u2026</option>' +
      '</select>' +
      '</div>' +
      '<div class="sc-field">' +
      '<label class="sc-label" for="sc-saved-name">New scenario name</label>' +
      '<input class="sc-input" id="sc-saved-name" data-testid="scenario-name" type="text" maxlength="200" autocomplete="off" placeholder="Name the current levers">' +
      '</div>' +
      '<div class="sc-field sc-field-save">' +
      '<button type="button" class="btn btn-primary sc-save" id="scenario-save" data-testid="scenario-save">Save</button>' +
      '</div>' +
      '<div class="sc-field sc-field-delete">' +
      '<button type="button" class="btn btn-secondary sc-delete" id="scenario-delete" data-testid="scenario-delete" disabled>Delete</button>' +
      '</div>' +
      '</div>' +
      '<p class="sc-saved-msg" data-testid="scenario-save-msg" role="status"></p>' +
      '</section>'
    );
  }

  // The control's own short message, the fetched rows and the button
  // states — the run status region is never touched here.
  function drawSaved() {
    if (!savedSelectEl || !savedNameEl || !savedSaveBtn || !savedDeleteBtn || !savedMsgEl) {
      return;
    }
    var html = '<option value="" disabled selected>Load a saved scenario\u2026</option>';
    for (var i = 0; i < savedRows.length; i++) {
      var row = savedRows[i];
      html += '<option value="' + esc(row.id) + '">' + esc(row.name) + '</option>';
    }
    savedSelectEl.innerHTML = html;
    if (savedSelectedId) {
      savedSelectEl.value = savedSelectedId;
      if (savedSelectEl.value !== savedSelectedId) {
        savedSelectedId = ''; // the row left the fetched list
      }
    }
    savedSaveBtn.disabled = savedBusy;
    savedDeleteBtn.disabled = savedBusy || savedSelectedId === '';
    savedMsgEl.textContent = savedMessage;
  }

  function renderSaved() {
    if (!savedSelectEl || !savedNameEl || !savedSaveBtn || !savedDeleteBtn || !savedMsgEl) {
      return;
    }
    if (redraw) {
      redraw(drawSaved);
    } else {
      drawSaved();
    }
  }

  // GET /api/scenarios, guarded by the saved-list sequence. A failed or
  // empty load (or a malformed payload) leaves the control present and
  // the levers fully runnable; options: announceFailure shows the
  // control's error line on a failure (the primary load from
  // activate), clearOnSuccess clears it on success — a refresh after a
  // successful mutation keeps the mutation's message either way, so a
  // good save is never reported as failed by a bad refresh.
  function fetchSavedList(options) {
    var announceFailure = !options || options.announceFailure !== false;
    var clearOnSuccess = !options || options.clearOnSuccess !== false;
    savedSeq += 1;
    var mySeq = savedSeq;
    savedBusy = true;
    renderSaved();
    return global.Api.get(SAVED_PATH).then(
      function (payload) {
        if (mySeq !== savedSeq) {
          return; // a newer fetch was started: this list is stale
        }
        if (!Array.isArray(payload)) {
          // A malformed list answer: treat it as a failed load — the
          // previously fetched rows (and the selection) stay put.
          savedBusy = false;
          if (announceFailure) {
            savedMessage = 'Saved scenarios could not be loaded.';
          }
          renderSaved();
          return;
        }
        var rows = [];
        for (var i = 0; i < payload.length; i++) {
          var row = payload[i];
          if (row && typeof row === 'object' && typeof row.id === 'string' && row.id !== '' && typeof row.name === 'string') {
            rows.push(row);
          }
        }
        savedRows = rows;
        if (savedSelectedId) {
          var stillThere = false;
          for (var j = 0; j < rows.length; j++) {
            if (rows[j].id === savedSelectedId) {
              stillThere = true;
              break;
            }
          }
          if (!stillThere) {
            savedSelectedId = '';
          }
        }
        if (clearOnSuccess) {
          savedMessage = '';
        }
        savedBusy = false;
        renderSaved();
      },
      function (error) {
        if (mySeq !== savedSeq) {
          return;
        }
        savedBusy = false;
        // A 401 is the global auth flow's (sign-out); the control's
        // message stays untouched.
        if (announceFailure && !(error && error.unauthorized)) {
          savedMessage = 'Saved scenarios could not be loaded.';
        }
        renderSaved();
      }
    );
  }

  // Select a fetched row by id: fills the three fields from it and
  // enables Delete, running nothing. Unknown ids are a no-op — there
  // is no stored row to load; the answer says so.
  function selectSavedRow(id) {
    var row = null;
    for (var i = 0; i < savedRows.length; i++) {
      if (savedRows[i].id === id) {
        row = savedRows[i];
        break;
      }
    }
    if (!row) {
      return false;
    }
    applySavedRow(row);
    savedSelectedId = row.id;
    renderSaved();
    return true;
  }

  function applySavedRow(row) {
    var values = leverFieldValues(row);
    var serviceEl = rootEl ? rootEl.querySelector('[data-testid="scenario-service-level"]') : null;
    var demandEl = rootEl ? rootEl.querySelector('[data-testid="scenario-demand-change"]') : null;
    var leadEl = rootEl ? rootEl.querySelector('[data-testid="scenario-lead-time-change"]') : null;
    if (serviceEl) {
      serviceEl.value = values.serviceLevel;
    }
    if (demandEl) {
      demandEl.value = values.demandChange;
    }
    if (leadEl) {
      leadEl.value = values.leadTimeChange;
    }
    // Saved scenarios persist only the three levers: the class-level
    // inputs go back to blank, so a later run cannot silently carry
    // class levels the saved scenario never stored.
    var classAEl = rootEl ? rootEl.querySelector('[data-testid="scenario-class-level-a"]') : null;
    var classBEl = rootEl ? rootEl.querySelector('[data-testid="scenario-class-level-b"]') : null;
    var classCEl = rootEl ? rootEl.querySelector('[data-testid="scenario-class-level-c"]') : null;
    if (classAEl) {
      classAEl.value = '';
    }
    if (classBEl) {
      classBEl.value = '';
    }
    if (classCEl) {
      classCEl.value = '';
    }
    clearClassGate();
  }

  // Save: the trimmed name plus the current levers (the same
  // buildBody the run uses). A blank name sends nothing. A 422 shows
  // the server's message; any other failure a short generic one. A 401
  // leaves the save status untouched — the global auth flow owns the
  // sign-out.
  function saveScenario() {
    if (savedBusy) {
      return;
    }
    var name = savedNameEl ? String(savedNameEl.value).trim() : '';
    if (name === '') {
      savedMessage = 'Enter a name to save';
      renderSaved();
      return;
    }
    var levers = buildBody();
    var payload = {
      name: name,
      service_level: levers.service_level,
      demand_multiplier: levers.demand_multiplier,
      lead_time_multiplier: levers.lead_time_multiplier,
    };
    savedBusy = true;
    renderSaved();
    global.Api.request(SAVED_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }).then(
      function (created) {
        var newId =
          created && typeof created === 'object' && typeof created.id === 'string' && created.id !== ''
            ? created.id
            : '';
        if (savedNameEl) {
          savedNameEl.value = '';
        }
        // Refresh the list (never reported as a failed save), then
        // select the new scenario when the refresh lists it; when it
        // does not (a failed refresh, a row the list will not hold)
        // the select stays on the placeholder — no optimistic insert
        // of the returned scenario.
        return fetchSavedList({ announceFailure: false, clearOnSuccess: false }).then(function () {
          if (!selectSavedRow(newId)) {
            savedSelectedId = '';
          }
          savedMessage = 'Saved';
          savedBusy = false;
          renderSaved();
        });
      },
      function (error) {
        if (error && error.unauthorized) {
          savedBusy = false;
          renderSaved();
          return;
        }
        savedMessage =
          error && error.status === 422 && error.message ? error.message : 'The scenario could not be saved.';
        savedBusy = false;
        renderSaved();
      }
    );
  }

  // Delete the selected scenario: DELETE /api/scenarios/{id}. The
  // lever fields are left unchanged; a 404 (already gone) refreshes
  // the list and says so rather than throwing; a 401 is the global
  // auth flow's and leaves the save status untouched.
  function deleteScenario() {
    if (savedBusy || savedSelectedId === '') {
      return;
    }
    var id = savedSelectedId;
    savedBusy = true;
    renderSaved();
    global.Api.request(SAVED_PATH + '/' + encodeURIComponent(id), { method: 'DELETE' }).then(
      function () {
        return fetchSavedList({ announceFailure: false, clearOnSuccess: false }).then(function () {
          savedSelectedId = ''; // back to the placeholder: Delete disabled
          savedMessage = 'Deleted';
          savedBusy = false;
          passOnTarget('[data-testid="scenario-saved-select"]');
          renderSaved();
        });
      },
      function (error) {
        if (error && error.unauthorized) {
          savedBusy = false;
          renderSaved();
          return;
        }
        if (error && error.status === 404) {
          return fetchSavedList({ announceFailure: false, clearOnSuccess: false }).then(function () {
            savedSelectedId = '';
            savedMessage = 'That scenario is already gone.';
            savedBusy = false;
            passOnTarget('[data-testid="scenario-saved-select"]');
            renderSaved();
          });
        }
        savedMessage = 'The scenario could not be deleted.';
        savedBusy = false;
        renderSaved();
      }
    );
  }

  // The control's five elements, found under the host's root the way
  // the view's renderRoot found them, then the control's first draw.
  function mount() {
    savedSelectEl = rootEl ? rootEl.querySelector('[data-testid="scenario-saved-select"]') : null;
    savedNameEl = rootEl ? rootEl.querySelector('[data-testid="scenario-name"]') : null;
    savedSaveBtn = rootEl ? rootEl.querySelector('[data-testid="scenario-save"]') : null;
    savedDeleteBtn = rootEl ? rootEl.querySelector('[data-testid="scenario-delete"]') : null;
    savedMsgEl = rootEl ? rootEl.querySelector('[data-testid="scenario-save-msg"]') : null;
    renderSaved();
  }

  // The saved-list read the view's load sends: every activation of
  // the view, the rows newest first.
  function load() {
    fetchSavedList();
  }

  // The view's reset: the saved-list sequence moves on, so any saved
  // list answer still out the door is stale, and the control's state
  // blanks.
  function reset() {
    savedSeq += 1; // ... and so does any saved list still out the door
    savedRows = [];
    savedSelectedId = '';
    savedBusy = false;
    savedMessage = '';
  }

  // The control's two buttons, offered by the view's onRootClick
  // after its Retry: Save posts the current levers, Delete deletes
  // the selected scenario; any other target is not the control's.
  function click(target) {
    if (!target || !target.closest) {
      return false;
    }
    if (target.closest('[data-testid="scenario-save"]')) {
      saveScenario();
      return true;
    }
    if (target.closest('[data-testid="scenario-delete"]')) {
      deleteScenario();
      return true;
    }
    return false;
  }

  // The control's select, offered by the view's onRootChange: the
  // placeholder clears the selection and redraws, a row is selected
  // through selectSavedRow; any other target is not the control's.
  function change(target) {
    if (!target || !target.getAttribute || target.getAttribute('data-testid') !== 'scenario-saved-select') {
      return false;
    }
    if (target.value === '') {
      savedSelectedId = '';
      renderSaved();
      return true;
    }
    selectSavedRow(target.value);
    return true;
  }

  // The host the view's attachPanels hands over: the view's rootEl,
  // buildBody, roundLever and clearClassGate, bound to the names
  // above, so the control's code reads the names it did in the view.
  function attach(host) {
    rootEl = host.rootEl;
    buildBody = host.buildBody;
    roundLever = host.roundLever;
    clearClassGate = host.clearClassGate;
    redraw = host.redraw || null;
    passOn = typeof host.passOn === 'function' ? host.passOn : null;
  }

  // The view lists its panels by name and looks this one up as
  // "saved". A second registration of the same name is a no-op:
  // the first registration wins and the existing object is left
  // untouched, so a duplicate script load or a test re-injection never
  // replaces the object the view attached and never raises a page
  // error.
  global.ScenarioPanels = global.ScenarioPanels || {};
  if (!global.ScenarioPanels.saved) {
    global.ScenarioPanels.saved = {
      attach: attach,
      render: savedControlHtml,
      mount: mount,
      load: load,
      reset: reset,
      click: click,
      change: change,
    };
  }
})(window);
