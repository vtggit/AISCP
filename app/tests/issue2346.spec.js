// Proving spec for AIERP issue #2346 — Shared.placeKeeper finds
// a control again among alike controls and parts, and keeps a
// box's place when a control is disabled, when a part is drawn
// again, or when a list leaves no room for it.
//
// The proof is isolated and API-free: it loads
// app/js/shared.js into a page of its own with setContent and
// addScriptTag, so no /api/* call is made. Each case gets a root
// of its own with one scrolling box (.box), sets focus and
// scroll position explicitly, and redraws through
// Shared.placeKeeper.
//
// The test is TOP-LEVEL and its title is the full proof name
// ("issue2346 freeform").

const { test, expect } = require('@playwright/test');
const path = require('path');

test.setTimeout(90000);

test('issue2346 freeform', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.setContent(
    '<!doctype html><html><head><style>body{margin:0;font-family:sans-serif}</style></head><body></body></html>',
  );
  await page.addScriptTag({
    path: path.join(__dirname, '..', 'js', 'shared.js'),
  });
  await page.waitForFunction(
    () => window.Shared && typeof window.Shared.placeKeeper === 'function',
  );

  await page.evaluate(() => {
    window.__makeRoot = (id) => {
      const old = document.getElementById(id);
      if (old) old.remove();
      const root = document.createElement('section');
      root.id = id;
      root.style.cssText = 'width:480px;height:540px;margin:8px;background:white;';
      document.body.appendChild(root);
      return root;
    };
    window.__makeBox = (root, height) => {
      const box = document.createElement('div');
      box.className = 'box';
      box.style.cssText = 'height:' + height + 'px;width:420px;overflow:auto;';
      root.appendChild(box);
      return box;
    };
    window.__focusNth = (rootId, selector, index) => {
      const els = document.querySelectorAll('#' + rootId + ' ' + selector);
      if (els[index]) els[index].focus({ preventScroll: true });
      return !!els[index];
    };
  });

  const focusNth = (rootId, selector, index) =>
    page.evaluate(([rid, sel, idx]) => window.__focusNth(rid, sel, idx), [
      rootId,
      selector,
      index,
    ]);

  /* ---- five cases of six alike parts: the fourth keeps focus ---- */

  // Table rows with only a data-testid; buttons differ in a data-*.
  await page.evaluate(() => {
    const root = window.__makeRoot('c1');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = () => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      const table = document.createElement('table');
      const tbody = document.createElement('tbody');
      for (let i = 1; i <= 6; i += 1) {
        const row = document.createElement('tr');
        row.setAttribute('data-testid', 'dup-row');
        const cell = document.createElement('td');
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-action', 'act-' + i);
        button.textContent = 'Go';
        cell.appendChild(button);
        row.appendChild(cell);
        tbody.appendChild(row);
      }
      table.appendChild(tbody);
      box.appendChild(table);
    };
    window.__c1Redraw = () => redraw(build, 'c1');
    window.__c1Redraw();
  });
  await focusNth('c1', 'button', 3);
  await page.evaluate(() => window.__c1Redraw());
  await expect(page.locator('#c1 button').nth(3)).toBeFocused();
  await expect(page.locator('#c1 button').nth(0)).not.toBeFocused();

  // Six blocks with a data-row, each with a button in a part
  // with a data-testid.
  await page.evaluate(() => {
    const root = window.__makeRoot('c2');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = () => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let i = 0; i < 6; i += 1) {
        const block = document.createElement('div');
        block.setAttribute('data-row', 'block');
        block.style.height = '50px';
        const part = document.createElement('div');
        part.setAttribute('data-testid', 'part');
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-action', 'same');
        button.textContent = 'Go';
        part.appendChild(button);
        block.appendChild(part);
        box.appendChild(block);
      }
    };
    window.__c2Redraw = () => redraw(build, 'c2');
    window.__c2Redraw();
  });
  await focusNth('c2', 'button', 3);
  await page.evaluate(() => window.__c2Redraw());
  await expect(page.locator('#c2 button').nth(3)).toBeFocused();
  await expect(page.locator('#c2 button').nth(0)).not.toBeFocused();

  // Six such blocks, each with a check box in a table row with
  // a data-testid.
  await page.evaluate(() => {
    const root = window.__makeRoot('c3');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = () => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let i = 0; i < 6; i += 1) {
        const block = document.createElement('div');
        block.setAttribute('data-row', 'block');
        block.style.height = '50px';
        const table = document.createElement('table');
        const tbody = document.createElement('tbody');
        const row = document.createElement('tr');
        row.setAttribute('data-testid', 'trow');
        const cell = document.createElement('td');
        const check = document.createElement('input');
        check.type = 'checkbox';
        check.name = 'pick';
        check.setAttribute('data-action', 'same');
        cell.appendChild(check);
        row.appendChild(cell);
        tbody.appendChild(row);
        table.appendChild(tbody);
        block.appendChild(table);
        box.appendChild(block);
      }
    };
    window.__c3Redraw = () => redraw(build, 'c3');
    window.__c3Redraw();
  });
  await focusNth('c3', 'input', 3);
  await page.evaluate(() => window.__c3Redraw());
  await expect(page.locator('#c3 input').nth(3)).toBeFocused();
  await expect(page.locator('#c3 input').nth(0)).not.toBeFocused();

  // Six parts with the same data-testid and the same button.
  await page.evaluate(() => {
    const root = window.__makeRoot('c4');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = () => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let i = 0; i < 6; i += 1) {
        const part = document.createElement('div');
        part.setAttribute('data-testid', 'same-part');
        part.style.height = '50px';
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-action', 'same');
        button.textContent = 'Go';
        part.appendChild(button);
        box.appendChild(part);
      }
    };
    window.__c4Redraw = () => redraw(build, 'c4');
    window.__c4Redraw();
  });
  await focusNth('c4', 'button', 3);
  await page.evaluate(() => window.__c4Redraw());
  await expect(page.locator('#c4 button').nth(3)).toBeFocused();
  await expect(page.locator('#c4 button').nth(0)).not.toBeFocused();

  // Six such blocks, each with a button right inside it.
  await page.evaluate(() => {
    const root = window.__makeRoot('c5');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = () => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let i = 0; i < 6; i += 1) {
        const block = document.createElement('div');
        block.setAttribute('data-row', 'block');
        block.style.height = '50px';
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('data-action', 'same');
        button.textContent = 'Go';
        block.appendChild(button);
        box.appendChild(block);
      }
    };
    window.__c5Redraw = () => redraw(build, 'c5');
    window.__c5Redraw();
  });
  await focusNth('c5', 'button', 3);
  await page.evaluate(() => window.__c5Redraw());
  await expect(page.locator('#c5 button').nth(3)).toBeFocused();
  await expect(page.locator('#c5 button').nth(0)).not.toBeFocused();

  /* ---- a disabled control: the box keeps its place ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('dis-box');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = (disabled) => {
      root.textContent = '';
      const box = window.__makeBox(root, 200);
      const inner = document.createElement('div');
      inner.style.cssText = 'height:600px;width:420px;';
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('data-testid', 'dis-box-btn');
      button.disabled = disabled;
      button.textContent = 'Box';
      inner.appendChild(button);
      box.appendChild(inner);
    };
    window.__disBoxRedraw = (disabled) => redraw(() => build(disabled), 'dis-box');
    window.__disBoxRedraw(false);
  });
  await page.evaluate(() => {
    document.querySelector('#dis-box .box').scrollTop = 350;
    document
      .querySelector('#dis-box [data-testid="dis-box-btn"]')
      .focus({ preventScroll: true });
  });
  await page.evaluate(() => window.__disBoxRedraw(true));
  await expect(page.locator('#dis-box [data-testid="dis-box-btn"]')).toBeDisabled();
  await expect(page.locator('#dis-box [data-testid="dis-box-btn"]')).not.toBeFocused();
  await expect(page.locator('#dis-box .box')).toHaveJSProperty('scrollTop', 350);
  await page.evaluate(() => window.__disBoxRedraw(false));
  await expect(page.locator('#dis-box [data-testid="dis-box-btn"]')).toBeFocused();
  await expect(page.locator('#dis-box .box')).toHaveJSProperty('scrollTop', 350);

  /* ---- a .region drawn again after a loading line ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('region1');
    const redraw = window.Shared.placeKeeper(root, '.box', ['.region']);
    const build = (height) => {
      root.textContent = '';
      const box = window.__makeBox(root, 200);
      if (height === 'loading') {
        const line = document.createElement('div');
        line.textContent = 'Loading\u2026';
        box.appendChild(line);
        return;
      }
      const region = document.createElement('div');
      region.className = 'region';
      region.style.cssText = 'height:120px;width:380px;overflow:auto;';
      const inner = document.createElement('div');
      inner.style.cssText = 'height:' + height + 'px;width:380px;';
      region.appendChild(inner);
      box.appendChild(region);
    };
    window.__region1Redraw = (height) => redraw(() => build(height), 'region1');
    window.__region1Redraw(600);
  });
  await page.evaluate(() => {
    document.querySelector('#region1 .region').scrollTop = 150;
  });
  await page.evaluate(() => window.__region1Redraw('loading'));
  await expect(page.locator('#region1 .region')).toHaveCount(0);
  await expect(page.locator('#region1 .box')).toContainText('Loading\u2026');
  await page.evaluate(() => window.__region1Redraw(600));
  await expect(page.locator('#region1 .region')).toHaveJSProperty('scrollTop', 150);

  /* ---- a box with no room, then room again ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('clamp-box');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = (height) => {
      root.textContent = '';
      const box = window.__makeBox(root, 120);
      const inner = document.createElement('div');
      inner.style.cssText = 'height:' + height + 'px;width:420px;';
      box.appendChild(inner);
    };
    window.__clampBoxRedraw = (height) => redraw(() => build(height), 'clamp-box');
    window.__clampBoxRedraw(600);
  });
  await page.evaluate(() => {
    document.querySelector('#clamp-box .box').scrollTop = 400;
  });
  await page.evaluate(() => window.__clampBoxRedraw(300));
  await expect(page.locator('#clamp-box .box')).toHaveJSProperty('scrollTop', 180);
  await page.evaluate(() => window.__clampBoxRedraw(600));
  await expect(page.locator('#clamp-box .box')).toHaveJSProperty('scrollTop', 400);
  await page.evaluate(() => window.__clampBoxRedraw(300));
  await expect(page.locator('#clamp-box .box')).toHaveJSProperty('scrollTop', 180);
  await page.evaluate(() => {
    document.querySelector('#clamp-box .box').scrollTop = 0;
  });
  await page.evaluate(() => window.__clampBoxRedraw(600));
  await expect(page.locator('#clamp-box .box')).toHaveJSProperty('scrollTop', 0);

  /* ---- a .region drawn again shorter, then taller ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('region2');
    const redraw = window.Shared.placeKeeper(root, '.box', ['.region']);
    const build = (height) => {
      root.textContent = '';
      const box = window.__makeBox(root, 200);
      if (height === 'loading') {
        const line = document.createElement('div');
        line.textContent = 'Loading\u2026';
        box.appendChild(line);
        return;
      }
      const region = document.createElement('div');
      region.className = 'region';
      region.style.cssText = 'height:120px;width:380px;overflow:auto;';
      const inner = document.createElement('div');
      inner.style.cssText = 'height:' + height + 'px;width:380px;';
      region.appendChild(inner);
      box.appendChild(region);
    };
    window.__region2Redraw = (height) => redraw(() => build(height), 'region2');
    window.__region2Redraw(600);
  });
  await page.evaluate(() => {
    document.querySelector('#region2 .region').scrollTop = 400;
  });
  await page.evaluate(() => window.__region2Redraw('loading'));
  await page.evaluate(() => window.__region2Redraw(300));
  await expect(page.locator('#region2 .region')).toHaveJSProperty('scrollTop', 180);
  await page.evaluate(() => window.__region2Redraw(600));
  await expect(page.locator('#region2 .region')).toHaveJSProperty('scrollTop', 400);

  /* ---- a part inside a block goes with the block ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('cancel-root');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = (omitFourth) => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let i = 1; i <= 6; i += 1) {
        const block = document.createElement('div');
        block.setAttribute('data-row', 'block-' + i);
        block.style.height = '50px';
        const main = document.createElement('button');
        main.type = 'button';
        main.setAttribute('data-testid', 'main');
        main.setAttribute('data-action', 'main');
        main.textContent = 'Block ' + i;
        block.appendChild(main);
        if (i % 2 === 0 && !(omitFourth && i === 4)) {
          const part = document.createElement('div');
          part.setAttribute('data-testid', 'panel');
          const cancel = document.createElement('button');
          cancel.type = 'button';
          cancel.setAttribute('data-testid', 'cancel');
          cancel.setAttribute('data-action', 'cancel');
          cancel.textContent = 'Cancel';
          part.appendChild(cancel);
          block.appendChild(part);
        }
        box.appendChild(block);
      }
    };
    window.__cancelRedraw = (omitFourth) => redraw(() => build(omitFourth), 'cancel');
    window.__cancelRedraw(false);
  });
  await page
    .locator('#cancel-root [data-row="block-4"] [data-testid="cancel"]')
    .evaluate((el) => el.focus({ preventScroll: true }));
  await page.evaluate(() => window.__cancelRedraw(true));
  await expect(page.locator('#cancel-root [data-row="block-4"]')).toBeFocused();

  /* ---- the row now in a lost row's place, in the right list ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('lists-root');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = (omit) => {
      root.textContent = '';
      const box = window.__makeBox(root, 400);
      for (let list = 1; list <= 6; list += 1) {
        const part = document.createElement('div');
        part.className = 'list';
        part.setAttribute('data-testid', 'list');
        for (let row = 1; row <= 4; row += 1) {
          if (omit && list === 4 && row === 2) continue;
          const rowEl = document.createElement('div');
          rowEl.setAttribute('data-row', 'L' + list + '-' + row);
          rowEl.style.height = '30px';
          const button = document.createElement('button');
          button.type = 'button';
          button.setAttribute('data-action', 'row-btn');
          button.textContent = 'Row';
          rowEl.appendChild(button);
          part.appendChild(rowEl);
        }
        box.appendChild(part);
      }
    };
    window.__listsRedraw = (omit) => redraw(() => build(omit), 'lists');
    window.__listsRedraw(false);
  });
  await page.evaluate(() => {
    const parts = document.querySelectorAll('#lists-root .list');
    parts[3]
      .querySelector('[data-row="L4-2"] button')
      .focus({ preventScroll: true });
  });
  await page.evaluate(() => window.__listsRedraw(true));
  await expect(
    page.locator('#lists-root .list').nth(3).locator('[data-row="L4-3"]'),
  ).toBeFocused();

  /* ---- a number field keeps its caret at the end ---- */
  await page.evaluate(() => {
    const root = window.__makeRoot('num-root');
    const redraw = window.Shared.placeKeeper(root, '.box');
    const build = (value) => {
      root.textContent = '';
      const box = window.__makeBox(root, 200);
      const input = document.createElement('input');
      input.type = 'number';
      input.id = 'num-field';
      // Drawn from its value attribute, as the pages draw a field: its caret starts
      // at the front, and only the keeper puts it at the end.
      input.setAttribute('value', value);
      box.appendChild(input);
    };
    window.__numRedraw = (value) => redraw(() => build(value), 'num');
    window.__numRedraw('');
  });
  const numField = page.locator('#num-root #num-field');
  await numField.evaluate((el) => el.focus({ preventScroll: true }));
  await page.keyboard.type('12');
  await expect(numField).toHaveValue('12');
  await page.evaluate(() => {
    window.__numRedraw(document.querySelector('#num-root #num-field').value);
  });
  await expect(numField).toBeFocused();
  await page.keyboard.type('50');
  await expect(numField).toHaveValue('1250');

  expect(pageErrors).toEqual([]);
});
