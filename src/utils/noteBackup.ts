import JSZip from 'jszip';
import type { Folder, Note } from '../types/note';
import { isSealedNote, noteKind } from './lockedNote';
import { formatNoteForExport, sanitizeFilename, uniqueName } from './noteExportImport';
import { SYSTEM_FOLDERS } from './storage';
import { boardToPng, isWhiteboardNote, parseBoard } from './whiteboard';

/**
 * "Export all notes": a .zip with everything needed to bring the notes back exactly (texo-backup), and copies
 * that open without texō (Notes). Locked notes are only in texo-backup, encrypted with their own password.
 */
const INDEX = 'texo-backup/index.json';

const README = `These are your notes from texō.

- The "Notes" folder has copies you can open in any browser. Whiteboards are pictures. Pen drawings inside notes are only in "texo-backup".
- "texo-backup" is what texō needs to bring everything back exactly. To do that, choose Import notes in texō's Settings and pick this .zip file.

Anyone who has this file can read your notes, except the locked ones. Those are only in "texo-backup", and still need their own passwords.
`;

/** Locked before v0.4.5 and not opened since: its text isn't encrypted yet, so it must not go into a file. */
export const isUnencryptedLock = (note: Note): boolean => Boolean(note.isLocked) && !isSealedNote(note);

export async function createBackupZip(notes: Note[], folders: Folder[]): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Set<string>();
  const folderNames = new Map([...SYSTEM_FOLDERS, ...folders].map((f) => [f.id, f.name]));

  zip.file('Read me.txt', README);
  zip.file(INDEX, JSON.stringify({ type: 'texo-backup', v: 1, exportedAt: Date.now(), folders, count: notes.length }));
  for (const [i, note] of notes.entries()) {
    const { previousContentBackup, passwordHash, isDraft, isTrash, deletedAt, ...kept } = note;
    zip.file(`texo-backup/notes/${String(i + 1).padStart(5, '0')}.json`, JSON.stringify(kept));
    if (isSealedNote(note)) continue;

    const kind = noteKind(note);
    const section = kind === 'whiteboard' ? 'Whiteboards' : kind === 'checklist' ? 'Checklists' : folderNames.get(note.folderId) || 'Notes';
    const path = `Notes/${sanitizeFilename(section)}/${sanitizeFilename(note.title)}`;
    if (!isWhiteboardNote(note)) {
      zip.file(uniqueName(path, 'html', usedNames), formatNoteForExport(note, 'html').content);
    } else if (parseBoard(note.drawingStrokes).elements.length > 0) {
      // A board that can't be drawn is still in texo-backup
      const picture = await boardToPng(note).catch(() => null);
      if (picture) zip.file(uniqueName(path, 'png', usedNames), picture);
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 1 } });
}

export interface Backup {
  notes: Note[];
  folders: Folder[];
  /** Notes in the file that couldn't be read */
  damaged: number;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const time = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(value, Date.now()) : fallback;

/** Null if the file isn't a texō backup. */
export async function readBackupZip(file: File): Promise<Backup | null> {
  const zip = await JSZip.loadAsync(file).catch(() => null);
  // Safari unpacks downloads; zipped again, everything can be one folder deeper
  const index = zip && Object.values(zip.files).find((f) => (f.name === INDEX || f.name.endsWith(`/${INDEX}`)) && !f.name.startsWith('__MACOSX'));
  if (!zip || !index) return null;
  const root = index.name.slice(0, -'index.json'.length);
  let info: any = {};
  try {
    info = JSON.parse(await index.async('string')) ?? {};
  } catch (_) {
    // The notes themselves can still be fine
  }
  const folders: Folder[] = (Array.isArray(info.folders) ? info.folders : [])
    .filter((f: any) => text(f?.id) && text(f?.name).trim())
    .map((f: any) => ({ id: f.id, name: f.name.trim() }));

  const notes: Note[] = [];
  const entries = Object.values(zip.files)
    .filter((f) => !f.dir && f.name.startsWith(`${root}notes/`) && f.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name));
  let damaged = Math.max(0, (Number(info.count) || 0) - entries.length);
  for (const entry of entries) {
    try {
      const n = JSON.parse(await entry.async('string'));
      if (typeof n?.content !== 'string') throw new Error('Not a note');
      const createdAt = time(n.createdAt, Date.now());
      const note: Note = {
        id: text(n.id),
        title: text(n.title) || 'Untitled',
        content: n.content,
        plainTextPreview: text(n.plainTextPreview),
        drawingStrokes: text(n.drawingStrokes) || undefined,
        folderId: text(n.folderId) || 'default',
        isChecklist: n.isChecklist === true,
        isPinned: n.isPinned === true,
        isTrash: false,
        createdAt,
        updatedAt: time(n.updatedAt, createdAt),
      };
      if (isSealedNote(note)) {
        note.isLocked = true;
        note.passwordHint = text(n.passwordHint) || undefined;
      }
      notes.push(note);
    } catch (_) {
      damaged++;
    }
  }
  return { notes, folders, damaged };
}

/** What a backup adds. A note that's already here is left alone; one that differs is added next to it, never over it. */
export function planRestore(backup: Backup, current: Note[], currentFolders: Folder[], now: number): { notes: Note[]; folders: Folder[] } {
  const print = (n: Note) => JSON.stringify([n.title, n.content, n.drawingStrokes || '']);
  const here = current.filter((n) => !n.isTrash && !n.isPurged);
  const known = new Set(here.map(print));
  const versions = new Set(here.map((n) => `${n.id} ${n.updatedAt}`));

  const systemIds = new Set(SYSTEM_FOLDERS.map((f) => f.id));
  const added = new Map<string, Folder>();
  const folderFor = (id: string): string => {
    if (id === 'trash') return 'default';
    if (systemIds.has(id) || currentFolders.some((f) => f.id === id)) return id;
    const saved = backup.folders.find((f) => f.id === id);
    if (!saved) return 'default';
    const sameName = currentFolders.find((f) => f.name.toLowerCase() === saved.name.toLowerCase());
    if (sameName) return sameName.id;
    if (!added.has(id)) added.set(id, { id: `folder-${now}-${added.size}`, name: saved.name });
    return added.get(id)!.id;
  };

  const notes: Note[] = [];
  for (const note of backup.notes) {
    if (known.has(print(note)) || versions.has(`${note.id} ${note.updatedAt}`)) continue;
    known.add(print(note));
    // A new id: under the old one, a note deleted on another device would disappear again
    notes.push({
      ...note,
      id: `note-${now + notes.length}-${Math.random().toString(36).substring(2, 6)}`,
      folderId: folderFor(note.folderId),
    });
  }
  return { notes, folders: [...added.values()] };
}
