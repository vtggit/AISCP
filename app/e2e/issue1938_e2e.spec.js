// E2E proof for issue 1938.
//
// One test walks the service-level journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in as an admin, starts the watch, opens #/settings through the URL
// hash and waits for the page's own GET /api/settings (200) and the
// page's traffic to settle. On the seed the
// replenishment.service_level entry is a number between 0.5 and
// 0.9999 whose default 0.95 applies (source default, editable), and
// the row reads Default, its input 0.95, its range "Between 0.5 and
// 0.9999" and no reset button. Through the page's own window.Api.get
// the drift list holds E2E-A at MAIN as a no_reorder_point row
// computed at 0.95, with a number reorder_point_units and
// safety_stock.
//
// The journey changes the level: it fills the row's input with 0.98
// and clicks its Save, the PUT
// /api/settings/replenishment.service_level armed before the click,
// whose body is exactly {"value": 0.98} and which answers 200 with
// the value 0.98, a source other than default, updated_by_name admin
// and an updated_at string. Once settled, the row reads "Set by
// admin on <date>" — the date the first ten characters of that
// updated_at — its input 0.98 and one "Reset to default" button.
// Read again, E2E-A's row computes at 0.98 and both its safety stock
// and its reorder point are greater than before.
//
// The journey opens #/queue?kind=drift&item=E2E-A&site=MAIN through
// the URL hash and waits for the page's own GET /api/drift, which
// answers 200 with E2E-A's new reorder point. Once settled, the one
// selected row is E2E-A's: its figure reads "not set → <new reorder
// point>" and the Recommended figure tile reads the same new point —
// both whole numbers with thousands separators.
// The screen's own whole-figure formatter — the one the queue binds
// for its unit tiles — spells a large reorder point, 1.25e21, as
// whole digits with separators, never as the exponential 1.25e+21.
//
// Finally the journey returns to #/settings through the URL hash and
// waits for the page's own GET /api/settings: 200, the entry's value
// still 0.98, the row still reading "Set by admin on <date>". The
// click on the row's Reset sends DELETE
// /api/settings/replenishment.service_level, armed before the
// click, answered 200 with the value 0.95 and the source default.
// Once settled the row reads Default, its input 0.95 and no reset
// button; read once more, E2E-A's row computes at 0.95, its reorder
// point the same as at first and its safety stock matching the first
// to six decimal places.
//
// It also fails if the watch recorded anything — a page error, a
// failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

// The setting the journey changes and resets.
const KEY = 'replenishment.service_level';
// The row the journey reads in the drift list and selects in the
// queue, at the seeded site.
const ITEM = 'E2E-A';
const SITE = 'MAIN';
// The level the journey stores, and the default it resets to.
const NEW_LEVEL = 0.98;
const DEFAULT_LEVEL = 0.95;
// The room each wait on the page's own traffic gets.
const READ_TIMEOUT = 30 * 1000;
// A whole number with thousands separators — or nothing: the empty
// string and a mangled figure fail, never pass as a figure.
const WHOLE_WITH_SEPARATORS = /^\d{1,3}(,\d{3})*$/;

// The page's own settings list read.
function isSettingsRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/settings'
  );
}

// The page's own drift list read.
function isDriftListRead(response) {
  return (
    response.request().method() === 'GET' &&
    new URL(response.url()).pathname === '/api/drift'
  );
}

// The journey's change of the level: the PUT of the setting key.
function isServiceLevelPut(response) {
  return (
    response.request().method() === 'PUT' &&
    new URL(response.url()).pathname === '/api/settings/' + KEY
  );
}

// The journey's reset of the level: the DELETE of the setting key.
function isServiceLevelDelete(response) {
  return (
    response.request().method() === 'DELETE' &&
    new URL(response.url()).pathname === '/api/settings/' + KEY
  );
}

// The entry one settings list answer holds for the key.
function entryOf(list, key) {
  const index = list.findIndex((entry) => entry && entry.key === key);
  expect(index, 'the settings list must hold ' + key).toBeGreaterThan(-1);
  return list[index];
}

// The drift list answer's row of the item at the site.
function driftRowOf(list) {
  const index = list.findIndex(
    (row) => row && row.item_code === ITEM && row.site_code === SITE
  );
  expect(index, 'the drift list must hold ' + ITEM + ' at ' + SITE).toBeGreaterThan(-1);
  return list[index];
}

// A whole number the way the screen spells it: en-US thousands
// separators, no decimals — the screen's own whole-figure format, so
// a large value (1.25e21) reads "1,250,000,000,000,000,000,000" and
// never the exponential "1.25e+21" that String() would spell.
function withSeparators(units) {
  return Math.round(units).toLocaleString('en-US');
}

// A number the drift row must carry: a finite number, nothing else.
function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

test('issue1938 e2e', async ({ page, request }) => {
  // The sign-in, the two settings loads, the two writes and the queue
  // load get the room a slow gate stack can need.
  test.setTimeout(5 * 60 * 1000);

  await signIn(page, 'admin');

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  const row = page.locator('.settings-row[data-key="' + KEY + '"]');

  // ----------------------- The setting on the seed -----------------------

  // Open #/settings through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the view's own /api/ traffic.
  // The wait is armed before the hash changes.
  const settingsReadPromise = page.waitForResponse(isSettingsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/settings';
  });
  const settingsRead = await settingsReadPromise;
  expect(
    settingsRead.status(),
    'the GET /api/settings must answer 200'
  ).toBe(200);
  await settled(page);

  // The entry of the answer holds the setting's registry metadata and
  // its effective value on the seed: the default, from the default.
  const entry = entryOf(await settingsRead.json(), KEY);
  expect(entry.type, 'the entry must be a number').toBe('number');
  expect(entry.min, 'the entry must bound at 0.5').toBe(0.5);
  expect(entry.max, 'the entry must bound at 0.9999').toBe(0.9999);
  expect(entry.default, 'the entry must default to 0.95').toBe(DEFAULT_LEVEL);
  expect(entry.value, 'the seed must hold no stored value').toBe(DEFAULT_LEVEL);
  expect(entry.source, 'the seed must hold no stored value').toBe('default');
  expect(entry.editable, 'the admin must be able to change the entry').toBe(true);

  // The row of the screen reads the same: the default source, the
  // default value, the bounds, no reset.
  expect(
    (await row.locator('.settings-source').textContent()).trim(),
    'the row must read Default'
  ).toBe('Default');
  expect(
    await row.locator('.settings-number-input').inputValue(),
    'the row input must hold the default'
  ).toBe(String(DEFAULT_LEVEL));
  expect(
    (await row.locator('.settings-number-range').textContent()).trim(),
    'the row must spell the bounds'
  ).toBe('Between 0.5 and 0.9999');
  expect(
    await row.locator('.settings-reset').count(),
    'the default row must carry no reset'
  ).toBe(0);

  // The drift list through the page's own API: E2E-A at MAIN is the
  // no_reorder_point row, computed at the default level.
  const firstDrift = await page.evaluate(() =>
    Api.get('/api/drift?limit=1000&include_decided=true')
  );
  const firstRow = driftRowOf(firstDrift);
  expect(firstRow.category, 'the row must have no reorder point').toBe(
    'no_reorder_point'
  );
  expect(
    firstRow.service_level,
    'the row must compute at the default level'
  ).toBe(DEFAULT_LEVEL);
  expect(
    isNumber(firstRow.reorder_point_units),
    'the row must carry a reorder point in units'
  ).toBe(true);
  expect(
    isNumber(firstRow.safety_stock),
    'the row must carry a safety stock'
  ).toBe(true);

  // --------------------------- Change the level --------------------------

  // Fill the row's input and click its Save: the PUT is armed before
  // the click.
  await row.locator('.settings-number-input').fill(String(NEW_LEVEL));
  const putPromise = page.waitForResponse(isServiceLevelPut, {
    timeout: READ_TIMEOUT,
  });
  await row.locator('.settings-number-save').click();
  const put = await putPromise;
  expect(put.status(), 'the PUT must answer 200').toBe(200);
  expect(
    JSON.parse(put.request().postData()),
    'the PUT body must be exactly the new value'
  ).toEqual({ value: NEW_LEVEL });

  // The answer holds the stored value, where it comes from and who
  // stored it when.
  const putAnswer = await put.json();
  expect(
    putAnswer.value,
    'the answer must hold the new level'
  ).toBe(NEW_LEVEL);
  expect(
    putAnswer.source,
    'the answer must come from somewhere other than the default'
  ).not.toBe('default');
  expect(putAnswer.updated_by_name, 'the answer must name admin').toBe('admin');
  expect(
    typeof putAnswer.updated_at === 'string' && putAnswer.updated_at !== '',
    'the answer must carry its updated_at'
  ).toBe(true);

  await settled(page);

  // The date the source line spells is the first ten characters of
  // the answer's updated_at.
  const setSource = 'Set by admin on ' + putAnswer.updated_at.slice(0, 10);
  expect(
    (await row.locator('.settings-source').textContent()).trim(),
    'the row must read the change'
  ).toBe(setSource);
  expect(
    await row.locator('.settings-number-input').inputValue(),
    'the row input must hold the new level'
  ).toBe(String(NEW_LEVEL));
  expect(
    await row.locator('.settings-reset').count(),
    'the changed row must carry one reset'
  ).toBe(1);
  expect(
    (await row.locator('.settings-reset').textContent()).trim(),
    'the reset must read Reset to default'
  ).toBe('Reset to default');

  // Read the drift list again: E2E-A's row computes at the new level,
  // higher safety stock and reorder point than before.
  const changedDrift = await page.evaluate(() =>
    Api.get('/api/drift?limit=1000&include_decided=true')
  );
  const changedRow = driftRowOf(changedDrift);
  expect(
    changedRow.service_level,
    'the row must compute at the new level'
  ).toBe(NEW_LEVEL);
  expect(
    changedRow.safety_stock > firstRow.safety_stock,
    'the higher level must raise the safety stock'
  ).toBe(true);
  expect(
    changedRow.reorder_point_units > firstRow.reorder_point_units,
    'the higher level must raise the reorder point'
  ).toBe(true);

  // ---------------------------- The Work queue ---------------------------

  // Open the queue on the drift tab with E2E-A selected through the
  // URL hash: the drift read is armed before the hash changes.
  const queueDriftPromise = page.waitForResponse(isDriftListRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/queue?kind=drift&item=E2E-A&site=MAIN';
  });
  const queueDrift = await queueDriftPromise;
  expect(
    queueDrift.status(),
    'the queue GET /api/drift must answer 200'
  ).toBe(200);
  const queueList = await queueDrift.json();
  expect(
    driftRowOf(queueList).reorder_point_units,
    'the queue drift list must carry the new reorder point'
  ).toBe(changedRow.reorder_point_units);

  await settled(page);

  // The URL selected E2E-A: the one selected row contains it and its
  // figure spells the change.
  const selected = page.locator('.q-row[aria-current="true"]');
  expect(await selected.count(), 'exactly one row may be selected').toBe(1);
  expect(
    await selected.textContent(),
    'the selected row must contain ' + ITEM
  ).toContain(ITEM);
  const newPoint = withSeparators(changedRow.reorder_point_units);
  expect(
    (await selected.locator('.q-figure').textContent()).trim(),
    'the figure must spell the new reorder point'
  ).toBe('not set \u2192 ' + newPoint);
  expect(
    WHOLE_WITH_SEPARATORS.test(newPoint),
    'the figure must be a whole number with thousands separators'
  ).toBe(true);

  // The Recommended tile of the detail pane reads the same new point.
  const tiles = page.locator('.q-figure-tile');
  const tileCount = await tiles.count();
  let recommended = null;
  for (let i = 0; i < tileCount; i++) {
    const label = (
      await tiles.nth(i).locator('.q-figure-label').textContent()
    ).trim();
    if (label === 'Recommended') {
      recommended = tiles.nth(i);
      break;
    }
  }
  expect(recommended, 'the detail pane must hold a Recommended tile').not.toBeNull();
  const recommendedValue = (
    await recommended.locator('.q-figure-value').textContent()
  ).trim();
  expect(
    recommendedValue,
    'the Recommended tile must read the new reorder point'
  ).toBe(newPoint);
  expect(
    WHOLE_WITH_SEPARATORS.test(recommendedValue),
    'the tile must be a whole number with thousands separators'
  ).toBe(true);

  // A large reorder point — 1.25e21, the value String() spells
  // exponentially — must read the same way: whole digits with
  // thousands separators, through the screen's own whole-figure
  // formatter, the one the queue binds for its unit tiles.
  const largePoint = 1.25e21;
  expect(
    String(largePoint),
    'the value must be one String() spells exponentially'
  ).toBe('1.25e+21');
  const largeFigure = await page.evaluate(
    (point) => Shared.wholeNumber(point),
    largePoint
  );
  expect(
    largeFigure,
    'a large reorder point must read whole digits with separators'
  ).toBe(withSeparators(largePoint));
  expect(
    WHOLE_WITH_SEPARATORS.test(largeFigure),
    'the large figure must carry no exponential'
  ).toBe(true);

  // ------------------------ Reset to the default -------------------------

  // Back to #/settings through the URL hash, without a reload: the
  // settings view re-reads its list — armed before the hash changes.
  const settingsRereadPromise = page.waitForResponse(isSettingsRead, {
    timeout: READ_TIMEOUT,
  });
  await page.evaluate(() => {
    location.hash = '#/settings';
  });
  const settingsReread = await settingsRereadPromise;
  expect(
    settingsReread.status(),
    'the re-read GET /api/settings must answer 200'
  ).toBe(200);
  await settled(page);

  expect(
    entryOf(await settingsReread.json(), KEY).value,
    'the re-read must still hold the new level'
  ).toBe(NEW_LEVEL);
  expect(
    (await row.locator('.settings-source').textContent()).trim(),
    'the row must still read the change'
  ).toBe(setSource);

  // Click the row's Reset: the DELETE is armed before the click.
  const deletePromise = page.waitForResponse(isServiceLevelDelete, {
    timeout: READ_TIMEOUT,
  });
  await row.locator('.settings-reset').click();
  const deleteRead = await deletePromise;
  expect(deleteRead.status(), 'the DELETE must answer 200').toBe(200);
  const resetAnswer = await deleteRead.json();
  expect(resetAnswer.value, 'the reset must hold the default').toBe(DEFAULT_LEVEL);
  expect(resetAnswer.source, 'the reset must come from the default').toBe('default');

  await settled(page);

  // The row reads the default again: no stored value, no reset.
  expect(
    (await row.locator('.settings-source').textContent()).trim(),
    'the row must read Default again'
  ).toBe('Default');
  expect(
    await row.locator('.settings-number-input').inputValue(),
    'the row input must hold the default again'
  ).toBe(String(DEFAULT_LEVEL));
  expect(
    await row.locator('.settings-reset').count(),
    'the default row must carry no reset again'
  ).toBe(0);

  // Read the drift list once more: E2E-A's row computes at the default
  // level, the first figures.
  const lastDrift = await page.evaluate(() =>
    Api.get('/api/drift?limit=1000&include_decided=true')
  );
  const lastRow = driftRowOf(lastDrift);
  expect(
    lastRow.service_level,
    'the row must compute at the default level again'
  ).toBe(DEFAULT_LEVEL);
  expect(
    lastRow.reorder_point_units,
    'the reorder point must be the same as at first'
  ).toBe(firstRow.reorder_point_units);
  expect(
    Math.round(lastRow.safety_stock * 1e6) ===
      Math.round(firstRow.safety_stock * 1e6),
    'the safety stock must match the first to six decimal places'
  ).toBe(true);

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
