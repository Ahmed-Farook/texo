import { O, db, addUser, ok, device, signIn, newNote, sees, run, shots, scene, link, finish } from './harness.mjs';

const visible = (p, selector) => p.locator(selector).locator('visible=true');
const editor = (p) => visible(p, '.ProseMirror').first();
const importHtml = async (p, name, html) => {
  await p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
  await p.locator('[role=dialog] input[type=file], section input[type=file]').first().setInputFiles({ name, mimeType: 'text/html', buffer: Buffer.from(html) });
  await p.waitForTimeout(700);
  await p.keyboard.press('Escape');
  const close = p.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' });
  if (await close.isVisible().catch(() => false)) await close.click();
};
const opened = async (p, act) => {
  const [page] = await Promise.all([p.context().waitForEvent('page', { timeout: 5000 }).catch(() => null), act()]);
  const url = page?.url();
  await page?.close();
  return url;
};
/** A website outside texō that counts what is asked of it. */
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
const website = async (p) => {
  const asked = [];
  await p.context().route('https://site.test/**', (r) => {
    const path = new URL(r.request().url()).pathname;
    asked.push(path);
    return path.startsWith('/open')
      ? r.fulfill({ contentType: 'image/png', body: PIXEL, headers: { 'access-control-allow-origin': '*' } })
      : r.fulfill({ status: 403 });
  });
  return { asked, at: 'https://site.test' };
};
/** Opens a note from the list, for example after a reload. */
const openNote = (p, title) => p.getByText(title).locator('visible=true').first().click().then(() => p.waitForTimeout(500));

await run('crafted-login', async () => {
  const me = addUser('me@t.co', 'my-password-1');
  const evil = addUser('evil@t.co', 'evil-password-1');
  const p = await device();
  await signIn(p, 'me@t.co', 'my-password-1');
  await newNote(p, 'Only mine');
  await p.goto('about:blank');
  await p.goto(link(evil).replace('type=recovery', 'type=magiclink'));
  await p.waitForTimeout(2000);
  const stored = await p.evaluate(() => JSON.stringify(localStorage));
  ok(stored.includes('me@t.co') && !stored.includes('evil@t.co'), 'a crafted link leaves me signed in');
  ok(!p.url().includes('access_token'), 'the login is gone from the address');
  ok(db.notes.every((n) => n.user_id === me.id), 'nothing went to the other account');
  // The same without anyone signed in
  const q = await device();
  await q.goto(link(evil).replace('type=recovery', 'type=signup'));
  await q.waitForTimeout(1500);
  ok(!(await q.evaluate(() => JSON.stringify(localStorage))).includes('evil@t.co'), 'and signs nobody in');
});

await run('share-without-account', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'Shared by a guest');
  await p.getByTitle(/^Share/).locator('visible=true').first().click();
  await p.getByRole('button', { name: 'Create link' }).click();
  const url = await p.getByLabel('Share link').inputValue();
  ok(url.includes('#s=') && db.shared_notes.length === 0, 'the link holds the note and the cloud stores nothing');
  const q = await device();
  await q.goto(O + '/' + url.slice(url.indexOf('#')));
  ok(await sees(q, 'Shared by a guest'), 'and it opens');
});

await run('links', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'See https://texo.test/a_(b), www.example.com/x. and node.js');
  const plain = visible(p, '.ProseMirror .note-link');
  ok((await plain.allTextContents()).join('|') === 'https://texo.test/a_(b)|www.example.com/x', `written-out addresses are links (${(await plain.allTextContents()).join('|')})`);
  ok(!/note-link|data-url/.test(await scene(p)), 'without changing the saved note');
  await plain.first().click();
  const menu = p.getByRole('dialog', { name: 'Link' });
  await menu.waitFor();
  ok((await menu.getByRole('button').count()) === 2, 'open and copy');
  await p.screenshot({ path: shots + 'link-menu.png' });
  await p.context().route('https://texo.test/**', (r) => r.fulfill({ body: 'ok' }));
  ok((await opened(p, () => menu.getByRole('button', { name: 'Open texo.test' }).click())) === 'https://texo.test/a_(b)', 'opens the address');

  // A named link
  const line = await editor(p).locator('p').last().boundingBox();
  await p.mouse.click(line.x + line.width - 5, line.y + line.height - 6);
  await p.waitForTimeout(150); // the editor notices a click a moment later
  await p.keyboard.press('End');
  await p.keyboard.press('Enter');
  await visible(p, '[title="Add Link"]').first().click();
  const form = p.getByRole('dialog', { name: 'Add link' });
  await form.getByLabel('Address').fill('javascript:alert(1)');
  await form.getByRole('button', { name: 'Save' }).click();
  ok(await form.getByRole('alert').isVisible(), 'refuses a script');
  await form.getByLabel('Address').fill('example.com/shop');
  await form.getByLabel('Text to show').fill('The shop');
  await p.screenshot({ path: shots + 'link-form.png' });
  await form.getByRole('button', { name: 'Save' }).click();
  await p.waitForTimeout(300);
  await p.keyboard.type(' is open');
  await p.waitForTimeout(1200);
  const named = visible(p, '.ProseMirror a');
  ok((await named.textContent()) === 'The shop' && (await named.getAttribute('href')) === 'https://example.com/shop', 'adds a named link; typing after it is plain');
  await named.click();
  await menu.getByRole('button', { name: 'Edit link' }).click();
  const edit = p.getByRole('dialog', { name: 'Edit link' });
  await edit.getByLabel('Address').fill('me@example.com');
  await edit.getByRole('button', { name: 'Save' }).click();
  await p.waitForTimeout(1000);
  ok((await named.getAttribute('href')) === 'mailto:me@example.com' && (await named.textContent()) === 'The shop', 'changes only the address');
  await p.reload();
  await p.waitForTimeout(1000);
  await openNote(p, 'See https');
  ok((await named.getAttribute('href')) === 'mailto:me@example.com', 'still there after a reload');
  await named.click();
  await menu.getByRole('button', { name: 'Remove link' }).click();
  await p.waitForTimeout(800);
  ok((await named.count()) === 0 && (await editor(p).textContent()).includes('The shop is open'), `removes the link, not the text (${await editor(p).innerHTML()})`);

  // Selected text, by keyboard
  await editor(p).getByText('The shop').selectText();
  await p.keyboard.press('ControlOrMeta+k');
  await p.getByRole('dialog', { name: 'Add link' }).getByLabel('Address').fill('https://a.test/?q=1&b=2');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(800);
  ok((await named.getAttribute('href')) === 'https://a.test/?q=1&b=2' && (await named.textContent()) === 'The shop is open', `links the selection (${await editor(p).innerHTML()})`);
});

await run('import-links', async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  await importHtml(p, 'page.html', '<h1>Page</h1><p>Read <a href="https://example.com/a" onclick="x()">this</a>, <a href="javascript:alert(1)">bad</a> and <a href="/b">relative</a></p>');
  const links = visible(p, '.ProseMirror a');
  ok(await sees(p, 'Read'), 'imported');
  ok((await links.count()) === 1 && (await links.getAttribute('href')) === 'https://example.com/a', 'keeps web links only');
  await importHtml(p, 'list.md', '# List\n\nGo to [my __site__](https://x.test/a__b__c_(d)) or ![pic](https://x.test/p.png), `[no](https://n.test)`');
  await p.waitForTimeout(400);
  ok((await links.first().getAttribute('href')) === 'https://x.test/a__b__c_(d)' && (await links.first().textContent()) === 'my site', 'Markdown links, with marks in the address');
});

await run('checklist-links', async () => {
  const p = await device(true);
  await p.goto(O);
  await p.waitForTimeout(700);
  await p.locator('nav').getByRole('button', { name: 'Checklists', exact: true }).click();
  await p.getByRole('button', { name: /new checklist|create a checklist/i }).locator('visible=true').first().click();
  const adder = p.getByLabel('Add task', { exact: true }).locator('visible=true').last();
  await adder.fill('Book https://hotel.test/room');
  await adder.press('Enter');
  await p.waitForTimeout(500);
  await p.context().route('https://hotel.test/**', (r) => r.fulfill({ body: 'ok' }));
  const button = p.getByRole('button', { name: 'Open hotel.test' }).locator('visible=true').first();
  await p.screenshot({ path: shots + 'checklist-link.png' });
  ok((await opened(p, () => button.click())) === 'https://hotel.test/room', 'a task opens its web address');
});

await run('pictures', async () => {
  const p = await device();
  const site = await website(p);
  await p.goto(O);
  await p.waitForTimeout(700);
  await importHtml(p, 'page.html', `<h1>Pictures</h1><p>One</p><img src="${site.at}/open.png"><p>Two</p><img src="${site.at}/closed.png"><p>Three</p>`);
  const boxes = visible(p, '.ProseMirror .remote-picture');
  await boxes.first().waitFor();
  await p.waitForTimeout(1200);
  ok(site.asked.length === 0, `opening the note tells the website nothing (${site.asked})`);
  ok((await boxes.count()) === 2, 'each picture says where it is');
  await p.screenshot({ path: shots + 'pictures.png' });
  await boxes.first().click();
  await p.waitForFunction(() => [...document.querySelectorAll('.ProseMirror img')].some((i) => i.src.startsWith('data:') && i.naturalWidth > 0));
  ok(site.asked.join() === '/open.png' && (await boxes.count()) === 1, 'a tap downloads that one into the note');
  await boxes.first().click();
  await p.waitForTimeout(700);
  ok(/doesn't allow that/.test(await boxes.first().textContent()), 'says so when a website refuses');
  await p.waitForTimeout(1200);
  await p.reload();
  await p.waitForTimeout(1200);
  await openNote(p, 'Pictures');
  await boxes.first().waitFor();
  ok((await boxes.count()) === 1 && (await visible(p, '.ProseMirror img[src^="data:"]').count()) === 1, 'the note keeps the downloaded picture');
  ok(site.asked.length === 2, 'and still asks the website for nothing by itself');
});

await finish();
