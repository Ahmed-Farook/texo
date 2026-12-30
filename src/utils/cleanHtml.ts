import { isSafeLink } from './links';

/**
 * Turns a page or note from another app into the blocks texō's editor knows, so nothing is dropped or
 * flattened when the note opens. Anything unknown keeps its text; scripts and styles are left out.
 */

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Gives the picture as a data: address, or null if the file isn't there. */
export type PictureFinder = (src: string) => Promise<string | null>;

const SKIP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'template', 'noscript', 'iframe', 'object', 'svg', 'colgroup', 'button', 'select', 'textarea']);
const BLOCK = new Set(
  'address article aside blockquote body center dd details div dl dt en-note fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul'.split(' ')
);
const TASKS = '<ul data-type="taskList">';

const tagOf = (node: Node) => (node.nodeType === 1 ? (node as Element).tagName.toLowerCase() : '');
const styleOf = (el: Element) => (el.getAttribute('style') || '').toLowerCase().replace(/\s/g, '');
const isBlock = (node: Node) => BLOCK.has(tagOf(node));
const hasBlock = (el: Element): boolean => Array.from(el.childNodes).some((c) => isBlock(c) || (c.nodeType === 1 && hasBlock(c as Element)));
const textOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent || '';

/** The checkbox at the start of a line: true or false for its state, null if there is none. Removes it. */
function takeCheckbox(el: Element, isMarkdown: boolean): boolean | null {
  const style = styleOf(el);
  const done = style.match(/--en-checked:(true|false)/);
  if (done) return done[1] === 'true';
  if (el.getAttribute('data-type') === 'taskItem') {
    const checked = el.getAttribute('data-checked') === 'true';
    el.querySelector('label')?.remove();
    return checked;
  }
  for (let node: Node | null = el.firstChild; node; ) {
    if (node.nodeType === 3) {
      const text = node.textContent || '';
      if (!text.trim()) {
        node = node.nextSibling;
        continue;
      }
      const mark = text.match(isMarkdown ? /^\s*(?:\[([ xX])\](?:\s+|$)|([☐☑☒✅])\s*)/ : /^\s*(?:([☐☑☒])\s*)/);
      if (!mark) return null;
      node.textContent = text.slice(mark[0].length);
      return isMarkdown ? /[xX]/.test(mark[1] || '') || /[☑☒✅]/.test(mark[2] || '') : mark[1] !== '☐';
    }
    if (node.nodeType !== 1) {
      node = node.nextSibling;
      continue;
    }
    const child = node as Element;
    const tag = tagOf(child);
    if (tag === 'input' && child.getAttribute('type') === 'checkbox') {
      child.remove();
      return child.hasAttribute('checked');
    }
    if (tag === 'en-todo') {
      child.remove();
      return child.getAttribute('checked') === 'true';
    }
    // Notion
    if (child.classList.contains('checkbox')) {
      child.remove();
      return child.classList.contains('checkbox-on');
    }
    if (tag === 'ul' || tag === 'ol' || tag === 'table' || tag === 'pre' || tag === 'code') return null;
    if (!child.firstChild) {
      node = child.nextSibling;
      continue;
    }
    return takeCheckbox(child, isMarkdown);
  }
  return null;
}

export async function cleanBlocks(root: Element, findPicture: PictureFinder, isMarkdown = false): Promise<string[]> {
  // Pictures are blocks in texō, so one inside a line goes right below it
  let pictures: string[] = [];

  const picture = async (el: Element) => {
    const src = (el.getAttribute('src') || (el.getAttribute('hash') ? `enex:${el.getAttribute('hash')}` : '')).trim();
    const alt = el.getAttribute('alt') || '';
    const found = /^(https?:)?\/\//i.test(src) ? src : src ? await findPicture(src) : null;
    if (!found) {
      const name = alt || (src.startsWith('enex:') || src.startsWith('data:') ? '' : src.split('/').pop() || '');
      if (name) pictures.push(`<p>[${escapeHtml(name)}]</p>`);
      return;
    }
    const strokes = el.getAttribute('data-strokes');
    pictures.push(`<img src="${escapeHtml(found)}"${alt ? ` alt="${escapeHtml(alt)}"` : ''}${strokes ? ` data-strokes="${escapeHtml(strokes)}"` : ''}>`);
  };

  const inline = async (node: Node): Promise<string> => {
    if (node.nodeType === 3) return escapeHtml((node.textContent || '').replace(/[\t\n\r ]+/g, ' '));
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    const tag = tagOf(el);
    if (SKIP.has(tag) || tag === 'input') return '';
    if (tag === 'br') return '<br>';
    if (tag === 'img' || tag === 'en-media') {
      await picture(el);
      return '';
    }
    if (el.classList.contains('katex') || el.classList.contains('notion-text-equation-token')) {
      const tex = el.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
      if (tex) return escapeHtml(`$${tex}$`);
    }
    if (tag === 'code' || tag === 'kbd' || tag === 'tt' || tag === 'samp') return el.textContent ? `<code>${escapeHtml(el.textContent)}</code>` : '';

    let html = '';
    for (const child of Array.from(el.childNodes)) html += await inline(child);
    if (!html) return '';
    const style = styleOf(el);
    const isBold = tag === 'strong' || tag === 'b' ? !/font-weight:(normal|400)/.test(style) : /font-weight:(bold|[6-9]00)/.test(style);
    if (tag === 'a') {
      const href = el.getAttribute('href');
      if (isSafeLink(href)) html = `<a href="${escapeHtml(href)}">${html}</a>`;
    }
    if (isBold) html = `<strong>${html}</strong>`;
    if (tag === 'em' || tag === 'i' || /font-style:italic/.test(style)) html = `<em>${html}</em>`;
    if (tag === 'u' || tag === 'ins' || (tag !== 'a' && /text-decoration[a-z-]*:[^;]*underline/.test(style))) html = `<u>${html}</u>`;
    if (tag === 's' || tag === 'del' || tag === 'strike' || /text-decoration[a-z-]*:[^;]*line-through/.test(style)) html = `<s>${html}</s>`;
    if (tag === 'mark' || /--en-highlight:/.test(style)) html = `<mark>${html}</mark>`;
    return html;
  };

  const list = async (el: Element): Promise<string[]> => {
    const tag = tagOf(el) === 'ol' ? 'ol' : 'ul';
    const items: { isTask: boolean; html: string }[] = [];
    let place = Number(el.getAttribute('start')) || 1;
    for (const child of Array.from(el.children)) {
      const childTag = tagOf(child);
      // Some apps put an inner list next to its item instead of inside it
      if (childTag === 'ul' || childTag === 'ol') {
        const inner = (await list(child)).join('');
        const last = items[items.length - 1];
        if (last) last.html += inner;
        else items.push({ isTask: false, html: `<p></p>${inner}` });
        continue;
      }
      if (SKIP.has(childTag)) continue;
      const done = takeCheckbox(child, isMarkdown);
      const content = await blocks(child);
      const first = content[0]?.match(/^<h[1-3]>(.*)<\/h[1-3]>$/s);
      if (first) content[0] = `<p><strong>${first[1]}</strong></p>`;
      else if (!content[0]?.startsWith('<p>')) content.unshift('<p></p>');
      items.push({ isTask: done !== null, html: (done === null ? '' : done ? 'true|' : 'false|') + content.join('') });
    }
    const out: string[] = [];
    for (let i = 0; i < items.length; ) {
      const { isTask } = items[i];
      let html = '';
      const start = place;
      for (; i < items.length && items[i].isTask === isTask; i++, place++) {
        if (!isTask) html += `<li>${items[i].html}</li>`;
        else {
          const cut = items[i].html.indexOf('|');
          const checked = items[i].html.slice(0, cut) === 'true';
          html += `<li data-type="taskItem" data-checked="${checked}"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div>${items[i].html.slice(cut + 1)}</div></li>`;
        }
      }
      out.push(isTask ? `${TASKS}${html}</ul>` : `<${tag}${tag === 'ol' && start > 1 ? ` start="${start}"` : ''}>${html}</${tag}>`);
    }
    return out;
  };

  const table = async (el: Element): Promise<string[]> => {
    let html = '';
    for (const row of Array.from(el.querySelectorAll('tr')).filter((r) => r.closest('table') === el)) {
      let cells = '';
      for (const cell of Array.from(row.children)) {
        const tag = tagOf(cell);
        if (tag !== 'td' && tag !== 'th') continue;
        const span = ['colspan', 'rowspan'].map((a) => (Number(cell.getAttribute(a)) > 1 ? ` ${a}="${Number(cell.getAttribute(a))}"` : '')).join('');
        // A table inside a cell can't be shown
        const inner = (await blocks(cell)).map((b) => (b.startsWith('<table') ? `<p>${escapeHtml(textOf(b.replace(/<\/(td|th)>/g, ' </$1>')).trim())}</p>` : b));
        cells += `<${tag}${span}>${inner.join('') || '<p></p>'}</${tag}>`;
      }
      if (cells) html += `<tr>${cells}</tr>`;
    }
    return html ? [`<table><tbody>${html}</tbody></table>`] : [];
  };

  const code = (el: Element): string => {
    const language = `${el.querySelector('code')?.className || ''} ${el.className}`.match(/\blang(?:uage)?-([\w+#.-]+)/)?.[1];
    const walk = (node: Node): string => {
      if (node.nodeType === 3) return node.textContent || '';
      if (tagOf(node) === 'br') return '\n';
      const inner = Array.from(node.childNodes).map(walk).join('');
      return tagOf(node) === 'div' || tagOf(node) === 'p' ? `${inner.replace(/\n$/, '')}\n` : inner;
    };
    const text = Array.from(el.childNodes).map(walk).join('').replace(/\n+$/, '');
    return `<pre><code${language ? ` class="language-${escapeHtml(language.toLowerCase())}"` : ''}>${escapeHtml(text)}</code></pre>`;
  };

  const block = async (el: Element): Promise<string[]> => {
    const tag = tagOf(el);
    if (el.getAttribute('data-type') === 'math-block') return [`<div data-type="math-block" data-latex="${escapeHtml(el.getAttribute('data-latex') || '')}"></div>`];
    if (tag === 'hr') return ['<hr>'];
    if (tag === 'ul' || tag === 'ol') return list(el);
    if (tag === 'table') return table(el);
    if (tag === 'pre' || /--en-codeblock:true/.test(styleOf(el))) return [code(el)];
    if (tag === 'blockquote') {
      const inner = await blocks(el);
      // Obsidian and GitHub: "> [!note] Title"
      const callout = inner[0]?.match(/^<p>\[!([\w-]+)\][+-]?\s*(.*?)(?:<br>(.*))?<\/p>$/s);
      if (callout) {
        const name = callout[1][0].toUpperCase() + callout[1].slice(1).toLowerCase();
        inner.splice(0, 1, `<p><strong>${callout[2] || name}</strong></p>`, ...(callout[3] ? [`<p>${callout[3]}</p>`] : []));
      }
      return inner.length ? [`<blockquote>${inner.join('')}</blockquote>`] : [];
    }
    if (/^h[1-6]$/.test(tag) && !hasBlock(el)) {
      const level = Math.min(3, Number(tag[1]));
      const text = (await inline(el)).replace(/(<br>)+/g, ' ').trim();
      const below = pictures;
      pictures = [];
      return [...(text ? [`<h${level}>${text}</h${level}>`] : []), ...below];
    }
    if (tag === 'summary') {
      const inner = await blocks(el);
      return inner.map((b) => b.replace(/^<p>(.*)<\/p>$/s, '<p><strong>$1</strong></p>'));
    }
    if (tag !== 'body' && tag !== 'en-note' && !el.querySelector('ul,ol,table')) {
      const done = hasBlock(el) ? null : takeCheckbox(el, false);
      if (done !== null) {
        const inner = (await blocks(el)).join('') || '<p></p>';
        return [`${TASKS}<li data-type="taskItem" data-checked="${done}"><label><input type="checkbox"${done ? ' checked="checked"' : ''}><span></span></label><div>${inner}</div></li></ul>`];
      }
    }
    return blocks(el);
  };

  /** Everything inside an element, with loose text gathered into paragraphs. */
  const blocks = async (el: Element): Promise<string[]> => {
    const out: string[] = [];
    let line = '';
    const endLine = () => {
      const text = line.replace(/^\s+|\s+$/g, '').replace(/\s*<br>$/, '');
      if (text) out.push(`<p>${text.replace(/\s*<br>\s*/g, '<br>')}</p>`);
      // An empty line someone left on purpose
      else if (line.includes('<br>') && !pictures.length) out.push('<p></p>');
      line = '';
      out.push(...pictures);
      pictures = [];
    };
    for (const child of Array.from(el.childNodes)) {
      const tag = tagOf(child);
      if (SKIP.has(tag)) continue;
      if (isBlock(child) || (tag && hasBlock(child as Element))) {
        endLine();
        out.push(...(await block(child as Element)));
      } else line += await inline(child);
    }
    endLine();
    return out;
  };

  const out: string[] = [];
  for (const b of await blocks(root)) {
    const last = out.length - 1;
    // Apps without real checklists give one box per line
    if (b.startsWith(TASKS) && out[last]?.startsWith(TASKS)) out[last] = out[last].slice(0, -5) + b.slice(TASKS.length);
    else out.push(b);
  }
  return out;
}
