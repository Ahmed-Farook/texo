import { Link, LinkOptions } from '@tiptap/extension-link';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { findWebAddresses, isSafeLink } from '../utils/links';

/**
 * Written-out web addresses work as links without changing the note, so they also work in older notes
 * and stay plain text for older versions of texō.
 */
function markWebAddresses(doc: ProseMirrorNode): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    if (block.type.spec.code) return false;
    // One text for the whole block, so formatting inside an address doesn't split it. Everything else
    // in a line (a line break) takes up one position, and one character here.
    const text = block.textBetween(0, block.content.size, undefined, '\n');
    for (const { start, end, url } of findWebAddresses(text)) {
      const from = pos + 1 + start;
      const to = pos + 1 + end;
      let isFree = true;
      doc.nodesBetween(from, to, (node) => {
        if (node.marks.some((mark) => mark.type.name === 'link' || mark.type.spec.code)) isFree = false;
      });
      if (isFree) found.push(Decoration.inline(from, to, { class: 'note-link', 'data-url': url }));
    }
    return false;
  });
  return DecorationSet.create(doc, found);
}

const webAddressKey = new PluginKey<DecorationSet>('webAddresses');

/** Links in a note. Only the address is saved, and only one that is safe to open. */
export const NoteLink = Link.extend<LinkOptions & { onEdit?: () => void }>({
  addAttributes() {
    return { href: { default: null, parseHTML: (element) => element.getAttribute('href')?.trim() ?? null } };
  },

  // Pasted addresses are already covered by markWebAddresses
  addPasteRules() {
    return [];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-k': () => {
        this.options.onEdit?.();
        return Boolean(this.options.onEdit);
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() || []),
      new Plugin({
        key: webAddressKey,
        state: {
          init: (_config, state) => markWebAddresses(state.doc),
          apply: (tr, old) => (tr.docChanged ? markWebAddresses(tr.doc) : old),
        },
        props: { decorations: (state) => webAddressKey.getState(state) },
      }),
    ];
  },
}).configure({
  autolink: false,
  openOnClick: false,
  linkOnPaste: true,
  defaultProtocol: 'https',
  isAllowedUri: (url) => isSafeLink(url),
  HTMLAttributes: { class: 'note-link', target: '_blank', rel: 'noopener noreferrer nofollow' },
});
