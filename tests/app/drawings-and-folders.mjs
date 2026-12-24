import { O, ok, device, newNote, sees, run, shots, finish } from './harness.mjs';

const drawing = (p) =>
  p.evaluate(async () => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const notes = await new Promise((r) => { const q = o.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => r(q.result); });
    o.close();
    return Math.max(0, ...notes.map((n) => JSON.parse(n.drawingStrokes || '[]').length));
  });
const strokes = async (p, n) => {
  let now;
  for (let i = 0; i < 20 && (now = await drawing(p)) !== n; i++) await p.waitForTimeout(200);
  return now === n;
};
const line = async (p, y) => {
  await p.mouse.move(700, y);
  await p.mouse.down();
  await p.mouse.move(800, y + 20, { steps: 6 });
  await p.mouse.move(900, y, { steps: 6 });
  await p.mouse.up();
  await p.waitForTimeout(250);
};

await run('drawing-shortcuts', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'Typed text');
  await p.getByRole('button', { name: 'Draw' }).locator('visible=true').click();
  await p.waitForTimeout(400);
  const clear = p.getByRole('button', { name: 'Clear All Drawings' }).locator('visible=true');
  ok(await clear.isDisabled(), 'nothing to clear yet');
  await line(p, 400);
  await line(p, 500);
  await line(p, 600);
  ok(await strokes(p, 3), 'three lines drawn');
  await p.keyboard.press('ControlOrMeta+z');
  await p.keyboard.press('ControlOrMeta+z');
  ok(await strokes(p, 1), 'undo twice');
  await p.keyboard.press('ControlOrMeta+Shift+z');
  ok(await strokes(p, 2), 'redo');
  await p.keyboard.press('Control+y');
  ok(await strokes(p, 3), 'redo with Ctrl+Y');
  ok(await sees(p, 'Typed text'), 'the text is not undone');
  await clear.click();
  await p.getByRole('dialog').waitFor();
  await p.screenshot({ path: shots + 'clear-drawings.png' });
  await p.keyboard.press('Escape');
  ok(!(await p.getByRole('dialog').isVisible()) && (await strokes(p, 3)), 'Escape keeps the drawings and the note open');
  await clear.click();
  await p.getByRole('button', { name: 'Cancel' }).focus();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(700);
  ok(!(await p.getByRole('dialog').isVisible()) && (await strokes(p, 3)), 'Enter on Cancel cancels');
  await clear.click();
  await p.getByRole('button', { name: 'Clear All', exact: true }).last().click();
  ok(await strokes(p, 0), 'clears after confirming');
  await p.keyboard.press('ControlOrMeta+z');
  ok(await strokes(p, 3), 'and that can be undone');
  await p.reload();
  await p.waitForTimeout(800);
  ok(await strokes(p, 3), 'kept after a restart');
});

await run('new-folder-while-moving', async () => {
  for (const isPhone of [false, true]) {
    const p = await device(isPhone);
    await p.goto(O);
    await p.waitForTimeout(700);
    await newNote(p, 'Boxes to pack');
    await p.waitForTimeout(600);
    if (isPhone) await p.goto(O);
    await p.getByRole('button', { name: 'Select', exact: true }).locator('visible=true').last().click();
    await p.getByText(/Boxes to pack/).locator('visible=true').first().click();
    await p.getByRole('button', { name: /^Move/ }).locator('visible=true').first().click();
    await p.getByRole('button', { name: 'New Folder...' }).locator('visible=true').click();
    await p.getByPlaceholder('Folder name...').locator('visible=true').fill('  House move ');
    await p.screenshot({ path: shots + `move-new-folder${isPhone ? '-phone' : ''}.png` });
    await p.keyboard.press('Enter');
    await p.waitForTimeout(700);
    if (isPhone) await p.locator('nav').getByRole('button', { name: 'Folders', exact: true }).click();
    await p.getByText('House move', { exact: true }).locator('visible=true').first().click();
    ok(await sees(p, /Boxes to pack/), `the note is in the new folder (${isPhone ? 'phone' : 'computer'})`);
  }
});

await finish();
