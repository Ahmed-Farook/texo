import type { Note } from '../types/note';
import { isSealedNote } from './lockedNote';

/**
 * Earlier versions of notes, kept on this device only. A version is saved when a new round of editing
 * starts, and before anything that removes a lot at once (also when that came from another device). Locked notes are kept encrypted, like the notes themselves.
 *
 * It has its own database: the notes' one can't gain a table while another tab has it open.
 */
export interface NoteVersion {
  id?: number;
  noteId: string;
  /** Whose note: versions leave this device with the account */
  owner: string;
  savedAt: number;
  title: string;
  content: string;
  plainTextPreview: string;
  drawingStrokes?: string;
  isChecklist?: boolean;
}

const DB_NAME = 'texo-history';
const NEW_ROUND_MS = 5 * 60 * 1000;
const KEEP_MS = 60 * 24 * 60 * 60 * 1000;
const KEEP_COUNT = 30;
const KEEP_BYTES = 15_000_000;

let dbPromise: Promise<IDBDatabase> | null = null;
let queue: Promise<unknown> = Promise.resolve();
const lastSavedAt = new Map<string, number>();

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true });
      store.createIndex('noteId', 'noteId');
      store.createIndex('owner', 'owner');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** One after another, and never in the way of saving the note itself. */
function run<T>(work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const next = queue.then(async () => work((await openDb()).transaction('versions', 'readwrite').objectStore('versions')));
  queue = next.catch((err) => console.warn('Version history:', err));
  return next;
}

const text = (html: string) => html.replace(/<[^>]*>/g, '').trim();
const isEmpty = (n: Note) => !text(n.content.replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, '')) && !/<img|<table/i.test(n.content) && !n.drawingStrokes;
const size = (v: NoteVersion) => v.content.length + (v.drawingStrokes?.length ?? 0);

/** Called with every saved change; decides whether `before` is worth keeping. */
export function recordChange(owner: string, before: Note, after: Note, always = false): void {
  if (before.isDraft || isEmpty(before)) return;
  if (before.title === after.title && before.content === after.content && before.drawingStrokes === after.drawingStrokes) return;
  // Locking or unlocking isn't an edit, and the readable text must not outlive the lock
  if (isSealedNote(before) !== isSealedNote(after)) return;

  const now = Date.now();
  const lost = text(before.content).length - text(after.content).length;
  const isBigLoss = lost > 200 || (lost > 20 && lost > text(before.content).length / 2);
  if (!always && !isBigLoss && now - (lastSavedAt.get(before.id) ?? 0) < NEW_ROUND_MS) return;
  lastSavedAt.set(before.id, now);

  const version: NoteVersion = {
    noteId: before.id,
    owner,
    savedAt: before.updatedAt,
    title: before.title,
    content: before.content,
    plainTextPreview: before.plainTextPreview,
    drawingStrokes: before.drawingStrokes,
    isChecklist: before.isChecklist,
  };
  run(async (store) => {
    const saved = (await request(store.index('noteId').getAll(before.id))) as NoteVersion[];
    if (saved.some((v) => v.title === version.title && v.content === version.content && v.drawingStrokes === version.drawingStrokes)) return;
    store.add(version);
    // Newest first: drop what's too old or doesn't fit
    let bytes = size(version);
    saved
      .sort((a, b) => b.savedAt - a.savedAt)
      .forEach((v, i) => {
        bytes += size(v);
        if (i + 2 > KEEP_COUNT || bytes > KEEP_BYTES || now - v.savedAt > KEEP_MS) store.delete(v.id!);
      });
  }).catch(() => {});
}

/** Newest first */
export const getVersions = (noteId: string): Promise<NoteVersion[]> =>
  run(async (store) => ((await request(store.index('noteId').getAll(noteId))) as NoteVersion[]).sort((a, b) => b.savedAt - a.savedAt));

async function deleteBy(index: 'noteId' | 'owner', value: string): Promise<void> {
  await run(async (store) => {
    const keys = await request(store.index(index).getAllKeys(value));
    keys.forEach((k) => store.delete(k));
  });
}

export const forgetVersions = (noteId: string): Promise<void> => {
  lastSavedAt.delete(noteId);
  return deleteBy('noteId', noteId);
};

/** After signing out: the account's old versions leave this device like its notes. */
export const forgetOwnerVersions = (owner: string): Promise<void> => deleteBy('owner', owner);

/** The notes now belong to another space on this device (added to an account, or kept after deleting one). */
export const moveOwnerVersions = (from: string, to: string): Promise<void> =>
  run(async (store) => {
    const versions = (await request(store.index('owner').getAll(from))) as NoteVersion[];
    versions.forEach((v) => store.put({ ...v, owner: to }));
  });

export async function deleteAllVersions(): Promise<void> {
  (await dbPromise?.catch(() => null))?.close();
  dbPromise = null;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
