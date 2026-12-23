import { Note } from '../types/note';
import { INITIAL_FOLDERS, INITIAL_NOTES, isWelcomeContent } from './storage';
import { clearSyncState, getPurgedAt, getSyncBase, hasLocalChanges, setSyncUser } from './syncState';
import { forgetOwnerVersions, moveOwnerVersions } from './noteHistory';
import * as noteStore from './noteStore';
import type { Space } from './noteStore';

/**
 * Keeps each account's notes apart on this device.
 *
 * The main note storage holds one "space" at a time: an account's notes, or the notes written while
 * signed out ("guest"); noteStore knows whose they are. Notes only sync with the account that owns
 * the space, so signing in to another account can never upload them there.
 * Spaces that aren't loaded wait aside in noteStore: guest notes while an account is signed in, and
 * an account's unsynced edits if its login expired and someone else signed in.
 */

const ASK_GUEST_KEY = 'texo_ask_guest_notes_v1';
export const GUEST = 'guest';

export type { Space };

const welcomeSeed = INITIAL_NOTES[0];
const starterSpace = (): Space => ({ notes: INITIAL_NOTES, folders: INITIAL_FOLDERS });

/** The built-in welcome note, never edited: not something the user wrote. */
export const isUntouchedWelcome = (n: Note): boolean =>
  n.id === welcomeSeed.id && n.title === welcomeSeed.title && isWelcomeContent(n.content);

/** Notes the user could lose: not blank drafts, not the untouched welcome note. */
const realNotes = (notes: Note[]): Note[] => notes.filter((n) => !n.isDraft && !isUntouchedWelcome(n));

/** Who owns the loaded notes. */
export const getNotesOwner = (): string => noteStore.getOwner();

/** Another tab switched accounts (or this tab's view is out of date). */
export const onNotesOwnerChangedElsewhere = noteStore.onOwnerChangedElsewhere;

const readSpace = (id: string): Space | null => {
  const raw = noteStore.getSpace(id);
  return raw && Array.isArray(raw.notes) && Array.isArray(raw.folders) ? raw : null;
};

/** Sets the loaded notes aside and loads `userId`'s space. Cloud notes arrive with the next sync. */
export async function enterAccount(userId: string, live: Space): Promise<Space> {
  const from = getNotesOwner();
  const liveNotes = realNotes(live.notes);
  const spaces: Record<string, Space | null> = {};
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
    spaces[GUEST] = guest.notes.length > 0 ? guest : null;
  } else {
    // That account's login ended without signing out: keep what its cloud doesn't have yet
    setSyncUser(from);
    const unsynced = liveNotes.filter(hasLocalChanges);
    spaces[from] = unsynced.length > 0 ? { notes: unsynced, folders: live.folders } : null;
    setSyncUser(userId);
  }

  spaces[userId] = null;
  await noteStore.replaceLoaded({ owner: userId, space: next, spaces });
  if (guest?.notes.some((n) => !n.isTrash)) localStorage.setItem(ASK_GUEST_KEY, userId);
  else localStorage.removeItem(ASK_GUEST_KEY);
  return next;
}

/** After signing out: removes the account's notes from this device and loads the guest notes. */
export async function leaveAccount(userId: string): Promise<Space> {
  const guest = readSpace(GUEST) || starterSpace();
  await noteStore.replaceLoaded({ owner: GUEST, space: guest, spaces: { [userId]: null, [GUEST]: null } });
  localStorage.removeItem(ASK_GUEST_KEY);
  clearSyncState(userId);
  forgetOwnerVersions(userId).catch(() => {});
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
export async function keepNotesWithoutAccount(userId: string, live: Space): Promise<Space> {
  setSyncUser(null);
  const guest = readSpace(GUEST);
  const own: Space = { notes: live.notes.filter((n) => !n.isDraft), folders: live.folders };
  const next = guest ? withGuestNotes(own, guest) : own;
  await noteStore.replaceLoaded({ owner: GUEST, space: next, spaces: { [userId]: null, [GUEST]: null } });
  localStorage.removeItem(ASK_GUEST_KEY);
  clearSyncState(userId);
  moveOwnerVersions(userId, GUEST).catch(() => {});
  return next;
}

/** How many notes written while signed out still need a "add to this account?" answer. */
export function guestNotesToAskAbout(userId: string): number {
  if (localStorage.getItem(ASK_GUEST_KEY) !== userId) return 0;
  return readSpace(GUEST)?.notes.filter((n) => !n.isTrash).length ?? 0;
}

export async function addGuestNotes(userId: string, live: Space): Promise<Space> {
  const guest = readSpace(GUEST);
  if (!guest) return live;
  const next = withGuestNotes(live, guest);
  await noteStore.replaceLoaded({ owner: userId, space: next, spaces: { [GUEST]: null } });
  localStorage.removeItem(ASK_GUEST_KEY);
  moveOwnerVersions(GUEST, userId).catch(() => {});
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
