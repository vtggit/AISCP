// AIERP planner screen — the Releases view's "Standing grants"
// panel: a section of the Releases screen (#/releases,
// app/js/releases.js) in a module of its own, loaded right before
// the view. It registers itself on window.ReleasesPanels under
// its name, "grants", as an object with three functions:
// attach(host), which binds the host's render, isAdmin and
// datePart to module variables of the same names and adds the
// module's own click, submit and input listeners to the host's
// root element; render(), which returns the section's HTML; and
// reset(), which moves the section's sequence on by one and
// blanks its state, without rendering. At boot, right after the
// view adds its click and keydown listeners and before its first
// render, the view attaches the panel with one host object
// holding the view's rootEl, render, isAdmin and datePart. The
// view puts the panel's section where the section stood, below
// the Transfer orders section, and on sign-out it calls the
// panel's reset() before it renders. The view's header names the
// section: "Below the Transfer orders section, the Standing
// grants section is the grants panel's (app/js/releases-grants.js;
// see "Panels" at the end of this header)."
//
// Below the Transfer orders section the Standing grants section
// ([data-testid="releases-grants"]) is visible to every signed-in
// user, headed "Standing grants" with a "Show standing grants"
// button ([data-testid="releases-grants-show"]). It sends no request
// until that button is clicked; each click sends exactly three reads
// through app/js/api.js — one GET /api/standing-grants, one GET
// /api/standing-grants/runs?limit=20 and one GET /api/settings — and
// once an answer has landed the button reads "Refresh standing
// grants". The settings answer's erp.standing_grants_enabled entry
// drives a switch line ([data-testid="releases-grants-switch"]):
// "Standing grants are on." when its value is true, "Standing grants
// are off: every write to the ERP needs a person's approval." when
// it is false, absent when the entry is missing or the read failed.
// A failed grants read or runs read — and a successful answer that
// is not a list — shows the "Couldn't load the standing grants" line
// Shared.loadErrorText (app/js/shared.js) writes, with the read's
// own message when there is one (a malformed answer carries none),
// in [data-testid="releases-grants-error"], with a "Retry" button
// ([data-testid="releases-grants-retry"]) right after it that sends
// the three reads again; when both reads fail the grants read's line
// is the one that shows. A failed settings read only leaves out the
// switch line.
//
// The grants table ([data-testid="releases-grants-table"]) has one
// row ([data-testid="releases-grant"]) per grant, in the answer's
// order: Process ("Order plan" for order_plan_release, "Transfers"
// for transfer_release), Per order and Per day (dollars and cents),
// Data age ("<hours> h"), Created (the date of created_at, then
// "by <created_by>" on a second line) and State ("In force", or
// "Revoked <date of revoked_at> by <revoked_by>"). With no grant it
// reads "No standing grant yet.". The runs table
// ([data-testid="releases-grant-runs"]) has one row
// ([data-testid="releases-grant-run"]) per run, in the answer's
// order: Started (started_at in UTC as YYYY-MM-DD HH:MM), Process,
// Outcome (a badge — "Released", "Nothing due", "Skipped" or
// "Failed", the last in the risk tokens, and "Partly released", in
// the risk tokens too, for a released run that left out at least
// one failed release group), Sent ("<documents>
// order(s), <value in dollars and cents>"; a failed run's reads
// "Tried <documents> order(s), <value>" — what it tried to send,
// none or only some of it having reached the ERP; an em dash when
// documents is 0), Held back (the number of left_out entries that
// are not failed release groups, or an em dash when there are
// none) and Reason (the run's own reason; without one,
// "<n> order(s) failed to release" with at least one failed release
// group, else an em dash). The left_out entries count the way the
// exceptions inbox counts them: an entry that is an object whose
// reason is the string "release_error" is a failed release group;
// every other entry is a held-back one. With no
// run it reads "No runs yet.".
//
// An admin — the role the screen's probe reads off the shell's
// sign-in /api/auth/me answer, the same way the Order plan screen
// reads it — and only an admin sees, below the grants table, the
// create form ([data-testid="releases-grant-form"]): a process
// select with "Order plan" and "Transfers", number inputs for the
// limit per order, the limit per day and the data age in hours, and
// a "Create grant" button. Submitting sends one POST
// /api/standing-grants with the four fields as numbers: a 201 sends
// the three reads again; a 409 reads "A grant for this process is
// already in force. Revoke it first."; a 422 reads "Check the
// limits: the daily limit must not be below the per-order limit, and
// the data age must be from 1 to 168 hours."; a 403 reads "Only an
// admin can create a grant."; any other failure reads "The grant
// could not be created." — each in
// [data-testid="releases-grant-form-error"]. A value the inputs
// cannot hold, such as an empty field, sends no request and shows
// the 422 message. Each in-force row's last cell (admin only)
// carries a "Revoke" button ([data-testid="releases-grant-revoke"]):
// a first click turns it into "Confirm revoke" and a "Cancel"
// button (which sends nothing); confirming sends one POST
// /api/standing-grants/<id>/revoke — a 200, a 409 or a 404 sends the
// three reads again, any other failure shows "The grant could not be
// revoked." beside the row.
//
// The section's answers, error and pending flag live in module
// state, survive a re-render and clear on sign-out; an answer that
// lands after sign-out, or after a newer click's answer, is
// discarded. Every API value is inserted as text, never as markup.
(function (global) {
  'use strict';

  // The Standing grants section below the Transfer orders section:
  // visible to every signed-in user, fetched on demand only — never
  // on opening the view — and each click of the section's button
  // sends the three reads (grants, runs, settings) together.
  var GRANTS_PATH = '/api/standing-grants';
  var GRANTS_RUNS_PATH = '/api/standing-grants/runs?limit=20';
  var SETTINGS_PATH = '/api/settings';
  var GRANTS_ENABLED_KEY = 'erp.standing_grants_enabled';
  var GRANTS_SHOW_LABEL = 'Show standing grants';
  var GRANTS_REFRESH_LABEL = 'Refresh standing grants';
  // The thing the failed read's line names; Shared.loadErrorText
  // writes the line itself.
  var GRANTS_LOAD_WHAT = 'the standing grants';
  var GRANTS_EMPTY_NOTE = 'No standing grant yet.';
  var RUNS_EMPTY_NOTE = 'No runs yet.';
  var GRANTS_SWITCH_ON = 'Standing grants are on.';
  var GRANTS_SWITCH_OFF =
    'Standing grants are off: every write to the ERP needs a person\'s approval.';
  var GRANT_CREATE_CONFLICT =
    'A grant for this process is already in force. Revoke it first.';
  var GRANT_CREATE_INVALID =
    'Check the limits: the daily limit must not be below the per-order limit, and the data age must be from 1 to 168 hours.';
  var GRANT_CREATE_FORBIDDEN = 'Only an admin can create a grant.';
  var GRANT_CREATE_FAILED = 'The grant could not be created.';
  var GRANT_REVOKE_FAILED = 'The grant could not be revoked.';

  // The two grant processes and their labels, plus the runs'
  // outcome labels ("Failed" renders in the risk tokens).
  var PROCESS_LABEL = {
    order_plan_release: 'Order plan',
    transfer_release: 'Transfers',
  };
  var OUTCOME_LABEL = {
    released: 'Released',
    nothing_due: 'Nothing due',
    skipped: 'Skipped',
    failed: 'Failed',
  };

  // A released run that left out at least one failed release group:
  // its outcome badge's label, in the risk tokens the way
  // "Failed"'s.
  var PARTLY_RELEASED_LABEL = 'Partly released';

  var EM_DASH = '\u2014';

  // The grants' limits and the runs' values: dollars and cents
  // (5000 -> "$5,000.00", 1563.5 -> "$1,563.50").
  var DOLLAR_CENTS_FORMATTER = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  var state = {
    // The Standing grants section's own module state: it survives a
    // re-render (a chip click, a row toggle, a new releases answer)
    // and clears on sign-out.
    grants: {
      grants: null, // the newest successful grants answer (an array)
      runs: null, // the newest successful runs answer (an array)
      settings: null, // the newest successful settings answer (an array)
      pending: 0, // reads of the newest click still out the door (3 on a click)
      error: null, // the newest click's failed reads: { grantsFailed,
      // runsFailed, grantsText, runsText } — each read's line, both
      // starting null and kept once that read has failed
      form: {
        process: 'order_plan_release',
        perOrder: '', // the limit-per-order input, as typed
        perDay: '', // the limit-per-day input, as typed
        dataAge: '', // the data-age input, as typed
        error: null, // the create/revoke message line's text
        creating: false, // a create POST is out
        revokingId: null, // the grant id armed at "Confirm revoke"
        revoking: false, // a revoke POST is out
        revokeError: null, // the failed revoke: { id, message }
      },
    },
  };

  // The grants section's own sequence guard: a later click — or a
  // sign-out — invalidates its three reads still out the door.
  var grantsSeq = 0;

  // The form's own generation guard: a sign-out invalidates a create
  // or revoke answer still out the door.
  var formGen = 0;

  /* ------------------------------ helpers ------------------------------ */

  var esc = window.Shared.esc;

  var isNumber = window.Shared.isFiniteNumber;

  var nonEmptyString = window.Shared.nonEmptyString;

  // The host's render, isAdmin and datePart, bound by attach
  // before the panel is called: the moved code calls the names it
  // did in the view.
  var render = null;
  var isAdmin = null;
  var datePart = null;

  /* ------------------------------ the section ------------------------- */

  // The section's on-demand fetch: one click sends exactly three
  // reads — the grants, the runs (limit 20) and the settings —
  // through the shared HTTP layer, each under the section's
  // sequence guard. A grants or runs failure (including a
  // malformed answer) marks that read failed and keeps its own line
  // for the section's error line; the other answers that did land
  // still render. A settings failure only leaves out the switch
  // line. The newest successful answer of each read stays put in
  // module state, so a later failed refresh never erases what the
  // screen already shows.
  function loadGrants() {
    grantsSeq += 1;
    var mySeq = grantsSeq;
    var g = state.grants;
    g.pending = 3;
    g.error = null;
    render();
    global.Api.get(GRANTS_PATH).then(
      function (payload) {
        if (mySeq !== grantsSeq) {
          return; // a newer click or a sign-out owns the section now
        }
        g.pending -= 1;
        if (Array.isArray(payload)) {
          g.grants = payload;
        } else {
          g.error = grantsErrorWith(g.error, {
            grantsFailed: true,
            grantsText: global.Shared.loadErrorText(GRANTS_LOAD_WHAT, null),
          });
        }
        render();
      },
      function (error) {
        if (mySeq !== grantsSeq) {
          return;
        }
        g.pending -= 1;
        g.error = grantsErrorWith(g.error, {
          grantsFailed: true,
          grantsText: global.Shared.loadErrorText(GRANTS_LOAD_WHAT, error),
        });
        render();
      }
    );
    global.Api.get(GRANTS_RUNS_PATH).then(
      function (payload) {
        if (mySeq !== grantsSeq) {
          return;
        }
        g.pending -= 1;
        if (Array.isArray(payload)) {
          g.runs = payload;
        } else {
          g.error = grantsErrorWith(g.error, {
            runsFailed: true,
            runsText: global.Shared.loadErrorText(GRANTS_LOAD_WHAT, null),
          });
        }
        render();
      },
      function (error) {
        if (mySeq !== grantsSeq) {
          return;
        }
        g.pending -= 1;
        g.error = grantsErrorWith(g.error, {
          runsFailed: true,
          runsText: global.Shared.loadErrorText(GRANTS_LOAD_WHAT, error),
        });
        render();
      }
    );
    global.Api.get(SETTINGS_PATH).then(
      function (payload) {
        if (mySeq !== grantsSeq) {
          return;
        }
        g.pending -= 1;
        g.settings = Array.isArray(payload) ? payload : null;
        render();
      },
      function () {
        if (mySeq !== grantsSeq) {
          return;
        }
        g.pending -= 1;
        // A failed settings read leaves out the switch line.
        g.settings = null;
        render();
      }
    );
  }

  // Merge one read's outcome into the click's error: the two failed
  // flags keep their OR, and each read's line — both start null — is
  // kept once that read has failed.
  function grantsErrorWith(current, patch) {
    var out = current || {
      grantsFailed: false,
      runsFailed: false,
      grantsText: null,
      runsText: null,
    };
    out.grantsFailed = out.grantsFailed || patch.grantsFailed;
    out.runsFailed = out.runsFailed || patch.runsFailed;
    out.grantsText = out.grantsText || patch.grantsText;
    out.runsText = out.runsText || patch.runsText;
    return out;
  }

  // The admin's create: one POST with the four fields as numbers,
  // disabled while it is out. A value the inputs cannot hold (an
  // empty field among them) sends no request and shows the 422
  // message; a 201 sends the three reads again; the 409/422/403
  // each read their own message, any other failure the generic one.
  function createGrant() {
    if (!isAdmin()) {
      return; // fail closed: the form renders for an admin only
    }
    var g = state.grants;
    var form = g.form;
    if (form.creating || form.revoking) {
      return; // a request is already out: one at a time
    }
    var perOrder = parseLimit(form.perOrder);
    var perDay = parseLimit(form.perDay);
    var dataAge = parseLimit(form.dataAge);
    if (perOrder === null || perDay === null || dataAge === null) {
      form.error = GRANT_CREATE_INVALID;
      render();
      return;
    }
    form.error = null;
    form.creating = true;
    render();
    var myGen = formGen;
    global.Api.request(GRANTS_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        process: form.process,
        max_document_value: perOrder,
        max_daily_value: perDay,
        max_data_age_hours: dataAge,
      }),
    }).then(
      function () {
        if (myGen !== formGen) {
          return; // a sign-out happened: this answer is past
        }
        form.creating = false;
        form.error = null;
        render();
        loadGrants(); // the three reads again
      },
      function (error) {
        if (myGen !== formGen) {
          return;
        }
        form.creating = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        if (status === 409) {
          form.error = GRANT_CREATE_CONFLICT;
        } else if (status === 422) {
          form.error = GRANT_CREATE_INVALID;
        } else if (status === 403) {
          form.error = GRANT_CREATE_FORBIDDEN;
        } else {
          form.error = GRANT_CREATE_FAILED;
        }
        render();
      }
    );
  }

  // The row's Revoke button arms itself: the first click turns it
  // into "Confirm revoke" and a "Cancel" button (which sends
  // nothing), the second click sends the revoke.
  function armRevoke(grantId) {
    if (!isAdmin()) {
      return;
    }
    var form = state.grants.form;
    if (form.revoking) {
      return; // a revoke is out: one at a time
    }
    form.revokingId = grantId;
    form.revokeError = null;
    render();
  }

  function cancelRevoke() {
    var form = state.grants.form;
    if (form.revoking) {
      return;
    }
    form.revokingId = null;
    render(); // no request
  }

  function confirmRevoke(grantId) {
    if (!isAdmin()) {
      return;
    }
    var form = state.grants.form;
    if (form.revoking || form.revokingId !== grantId) {
      return;
    }
    form.revoking = true;
    render();
    var myGen = formGen;
    global.Api.request(GRANTS_PATH + '/' + encodeURIComponent(String(grantId)) + '/revoke', {
      method: 'POST',
    }).then(
      function () {
        if (myGen !== formGen) {
          return;
        }
        form.revoking = false;
        form.revokingId = null;
        form.revokeError = null;
        render();
        loadGrants(); // a 200: the three reads again
      },
      function (error) {
        if (myGen !== formGen) {
          return;
        }
        form.revoking = false;
        var status = error && typeof error.status === 'number' ? error.status : 0;
        if (status === 409 || status === 404) {
          // Already revoked or never stored: nothing to fix locally —
          // the three reads again.
          form.revokingId = null;
          form.revokeError = null;
          render();
          loadGrants();
          return;
        }
        form.revokingId = null;
        form.revokeError = { id: grantId, message: GRANT_REVOKE_FAILED };
        render();
      }
    );
  }

  /* ------------------------------ rendering ---------------------------- */

  // The Standing grants section: visible to every signed-in user,
  // fetched on demand only. Its button reads "Show standing grants"
  // until one of the three reads has landed a 200, then "Refresh
  // standing grants" — a failure before the first answer leaves it
  // "Show standing grants".
  function grantsHtml() {
    var g = state.grants;
    var landed = g.grants !== null || g.runs !== null || g.settings !== null;
    var html =
      '<section class="rl-grants" data-testid="releases-grants" aria-label="Standing grants">' +
      '<div class="rl-grants-bar">' +
      '<h2 class="rl-grants-title">Standing grants</h2>' +
      '<button type="button" class="btn btn-secondary rl-grants-show" ' +
      'data-testid="releases-grants-show"' +
      (g.pending > 0 ? ' disabled' : '') +
      '>' +
      esc(landed ? GRANTS_REFRESH_LABEL : GRANTS_SHOW_LABEL) +
      '</button>' +
      '</div>' +
      switchHtml();
    if (g.error && (g.error.grantsFailed || g.error.runsFailed)) {
      // The failed read's own line: the grants read's when it
      // failed, else the runs read's; the Retry after it sends the
      // reads again, disabled while they are out.
      var errorText = g.error.grantsFailed ? g.error.grantsText : g.error.runsText;
      html +=
        '<p class="rl-grants-error" role="alert" data-testid="releases-grants-error">' +
        esc(errorText) +
        '</p>' +
        '<button type="button" class="btn btn-secondary rl-grants-retry" ' +
        'data-testid="releases-grants-retry"' +
        (g.pending > 0 ? ' disabled' : '') +
        '>Retry</button>';
    }
    html += grantsTableHtml();
    if (isAdmin() && g.grants !== null) {
      // The admin's form: below the grants table (or its empty
      // note), absent for a non-admin and before a grants answer.
      html += grantFormHtml();
    }
    html += runsTableHtml();
    return html + '</section>';
  }

  // The switch line, from the settings answer's
  // erp.standing_grants_enabled entry: on / off, absent when the
  // entry is missing or the read has not landed (or failed).
  function switchHtml() {
    var list = Array.isArray(state.grants.settings) ? state.grants.settings : [];
    var entry = null;
    for (var i = 0; i < list.length; i++) {
      var candidate = list[i];
      if (candidate && candidate.key === GRANTS_ENABLED_KEY) {
        entry = candidate;
        break;
      }
    }
    if (entry === null) {
      return '';
    }
    if (entry.value === true) {
      return (
        '<p class="rl-grants-switch" data-testid="releases-grants-switch">' +
        esc(GRANTS_SWITCH_ON) +
        '</p>'
      );
    }
    if (entry.value === false) {
      return (
        '<p class="rl-grants-switch rl-grants-switch--off" data-testid="releases-grants-switch">' +
        esc(GRANTS_SWITCH_OFF) +
        '</p>'
      );
    }
    return '';
  }

  // The grants table: one row per grant, in the answer's order; an
  // empty answer reads the empty note. The admin's last column holds
  // each in-force row's Revoke control; a non-admin gets no column.
  function grantsTableHtml() {
    var g = state.grants;
    if (g.grants === null) {
      return '';
    }
    if (g.grants.length === 0) {
      return (
        '<p class="rl-grants-empty" data-testid="releases-grants-empty">' +
        esc(GRANTS_EMPTY_NOTE) +
        '</p>'
      );
    }
    var rows = [];
    for (var i = 0; i < g.grants.length; i++) {
      var grant = g.grants[i];
      if (!grant || typeof grant !== 'object') {
        continue; // a malformed row never breaks the table
      }
      rows.push(grantRowHtml(grant));
    }
    var revokeHead =
      isAdmin() ? '<th scope="col" class="rl-grant-revoke-head">Revoke</th>' : '';
    return (
      '<div class="rl-grants-region">' +
      '<table class="rl-grants-table" data-testid="releases-grants-table">' +
      '<thead><tr>' +
      '<th scope="col">Process</th>' +
      '<th scope="col" class="rl-grant-money">Per order</th>' +
      '<th scope="col" class="rl-grant-money">Per day</th>' +
      '<th scope="col" class="rl-grant-data-age">Data age</th>' +
      '<th scope="col">Created</th>' +
      '<th scope="col">State</th>' +
      revokeHead +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  function grantInForce(grant) {
    return typeof grant.in_force === 'boolean' ? grant.in_force : grant.revoked_at === null;
  }

  function grantRowHtml(grant) {
    var inForce = grantInForce(grant);
    var stateText;
    if (inForce) {
      stateText = 'In force';
    } else {
      var parts = ['Revoked'];
      var revokedDate = datePart(grant.revoked_at);
      if (revokedDate !== EM_DASH) {
        parts.push(revokedDate);
      }
      var revokedBy = nonEmptyString(grant.revoked_by);
      if (revokedBy !== null) {
        parts.push('by ' + revokedBy);
      }
      stateText = parts.join(' ');
    }
    return (
      '<tr class="rl-grant-row" data-row="grant ' + esc(grant.id) + '" data-grant-id="' + esc(grant.id) + '" data-testid="releases-grant">' +
      '<td class="rl-grant-process">' + esc(processLabel(grant.process)) + '</td>' +
      '<td class="rl-grant-money">' + esc(dollarsAndCents(grant.max_document_value)) + '</td>' +
      '<td class="rl-grant-money">' + esc(dollarsAndCents(grant.max_daily_value)) + '</td>' +
      '<td class="rl-grant-data-age">' + esc(dataAgeText(grant.max_data_age_hours)) + '</td>' +
      '<td class="rl-grant-created">' + grantCreatedHtml(grant.created_at, grant.created_by) + '</td>' +
      '<td class="rl-grant-state">' + esc(stateText) + '</td>' +
      grantRevokeCellHtml(grant, inForce) +
      '</tr>'
    );
  }

  // The Created cell: the date on its own line, then " by
  // <created_by>" on a second line (the secondary ink token). The
  // second line carries a leading space, so the cell's flat text
  // content stays "DATE by ACTOR".
  function grantCreatedHtml(createdAt, createdBy) {
    var date = datePart(createdAt);
    if (date === EM_DASH) {
      return esc(EM_DASH);
    }
    var html = '<span class="rl-grant-created-date">' + esc(date) + '</span>';
    var by = nonEmptyString(createdBy);
    if (by !== null) {
      html += '<span class="rl-grant-created-by"> by ' + esc(by) + '</span>';
    }
    return html;
  }

  // The admin's Revoke cell: "Revoke" on an in-force row; the first
  // click arms it ("Confirm revoke" plus a "Cancel" button); a failed
  // revoke shows its message beside the row. Revoked rows and
  // non-admins get no control — non-admins no column at all.
  function grantRevokeCellHtml(grant, inForce) {
    if (!isAdmin()) {
      return '';
    }
    var form = state.grants.form;
    var html = '<td class="rl-grant-revoke-cell">';
    if (inForce) {
      var armed = form.revokingId === grant.id;
      html +=
        '<button type="button" class="rl-grant-revoke' + (armed ? ' rl-grant-revoke--confirm' : '') + '" ' +
        'data-testid="releases-grant-revoke"' +
        (armed ? ' data-armed="yes"' : '') +
        (form.revoking ? ' disabled' : '') +
        '>' +
        esc(armed ? 'Confirm revoke' : 'Revoke') +
        '</button>';
      if (armed) {
        html +=
          '<button type="button" class="rl-grant-cancel" data-testid="releases-grant-cancel"' +
          (form.revoking ? ' disabled' : '') +
          '>Cancel</button>';
      }
      if (form.revokeError && form.revokeError.id === grant.id) {
        html +=
          '<span class="rl-grant-revoke-error" data-testid="releases-grant-revoke-error">' +
          esc(form.revokeError.message) +
          '</span>';
      }
    }
    return html + '</td>';
  }

  // The admin's create form, below the grants table: the process
  // select, the three number inputs (their values live in module
  // state, so a re-render keeps what the admin typed) and the
  // Create grant button. The message line renders only with a
  // message.
  function grantFormHtml() {
    var form = state.grants.form;
    var disabled = form.creating ? ' disabled' : '';
    return (
      '<form class="rl-grant-form" data-testid="releases-grant-form" novalidate>' +
      '<div class="rl-grant-form-controls">' +
      '<label class="rl-grant-form-label">Process</label>' +
      '<select class="rl-grant-process" data-testid="releases-grant-process" name="process"' + disabled + '>' +
      '<option value="order_plan_release"' + (form.process === 'order_plan_release' ? ' selected' : '') + '>Order plan</option>' +
      '<option value="transfer_release"' + (form.process === 'transfer_release' ? ' selected' : '') + '>Transfers</option>' +
      '</select>' +
      '<label class="rl-grant-form-label">Per order</label>' +
      '<input type="number" class="rl-grant-limit" data-testid="releases-grant-per-order" ' +
      'name="max_document_value" min="0" step="0.01" inputmode="decimal" ' +
      'value="' + esc(form.perOrder) + '"' + disabled + '>' +
      '<label class="rl-grant-form-label">Per day</label>' +
      '<input type="number" class="rl-grant-limit" data-testid="releases-grant-per-day" ' +
      'name="max_daily_value" min="0" step="0.01" inputmode="decimal" ' +
      'value="' + esc(form.perDay) + '"' + disabled + '>' +
      '<label class="rl-grant-form-label">Data age (hours)</label>' +
      '<input type="number" class="rl-grant-age" data-testid="releases-grant-data-age" ' +
      'name="max_data_age_hours" min="1" max="168" step="1" inputmode="numeric" ' +
      'value="' + esc(form.dataAge) + '"' + disabled + '>' +
      '<button type="submit" class="btn btn-primary rl-grant-create" data-testid="releases-grant-create"' +
      (form.creating ? ' disabled' : '') +
      '>Create grant</button>' +
      '</div>' +
      (form.error
        ? '<p class="rl-grant-form-error" role="alert" data-testid="releases-grant-form-error">' +
          esc(form.error) +
          '</p>'
        : '') +
      '</form>'
    );
  }

  // The runs table: one row per run, in the answer's order; an empty
  // answer reads the empty note.
  function runsTableHtml() {
    var g = state.grants;
    if (g.runs === null) {
      return '';
    }
    if (g.runs.length === 0) {
      return (
        '<p class="rl-grant-runs-empty" data-testid="releases-grant-runs-empty">' +
        esc(RUNS_EMPTY_NOTE) +
        '</p>'
      );
    }
    var rows = [];
    for (var i = 0; i < g.runs.length; i++) {
      var run = g.runs[i];
      if (!run || typeof run !== 'object') {
        continue;
      }
      rows.push(runRowHtml(run));
    }
    return (
      '<div class="rl-grants-region">' +
      '<table class="rl-grants-runs-table" data-testid="releases-grant-runs">' +
      '<thead><tr>' +
      '<th scope="col">Started</th>' +
      '<th scope="col">Process</th>' +
      '<th scope="col">Outcome</th>' +
      '<th scope="col" class="rl-grant-sent">Sent</th>' +
      '<th scope="col" class="rl-grant-money">Held back</th>' +
      '<th scope="col">Reason</th>' +
      '</tr></thead>' +
      '<tbody>' + rows.join('') + '</tbody>' +
      '</table>' +
      '</div>'
    );
  }

  function runRowHtml(run) {
    return (
      '<tr class="rl-grant-run-row" data-testid="releases-grant-run">' +
      '<td class="rl-grant-started">' + esc(utcStamp(run.started_at)) + '</td>' +
      '<td class="rl-grant-process">' + esc(processLabel(run.process)) + '</td>' +
      '<td>' + outcomeBadgeHtml(run) + '</td>' +
      '<td class="rl-grant-sent">' + esc(sentText(run)) + '</td>' +
      '<td class="rl-grant-money">' + esc(heldBackText(run.left_out)) + '</td>' +
      '<td class="rl-grant-reason">' + esc(runReasonText(run)) + '</td>' +
      '</tr>'
    );
  }

  // The runs' Outcome badge: "Failed" and "Partly released" — a
  // released run that left out at least one failed release group —
  // in the risk tokens, the rest neutral; an unknown outcome reads
  // itself.
  function outcomeBadgeHtml(run) {
    var key = typeof run.outcome === 'string' ? run.outcome : '';
    var partlyReleased =
      key === 'released' && leftOutCounts(run.left_out).failed > 0;
    var label = partlyReleased
      ? PARTLY_RELEASED_LABEL
      : Object.prototype.hasOwnProperty.call(OUTCOME_LABEL, key)
        ? OUTCOME_LABEL[key]
        : key !== '' ? key : EM_DASH;
    var cls =
      key === 'failed' || partlyReleased
        ? 'rl-grant-outcome rl-grant-outcome--failed'
        : 'rl-grant-outcome rl-grant-outcome--neutral';
    return (
      '<span class="' + cls + '" data-testid="releases-grant-run-outcome">' +
      esc(label) +
      '</span>'
    );
  }

  function pad2(value) {
    return (value < 10 ? '0' : '') + value;
  }

  // A timestamp in UTC as "YYYY-MM-DD HH:MM" (the runs' Started
  // column), else an em dash: the server's ISO string carries its
  // UTC offset, and the display is the UTC instant, never the local
  // one.
  function utcStamp(value) {
    if (typeof value !== 'string' || value === '') {
      return EM_DASH;
    }
    var date = new Date(value);
    if (isNaN(date.getTime())) {
      return EM_DASH;
    }
    return (
      date.getUTCFullYear() +
      '-' +
      pad2(date.getUTCMonth() + 1) +
      '-' +
      pad2(date.getUTCDate()) +
      ' ' +
      pad2(date.getUTCHours()) +
      ':' +
      pad2(date.getUTCMinutes())
    );
  }

  // Dollars and cents (2500 -> "$2,500.00"), parsed from the number
  // or the decimal string; an em dash when there is no figure.
  function dollarsAndCents(value) {
    if (value === null || value === undefined || value === '') {
      return EM_DASH;
    }
    var n = typeof value === 'string' ? Number(value) : value;
    if (!isNumber(n)) {
      return EM_DASH;
    }
    return DOLLAR_CENTS_FORMATTER.format(n);
  }

  // The grant's data age: "<hours> h" (26 -> "26 h"), else an em
  // dash.
  function dataAgeText(value) {
    var n = typeof value === 'string' ? (value === '' ? NaN : Number(value)) : value;
    if (!isNumber(n)) {
      return EM_DASH;
    }
    return String(Math.round(n)) + ' h';
  }

  // The process label: "Order plan" / "Transfers"; an unknown name
  // reads itself as text, an em dash without one.
  function processLabel(processName) {
    var key = typeof processName === 'string' ? processName : '';
    if (Object.prototype.hasOwnProperty.call(PROCESS_LABEL, key)) {
      return PROCESS_LABEL[key];
    }
    return key !== '' ? key : EM_DASH;
  }

  // The runs' Sent column: "<documents> order(s), <value in dollars
  // and cents>" — a failed run's "Tried <documents> order(s),
  // <value>", what it tried to send, none or only some of it having
  // reached the ERP — or an em dash when documents is 0.
  function sentText(run) {
    var raw = run.documents;
    var docs = typeof raw === 'string' ? (raw === '' ? NaN : Number(raw)) : raw;
    if (!isNumber(docs) || docs === 0) {
      return EM_DASH;
    }
    var prefix = run.outcome === 'failed' ? 'Tried ' : '';
    return (
      prefix +
      String(Math.round(docs)) +
      ' order(s), ' +
      dollarsAndCents(run.value)
    );
  }

  // A run's left_out entries counted the way the exceptions inbox
  // counts them: an entry that is an object whose reason is the
  // string "release_error" is a failed release group; every other
  // entry is a held-back one.
  function leftOutCounts(leftOut) {
    var list = Array.isArray(leftOut) ? leftOut : [];
    var failed = 0;
    for (var i = 0; i < list.length; i++) {
      var entry = list[i];
      if (entry && typeof entry === 'object' && entry.reason === 'release_error') {
        failed += 1;
      }
    }
    return { failed: failed, held: list.length - failed };
  }

  // The runs' Held back column: the number of left_out entries that
  // are not failed release groups, or an em dash when there are
  // none.
  function heldBackText(leftOut) {
    var held = leftOutCounts(leftOut).held;
    return held === 0 ? EM_DASH : String(held);
  }

  // The runs' Reason column: the run's own reason; without one,
  // "<n> order(s) failed to release" with at least one failed
  // release group in the run's left_out, else an em dash.
  function runReasonText(run) {
    var own = nonEmptyString(run.reason);
    if (own) {
      return own;
    }
    var failed = leftOutCounts(run.left_out).failed;
    return failed > 0 ? failed + ' order(s) failed to release' : EM_DASH;
  }

  // The form's number inputs as typed: a finite number, else null —
  // null is a value the input cannot hold (an empty field among
  // them).
  function parseLimit(value) {
    var text = typeof value === 'string' ? value : '';
    text = text.replace(/\s/g, '');
    if (text === '') {
      return null;
    }
    var n = Number(text);
    return isNumber(n) ? n : null;
  }

  /* ------------------------------ events ------------------------------- */

  // The section's own clicks on the host's root element: the
  // section's button, the error line's Retry, the row's Revoke and
  // the armed row's Cancel — the view's branches, unchanged, after
  // the guard on the event's target.
  function onRootClick(event) {
    if (!event.target || typeof event.target.closest !== 'function') {
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-grants-show"]') : null) {
      loadGrants();
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-grants-retry"]') : null) {
      // The error line's Retry: the three reads again.
      loadGrants();
      return;
    }
    var revokeButton = event.target.closest ? event.target.closest('[data-testid="releases-grant-revoke"]') : null;
    if (revokeButton) {
      var revokeRow = event.target.closest ? revokeButton.closest('tr[data-grant-id]') : null;
      if (revokeRow) {
        var grantId = parseInt(revokeRow.getAttribute('data-grant-id'), 10);
        if (isFinite(grantId) && grantId > 0) {
          if (state.grants.form.revokingId === grantId) {
            confirmRevoke(grantId);
          } else {
            armRevoke(grantId);
          }
        }
      }
      return;
    }
    if (event.target.closest ? event.target.closest('[data-testid="releases-grant-cancel"]') : null) {
      cancelRevoke();
      return;
    }
  }

  // The create form's submit: one POST when the inputs hold values,
  // the 422 message (and no request) when they do not.
  function onRootSubmit(event) {
    var formEl = event.target;
    if (formEl && formEl.getAttribute && formEl.getAttribute('data-testid') === 'releases-grant-form') {
      event.preventDefault();
      createGrant();
    }
  }

  // The form's inputs, kept in module state as typed: a re-render
  // (a refresh landing, a revoke arming) restores what the admin
  // typed. No re-render here — the caret must not move.
  function onRootInput(event) {
    var target = event.target;
    if (!target || !target.getAttribute) {
      return;
    }
    var form = state.grants.form;
    var testid = target.getAttribute('data-testid');
    if (testid === 'releases-grant-process') {
      form.process = target.value === 'transfer_release' ? 'transfer_release' : 'order_plan_release';
    } else if (testid === 'releases-grant-per-order') {
      form.perOrder = target.value;
    } else if (testid === 'releases-grant-per-day') {
      form.perDay = target.value;
    } else if (testid === 'releases-grant-data-age') {
      form.dataAge = target.value;
    }
  }

  /* ------------------------------ panel API ---------------------------- */

  // Bind the host's render, isAdmin and datePart to module
  // variables of the same names — the moved code calls the names
  // it did in the view — and add the module's own click, submit
  // and input listeners to the host's root element.
  function attach(host) {
    render = host.render;
    isAdmin = host.isAdmin;
    datePart = host.datePart;
    host.rootEl.addEventListener('click', onRootClick);
    host.rootEl.addEventListener('submit', onRootSubmit);
    host.rootEl.addEventListener('input', onRootInput);
  }

  // The section's part of the view's reset: the sequence and the
  // generation move on by one, and the state field goes back to
  // its first-load value. It does not render.
  function reset() {
    grantsSeq += 1;
    formGen += 1;
    state.grants = {
      grants: null,
      runs: null,
      settings: null,
      pending: 0,
      error: null,
      form: {
        process: 'order_plan_release',
        perOrder: '',
        perDay: '',
        dataAge: '',
        error: null,
        creating: false,
        revokingId: null,
        revoking: false,
        revokeError: null,
      },
    };
  }

  // The view looks the panel up on window.ReleasesPanels under its
  // name, "grants"; a panel already registered there is kept.
  global.ReleasesPanels = global.ReleasesPanels || {};
  if (!global.ReleasesPanels.grants) {
    global.ReleasesPanels.grants = {
      attach: attach,
      render: grantsHtml,
      reset: reset,
    };
  }
})(window);
