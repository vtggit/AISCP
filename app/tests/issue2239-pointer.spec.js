// The shared place keeper (#2239): a press of the pointer on a button
// that is disabled while its answer is out must not cost the keyboard
// of a field the user moved to in the meantime. Found in the review of
// the pull request for #2239: the keeper remembered the press, and when
// the answer drew the root anew it gave the focus back to nobody.
//
// The spec draws its own root, with one button and one field, and
// redraws it through Shared.placeKeeper the way a view does.
const { test, expect } = require('@playwright/test');
const { bootAs } = require('./session');

test('issue2239 pointer press keeps a moved focus', async ({ page }) => {
  await page.route('**/api/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await bootAs(page, '/#/guidance', 'admin');
  await page.waitForFunction(() => window.Shared && typeof window.Shared.placeKeeper === 'function');
  await page.evaluate(() => {
    const root = document.createElement('div');
    root.id = 'pointer-root';
    root.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#fff;padding:12px';
    document.body.appendChild(root);
    const state = { value: '', disabled: false };
    window.__pointerState = state;
    const draw = () => {
      root.innerHTML = '<button type="button" data-testid="pointer-run"' +
        (state.disabled ? ' disabled' : '') + '>Run</button> <input data-testid="pointer-field">';
      const field = root.querySelector('input');
      field.value = state.value;
      field.addEventListener('input', () => { state.value = field.value; });
    };
    const redraw = window.Shared.placeKeeper(root, '#pointer-root');
    window.__pointerRedraw = () => redraw(draw);
    draw();
  });

  // A pointer press on Run, which is disabled while its answer is out.
  await page.getByTestId('pointer-run').click();
  await expect(page.getByTestId('pointer-run')).toBeFocused();
  await page.evaluate(() => { window.__pointerState.disabled = true; window.__pointerRedraw(); });

  // Meanwhile the user clicks into the field and types.
  await page.getByTestId('pointer-field').click();
  await page.keyboard.type('abc');
  await expect(page.getByTestId('pointer-field')).toBeFocused();

  // The answer: Run is enabled again and the root is drawn anew. The
  // field keeps the keyboard and its text, and typing goes on in it.
  await page.evaluate(() => { window.__pointerState.disabled = false; window.__pointerRedraw(); });
  await expect(page.getByTestId('pointer-field')).toBeFocused();
  await expect(page.getByTestId('pointer-field')).toHaveValue('abc');
  await page.keyboard.type('d');
  await expect(page.getByTestId('pointer-field')).toHaveValue('abcd');
});
