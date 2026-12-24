import { Folder, Note } from '../types/note';
import { deleteAllVersions, forgetVersions, recordChange } from './noteHistory';

/**
 * Keeps notes and folders on this device, in IndexedDB. localStorage (the old home) only holds about
 * 5 MB, which photos and drawings filled up; IndexedDB can use a large share of the free disk space.
 *
 * Everything is loaded into memory once at startup (initNoteStore), so reads stay synchronous. Saves
 * update memory, write the changed notes to a small journal in localStorage at once, and reach
 * IndexedDB a moment later. If the app closes in between, the journal is applied at the next start.
 *
 * The notes loaded belong to one "owner" (an account, or "guest": see accountSpace.ts). Switching
 * owners is one IndexedDB transaction, so it happens completely or not at all, and a save made for
 * the previous owner is never written over the new one.
 */

export interface Space {
  notes: Note[];
  folders: Folder[];
}

const DB_NAME = 'texo';
const OWNER_MIRROR_KEY = 'texo_notes_owner_v1'; // copy for synchronous reads and other tabs
const VERSION_KEY = 'texo_store_version_v1'; // changes after every owner switch, for other tabs
const JOURNAL_KEY = 'texo_store_journal_v1';
const LEGACY = {
  notes: 'apple_notes_data_v1',
  backup: 'apple_notes_backup_v1',
  folders: 'apple_notes_folders_v1',
  space: 'texo_space_v1:',
};

type Change = { owner: string; notes: Map<string, Note | null>; folders?: Folder[] };

let db: IDBDatabase | null = null;
let owner = 'guest';
let notesList: Note[] | null = null; // null: never saved (first run)
let notesById = new Map<string, Note>();
let backups = new Map<string, Note>();
let folders: Folder[] | null = null;
let spaces = new Map<string, Space>();

let pending: Change = { owner, notes: new Map() };
let inFlight: Change | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let healthy = true;
const healthListeners = new Set<(ok: boolean) => void>();
let onStale: () => void = () => window.location.reload();

const text = (html?: string) => (html || '').replace(/<[^>]*>/g, '').trim();
const isQuotaError = (err: unknown) =>
  err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22);

function setHealthy(ok: boolean) {
  if (ok === healthy) return;
  healthy = ok;
  healthListeners.forEach((fn) => fn(ok));
}

/** Called with false when notes can't be saved on this device (usually: it's full), true once they can. */
export function onStorageHealth(fn: (ok: boolean) => void): () => void {
  healthListeners.add(fn);
  return () => healthListeners.delete(fn);
}
export const isStorageHealthy = () => healthy;

// ---- IndexedDB helpers -------------------------------------------------------------------------

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new DOMException('Aborted', 'AbortError'));
  });
const request = <T>(req: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('No IndexedDB'));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('notes');
      d.createObjectStore('backups');
      d.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
    setTimeout(() => reject(new Error('IndexedDB timed out')), 4000);
  });
}

const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};

// ---- Startup -----------------------------------------------------------------------------------

function readLegacy(): { owner: string | null; notes: Note[] | null; backup: Note[]; folders: Folder[] | null; spaces: Map<string, Space> } {
  const parse = (key: string) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (_) {
      return null;
    }
  };
  const legacySpaces = new Map<string, Space>();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) || '';
    if (!key.startsWith(LEGACY.space)) continue;
    const space = parse(key);
    if (space && Array.isArray(space.notes)) legacySpaces.set(key.slice(LEGACY.space.length), space);
  }
  let notes = parse(LEGACY.notes);
  if (!Array.isArray(notes)) notes = Array.isArray(parse(LEGACY.backup)) ? parse(LEGACY.backup) : null;
  const folderList = parse(LEGACY.folders);
  return {
    owner: localStorage.getItem(OWNER_MIRROR_KEY),
    notes,
    backup: Array.isArray(parse(LEGACY.backup)) ? parse(LEGACY.backup) : [],
    folders: Array.isArray(folderList) ? folderList : null,
    spaces: legacySpaces,
  };
}

/** Whoever is signed in, from the saved login (for the very first start, before any owner was saved). */
function signedInUserId(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      if (!/^sb-.+-auth-token$/.test(key)) continue;
      const id = JSON.parse(localStorage.getItem(key) || 'null')?.user?.id;
      if (typeof id === 'string' && id) return id;
    }
  } catch (_) {}
  return null;
}

function applyJournal() {
  let journal: any = null;
  try {
    journal = JSON.parse(localStorage.getItem(JOURNAL_KEY) || 'null');
  } catch (_) {}
  if (!journal || journal.owner !== owner) {
    localStorage.removeItem(JOURNAL_KEY);
    return;
  }
  // These changes were made but may not have reached IndexedDB: apply them and save them again
  for (const [id, note] of Object.entries(journal.notes || {})) {
    pending.notes.set(id, note as Note | null);
    if (note) notesById.set(id, note as Note);
    else notesById.delete(id);
  }
  if (Array.isArray(journal.folders)) {
    folders = journal.folders;
    pending.folders = journal.folders;
  }
  notesList = [...notesById.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

let initPromise: Promise<void> | null = null;

/** Loads everything; the app renders after this. Moves notes out of localStorage the first time. */
export function initNoteStore(): Promise<void> {
  initPromise ??= (async () => {
    try {
      db = await openDb();
      const tx = db.transaction(['notes', 'backups', 'kv'], 'readonly');
      const kv = tx.objectStore('kv');
      const [savedOwner, notesSaved, noteValues, backupValues, savedFolders, kvKeys] = await Promise.all([
        request(kv.get('owner')),
        request(kv.get('notesSaved')),
        request(tx.objectStore('notes').getAll()),
        request(tx.objectStore('backups').getAll()),
        request(kv.get('folders')),
        request(kv.getAllKeys()),
      ]);

      if (savedOwner === undefined) {
        // First start with IndexedDB: bring over what localStorage had
        const legacy = readLegacy();
        owner = legacy.owner || signedInUserId() || 'guest';
        notesList = legacy.notes;
        folders = legacy.folders;
        spaces = legacy.spaces;
        legacy.backup.forEach((n) => n?.id && backups.set(n.id, n));
        const write = db.transaction(['notes', 'backups', 'kv'], 'readwrite');
        (notesList || []).forEach((n) => write.objectStore('notes').put(n, n.id));
        backups.forEach((n, id) => write.objectStore('backups').put(n, id));
        if (folders) write.objectStore('kv').put(folders, 'folders');
        spaces.forEach((space, id) => write.objectStore('kv').put(space, 'space:' + id));
        if (notesList) write.objectStore('kv').put(true, 'notesSaved');
        write.objectStore('kv').put(owner, 'owner');
        await done(write);
        // Only now that they're safely in IndexedDB: free the space they used
        [LEGACY.notes, LEGACY.backup, LEGACY.folders, ...[...spaces.keys()].map((id) => LEGACY.space + id)].forEach(
          (key) => localStorage.removeItem(key)
        );
      } else {
        owner = savedOwner;
        notesList = notesSaved ? (noteValues as Note[]) : null;
        (backupValues as Note[]).forEach((n) => backups.set(n.id, n));
        folders = (savedFolders as Folder[] | undefined) ?? null;
        const spaceKeys = (kvKeys as string[]).filter((k) => typeof k === 'string' && k.startsWith('space:'));
        const read = db.transaction('kv', 'readonly').objectStore('kv');
        const values = await Promise.all(spaceKeys.map((k) => request(read.get(k))));
        spaceKeys.forEach((k, i) => values[i] && spaces.set(k.slice(6), values[i] as Space));
      }
    } catch (err) {
      // No usable IndexedDB (very old or locked-down browser): keep using localStorage
      console.warn('IndexedDB unavailable, notes stay in localStorage:', err);
      db = null;
      const legacy = readLegacy();
      owner = legacy.owner || signedInUserId() || 'guest';
      notesList = legacy.notes;
      folders = legacy.folders;
      spaces = legacy.spaces;
      legacy.backup.forEach((n) => n?.id && backups.set(n.id, n));
    }

    notesList = notesList && [...notesList].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    notesById = new Map((notesList || []).map((n) => [n.id, n]));
    pending = { owner, notes: new Map() };
    applyJournal();
    if (pending.notes.size > 0 || pending.folders) scheduleFlush(0);
    localStorage.setItem(OWNER_MIRROR_KEY, owner);
    navigator.storage?.persist?.().catch(() => {}); // Ask the browser not to clear it when space is low
  })();
  return initPromise;
}

// ---- Reads -------------------------------------------------------------------------------------

export const getOwner = () => owner;
/** Null until notes were saved for the first time (a new install). */
export const getNotes = (): Note[] | null => notesList;
export const getBackups = () => backups;
export const getFolders = (): Folder[] | null => folders;
export const getSpace = (id: string): Space | null => spaces.get(id) ?? null;

// ---- Saving ------------------------------------------------------------------------------------

function writeJournal() {
  const entries = new Map([...(inFlight?.notes ?? []), ...pending.notes]);
  const folderList = pending.folders ?? inFlight?.folders;
  if (entries.size === 0 && !folderList) {
    localStorage.removeItem(JOURNAL_KEY);
    return;
  }
  try {
    localStorage.setItem(
      JOURNAL_KEY,
      JSON.stringify({ owner, notes: Object.fromEntries(entries), ...(folderList ? { folders: folderList } : {}) })
    );
  } catch (_) {
    // Too big for localStorage: IndexedDB will have it in a moment. Never leave an older journal behind.
    localStorage.removeItem(JOURNAL_KEY);
  }
}

function scheduleFlush(delay = 120) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, delay);
}

function writeLocalStorageSnapshot() {
  localStorage.setItem(LEGACY.notes, JSON.stringify(notesList || []));
  localStorage.setItem(LEGACY.backup, JSON.stringify([...backups.values()]));
  if (folders) localStorage.setItem(LEGACY.folders, JSON.stringify(folders));
  spaces.forEach((space, id) => localStorage.setItem(LEGACY.space + id, JSON.stringify(space)));
}

/** Writes waiting changes now. */
export function flush(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  return serial(async () => {
    if (pending.notes.size === 0 && !pending.folders) return;
    const batch = pending;
    pending = { owner, notes: new Map() };
    inFlight = batch;
    try {
      if (!db) {
        writeLocalStorageSnapshot();
      } else {
        const tx = db.transaction(['notes', 'backups', 'kv'], 'readwrite');
        const kv = tx.objectStore('kv');
        const notesStore = tx.objectStore('notes');
        const backupStore = tx.objectStore('backups');
        // Another tab may have switched owners since: then these notes no longer belong here
        kv.get('owner').onsuccess = (e) => {
          if ((e.target as IDBRequest).result !== batch.owner) {
            tx.abort();
            return;
          }
          batch.notes.forEach((note, id) => {
            if (note) notesStore.put(note, id);
            else notesStore.delete(id);
          });
          batch.notes.forEach((note, id) => {
            const backup = backups.get(id);
            if (!note) backupStore.delete(id);
            else if (backup === note) backupStore.put(note, id);
          });
          if (batch.folders) kv.put(batch.folders, 'folders');
          kv.put(true, 'notesSaved');
        };
        await done(tx).catch(async (err) => {
          const current = await request(db!.transaction('kv', 'readonly').objectStore('kv').get('owner'));
          if (current !== batch.owner) {
            onStale();
            return;
          }
          throw err;
        });
      }
      inFlight = null;
      writeJournal();
      setHealthy(true);
    } catch (err) {
      console.error('Saving notes on this device failed:', err);
      // Keep them waiting (newer changes win) and try again
      inFlight = null;
      if (batch.owner === owner) {
        batch.notes.forEach((note, id) => !pending.notes.has(id) && pending.notes.set(id, note));
        pending.folders ??= batch.folders;
      }
      writeJournal();
      setHealthy(false); // Not saved: usually the device is full. Retried until it works.
      setTimeout(() => scheduleFlush(0), 5000);
    }
  });
}

/** Saves `list` as `forOwner`'s notes. Ignored if they're no longer the loaded owner. */
export function saveNotes(forOwner: string, list: Note[]): void {
  if (forOwner !== owner) return;
  const next = new Map<string, Note>();
  for (const note of list) {
    next.set(note.id, note);
    if (notesById.get(note.id) === note) continue;
    pending.notes.set(note.id, note);
    const before = notesById.get(note.id);
    if (before) recordChange(owner, before, note);
    // Rolling backup: the last version with text, kept if the note is suddenly emptied
    const backup = backups.get(note.id);
    if (!(text(note.content).length === 0 && backup && text(backup.content).length > 5)) backups.set(note.id, note);
  }
  notesById.forEach((_, id) => {
    if (next.has(id)) return;
    pending.notes.set(id, null);
    backups.delete(id);
    forgetVersions(id).catch(() => {});
  });
  notesById = next;
  notesList = list;
  if (pending.notes.size === 0 && !pending.folders) return;
  writeJournal();
  scheduleFlush();
}

export function saveFolders(forOwner: string, list: Folder[]): void {
  if (forOwner !== owner || list === folders) return;
  folders = list;
  pending.folders = list;
  writeJournal();
  scheduleFlush();
}

/**
 * Replaces the loaded notes with another owner's (or the same owner's, merged) in one transaction,
 * and updates the spaces waiting aside (null removes one). On failure nothing has changed.
 */
export function replaceLoaded(next: { owner: string; space: Space; spaces: Record<string, Space | null> }): Promise<void> {
  return serial(async () => {
    const before = { owner, notesList, notesById, backups, folders, spaces: new Map(spaces), pending };
    const list = next.space.notes.filter((n) => !n.isDraft);
    owner = next.owner;
    notesList = list;
    notesById = new Map(list.map((n) => [n.id, n]));
    backups = new Map(list.map((n) => [n.id, n]));
    folders = next.space.folders;
    Object.entries(next.spaces).forEach(([id, space]) => (space ? spaces.set(id, space) : spaces.delete(id)));
    pending = { owner, notes: new Map() };
    localStorage.removeItem(JOURNAL_KEY);
    try {
      if (!db) {
        Object.entries(next.spaces).forEach(([id, space]) => !space && localStorage.removeItem(LEGACY.space + id));
        writeLocalStorageSnapshot();
      } else {
        const tx = db.transaction(['notes', 'backups', 'kv'], 'readwrite');
        const kv = tx.objectStore('kv');
        tx.objectStore('notes').clear();
        tx.objectStore('backups').clear();
        list.forEach((n) => {
          tx.objectStore('notes').put(n, n.id);
          tx.objectStore('backups').put(n, n.id);
        });
        kv.put(folders, 'folders');
        kv.put(true, 'notesSaved');
        Object.entries(next.spaces).forEach(([id, space]) =>
          space ? kv.put(space, 'space:' + id) : kv.delete('space:' + id)
        );
        kv.put(owner, 'owner');
        await done(tx);
      }
      localStorage.setItem(OWNER_MIRROR_KEY, owner);
      localStorage.setItem(VERSION_KEY, `${owner}:${Date.now()}`);
      setHealthy(true);
    } catch (err) {
      ({ owner, notesList, notesById, backups, folders, pending } = before);
      spaces = before.spaces;
      if (isQuotaError(err)) setHealthy(false);
      throw err;
    }
  });
}

/** Another tab switched accounts: this one has to load again. */
export function onOwnerChangedElsewhere(callback: () => void): () => void {
  onStale = callback;
  const listener = (e: StorageEvent) => {
    if ((e.key === OWNER_MIRROR_KEY || e.key === VERSION_KEY) && e.newValue !== e.oldValue) callback();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/** For "Reset & Reload": removes everything stored on this device. */
export async function deleteEverything(): Promise<void> {
  db?.close();
  await deleteAllVersions();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

// Last chance to save when the app is closing
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flush());
}
