import { O, ok, device, run, tab, shots, finish } from './harness.mjs';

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
  const p = await device(true, options);
  await p.goto(O);
  await p.waitForTimeout(700);
  await store(p, notes);
  await p.reload();
  await p.waitForTimeout(800);
  return p;
};
const wait = (p) => p.waitForTimeout(350);
const seen = (p, text) => p.getByText(text, { exact: true }).locator('visible=true').count();
const back = async (p) => { await p.goBack(); await wait(p); };
const row = (p, title) => p.locator('[data-note-row]').filter({ hasText: title });
const isTicked = (id) => (n) => new RegExp(`<li(?=[^>]*data-id="${id}")(?=[^>]*data-checked="true")`).test(n.content);

await run('current-checklist', async () => {
  const p = await open([
    list('new', 'Groceries', 0, [['Milk', false], ['Eggs', false], ['Bread', true]]),
    list('old', 'Packing', 2, [['Socks', false], ['Passport', true]]),
    list('lock', 'Secret list', 1, [['Hidden task', false]], { isLocked: true }),
  ]);
  await tab(p, 'Checklists');
  await wait(p);
  ok((await seen(p, '3 tasks left')) === 1, 'the title counts open tasks, without locked lists');
  ok((await seen(p, 'Hidden task')) === 0 && (await p.getByText(/Next: Hidden/).count()) === 0, 'locked lists keep their tasks to themselves');
  const box = (name) => p.getByRole('checkbox', { name });
  const before = await box('Milk').boundingBox();
  await box('Milk').click();
  await wait(p);
  ok((await box('Milk').getAttribute('aria-checked')) === 'true' && Math.abs((await box('Milk').boundingBox()).y - before.y) < 1, 'a ticked task stays in place');
  ok((await seen(p, '2 tasks left')) === 1 && (await p.locator('nav').isVisible()), 'the count follows and the list stays closed');
  ok(await saved(p, 'new', isTicked('new-Milk')), 'the tick is saved');
  await box('Milk').click();
  await wait(p);
  ok(await saved(p, 'new', (n) => !isTicked('new-Milk')(n)), 'and can be undone');
  await box('Eggs').click();
  ok(await saved(p, 'new', isTicked('new-Eggs')), 'another tick is saved');
  await p.reload();
  await p.waitForTimeout(800);
  await tab(p, 'Checklists');
  await wait(p);
  ok((await box('Eggs').getAttribute('aria-checked')) === 'true', 'ticks are there after a restart');
  await p.getByRole('heading', { name: 'Groceries' }).click();
  await wait(p);
  ok(!(await p.locator('nav').isVisible()) && (await p.locator('.checklist-editor, textarea').locator('visible=true').count()) > 0, 'tapping its name opens it');
});

await run('pinned-and-search', async () => {
  const p = await open([
    note('a', 'Alpha', 0), note('b', 'Bravo', 1), note('c', 'Charlie', 3), note('d', 'Delta', 30), note('e', 'Echo', 0, { isTrash: true, folderId: 'trash' }),
  ]);
  for (const t of ['Today', 'Yesterday', 'Older']) ok((await p.getByRole('heading', { name: t, exact: true }).count()) === 1, `group: ${t}`);
  await p.getByText('Bravo', { exact: true }).locator('visible=true').click();
  await p.getByRole('button', { name: /Note options/ }).click();
  await p.getByRole('menuitem', { name: 'Pin', exact: true }).click();
  ok(await saved(p, 'b', (n) => n.isPinned), 'pins from the note menu');
  await p.locator('header button').first().click();
  await wait(p);
  ok((await row(p, 'Bravo').count()) === 0 && (await seen(p, 'Bravo')) === 1, 'a pinned note moves to the cards');
  await p.getByText('Bravo', { exact: true }).locator('visible=true').click();
  await p.getByRole('button', { name: /Note options/ }).click();
  await p.getByRole('menuitem', { name: 'Unpin' }).click();
  await p.locator('header button').first().click();
  await wait(p);
  ok((await row(p, 'Bravo').count()) === 1, 'and back when unpinned');

  const field = p.getByPlaceholder('Search all notes...').locator('visible=true');
  await p.getByRole('button', { name: 'Search', exact: true }).click();
  await wait(p);
  ok(await field.evaluate((e) => e === document.activeElement), 'search opens ready to type');
  await back(p);
  ok((await field.count()) === 0 && (await p.getByRole('heading', { name: 'Notes', exact: true }).isVisible()), 'Back closes empty search');
  await p.getByRole('button', { name: 'Search', exact: true }).click();
  await field.fill('delta');
  await wait(p);
  ok((await p.locator('[data-note-row]').count()) === 1, 'finds the note');
  await row(p, 'Delta').click();
  await wait(p);
  await back(p);
  ok((await field.inputValue()) === 'delta', 'the search is still there after opening a result');
  await p.getByRole('button', { name: 'Close search' }).click();
  await wait(p);
  ok((await p.locator('[data-note-row]').count()) > 3, 'closing it shows every note');
  await tab(p, 'Folders');
  await p.getByRole('button', { name: 'Search', exact: true }).click();
  await field.fill('charlie');
  await wait(p);
  ok((await row(p, 'Charlie').count()) === 1, 'search works from Folders');
  await field.fill('zzz');
  await wait(p);
  ok((await p.getByText(/No notes matching/).locator('visible=true').count()) === 1, 'says when nothing is found');
});

await run('gestures', async () => {
  const p = await open([note('a', 'Alpha', 0), note('b', 'Bravo', 0), note('c', 'Charlie', 1)]);
  const cdp = await p.context().newCDPSession(p);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const swipe = async (title, by) => {
    const b = await row(p, title).boundingBox();
    const x = b.x + b.width / 2 - by / 2, y = b.y + b.height / 2;
    await touch('touchStart', x, y);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', x + (by * i) / 12, y); await p.waitForTimeout(16); }
    await touch('touchEnd');
    await p.waitForTimeout(600);
  };
  await swipe('Alpha', -260);
  ok(await saved(p, 'a', (n) => n.isTrash || n.folderId === 'trash'), 'swiping left deletes');
  await swipe('Bravo', 260);
  ok(await saved(p, 'b', (n) => n.isPinned), 'swiping right pins');
  const b = await row(p, 'Charlie').boundingBox();
  await touch('touchStart', b.x + 80, b.y + 20);
  await p.waitForTimeout(900);
  await touch('touchEnd');
  await wait(p);
  ok((await p.getByText(/1 Selected/i).locator('visible=true').count()) === 1, 'holding selects');
  await p.screenshot({ path: shots + 'design-select.png' });
  await p.getByRole('button', { name: 'Done' }).locator('visible=true').click();
  await wait(p);
  ok(await p.locator('nav').isVisible(), 'and Done brings the bar back');
});

// Nothing may stick out or hide behind the bar, on small, large and sideways phones
const fitsOn = (name, width, height) => async () => {
  const long = 'A very long title that can never fit on one line of a phone';
  const p = await open(
    [note('a', long, 0, { isPinned: true, folderId: 'work' }), note('b', long, 0), ...Array.from({ length: 12 }, (_, i) => note(`n${i}`, `Note ${i}`, 20)), list('l', long, 0, [[long, false], ['Short', true]])],
    { viewport: { width, height } }
  );
  const fits = async (page) => {
    const wide = await p.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > innerWidth) bad.push('page');
      for (const e of document.querySelectorAll('button,h1,h4,input')) {
        const r = e.getBoundingClientRect();
        if (!r.width || e.closest('.overflow-x-auto')) continue;
        if (r.left < -1 || r.right > innerWidth + 1) bad.push(e.textContent.slice(0, 30) || e.getAttribute('aria-label'));
      }
      return bad;
    });
    ok(wide.length === 0, `${page} fits: ${wide.join(', ')}`);
  };
  const bar = await p.locator('nav').boundingBox();
  const last = p.locator('[data-note-row]').last();
  await last.evaluate((e) => { let s = e; while (s && getComputedStyle(s).overflowY !== 'auto') s = s.parentElement; s.scrollTop = 1e6; });
  await wait(p);
  const end = await p.locator('[data-note-row]').last().boundingBox();
  ok(end.y + end.height <= bar.y, 'the last note clears the bar');
  for (const t of ['Notes', 'Checklists', 'Whiteboards', 'Folders']) { await tab(p, t); await wait(p); await fits(t); }
  await p.getByRole('button', { name: /^Settings/ }).locator('visible=true').click();
  await wait(p);
  await fits('Settings');
  await tab(p, 'Notes');
  await row(p, long).first().click();
  await wait(p);
  await fits('a note');
  await p.screenshot({ path: shots + `design-${name}.png` });
};
await run('fits-small', fitsOn('small', 320, 568));
await run('fits-large', fitsOn('large', 430, 932));
await run('fits-wide', fitsOn('wide', 844, 390));
await finish();
