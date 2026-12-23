import type { Note } from '../types/note';

/**
 * A whiteboard is a note whose drawing holds a whole board instead of pen strokes. So it is encrypted,
 * synced, shared and deleted like any note, and versions of texō without whiteboards keep it intact
 * (they show its title and text, and ignore a drawing they don't know).
 */
const PREFIX = '{"type":"texo-whiteboard"';

export interface WhiteboardScene {
  elements: any[];
  files: Record<string, any>;
  background?: string;
}

export const DEFAULT_BOARD_COLOR = '#ffffff';

export const isWhiteboardNote = (note?: Pick<Note, 'drawingStrokes'> | null): boolean =>
  Boolean(note?.drawingStrokes?.startsWith(PREFIX));

export const serializeBoard = ({ elements, files, background }: WhiteboardScene): string =>
  JSON.stringify({ type: 'texo-whiteboard', version: 1, background, elements, files });

export const EMPTY_BOARD = serializeBoard({ elements: [], files: {}, background: DEFAULT_BOARD_COLOR });

// These run or load outside content. A shared board can come from anyone.
const BLOCKED_TYPES = new Set(['iframe', 'embeddable', 'magicframe']);

export function parseBoard(json?: string): WhiteboardScene {
  try {
    const parsed = JSON.parse(json || '');
    const files: Record<string, any> = {};
    for (const [id, file] of Object.entries<any>(parsed.files || {})) {
      if (typeof file?.dataURL === 'string' && file.dataURL.startsWith('data:image/')) files[id] = file;
    }
    return {
      elements: (Array.isArray(parsed.elements) ? parsed.elements : []).filter((e: any) => e && !BLOCKED_TYPES.has(e.type)),
      files,
      background: typeof parsed.background === 'string' ? parsed.background : DEFAULT_BOARD_COLOR,
    };
  } catch (_) {
    return { elements: [], files: {}, background: DEFAULT_BOARD_COLOR };
  }
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** What the list, search and older versions see of a board: its title and the text written on it. */
export function describeBoard(title: string, elements: any[]): Pick<Note, 'title' | 'content' | 'plainTextPreview'> {
  const texts = elements
    .filter((e) => e.type === 'text' && !e.isDeleted && typeof e.text === 'string' && e.text.trim())
    .map((e) => (e.originalText || e.text).trim() as string);
  const name = title.trim() || 'Whiteboard';
  return {
    title: name,
    content: `<h1>${escapeHtml(name)}</h1>${texts.map((t) => `<p>${escapeHtml(t)}</p>`).join('') || '<p></p>'}`,
    plainTextPreview: texts.join(' ').replace(/\s+/g, ' ').slice(0, 150) || (elements.length > 0 ? 'Drawing' : 'Empty whiteboard'),
  };
}

export async function boardToPng(note: Note): Promise<Blob> {
  const { renderBoard } = await import('../components/Whiteboard/excalidraw');
  return renderBoard(parseBoard(note.drawingStrokes));
}
