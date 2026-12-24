import { Note } from '../types/note';
import { isChecklistNote } from './storage';

/**
 * Per-account sync bookkeeping kept on this device:
 *
 * - "base": the last version of each note this device KNOWS is in the cloud (its updatedAt, the
 *   server's change time, and for checklists the HTML). Comparing local and remote against the base
 *   tells a real conflict (both sides edited) apart from a plain update, and lets checklists be
 *   merged task by task instead of one side's edits being thrown away.
 * - "purged": notes this device permanently deleted (id -> time), so an older copy that arrives
 *   from the cloud or another device is not brought back.
 */

export interface SyncBaseEntry {
  u: number; // updatedAt of the version known to be in the cloud
  s?: number; // server_updated_at of that row (when the migration is applied)
  h?: string; // HTML of that version (checklists only, used for 3-way merge)
}

/** Whose notes are loaded on this device (see accountSpace.ts) */
export const OWNER_KEY = 'texo_notes_owner_v1';
const BASE_PREFIX = 'texo_sync_base_v1:';
const PURGED_PREFIX = 'texo_purged_notes_v1:';
const WATERMARK_PREFIX = 'texo_sync_watermark_v1:';

let currentUserId: string | null = null;
let baseCache: Record<string, SyncBaseEntry> | null = null;
let purgedCache: Record<string, number> | null = null;
let baseSaveTimer: ReturnType<typeof setTimeout> | null = null;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch (_) {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

const ownsLoadedNotes = (): boolean => localStorage.getItem(OWNER_KEY) === currentUserId;

export function setSyncUser(userId: string | null): void {
  if (userId === currentUserId) return;
  flushSyncBase();
  currentUserId = userId;
  baseCache = null;
  purgedCache = null;
}

export const isSyncUser = (userId: string): boolean => currentUserId === userId;

/**
 * Forgets what this device had synced for an account whose notes were removed from it. The list of
 * permanently deleted notes stays (ids only), so a deletion that hasn't reached the cloud still does.
 */
export function clearSyncState(userId: string): void {
  if (currentUserId === userId) {
    baseCache = null;
    setSyncUser(null);
  }
  localStorage.removeItem(BASE_PREFIX + userId);
  localStorage.removeItem(WATERMARK_PREFIX + userId);
}

function baseMap(): Record<string, SyncBaseEntry> {
  if (!currentUserId) return {};
  if (!baseCache) baseCache = read(BASE_PREFIX + currentUserId, {});
  return baseCache;
}

function scheduleBaseSave(): void {
  if (baseSaveTimer) return;
  baseSaveTimer = setTimeout(() => {
    flushSyncBase();
  }, 500);
}

export function flushSyncBase(): void {
  if (!baseSaveTimer) return; // Nothing new to save
  clearTimeout(baseSaveTimer);
  baseSaveTimer = null;
  // Another tab may have signed this account out: don't write its data back
  if (currentUserId && baseCache && ownsLoadedNotes()) write(BASE_PREFIX + currentUserId, baseCache);
}

export function getSyncBase(id: string): SyncBaseEntry | undefined {
  return baseMap()[id];
}

/** Records that `note` (exactly this version) is what the cloud holds. */
export function recordSyncedNote(note: Note, serverUpdatedAt?: number): void {
  if (!currentUserId) return;
  const map = baseMap();
  const prev = map[note.id];
  const entry: SyncBaseEntry = { u: note.updatedAt };
  const s = serverUpdatedAt ?? (prev && prev.u === note.updatedAt ? prev.s : undefined);
  if (s) entry.s = s;
  if (isChecklistNote(note) && note.content && note.content.length < 100_000) entry.h = note.content;
  map[note.id] = entry;
  scheduleBaseSave();
}

/** Removes the readable text kept for merging, once a checklist is locked. */
export function forgetBaseText(id: string): void {
  const entry = baseMap()[id];
  if (!entry?.h) return;
  delete entry.h;
  scheduleBaseSave();
  flushSyncBase();
}

export function forgetSyncBase(id: string): void {
  if (!currentUserId) return;
  const map = baseMap();
  if (map[id]) {
    delete map[id];
    scheduleBaseSave();
  }
}

/** True if the local copy was edited since it was last known to match the cloud. */
export function hasLocalChanges(note: Note): boolean {
  const base = getSyncBase(note.id);
  return !base || note.updatedAt !== base.u;
}

// ---- Permanently deleted notes -----------------------------------------------------------------

function purgedMap(): Record<string, number> {
  if (!currentUserId) return {};
  if (!purgedCache) purgedCache = read(PURGED_PREFIX + currentUserId, {});
  return purgedCache;
}

export function recordPurgedNote(id: string, at: number): void {
  if (!currentUserId) return;
  const map = purgedMap();
  map[id] = Math.max(map[id] || 0, at);
  write(PURGED_PREFIX + currentUserId, map);
}

export function getPurgedAt(id: string): number | undefined {
  return purgedMap()[id];
}

export function allPurgedNotes(): Record<string, number> {
  return { ...purgedMap() };
}

// ---- Incremental fetch watermark ---------------------------------------------------------------

export function getSyncWatermark(): number {
  if (!currentUserId) return 0;
  return read<number>(WATERMARK_PREFIX + currentUserId, 0) || 0;
}

export function setSyncWatermark(value: number): void {
  if (!currentUserId || !ownsLoadedNotes()) return;
  write(WATERMARK_PREFIX + currentUserId, value);
}

// ---- This device's own uploads -------------------------------------------------------------------

const ownWrites = new Map<string, number[]>();

/** Remembers a version this device is uploading, so its realtime echo isn't mistaken for a conflict. */
export function noteOwnWrite(id: string, updatedAt: number): void {
  const list = ownWrites.get(id) || [];
  list.push(updatedAt);
  if (list.length > 20) list.shift();
  ownWrites.set(id, list);
}

export function isOwnWrite(id: string, updatedAt: number): boolean {
  return (ownWrites.get(id) || []).includes(updatedAt);
}
