// E2E proof for issue 1841.
//
// One test walks the order plan journey on the real stack, against
// the freshly migrated database seeded by app/e2e/seed.sql: it signs
// in, starts the watch, opens #/orders through the URL hash and waits
// for the page's own GET /api/supply-plan response. It checks that
// the answer follows the seed — a line for E2E-A, at MAIN and due
// now, grouped under SUP-E2E "E2E Supply Co", with no line for
// E2E-B or E2E-C — and that the screen spells the plan back, figure
// for figure, with the app's own window.Shared.parsedWholeNumber
// called in the page: the summary, one block per plan group in the
// plan's order, each block's heading and totals, and each line's
// pair, due, quantity and arithmetic. It also fails if watch recorded
// anything — a page error, a failed /api/ request or an /api/ 5xx.
//
// It mocks nothing.
const { test, expect } = require('@playwright/test');

const { signIn, settled, watch } = require('./helpers');

test('issue1841 e2e', async ({ page, request }) => {
  // One screen, but the sign-in, the plan read and the settle get the
  // room a slow gate stack can need.
  test.setTimeout(2 * 60 * 1000);

  await signIn(page);

  // From now on, every page error, failed /api/ request and /api/
  // 5xx lands in issues.
  const issues = watch(page);

  // Open #/orders through the URL hash: the hash changes, nothing
  // navigates, so no load state covers the view's own /api/ traffic.
  // The wait is armed before the hash changes, so a fast answer
  // cannot slip past it.
  const planResponsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/supply-plan',
    { timeout: 30 * 1000 }
  );
  await page.evaluate(() => {
    location.hash = '#/orders';
  });
  const planResponse = await planResponsePromise;
  expect(
    planResponse.status(),
    'the page GET /api/supply-plan must answer 200'
  ).toBe(200);
  const plan = await planResponse.json();

  // The view's traffic — the plan read and the risk read it fires —
  // goes quiet.
  await settled(page);

  // The plan follows the seed: across every supplier group the lines
  // include E2E-A and neither E2E-B nor E2E-C.
  const lines = plan.suppliers.flatMap((group) => group.lines);
  const itemCodes = lines.map((line) => line.item_code);
  expect(itemCodes, 'the plan must include a line for E2E-A').toContain('E2E-A');
  expect(itemCodes, 'the plan must not include E2E-B').not.toContain('E2E-B');
  expect(itemCodes, 'the plan must not include E2E-C').not.toContain('E2E-C');

  const lineA = lines.find((line) => line.item_code === 'E2E-A');
  expect(lineA.site_code, 'the E2E-A line must be at MAIN').toBe('MAIN');
  expect(lineA.due_in_days, 'the E2E-A line must be due now').toBe(0);
  expect(
    lineA.quantity,
    'the E2E-A line must order something'
  ).toBeGreaterThan(0);

  const groupA = plan.suppliers.find((group) =>
    group.lines.some((line) => line.item_code === 'E2E-A')
  );
  expect(
    groupA.supplier_code,
    'the group of the E2E-A line must be SUP-E2E'
  ).toBe('SUP-E2E');
  expect(
    groupA.name,
    'the group of the E2E-A line must name the supplier'
  ).toBe('E2E Supply Co');

  // The screen shows the plan. Every figure is spelled with the
  // app's own window.Shared.parsedWholeNumber, called in the page.
  const wholeInPage = (value) =>
    page.evaluate((figure) => window.Shared.parsedWholeNumber(figure), value);

  const expectedSummary = await page.evaluate((data) => {
    const whole = window.Shared.parsedWholeNumber;
    const withSupplier = data.suppliers.filter(
      (group) =>
        group.supplier_code !== null && group.supplier_code !== undefined
    ).length;
    return (
      whole(data.line_count) +
      ' ' +
      (Number(data.line_count) === 1 ? 'line' : 'lines') +
      ' \u00b7 $' +
      whole(data.total_value) +
      ' across ' +
      whole(withSupplier) +
      ' suppliers'
    );
  }, plan);
  expect(
    (await page.locator('[data-testid="orders-summary"]').textContent()).trim(),
    'the summary must spell the line count, total value and supplier count of the plan'
  ).toBe(expectedSummary);

  // One block per plan group, in the plan's order.
  const blocks = page.locator('[data-testid="orders-supplier"]');
  expect(
    await blocks.count(),
    'the screen must show one block per plan group'
  ).toBe(plan.suppliers.length);

  for (let i = 0; i < plan.suppliers.length; i += 1) {
    const group = plan.suppliers[i];
    const block = blocks.nth(i);

    // The heading, spelled from the plan itself, the way the app
    // spells it: the group's name, else its supplier_code, or
    // "No supplier terms" for the group without a supplier.
    const name =
      typeof group.name === 'string' && group.name !== ''
        ? group.name
        : null;
    const code =
      typeof group.supplier_code === 'string' && group.supplier_code !== ''
        ? group.supplier_code
        : null;
    const expectedHeading =
      group.supplier_code === null || group.supplier_code === undefined
        ? 'No supplier terms'
        : name || code || '\u2014';
    expect(
      (await block.locator('h2').textContent()).trim(),
      'block ' + i + ' must head with the name of its group'
    ).toBe(expectedHeading);

    // The group's totals, the app's own spelling.
    const expectedTotals = await page.evaluate((g) => {
      const whole = window.Shared.parsedWholeNumber;
      return (
        whole(g.line_count) +
        ' ' +
        (Number(g.line_count) === 1 ? 'line' : 'lines') +
        ' \u00b7 $' +
        whole(g.total_value)
      );
    }, group);
    expect(
      (
        await block
          .locator('[data-testid="orders-supplier-totals"]')
          .textContent()
      ).trim(),
      'block ' + i + ' must spell its line count and total value'
    ).toBe(expectedTotals);

    // One row per line of the group, in order.
    const rows = block.locator('[data-testid="orders-lines"] tbody tr');
    expect(
      await rows.count(),
      'block ' + i + ' must show one row per line'
    ).toBe(group.lines.length);

    for (let j = 0; j < group.lines.length; j += 1) {
      const line = group.lines[j];
      const cells = rows.nth(j).locator('td');

      // First cell: "<item_code> / <site_code>".
      expect(
        (await cells.nth(0).textContent()).trim(),
        'block ' + i + ' row ' + j + ' must name the item and site'
      ).toContain(line.item_code + ' / ' + line.site_code);

      // Second cell: "Now" at 0 days, "in 1 day", else "in <n> days".
      const days = Math.round(Number(line.due_in_days));
      const expectedDue =
        days === 0 ? 'Now' : days === 1 ? 'in 1 day' : 'in ' + days + ' days';
      expect(
        (await cells.nth(1).textContent()).trim(),
        'block ' + i + ' row ' + j + ' must spell its due date'
      ).toBe(expectedDue);

      // Fifth cell: the fitted quantity, the app's own whole-figure
      // spelling.
      const expectedQuantity = await wholeInPage(line.quantity);
      expect(
        (await cells.nth(4).locator('.op-cell-qty-num').textContent()).trim(),
        'block ' + i + ' row ' + j + ' must spell the quantity of the line'
      ).toBe(expectedQuantity);

      // Seventh cell: why the line has its quantity, in words, with
      // the quantity itself.
      const why = await cells.nth(6).textContent();
      expect(
        why,
        'block ' + i + ' row ' + j + ' must name the quantity of the line'
      ).toContain(expectedQuantity);
      expect(
        why,
        'block ' + i + ' row ' + j + ' must say why in words'
      ).not.toMatch(/^raw /);
    }
  }

  // A page error, a failed /api/ request or an /api/ 5xx anywhere in
  // the walk is a failure.
  if (issues.length > 0) {
    throw new Error(
      'watch recorded ' + issues.length + ' problem(s):\n' + issues.join('\n')
    );
  }
});
