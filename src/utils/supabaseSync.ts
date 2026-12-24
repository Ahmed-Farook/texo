import { Note, Folder } from '../types/note';
import { supabase } from '../lib/supabase';
import { encryptText, decryptText, isUnreadableText } from './crypto';
import { isChecklistNote, hasRichNoteContent } from './storage';
import { serverNow } from './clock';
import { parseChecklist, serializeChecklist, mergeChecklists } from './checklistHtml';
import {
  getSyncBase,
  hasLocalChanges,
  recordSyncedNote,
  forgetSyncBase,
  recordPurgedNote,
  getPurgedAt,
  noteOwnWrite,
  isOwnWrite,
  isSyncUser,
} from './syncState';

export interface DbNote {
  id: string;
  title: string;
  content: string;
  plain_text_preview: string;
  folder_id: string;
  is_pinned: boolean;
  is_trash: boolean;
  created_at: number;
  updated_at: number;
  server_updated_at?: number | null;
  user_id?: string;
}

export interface DbFolder {
  id: string;
  name: string;
  icon?: string | null;
  is_system?: boolean;
  updated_at: number;
  user_id?: string;
}

/**
 * Encrypts and formats a Note for PostgreSQL storage.
 */
export async function noteToDb(note: Note, userId: string, key: CryptoKey | null): Promise<DbNote> {
  if (note.isPurged) {
    // Tombstone: keeps the id in the cloud (with no content) so other devices learn the note was
    // permanently deleted and don't upload their old copy again.
    const deletedAt = note.deletedAt || note.updatedAt;
    const [t, c, p] = await Promise.all([
      encryptText('', key),
      encryptText(JSON.stringify({ html: '', purged: true, deletedAt }), key),
      encryptText('', key),
    ]);
    return {
      id: note.id,
      title: t,
      content: c,
      plain_text_preview: p,
      folder_id: 'default',
      is_pinned: false,
      is_trash: true,
      created_at: note.createdAt || note.updatedAt,
      updated_at: note.updatedAt,
      user_id: userId,
    };
  }
  // Bundle handwritten drawing strokes, checklist state, backup, trash deletion timestamp, and lock metadata securely with content
  const isChecklist = isChecklistNote(note) && !hasRichNoteContent(note.content);
  const targetFolder = isChecklist ? 'checklists' : (note.folderId === 'checklists' ? 'default' : (note.folderId || 'default'));
  const rawContent = JSON.stringify({
    html: note.content || '',
    isChecklist,
    ...(note.drawingStrokes ? { strokes: note.drawingStrokes } : {}),
    ...(note.previousContentBackup ? { previousContentBackup: note.previousContentBackup } : {}),
    ...(note.deletedAt ? { deletedAt: note.deletedAt } : {}),
    ...(note.isLocked ? { isLocked: note.isLocked } : {}),
    ...(note.passwordHash ? { passwordHash: note.passwordHash } : {}),
    ...(note.passwordHint ? { passwordHint: note.passwordHint } : {}),
  });

  const [encryptedTitle, encryptedContent, encryptedPreview] = await Promise.all([
    encryptText(note.title || '', key),
    encryptText(rawContent, key),
    encryptText(note.plainTextPreview || '', key),
  ]);

  return {
    id: note.id,
    title: encryptedTitle,
    content: encryptedContent,
    plain_text_preview: encryptedPreview,
    folder_id: targetFolder,
    is_pinned: Boolean(note.isPinned),
    is_trash: Boolean(note.isTrash),
    created_at: note.createdAt || Date.now(),
    updated_at: note.updatedAt || Date.now(),
    user_id: userId,
  };
}

/**
 * Decrypts a DbNote retrieved from PostgreSQL.
 */
export async function dbToNote(db: DbNote, key: CryptoKey | null): Promise<Note> {
  const [decryptedTitle, decryptedContent, decryptedPreview] = await Promise.all([
    decryptText(db.title, key),
    decryptText(db.content, key),
    decryptText(db.plain_text_preview, key),
  ]);

  let title = decryptedTitle || '';
  let content = decryptedContent || '';
  let plainTextPreview = decryptedPreview || '';
  let drawingStrokes: string | undefined = undefined;
  let deletedAt: number | undefined = undefined;
  let isLocked: boolean | undefined = undefined;
  let passwordHash: string | undefined = undefined;
  let passwordHint: string | undefined = undefined;
  let isChecklist: boolean | undefined = undefined;
  let previousContentBackup: string | undefined = undefined;
  let isPurged = false;

  // Unpack bundled drawing strokes / checklist flag / backup / deletedAt / lock metadata if present
  if (content && typeof content === 'string' && content.startsWith('{"html":')) {
    try {
      const parsed = JSON.parse(content);
      content = parsed.html || '';
      drawingStrokes = parsed.strokes;
      if (typeof parsed.isChecklist === 'boolean') {
        isChecklist = parsed.isChecklist;
      }
      if (typeof parsed.previousContentBackup === 'string') {
        previousContentBackup = parsed.previousContentBackup;
      }
      if (typeof parsed.deletedAt === 'number') {
        deletedAt = parsed.deletedAt;
      }
      if (typeof parsed.isLocked === 'boolean') {
        isLocked = parsed.isLocked;
      }
      if (typeof parsed.passwordHash === 'string') {
        passwordHash = parsed.passwordHash;
      }
      if (typeof parsed.passwordHint === 'string') {
        passwordHint = parsed.passwordHint;
      }
      if (parsed.purged === true) {
        isPurged = true;
      }
    } catch (_) {}
  }

  let folderId = db.folder_id || 'default';

  // Auto-heal any cloud note that was wiped to empty HTML / empty taskList while carrying previousContentBackup
  const strippedCurrent = (content || '').replace(/<[^>]*>/g, '').trim();
  const strippedBackup = (previousContentBackup || '').replace(/<[^>]*>/g, '').trim();
  if (
    strippedCurrent.length === 0 &&
    strippedBackup.length > 5 &&
    (!drawingStrokes || drawingStrokes === '[]' || drawingStrokes === '{}')
  ) {
    content = previousContentBackup as string;
    const h1Match = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match && h1Match[1]) {
      const recoveredTitle = h1Match[1].replace(/<[^>]*>/g, '').trim();
      if (recoveredTitle) title = recoveredTitle;
    }
  }

  // Strict check: if the note has rich content or drawing strokes, it can NEVER be a checklist
  const isRich = hasRichNoteContent(content);
  const hasDrawing = Boolean(drawingStrokes && drawingStrokes !== '[]' && drawingStrokes !== '{}');

  if (isRich || hasDrawing) {
    isChecklist = false;
    if (folderId === 'checklists') {
      folderId = 'default';
    }
  } else if (isChecklist === undefined) {
    // Only checklist if explicitly in checklists folder AND has taskList content
    isChecklist = folderId === 'checklists' && Boolean(content && content.includes('data-type="taskList"'));
  }

  return {
    id: db.id,
    title,
    content,
    drawingStrokes,
    previousContentBackup,
    plainTextPreview,
    folderId,
    isChecklist,
    isPinned: Boolean(db.is_pinned),
    isTrash: Boolean(db.is_trash),
    deletedAt,
    isLocked,
    passwordHash,
    passwordHint,
    ...(isPurged ? { isPurged: true } : {}),
    createdAt: Number(db.created_at) || Date.now(),
    updatedAt: Number(db.updated_at) || Date.now(),
  };
}

/**
 * Encrypts and formats a Folder for PostgreSQL storage.
 */
export async function folderToDb(folder: Folder, userId: string, key: CryptoKey | null): Promise<DbFolder> {
  const encryptedName = folder.isSystem ? folder.name : await encryptText(folder.name, key);

  return {
    id: folder.id,
    name: encryptedName,
    icon: folder.icon || null,
    is_system: Boolean(folder.isSystem),
    updated_at: Date.now(),
    user_id: userId,
  };
}

/**
 * Safe AbortSignal helper for cross-platform compatibility across mobile WebView,
 * Android Capacitor, Safari, and Electron.
 */
function getAbortSignal(timeoutMs = 15000): AbortSignal | undefined {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
      return AbortSignal.timeout(timeoutMs);
    }
    if (typeof AbortController !== 'undefined') {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), timeoutMs);
      return controller.signal;
    }
  } catch (_) {}
  return undefined;
}

/**
 * Decrypts a DbFolder retrieved from PostgreSQL.
 */
export async function dbToFolder(db: DbFolder, key: CryptoKey | null): Promise<Folder> {
  let decryptedName = db.is_system ? db.name : await decryptText(db.name, key);
  if (!decryptedName || !decryptedName.trim()) {
    decryptedName = 'Untitled Folder';
  }

  return {
    id: db.id,
    name: decryptedName.trim(),
    icon: db.icon || undefined,
    isSystem: Boolean(db.is_system),
  };
}

export interface FetchNotesResult {
  notes: Note[];
  /** server_updated_at per note id (empty until the migration is applied) */
  serverTimes: Map<string, number>;
  /** true when every note was fetched (absence from `notes` then means "not in the cloud") */
  full: boolean;
  /** highest server_updated_at seen (0 when unavailable) */
  maxServerTs: number;
  /** notes this device's key can't open (id -> updated_at), e.g. saved with an earlier password */
  unreadable: Map<string, number>;
}

/**
 * Fetches notes from the cloud. With `sinceServerTs` only notes changed after that server time are
 * fetched (falls back to a full fetch if the server doesn't have the column yet).
 * Throws on network / server errors so callers can report them instead of pretending all is synced.
 */
export async function fetchUserNotes(
  key: CryptoKey | null,
  existingNotes: Note[],
  sinceServerTs?: number
): Promise<FetchNotesResult> {
  let full = !sinceServerTs;
  let rows: DbNote[] | null = null;

  if (sinceServerTs) {
    const { data, error } = await supabase
      .from('notes')
      .select('*')
      .gt('server_updated_at', sinceServerTs);
    if (error) {
      // Column missing (migration not applied) → do a full fetch instead
      full = true;
    } else {
      rows = (data as DbNote[]) || [];
    }
  }
  if (rows === null) {
    const { data, error } = await supabase.from('notes').select('*');
    if (error) throw new Error(`Fetching notes failed: ${error.message}`);
    rows = (data as DbNote[]) || [];
  }

  const existingMap = new Map(existingNotes.map((n) => [n.id, n]));
  const serverTimes = new Map<string, number>();
  const unreadable = new Map<string, number>();
  let maxServerTs = 0;

  const parsed = await Promise.all(
    rows.map(async (d) => {
      const st = Number(d.server_updated_at) || 0;
      if (st) {
        serverTimes.set(d.id, st);
        maxServerTs = Math.max(maxServerTs, st);
      }
      try {
        // Fast path ONLY when this exact server row was already decrypted into an unedited local copy
        const local = existingMap.get(d.id);
        const base = getSyncBase(d.id);
        if (
          local &&
          !isUnreadableText(local.content) &&
          base &&
          st &&
          base.s === st &&
          base.u === local.updatedAt &&
          local.updatedAt === Number(d.updated_at)
        ) {
          // Still make sure the cloud copy opens: it may have been saved with an earlier password
          if (full) await decryptText(d.title || d.plain_text_preview || d.content, key);
          return local;
        }
        return await dbToNote(d, key);
      } catch (err) {
        console.warn('Failed to open note:', d.id, err);
        unreadable.set(d.id, Number(d.updated_at) || 0);
        return null;
      }
    })
  );

  return {
    notes: parsed.filter((n): n is Note => n !== null),
    serverTimes,
    full,
    maxServerTs,
    unreadable,
  };
}

/** Shown for a folder whose name can't be opened with this device's key */
export const LOCKED_FOLDER = 'Locked folder';

export async function fetchUserFolders(key: CryptoKey | null, existingFolders?: Folder[]): Promise<Folder[]> {
  try {
    const { data, error } = await supabase.from('folders').select('*');

    if (error) {
      throw new Error(`Fetching folders failed: ${error.message}`);
    }

    if (!data || !Array.isArray(data)) {
      return existingFolders || [];
    }

    const existingMap = new Map<string, Folder>();
    if (existingFolders) {
      for (const f of existingFolders) {
        existingMap.set(f.id, f);
      }
    }

    // Only process custom, non-system folders
    const rawFolders = (data as DbFolder[]).filter(
      (d) => d && d.id && !d.is_system && d.id !== 'default' && d.id !== 'checklists' && d.id !== 'trash'
    );

    const decryptedFolders = await Promise.all(
      rawFolders.map((d) => {
        const local = existingMap.get(d.id);
        if (local && (d.is_system || local.name === d.name)) {
          return Promise.resolve(local);
        }
        return dbToFolder(d, key).catch(() =>
          // Can't be opened with this key. If this device knows the name, leave the folder out so the
          // merge uploads ours again
          local && !isUnreadableText(local.name) && local.name !== LOCKED_FOLDER
            ? null
            : { id: d.id, name: LOCKED_FOLDER, icon: d.icon || undefined }
        );
      })
    );

    // Filter out any folders with empty names
    return decryptedFolders.filter(
      (f): f is Folder => Boolean(f && f.name && f.name.trim() && f.id !== 'default' && f.id !== 'checklists' && f.id !== 'trash')
    );
  } catch (err) {
    console.warn('fetchUserFolders error:', err);
    throw err;
  }
}

/** A limit in the cloud (see supabase/note_limits_migration.sql) that keeps notes from being saved there. */
export interface CloudLimit {
  kind: 'full' | 'too-big';
  noteTitle: string;
}

/** Notes the cloud refused. Sending them again every 20 seconds would only waste data. */
const refused = new Map<string, { updatedAt: number; until: number; limit: CloudLimit }>();
const REFUSED_FULL_MS = 10 * 60_000;

const isRefused = (note: Note): boolean => {
  const entry = refused.get(note.id);
  return Boolean(entry && entry.updatedAt === note.updatedAt && Date.now() < entry.until);
};

function noteRefusal(note: Note, error: { hint?: string | null } | null): void {
  const kind = error?.hint === 'note_too_big' ? 'too-big' : error?.hint === 'cloud_full' ? 'full' : null;
  if (!kind) return;
  refused.set(note.id, {
    updatedAt: note.updatedAt,
    until: kind === 'full' ? Date.now() + REFUSED_FULL_MS : Infinity,
    limit: { kind, noteTitle: note.title?.trim() || 'Untitled' },
  });
}

export function getCloudLimit(): CloudLimit | null {
  const limits = [...refused.values()].map((r) => r.limit);
  return limits.find((l) => l.kind === 'full') ?? limits[0] ?? null;
}

/** For the Sync button, and when another account signs in. */
export function retryRefusedNotes(): void {
  refused.clear();
}

type CloudWriteListener = (ok: boolean) => void;
let cloudWriteListener: CloudWriteListener | null = null;

/** Lets the app reflect real upload success / failure in its sync status. */
export function setCloudWriteListener(fn: CloudWriteListener | null): void {
  cloudWriteListener = fn;
}

function reportWrite(ok: boolean): void {
  try {
    cloudWriteListener?.(ok);
  } catch (_) {}
}

function markUploaded(note: Note, userId: string): void {
  // Finished after switching accounts: the bookkeeping now belongs to someone else
  if (!isSyncUser(userId)) return;
  refused.delete(note.id);
  if (note.isPurged) {
    forgetSyncBase(note.id);
  } else {
    recordSyncedNote(note);
  }
}

/** Uploads notes; returns true only if every note was saved. */
export async function batchUpsertNotesToCloud(
  allNotes: Note[],
  userId: string,
  key: CryptoKey | null
): Promise<boolean> {
  if (!allNotes || allNotes.length === 0) return true;
  if (!key) return false; // Never upload unencrypted
  const notes = allNotes.filter((n) => !isRefused(n));
  let allOk = notes.length === allNotes.length;
  if (notes.length === 0) {
    reportWrite(false);
    return false;
  }
  try {
    notes.forEach((n) => noteOwnWrite(n.id, n.updatedAt));
    const payloads = await Promise.all(notes.map((n) => noteToDb(n, userId, key)));
    const { error } = await supabase.from('notes').upsert(payloads);
    if (!error) {
      notes.forEach((n) => markUploaded(n, userId));
    } else {
      console.warn('Batch upsert notes encountered error, falling back to individual upserts:', error);
      // Fallback: upsert individually so one bad note doesn't block the rest
      for (let i = 0; i < payloads.length; i++) {
        try {
          const { error: indErr } = await supabase.from('notes').upsert(payloads[i]);
          if (indErr) {
            allOk = false;
            noteRefusal(notes[i], indErr);
            console.warn('Individual note upsert failed:', notes[i].id, indErr);
          } else {
            markUploaded(notes[i], userId);
          }
        } catch (_) {
          allOk = false;
        }
      }
    }
  } catch (err) {
    allOk = false;
    console.warn('Failed batch upsert notes:', err);
  }
  reportWrite(allOk);
  return allOk;
}

export async function batchUpsertFoldersToCloud(
  folders: Folder[],
  userId: string,
  key: CryptoKey | null
): Promise<boolean> {
  // Only upload valid custom folders; NEVER upload system folders (default, checklists, trash)
  const validFolders = (folders || []).filter(
    (f) => Boolean(f && f.id && f.name && f.name.trim() && !f.isSystem && f.id !== 'default' && f.id !== 'checklists' && f.id !== 'trash')
  );
  if (validFolders.length === 0) return true;
  if (!key) return false;

  try {
    const payloads = await Promise.all(validFolders.map((f) => folderToDb(f, userId, key)));
    const { error } = await supabase.from('folders').upsert(payloads);
    if (error) {
      let allOk = true;
      console.warn('Batch upsert folders encountered error, falling back to individual upserts:', error);
      // Fallback: upsert individually so a 42501 RLS conflict on static legacy folders (e.g. 'work') doesn't block custom folders
      for (const p of payloads) {
        try {
          const { error: indErr } = await supabase.from('folders').upsert(p);
          if (indErr) {
            allOk = false;
            console.warn('Individual folder upsert failed:', indErr);
          }
        } catch (_) {
          allOk = false;
        }
      }
      return allOk;
    }
    return true;
  } catch (err) {
    console.warn('Failed batch upsert folders:', err);
    return false;
  }
}

export async function upsertNoteToCloud(note: Note, userId: string, key: CryptoKey | null): Promise<boolean> {
  if (!key) return false; // Never upload unencrypted; the next sync sends it
  try {
    noteOwnWrite(note.id, note.updatedAt);
    const payload = await noteToDb(note, userId, key);
    const { error } = await supabase.from('notes').upsert(payload);
    if (error) {
      console.warn('Error upserting note to Supabase:', error);
      noteRefusal(note, error);
      reportWrite(false);
      return false;
    }
    markUploaded(note, userId);
    reportWrite(true);
    return true;
  } catch (err) {
    console.warn('Failed to upsert note to cloud:', err);
    reportWrite(false);
    return false;
  }
}

/** Builds the tombstone that replaces a permanently deleted note. */
export function makePurgedTombstone(id: string, deletedAt: number, createdAt?: number): Note {
  return {
    id,
    title: '',
    content: '',
    plainTextPreview: '',
    folderId: 'default',
    isPinned: false,
    isTrash: true,
    isPurged: true,
    deletedAt,
    createdAt: createdAt || deletedAt,
    updatedAt: deletedAt,
  };
}

/**
 * Permanently deletes a note everywhere: remembers it locally and replaces the cloud copy with a
 * tombstone (instead of deleting the row) so offline devices can't upload it again later.
 */
export async function purgeNoteInCloud(
  id: string,
  userId: string,
  key: CryptoKey | null,
  createdAt?: number
): Promise<boolean> {
  const at = serverNow();
  recordPurgedNote(id, at);
  return upsertNoteToCloud(makePurgedTombstone(id, at, createdAt), userId, key);
}

export async function deleteNoteFromCloud(noteId: string): Promise<void> {
  const { error } = await supabase.from('notes').delete().eq('id', noteId);
  if (error) {
    console.warn('Error deleting note from Supabase:', error);
  }
}

export async function upsertFolderToCloud(folder: Folder, userId: string, key: CryptoKey | null): Promise<void> {
  if (!key) return;
  const payload = await folderToDb(folder, userId, key);
  const { error } = await supabase.from('folders').upsert(payload);
  if (error) {
    console.warn('Error upserting folder to Supabase:', error);
  }
}

export async function deleteFolderFromCloud(folderId: string): Promise<void> {
  const { error } = await supabase.from('folders').delete().eq('id', folderId);
  if (error) {
    console.warn('Error deleting folder from Supabase:', error);
  }
}

function sameNoteContent(a: Note, b: Note): boolean {
  return (
    a.title === b.title &&
    a.content === b.content &&
    (a.drawingStrokes || '') === (b.drawingStrokes || '')
  );
}

function checklistPreview(tasks: { checked: boolean }[]): string {
  if (tasks.length === 0) return '0 tasks completed';
  return `${tasks.filter((t) => t.checked).length}/${tasks.length} completed`;
}

export interface NotePairResolution {
  /** the version to keep on this device */
  note: Note;
  /** true if `note` must be uploaded */
  upload: boolean;
  /** an extra note to add and upload (a "conflicted copy" that preserves the losing edits) */
  conflictCopy?: Note;
}

/**
 * Decides between the local and cloud version of the same note.
 * - Only one side changed since the last sync → that side wins.
 * - Both changed (a real conflict):
 *     checklists → merged task by task, keeping both sides' edits;
 *     other notes → newer version wins and the other is kept as a "(conflicted copy)" note.
 */
export function resolveNotePair(local: Note, remote: Note, serverTs?: number): NotePairResolution {
  const base = getSyncBase(local.id);
  const localChanged = hasLocalChanges(local);

  if (local.updatedAt === remote.updatedAt) {
    // Same version stamp → the cloud copy is the source of truth
    recordSyncedNote(remote, serverTs);
    return { note: remote, upload: false };
  }

  if (!localChanged) {
    if (base && remote.updatedAt < base.u) {
      // The cloud went BACK to an older version (a stale device overwrote it) → restore ours
      return { note: local, upload: true };
    }
    recordSyncedNote(remote, serverTs);
    return { note: remote, upload: false };
  }

  if (isOwnWrite(remote.id, remote.updatedAt)) {
    // The cloud copy is an earlier version uploaded by THIS device (e.g. a realtime echo while the
    // user kept typing) — not a conflict. Keep the newer local edits.
    recordSyncedNote(remote, serverTs);
    return { note: local, upload: local.updatedAt > remote.updatedAt };
  }

  const remoteChanged = !base || remote.updatedAt !== base.u;
  if (!remoteChanged) {
    return { note: local, upload: true };
  }

  const remoteIsNewer = remote.updatedAt > local.updatedAt;
  const newer = remoteIsNewer ? remote : local;
  const older = remoteIsNewer ? local : remote;

  // Without a known common version we can only keep the newer one (previous behaviour)
  if (!base || sameNoteContent(local, remote) || newer.isTrash || older.isTrash) {
    if (remoteIsNewer) {
      recordSyncedNote(remote, serverTs);
      return { note: remote, upload: false };
    }
    return { note: local, upload: true };
  }

  const now = Math.max(serverNow(), local.updatedAt + 1, remote.updatedAt + 1);

  if (isChecklistNote(local) && isChecklistNote(remote) && base.h) {
    const merged = mergeChecklists(
      parseChecklist(base.h),
      parseChecklist(local.content, local.title),
      parseChecklist(remote.content, remote.title),
      remoteIsNewer
    );
    const html = serializeChecklist(merged.title, merged.tasks);
    return {
      note: {
        ...newer,
        title: merged.title,
        content: html,
        plainTextPreview: checklistPreview(merged.tasks),
        isChecklist: true,
        updatedAt: now,
      },
      upload: true,
    };
  }

  // Rich note edited on two devices: keep the newer one, and save the other as a separate copy
  const copyId = `${local.id}-conflict-${now.toString(36)}`;
  const conflictCopy: Note = {
    ...older,
    id: copyId,
    title: `${(older.title || 'Untitled').trim()} (conflicted copy)`,
    isPinned: false,
    isDraft: undefined,
    createdAt: now,
    updatedAt: now,
  };
  if (remoteIsNewer) {
    recordSyncedNote(remote, serverTs);
    return { note: remote, upload: false, conflictCopy };
  }
  return { note: local, upload: true, conflictCopy };
}

/**
 * Merges local notes with notes fetched from the cloud.
 *
 * - Tombstones (permanently deleted notes) remove the local copy instead of being shown.
 * - Notes this device permanently deleted are not brought back by an older cloud copy.
 * - On a FULL fetch, a local note missing from the cloud that was already synced before and hasn't
 *   been edited since was deleted elsewhere, so it is dropped (not re-uploaded).
 */
export function mergeNotes(
  localNotes: Note[],
  fetched: FetchNotesResult
): { merged: Note[]; toUpload: Note[] } {
  const result = new Map<string, Note>();
  const toUpload: Note[] = [];
  const remoteIds = new Set<string>();

  // Not real notes: an older version replaced them with this text when it couldn't open them
  const local = localNotes.filter((n) => !isUnreadableText(n.content));
  for (const l of local) result.set(l.id, l);

  for (const r of fetched.notes) {
    remoteIds.add(r.id);
    const st = fetched.serverTimes.get(r.id);
    const l = result.get(r.id);

    if (r.isPurged) {
      if (l && hasLocalChanges(l) && l.updatedAt > r.updatedAt) {
        // Edited here after it was deleted elsewhere → keep the edit
        toUpload.push(l);
      } else {
        result.delete(r.id);
        forgetSyncBase(r.id);
        recordPurgedNote(r.id, r.updatedAt);
      }
      continue;
    }

    const purgedAt = getPurgedAt(r.id);
    if (purgedAt && r.updatedAt <= purgedAt) {
      // Deleted on this device; the cloud still has an old copy → push the deletion again
      result.delete(r.id);
      toUpload.push(makePurgedTombstone(r.id, purgedAt, r.createdAt));
      continue;
    }

    if (!l) {
      result.set(r.id, r);
      recordSyncedNote(r, st);
      continue;
    }

    const res = resolveNotePair(l, r, st);
    result.set(r.id, res.note);
    if (res.upload) toUpload.push(res.note);
    if (res.conflictCopy) {
      result.set(res.conflictCopy.id, res.conflictCopy);
      toUpload.push(res.conflictCopy);
    }
  }

  for (const l of local) {
    if (remoteIds.has(l.id) || !result.has(l.id)) continue;
    const unreadableAt = fetched.unreadable.get(l.id);
    if (unreadableAt !== undefined) {
      // In the cloud, but this key can't open it. Ours is the same version or a newer edit: save it
      // again so it opens. Otherwise the cloud has something newer, so leave it alone.
      const isSameVersion = getSyncBase(l.id)?.u === unreadableAt && !hasLocalChanges(l);
      if (isSameVersion || (hasLocalChanges(l) && l.updatedAt > unreadableAt)) toUpload.push(l);
      continue;
    }
    if (fetched.full && getSyncBase(l.id) && !hasLocalChanges(l)) {
      // Was in the cloud, unchanged here, now gone from the cloud → deleted on another device
      result.delete(l.id);
      forgetSyncBase(l.id);
      continue;
    }
    if (hasLocalChanges(l)) toUpload.push(l);
  }

  return { merged: Array.from(result.values()), toUpload };
}

/**
 * Re-encrypts cloud notes and folders that `key` can't open but one of `earlierKeys` can.
 * Their content and times stay the same. Returns how many were opened.
 */
export async function reencryptUnreadable(userId: string, key: CryptoKey, earlierKeys: CryptoKey[]): Promise<number> {
  const open = async (texts: string[]): Promise<string[] | null> => {
    for (const k of earlierKeys) {
      try {
        return await Promise.all(texts.map((t) => decryptText(t, k)));
      } catch (_) {}
    }
    return null;
  };
  const isReadable = (texts: string[]) =>
    Promise.all(texts.map((t) => decryptText(t, key))).then(() => true, () => false);

  const { data: rows, error } = await supabase.from('notes').select('*');
  if (error) throw new Error(error.message);
  let opened = 0;
  for (const row of (rows as DbNote[]) || []) {
    const texts = [row.title, row.content, row.plain_text_preview];
    if (await isReadable(texts)) continue;
    const plain = await open(texts);
    if (!plain) continue;
    const [title, content, plain_text_preview] = await Promise.all(plain.map((t) => encryptText(t, key)));
    const { error: updateError } = await supabase
      .from('notes')
      .update({ title, content, plain_text_preview })
      .eq('user_id', userId)
      .eq('id', row.id)
      .eq('updated_at', row.updated_at); // Skip it if another device just saved a newer version
    if (updateError) throw new Error(updateError.message);
    opened++;
  }

  const { data: folders, error: foldersError } = await supabase.from('folders').select('*');
  if (foldersError) throw new Error(foldersError.message);
  for (const folder of (folders as DbFolder[]) || []) {
    if (folder.is_system || (await isReadable([folder.name]))) continue;
    const plain = await open([folder.name]);
    if (!plain) continue;
    const { error: updateError } = await supabase
      .from('folders')
      .update({ name: await encryptText(plain[0], key) })
      .eq('user_id', userId)
      .eq('id', folder.id);
    if (updateError) throw new Error(updateError.message);
    opened++;
  }
  return opened;
}

/**
 * Merge custom folders (ignoring system folders and empty names)
 */
export function mergeFolders(
  local: Folder[],
  remote: Folder[]
): { merged: Folder[]; toUpload: Folder[] } {
  const map = new Map<string, Folder>();
  const toUpload: Folder[] = [];

  for (const r of remote) {
    if (r && r.name && r.name.trim() && !r.isSystem && r.id !== 'default' && r.id !== 'checklists' && r.id !== 'trash') {
      map.set(r.id, { ...r, name: r.name.trim() });
    }
  }

  for (const l of local) {
    if (l && l.name && l.name.trim() && !l.isSystem && l.id !== 'default' && l.id !== 'checklists' && l.id !== 'trash') {
      if (!map.has(l.id)) {
        map.set(l.id, { ...l, name: l.name.trim() });
        toUpload.push(l);
      }
    }
  }

  return {
    merged: Array.from(map.values()),
    toUpload,
  };
}
