import { O, device, finish, ok, run } from './harness.mjs';

function tools(page) {
  const bar = page.getByRole('group', { name: 'Editor tools' });
  const button = name => bar.getByRole('button', { name, exact: true });
  const more = button('More tools');
  const menu = page.getByRole('menu', { name: 'More tools' });
  const fits = () => bar.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return el.scrollWidth === el.clientWidth && rect.right <= innerWidth && rect.bottom <= innerHeight &&
      [...el.querySelectorAll('button')].filter(b => getComputedStyle(b).visibility === 'visible').every(b => {
        const box = b.getBoundingClientRect();
        return box.left >= rect.left && box.right <= rect.right;
      });
  });
  return { bar, button, more, menu, fits };
}

await run('toolbar', async () => {
  const page = await device();
  await page.setViewportSize({ width: 1660, height: 820 });
  await page.addInitScript(() => localStorage.setItem('texo_notes_list_width', '520'));
  await page.goto(O);
  await page.getByRole('button', { name: 'New Note', exact: true }).click();
  const { bar, button, more, menu, fits } = tools(page);
  await button('Insert Table (3x3)').waitFor();
  await bar.evaluate(el => Promise.all(el.parentElement.getAnimations().map(animation => animation.finished)));
  const names = locator => locator.evaluateAll(elements => elements.map(el => el.ariaLabel).sort());
  const all = await names(bar.getByRole('button'));
  ok(await fits() && !(await more.isVisible()), 'a wide editor shows the whole toolbar without an arrow');

  await page.locator('.ProseMirror p').first().click();
  await page.keyboard.type('edit');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');

  // Like zooming in, this reduces the number of CSS pixels the editor has to work with.
  await page.setViewportSize({ width: 800, height: 430 });
  await more.waitFor();
  ok(await fits() && await button('Bold').isVisible() && await button('Undo').isVisible(),
    'even the widest saved notes list leaves space for primary tools');
  await more.click();
  const inline = (await names(bar.getByRole('button'))).filter(name => name !== 'More tools');
  const extra = await names(menu.locator('button'));
  ok(JSON.stringify([...inline, ...extra].sort()) === JSON.stringify(all), 'every command is available exactly once');
  const popup = await menu.boundingBox();
  const row = await bar.boundingBox();
  ok(popup.y >= row.y + row.height && popup.y + popup.height <= 430, 'dropdown fits below the top bar');
  await menu.getByText('Strikethrough').click();
  ok(!await menu.isVisible() && await page.locator('.ProseMirror s').innerText() === 'edit',
    'a dropdown command applies to the selection and closes the menu');

  await more.click();
  await menu.getByText('Add Link').click();
  const link = page.getByRole('dialog', { name: 'Add link' });
  ok(await link.getByLabel('Text to show').inputValue() === 'edit', 'Add Link in the menu keeps the selected text');
  await link.getByRole('button', { name: 'Cancel' }).click();

  await more.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  ok(await menu.locator('button').last().evaluate(b => b === document.activeElement), 'keyboard reaches the end of a scrolling menu');
  await page.keyboard.press('Escape');
  ok(!await menu.isVisible() && await more.evaluate(b => b === document.activeElement), 'Escape returns focus to More tools and keeps the note open');

  await more.click();
  await page.getByTitle('Hide Folders').click();
  ok(!await menu.isVisible(), 'an outside click closes the menu');
  await page.setViewportSize({ width: 1460, height: 700 });
  await more.waitFor({ state: 'hidden' });
  await page.getByTitle('Show Folders').click();
  await more.waitFor();
  ok(await fits(), 'showing the sidebar recalculates overflow without a window resize');

  await button('Draw').click();
  await page.setViewportSize({ width: 288, height: 180 });
  await more.waitFor();
  ok(await button('Draw').getAttribute('aria-pressed') === 'true' && await fits(), 'zoom across the phone breakpoint keeps drawing mode');
  await more.click();
  await menu.waitFor();
  await page.setViewportSize({ width: 1660, height: 820 });
  await more.waitFor({ state: 'hidden' });
  ok(!await menu.isVisible(), 'zooming out closes the now-unneeded menu');
  await button('Type').click();
  ok(await fits() && await button('Insert Table (3x3)').isVisible(), 'zooming out restores the inline tools');
});

await run('toolbar-phone', async () => {
  const page = await device(true);
  await page.setViewportSize({ width: 320, height: 450 });
  await page.goto(O);
  await page.getByRole('button', { name: 'New note', exact: true }).tap();
  const { bar, button, more, menu, fits } = tools(page);
  await more.tap();
  const popup = await menu.boundingBox();
  const row = await bar.boundingBox();
  ok(popup.y >= 0 && popup.y + popup.height <= row.y && await fits(), 'the touch menu opens above the bottom toolbar');
  await menu.getByText('Insert Table (3x3)').tap();
  await button('Add Row Below').tap();
  await button('Add Column Right').tap();
  ok(await page.locator('.ProseMirror tr').count() === 4 && await page.locator('.ProseMirror tr').first().locator('th').count() === 4,
    'inserting from the menu promotes table controls and both still work');
  await more.tap();
  await menu.getByText('Delete Table').tap();
  ok(!await page.locator('.ProseMirror table').count() && await fits(), 'table actions disappear after deletion');

  await button('Draw').tap();
  await more.tap();
  ok(await menu.getByText('Clear All Drawings').isDisabled(), 'unavailable drawing commands stay disabled');
  const stylus = menu.getByText('Stylus Only');
  await stylus.tap();
  await more.tap();
  ok(await stylus.locator('..').getAttribute('aria-checked') === 'true', 'drawing toggles keep their active state in the menu');
  await page.waitForFunction(() => history.state?.texoDepth === 2);
  await page.goBack();
  await menu.waitFor({ state: 'hidden' });
  ok(await bar.isVisible(), 'Back dismisses the menu before leaving the note');
  await button('Pen').tap();
  await page.getByText('Highlighter', { exact: true }).tap();
  await page.getByTitle('Cobalt Blue').tap();
  await page.keyboard.press('Escape');
  ok(await button('Highlighter').isVisible() && await fits(), 'pen settings still work on the compact bar');
});

await finish();
