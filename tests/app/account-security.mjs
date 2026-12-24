import { flags, loginCode, passwordsSeen, users, O, db, addUser, ok, device, dlg, openAuth, signIn, guestNo, newNote, sees, run, shots, finish } from './harness.mjs';

const openSettings = (p) => p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
const changePassword = async (p, current, next) => {
  if (!(await p.getByLabel('New password', { exact: true }).isVisible())) await p.getByRole('button', { name: 'Change password' }).click();
  await p.getByLabel('Current password').fill(current);
  await p.getByLabel('New password', { exact: true }).fill(next);
  await p.getByLabel('Confirm new password').fill(next);
  await p.getByRole('button', { name: 'Update password' }).click();
};
const sentPlain = (...words) => passwordsSeen.some((sent) => words.includes(sent));

await run('new-account-login', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await openAuth(p);
  await dlg(p).getByRole('button', { name: /sign up|create/i }).first().click();
  await p.getByPlaceholder('you@example.com').fill('New@T.co');
  await p.locator('[role=dialog] input[type=password]').first().fill('correct horse');
  await dlg(p).locator('form button[type=submit]').click();
  await p.waitForTimeout(2500);
  const u = users.get('New@T.co');
  ok(u?.pw === loginCode('correct horse', 'new@t.co'), 'signing up sends a code');
  users.set('new@t.co', u);
  await guestNo(p);
  await newNote(p, 'Only for me');
  const q = await device(true);
  await signIn(q, 'new@t.co', 'correct horse');
  await guestNo(q);
  ok(await sees(q, 'Only for me'), 'another device signs in and reads the notes');
  ok(!sentPlain('correct horse'), 'the cloud never sees the password');
  const r = await device();
  await signIn(r, 'new@t.co', 'wrong password');
  ok(await sees(r, 'Invalid login credentials'), 'a wrong password is refused');
});

await run('older-account-login', async () => {
  const u = addUser('old@t.co', 'short1');
  const p = await device();
  await signIn(p, u.email, 'short1');
  await guestNo(p);
  await newNote(p, 'From before');
  ok(sentPlain('short1'), 'an older account still signs in as before');
  passwordsSeen.length = 0;

  await openSettings(p);
  await changePassword(p, 'not it', 'a much longer one');
  ok(await sees(p, "isn't your current password"), 'a wrong current password is refused');
  ok(u.pw === 'short1' && !u.meta.texo_key, 'and changes nothing');
  await p.screenshot({ path: shots + 'change-password.png' });
  passwordsSeen.length = 0;
  await changePassword(p, 'short1', 'a much longer one');
  ok(await sees(p, 'Password updated'), 'the right one is accepted');
  ok(u.pw === loginCode('a much longer one', u.email) && u.meta.texo_login === 2, 'from now on it signs in with a code');
  ok(!sentPlain('a much longer one'), 'the new password never reached the cloud');
  await p.reload();
  await p.waitForTimeout(1200);
  ok(await sees(p, 'From before'), 'still signed in, with the notes');

  const q = await device(true);
  await signIn(q, u.email, 'a much longer one');
  await guestNo(q);
  ok(await sees(q, 'From before'), 'another device opens the notes with the new password');
  ok(!sentPlain('a much longer one'), 'without sending it');
  const { origins } = await q.context().storageState();
  ok(origins[0].localStorage.some((i) => i.name === 'texo_login_codes' && i.value.includes(u.email)), 'and remembers to never send it');
});

await run('delete-account', async () => {
  const u = addUser('bye@t.co', 'oldpass1');
  const p = await device(true);
  await signIn(p, u.email, 'oldpass1');
  await guestNo(p);
  await newNote(p, 'Last words');
  await p.goto(O);
  await p.waitForTimeout(900);
  const mine = () => db.notes.filter((n) => n.user_id === u.id).length;
  await openSettings(p);
  await p.getByRole('button', { name: 'Delete account' }).click();
  await p.getByLabel('Current password').fill('guess');
  await p.getByRole('button', { name: 'Yes, delete account' }).click();
  ok(await sees(p, "isn't your current password"), 'a wrong password is refused');
  await p.getByLabel('Current password').scrollIntoViewIfNeeded();
  await p.screenshot({ path: shots + 'delete-account.png' });
  ok(users.has(u.email) && mine() > 0, 'and deletes nothing');
  await p.getByLabel('Current password').fill('oldpass1');
  await p.getByRole('button', { name: 'Yes, delete account' }).click();
  await p.waitForTimeout(1800);
  ok(!users.has(u.email) && mine() === 0, 'the right one deletes the account');
});

await run('cloud-limits', async () => {
  const u = addUser('full@t.co', 'oldpass1');
  const p = await device();
  await signIn(p, u.email, 'oldpass1');
  await guestNo(p);
  await newNote(p, 'Fits');
  await p.waitForTimeout(800);
  flags.noteLimit = { bytes: 3000, hint: 'cloud_full' };
  await newNote(p, 'Too much '.repeat(500));
  await p.waitForTimeout(1200);
  await openAuth(p);
  ok(await sees(p, 'Your cloud storage is full'), 'says that the storage is full');
  await p.waitForTimeout(3000);
  await p.screenshot({ path: shots + 'cloud-full.png' });
  flags.sent = 0;
  await p.waitForTimeout(22_000);
  ok(flags.sent === 0, `doesn't keep sending the refused note (${flags.sent})`);
  flags.noteLimit = { bytes: 3000, hint: 'note_too_big' };
  await dlg(p).getByRole('button', { name: 'Sync', exact: true }).click();
  ok(await sees(p, 'A note is too big to sync'), 'names the other limit');
  flags.noteLimit = null;
  await dlg(p).getByRole('button', { name: 'Sync', exact: true }).click();
  ok(await sees(p, 'All changes synced'), 'the Sync button tries again');
  ok(db.notes.filter((n) => n.user_id === u.id && n.content.length > 3000).length === 1, 'and then it is saved');
});

await finish();
