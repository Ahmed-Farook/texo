import JSZip from 'jszip';
import MarkdownIt from 'markdown-it';
import { cleanBlocks, escapeHtml, PictureFinder } from './cleanHtml';
import { compressImageFile } from './imageCompressor';
import { md5 } from './md5';

/** Reads notes exported by other apps. What each app's files look like is noted where it's handled. */

export interface ImportedNote {
  title: string;
  content: string;
  plainTextPreview: string;
  createdAt?: number;
  updatedAt?: number;
  isPinned?: boolean;
}
type Extra = Pick<ImportedNote, 'createdAt' | 'updatedAt' | 'isPinned'>;

const PICTURES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
};
const PICTURE_NAME = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const noPictures: PictureFinder = async (src) => (/^data:image\//i.test(src) ? src : null);

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const sameText = (a: string, b: string) => a.replace(/\W+/gu, '').toLowerCase() === b.replace(/\W+/gu, '').toLowerCase() && a.trim() !== '' && b.trim() !== '';
const time = (value: unknown): number | undefined => {
  const at = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
  return Number.isFinite(at) && at > 0 ? Math.min(at, Date.now()) : undefined;
};

/** A note always starts with its title as a heading. */
function finish(blocks: string[], title: string, extra: Extra = {}): ImportedNote {
  const lines = [...blocks];
  while (lines[0] === '<p></p>') lines.shift();
  const first = lines[0] ? (parse(lines[0]).body.textContent || '').trim() : '';
  if (lines[0]?.startsWith('<h1>')) title = first;
  else if (/^<(p|h2|h3)>/.test(lines[0] || '') && title && (sameText(first, title) || first === title)) {
    lines[0] = `<h1>${lines[0].replace(/^<\w+>|<\/\w+>$/g, '').replace(/<br>/g, ' ')}</h1>`;
  } else lines.unshift(`<h1>${escapeHtml(title || 'Imported Note')}</h1>`);
  const rest = parse(lines.slice(1).join(' ').replace(/<\/(p|li|h[1-3]|td|th|pre)>|<br>/g, ' $&')).body.textContent || '';
  return {
    title: (title || 'Imported Note').replace(/\s+/g, ' ').slice(0, 80),
    content: lines.length > 1 ? lines.join('') : `${lines[0]}<p></p>`,
    plainTextPreview: rest.replace(/\s+/g, ' ').trim().slice(0, 150) || 'No additional text',
    ...extra,
  };
}

// ---- Markdown
const markdown = new MarkdownIt({ html: true, breaks: true });
markdown.validateLink = () => true; // cleanHtml.ts keeps safe links only, and needs to see the pictures' paths

markdown.block.ruler.before('fence', 'formula', (state, startLine, endLine, silent) => {
  const lineAt = (n: number) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
  const first = lineAt(startLine).trim();
  if (!first.startsWith('$$') || state.sCount[startLine] - state.blkIndent >= 4) return false;
  let next = startLine;
  let latex = first.slice(2);
  if (/\S\$\$$/.test(latex)) latex = latex.slice(0, -2);
  else {
    if (latex.includes('$$')) return false;
    for (;;) {
      if (++next >= endLine) return false;
      const text = lineAt(next).trimEnd();
      if (text.endsWith('$$')) {
        latex += `\n${text.slice(0, -2)}`;
        break;
      }
      latex += `\n${text}`;
    }
  }
  if (silent) return true;
  state.line = next + 1;
  state.push('html_block', '', 0).content = `<div data-type="math-block" data-latex="${escapeHtml(latex.trim())}"></div>\n`;
  return true;
}, { alt: ['paragraph', 'blockquote', 'list'] });

// $x_1$ stays as written, without its marks being read as formatting
markdown.inline.ruler.before('escape', 'formula', (state, silent) => {
  if (state.src[state.pos] !== '$') return false;
  const match = state.src.slice(state.pos, state.posMax).match(/^\$[^\s$](?:[^$\n]*[^\s$\\])?\$(?!\d)/);
  if (!match) return false;
  if (!silent) state.push('text', '', 0).content = match[0];
  state.pos += match[0].length;
  return true;
});

// Obsidian: ![[picture.png|300]]. Links between notes, [[Name]], stay as text.
markdown.inline.ruler.before('image', 'embed', (state, silent) => {
  const match = state.src.slice(state.pos, state.posMax).match(/^!?\[\[([^\]|\n]+)(?:\|[^\]\n]*)?\]\]/);
  if (!match) return false;
  if (!silent) {
    const isPicture = match[0].startsWith('!') && PICTURE_NAME.test(match[1].trim());
    if (isPicture) state.push('html_inline', '', 0).content = `<img src="${escapeHtml(match[1].trim())}">`;
    else state.push('text', '', 0).content = match[0];
  }
  state.pos += match[0].length;
  return true;
});

markdown.inline.ruler.before('emphasis', 'highlight', (state, silent) => {
  if (!state.src.startsWith('==', state.pos) || silent) return false;
  const end = state.src.indexOf('==', state.pos + 2);
  if (end < 0 || end + 2 > state.posMax || !/^\S(.*\S)?$/s.test(state.src.slice(state.pos + 2, end))) return false;
  const { pos, posMax } = state;
  state.push('mark_open', 'mark', 1);
  state.pos = pos + 2;
  state.posMax = end;
  state.md.inline.tokenize(state);
  state.push('mark_close', 'mark', -1);
  state.pos = end + 2;
  state.posMax = posMax;
  return true;
});
// "=" has to end a run of plain text, or the rule above never sees it
const plainText = markdown.inline.ruler.getRules('')[0];
markdown.inline.ruler.at('text', (state, silent) => {
  const cut = state.src.slice(state.pos, state.posMax).search(/==|\$/);
  if (cut === 0) return false;
  const { posMax } = state;
  if (cut > 0) state.posMax = state.pos + cut;
  const found = plainText(state, silent);
  state.posMax = posMax;
  return found;
});

/** "---" lines at the top with the note's details (Obsidian, Joplin, Bear) */
function takeFrontMatter(text: string): { text: string; title: string; tags: string[]; extra: Extra } {
  const match = text.match(/^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/);
  if (!match || !/^[\w -]+:/m.test(match[1])) return { text, title: '', tags: [], extra: {} };
  const unquote = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, '$2');
  const get = (...names: string[]) => {
    for (const name of names) {
      const found = match[1].match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'im'));
      if (found?.[1].trim()) return unquote(found[1]);
    }
    return '';
  };
  const listed = match[1].match(/^tags?:[ \t]*\n((?:[ \t]*-[ \t]+.*(?:\n|$))+)/im)?.[1].split('\n').map((l) => l.replace(/^\s*-\s*/, ''));
  const tags = (listed || get('tags', 'tag').replace(/^\[|\]$/g, '').split(/[,\s]+/)).map((t) => unquote(t).replace(/^#/, '').replace(/\s+/g, '-')).filter(Boolean);
  return {
    text: text.slice(match[0].length),
    title: get('title'),
    tags,
    extra: { createdAt: time(get('created', 'date created', 'created_at', 'date')), updatedAt: time(get('updated', 'modified', 'date modified', 'updated_at')) },
  };
}

const tagLine = (tags: string[]) => (tags.length ? [`<p>${tags.map((t) => `#${escapeHtml(t)}`).join(' ')}</p>`] : []);

async function readMarkdown(raw: string, name: string, findPicture: PictureFinder, more: Extra & { tags?: string[] } = {}): Promise<ImportedNote> {
  const { text, title, tags, extra } = takeFrontMatter(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  const blocks = await cleanBlocks(parse(markdown.render(text)).body, findPicture, true);
  const { tags: moreTags = [], ...times } = more;
  return finish([...blocks, ...tagLine([...tags, ...moreTags])], title || name, { ...extra, ...times });
}

async function readHtml(raw: string, name: string, findPicture: PictureFinder): Promise<ImportedNote> {
  const doc = parse(raw.replace(/^\uFEFF/, ''));
  // Google Keep's pages repeat the date and labels around the note
  const keep = doc.querySelector('.note > .content');
  if (keep) {
    const list = Array.from(keep.querySelectorAll('.listitem'));
    list.forEach((item) => {
      const text = item.querySelector('.text')?.textContent || '';
      const box = item.querySelector('.bullet')?.textContent || '☐';
      item.outerHTML = `<div>${escapeHtml(`${box.trim()} ${text}`)}</div>`;
    });
  }
  const blocks = await cleanBlocks(keep || doc.body, findPicture);
  const heading = (doc.querySelector('.note > .title')?.textContent || doc.title).trim();
  const first = /^<(p|h2|h3)>/.test(blocks[0] || '') ? (parse(blocks[0]).body.textContent || '').trim() : '';
  return finish(blocks, heading || (first.length <= 80 && first) || name);
}

// ---- Evernote (.enex)
async function readEvernote(raw: string): Promise<ImportedNote[]> {
  const doc = new DOMParser().parseFromString(raw.replace(/^\uFEFF/, ''), 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('Not a readable .enex file');
  const when = (v?: string | null) => time(v?.trim().replace(/^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/, '$1-$2-$3T$4:$5:$6Z'));
  const notes: ImportedNote[] = [];
  for (const note of Array.from(doc.querySelectorAll('en-export > note'))) {
    const child = (tag: string) => Array.from(note.children).find((c) => c.tagName === tag)?.textContent || '';
    // The text points to a picture by the MD5 of its data
    const files = new Map<string, Blob>();
    for (const resource of Array.from(note.querySelectorAll('resource'))) {
      const type = resource.querySelector('mime')?.textContent?.trim() || '';
      const data = resource.querySelector('data')?.textContent?.replace(/\s/g, '');
      if (!data || !type.startsWith('image/')) continue;
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      files.set(md5(bytes), new Blob([bytes], { type }));
    }
    const html = child('content')
      .replace(/^\s*<\?xml[^>]*\?>|<!DOCTYPE[^>]*>/g, '')
      .replace(/<(en-media|en-todo|div|span|p)\b([^>]*)\/>/g, '<$1$2></$1>');
    const blocks = await cleanBlocks(parse(html).body, async (src) => {
      const file = files.get(src.replace(/^enex:/, ''));
      return file ? compressImageFile(file) : noPictures(src);
    });
    const tags = Array.from(note.children).filter((c) => c.tagName === 'tag').map((c) => (c.textContent || '').trim().replace(/\s+/g, '-'));
    notes.push(finish([...blocks, ...tagLine(tags)], child('title').trim(), { createdAt: when(child('created')), updatedAt: when(child('updated')) || when(child('created')) }));
  }
  return notes;
}

// ---- Apps that export JSON
type ReadJson = { app: 'keep' | 'standard-notes' | 'simplenote'; notes: ImportedNote[] };

/** Standard Notes keeps "Super" notes as a tree of blocks. */
function superToHtml(node: any): string {
  const inner = (Array.isArray(node?.children) ? node.children : []).map(superToHtml).join('');
  switch (node?.type) {
    case 'text': {
      let html = escapeHtml(String(node.text ?? ''));
      const has = (bit: number) => (Number(node.format) & bit) !== 0;
      if (has(16)) return `<code>${html}</code>`;
      if (has(1)) html = `<strong>${html}</strong>`;
      if (has(2)) html = `<em>${html}</em>`;
      if (has(4)) html = `<s>${html}</s>`;
      if (has(8)) html = `<u>${html}</u>`;
      return html;
    }
    case 'linebreak': return '<br>';
    case 'heading': return `<${/^h[1-6]$/.test(node.tag) ? node.tag : 'h2'}>${inner}</${/^h[1-6]$/.test(node.tag) ? node.tag : 'h2'}>`;
    case 'list': return node.listType === 'number' ? `<ol>${inner}</ol>` : `<ul data-list="${node.listType === 'check' ? 'check' : ''}">${inner}</ul>`;
    case 'listitem': return `<li>${typeof node.checked === 'boolean' ? `<input type="checkbox"${node.checked ? ' checked' : ''}>` : ''}${inner}</li>`;
    case 'quote': return `<blockquote>${inner}</blockquote>`;
    case 'code': return `<pre>${inner}</pre>`;
    case 'horizontalrule': return '<hr>';
    case 'link': case 'autolink': return `<a href="${escapeHtml(String(node.url ?? ''))}">${inner}</a>`;
    case 'table': return `<table>${inner}</table>`;
    case 'tablerow': return `<tr>${inner}</tr>`;
    case 'tablecell': return node.headerState ? `<th>${inner}</th>` : `<td>${inner}</td>`;
    case 'root': return inner;
    default: return inner ? `<p>${inner}</p>` : '';
  }
}

async function readJson(raw: string, findPicture: PictureFinder): Promise<ReadJson | null> {
  let data: any;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (_) {
    return null;
  }
  if (!data || typeof data !== 'object') return null;

  // Google Keep: one file per note, next to a page (.html) of the same note
  if (('textContent' in data || 'listContent' in data || 'textContentHtml' in data) && 'userEditedTimestampUsec' in data) {
    if (data.isTrashed) return { app: 'keep', notes: [] };
    const blocks = String(data.textContent || '').split('\n').map((l) => `<p>${escapeHtml(l)}</p>`);
    if (!data.textContent) blocks.length = 0;
    if (Array.isArray(data.listContent)) {
      const items = data.listContent.map((i: any) => `<li><input type="checkbox"${i?.isChecked ? ' checked' : ''}>${escapeHtml(String(i?.text ?? ''))}</li>`);
      blocks.push(...(await cleanBlocks(parse(`<ul>${items.join('')}</ul>`).body, noPictures)));
    }
    for (const file of Array.isArray(data.attachments) ? data.attachments : []) {
      blocks.push(...(await cleanBlocks(parse(`<img src="${escapeHtml(String(file?.filePath ?? ''))}">`).body, findPicture)));
    }
    const links = (Array.isArray(data.annotations) ? data.annotations : []).filter((a: any) => a?.url && !String(data.textContent || '').includes(a.url));
    blocks.push(...(await cleanBlocks(parse(links.map((a: any) => `<p><a href="${escapeHtml(a.url)}">${escapeHtml(a.title || a.url)}</a></p>`).join('')).body, noPictures)));
    blocks.push(...tagLine((Array.isArray(data.labels) ? data.labels : []).map((l: any) => String(l?.name ?? '').replace(/\s+/g, '-')).filter(Boolean)));
    const firstLine = String(data.textContent || data.listContent?.[0]?.text || '').split('\n')[0].trim();
    const edited = time(Number(data.userEditedTimestampUsec) / 1000);
    return {
      app: 'keep',
      notes: [finish(blocks, String(data.title || '').trim() || firstLine.slice(0, 80) || 'Google Keep note', { createdAt: time(Number(data.createdTimestampUsec) / 1000) || edited, updatedAt: edited, isPinned: data.isPinned === true })],
    };
  }

  // Simplenote: source/notes.json, next to a .txt of each note
  if (Array.isArray(data.activeNotes)) {
    const notes: ImportedNote[] = [];
    for (const n of data.activeNotes) {
      const text = String(n?.content ?? '').replace(/\r\n?/g, '\n');
      const extra = { createdAt: time(n?.creationDate), updatedAt: time(n?.lastModified), isPinned: n?.pinned === true };
      const tags = (Array.isArray(n?.tags) ? n.tags : []).map(String);
      if (n?.markdown) notes.push(await readMarkdown(text, text.split('\n')[0].replace(/^#+\s*/, '').trim(), findPicture, { ...extra, tags }));
      else {
        const note = readPlainText(text);
        notes.push({ ...note, content: note.content + tagLine(tags).join(''), ...extra });
      }
    }
    return { app: 'simplenote', notes };
  }

  // Standard Notes: a decrypted backup, named .txt
  if (Array.isArray(data.items) && data.items.some((i: any) => i?.content_type)) {
    const notes: ImportedNote[] = [];
    for (const item of data.items) {
      const c = item?.content;
      if (item?.content_type !== 'Note' || item.deleted || !c || typeof c !== 'object' || c.trashed) continue;
      const text = String(c.text ?? '');
      const extra = { createdAt: time(item.created_at), updatedAt: time(c.appData?.['org.standardnotes.sn']?.client_updated_at || item.updated_at), isPinned: c.appData?.['org.standardnotes.sn']?.pinned === true };
      const title = String(c.title || '').trim() || 'Untitled';
      let tree: any = null;
      if (c.noteType === 'super' || text.startsWith('{"root"')) try { tree = JSON.parse(text).root; } catch (_) { /* Plain text after all */ }
      if (tree) notes.push(finish(await cleanBlocks(parse(superToHtml(tree)).body, noPictures), title, extra));
      else if (c.noteType === 'rich-text') notes.push(finish(await cleanBlocks(parse(text).body, noPictures), title, extra));
      else if (c.noteType === 'markdown' || c.noteType === 'task') notes.push(await readMarkdown(text, title, noPictures, extra));
      else notes.push({ ...readPlainText(sameText(text.split('\n')[0], title) ? text : `${title}\n${text}`), ...extra });
    }
    return { app: 'standard-notes', notes };
  }
  return null;
}

// ---- Plain text: the first line is the title, and simple lists become real ones
export function readPlainText(raw: string, name = ''): ImportedNote {
  const lines = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let open = '';
  let code: string[] | null = null;
  const put = (kind: string, item: string) => {
    if (open !== kind) {
      close();
      out.push(kind === 'task' ? '<ul data-type="taskList">' : `<${kind}>`);
      open = kind;
    }
    out.push(item);
  };
  const close = () => {
    if (open) out.push(open === 'ol' ? '</ol>' : '</ul>');
    open = '';
  };
  let title = '';
  for (const line of lines) {
    const text = line.trim();
    if (!title) {
      if (!text) continue;
      title = text.replace(/^#{1,3}\s+/, '');
      out.push(`<h1>${escapeHtml(title)}</h1>`);
      continue;
    }
    if (text.startsWith('```')) {
      close();
      if (code) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      code = code ? null : [];
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    let match: RegExpMatchArray | null;
    if (!text) {
      close();
      out.push('<p></p>');
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(text)) {
      close();
      out.push('<hr>');
    } else if ((match = text.match(/^(?:[-*•]\s+)?\[([xX ])\]\s*(.*)$/))) {
      const isDone = match[1] !== ' ';
      put('task', `<li data-type="taskItem" data-checked="${isDone}"><label><input type="checkbox"${isDone ? ' checked="checked"' : ''}><span></span></label><div><p>${escapeHtml(match[2])}</p></div></li>`);
    } else if ((match = text.match(/^[-*•]\s+(.+)$/))) put('ul', `<li><p>${escapeHtml(match[1])}</p></li>`);
    else if ((match = text.match(/^\d+[.)]\s+(.+)$/))) put('ol', `<li><p>${escapeHtml(match[1])}</p></li>`);
    else {
      close();
      const heading = text.match(/^(#{1,3})\s+(.+)$/);
      if (heading) out.push(`<h${heading[1].length}>${escapeHtml(heading[2])}</h${heading[1].length}>`);
      else if (text.startsWith('> ')) out.push(`<blockquote><p>${escapeHtml(text.slice(2))}</p></blockquote>`);
      else out.push(`<p>${escapeHtml(line.trimEnd())}</p>`);
    }
  }
  close();
  if (code?.length) out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
  return finish(out, title || name);
}

// ---- Files
/** Where a note's picture is, in a folder or .zip: next to the note, or anywhere with that name (Obsidian). */
function pictureIn(files: Map<string, JSZip.JSZipObject>, notePath: string): PictureFinder {
  return async (src) => {
    if (/^data:/i.test(src)) return noPictures(src);
    let path = src.replace(/^<|>$/g, '').replace(/[?#].*$/, '');
    try {
      path = decodeURIComponent(path);
    } catch (_) {
      // A name with a real % in it
    }
    const parts = path.startsWith('/') ? [] : notePath.split('/').slice(0, -1);
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    const at = parts.join('/').normalize('NFC').toLowerCase();
    const name = at.split('/').pop()!;
    // Google Keep can name a .jpg ".jpeg" in the note
    const loose = (p: string) => p.replace(/\.jpeg$/, '.jpg');
    let file = files.get(at);
    if (!file) for (const [p, f] of files) if (loose(p.split('/').pop()!) === loose(name)) { file = f; break; }
    const type = file && PICTURES[file.name.split('.').pop()!.toLowerCase()];
    if (!file || !type) return null;
    return compressImageFile(new Blob([await file.async('arraybuffer')], { type }));
  };
}

/** The title from a file's name. Notion adds an id, and Bear's folders are the ones with the name. */
function nameOf(path: string): string {
  const parts = path.split('/');
  const file = parts.pop()!.replace(/\.[^/.]+$/, '');
  const bundle = parts[parts.length - 1]?.match(/^(.*)\.textbundle$/i);
  return (bundle && file.toLowerCase() === 'text' ? bundle[1] : file).replace(/\s+[0-9a-f]{32}$/i, '').normalize('NFC').trim();
}

async function readZip(data: Blob | ArrayBuffer): Promise<ImportedNote[]> {
  const files = new Map<string, JSZip.JSZipObject>();
  const open = async (zipData: Blob | ArrayBuffer, depth: number) => {
    const zip = await JSZip.loadAsync(zipData);
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || entry.name.split('/').some((p) => p.startsWith('.') || p === '__MACOSX')) continue;
      // Notion puts its files in a .zip inside the .zip
      if (/\.zip$/i.test(entry.name) && depth < 2) await open(await entry.async('arraybuffer'), depth + 1);
      else files.set(entry.name.normalize('NFC').toLowerCase(), entry);
    }
  };
  await open(data, 0);

  const notes: ImportedNote[] = [];
  const done = new Set<string>();
  let isWholeExport = false;
  for (const [key, entry] of files) {
    if (!/\.(json|txt)$/.test(key)) continue;
    const text = await entry.async('string');
    if (!/^\uFEFF?\s*\{/.test(text)) continue;
    const found = await readJson(text, pictureIn(files, entry.name));
    if (!found) continue;
    notes.push(...found.notes);
    done.add(key);
    if (found.app === 'keep') done.add(key.replace(/json$/, 'html'));
    else isWholeExport = true;
  }
  if (isWholeExport) return notes;
  for (const [key, entry] of files) {
    if (done.has(key) || !/\.(txt|md|markdown|html?|enex)$/.test(key)) continue;
    // Google's list of what is in the download
    if (/^takeout\/archive_browser\.html$|^takeout\/keep\/labels\.txt$/.test(key)) continue;
    try {
      notes.push(...(await readFile(entry.name, await entry.async('string'), pictureIn(files, entry.name))));
    } catch (err) {
      console.error('Could not read a file in the .zip:', err);
    }
  }
  return notes;
}

async function readFile(path: string, text: string, findPicture: PictureFinder): Promise<ImportedNote[]> {
  const name = nameOf(path);
  if (/\.enex$/i.test(path)) return readEvernote(text);
  if (/\.(md|markdown)$/i.test(path)) return [await readMarkdown(text, name, findPicture)];
  if (/\.html?$/i.test(path)) return [await readHtml(text, name, findPicture)];
  const json = /^\uFEFF?\s*\{/.test(text) ? await readJson(text, findPicture) : null;
  if (json) return json.notes;
  return /\.json$/i.test(path) ? [] : [readPlainText(text, name)];
}

/** Reads the chosen files into notes ready to add. A file that can't be read is skipped. */
export async function parseImportedFiles(files: FileList | File[]): Promise<ImportedNote[]> {
  const notes: ImportedNote[] = [];
  for (const file of Array.from(files)) {
    try {
      if (/\.(zip|textpack|bear2bk)$/i.test(file.name)) notes.push(...(await readZip(file)));
      else notes.push(...(await readFile(file.name, await file.text(), noPictures)));
    } catch (err) {
      console.error('Could not read a file:', err);
    }
  }
  return notes;
}
