import { Folder, Note } from '../types/note';
import {
  FOLDERS_STORAGE_KEY,
  INITIAL_FOLDERS,
  INITIAL_NOTES,
  NOTES_BACKUP_STORAGE_KEY,
  NOTES_STORAGE_KEY,
} from './storage';
import { clearSyncState, getPurgedAt, getSyncBase, hasLocalChanges, OWNER_KEY, setSyncUser } from './syncState';

/**
 * Keeps each account's notes apart on this device.
 *
 * The main note storage holds one "space" at a time: an account's notes, or the notes written while
 * signed out ("guest"). OWNER_KEY says whose they are. Notes only sync with the account that owns
 * the space, so signing in to another account can never upload them there.
 * Spaces that aren't loaded wait under SPACE_PREFIX: guest notes while an account is signed in, and
 * an account's unsynced edits if its login expired and someone else signed in.
 */

const SPACE_PREFIX = 'texo_space_v1:';
const ASK_GUEST_KEY = 'texo_ask_guest_notes_v1';
export const GUEST = 'guest';

export interface Space {
  notes: Note[];
  folders: Folder[];
}

const welcomeSeed = INITIAL_NOTES[0];
const starterSpace = (): Space => ({ notes: INITIAL_NOTES, folders: INITIAL_FOLDERS });

/** The built-in welcome note, never edited: not something the user wrote. */
export const isUntouchedWelcome = (n: Note): boolean =>
  n.id === welcomeSeed.id && n.title === welcomeSeed.title && n.content === welcomeSeed.content;

/** Notes the user could lose: not blank drafts, not the untouched welcome note. */
const realNotes = (notes: Note[]): Note[] => notes.filter((n) => !n.isDraft && !isUntouchedWelcome(n));

/** Who owns the loaded notes. On the first run of this version: whoever is signed in. */
export function getNotesOwner(): string {
  const saved = localStorage.getItem(OWNER_KEY);
  if (saved) return saved;
  let owner = GUEST;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || '';
      if (!/^sb-.+-auth-token$/.test(key)) continue;
      const id = JSON.parse(localStorage.getItem(key) || 'null')?.user?.id;
      if (typeof id === 'string' && id) owner = id;
    }
    localStorage.setItem(OWNER_KEY, owner);
  } catch (_) {}
  return owner;
}

export function onNotesOwnerChangedElsewhere(callback: () => void): () => void {
  const listener = (e: StorageEvent) => {
    if (e.key === OWNER_KEY && e.newValue !== e.oldValue) callback();
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

function readSpace(id: string): Space | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SPACE_PREFIX + id) || 'null');
    return raw && Array.isArray(raw.notes) && Array.isArray(raw.folders) ? raw : null;
  } catch (_) {
    return null;
  }
}

/** Writes all values or, if storage is full, none of them. `null` removes a key. */
function commit(changes: Record<string, string | null>): void {
  const before = Object.keys(changes).map((key) => [key, localStorage.getItem(key)] as const);
  const apply = (entries: (readonly [string, string | null])[]) => {
    // Removing first frees the space the new values need
    entries.forEach(([key]) => localStorage.removeItem(key));
    entries.forEach(([key, value]) => {
      if (value !== null) localStorage.setItem(key, value);
    });
  };
  try {
    apply(Object.entries(changes));
  } catch (err) {
    apply(before);
    throw err;
  }
}

/** The rolling backup is dropped too, so it can't bring back another account's notes. */
const mainSpace = (owner: string, space: Space): Record<string, string | null> => ({
  [NOTES_STORAGE_KEY]: JSON.stringify(space.notes),
  [NOTES_BACKUP_STORAGE_KEY]: null,
  [FOLDERS_STORAGE_KEY]: JSON.stringify(space.folders),
  [OWNER_KEY]: owner,
});

/** Sets the loaded notes aside and loads `userId`'s space. Cloud notes arrive with the next sync. */
export function enterAccount(userId: string, live: Space): Space {
  const from = getNotesOwner();
  const liveNotes = realNotes(live.notes);
  const changes: Record<string, string | null> = {};
  const next: Space = readSpace(userId) || { notes: [], folders: [] };
  let guest = readSpace(GUEST);

  if (from === GUEST) {
    // Notes left behind by an older version that this account already has in its cloud are its own
    setSyncUser(userId);
    const own = liveNotes.filter((n) => getSyncBase(n.id));
    if (own.length > 0) {
      const known = new Set(next.notes.map((n) => n.id));
      next.notes = [...next.notes, ...own.filter((n) => !known.has(n.id))];
      next.folders = live.folders;
    }
    guest = { notes: liveNotes.filter((n) => !getSyncBase(n.id)), folders: live.folders };
    changes[SPACE_PREFIX + GUEST] = guest.notes.length > 0 ? JSON.stringify(guest) : null;
  } else {
    // That account's login ended without signing out: keep what its cloud doesn't have yet
    setSyncUser(from);
    const unsynced = liveNotes.filter(hasLocalChanges);
    changes[SPACE_PREFIX + from] =
      unsynced.length > 0 ? JSON.stringify({ notes: unsynced, folders: live.folders }) : null;
    setSyncUser(userId);
  }

  changes[SPACE_PREFIX + userId] = null;
  changes[ASK_GUEST_KEY] = guest?.notes.some((n) => !n.isTrash) ? userId : null;
  commit({ ...changes, ...mainSpace(userId, next) });
  return next;
}

/** After signing out: removes the account's notes from this device and loads the guest notes. */
export function leaveAccount(userId: string): Space {
  const guest = readSpace(GUEST) || starterSpace();
  commit({
    [SPACE_PREFIX + userId]: null,
    [SPACE_PREFIX + GUEST]: null,
    [ASK_GUEST_KEY]: null,
    ...mainSpace(GUEST, guest),
  });
  clearSyncState(userId);
  return guest;
}

/** Joins guest notes into `live`. A note whose id is already used (or was deleted) gets a new one. */
function withGuestNotes(live: Space, guest: Space): Space {
  const byId = new Map(live.notes.map((n) => [n.id, n]));
  const added: Note[] = [];
  guest.notes.forEach((n, i) => {
    const existing = byId.get(n.id);
    if (existing && existing.title === n.title && existing.content === n.content && existing.drawingStrokes === n.drawingStrokes) {
      return;
    }
    const needsNewId = existing || getPurgedAt(n.id) || n.id === welcomeSeed.id;
    added.push(needsNewId ? { ...n, id: `note-${Date.now()}-local${i}` } : n);
  });

  // Starter folders only come along if one of the notes is in them
  const known = new Set(live.folders.map((f) => f.id));
  const folders = guest.folders.filter(
    (f) =>
      !known.has(f.id) &&
      (!INITIAL_FOLDERS.some((s) => s.id === f.id) || added.some((n) => n.folderId === f.id))
  );
  return { notes: [...added, ...live.notes], folders: [...live.folders, ...folders] };
}

/** After deleting the account: its notes stay here as guest notes, since no cloud copy is left. */
export function keepNotesWithoutAccount(userId: string, live: Space): Space {
  setSyncUser(null);
  const guest = readSpace(GUEST);
  const own: Space = { notes: live.notes.filter((n) => !n.isDraft), folders: live.folders };
  const next = guest ? withGuestNotes(own, guest) : own;
  commit({
    [SPACE_PREFIX + userId]: null,
    [SPACE_PREFIX + GUEST]: null,
    [ASK_GUEST_KEY]: null,
    ...mainSpace(GUEST, next),
  });
  clearSyncState(userId);
  return next;
}

/** How many notes written while signed out still need a "add to this account?" answer. */
export function guestNotesToAskAbout(userId: string): number {
  if (localStorage.getItem(ASK_GUEST_KEY) !== userId) return 0;
  return readSpace(GUEST)?.notes.filter((n) => !n.isTrash).length ?? 0;
}

export function addGuestNotes(userId: string, live: Space): Space {
  const guest = readSpace(GUEST);
  if (!guest) return live;
  const next = withGuestNotes(live, guest);
  commit({
    [SPACE_PREFIX + GUEST]: null,
    [ASK_GUEST_KEY]: null,
    ...mainSpace(userId, { ...next, notes: next.notes.filter((n) => !n.isDraft) }),
  });
  return next;
}

/** They stay on this device and show again after signing out. */
export function keepGuestNotesSeparate(): void {
  localStorage.removeItem(ASK_GUEST_KEY);
}

/** Notes with changes that `userId`'s cloud doesn't have yet. */
export function countUnsyncedNotes(userId: string, notes: Note[]): number {
  setSyncUser(userId);
  return realNotes(notes).filter(hasLocalChanges).length;
}
