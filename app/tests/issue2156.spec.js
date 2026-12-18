// Proving spec for AIERP issue #2156 — the Aggregate screen's
// (#/aggregate) projected-excess multiple: the multiple the excess
// flag and the legend's excess line use is the setting
// aggregate.projected_excess_multiple, read once per activation from
// GET /api/settings (before the saved-scenario read) and guarded by
// the read's own request sequence like the projection's. The value
// the screen takes is the entry's value when it is a finite number
// above zero — the default the setting registers (3) before any read
// has answered, on a failed read and on an entry whose value is a
// string, zero, below zero, null or a boolean, and on an answer with
// no entry for the key or that is an object, not an array; only the
// newest read's answer (or failure) counts, and a sign-out puts the
// multiple back to the default.
//
// The gate serves the static app with no backend, so every /api/*
// call is mocked with one page.route handler registered before
// bootAs: GET /api/aggregate/projection answers one site group, S1,
// with four months from 2026-12, each with demand 100 and none short
// (the as-is on-hand 150, 250, 400 and 600; the planned on-hand 600,
// 400, 250 and 150); GET /api/settings answers what the pass sets
// next — its entry for the key carries every field the route
// answers — and is counted, and the pass can hold the next one until
// it releases it; every other call answers 404 {"detail": "Not
// Found"}.
//
// The pass runs as an ADMIN signed in through bootAs from
// app/tests/session.js on #/aggregate at 1440x900, and it records
// every page error: an activation opens Exceptions and then Aggregate
// from the nav, and each reads the settings once more, which the test
// waits for; the excess months are the months, in grid order, whose
// cell is [data-testid="aggregate-excess"]. It checks the multiple 5
// (as-is 2027-03 alone, the legend's line with 5 and not the one
// with 3, planned 2026-12 alone, and back on the as-is view 2027-03
// again, its cell labelled "Projected excess: 600"); the read on each
// activation (2.5: as-is 2027-01 to 2027-03 with the line with 2.5,
// planned 2026-12 to 2027-02); a failed read (a 503: the default,
// not the last value — as-is 2027-02 and 2027-03 with the line with
// 3); each unusable value — "5", 0, -2, null and true, an answer
// with no entry for the key and an answer that is an object, not an
// array, each following an activation with 5, which shows 2027-03
// alone (the default again: as-is 2027-02 and 2027-03 with the line
// with 3); a held read that answers 6 after the newest read answered
// 2.5 (the flags and the legend stay at 2.5); and it ends as a
// NON-ADMIN (role 'user') with the session storage cleared and the
// page gone to about:blank: bootAs signs that user in on #/aggregate
// with the setting at 5, the excess months are 2027-03 alone with the
// line with 5, and the page raises no error.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2156 freeform"): the merge gate builds its junit nodeids
// from the Playwright test title, and a describe() block would join
// the titles with a "›" the contract nodeid does not carry, so the
// proof would read as "not collected".

const { test, expect } = require('@playwright/test');

const { bootAs } = require('./session');

// The freeform pass walks several states in one test; give slow CI
// runners room without weakening the assertions.
test.setTimeout(90000);

// The one site group the projection answers: four months from
// 2026-12, each with demand 100 and none short, the as-is on-hand
// 150, 250, 400 and 600 and the planned on-hand 600, 400, 250 and
// 150 — so the excess months depend on the multiple alone: 5, as-is
// 2027-03 and planned 2026-12; 2.5, as-is 2027-01 to 2027-03 and
// planned 2026-12 to 2027-02; the default 3, as-is 2027-02 and
// 2027-03.
const S1_GROUP = {
  group: { code: 'S1' },
  item_sites_without_unit_cost: 0,
  buckets: [
    {
      month: '2026-12',
      projected_demand_units: 100,
      projected_supply_units: 100,
      projected_on_hand_units: 150,
      projected_shortfall: false,
      projected_demand_value: 500,
      projected_supply_value: 500,
      planned_receipts_units: 450,
      planned_receipts_value: 2250,
      planned_on_hand_units: 600,
      planned_shortfall: false,
    },
    {
      month: '2027-01',
      projected_demand_units: 100,
      projected_supply_units: 100,
      projected_on_hand_units: 250,
      projected_shortfall: false,
      projected_demand_value: 500,
      projected_supply_value: 500,
      planned_receipts_units: 150,
      planned_receipts_value: 750,
      planned_on_hand_units: 400,
      planned_shortfall: false,
    },
    {
      month: '2027-02',
      projected_demand_units: 100,
      projected_supply_units: 100,
      projected_on_hand_units: 400,
      projected_shortfall: false,
      projected_demand_value: 500,
      projected_supply_value: 500,
      planned_receipts_units: -150,
      planned_receipts_value: -750,
      planned_on_hand_units: 250,
      planned_shortfall: false,
    },
    {
      month: '2027-03',
      projected_demand_units: 100,
      projected_supply_units: 100,
      projected_on_hand_units: 600,
      projected_shortfall: false,
      projected_demand_value: 500,
      projected_supply_value: 500,
      planned_receipts_units: -250,
      planned_receipts_value: -1250,
      planned_on_hand_units: 150,
      planned_shortfall: false,
    },
  ],
};

// One settings answer: the list the route answers, its entry for the
// key carrying every field the route answers, its value what the pass
// sets.
function settingsAnswerFor(value) {
  return {
    status: 200,
    json: [
      {
        key: 'aggregate.projected_excess_multiple',
        scope: 'system',
        type: 'number',
        allowed: null,
        min: 1,
        max: 24,
        default: 3,
        description:
          "How many times a month's projected demand the projected on-hand must reach before the Aggregate screen flags that month as projected excess.",
        value: value,
        source: 'system',
        editable: true,
        updated_by: null,
        updated_by_name: null,
        updated_at: null,
      },
    ],
  };
}

// The two answers with no usable value beyond the values above: an
// answer with no entry for the key, and an answer that is an object,
// not an array.
const SETTINGS_NO_ENTRY = { status: 200, json: [] };
const SETTINGS_NOT_ARRAY = { status: 200, json: {} };

test('issue2156 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.setViewportSize({ width: 1440, height: 900 });

  // The settings answer the pass sets, at first the multiple 5; the
  // handler counts every read. The next read can be held until the
  // pass releases it.
  let settingsAnswer = settingsAnswerFor(5);
  let settingsReads = 0;
  let holding = false;
  let heldRoute = null;
  const releaseHeldRead = (answer) => {
    if (heldRoute) {
      const route = heldRoute;
      heldRoute = null;
      route.fulfill(answer);
    }
  };

  // Every /api/* call through one handler, registered before bootAs:
  // the two auth routes bootAs adds answer the sign-in before it.
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET' && url.pathname === '/api/aggregate/projection') {
      return route.fulfill({ status: 200, json: [S1_GROUP] });
    }
    if (request.method() === 'GET' && url.pathname === '/api/settings') {
      settingsReads += 1;
      if (holding) {
        holding = false;
        heldRoute = route;
        return; // held until the pass releases it
      }
      return route.fulfill(settingsAnswer);
    }
    return route.fulfill({ status: 404, json: { detail: 'Not Found' } });
  });

  const grid = page.locator('[data-testid="aggregate-grid"]');
  const legend = page.locator('[data-testid="aggregate-legend"]');
  const planToggle = page.locator('[data-testid="aggregate-plan-toggle"]');

  // The excess months: the months, in grid order, whose cell is
  // [data-testid="aggregate-excess"].
  const excessMonths = () =>
    page.evaluate(() => {
      const gridEl = document.querySelector('[data-testid="aggregate-grid"]');
      if (!gridEl) {
        return [];
      }
      const months = Array.from(gridEl.querySelectorAll('thead th'))
        .slice(1)
        .map((th) => (th.textContent || '').trim());
      return Array.from(
        gridEl.querySelectorAll('[data-testid="aggregate-excess"]'),
      ).map((td) => months[td.cellIndex - 1]);
    });

  // The legend's excess line the multiple in force reads.
  const excessLine = (multiple) =>
    "Excess: on-hand at least " + multiple + "\u00d7 the month's demand";

  const assertLegend = async (multiple, notMultiple) => {
    await expect.poll(() => legend.innerText()).toContain(excessLine(multiple));
    const text = await legend.innerText();
    expect(text).not.toContain(excessLine(notMultiple));
  };

  // One activation of the view: open Exceptions and then Aggregate
  // from the nav, then wait for the activation's settings read — the
  // one it makes: the count is read before the clicks, so the poll
  // sees the read of this activation and no other.
  const activateAggregate = async () => {
    const before = settingsReads;
    await page.click('.nav-btn[data-view="exceptions"]');
    await page.click('.nav-btn[data-view="aggregate"]');
    await expect.poll(() => settingsReads).toBe(before + 1);
  };

  /* ------------------------- the setting at 5 ----------------------- */
  await bootAs(page, '/#/aggregate', 'admin');
  await expect(grid).toBeVisible();
  // The settings are read once.
  await expect.poll(() => settingsReads).toBe(1);
  // As is: 2027-03 alone, the legend's line with 5 and not the one
  // with 3.
  await expect.poll(excessMonths).toEqual(['2027-03']);
  await assertLegend(5, 3);
  // The planned view: 2026-12 alone.
  await planToggle.selectOption('planned');
  await expect.poll(excessMonths).toEqual(['2026-12']);
  // Back on the as-is view: 2027-03 again, its cell labelled
  // "Projected excess: 600".
  await planToggle.selectOption('as-is');
  await expect.poll(excessMonths).toEqual(['2027-03']);
  await expect(page.locator('[data-testid="aggregate-excess"]')).toHaveAttribute(
    'aria-label',
    'Projected excess: 600',
  );
  expect(settingsReads).toBe(1); // the toggles re-render, they do not re-read
  expect(pageErrors).toEqual([]);

  /* ------------------ read again on each activation ----------------- */
  settingsAnswer = settingsAnswerFor(2.5);
  await activateAggregate();
  // As is: 2027-01 to 2027-03, with the legend's line with 2.5.
  await expect.poll(excessMonths).toEqual(['2027-01', '2027-02', '2027-03']);
  await assertLegend(2.5, 5);
  // Planned: 2026-12 to 2027-02.
  await planToggle.selectOption('planned');
  await expect.poll(excessMonths).toEqual(['2026-12', '2027-01', '2027-02']);
  expect(pageErrors).toEqual([]);

  /* --------------------------- a failed read ------------------------ */
  settingsAnswer = { status: 503, json: { detail: 'settings unavailable' } };
  await planToggle.selectOption('as-is');
  await activateAggregate();
  // The default, not the last value: as-is 2027-02 and 2027-03, with
  // the line with 3.
  await expect.poll(excessMonths).toEqual(['2027-02', '2027-03']);
  await assertLegend(3, 2.5);
  expect(pageErrors).toEqual([]);

  /* ------------------------- no usable value ------------------------ */
  // Each unusable answer follows an activation with 5, which shows
  // 2027-03 alone; each then shows the default — as-is 2027-02 and
  // 2027-03, with the line with 3.
  const unusableAnswers = [
    settingsAnswerFor('5'), // a string
    settingsAnswerFor(0),
    settingsAnswerFor(-2),
    settingsAnswerFor(null),
    settingsAnswerFor(true),
    SETTINGS_NO_ENTRY,
    SETTINGS_NOT_ARRAY,
  ];
  for (const unusable of unusableAnswers) {
    settingsAnswer = settingsAnswerFor(5);
    await activateAggregate();
    await expect.poll(excessMonths).toEqual(['2027-03']);
    await assertLegend(5, 3);

    settingsAnswer = unusable;
    await activateAggregate();
    await expect.poll(excessMonths).toEqual(['2027-02', '2027-03']);
    await assertLegend(3, 5);
    expect(pageErrors).toEqual([]);
  }

  /* -------------------- only the newest read counts ----------------- */
  // One activation's read is held back; the next activation's answers
  // 2.5, whose flags show (as-is 2027-01 to 2027-03).
  settingsAnswer = settingsAnswerFor(6);
  holding = true;
  await activateAggregate(); // the read is out and held
  expect(heldRoute).not.toBeNull();
  settingsAnswer = settingsAnswerFor(2.5);
  await activateAggregate();
  await expect.poll(excessMonths).toEqual(['2027-01', '2027-02', '2027-03']);
  await assertLegend(2.5, 6);
  // Then the held read answers 6: it is no longer the newest read's,
  // so once it has, the flags and the legend stay at 2.5.
  releaseHeldRead(settingsAnswerFor(6));
  await page.waitForTimeout(200); // the held answer is delivered and dropped
  expect(await excessMonths()).toEqual(['2027-01', '2027-02', '2027-03']);
  await assertLegend(2.5, 6);
  expect(pageErrors).toEqual([]);

  /* --------------------------- not an admin ------------------------- */
  // With the setting at 5, the session storage is cleared, the page
  // goes to about:blank, and bootAs signs in as a user on
  // #/aggregate: the excess months are 2027-03 alone, with the line
  // with 5, and the page raises no error.
  settingsAnswer = settingsAnswerFor(5);
  await page.evaluate(() => {
    sessionStorage.clear();
  });
  await page.goto('about:blank');
  await bootAs(page, '/#/aggregate', 'user');
  await expect(grid).toBeVisible();
  await expect.poll(excessMonths).toEqual(['2027-03']);
  await assertLegend(5, 3);
  expect(pageErrors).toEqual([]);
});
