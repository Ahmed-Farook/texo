import Image from '@tiptap/extension-image';
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { compressImageFile } from '../utils/imageCompressor';
import { linkName, loadPicture, openLink } from '../utils/links';

const isElsewhere = (src: unknown): src is string => /^(https?:)?\/\//i.test(String(src || ''));

function pictureButton(editor: Editor, src: string, getPos: () => number | undefined): HTMLElement {
  const url = src.startsWith('//') ? `https:${src}` : src;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'remote-picture';
  button.contentEditable = 'false';
  const site = linkName(url);
  const title = document.createElement('strong');
  const detail = document.createElement('span');
  title.textContent = `Picture from ${site}`;
  detail.textContent = editor.isEditable ? 'Tap to download it into this note' : 'Tap to open it in your browser';
  button.append(title, detail);

  let hasFailed = false;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (hasFailed || !editor.isEditable) return openLink(url);
    button.disabled = true;
    detail.textContent = 'Downloading...';
    const blob = await loadPicture(url);
    const saved = blob && (await compressImageFile(blob, 1200, 0.82).catch(() => ''));
    // The button moves along with the text around it
    const pos = getPos();
    const node = pos === undefined || editor.isDestroyed ? null : editor.state.doc.nodeAt(pos - 1);
    if (saved && node?.type.name === 'image' && node.attrs.src === src) {
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos! - 1, undefined, { ...node.attrs, src: saved }));
      return;
    }
    hasFailed = true;
    button.disabled = false;
    detail.textContent = `${site} doesn't allow that. Tap to open it in your browser`;
  });
  return button;
}

function markPictures(doc: ProseMirrorNode, editor: Editor): DecorationSet {
  const found: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'image' || !isElsewhere(node.attrs.src)) return;
    found.push(
      Decoration.widget(pos + node.nodeSize, (_view, getPos) => pictureButton(editor, node.attrs.src, getPos), {
        side: -1,
        key: `picture:${node.attrs.src}:${editor.isEditable}`,
        stopEvent: () => true,
        ignoreSelection: true,
      })
    );
  });
  return DecorationSet.create(doc, found);
}

const pictureKey = new PluginKey('remotePictures');

/**
 * Pictures in a note. One that sits on another website isn't loaded by itself, because that would tell
 * the site who opened the note and when. A button downloads it into the note instead.
 * Drawings keep their strokes in data-strokes, so they can be edited again.
 */
export const NoteImage = Image.extend({
  name: 'image',

  addAttributes() {
    return {
      ...this.parent?.(),
      'data-strokes': {
        default: null,
        parseHTML: (element) => element.getAttribute('data-strokes'),
        renderHTML: (attributes) => {
          if (!attributes['data-strokes']) return {};
          return { 'data-strokes': attributes['data-strokes'] };
        },
      },
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      ...(this.parent?.() || []),
      new Plugin({
        key: pictureKey,
        props: { decorations: (state) => markPictures(state.doc, editor) },
      }),
    ];
  },
}).configure({ inline: false, allowBase64: true, HTMLAttributes: { class: 'note-drawing-image' } });
