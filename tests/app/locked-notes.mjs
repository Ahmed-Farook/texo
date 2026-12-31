import { O, db, addUser, ok, device, signIn, guestNo, newNote, run, boards, canvas, rect, scene, side, tab, shots, finish } from './harness.mjs';
import crypto from 'crypto';

const NOTE_PW = 'garden-gate-7';
const SECRET = 'Zanzibar treasure map';
const sees = (p, text) =>
  p.getByText(text).locator('visible=true').first().waitFor({ timeout: 7000 }).then(() => true, () => false);
const lockScreen = (p) => p.getByText('This note is locked').locator('visible=true');

async function lock(p, password = NOTE_PW) {
  await p.getByTitle('Lock note with password').click();
  await p.getByPlaceholder('Enter password...', { exact: true }).fill(password);
  await p.getByPlaceholder('Re-enter password...').fill(password);
  await p.getByRole('button', { name: 'Lock Note', exact: true }).last().click();
  await lockScreen(p).waitFor();
}
async function open(p, password = NOTE_PW) {
  await p.getByPlaceholder('Password', { exact: true }).locator('visible=true').fill(password);
  await p.keyboard.press('Enter');
}
async function write(p, title, body) {
  await p.locator('header').getByRole('button', { name: 'New Note' }).click();
  await p.waitForTimeout(500);
  await p.locator('.ProseMirror h1').locator('visible=true').first().click({ clickCount: 3 });
  await p.keyboard.type(title);
  await p.keyboard.press('Enter');
  await p.keyboard.type(body);
  await p.waitForTimeout(2500);
}
const type = async (p, text) => {
  await p.locator('.ProseMirror p').locator('visible=true').first().click();
  await p.keyboard.press('End');
  await p.keyboard.type(text);
  await p.waitForTimeout(1500);
};
/** Everything saved on this device, in any form, plus what the account's own key opens in the cloud. */
async function stored(p) {
  const local = await scene(p);
  const cloud = await p.evaluate(async (rows) => {
    const name = Object.keys(localStorage).find((k) => k.startsWith('apple_notes_e2ee_'));
    if (!name) return '';
    const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', bytes(localStorage.getItem(name)), 'AES-GCM', false, ['decrypt']);
    const out = [];
    for (const text of rows) {
      const [iv, data] = text.slice(7).split(':');
      out.push(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv) }, key, bytes(data))));
    }
    return out.join('');
  }, db.notes.flatMap((n) => Object.values(n).filter((v) => typeof v === 'string' && v.startsWith('enc:v1:'))));
  return { local, cloud };
}

await run('note', async () => {
  const u = addUser('lock@t.co', 'oldpass1');
  const p = await device();
  await signIn(p, u.email, 'oldpass1');
  await guestNo(p);
  await write(p, 'Island plan', SECRET);
  ok((await stored(p)).local.includes(SECRET), 'the check finds the text while the note is unlocked');

  await p.getByTitle('Lock note with password').click();
  ok(await sees(p, "Don't forget this password"), 'locking warns about forgetting the password');
  await p.screenshot({ path: shots + 'lock-warning.png' });
  await p.getByPlaceholder('Enter password...', { exact: true }).fill('abc');
  await p.getByPlaceholder('Re-enter password...').fill('abc');
  await p.getByRole('button', { name: 'Lock Note', exact: true }).last().click();
  ok(await sees(p, 'Use at least 6 characters'), 'a very short password is refused');
  await p.getByRole('button', { name: 'Cancel' }).click();

  await lock(p);
  await p.waitForTimeout(2500);
  let s = await stored(p);
  ok(!s.local.includes('Zanzibar'), 'nothing readable is left on the device');
  ok(s.cloud.length > 0 && !s.cloud.includes('Zanzibar'), 'nor in the cloud, even with the account key');
  await p.reload();
  await p.waitForTimeout(1200);
  ok(!(await stored(p)).local.includes('Zanzibar'), 'nor after a restart');
  await p.getByPlaceholder('Search all notes...').locator('visible=true').fill('Zanzibar');
  await p.waitForTimeout(400);
  ok((await p.locator('h4').locator('visible=true').count()) === 0, "search doesn't reveal it");
  await p.getByPlaceholder('Search all notes...').locator('visible=true').fill('');

  await p.locator('h4').getByText('Island plan').first().click();
  await open(p, 'wrong-password');
  ok(await sees(p, 'Incorrect password'), 'a wrong password is refused');
  await p.screenshot({ path: shots + 'lock-screen.png' });
  await open(p);
  ok(await sees(p, SECRET), 'the right one opens it');
  await type(p, ' under the palm');
  await p.waitForTimeout(1500);
  s = await stored(p);
  ok(await sees(p, 'under the palm'), 'it can be edited');
  ok(!s.local.includes('palm') && !s.cloud.includes('palm'), 'edits are encrypted too');

  const q = await device();
  await signIn(q, u.email, 'oldpass1');
  await guestNo(q);
  await q.locator('h4').getByText('Island plan').first().click();
  ok(await lockScreen(q).isVisible(), 'another device shows it locked');
  await open(q);
  ok(await sees(q, 'under the palm'), 'and opens it with the edits');

  await p.getByTitle(/Note is unlocked/).click();
  await p.getByRole('button', { name: 'Lock Note Now' }).click();
  ok(await lockScreen(p).isVisible(), 'locks again at once');
  await open(p);
  await p.getByTitle(/Note is unlocked/).click();
  await p.getByRole('button', { name: 'Remove Lock' }).click();
  await p.getByPlaceholder('Enter password...', { exact: true }).fill(NOTE_PW);
  await p.getByRole('button', { name: 'Remove Lock' }).last().click();
  await p.waitForTimeout(1500);
  await p.reload();
  await p.waitForTimeout(1200);
  await p.locator('h4').getByText('Island plan').first().click();
  ok(await sees(p, 'under the palm'), 'removing the lock gives the note back');
});

await run('earlier-lock', async () => {
  // Locked by a version before v0.4.5: readable, with a fast hash of the password
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(900);
  await write(p, 'Diary', SECRET);
  const id = await p.evaluate(async () => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const store = o.transaction('notes', 'readwrite').objectStore('notes');
    const all = await new Promise((r) => { const q = store.getAll(); q.onsuccess = () => r(q.result); });
    o.close();
    return all.find((n) => n.content.includes('Zanzibar')).id;
  });
  // How v0.4.4 made its hash, taken from the app's source so this can't drift
  const src = (await import('fs')).readFileSync(new URL('../../src/store/NotesContext.tsx', import.meta.url), 'utf8');
  const recipe = src.match(/async function hashNotePassword[\s\S]*?\n}/)[0];
  const salted = recipe.match(/encode\(([^)]*)\)/)[1];
  const text = new Function('password', 'salt', `return ${salted}`)('old-pin', id);
  const hash = crypto.createHash('sha256').update(text).digest('hex');
  await p.evaluate(async ([id, hash]) => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const tx = o.transaction('notes', 'readwrite');
    const q = tx.objectStore('notes').get(id);
    q.onsuccess = () => tx.objectStore('notes').put({ ...q.result, isLocked: true, passwordHash: hash }, id);
    await new Promise((r) => (tx.oncomplete = r));
    o.close();
  }, [id, hash]);
  await p.reload();
  await p.waitForTimeout(1200);
  await p.locator('h4').getByText('Diary').first().click();
  ok(await lockScreen(p).isVisible(), 'a note locked by an earlier version is still locked');
  await open(p, 'old-pin');
  ok(await sees(p, SECRET), 'and opens with its password');
  await p.waitForTimeout(1500);
  ok(!(await stored(p)).local.includes('Zanzibar'), 'from then on it is encrypted');
  await p.reload();
  await p.waitForTimeout(1200);
  await p.locator('h4').getByText('Diary').first().click();
  await open(p, 'old-pin');
  ok(await sees(p, SECRET), 'and opens again after a restart');
});

await run('sections', async () => {
  const u = addUser('kinds@t.co', 'oldpass1');
  const p = await device();
  await signIn(p, u.email, 'oldpass1');
  await guestNo(p);
  await side(p, 'Checklists');
  await p.getByRole('button', { name: 'Create a checklist' }).click();
  const task = p.locator('[data-checklist-editor] textarea').locator('visible=true').last();
  await task.click();
  await p.keyboard.type('Zanzibar tickets');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(2500);
  ok((await stored(p)).local.includes('Zanzibar'), 'the task is saved before locking');
  await lock(p);
  await p.waitForTimeout(2500);
  const s = await stored(p);
  ok(!s.local.includes('Zanzibar') && !s.cloud.includes('Zanzibar'), 'a locked checklist leaves nothing readable');
  await p.reload();
  await p.waitForTimeout(1200);
  await side(p, 'Checklists');
  await p.locator('h4').getByText('To-Do List').first().click();
  await open(p);
  await p.waitForTimeout(700);
  ok((await p.locator('[data-checklist-editor] textarea').locator('visible=true').last().inputValue()) === 'Zanzibar tickets', 'it stays in Checklists and opens as one');
  await p.getByLabel('Mark task as completed').locator('visible=true').last().click();
  await p.waitForTimeout(2000);

  await side(p, 'Whiteboards');
  await p.getByRole('button', { name: 'Create a whiteboard' }).click();
  await rect(p, 300, 200);
  await p.waitForTimeout(1500);
  await p.keyboard.press('Escape');
  await lock(p);
  ok((await p.locator('.excalidraw').count()) === 0, 'a locked board is hidden');
  await p.reload();
  await p.waitForTimeout(1200);
  await side(p, 'Whiteboards');
  await p.locator('h4').getByText('Whiteboard', { exact: true }).first().click();
  await open(p);
  await canvas(p);
  await rect(p, 300, 450);
  await side(p, 'Notes'); // Leaving at once must not lose the last shape
  await p.waitForTimeout(2500);

  const q = await device();
  await signIn(q, u.email, 'oldpass1');
  await guestNo(q);
  await side(q, 'Whiteboards');
  await q.locator('h4').getByText('Whiteboard', { exact: true }).first().click();
  await open(q);
  await canvas(q);
  await q.waitForTimeout(600);
  await q.getByTitle(/Note is unlocked/).click();
  await q.getByRole('button', { name: 'Remove Lock' }).click();
  await q.getByPlaceholder('Enter password...', { exact: true }).fill(NOTE_PW);
  await q.getByRole('button', { name: 'Remove Lock' }).last().click();
  await q.waitForTimeout(2000);
  // Counted in the note and in its backup copy
  const shapes = (await scene(q)).match(/\\"type\\":\\"rectangle\\"/g)?.length;
  ok(shapes === 4, 'both shapes reached the other computer: ' + shapes);
  ok(boards(u).length >= 2, 'both notes are in the cloud');
});

await run('two-devices', async () => {
  const u = addUser('two@t.co', 'oldpass1');
  const p = await device();
  await signIn(p, u.email, 'oldpass1');
  await guestNo(p);
  await write(p, 'Shared plan', 'Written on the first computer');
  await lock(p);
  await p.waitForTimeout(1500);
  await open(p);
  const q = await device();
  await signIn(q, u.email, 'oldpass1');
  await guestNo(q);
  await q.locator('h4').getByText('Shared plan').first().click();
  await open(q);
  await sees(q, 'Shared plan');
  await type(q, ' from the second computer');
  await q.waitForTimeout(1500);
  await p.reload(); // Syncs on start
  await p.waitForTimeout(2500);
  await p.locator('h4').getByText('Shared plan').first().click();
  await open(p);
  ok(await sees(p, 'from the second computer'), 'edits of a locked note reach the other computer');
});

await run('history', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(900);
  await write(p, 'Essay', 'The first paragraph is long enough to be worth keeping for later.');
  await p.locator('.ProseMirror p').locator('visible=true').last().click({ clickCount: 3 });
  await p.keyboard.type('Gone');
  await p.waitForTimeout(1500);
  await p.getByTitle('Version history').click();
  const row = p.getByRole('dialog', { name: 'Version history' }).getByText('first paragraph').first();
  ok(await row.waitFor().then(() => true, () => false), 'a big deletion keeps the version before it');
  await p.screenshot({ path: shots + 'history.png' });
  await row.click();
  await p.waitForTimeout(300);
  await p.screenshot({ path: shots + 'history-version.png' });
  await p.getByRole('button', { name: 'Restore this version' }).click();
  await p.waitForTimeout(1200);
  ok(await p.locator('.ProseMirror').locator('visible=true').first().innerText().then((t) => t.includes('worth keeping') && !t.includes('Gone')), 'restoring brings it back');
  await p.getByTitle('Version history').click();
  ok(await sees(p, 'Gone'), 'and restoring can be undone');
  await p.getByRole('button', { name: 'Close' }).last().click();
  await lock(p);
  await p.waitForTimeout(1500);
  ok(!(await stored(p)).local.includes('worth keeping'), 'locking removes the readable versions');
  ok((await p.getByTitle('Version history').count()) === 0, 'and hides the history');
});

await run('phone', async () => {
  const p = await device(true);
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'Phone secret');
  const menu = () => p.getByRole('button', { name: /Note options/ }).click();
  await menu();
  ok(await p.getByRole('menuitem', { name: 'Version history' }).isVisible(), 'phone menu has the history');
  await p.getByRole('menuitem', { name: 'Lock' }).click();
  await p.getByPlaceholder('Enter password...', { exact: true }).fill(NOTE_PW);
  await p.getByPlaceholder('Re-enter password...').fill(NOTE_PW);
  await p.waitForTimeout(500);
  await p.screenshot({ path: shots + 'lock-phone.png' });
  await p.getByRole('button', { name: 'Lock Note', exact: true }).last().click();
  await lockScreen(p).waitFor();
  await menu();
  ok((await p.getByRole('menuitem', { name: 'Version history' }).count()) === 0, 'not while locked');
  await p.keyboard.press('Escape');
  await p.getByTitle('Share read-only public web link').click();
  await p.waitForTimeout(400);
  await p.screenshot({ path: shots + 'share-locked.png' });
  ok(await sees(p, 'Enter Password'), 'sharing a locked note asks for its password first');
  await p.getByRole('button', { name: 'Cancel' }).click();
  await p.locator('header button').first().click();
  await tab(p, 'Notes');
  ok(await p.locator('[data-note-row]').getByText('Locked', { exact: true }).isVisible(), 'the list says it is locked');
});

await run('new-account', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await p.locator('header button').filter({ has: p.locator('svg.lucide-cloud') }).first().click();
  await p.getByRole('button', { name: 'Create Account' }).click();
  await p.getByPlaceholder('you@example.com').fill('fresh@t.co');
  await p.getByPlaceholder('••••••••').fill('short-one');
  await p.getByRole('button', { name: 'Create Free Account' }).click();
  ok(await sees(p, 'at least 10 characters'), 'a new password needs 10 characters');
  await p.getByPlaceholder('••••••••').fill('four random words');
  await p.getByRole('button', { name: 'Create Free Account' }).click();
  await p.waitForTimeout(2500);
  await guestNo(p);
  const { users } = await import('./harness.mjs');
  const u = users.get('fresh@t.co');
  ok(u?.meta.texo_key?.rounds === 600000, 'the notes key is saved with the slower lock');
  await newNote(p, 'First note');
  ok(boards(u).some((n) => n.content.startsWith('enc:')), 'notes sync encrypted');
  const q = await device();
  await signIn(q, u.email, 'four random words');
  await guestNo(q);
  await q.screenshot({ path: shots + 'new-account.png' });
  ok(await sees(q, 'First note'), 'another device opens them with the password');
});
await finish();
