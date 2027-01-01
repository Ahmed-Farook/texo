import { O, ok, device, run, side, finish } from './harness.mjs';

const DAY = 86400000;
const li = (text, checked, id) =>
  `<li data-type="taskItem" data-checked="${checked}" data-id="${id}"><label><input type="checkbox"${checked ? ' checked' : ''}><span></span></label><div><p>${text}</p></div></li>`;
const note = (id, title, daysAgo, more = {}) => ({
  id, title, content: `<h1>${title}</h1><p>Some words in ${title}</p>`, plainTextPreview: `Some words in ${title}`, folderId: 'default',
  isPinned: false, createdAt: Date.now() - daysAgo * DAY, updatedAt: Date.now() - daysAgo * DAY, ...more,
});
const list = (id, title, daysAgo, tasks, more = {}) =>
  note(id, title, daysAgo, { folderId: 'checklists', isChecklist: true, content: `<h1>${title}</h1><ul data-type="taskList">${tasks.map(([t, c]) => li(t, c, `${id}-${t}`)).join('')}</ul>`, ...more });

const store = (p, notes) =>
  p.evaluate(async (notes) => {
    const db = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const s = db.transaction('notes', notes ? 'readwrite' : 'readonly').objectStore('notes');
    if (notes) for (const n of notes) s.put(n, n.id);
    const all = await new Promise((r) => { const q = s.getAll(); q.onsuccess = () => r(q.result); });
    db.close();
    return all;
  }, notes);
const saved = async (p, id, test) => {
  for (let i = 0; i < 25; i++) {
    const n = (await store(p)).find((x) => x.id === id);
    if (n && test(n)) return true;
    await p.waitForTimeout(200);
  }
  return false;
};
const open = async (notes, options) => {
  const p = await device(false, options);
  await p.goto(O);
  await p.waitForTimeout(700);
  await store(p, notes);
  await p.reload();
  await p.waitForTimeout(800);
  return p;
};
const wait = (p) => p.waitForTimeout(350);
const seen = (p, text) => p.getByText(text, { exact: true }).locator('visible=true').count();
const isTicked = (id) => (n) => new RegExp(`<li(?=[^>]*data-id="${id}")(?=[^>]*data-checked="true")`).test(n.content);
const title = (p, text) => p.locator('h4').getByText(text, { exact: true }).locator('visible=true').first();

await run('list', async () => {
  const p = await open([note('a', 'Pinned plan', 0, { isPinned: true }), note('b', 'Fresh note', 0), note('c', 'Old note', 30), note('w', 'In a folder', 0, { folderId: 'work' })]);
  for (const heading of ['Pinned', 'Today', 'Older']) ok((await seen(p, heading)) === 1, `${heading} has its heading`);
  await title(p, 'Fresh note').hover();
  await p.getByTitle('Pin note').locator('visible=true').nth(0).waitFor();
  const card = p.locator('.group').filter({ has: p.getByText('Fresh note', { exact: true }) }).last();
  await card.getByTitle('Pin note').click();
  ok(await saved(p, 'b', (n) => n.isPinned), 'the pin button pins');
  ok((await p.locator('[aria-current=true]').count()) === 0, 'without opening the note');
  await title(p, 'Old note').hover();
  await p.locator('.group').filter({ has: p.getByText('Old note', { exact: true }) }).last().getByTitle('Delete note').click();
  ok(await saved(p, 'c', (n) => n.isTrash), 'the delete button deletes');
  await p.getByTitle('Gallery View').click();
  await wait(p);
  await title(p, 'Fresh note').click();
  ok(await p.locator('.ProseMirror').getByText('Some words in Fresh note').locator('visible=true').isVisible(), 'a gallery tile opens its note');
  const folder = p.locator('aside').getByText('Work & Projects');
  ok(await folder.evaluate((e) => e.scrollWidth <= e.clientWidth), 'folder names have room');
  await p.getByTitle('List View').click();
});

await run('checklists', async () => {
  const p = await open([list('new', 'Groceries', 0, [['Milk', false], ['Bread', true]]), list('lock', 'Secret list', 0, [['Hidden task', false]], { isLocked: true })]);
  await side(p, 'Checklists');
  await p.keyboard.press('Escape');
  await wait(p);
  ok((await seen(p, '1 task left')) === 1 && (await p.getByText('Hidden task').count()) === 0, 'counts open tasks and keeps locked ones hidden');
  await p.getByRole('checkbox', { name: 'Milk' }).click();
  ok(await saved(p, 'new', isTicked('new-Milk')), 'a task can be ticked without opening its list');
  ok((await seen(p, 'All done')) >= 1, 'and the count follows');
  await title(p, 'Groceries').click();
  await wait(p);
  ok((await p.getByRole('checkbox', { name: 'Milk' }).count()) === 0 && (await seen(p, 'Completed (2)')) === 1, 'the open list takes its place, up to date');
});

await run('whiteboards', async () => {
  const drawing = JSON.stringify({ type: 'texo-whiteboard', version: 1, background: '#ffffff', files: {}, elements: [{ id: 'r', type: 'rectangle', x: 0, y: 0, width: 90, height: 60, strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeWidth: 2, opacity: 100, angle: 0 }] });
  const p = await open([note('w', 'Floor plan', 0, { drawingStrokes: drawing }), note('x', 'Secret board', 0, { drawingStrokes: drawing, isLocked: true })]);
  await side(p, 'Whiteboards');
  await wait(p);
  ok((await p.locator('[data-board-preview=drawing]').locator('visible=true').count()) === 1, 'boards show what is on them, except locked ones');
  ok(await p.getByTitle('Whiteboards are always shown as pictures').isDisabled(), 'the list button is off here');
});

await run('toolbar', async () => {
  for (const width of [1280, 1000]) {
    const p = await open([note('a', 'Some note', 0)], { viewport: { width, height: 800 } });
    await title(p, 'Some note').click();
    await wait(p);
    const bar = p.getByRole('group', { name: 'Note tools' });
    const all = (await bar.locator('[data-tool]').locator('visible=true').count()) === (await bar.locator('[data-tool]').count());
    const more = await bar.getByRole('button', { name: 'More tools' }).isVisible();
    ok(width < 1280 ? more && !all : all && !more, width < 1280 ? 'a narrow window has More tools' : 'every tool fits at 1280');
    ok(await bar.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'the bar itself is not cut off');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing runs off the page');
    await p.context().close();
  }
});

await finish();
