// Zooming in leaves the page fewer pixels, so a smaller window stands in for it.
import { O, device, finish, ok, run } from './harness.mjs';

const visible = (p, q) => p.locator(q).locator('visible=true');
const bar = (p) => p.getByRole('group', { name: 'Note tools' });
const more = (p) => bar(p).getByRole('button', { name: 'More tools' });
const menu = (p) => p.getByRole('menu', { name: 'More tools' });
const editor = (p) => visible(p, '.ProseMirror').first();

async function open(width, height, { list, phone = false } = {}) {
  const p = await device(phone, { viewport: { width, height } });
  p.setDefaultTimeout(6000);
  if (list) await p.addInitScript((w) => localStorage.setItem('texo_notes_list_width', w), String(list));
  await p.goto(O);
  await p.getByRole('button', { name: /^new note$/i }).locator('visible=true').first().click();
  await bar(p).waitFor();
  await p.waitForTimeout(500);
  return p;
}
/** Which tools are in the bar, and whether all of it is on the screen */
const look = (p) =>
  bar(p).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const shown = [...el.querySelectorAll('button')].filter((b) => b.offsetParent && getComputedStyle(b).visibility === 'visible');
    return {
      shown: shown.map((b) => b.dataset.tool).filter(Boolean),
      all: [...el.querySelectorAll('[data-tool]')].map((b) => b.dataset.tool),
      fits: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1 &&
        shown.every((b) => b.getBoundingClientRect().left >= r.left && b.getBoundingClientRect().right <= r.right + 0.5),
    };
  });
const onScreen = async (p, box) => {
  const b = await box.boundingBox();
  const v = p.viewportSize();
  return b && b.x >= 0 && b.y >= 0 && b.x + b.width <= v.width && b.y + b.height <= v.height;
};

await run('every-size', async () => {
  const sizes = [[1440, 860], [1440, 860, 520], [1280, 800, 520], [1152, 688], [960, 573], [960, 573, 520], [823, 491], [823, 491, 520], [768, 600, 520], [720, 430], [480, 287], [288, 172]];
  for (const [w, h, list] of sizes) {
    const p = await open(w, h, { list });
    const now = await look(p);
    let inMenu = 0;
    if (now.shown.length < now.all.length) {
      await more(p).click();
      inMenu = await menu(p).locator('button').count();
      ok(await onScreen(p, menu(p)), `${w}x${h}${list ? ' wide list' : ''}: the menu fits the window`);
    }
    ok(now.fits && now.shown.length + inMenu === now.all.length && now.all.length === 19,
      `${w}x${h}${list ? ' wide list' : ''}: all tools within reach (${now.shown.length} in the bar, ${inMenu} in the menu)`);
    await p.context().close();
  }
});

await run('menu', async () => {
  const p = await open(960, 573);
  await editor(p).click();
  await p.keyboard.press('ControlOrMeta+End');
  await p.keyboard.type('some words');
  for (let i = 0; i < 5; i++) await p.keyboard.press('Shift+ArrowLeft');
  await more(p).click();
  await menu(p).getByText('Strikethrough').click();
  ok((await visible(p, '.ProseMirror s').innerText()) === 'words' && !(await menu(p).isVisible()), 'a tool in the menu works on the selected text and closes the menu');
  await more(p).click();
  ok((await menu(p).getByRole('menuitemcheckbox', { name: 'Strikethrough' }).getAttribute('aria-checked')) === 'true', 'the menu shows what is on');
  await p.keyboard.press('Escape');
  ok(!(await menu(p).isVisible()) && (await editor(p).isVisible()), 'Escape closes the menu, not the note');

  await more(p).focus();
  await p.keyboard.press('Enter');
  await menu(p).waitFor();
  await p.keyboard.press('End');
  ok(await menu(p).locator('button').last().evaluate((b) => b === document.activeElement), 'the arrow keys reach the whole menu');
  await p.keyboard.press('Escape');
  ok(await more(p).evaluate((b) => b === document.activeElement), 'and Escape goes back to the button');

  await more(p).click();
  await p.mouse.click(700, 520);
  ok(!(await menu(p).isVisible()), 'a click elsewhere closes it');
  await p.setViewportSize({ width: 1440, height: 860 });
  await p.waitForTimeout(300);
  ok(!(await more(p).isVisible()) && (await look(p)).fits, 'with room for everything there is no More tools');
});

await run('table', async () => {
  const p = await open(1280, 800);
  await bar(p).getByRole('button', { name: /^Insert Table/ }).click();
  await bar(p).getByRole('button', { name: 'Add Row Below' }).click();
  await bar(p).getByRole('button', { name: 'Add Column Right' }).click();
  ok((await visible(p, '.ProseMirror tr').count()) === 4 && (await visible(p, '.ProseMirror th').count()) === 4, 'the table tools work');
  const now = await look(p);
  ok(now.fits && ['undo', 'redo', 'bold', 'h1'].every((t) => now.shown.includes(t)), 'and the usual tools stay in the bar');
  ok(await bar(p).getByRole('button', { name: 'Draw', exact: true }).isVisible(), 'Draw too');
});

await run('crossing', async () => {
  const p = await open(1280, 800);
  await editor(p).click();
  await p.keyboard.press('ControlOrMeta+End');
  await p.keyboard.type('hello world');
  for (let i = 0; i < 5; i++) await p.keyboard.press('Shift+ArrowLeft');
  await p.setViewportSize({ width: 700, height: 700 });
  await p.waitForTimeout(500);
  ok((await p.evaluate(() => getSelection().toString())) === 'world', 'zooming to the phone layout keeps the selection');
  await bar(p).getByRole('button', { name: 'Undo' }).click();
  ok(!(await editor(p).innerText()).includes('hello world'), 'and undo');
  await p.getByRole('button', { name: 'Draw', exact: true }).locator('visible=true').last().click();
  await bar(p).getByTitle(/^Pen \(/).waitFor();
  await p.setViewportSize({ width: 1280, height: 800 });
  ok(await bar(p).getByTitle(/^Pen \(/).isVisible(), 'zooming out keeps drawing mode');
  await p.setViewportSize({ width: 700, height: 700 });
  ok(await bar(p).getByTitle(/^Pen \(/).isVisible(), 'and so does zooming in');
  ok((await p.locator('.ProseMirror').count()) === 1, 'there is only one editor');
});

await run('pen-options', async () => {
  for (const [w, h] of [[1280, 800], [823, 491], [480, 287], [288, 172]]) {
    const p = await open(w, h);
    await p.getByRole('button', { name: 'Draw', exact: true }).locator('visible=true').last().click();
    await bar(p).getByTitle(/^Pen \(/).click();
    const blue = p.getByTitle('Cobalt Blue');
    ok(await onScreen(p, p.locator('div.fixed, div[style*="fixed"]').filter({ has: blue }).last()), `${w}x${h}: the pen options fit the window`);
    await blue.click();
    await p.getByText('Broad', { exact: true }).click();
    await p.keyboard.press('Escape');
    ok(!(await blue.isVisible()) && (await look(p)).fits && (await bar(p).getByTitle(/^Eraser/).isVisible()), `${w}x${h}: Escape closes only the options`);
    await p.context().close();
  }
});

await run('phone', async () => {
  const p = await open(390, 844, { phone: true });
  ok(!(await more(p).isVisible()), 'on a phone you still swipe the bar');
  const now = await look(p);
  ok(now.shown.length === now.all.length, 'with every tool in it');
  await p.getByRole('button', { name: 'Draw', exact: true }).locator('visible=true').last().tap();
  await bar(p).getByTitle(/^Pen \(/).tap();
  await p.getByTitle('Cobalt Blue').waitFor();
  await p.goBack();
  ok(!(await p.getByTitle('Cobalt Blue').isVisible()) && (await bar(p).isVisible()), 'Back closes the pen options first');
});

await finish();
