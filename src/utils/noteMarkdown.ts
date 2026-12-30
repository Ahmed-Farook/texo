import { isSafeLink, toLink } from './links';

/** Writes a note as Markdown that Obsidian, Notion, Apple Notes, Joplin and the like read the same way. */

/** Whether a link's text already shows where it goes. */
export const isAddressText = (text: string, href: string): boolean => {
  const shown = toLink(text);
  return shown !== null && new URL(shown).href === new URL(href).href;
};

const tagOf = (node: Node) => (node.nodeType === 1 ? (node as Element).tagName.toLowerCase() : '');
const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'table', 'hr', 'img']);

/** Marks that would turn into formatting. Formulas and addresses stay as they are. */
const escapeText = (text: string): string =>
  text
    .split(/(\$[^\s$](?:[^$\n]*[^\s$])?\$(?!\d)|https?:\/\/[^\s<>]+)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/\\(?=[!-/:-@[-`{-~])/g, '\\\\')
            .replace(/[*`]/g, '\\$&')
            .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
            .replace(/~~|==/g, (m) => `\\${m[0]}\\${m[0]}`)
            .replace(/<(?=[a-z/!?])/gi, '\\<')
            .replace(/&(?=#?\w+;)/g, '\\&')
            .replace(/\](?=\()/g, '\\]')
    )
    .join('');

/** The start of a line can also mean something: "# ", "- ", "1. ", "> " */
const escapeLineStart = (line: string): string =>
  line.replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|>|-{3,}\s*$|={2,}\s*$|\[(?=[ xX]\]))/, '$1\\$2').replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2');

export function htmlToMarkdown(html: string, savePicture: (src: string) => string = (src) => src): string {
  if (!html) return '';
  // DOMParser never runs scripts or event handlers found in the note
  const body = new DOMParser().parseFromString(html, 'text/html').body;

  const wrap = (text: string, before: string, after = before) => {
    const [, start, inner, end] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return inner ? `${start}${before}${inner}${after}${end}` : text;
  };

  const inline = (node: Node, lineBreak: string): string => {
    if (node.nodeType === 3) return escapeText((node.textContent || '').replace(/\u00a0/g, ' '));
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    const tag = tagOf(el);
    if (tag === 'br') return lineBreak;
    if (tag === 'img') return picture(el);
    if (tag === 'code') {
      const text = el.textContent || '';
      const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map((m) => m.length)) + 1);
      return text ? (/^`|`$/.test(text) ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`) : '';
    }
    const inner = Array.from(el.childNodes).map((c) => inline(c, lineBreak)).join('');
    if (tag === 'strong' || tag === 'b') return wrap(inner, '**');
    if (tag === 'em' || tag === 'i') return wrap(inner, '*');
    if (tag === 'u') return wrap(inner, '<u>', '</u>');
    if (tag === 's' || tag === 'del') return wrap(inner, '~~');
    if (tag === 'mark') return wrap(inner, '==');
    if (tag === 'a') {
      const href = el.getAttribute('href');
      if (!isSafeLink(href) || !inner.trim() || isAddressText(el.textContent || '', href)) return inner;
      const address = /[()\s]/.test(href) ? `<${href.replace(/\s/g, '%20')}>` : href;
      return wrap(inner.replace(/(?<!\\)[[\]]/g, '\\$&'), '[', `](${address})`);
    }
    return inner;
  };

  const picture = (el: Element) => {
    const src = el.getAttribute('src') || '';
    if (!/^(https?:|data:image\/)/i.test(src)) return '';
    const alt = (el.getAttribute('alt') || '').replace(/[[\]\n]/g, ' ').trim();
    const address = src.startsWith('data:') ? savePicture(src) : src;
    return `![${alt}](${/[()\s]/.test(address) ? `<${address}>` : address})`;
  };

  const line = (el: Element, lineBreak = '  \n') =>
    Array.from(el.childNodes).map((c) => inline(c, lineBreak)).join('').trim();
  const indent = (text: string, by: string) => text.replace(/\n(?!\n|$)/g, `\n${by}`);

  const list = (el: Element): string => {
    let place = Number(el.getAttribute('start')) || 1;
    const items = Array.from(el.children).filter((c) => tagOf(c) === 'li').map((li) => {
      const isTask = li.getAttribute('data-type') === 'taskItem' || Boolean(li.querySelector(':scope > input[type=checkbox], :scope > label > input[type=checkbox]'));
      const isDone = li.getAttribute('data-checked') === 'true' || (isTask && Boolean(li.querySelector('input[checked]')) && !li.hasAttribute('data-checked'));
      const marker = tagOf(el) === 'ol' ? `${place++}. ` : '- ';
      const inside = isTask ? li.querySelector(':scope > div') || li : li;
      const parts = blocks(inside);
      let text = parts[0]?.md || '';
      parts.slice(1).forEach((p) => (text += (p.isList ? '\n' : '\n\n') + p.md));
      // Four spaces: some apps don't see an inner list with fewer
      return marker + (isTask ? `[${isDone ? 'x' : ' '}] ` : '') + indent(text, ' '.repeat(Math.max(4, marker.length)));
    });
    return items.join('\n');
  };

  const table = (el: Element): string => {
    const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
      Array.from(tr.children).flatMap((cell) => {
        const parts = Array.from(cell.children).some((c) => BLOCKS.has(tagOf(c)))
          ? Array.from(cell.children).flatMap((c) => (/^[uo]l$/.test(tagOf(c)) ? Array.from(c.querySelectorAll('li')).map((li) => `• ${line(li, ' ')}`) : [tagOf(c) === 'img' ? picture(c) : line(c, '<br>')]))
          : [line(cell, '<br>')];
        const text = parts.filter(Boolean).join('<br>').replace(/\n/g, ' ').replace(/\|/g, '\\|');
        return [text, ...Array(Math.max(0, (Number(cell.getAttribute('colspan')) || 1) - 1)).fill('')];
      })
    );
    const width = Math.max(0, ...rows.map((r) => r.length));
    if (!width) return '';
    const write = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] || ' ').join(' | ')} |`;
    return [write(rows[0]), write(Array(width).fill('---')), ...rows.slice(1).map(write)].join('\n');
  };

  type Part = { md: string; isList?: boolean };
  const block = (el: Element): Part[] => {
    const tag = tagOf(el);
    if (el.getAttribute('data-type') === 'math-block') {
      const latex = (el.getAttribute('data-latex') || '').trim();
      return latex ? [{ md: `$$\n${latex}\n$$` }] : [];
    }
    if (/^h[1-6]$/.test(tag)) {
      const text = line(el, ' ');
      return text ? [{ md: `${'#'.repeat(Number(tag[1]))} ${text}` }] : [];
    }
    if (tag === 'hr') return [{ md: '---' }];
    if (tag === 'img') return [{ md: picture(el) }].filter((p) => p.md);
    if (tag === 'ul' || tag === 'ol') return [{ md: list(el), isList: true }].filter((p) => p.md);
    if (tag === 'table') return [{ md: table(el) }].filter((p) => p.md);
    if (tag === 'pre') {
      const text = (el.textContent || '').replace(/\n+$/, '');
      const language = (el.querySelector('code')?.className.match(/language-([\w+#.-]+)/)?.[1] || '').replace(/^plaintext$/, '');
      const fence = '`'.repeat(Math.max(2, ...(text.match(/`{3,}/g) || []).map((m) => m.length)) + 1);
      return [{ md: `${fence}${language}\n${text}\n${fence}` }];
    }
    if (tag === 'blockquote') {
      const inner = blocks(el).map((p) => p.md).join('\n\n');
      return inner ? [{ md: inner.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n') }] : [];
    }
    return blocks(el);
  };

  const blocks = (el: Element): Part[] => {
    const out: Part[] = [];
    let text = '';
    const endLine = () => {
      const md = text.trim().split('\n').map(escapeLineStart).join('\n');
      if (md) out.push({ md });
      text = '';
    };
    for (const child of Array.from(el.childNodes)) {
      if (BLOCKS.has(tagOf(child))) {
        endLine();
        out.push(...block(child as Element));
      } else if (tagOf(child) !== 'label') text += inline(child, '  \n');
    }
    endLine();
    return out;
  };

  return blocks(body).map((p) => p.md).join('\n\n');
}
