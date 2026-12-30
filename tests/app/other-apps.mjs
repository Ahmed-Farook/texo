// Notes from other apps, in files laid out the way those apps export them, and texō's own exports read by another Markdown reader.
import JSZip from 'jszip';
import crypto from 'crypto';
import { marked } from 'marked';
import { O, fs, ok, device, sees, run, shots, finish } from './harness.mjs';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC', 'base64');
const start = async () => {
  const p = await device();
  await p.goto(O);
  await p.waitForTimeout(700);
  return p;
};
const add = async (p, name, data) => {
  await p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
  await p.locator('[role=dialog] input[type=file], section input[type=file]').first().setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
  await p.waitForTimeout(900);
  await p.keyboard.press('Escape');
  const close = p.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' });
  if (await close.isVisible().catch(() => false)) await close.click();
};
const zipped = async (files) => {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  return zip.generateAsync({ type: 'nodebuffer' });
};
/** The notes in the app: what the editor shows for each, and its dates. */
const stored = (p) =>
  p.evaluate(async () => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const all = await new Promise((r) => { const q = o.transaction('notes').objectStore('notes').getAll(); q.onsuccess = () => r(q.result); });
    o.close();
    return all.filter((n) => !/welcome/.test(n.id));
  });
const show = async (p, title) => {
  await p.getByText(title, { exact: true }).locator('visible=true').first().click();
  await p.waitForTimeout(350);
  return p.locator('.ProseMirror').locator('visible=true').first().evaluate((el) => {
    const texts = (q) => [...el.querySelectorAll(q)].map((x) => x.textContent.trim());
    const own = (li) => { const c = li.cloneNode(true); c.querySelectorAll('ul,ol').forEach((x) => x.remove()); return c.textContent.trim(); };
    return {
      first: el.firstElementChild?.tagName + ':' + el.firstElementChild?.textContent.trim(),
      h1: texts('h1'), h2: texts('h2'), h3: texts('h3'), text: el.innerText,
      tasks: [...el.querySelectorAll('ul[data-type=taskList] li')].map((li) => `${li.dataset.checked === 'true' ? 'x' : ' '} ${own(li)}`),
      nestedTasks: [...el.querySelectorAll('ul[data-type=taskList] ul[data-type=taskList] > li')].map(own),
      nested: [...el.querySelectorAll('li ul:not([data-type]) > li, li ol > li')].map(own),
      cells: [...el.querySelectorAll('table tr')].map((r) => [...r.children].map((c) => c.textContent.trim()).join('|')),
      heads: el.querySelectorAll('th').length,
      pictures: [...el.querySelectorAll('img')].filter((i) => i.src.startsWith('data:image/') && i.naturalWidth > 0).length,
      strong: texts('strong'), em: texts('em'), mark: texts('mark'), s: texts('s'), u: texts('u'), code: texts('p code'), pre: texts('pre code'),
      quote: texts('blockquote'), links: [...el.querySelectorAll('a')].map((a) => `${a.textContent}>${a.getAttribute('href')}`),
      math: [...el.querySelectorAll('[data-type=math-block]')].map((m) => m.dataset.latex), hr: el.querySelectorAll('hr').length,
    };
  });
};
const is = (got, want, name) => ok(JSON.stringify(got) === JSON.stringify(want), `${name}${JSON.stringify(got) === JSON.stringify(want) ? '' : ` (${JSON.stringify(got)})`}`);

await run('obsidian', async () => {
  const p = await start();
  const md = `---
title: ""
tags:
  - travel
  - 2026 plans
created: 2024-03-05
---
Intro with **bold**, *italic*, _also italic_, ~~gone~~, ==marked== and \`a_b_c\`.
Second line. snake_case_name stays.

- One
  - Two
    - Three
- [ ] Open
    - [x] Done inside
- [x] Done

1. First
2. Second

| Item | Cost |
|:-----|-----:|
| Tent | **90** |
| A\\|B | 5 |

> [!warning] Careful
> Hot water

$$
E = mc^2 \\\\
a_1 * b_1
$$

Inline $a_1*b*c_2$ and [[Other note|that note]], [site](https://example.com/a_b_(c)).

![[Pasted image 1.png|200]]
![alt](../files/two%20words.png)

#### Deep heading

\`\`\`js
const a = "<b>"; // - [ ] no

    indented
\`\`\`
---
[bad](javascript:alert(1)) <script>window.hacked=1</script><img src=x onerror="window.hacked=1">
`;
  await add(p, 'vault.zip', await zipped({ 'Vault/Trips/Lake trip.md': md, 'Vault/attachments/Pasted image 1.png': PNG, 'Vault/files/two words.png': PNG, 'Vault/.obsidian/app.md': '# hidden', 'Vault/.trash/old.md': '# old', '__MACOSX/Vault/Trips/._Lake trip.md': 'x' }));
  is((await stored(p)).map((n) => n.title), ['Lake trip'], 'one note, named after its file');
  const n = await show(p, 'Lake trip');
  ok(n.first === 'H1:Lake trip', 'title on top');
  ok(!/created:|2024-03-05/.test(n.text) && /#travel #2026-plans/.test(n.text), 'details at the top are read, tags kept');
  is(n.em, ['italic', 'also italic'], 'italic');
  ok(n.strong.includes('bold') && n.mark.join() === 'marked' && n.s.join() === 'gone' && n.code.join() === 'a_b_c', 'bold, highlight, strike, code');
  ok(n.text.includes('snake_case_name'), 'names with _ stay');
  is(n.nested, ['Two', 'Three'], 'lists inside lists');
  is(n.tasks, ['  Open', 'x Done inside', 'x Done'], 'checkboxes');
  is(n.nestedTasks, ['Done inside'], 'a task inside a task');
  is(n.cells, ['Item|Cost', 'Tent|90', 'A|B|5'], 'table');
  ok(n.heads === 2, 'with its header');
  ok(n.quote.length === 1 && /Careful/.test(n.quote[0]) && /Hot water/.test(n.quote[0]) && !/\[!/.test(n.quote[0]), 'callout');
  is(n.math, ['E = mc^2 \\\\\na_1 * b_1'], 'formula');
  ok(n.text.includes('$a_1*b*c_2$') && n.text.includes('[[Other note|that note]]'), 'inline formulas and note links as text');
  is(n.links.filter((l) => !/that/.test(l)), ['site>https://example.com/a_b_(c)'], 'web links only');
  ok(n.pictures === 2, `both pictures (${n.pictures})`);
  ok(n.h3.includes('Deep heading'), 'deep headings stay headings');
  is(n.pre, ['const a = "<b>"; // - [ ] no\n\n    indented'], 'code as written');
  ok(!(await p.evaluate(() => window.hacked)), 'nothing in the file runs');
  const at = (await stored(p))[0];
  ok(new Date(at.createdAt).getUTCFullYear() === 2024, 'creation date');
  await p.screenshot({ path: shots + 'import-obsidian.png' });
});

await run('notion', async () => {
  const p = await start();
  const id = '1a2b3c4d5e6f47a8b9c0d1e2f3a4b5c6';
  const inner = await zipped({
    [`Project ${id}.md`]: `# Project\n\nStatus: Active\n\n- [ ]  Write\n- [x]  Read\n\n- Point\n    - Sub point\n        - Deeper\n\n| Name | Role |\n| --- | --- |\n| Ana | Lead |\n\n![pic.png](Project%20${id}/pic.png)\n\n<aside>\n💡 Tip text\n\n</aside>\n\n[Sub page](Project%20${id}/Sub%20page%20${id}.md)\n`,
    [`Project ${id}/pic.png`]: PNG,
    [`Project ${id}/Sub page ${id}.md`]: '# Sub page\n\nInside\n',
    [`Project ${id}/Table ${id}.csv`]: 'a,b\n1,2',
  });
  await add(p, 'Export-aaaa.zip', await zipped({ 'ExportBlock-1-Part-1.zip': inner }));
  is((await stored(p)).map((n) => n.title).sort(), ['Project', 'Sub page'], 'a .zip inside the .zip');
  const n = await show(p, 'Project');
  is(n.tasks, ['  Write', 'x Read'], 'to-dos');
  is(n.nested, ['Sub point', 'Deeper'], 'lists inside lists');
  is(n.cells, ['Name|Role', 'Ana|Lead'], 'table');
  ok(n.pictures === 1, 'picture');
  ok(/Tip text/.test(n.text) && /Sub page/.test(n.text) && n.links.length === 0, 'callout and links between pages as text');

  const html = `<html><head><meta charset="utf-8"/><title>Web page</title><style>p{}</style></head><body><article class="page sans"><header><h1 class="page-title">Web page</h1><p class="page-description"></p></header><div class="page-body"><p>Hello <strong>there</strong> <mark class="highlight-yellow">you</mark></p><ul class="to-do-list"><li><div class="checkbox checkbox-on"></div><span class="to-do-children-checked">Done</span></li></ul><ul class="to-do-list"><li><div class="checkbox checkbox-off"></div><span class="to-do-children-unchecked">Not yet</span><ul class="to-do-list"><li><div class="checkbox checkbox-off"></div><span>Inner</span></li></ul></li></ul><ul class="toggle"><li><details open=""><summary>More</summary><p>Hidden text</p></details></li></ul><table class="simple-table"><tbody><tr><td>1</td><td>2</td></tr></tbody></table><figure class="image"><img src="Web/p.png"/></figure></div></article></body></html>`;
  await add(p, 'html.zip', await zipped({ [`Web page ${id}.html`]: html, 'Web/p.png': PNG }));
  const w = await show(p, 'Web page');
  is(w.h1, ['Web page'], 'HTML export: one title');
  is(w.tasks, ['x Done', '  Not yet', '  Inner'], 'HTML export: to-dos');
  ok(w.cells.join() === '1|2' && w.pictures === 1 && /Hidden text/.test(w.text) && w.mark.join() === 'you', 'HTML export: the rest');
});

await run('evernote', async () => {
  const p = await start();
  const hash = crypto.createHash('md5').update(PNG).digest('hex');
  const note = (title, body, more = '') => `<note><title>${title}</title><created>20210304T050607Z</created><updated>20220304T050607Z</updated>${more}<content><![CDATA[<?xml version="1.0" encoding="UTF-8" standalone="no"?><!DOCTYPE en-note SYSTEM "http://xml.evernote.com/pub/enml2.dtd"><en-note>${body}</en-note>]]></content></note>`;
  const enex = `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd"><en-export application="Evernote" version="10">${note(
    'Shopping &amp; more',
    `<div>First&nbsp;line</div><div><br/></div><div><en-todo checked="true"/>Milk</div><div><en-todo checked="false"/>Bread</div><div><b>Bold</b> <span style="font-weight: bold;">also</span> <span style="--en-highlight:yellow;background-color: #ffef9e;">lit</span></div><ul><li><div>A</div></li><ul><li><div>B</div></li></ul></ul><ul style="--en-todo:true;"><li style="--en-checked:true;"><div>New task</div></li></ul><table><colgroup><col/></colgroup><tbody><tr><td><div>x</div></td><td><div>y</div></td></tr></tbody></table><div style="--en-codeblock:true;"><div>line 1</div><div>line 2</div></div><en-media type="image/png" hash="${hash}"/><div>After picture</div><h2>Head</h2><hr/>`,
    '<tag>home stuff</tag>'
  ).replace('</content>', `</content><resource><data encoding="base64">${PNG.toString('base64').replace(/(.{40})/g, '$1\n')}</data><mime>image/png</mime></resource>`)}${note('Second', '<div>Two</div>')}</en-export>`;
  await add(p, 'My Notes.enex', enex);
  const all = await stored(p);
  is(all.map((n) => n.title).sort(), ['Second', 'Shopping & more'], 'every note in the file');
  ok(all.every((n) => new Date(n.updatedAt).getUTCFullYear() === 2022 && new Date(n.createdAt).getUTCFullYear() === 2021), 'dates');
  const n = await show(p, 'Shopping & more');
  is(n.tasks, ['x Milk', '  Bread', 'x New task'], 'both kinds of checkbox');
  is(n.nested, ['B'], 'lists inside lists');
  is(n.cells, ['x|y'], 'table');
  is(n.pre, ['line 1\nline 2'], 'code');
  ok(n.pictures === 1 && /After picture/.test(n.text), 'picture, and the text after it');
  ok(n.strong.join() === 'Bold,also' && n.mark.join() === 'lit' && n.h2.join() === 'Head' && /#home-stuff/.test(n.text), 'formatting and tags');
  await p.screenshot({ path: shots + 'import-evernote.png' });
});

await run('google-keep', async () => {
  const p = await start();
  const at = { userEditedTimestampUsec: 1600000000000000, createdTimestampUsec: 1500000000000000, isTrashed: false, isPinned: false, isArchived: false, color: 'DEFAULT' };
  const k = 'Takeout/Keep/';
  await add(p, 'takeout.zip', await zipped({
    'Takeout/archive_browser.html': '<title>Archive</title>',
    [k + 'Labels.txt']: 'Home',
    [k + 'Groceries.json']: JSON.stringify({ ...at, isPinned: true, title: 'Groceries', listContent: [{ text: 'Eggs', isChecked: true }, { text: 'Tea <hot>', isChecked: false }], labels: [{ name: 'Home' }] }),
    [k + 'Groceries.html']: '<title>Groceries</title><div class="note"><div class="content">dup</div></div>',
    [k + '2020-09-13T12_26_40.000Z.json']: JSON.stringify({ ...at, title: '', textContent: 'No title here\nline two\n\nline four', attachments: [{ filePath: 'pic.jpeg', mimetype: 'image/jpeg' }] }),
    [k + 'pic.jpg']: PNG,
    [k + 'Bin.json']: JSON.stringify({ ...at, title: 'Bin', textContent: 'x', isTrashed: true }),
  }));
  const all = await stored(p);
  is(all.map((n) => n.title).sort(), ['Groceries', 'No title here'], 'each note once, without the deleted one');
  ok(all.every((n) => n.updatedAt === 1600000000000 && n.createdAt === 1500000000000) && all.find((n) => n.title === 'Groceries').isPinned, 'dates and pins');
  is((await show(p, 'Groceries')).tasks, ['x Eggs', '  Tea <hot>'], 'checklist');
  const n = await show(p, 'No title here');
  ok(n.pictures === 1 && /line two/.test(n.text) && /line four/.test(n.text) && n.text.match(/No title here/g).length === 1, 'text and picture');
});

await run('smaller-apps', async () => {
  const p = await start();
  const sn = { version: '004', items: [
    { content_type: 'Note', created_at: '2020-01-01T00:00:00.000Z', updated_at: '2020-02-01T00:00:00.000Z', content: { title: 'Plain SN', text: 'Hello\n- [ ] thing' } },
    { content_type: 'Note', created_at: '2020-01-01T00:00:00.000Z', content: { title: 'Mark SN', noteType: 'markdown', text: '**Bold** move' } },
    { content_type: 'Note', created_at: '2020-01-01T00:00:00.000Z', content: { title: 'Super SN', noteType: 'super', text: JSON.stringify({ root: { type: 'root', children: [{ type: 'heading', tag: 'h2', children: [{ type: 'text', text: 'Top', format: 0 }] }, { type: 'list', listType: 'check', children: [{ type: 'listitem', checked: true, children: [{ type: 'text', text: 'Ticked', format: 1 }] }] }] } }) } },
    { content_type: 'Note', content: { title: 'Gone SN', text: 'x', trashed: true } },
    { content_type: 'Tag', content: { title: 'tag' } },
  ] };
  await add(p, 'sn.zip', await zipped({ 'Standard Notes Backup and Import File.txt': JSON.stringify(sn, null, 2), 'Items/Note/Plain SN-1234.txt': 'Hello' }));
  is((await stored(p)).map((n) => n.title).sort(), ['Mark SN', 'Plain SN', 'Super SN'], 'Standard Notes: each note once');
  ok((await show(p, 'Mark SN')).strong.join() === 'Bold', 'Standard Notes: Markdown');
  is((await show(p, 'Plain SN')).tasks, ['  thing'], 'Standard Notes: plain text');
  const s = await show(p, 'Super SN');
  ok(s.h2.join() === 'Top' && s.tasks.join() === 'x Ticked', 'Standard Notes: Super');

  await add(p, 'simplenote.zip', await zipped({ 'source/notes.json': JSON.stringify({ activeNotes: [{ id: '1', content: 'Simple one\r\nBody text', creationDate: '2019-05-05T00:00:00.000Z', lastModified: '2019-06-05T00:00:00.000Z', tags: ['t'] }], trashedNotes: [{ id: '2', content: 'Trashed one' }] }), 'Simple one.txt': 'Simple one\r\nBody text' }));
  const simple = (await stored(p)).filter((n) => /one/.test(n.title));
  ok(simple.length === 1 && new Date(simple[0].updatedAt).getUTCFullYear() === 2019, 'Simplenote: once, with its date');

  await add(p, 'joplin.zip', await zipped({ 'Notebook/Jop note.md': '---\ntitle: Jop note\nupdated: 2021-07-07 10:00:00Z\ncreated: 2021-07-06 10:00:00Z\n---\n\nText\n\n![p.png](../_resources/p.png)', '_resources/p.png': PNG }));
  const j = await show(p, 'Jop note');
  ok(j.pictures === 1 && j.first === 'H1:Jop note' && !/updated:/.test(j.text), 'Joplin: picture and details');

  await add(p, 'bear.zip', await zipped({ 'Bear idea.textbundle/text.md': '# Bear idea\nLine #tag\n![](assets/a.png)', 'Bear idea.textbundle/assets/a.png': PNG, 'Bear idea.textbundle/info.json': '{"version":2}' }));
  const b = await show(p, 'Bear idea');
  ok(b.pictures === 1 && /#tag/.test(b.text), 'Bear: picture');

  await add(p, 'Apple note.md', '# Apple note\n\nBody\n\n- [ ] Call\n- [x] Paid\n\n| **A** | B |\n| --- | --- |\n| 1 | 2 |\n');
  const a = await show(p, 'Apple note');
  ok(a.tasks.join() === '  Call,x Paid' && a.cells.join() === 'A|B,1|2', 'Apple Notes: Markdown');

  await add(p, 'gdoc.html', '<html><head><title></title></head><body><p><b style="font-weight:normal;" id="docs-internal"><span style="font-weight:700">Doc title</span></b></p><p><span style="font-weight:400">plain</span> <span style="font-style:italic">slanted</span></p></body></html>');
  const g = await show(p, 'Doc title');
  ok(g.first === 'H1:Doc title' && g.em.join() === 'slanted' && !g.strong.includes('plain'), 'Google Docs page');
});

await run('export', async () => {
  const p = await start();
  const pic = `data:image/png;base64,${PNG.toString('base64')}`;
  const task = (done, text, inner = '') => `<li data-type="taskItem" data-checked="${done}"><label><input type="checkbox"${done ? ' checked' : ''}><span></span></label><div><p>${text}</p>${inner}</div></li>`;
  const content = `<h1>All of it</h1><p>Some <strong>bold </strong>text, <em>slanted</em>, <s>old</s>, <u>under</u>, <mark>lit</mark>, <code>x*y</code> and 2*3*4 or snake_case.</p><p># not a heading</p><p>1. not a list</p><p>Line one<br>Line two</p><h2>Lists</h2><ul><li><p>One</p><ul><li><p>Two</p><ol><li><p>Three</p></li></ol></li></ul></li><li><p>Four</p></li></ul><ul data-type="taskList">${task(true, 'Done', `<ul data-type="taskList">${task(false, 'Inner')}</ul>`)}${task(false, 'Open')}</ul><table><tbody><tr><th><p>Item</p></th><th><p>Cost</p></th></tr><tr><td><p>A|B</p></td><td><p><strong>9</strong></p></td></tr></tbody></table><pre><code class="language-js">if (a) {\n  b();\n}</code></pre><blockquote><p>Said</p><p>Twice</p></blockquote><div data-type="math-block" data-latex="\\frac{a_1}{b}"></div><img src="${pic}"><hr><p>See <a href="https://example.com/x_(y)">the site</a></p>`;
  await p.evaluate(async (content) => {
    const o = await new Promise((r) => { const q = indexedDB.open('texo'); q.onsuccess = () => r(q.result); });
    const tx = o.transaction('notes', 'readwrite');
    tx.objectStore('notes').put({ id: 'all', title: 'All of it', content, folderId: 'default', isPinned: false, isTrash: false, plainTextPreview: '', createdAt: 1, updatedAt: Date.now() }, 'all');
    await new Promise((r) => (tx.oncomplete = r));
    o.close();
  }, content);
  await p.reload();
  await p.waitForTimeout(900);
  const before = await show(p, 'All of it');
  const save = async (format) => {
    await p.getByTitle('Export note').first().click();
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: format }).locator('visible=true').first().click()]);
    const file = shots + 'out-' + d.suggestedFilename();
    await d.saveAs(file);
    return { name: d.suggestedFilename(), data: fs.readFileSync(file) };
  };
  const md = await save(/Markdown/i);
  ok(md.name === 'All of it.zip', `a note with pictures is a .zip (${md.name})`);
  const zip = await JSZip.loadAsync(md.data);
  const text = await zip.file('All of it.md').async('string');
  fs.writeFileSync(shots + 'export.md', text);
  const at = text.match(/!\[\]\(([^)]+)\)/)?.[1];
  ok(at && Buffer.compare(await zip.file(at).async('nodebuffer'), PNG) === 0, `the picture is a file the note points to (${at})`);

  // Another reader, not the one texō imports with
  const html = marked.parse(text, { gfm: true });
  const q = await p.context().newPage();
  await q.setContent(html);
  const r = await q.evaluate(() => {
    const t = (s) => [...document.querySelectorAll(s)].map((e) => e.textContent.trim());
    const own = (li) => { const c = li.cloneNode(true); c.querySelectorAll('ul,ol').forEach((x) => x.remove()); return c.textContent.trim(); };
    return { h1: t('h1'), h2: t('h2'), strong: t('p strong'), em: t('em'), del: t('del'), u: t('u'), code: t('p code'), br: document.querySelectorAll('p br').length, text: document.body.textContent,
      deep: [...document.querySelectorAll('ul ul ol > li')].map(own), boxes: [...document.querySelectorAll('li')].filter((l) => l.querySelector(':scope > input, :scope > p > input')).map((l) => `${l.querySelector('input').checked} ${own(l)}`), innerBox: document.querySelectorAll('li li input').length,
      cells: [...document.querySelectorAll('tr')].map((x) => [...x.children].map((c) => c.textContent).join('/')), th: document.querySelectorAll('th').length, pre: t('pre code.language-js'), quote: document.querySelectorAll('blockquote p').length, hr: document.querySelectorAll('hr').length, a: [...document.querySelectorAll('a')].map((x) => x.href), ol: document.querySelectorAll('ol').length };
  });
  is([r.h1, r.h2], [['All of it'], ['Lists']], 'headings, and nothing else became one');
  is([r.strong, r.em, r.del, r.u, r.code], [['bold'], ['slanted'], ['old'], ['under'], ['x*y']], 'formatting');
  ok(r.text.includes('2*3*4 or snake_case') && r.text.includes('# not a heading') && r.text.includes('1. not a list') && r.ol === 1, 'marks someone typed stay as typed');
  is(r.deep, ['Three'], 'lists three deep');
  is(r.boxes, ['true Done', 'false Inner', 'false Open'], 'checkboxes');
  ok(r.innerBox === 1, 'a task inside a task');
  is(r.cells, ['Item/Cost', 'A|B/9'], 'table');
  ok(r.th === 2 && r.br === 1 && r.quote === 2 && r.hr === 1, 'header, line break, quote, divider');
  is(r.pre, ['if (a) {\n  b();\n}'], 'code with its language');
  is(r.a, ['https://example.com/x_(y)'], 'link');
  ok(/\n\$\$\n\\frac\{a_1\}\{b\}\n\$\$\n/.test(text), 'formula');

  const page = await save(/HTML/i);
  const out = page.data.toString();
  ok(out.includes('$$\\frac{a_1}{b}$$') && !/&lt;span|<raw>/.test(out), 'HTML: the formula is readable');
  const plain = (await save(/Plain|Text/i)).data.toString();
  ok(/• One\n {2}• Two\n {4}1\. Three\n• Four/.test(plain) && plain.includes('Item\tCost') && plain.includes('$$\\frac{a_1}{b}$$') && /\[x\] Done\n {2}\[ \] Inner/.test(plain), 'plain text: lists, table, formula');

  // And back into texō, on another device
  for (const [kind, name, data] of [['Markdown', md.name, md.data], ['HTML', 'All of it.html', page.data]]) {
    const d = await start();
    await add(d, name, data);
    const after = await show(d, 'All of it');
    for (const key of Object.keys(before)) if (key !== 'text') is(after[key], before[key], `${kind} and back: ${key}`);
  }
});
await finish();
