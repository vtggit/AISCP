// AIERP planner screen — the Overview view's list-card blocks
// (#/overview, app/js/overview.js): the Reorder points card's
// "acceptance" and "pushes" blocks, the Stockout risk card's
// "proposed remedy" block and the Excess and dead stock card's
// "proposed action" block, the reads the three list cards go out
// beside their summary and list reads. A block is a module of its
// own: it registers itself on window.OverviewBlocks under its
// name, as an object with a string kind — the kind of the card
// the block stands in — a string path, the block's read, and the
// functions attach(host), which binds the host's countLabel to a
// module variable of the same name; usable, which answers whether
// the block's answer stands; and element, which builds the block's
// element from its answer. The view lists its blocks by name —
// BLOCK_NAMES — in the order the blocks stand in within one card,
// and holds the attached blocks in blocksByKind by their card's
// kind; at boot it calls attachBlocks(), where it looks up each
// name on window.OverviewBlocks and attaches each registered block
// with one host object — the view's countLabel. For a list card,
// the view's loadRegion sends the card's blocks' reads beside the
// summary and the list, each with its own catch that answers
// null, and its renderCard stands each block whose usable holds
// its answer, in BLOCK_NAMES order, directly after the figures
// row and directly before the card's Open button; a failed read —
// any status, a network error — or an unusable body leaves the
// block out, and the card renders exactly as before: no error
// text, no Retry, no new [role="alert"].
//
// The view's header, where it named the reads, quoted:
//
//   * GET /api/drift/decisions/acceptance, the Reorder points
//     card's "acceptance" block, the card's own read beside its
//     summary and list reads; a failed read — any status, a network
//     error, or a body that is not an object whose accepted and
//     dismissed hold the finite number count and whose rate is a
//     finite number or null — leaves the block out, the card renders
//     exactly as before;
//   * GET /api/parameter-writeback/record, the Reorder points
//     card's "pushes" block, the card's own read beside its summary,
//     list and acceptance reads, with its own catch that answers
//     null, exactly like the card's acceptance read; a failed read —
//     any status, a network error — or a body that is not an object
//     whose reorder_points is an object holding the whole numbers
//     pushed, read and unchanged, each at least 0, unchanged no
//     greater than read and read no greater than pushed, leaves the
//     block out, and the card renders exactly as before: no error
//     text, no Retry, no new [role="alert"]; a usable answer whose
//     pushed is 0 also leaves the block out; the buffers kind is not
//     read on this card;
//   * GET /api/stockout/proposals, the Stockout risk card's
//     "proposed remedy" block, the card's own read beside its
//     summary and list reads; a failed read — any status, a network
//     error, or a body that is not an object whose total holds the
//     finite numbers proposed and chosen and whose without_proposal
//     is a finite number — leaves the block out, the card renders
//     exactly as before;
//   * GET /api/excess/proposals, the Excess and dead stock card's
//     "proposed action" block, the card's own read beside its
//     summary and list reads; a failed read — any status, a network
//     error, or a body that is not an object whose total holds the
//     finite numbers proposed and chosen and whose without_proposal
//     is a finite number — leaves the block out, the card renders
//     exactly as before;
(function (global) {
  'use strict';

  var STOCKOUT_PROPOSALS_PATH = '/api/stockout/proposals';
  var EXCESS_PROPOSALS_PATH = '/api/excess/proposals';
  var DRIFT_ACCEPTANCE_PATH = '/api/drift/decisions/acceptance';
  var WRITEBACK_RECORD_PATH = '/api/parameter-writeback/record';

  // The view's countLabel, bound by attach to the name the blocks'
  // code reads.
  var countLabel;

  var isMoney = window.Shared.isFiniteNumber;

  /* ------------------------ stockout proposals ------------------------ */

  // The Stockout risk card's "proposed remedy" measurement. The
  // answer is usable only when it is an object whose total holds the
  // finite numbers proposed and chosen and whose without_proposal is
  // a finite number; anything else — the failed read's null, any
  // status, a network error, a body of another shape — leaves the
  // block out.
  function proposalsAnswerValid(answer) {
    if (!answer || typeof answer !== 'object') {
      return false;
    }
    var total = answer.total;
    if (!total || typeof total !== 'object') {
      return false;
    }
    return (
      isMoney(total.proposed) &&
      isMoney(total.chosen) &&
      isMoney(answer.without_proposal)
    );
  }

  // The per-kind lines, in the fixed order and with the fixed labels
  // the Work queue and the decision log use: Expedite, Transfer,
  // Raise order.
  var PROPOSAL_KINDS = [
    { key: 'expedite', label: 'Expedite' },
    { key: 'transfer', label: 'Transfer' },
    { key: 'raise_order', label: 'Raise order' },
  ];

  // The block's lines, built node by node with textContent — no API
  // value goes through innerHTML — in order: the measurement line
  // ("No proposed remedies measured yet." while total.proposed is
  // 0), the per-kind line only while total.proposed is above 0 (each
  // kind whose proposed is a number above 0, "<label> <chosen> of
  // <proposed>", joined by " \u00b7 "; the line is left out when no
  // kind is left) and the note only while without_proposal is above
  // 0. Every number goes through countLabel, whole with thousands
  // separators, and the words stay the same for a count of 1, like
  // the value tiles' "accepted decisions" note.
  function proposalsBlock(answer) {
    var total = answer.total;

    var block = document.createElement('div');
    block.className = 'ov-proposals';
    block.setAttribute('data-testid', 'ov-stockout-proposals');

    var line = document.createElement('p');
    line.className = 'ov-proposals-line';
    line.setAttribute('data-testid', 'ov-stockout-proposals-line');
    if (total.proposed > 0) {
      var pct = Math.round((100 * total.chosen) / total.proposed);
      line.textContent =
        'Proposed remedy taken in ' +
        countLabel(total.chosen) +
        ' of ' +
        countLabel(total.proposed) +
        ' accepted decisions (' +
        countLabel(pct) +
        '%)';
    } else {
      line.textContent = 'No proposed remedies measured yet.';
    }
    block.appendChild(line);

    if (total.proposed > 0) {
      var parts = [];
      PROPOSAL_KINDS.forEach(function (kindMeta) {
        var kind = answer[kindMeta.key];
        if (
          !kind ||
          typeof kind !== 'object' ||
          !isMoney(kind.proposed) ||
          kind.proposed <= 0
        ) {
          return;
        }
        parts.push(
          kindMeta.label +
            ' ' +
            countLabel(kind.chosen) +
            ' of ' +
            countLabel(kind.proposed)
        );
      });
      if (parts.length) {
        var kinds = document.createElement('p');
        kinds.className = 'ov-proposals-kinds';
        kinds.setAttribute('data-testid', 'ov-stockout-proposals-kinds');
        kinds.textContent = parts.join(' \u00b7 ');
        block.appendChild(kinds);
      }
    }

    if (answer.without_proposal > 0) {
      var note = document.createElement('p');
      note.className = 'ov-proposals-note';
      note.setAttribute('data-testid', 'ov-stockout-proposals-note');
      note.textContent =
        countLabel(answer.without_proposal) +
        ' accepted before proposals were kept';
      block.appendChild(note);
    }

    return block;
  }

  /* ------------------------ excess proposals ------------------------ */

  // The Excess and dead stock card's "proposed action" measurement.
  // The answer is usable under the same rule as the Stockout risk
  // card's read (proposalsAnswerValid): an object whose total holds
  // the finite numbers proposed and chosen and whose without_proposal
  // is a finite number; anything else — the failed read's null, any
  // status, a network error, a body of another shape — leaves the
  // block out.
  // The per-kind lines, in the fixed order and with the fixed labels
  // the Work queue's excess action buttons use: Stop replenishing,
  // Reduce, Dispose.
  var EXCESS_PROPOSAL_KINDS = [
    { key: 'stop_replenishing', label: 'Stop replenishing' },
    { key: 'reduce', label: 'Reduce' },
    { key: 'dispose', label: 'Dispose' },
  ];

  // The block's lines, built node by node with textContent — no API
  // value goes through innerHTML — in order: the measurement line
  // ("No proposed actions measured yet." while total.proposed is
  // 0), the per-kind line only while total.proposed is above 0 (each
  // kind whose proposed is a number above 0, "<label> <chosen> of
  // <proposed>", joined by " · "; the line is left out when no
  // kind is left) and the note only while without_proposal is above
  // 0. Every number goes through countLabel, whole with thousands
  // separators, and the words stay the same for a count of 1, like
  // the value tiles' "accepted decisions" note. The block reuses the
  // Stockout risk block's classes, so the styles come from the same
  // rules.
  function excessProposalsBlock(answer) {
    var total = answer.total;

    var block = document.createElement('div');
    block.className = 'ov-proposals';
    block.setAttribute('data-testid', 'ov-excess-proposals');

    var line = document.createElement('p');
    line.className = 'ov-proposals-line';
    line.setAttribute('data-testid', 'ov-excess-proposals-line');
    if (total.proposed > 0) {
      var pct = Math.round((100 * total.chosen) / total.proposed);
      line.textContent =
        'Proposed action taken in ' +
        countLabel(total.chosen) +
        ' of ' +
        countLabel(total.proposed) +
        ' accepted decisions (' +
        countLabel(pct) +
        '%)';
    } else {
      line.textContent = 'No proposed actions measured yet.';
    }
    block.appendChild(line);

    if (total.proposed > 0) {
      var parts = [];
      EXCESS_PROPOSAL_KINDS.forEach(function (kindMeta) {
        var kind = answer[kindMeta.key];
        if (
          !kind ||
          typeof kind !== 'object' ||
          !isMoney(kind.proposed) ||
          kind.proposed <= 0
        ) {
          return;
        }
        parts.push(
          kindMeta.label +
            ' ' +
            countLabel(kind.chosen) +
            ' of ' +
            countLabel(kind.proposed)
        );
      });
      if (parts.length) {
        var kinds = document.createElement('p');
        kinds.className = 'ov-proposals-kinds';
        kinds.setAttribute('data-testid', 'ov-excess-proposals-kinds');
        kinds.textContent = parts.join(' \u00b7 ');
        block.appendChild(kinds);
      }
    }

    if (answer.without_proposal > 0) {
      var note = document.createElement('p');
      note.className = 'ov-proposals-note';
      note.setAttribute('data-testid', 'ov-excess-proposals-note');
      note.textContent =
        countLabel(answer.without_proposal) +
        ' accepted before proposals were kept';
      block.appendChild(note);
    }

    return block;
  }

  /* ------------------------ drift acceptance ------------------------ */

  // The Reorder points card's "acceptance" measurement. The answer
  // is usable only when it is an object whose accepted and dismissed
  // are objects holding the finite number count and whose rate is a
  // finite number or null; anything else — the failed read's null,
  // any status, a network error, a body of another shape — leaves
  // the block out.
  function driftAcceptanceValid(answer) {
    if (!answer || typeof answer !== 'object') {
      return false;
    }
    var accepted = answer.accepted;
    var dismissed = answer.dismissed;
    if (!accepted || typeof accepted !== 'object' || !isMoney(accepted.count)) {
      return false;
    }
    if (!dismissed || typeof dismissed !== 'object' || !isMoney(dismissed.count)) {
      return false;
    }
    return answer.rate === null || isMoney(answer.rate);
  }

  // The block's lines, built node by node with textContent — no API
  // value goes through innerHTML — in order: the measurement line
  // ("No reorder-point decisions measured yet." while decided is 0,
  // otherwise "Recommendation accepted in <accepted> of <decided>
  // decided rows (<pct>%)" with pct = round(100 * accepted /
  // decided), and ", <mpct>% of the money at stake" with mpct =
  // round(100 * money_rate) while money_rate is a finite number) and
  // the direction line only while decided is above 0 ("Raises <a> of
  // <n>" for the raise bucket, "Cuts <a> of <n>" for the lower
  // bucket, each part only while its bucket is an object holding the
  // finite numbers accepted and dismissed and n = accepted +
  // dismissed is above 0, joined by " · "; the line is left out
  // when neither part is left). Every number goes through countLabel,
  // whole with thousands separators. The block reuses the other
  // cards' blocks' ov-proposals classes, so the styles come from the
  // same rules.
  function driftAcceptanceBlock(answer) {
    var accepted = answer.accepted.count;
    var dismissed = answer.dismissed.count;
    var decided = accepted + dismissed;

    var block = document.createElement('div');
    block.className = 'ov-proposals';
    block.setAttribute('data-testid', 'ov-drift-acceptance');

    var line = document.createElement('p');
    line.className = 'ov-proposals-line';
    line.setAttribute('data-testid', 'ov-drift-acceptance-line');
    if (decided > 0) {
      var pct = Math.round((100 * accepted) / decided);
      var text =
        'Recommendation accepted in ' +
        countLabel(accepted) +
        ' of ' +
        countLabel(decided) +
        ' decided rows (' +
        countLabel(pct) +
        '%)';
      if (isMoney(answer.money_rate)) {
        text +=
          ', ' +
          countLabel(Math.round(100 * answer.money_rate)) +
          '% of the money at stake';
      }
      line.textContent = text;
    } else {
      line.textContent = 'No reorder-point decisions measured yet.';
    }
    block.appendChild(line);

    if (decided > 0) {
      var parts = [];
      [
        { key: 'raise', label: 'Raises' },
        { key: 'lower', label: 'Cuts' },
      ].forEach(function (bucketMeta) {
        var bucket = answer[bucketMeta.key];
        if (
          !bucket ||
          typeof bucket !== 'object' ||
          !isMoney(bucket.accepted) ||
          !isMoney(bucket.dismissed)
        ) {
          return;
        }
        var total = bucket.accepted + bucket.dismissed;
        if (total <= 0) {
          return;
        }
        parts.push(
          bucketMeta.label +
            ' ' +
            countLabel(bucket.accepted) +
            ' of ' +
            countLabel(total)
        );
      });
      if (parts.length) {
        var direction = document.createElement('p');
        direction.className = 'ov-proposals-kinds';
        direction.setAttribute('data-testid', 'ov-drift-acceptance-direction');
        direction.textContent = parts.join(' \u00b7 ');
        block.appendChild(direction);
      }
    }

    return block;
  }

  /* ------------------------ drift pushes ------------------------ */

  // One of the record's counts: a whole number of at least 0, the
  // Push to ERP screen's check.
  function driftPushesCountOk(value) {
    return isMoney(value) && value >= 0 && Math.floor(value) === value;
  }

  // The Reorder points card's "pushes" measurement: the Push to ERP
  // screen's writeback record (GET /api/parameter-writeback/record)
  // narrowed to the reorder-point kind — the buffers kind is not
  // read on this card. The answer is usable only when it is an
  // object whose reorder_points is an object holding the whole
  // numbers pushed, read and unchanged, each at least 0, unchanged
  // no greater than read and read no greater than pushed; anything
  // else — the failed read's null, any status, a network error, a
  // body of another shape — leaves the block out.
  function driftPushesValid(answer) {
    if (!answer || typeof answer !== 'object' || Array.isArray(answer)) {
      return false;
    }
    var kind = answer.reorder_points;
    if (!kind || typeof kind !== 'object' || Array.isArray(kind)) {
      return false;
    }
    return (
      driftPushesCountOk(kind.pushed) &&
      driftPushesCountOk(kind.read) &&
      driftPushesCountOk(kind.unchanged) &&
      kind.unchanged <= kind.read &&
      kind.read <= kind.pushed
    );
  }

  // The block's line, built node by node with textContent — no API
  // value goes through innerHTML: with read above 0, "Reorder points
  // still as pushed in the ERP: <unchanged> of <read> read back
  // (<pct>%)" with pct = Math.round(100 * unchanged / read) worked
  // out from the counts, and with read 0, "Reorder points pushed:
  // <pushed>; none read back by a sync yet" — the Push to ERP
  // screen's wording, so the Overview and that screen say the same
  // thing. Every number goes through countLabel, whole with
  // thousands separators. The block reuses the other cards' blocks'
  // ov-proposals classes, so the styles come from the same rules.
  function driftPushesBlock(answer) {
    var kind = answer.reorder_points;

    var block = document.createElement('div');
    block.className = 'ov-proposals';
    block.setAttribute('data-testid', 'ov-drift-pushes');

    var line = document.createElement('p');
    line.className = 'ov-proposals-line';
    line.setAttribute('data-testid', 'ov-drift-pushes-line');
    if (kind.read > 0) {
      var pct = Math.round((100 * kind.unchanged) / kind.read);
      line.textContent =
        'Reorder points still as pushed in the ERP: ' +
        countLabel(kind.unchanged) +
        ' of ' +
        countLabel(kind.read) +
        ' read back (' +
        countLabel(pct) +
        '%)';
    } else {
      line.textContent =
        'Reorder points pushed: ' +
        countLabel(kind.pushed) +
        '; none read back by a sync yet';
    }
    block.appendChild(line);

    return block;
  }

  // The Reorder points card's "pushes" block: the record's answer
  // is usable and its pushed is above 0 — the condition the view
  // applied to the block.
  function driftPushesShown(answer) {
    return driftPushesValid(answer) && answer.reorder_points.pushed > 0;
  }

  // The host the view's attachBlocks hands over: the view's
  // countLabel, bound to the name above.
  function attach(host) {
    countLabel = host.countLabel;
  }

  // The view looks the blocks up on window.OverviewBlocks under
  // their names; a block already registered there is kept.
  global.OverviewBlocks = global.OverviewBlocks || {};
  if (!global.OverviewBlocks.acceptance) {
    global.OverviewBlocks.acceptance = {
      kind: 'drift',
      path: DRIFT_ACCEPTANCE_PATH,
      attach: attach,
      usable: driftAcceptanceValid,
      element: driftAcceptanceBlock,
    };
  }
  if (!global.OverviewBlocks.pushes) {
    global.OverviewBlocks.pushes = {
      kind: 'drift',
      path: WRITEBACK_RECORD_PATH,
      attach: attach,
      usable: driftPushesShown,
      element: driftPushesBlock,
    };
  }
  if (!global.OverviewBlocks.remedy) {
    global.OverviewBlocks.remedy = {
      kind: 'stockout',
      path: STOCKOUT_PROPOSALS_PATH,
      attach: attach,
      usable: proposalsAnswerValid,
      element: proposalsBlock,
    };
  }
  if (!global.OverviewBlocks.action) {
    global.OverviewBlocks.action = {
      kind: 'excess',
      path: EXCESS_PROPOSALS_PATH,
      attach: attach,
      usable: proposalsAnswerValid,
      element: excessProposalsBlock,
    };
  }
})(window);
