import JSZip from 'jszip';
import { O, fs, db, addUser, ok, device, signIn, guestNo, newNote, sees, closeAuth, run, boards, rect, side, tab, shots, finish } from './harness.mjs';

const settings = (p) => p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
const exportAll = async (p) => {
  const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /^Export all notes/ }).click()]);
  const file = shots + `${Math.random().toString(36).slice(2)}-${download.suggestedFilename()}`;
  await download.saveAs(file);
  return { file, name: download.suggestedFilename(), zip: await JSZip.loadAsync(fs.readFileSync(file)) };
};
const importFile = async (p, file) => {
  await p.locator('[role=dialog] input[type=file], section input[type=file]').first().setInputFiles(file);
  await p.waitForTimeout(900);
};
const read = async (zip) => {
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const notes = [];
  for (const n of names.filter((x) => /texo-backup\/notes\//.test(x))) notes.push(JSON.parse(await zip.files[n].async('string')));
  return { names, notes, all: (await Promise.all(names.map((n) => zip.files[n].async('string')))).join('\n') };
};
const put = (p, notes, folders) =>
  p.evaluate(async ([notes, folders]) => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const tx = o.transaction(['notes', 'kv'], 'readwrite');
    for (const n of notes) tx.objectStore('notes').put(n, n.id);
    if (folders) {
      const kv = tx.objectStore('kv');
      kv.getAllKeys().onsuccess = (e) => { const k = e.target.result.find((x) => /folders/.test(String(x))); if (k) kv.put(folders, k); };
    }
    await new Promise((r) => (tx.oncomplete = r));
    o.close();
  }, [notes, folders]);
const T0 = Date.now() - 86400000 * 3;
const base = { folderId: 'default', isPinned: false, isTrash: false, isChecklist: false, createdAt: T0, updatedAt: T0, plainTextPreview: '' };
const NOTES = [
  { ...base, id: 'n1', title: 'Trip/plan', content: '<h1>Trip/plan</h1><p>Pack the <strong>red</strong> tent</p>', folderId: 'work', isPinned: true, plainTextPreview: 'Pack the red tent' },
  { ...base, id: 'n2', title: 'Trip/plan', content: '<h1>Trip/plan</h1><p>Second one</p>' },
  { ...base, id: 'n3', title: 'Shopping', isChecklist: true, folderId: 'checklists', content: '<h1>Shopping</h1><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked><span></span></label><div><p>Milk</p></div></li></ul>' },
  { ...base, id: 'n4', title: 'Thrown away', content: '<h1>Thrown away</h1><p>binned text</p>', isTrash: true, deletedAt: Date.now() },
  { ...base, id: 'n5', title: 'Earlier lock', content: '<h1>Earlier lock</h1><p>Zanzibar</p>', plainTextPreview: 'Zanzibar', isLocked: true, passwordHash: 'x' },
];

await run('roundtrip', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await put(p, NOTES);
  await p.reload();
  await p.waitForTimeout(700);
  // A board and a locked note, made in the app
  await side(p, 'Whiteboards');
  await p.getByRole('button', { name: 'Create a whiteboard' }).click();
  await rect(p, 300, 200);
  await p.waitForTimeout(1200);
  await side(p, 'Notes');
  await newNote(p, 'Secret plan hidden-words');
  await p.waitForTimeout(500);
  await p.getByTitle(/^Lock/).first().click();
  await p.getByPlaceholder('Enter password...', { exact: true }).fill('note-password');
  await p.getByPlaceholder('Re-enter password...').fill('note-password');
  await p.getByRole('button', { name: 'Lock Note', exact: true }).last().click();
  await p.waitForTimeout(2500);

  await settings(p);
  const { file, name, zip } = await exportAll(p);
  ok(/^texo-all-notes-\d{4}-\d\d-\d\d\.zip$/.test(name), 'file name');
  const { names, notes, all } = await read(zip);
  ok(notes.length === 5, `5 notes in the file (${notes.length})`);
  ok(names.includes('Notes/Work & Projects/Trip_plan.html') && names.includes('Notes/Notes/Trip_plan.html'), 'copies to read, by folder');
  ok(names.includes('Notes/Checklists/Shopping.html') && names.some((n) => /^Notes\/Whiteboards\/.*\.png$/.test(n)), 'checklists and whiteboards too');
  ok(notes.some((n) => n.isLocked) && !all.includes('hidden-words'), 'locked text is not readable');
  ok(!all.includes('Zanzibar') && !all.includes('passwordHash'), 'a note not encrypted yet is left out');
  ok(!all.includes('binned text'), 'Recently Deleted is left out');
  ok(await sees(p, /5 notes exported\. 1 locked note was left out/), 'says what was left out');
  await p.waitForTimeout(300);
  await p.screenshot({ path: shots + 'export.png' });

  await importFile(p, file);
  ok(await sees(p, '0 notes added, 5 already here'), 'importing it here adds nothing');

  // Another device, whose folder with the same name has another id
  const q = await device(true);
  await q.goto(O);
  await q.waitForTimeout(700);
  await tab(q, 'Notes');
  await settings(q);
  await q.waitForTimeout(400);
  await q.screenshot({ path: shots + 'export-phone.png' });
  await importFile(q, file);
  ok(await sees(q, '5 notes added'), 'a new device gets all of them');
  await importFile(q, file);
  ok(await sees(q, '0 notes added, 5 already here'), 'a second time adds nothing');
  const again = await read((await exportAll(q)).zip);
  const strip = (l) => l.map(({ id, ...n }) => JSON.stringify(Object.entries(n).sort())).sort().join('\n');
  ok(strip(again.notes) === strip(notes), 'everything about them is the same');
  ok(!again.notes.some((n) => notes.some((m) => m.id === n.id)), 'under new ids');
  await q.reload();
  await q.waitForTimeout(900);
  await q.getByText('New Note', { exact: true }).locator('visible=true').first().click();
  await q.getByPlaceholder('Password', { exact: true }).locator('visible=true').fill('note-password');
  await q.getByRole('button', { name: 'Unlock Note' }).locator('visible=true').click();
  ok(await sees(q, /hidden-words/), 'the locked note opens with its password');
});

await run('account', async () => {
  const u = addUser('e@t.co', 'password-one');
  const zip = new JSZip();
  // As zipped again by a Mac: one folder deeper
  const at = 'texo-all-notes/texo-backup/';
  zip.file(at + 'index.json', JSON.stringify({ type: 'texo-backup', v: 1, count: 4, folders: [{ id: 'f-old', name: 'Recipes' }] }));
  zip.file(at + 'notes/00001.json', JSON.stringify({ ...base, id: 'r1', title: 'Soup', content: '<h1>Soup</h1><p>Leek</p>', folderId: 'f-old' }));
  zip.file(at + 'notes/00002.json', '{"broken');
  zip.file(at + 'notes/00003.json', JSON.stringify({ ...base, id: 'r3', title: 'Lost folder', content: '<h1>Lost folder</h1><p>x</p>', folderId: 'gone', updatedAt: Date.now() * 2, isLocked: true, isPurged: true }));
  zip.file('texo-all-notes/Notes/Recipes/Soup.html', '<h1>Soup</h1>');
  const file = shots + 'rezipped.zip';
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));

  const p = await device();
  await signIn(p, u.email, 'password-one');
  await guestNo(p);
  await closeAuth(p);
  await settings(p);
  await importFile(p, file);
  ok(await sees(p, "2 notes added, 2 couldn't be read"), 'the readable notes are added, the rest is reported');
  await p.waitForTimeout(1500);
  const mine = boards(u).filter((n) => !/welcome/.test(n.id));
  ok(mine.length === 2 && mine.every((n) => n.content.startsWith('enc:')), `synced, encrypted (${mine.length})`);
  ok(mine.every((n) => n.updated_at <= Date.now()), 'no time in the future');
  ok(db.folders.some((f) => f.user_id === u.id), 'with their folder');
  const q = await device();
  await signIn(q, u.email, 'password-one');
  await guestNo(q);
  await closeAuth(q);
  await q.locator('aside').getByText('Recipes').click();
  ok(await sees(q, 'Soup'), 'another device has the note in its folder');

  const other = shots + 'not-notes.zip';
  fs.writeFileSync(other, await new JSZip().file('a.bin', 'x').generateAsync({ type: 'nodebuffer' }));
  await importFile(p, other);
  ok(await sees(p, 'No notes found in that file'), 'says so if a file has no notes');
  fs.writeFileSync(shots + 'plain.md', '# Plain file\n\nstill imports');
  await importFile(p, shots + 'plain.md');
  ok(await sees(p, 'still imports'), 'other files import as before');
});
await finish();
