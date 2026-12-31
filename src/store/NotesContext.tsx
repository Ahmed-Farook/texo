import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import { Note, Folder, ViewMode } from '../types/note';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  loadStoredNotes,
  saveStoredNotes,
  loadStoredFolders,
  saveStoredFolders,
  SYSTEM_FOLDERS,
  INITIAL_NOTES,
  isWelcomeContent,
  INITIAL_FOLDERS,
  isChecklistNote,
  hasRichNoteContent,
  isUneditedDraftNote,
} from '../utils/storage';
import { triggerHaptic } from '../utils/haptics';
import { isDesktopWidth, useIsDesktop } from '../utils/screen';
import { useAuth } from './AuthContext';
import { supabase } from '../lib/supabase';
import {
  fetchUserNotes,
  fetchUserFolders,
  upsertNoteToCloud,
  deleteNoteFromCloud,
  upsertFolderToCloud,
  deleteFolderFromCloud,
  batchUpsertNotesToCloud,
  batchUpsertFoldersToCloud,
  mergeNotes,
  mergeFolders,
  dbToNote,
  dbToFolder,
  DbNote,
  DbFolder,
  resolveNotePair,
  purgeNoteInCloud,
  setCloudWriteListener,
  retryRefusedNotes,
  reencryptUnreadable,
  LOCKED_FOLDER,
} from '../utils/supabaseSync';
import { describeBoard, EMPTY_BOARD } from '../utils/whiteboard';
import { deriveKeyFromPassword, deriveKeyFromRecovery, openNotesKey } from '../utils/crypto';
import { calibrateServerClock, serverNow } from '../utils/clock';
import {
  setSyncUser,
  flushSyncBase,
  getSyncWatermark,
  setSyncWatermark,
  recordPurgedNote,
  forgetSyncBase,
  forgetBaseText,
  getPurgedAt,
  hasLocalChanges,
} from '../utils/syncState';
import {
  addGuestNotes,
  countUnsyncedNotes,
  enterAccount,
  getNotesOwner,
  GUEST,
  guestNotesToAskAbout,
  keepGuestNotesSeparate,
  keepNotesWithoutAccount,
  leaveAccount,
  onNotesOwnerChangedElsewhere,
  Space,
} from '../utils/accountSpace';
import {
  exportSingleNote,
  exportNotesAsZip,
  saveOrShareBlob,
} from '../utils/noteExportImport';
import { parseImportedFiles } from '../utils/noteImport';
import {
  createNoteLock,
  isSealedNote,
  lockWithKey,
  noteKind,
  NoteLock,
  openSealedNote,
  openWithPassword,
  PlainNote,
  sealNote,
} from '../utils/lockedNote';
import { Backup, createBackupZip, isUnencryptedLock, planRestore, readBackupZip } from '../utils/noteBackup';
import { forgetNoteKey, readNoteKey, saveNoteKey } from '../utils/noteKeys';
import { forgetVersions, getVersions, NoteVersion, recordChange } from '../utils/noteHistory';
import { isStorageHealthy, onStorageHealth } from '../utils/noteStore';
import {
  syncNoteToAndroidWidget,
  syncPendingWidgetToggles,
  syncThemeToAndroid,
  hasWidgets,
  getWidgetPinnedNoteId,
  setWidgetPinnedNoteId,
  consumePendingWidgetLaunch,
} from '../utils/widgetSync';
import {
  getSharePayloadFromUrl,
  getShareSlugFromUrl,
  fetchSharedNoteFromSupabase,
  parseSharedPayload,
  cleanShareUrl,
} from '../utils/shareUtils';

export type PendingTrashDelete =
  | { type: 'single'; id: string; title?: string }
  | { type: 'bulk'; ids: string[] }
  | null;

const TRASH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

interface NotesContextType {
  notes: Note[];
  folders: Folder[];
  activeNoteId: string | null;
  activeNote: Note | null;
  selectedFolderId: string;
  searchQuery: string;
  viewMode: ViewMode;
  isSidebarOpen: boolean;
  mobileView: 'list' | 'editor';
  theme: 'light' | 'dark';
  filteredNotes: Note[];
  pinnedNotes: Note[];
  unpinnedNotes: Note[];
  currentFolder: Folder | undefined;

  // Multi-selection state & actions
  isSelectionMode: boolean;
  selectedNoteIds: string[];
  enterSelectionMode: (initialNoteId?: string) => void;
  exitSelectionMode: () => void;
  toggleSelectNote: (noteId: string) => void;
  selectAllNotes: () => void;
  deselectAllNotes: () => void;
  deleteSelectedNotes: () => void;
  togglePinSelectedNotes: () => void;
  moveSelectedNotesToFolder: (folderId: string) => void;
  restoreSelectedNotes: () => void;
  exportSelectedNotes: (formatType?: 'txt' | 'markdown' | 'html' | 'pdf') => Promise<void>;

  // Recycle Bin Confirmation Modal State
  pendingTrashDelete: PendingTrashDelete;
  confirmPendingTrashDelete: () => void;
  cancelPendingTrashDelete: () => void;

  // Actions
  setActiveNoteId: (id: string | null) => void;
  setSelectedFolderId: (id: string) => void;
  setSearchQuery: (query: string) => void;
  setViewMode: (mode: ViewMode) => void;
  setMobileView: (view: 'list' | 'editor') => void;
  toggleSidebar: () => void;
  toggleTheme: () => void;

  createNote: (folderId?: string) => Note;
  updateNote: (id: string, updates: Partial<Note>) => void;
  deleteNote: (id: string) => void;
  restoreNote: (id: string) => void;
  permanentlyDeleteNote: (id: string) => void;
  togglePinNote: (id: string) => void;
  moveNoteToFolder: (noteId: string, folderId: string) => void;

  /** Returns the new folder's id. Opens the folder unless `select` is false. */
  createFolder: (name: string, options?: { select?: boolean }) => string | null;
  renameFolder: (id: string, newName: string) => void;
  deleteFolder: (id: string) => void;
  deleteFolders: (ids: string[]) => void;
  exportCurrentNote: (formatType: 'markdown' | 'txt' | 'html' | 'pdf', noteToExport?: Note) => Promise<void> | void;
  importNotes: (files: FileList | File[]) => Promise<number>;
  exportAllNotes: () => Promise<ExportResult>;

  // Note Password Protection & Locking
  unlockedNoteIds: Set<string>;
  unlockNote: (noteId: string, password: string) => Promise<boolean>;
  unlockNoteWithBiometrics: (noteId: string) => Promise<boolean>;
  lockNoteWithPassword: (noteId: string, password: string, hint?: string) => Promise<void>;
  removeNotePassword: (noteId: string, password: string) => Promise<boolean>;
  relockNote: (noteId: string) => void;

  /** Earlier versions of a note kept on this device, newest first and readable */
  getNoteVersions: (noteId: string) => Promise<NoteVersion[]>;
  restoreNoteVersion: (version: NoteVersion) => void;

  // Android Widget Pinning
  widgetPinnedNoteId: string | null;
  toggleWidgetPinnedNote: (noteId: string) => void;

  // Shared Note Toast
  importedSharedToast: string | null;
  dismissImportedSharedToast: () => void;

  // Shared Note In-App Preview
  sharedPreviewNote: Note | null;
  saveSharedPreviewToNotes: () => void;
  dismissSharedPreview: () => void;

  // Shared Note Loading State
  sharedNoteLoading: boolean;
  sharedNoteError: string | null;

  // Cloud Synchronization
  syncWithCloud: (showIndicator?: boolean, force?: boolean) => Promise<void>;

  // Switching accounts
  /** Uploads what's left; tells how many notes still aren't in the cloud and if it was reached. */
  syncBeforeSignOut: () => Promise<{ unsynced: number; synced: boolean }>;
  /** Call right after signing out: removes the account's notes from this device. */
  removeAccountNotes: () => Promise<void>;
  /** Call right after deleting the account: its notes stay on this device. */
  detachAccountNotes: () => Promise<void>;
  /** Notes written while signed out, waiting for the user to choose if this account gets them. */
  guestNotesCount: number;
  answerGuestNotes: (add: boolean) => Promise<void>;

  /** Notes in the cloud that the current key can't open (saved with an earlier password). */
  unreadableCount: number;
  /** False while notes can't be saved on this device, usually because it's full */
  storageOk: boolean;
  unreadableFolderCount: number;
  /** Opens them with an earlier password. Returns how many were recovered. */
  openWithEarlierPassword: (password: string) => Promise<number>;
}

/** How notes were locked before v0.4.5. Only used to recognise the password, then the note is encrypted. */
async function hashNotePassword(password: string, salt: string = ''): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(salt ? `texo_salt:${salt}:${password}` : password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** A locked note whose password was entered: its text lives only here, in memory */
export interface ExportResult {
  /** False if there was nothing to save, or the share sheet was closed */
  isSaved: boolean;
  count: number;
  /** Locked before v0.4.5 and not opened since, so not encrypted yet */
  leftOutLocked: number;
  /** In the account, but this device can't open them */
  unreadable: number;
}

interface OpenedNote {
  plain: PlainNote;
  title: string;
  lock: NoteLock;
  /** The encrypted text `plain` was last read from or written to */
  sealed?: string;
}
const CONTENT_FIELDS = ['title', 'content', 'plainTextPreview', 'drawingStrokes', 'isChecklist'] as const;
const pickPlain = (n: Note): PlainNote => ({
  content: n.content,
  plainTextPreview: n.plainTextPreview,
  drawingStrokes: n.drawingStrokes,
  isChecklist: isChecklistNote(n),
  previousContentBackup: n.previousContentBackup,
});

const NotesContext = createContext<NotesContextType | undefined>(undefined);

const WELCOME_NOTE_ID = 'note-welcome';
const FULL_SYNC_INTERVAL_MS = 10 * 60 * 1000;

export const NotesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Whose notes are loaded: an account id, or GUEST for notes written while signed out
  const [notesOwner, setNotesOwner] = useState<string>(() => getNotesOwner());
  const [guestNotesCount, setGuestNotesCount] = useState<number>(() => guestNotesToAskAbout(notesOwner));
  const [notes, setNotes] = useState<Note[]>(() => loadStoredNotes());
  const [folders, setFolders] = useState<Folder[]>(() => loadStoredFolders());
  const [selectedFolderId, setSelectedFolderIdState] = useState<string>('default');
  const [activeNoteId, setActiveNoteIdState] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return isDesktopWidth();
    }
    return true;
  });
  const [mobileView, setMobileViewState] = useState<'list' | 'editor'>('list');
  const [isSelectionMode, setIsSelectionMode] = useState<boolean>(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [unlockedNoteIds, setUnlockedNoteIds] = useState<Set<string>>(new Set());
  const openedRef = useRef(new Map<string, OpenedNote>());
  const [openedVersion, setOpenedVersion] = useState(0);
  const sealingRef = useRef(new Set<string>());
  const unsealedEditsRef = useRef(new Set<string>());
  const [pendingTrashDelete, setPendingTrashDelete] = useState<PendingTrashDelete>(null);
  const [widgetPinnedNoteId, setWidgetPinnedNoteIdState] = useState<string | null>(() => getWidgetPinnedNoteId());
  const [importedSharedToast, setImportedSharedToast] = useState<string | null>(null);
  const [sharedPreviewNote, setSharedPreviewNote] = useState<Note | null>(null);
  const sharedPayloadProcessedRef = useRef(false);
  const [sharedNoteLoading, setSharedNoteLoading] = useState<boolean>(false);
  const [sharedNoteError, setSharedNoteError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('apple_notes_theme');
      if (saved === 'dark' || saved === 'light') return saved;
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  });

  const { user: authUser, setSyncStatus, encryptionKey } = useAuth();
  // Everything below only syncs while the loaded notes belong to the signed-in account
  const user = authUser && authUser.id === notesOwner ? authUser : null;
  // Lets work that finishes after an account switch notice it and stop
  const syncedAccountRef = useRef<string | null>(null);
  syncedAccountRef.current = user ? user.id : null;
  const encryptionKeyRef = useRef<CryptoKey | null>(encryptionKey);
  encryptionKeyRef.current = encryptionKey;

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const activeNoteIdRef = useRef(activeNoteId);
  activeNoteIdRef.current = activeNoteId;
  const selectedFolderIdRef = useRef(selectedFolderId);
  selectedFolderIdRef.current = selectedFolderId;
  const pendingWidgetOpenNoteIdRef = useRef<string | null>(null);
  const processPendingWidgetLaunchRef = useRef<() => void>(() => {});
  const cloudSaveTimers = useRef<Record<string, NodeJS.Timeout>>({});
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Discards untouched blank new note/checklist drafts whenever navigating away
  const discardDrafts = useCallback((keepNoteId?: string | null) => {
    setNotes((prev) => {
      const hasDraftToDiscard = prev.some((n) => n.isDraft && n.id !== keepNoteId);
      return hasDraftToDiscard ? prev.filter((n) => !n.isDraft || n.id === keepNoteId) : prev;
    });
  }, []);

  const setMobileView = useCallback((view: 'list' | 'editor') => {
    setMobileViewState(view);
    if (view === 'list') {
      discardDrafts(null);
    }
  }, [discardDrafts]);

  const flushCloudTimerForNote = useCallback((noteId: string | null) => {
    if (!noteId || !cloudSaveTimers.current[noteId]) return;
    clearTimeout(cloudSaveTimers.current[noteId]);
    delete cloudSaveTimers.current[noteId];
    const target = notesRef.current.find((n) => n.id === noteId);
    if (target && !target.isDraft && user && encryptionKeyRef.current) {
      upsertNoteToCloud(target, user.id, encryptionKeyRef.current);
    }
  }, [user]);

  const setActiveNoteId = useCallback((nextId: string | null) => {
    const prevId = activeNoteIdRef.current;
    if (prevId && prevId !== nextId) {
      flushCloudTimerForNote(prevId);
    }
    discardDrafts(nextId);
    setActiveNoteIdState(nextId);
  }, [flushCloudTimerForNote, discardDrafts]);

  const setSelectedFolderId = useCallback((folderId: string) => {
    flushCloudTimerForNote(activeNoteIdRef.current);
    discardDrafts(null);
    setSelectedFolderIdState(folderId === 'all' ? 'default' : folderId);
  }, [flushCloudTimerForNote, discardDrafts]);

  const isSyncingRef = useRef(false);
  const syncingAccountRef = useRef<string | null>(null);
  const lastSyncOkRef = useRef(false);
  const unreadableRef = useRef<Map<string, number>>(new Map());
  const [unreadableCount, setUnreadableCount] = useState(0);
  const [storageOk, setStorageOk] = useState(isStorageHealthy);
  useEffect(() => onStorageHealth(setStorageOk), []);
  const lastSyncTimeRef = useRef<number>(0);
  const lastFullSyncAtRef = useRef<number>(0);

  // Fast, reliable bidirectional cloud synchronization
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const syncWithCloud = useCallback(async (showIndicator = false, force = false): Promise<void> => {
    const isCurrent = () => Boolean(user) && syncedAccountRef.current === user?.id;
    if (!user || !encryptionKeyRef.current) return;
    while (isSyncingRef.current) {
      // A sync is already running: let callers await that one instead of racing it
      if (syncingAccountRef.current === user.id) return syncPromiseRef.current ?? undefined;
      // It belongs to the previous account: let it stop first
      await syncPromiseRef.current;
    }
    if (!isCurrent() || !encryptionKeyRef.current) return;
    // Debounce rapid repeated sync calls unless explicitly forced
    if (!force && Date.now() - lastSyncTimeRef.current < 2000) return;

    isSyncingRef.current = true;
    syncingAccountRef.current = user.id;
    lastSyncOkRef.current = false;
    let resolveRun: () => void = () => {};
    syncPromiseRef.current = new Promise<void>((resolve) => { resolveRun = resolve; });
    if (showIndicator) setSyncStatus('syncing');
    setSyncUser(user.id);

    // If a request hangs, don't keep showing "syncing" forever — but don't claim "synced" either
    const safetyTimer = setTimeout(() => {
      if (isCurrent()) setSyncStatus('error');
    }, 30000);

    try {
      await calibrateServerClock();

      // Full fetch on the first sync of a session and every 10 minutes; otherwise only notes the
      // server says changed since our last sync (much cheaper for the 20-second heartbeat).
      const watermark = getSyncWatermark();
      const needFull =
        !lastFullSyncAtRef.current || Date.now() - lastFullSyncAtRef.current > FULL_SYNC_INTERVAL_MS || !watermark;
      const [fetched, remoteFolders] = await Promise.all([
        fetchUserNotes(
          encryptionKeyRef.current,
          notesRef.current,
          needFull ? undefined : Math.max(0, watermark - 2000)
        ),
        fetchUserFolders(encryptionKeyRef.current, foldersRef.current),
      ]);
      if (!isCurrent()) return;

      const isLegacySampleSet =
        fetched.full &&
        fetched.notes.length === 3 &&
        fetched.notes.some((n) => n.id === 'note-roadmap') &&
        fetched.notes.some((n) => n.id === 'note-weekend-ideas');

      if (isLegacySampleSet) {
        await Promise.all([
          deleteNoteFromCloud('note-roadmap'),
          deleteNoteFromCloud('note-weekend-ideas'),
        ]);
        if (!isCurrent()) return;
        fetched.notes = INITIAL_NOTES;
      }

      let persistedLocalNotes = notesRef.current.filter((n) => !n.isDraft);

      // The built-in "Welcome to texō" seed note has the same id on every device and account. Drop
      // the untouched seed once the account's real notes have arrived; if the user actually edited
      // it, give it a unique id so it syncs like any other note.
      const welcomeSeed = INITIAL_NOTES.find((n) => n.id === WELCOME_NOTE_ID);
      const localWelcome = persistedLocalNotes.find((n) => n.id === WELCOME_NOTE_ID);
      if (fetched.full && localWelcome && !fetched.notes.some((n) => n.id === WELCOME_NOTE_ID)) {
        const isUntouchedSeed =
          !!welcomeSeed &&
          isWelcomeContent(localWelcome.content) &&
          localWelcome.title === welcomeSeed.title;
        if (isUntouchedSeed || localWelcome.isTrash) {
          if (fetched.notes.length > 0 || localWelcome.isTrash) {
            persistedLocalNotes = persistedLocalNotes.filter((n) => n.id !== WELCOME_NOTE_ID);
            if (activeNoteIdRef.current === WELCOME_NOTE_ID) setActiveNoteIdState(null);
          }
        } else {
          const newId = `note-${Date.now()}-welcome`;
          persistedLocalNotes = persistedLocalNotes.map((n) =>
            n.id === WELCOME_NOTE_ID ? { ...n, id: newId, updatedAt: serverNow() } : n
          );
          if (activeNoteIdRef.current === WELCOME_NOTE_ID) setActiveNoteIdState(newId);
        }
      }

      const { merged: mergedNotes, toUpload: mergedToUpload } = mergeNotes(persistedLocalNotes, fetched);
      if (fetched.full) {
        // The ones being saved again from this device's copy are fixed by that
        const repaired = new Set(mergedToUpload.map((n) => n.id));
        unreadableRef.current = new Map([...fetched.unreadable].filter(([id]) => !repaired.has(id)));
        setUnreadableCount(unreadableRef.current.size);
      }
      // Never upload the untouched shared-id seed note
      const notesToUpload = mergedToUpload.filter((n) => n.id !== WELCOME_NOTE_ID);
      // A brand-new account starts with the welcome note and starter folders
      const isNewAccount =
        fetched.full && fetched.notes.length === 0 && fetched.unreadable.size === 0 && remoteFolders.length === 0 &&
        mergedNotes.length === 0 && foldersRef.current.length === 0;
      if (isNewAccount) mergedNotes.push(...INITIAL_NOTES);
      const { merged: mergedFolders, toUpload: foldersToUpload } = mergeFolders(
        isNewAccount ? INITIAL_FOLDERS : foldersRef.current,
        remoteFolders
      );

      const activeDraft = notesRef.current.find(
        (n) => n.isDraft && n.id === activeNoteIdRef.current && !mergedNotes.some((m) => m.id === n.id)
      );
      const nextNotes = activeDraft ? [activeDraft, ...mergedNotes] : mergedNotes;
      // Expose merged notes right away so follow-up steps (e.g. widget ops) work on the fresh data
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      setFolders(mergedFolders);
      lastSyncTimeRef.current = Date.now();
      if (fetched.full) lastFullSyncAtRef.current = Date.now();
      else if (fetched.unreadable.size > 0) lastFullSyncAtRef.current = 0; // Recount with the next sync
      if (fetched.maxServerTs > 0) setSyncWatermark(Math.max(watermark, fetched.maxServerTs));
      flushSyncBase();

      // Upload local changes; only report "synced" if they actually reached the cloud
      let uploadsOk = true;
      if (notesToUpload.length > 0 || foldersToUpload.length > 0) {
        const [notesOk, foldersOk] = await Promise.all([
          batchUpsertNotesToCloud(notesToUpload, user.id, encryptionKeyRef.current),
          batchUpsertFoldersToCloud(foldersToUpload, user.id, encryptionKeyRef.current),
        ]);
        uploadsOk = notesOk && foldersOk;
        if (!isCurrent()) return;
        flushSyncBase();
      }
      clearTimeout(safetyTimer);
      lastSyncOkRef.current = uploadsOk;
      setSyncStatus(uploadsOk && unreadableRef.current.size === 0 ? 'synced' : 'error');
    } catch (err) {
      clearTimeout(safetyTimer);
      console.warn('Sync error:', err);
      if (!isCurrent()) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
      } else {
        setSyncStatus('error');
      }
    } finally {
      clearTimeout(safetyTimer);
      isSyncingRef.current = false;
      syncPromiseRef.current = null;
      resolveRun();
    }
  }, [user, setSyncStatus]);

  // Keep sync bookkeeping per account, and surface failed uploads in the sync status
  useEffect(() => {
    setSyncUser(user ? user.id : null);
    retryRefusedNotes();
    if (!user) {
      setCloudWriteListener(null);
      return;
    }
    setCloudWriteListener((ok) => {
      if (!ok) {
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      }
    });
    const flush = () => flushSyncBase();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      setCloudWriteListener(null);
    };
  }, [user, setSyncStatus]);

  // Applies widget edits that haven't reached the cloud yet — always on top of the latest cloud data,
  // so a stale local copy can't overwrite newer edits from web / other devices.
  const applyWidgetOpsRef = useRef<() => Promise<void>>(async () => {});
  const applyPendingWidgetOps = useCallback(() => applyWidgetOpsRef.current(), []);

  // Auto-prune any unnamed or system folders from custom folders on startup
  useEffect(() => {
    setFolders(prev => {
      const sanitized = prev.filter(
        f => Boolean(f && f.id && f.name && f.name.trim() && f.id !== 'default' && f.id !== 'checklists' && f.id !== 'trash')
      );
      if (sanitized.length !== prev.length) {
        saveStoredFolders(sanitized);
        return sanitized;
      }
      return prev;
    });
  }, []);

  // Recover orphaned notes whose folderId points to a non-existent folder
  useEffect(() => {
    if (!folders || folders.length === 0) return;
    const knownFolderIds = new Set(['default', 'checklists', 'trash', ...folders.map(f => f.id)]);
    setNotes(prev => {
      let changed = false;
      const fixed = prev.map(n => {
        if (n.folderId && !n.isTrash && !knownFolderIds.has(n.folderId)) {
          changed = true;
          // Normal notes must go to 'default'; only pure checklist notes go to 'checklists'
          const isChecklist = isChecklistNote(n) && !hasRichNoteContent(n.content);
          return { ...n, folderId: isChecklist ? 'checklists' : 'default', updatedAt: serverNow() };
        }
        return n;
      });
      return changed ? fixed : prev;
    });
  }, [folders]);

  // Sync with Supabase on user sign-in & listen to Realtime changes
  useEffect(() => {
    if (!user || !encryptionKey) return;

    let isMounted = true;
    syncWithCloud(true, true);

    // 2. Realtime WebSocket subscription
    const channel = supabase
      .channel('apple_notes_realtime_sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes' }, async (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          try {
            const row = payload.new as DbNote;
            const remoteNote = await dbToNote(row, encryptionKeyRef.current);
            if (!isMounted || syncedAccountRef.current !== user.id) return;
            const st = Number(row.server_updated_at) || undefined;
            const toUpload: Note[] = [];
            setNotes(prev => {
              const idx = prev.findIndex(n => n.id === remoteNote.id);

              // Permanently deleted on another device
              if (remoteNote.isPurged) {
                if (idx < 0) return prev;
                const localNote = prev[idx];
                if (localNote.updatedAt > remoteNote.updatedAt && !localNote.isDraft) return prev;
                forgetSyncBase(remoteNote.id);
                recordPurgedNote(remoteNote.id, remoteNote.updatedAt);
                return prev.filter(n => n.id !== remoteNote.id);
              }
              // Deleted on this device; ignore an older copy
              const purgedAt = getPurgedAt(remoteNote.id);
              if (purgedAt && remoteNote.updatedAt <= purgedAt) return prev;

              if (idx < 0) return [remoteNote, ...prev];
              const localNote = prev[idx];
              if (localNote.isDraft) return prev;
              // Safety guard: if local note has rich content, do NOT let remote turn it into a checklist or wipe content
              if (!isSealedNote(localNote) && hasRichNoteContent(localNote.content) && !hasRichNoteContent(remoteNote.content)) {
                return prev;
              }
              const res = resolveNotePair(localNote, remoteNote, st);
              const isRich = hasRichNoteContent(res.note.content);
              const copy = [...prev];
              copy[idx] = {
                ...res.note,
                isChecklist: isRich ? false : res.note.isChecklist,
                folderId: (isRich && res.note.folderId === 'checklists') ? 'default' : res.note.folderId,
              };
              if (res.upload) toUpload.push(copy[idx]);
              if (res.conflictCopy) {
                copy.unshift(res.conflictCopy);
                toUpload.push(res.conflictCopy);
              }
              return copy;
            });
            // Push merged / conflict-copy results (outside the state updater)
            setTimeout(() => {
              if (toUpload.length > 0 && user) {
                batchUpsertNotesToCloud(toUpload, user.id, encryptionKeyRef.current);
              }
            }, 0);
          } catch (e) {
            console.error('Error handling realtime note update:', e);
          }
        } else if (payload.eventType === 'DELETE') {
          const deletedId = (payload.old as any)?.id;
          if (deletedId) {
            forgetSyncBase(deletedId);
            setNotes(prev => prev.filter(n => n.id !== deletedId));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'folders' }, async (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
          try {
            const remoteFolder = await dbToFolder(payload.new as DbFolder, encryptionKeyRef.current);
            if (!isMounted || syncedAccountRef.current !== user.id) return;
            if (!remoteFolder || !remoteFolder.name || !remoteFolder.name.trim() || remoteFolder.id === 'default' || remoteFolder.id === 'checklists' || remoteFolder.id === 'trash') {
              return;
            }
            setFolders(prev => {
              const idx = prev.findIndex(f => f.id === remoteFolder.id);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = remoteFolder;
                return copy;
              }
              return [...prev, remoteFolder];
            });
            setSyncStatus('synced');
          } catch (e) {
            console.error('Error handling realtime folder update:', e);
          }
        } else if (payload.eventType === 'DELETE') {
          const deletedId = (payload.old as any)?.id;
          if (deletedId) {
            setFolders(prev => prev.filter(f => f.id !== deletedId));
          }
        }
      })
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [user, encryptionKey, syncWithCloud]);

  // Capacitor Native App Resume & Lifecycle Listeners for Mobile Android/iOS
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let appStateHandle: any = null;
    let resumeHandle: any = null;

    const handleWidgetWake = () => {
      // Pulls from the cloud first, then applies any widget edits still waiting
      applyPendingWidgetOps();
      processPendingWidgetLaunchRef.current();
    };

    try {
      CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          handleWidgetWake();
        }
      }).then(handle => { appStateHandle = handle; });

      CapApp.addListener('resume', () => {
        handleWidgetWake();
      }).then(handle => { resumeHandle = handle; });
    } catch (e) {
      console.warn('Failed to attach Capacitor app lifecycle listeners:', e);
    }

    return () => {
      if (appStateHandle?.remove) appStateHandle.remove();
      if (resumeHandle?.remove) resumeHandle.remove();
    };
  }, [applyPendingWidgetOps]);

  // Mac widget: pick up its changes as they happen, and open the checklist clicked on it
  useEffect(() => {
    const widget = window.electronAPI?.widget;
    if (!widget) return;
    const stopWake = widget.onWake(() => applyPendingWidgetOps());
    const stopLaunch = widget.onLaunch(() => processPendingWidgetLaunchRef.current());
    return () => {
      stopWake();
      stopLaunch();
    };
  }, [applyPendingWidgetOps]);

  // The Mac app keeps running with its window closed, so lock unlocked notes again when that happens
  const closeOpenedRef = useRef<(ids: string[]) => void>(() => {});
  useEffect(() => window.electronAPI?.onWindowHidden?.(() => closeOpenedRef.current([...openedRef.current.keys()])), []);

  // Fast background auto-sync whenever the window regains focus, becomes visible, or network comes online
  useEffect(() => {
    if (!user || !encryptionKey) return;

    const handleWakeupSync = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncWithCloud(true, true);
      }
    };

    window.addEventListener('focus', handleWakeupSync);
    window.addEventListener('online', handleWakeupSync);
    document.addEventListener('visibilitychange', handleWakeupSync);

    // Periodic heartbeat sync every 20 seconds when app is visible
    const heartbeatTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        syncWithCloud(false, false);
      }
    }, 20000);

    return () => {
      window.removeEventListener('focus', handleWakeupSync);
      window.removeEventListener('online', handleWakeupSync);
      document.removeEventListener('visibilitychange', handleWakeupSync);
      clearInterval(heartbeatTimer);
    };
  }, [user, encryptionKey, syncWithCloud]);

  // Flush pending cloud saves when closing or navigating away from web app
  useEffect(() => {
    const flushPendingSaves = () => {
      const activeTimers = cloudSaveTimers.current;
      const ids = Object.keys(activeTimers);
      if (ids.length > 0 && user && encryptionKeyRef.current) {
        for (const id of ids) {
          clearTimeout(activeTimers[id]);
          delete activeTimers[id];
          const noteToSave = notesRef.current.find(n => n.id === id);
          if (noteToSave && !noteToSave.isDraft) {
            upsertNoteToCloud(noteToSave, user.id, encryptionKeyRef.current).catch(console.warn);
          }
        }
      }
    };

    window.addEventListener('beforeunload', flushPendingSaves);
    window.addEventListener('pagehide', flushPendingSaves);

    return () => {
      window.removeEventListener('beforeunload', flushPendingSaves);
      window.removeEventListener('pagehide', flushPendingSaves);
    };
  }, [user]);

  const isDesktop = useIsDesktop();
  // Apply dark/light mode across DOM, mobile browser chrome (<meta theme-color>), Capacitor status bar, and Android widgets
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    document.documentElement.style.colorScheme = theme;
    localStorage.setItem('apple_notes_theme', theme);

    // The same color as the top of the page
    const barColor = isDesktop ? (theme === 'dark' ? '#151E28' : '#F2ECE0') : theme === 'dark' ? '#101720' : '#EFE7D8';

    // Update mobile browser top chrome color
    const metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.content = barColor;
    }

    // Update native mobile status bar (clock, notification icons, battery) & widget palette
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: theme === 'dark' ? Style.Dark : Style.Light }).catch(() => {});
      StatusBar.setBackgroundColor({ color: barColor }).catch(() => {});
    }
    syncThemeToAndroid(theme);
  }, [theme, isDesktop]);

  // Auto-purge notes in Recently Deleted older than 7 days
  useEffect(() => {
    const purgeExpiredTrash = () => {
      const now = serverNow();
      setNotes((prev) => {
        const expired = prev.filter(
          (n) => n.isTrash && now - (n.deletedAt ?? n.updatedAt) >= TRASH_RETENTION_MS
        );
        if (expired.length === 0) return prev;
        if (user) {
          expired.forEach((n) => purgeNoteInCloud(n.id, user.id, encryptionKeyRef.current, n.createdAt));
        }
        const expiredSet = new Set(expired.map((n) => n.id));
        return prev.filter((n) => !expiredSet.has(n.id));
      });
    };

    purgeExpiredTrash();
    const interval = setInterval(purgeExpiredTrash, 60 * 60 * 1000);
    return () => clearInterval(interval);
  }, [user]);

  // Another tab may have switched accounts: never save these notes over that account's
  const saveNotes = useCallback((toSave: Note[]) => {
    if (getNotesOwner() === notesOwner) saveStoredNotes(toSave, notesOwner);
  }, [notesOwner]);

  // Snappy debounced persistence: never blocks typing or UI updates
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveNotes(notes);
    }, 250);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [notes, saveNotes]);

  // Flush pending save on window blur / hide
  useEffect(() => {
    const handleFlush = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveNotes(notes);
      }
      if (user && encryptionKeyRef.current) {
        for (const noteId of Object.keys(cloudSaveTimers.current)) {
          clearTimeout(cloudSaveTimers.current[noteId]);
          delete cloudSaveTimers.current[noteId];
          const target = notesRef.current.find((n) => n.id === noteId);
          if (target && !target.isDraft) {
            upsertNoteToCloud(target, user.id, encryptionKeyRef.current);
          }
        }
      }
    };
    window.addEventListener('beforeunload', handleFlush);
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('blur', handleFlush);
    return () => {
      window.removeEventListener('beforeunload', handleFlush);
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('blur', handleFlush);
    };
  }, [notes, user, saveNotes]);

  // Persist folders
  useEffect(() => {
    if (getNotesOwner() === notesOwner) saveStoredFolders(folders, notesOwner);
  }, [folders, notesOwner]);

  // Shows another space's notes, leaving nothing of the previous one open, selected or waiting
  const showSpace = useCallback((owner: string, space: Space) => {
    syncedAccountRef.current = null;
    Object.values(cloudSaveTimers.current).forEach(clearTimeout);
    cloudSaveTimers.current = {};
    lastSyncTimeRef.current = 0;
    lastFullSyncAtRef.current = 0;
    notesRef.current = space.notes;
    foldersRef.current = space.folders;
    setNotes(space.notes);
    setFolders(space.folders);
    setNotesOwner(owner);
    setGuestNotesCount(guestNotesToAskAbout(owner));
    unreadableRef.current = new Map();
    setUnreadableCount(0);
    setActiveNoteIdState(null);
    setMobileViewState('list');
    setSelectedFolderIdState('default');
    setSearchQuery('');
    setIsSelectionMode(false);
    setSelectedNoteIds([]);
    setUnlockedNoteIds(new Set());
    openedRef.current.clear();
    setPendingTrashDelete(null);
    setWidgetPinnedNoteId(null);
    setWidgetPinnedNoteIdState(null);
  }, []);

  // Signed in to an account whose notes aren't the ones loaded: swap them
  const switchingRef = useRef<string | null>(null);
  useEffect(() => {
    if (!authUser || authUser.id === notesOwner || switchingRef.current === authUser.id) return;
    if (getNotesOwner() !== notesOwner) {
      window.location.reload(); // Another tab already switched
      return;
    }
    switchingRef.current = authUser.id;
    const userId = authUser.id;
    enterAccount(userId, { notes: notesRef.current, folders: foldersRef.current })
      .then((space) => showSpace(userId, space))
      .catch((err) => {
        // Storage is full. Nothing was changed, and nothing syncs while the notes are someone else's
        console.error("Couldn't switch accounts:", err);
        setSyncStatus('error');
      })
      .finally(() => {
        switchingRef.current = null;
      });
  }, [authUser, notesOwner, showSpace, setSyncStatus]);

  // Another tab signed in or out: load the notes that belong here now
  useEffect(() => onNotesOwnerChangedElsewhere(() => window.location.reload()), []);

  const syncBeforeSignOut = useCallback(async () => {
    if (!user) return { unsynced: 0, synced: true };
    setActiveNoteId(null);
    const work = (async () => {
      await applyPendingWidgetOps();
      await new Promise((resolve) => setTimeout(resolve, 50)); // let widget changes reach the notes
      Object.values(cloudSaveTimers.current).forEach(clearTimeout);
      cloudSaveTimers.current = {};
      await syncWithCloud(true, true);
      return lastSyncOkRef.current;
    })();
    const giveUp = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 20000));
    const synced = Boolean(encryptionKeyRef.current) && (await Promise.race([work, giveUp]));
    const unsynced = countUnsyncedNotes(user.id, notesRef.current);
    // Readable here but not in the cloud: this is the only copy that can be opened
    const onlyHere = notesRef.current.filter((n) => unreadableRef.current.has(n.id) && !hasLocalChanges(n)).length;
    return { unsynced: unsynced + onlyHere, synced };
  }, [user, setActiveNoteId, applyPendingWidgetOps, syncWithCloud]);

  const removeAccountNotes = useCallback(async () => {
    if (notesOwner !== GUEST) showSpace(GUEST, await leaveAccount(notesOwner));
  }, [notesOwner, showSpace]);

  const detachAccountNotes = useCallback(async () => {
    if (notesOwner === GUEST) return;
    const live = { notes: notesRef.current, folders: foldersRef.current };
    showSpace(GUEST, await keepNotesWithoutAccount(notesOwner, live));
  }, [notesOwner, showSpace]);

  const openWithEarlierPassword = useCallback(async (password: string) => {
    const key = encryptionKeyRef.current;
    if (!user?.email || !key) return 0;
    const passwordKey = await deriveKeyFromPassword(password, user.email);
    const record = user.user_metadata?.texo_key;
    const savedKey = record ? await openNotesKey(record, passwordKey) : null;
    const recovery = user.user_metadata?.texo_recovery;
    const recoveryKey = recovery ? await deriveKeyFromRecovery(password, user.email) : null;
    const recoveredKey = recoveryKey ? await openNotesKey(recovery, recoveryKey) : null;
    const keys = [passwordKey, savedKey, recoveredKey].filter((k): k is CryptoKey => k !== null);
    const opened = await reencryptUnreadable(user.id, key, keys);
    if (opened > 0 && syncedAccountRef.current === user.id) {
      lastFullSyncAtRef.current = 0;
      await syncWithCloud(true, true);
    }
    return opened;
  }, [user, syncWithCloud]);

  const answerGuestNotes = useCallback(async (add: boolean) => {
    if (!add) {
      keepGuestNotesSeparate();
      setGuestNotesCount(0);
      return;
    }
    if (!user) return;
    // Get the account's own notes first, so a note with the same id isn't overwritten
    await syncWithCloud(true, true);
    if (syncedAccountRef.current !== user.id) return;
    const next = await addGuestNotes(user.id, { notes: notesRef.current, folders: foldersRef.current });
    notesRef.current = next.notes;
    foldersRef.current = next.folders;
    setFolders(next.folders);
    setNotes(next.notes);
    setGuestNotesCount(0);
    syncWithCloud(true, true);
  }, [user, syncWithCloud]);

  const toggleTheme = useCallback(() => {
    setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsSidebarOpen(prev => !prev);
  }, []);

  const allFolders = useMemo(() => {
    return [...SYSTEM_FOLDERS, ...folders];
  }, [folders]);

  const currentFolder = useMemo(() => {
    return allFolders.find(f => f.id === selectedFolderId) || SYSTEM_FOLDERS[0];
  }, [allFolders, selectedFolderId]);

  // Filter notes based on folder and search query
  const filteredNotes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return notes.filter(note => {
      // 1. If searching, search across all active notes (or trash if in trash folder)
      if (query) {
        if (selectedFolderId === 'trash') {
          if (!note.isTrash) return false;
        } else {
          if (note.isTrash) return false;
        }

        // Comprehensive full-text search: title, preview snippet, and full note body
        const matchesTitle = note.title.toLowerCase().includes(query);
        const matchesSnippet = note.plainTextPreview.toLowerCase().includes(query);
        // Strip HTML tags so entire note body text is searched
        const cleanBody = isSealedNote(note) ? '' : note.content.replace(/<[^>]*>/g, ' ').toLowerCase();
        const matchesBody = cleanBody.includes(query);

        return matchesTitle || matchesSnippet || matchesBody;
      }

      // 2. Folder filter when not searching
      if (selectedFolderId === 'trash') {
        if (!note.isTrash) return false;
      } else {
        if (note.isTrash) return false;
        const noteFolder = note.folderId || 'default';
        const kind = noteKind(note);
        const isChecklist = kind === 'checklist';

        if (selectedFolderId === 'default') {
          // Main Notes section contains EVERY note that is not a checklist or a whiteboard
          return kind === 'note';
        } else if (selectedFolderId === 'whiteboards') {
          return kind === 'whiteboard';
        } else if (selectedFolderId === 'checklists') {
          // Checklists section contains EVERY checklist
          if (!isChecklist) return false;
          return true;
        } else {
          // Custom folder (e.g. 'work', 'personal', etc.)
          if (noteFolder !== selectedFolderId) return false;
        }
      }

      return true;
    }).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notes, folders, selectedFolderId, searchQuery]);

  const pinnedNotes = useMemo(() => {
    if (selectedFolderId === 'trash') return [];
    return filteredNotes.filter(n => n.isPinned);
  }, [filteredNotes, selectedFolderId]);

  const unpinnedNotes = useMemo(() => {
    if (selectedFolderId === 'trash') return filteredNotes;
    return filteredNotes.filter(n => !n.isPinned);
  }, [filteredNotes, selectedFolderId]);

  // Active note instance (prioritizes temporary in-app shared preview if active)
  const activeNote = useMemo(() => {
    if (sharedPreviewNote && activeNoteId === sharedPreviewNote.id) {
      return sharedPreviewNote;
    }
    if (!activeNoteId) return null;
    const note = notes.find(n => n.id === activeNoteId) || null;
    const opened = note && unlockedNoteIds.has(note.id) ? openedRef.current.get(note.id) : undefined;
    return note && opened ? { ...note, ...opened.plain, title: opened.title } : note;
  }, [notes, activeNoteId, sharedPreviewNote, unlockedNoteIds, openedVersion]);

  // Only update active note if an active note is no longer in the list (e.g. moved or deleted)
  useEffect(() => {
    if (activeNoteId) {
      if (sharedPreviewNote && activeNoteId === sharedPreviewNote.id) {
        return;
      }
      const activeStillInList = filteredNotes.some(n => n.id === activeNoteId);
      if (!activeStillInList) {
        setActiveNoteId(null);
      }
    }
  }, [filteredNotes, activeNoteId, sharedPreviewNote]);

  // Create new note (kept as unsaved local draft until user makes first real edit or drawing)
  const createNote = useCallback((folderId?: string): Note => {
    triggerHaptic();
    if (folderId === 'whiteboards' || (!folderId && selectedFolderId === 'whiteboards')) {
      // Shown in their own section, but kept in a normal folder so older versions list them too
      const board: Note = {
        id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ...describeBoard('Whiteboard', []),
        drawingStrokes: EMPTY_BOARD,
        folderId: 'default',
        isChecklist: false,
        isDraft: true,
        isPinned: false,
        isTrash: false,
        createdAt: serverNow(),
        updatedAt: serverNow(),
      };
      setSelectedFolderIdState('whiteboards');
      setNotes(prev => [board, ...prev.filter(n => !n.isDraft)]);
      setActiveNoteIdState(board.id);
      setMobileView('editor');
      return board;
    }
    const isChecklistTarget =
      folderId === 'checklists' || (!folderId && selectedFolderId === 'checklists');
    const targetFolder =
      folderId ||
      (selectedFolderId === 'trash' || selectedFolderId === 'all' || selectedFolderId === 'pinned'
        ? (isChecklistTarget ? 'checklists' : 'default')
        : selectedFolderId);

    const newNote: Note = {
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      title: isChecklistTarget ? 'To-Do List' : 'New Note',
      content: isChecklistTarget
        ? '<h1>To-Do List</h1><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p></p></li></ul>'
        : '<h1>New Note</h1><p></p>',
      plainTextPreview: isChecklistTarget ? '0 tasks completed' : 'No additional text',
      folderId: targetFolder,
      isChecklist: isChecklistTarget ? true : false,
      isDraft: true,
      isPinned: false,
      isTrash: false,
      createdAt: serverNow(),
      updatedAt: serverNow(),
    };

    // Switch folder if needed (e.g. launching Quick Note from Checklists or Trash) so filteredNotes includes newNote
    if (
      targetFolder !== selectedFolderId &&
      (folderId !== undefined || selectedFolderId === 'trash' || isChecklistTarget !== (selectedFolderId === 'checklists'))
    ) {
      setSelectedFolderIdState(targetFolder);
    }

    setNotes(prev => [newNote, ...prev.filter(n => !n.isDraft)]);
    setActiveNoteIdState(newNote.id);
    setMobileView('editor');

    return newNote;
  }, [selectedFolderId, setMobileView]);

  // Changes a stored note. For a locked one, only code that has just encrypted it may touch its text.
  const applyUpdate = useCallback((id: string, requested: Partial<Note>, isSealing = false) => {
    setNotes(prev =>
      prev.map(note => {
        if (note.id === id) {
          let updates = requested;
          if (isSealedNote(note) && !isSealing) {
            updates = { ...requested };
            CONTENT_FIELDS.forEach((field) => delete updates[field]);
          }
          const hasContentChanged =
            (updates.content !== undefined && updates.content !== note.content) ||
            (updates.title !== undefined && updates.title !== note.title) ||
            (updates.plainTextPreview !== undefined && updates.plainTextPreview !== note.plainTextPreview) ||
            (updates.drawingStrokes !== undefined && updates.drawingStrokes !== note.drawingStrokes) ||
            (updates.isLocked !== undefined && updates.isLocked !== note.isLocked) ||
            (updates.passwordHash !== undefined && updates.passwordHash !== note.passwordHash) ||
            (updates.passwordHint !== undefined && updates.passwordHint !== note.passwordHint) ||
            (updates.isPinned !== undefined && updates.isPinned !== note.isPinned) ||
            (updates.isTrash !== undefined && updates.isTrash !== note.isTrash) ||
            (updates.folderId !== undefined && updates.folderId !== note.folderId);

          // Server-corrected clock, and always later than the version being edited
          const newUpdatedAt =
            updates.updatedAt ?? (hasContentChanged ? Math.max(serverNow(), note.updatedAt + 1) : note.updatedAt);

          // Content safety guard: If an update attempts to replace non-empty text with empty HTML / empty checklist,
          // preserve the previous content in previousContentBackup
          const stripHtml = (h?: string) => (h || '').replace(/<[^>]*>/g, '').trim();
          let previousContentBackup = note.previousContentBackup;
          if (
            note.content &&
            stripHtml(note.content).length > 5 &&
            updates.content !== undefined &&
            updates.content !== note.content &&
            stripHtml(updates.content).length === 0
          ) {
            previousContentBackup = note.content;
          }

          // Strict type isolation: if a note has rich content or drawing strokes, it is NEVER a checklist
          const willHaveRichContent = updates.content !== undefined ? hasRichNoteContent(updates.content) : hasRichNoteContent(note.content);
          const strokes = 'drawingStrokes' in updates ? updates.drawingStrokes : note.drawingStrokes;
          const hasDrawing = Boolean(strokes && strokes !== '[]' && strokes !== '{}');
          const finalIsChecklist = (willHaveRichContent || hasDrawing) ? false : (updates.isChecklist ?? note.isChecklist);
          const finalFolderId = (finalIsChecklist === false && (updates.folderId === 'checklists' || note.folderId === 'checklists'))
            ? 'default'
            : (updates.folderId ?? note.folderId);

          const candidate: Note = {
            ...note,
            ...updates,
            isChecklist: finalIsChecklist,
            folderId: finalFolderId,
            previousContentBackup: isSealing ? updates.previousContentBackup : previousContentBackup,
            updatedAt: newUpdatedAt,
          };

          // Promote draft to saved note once it has real user content (custom title, body/task text, media, drawings, pin, or lock)
          const stillUneditedDraft = Boolean(
            note.isDraft &&
            !candidate.isPinned &&
            !candidate.isLocked &&
            isUneditedDraftNote(candidate)
          );
          const updated: Note = {
            ...candidate,
            isDraft: stillUneditedDraft ? true : undefined,
          };

          if (user && hasContentChanged && !updated.isDraft) {
            if (cloudSaveTimers.current[id]) {
              clearTimeout(cloudSaveTimers.current[id]);
            }
            cloudSaveTimers.current[id] = setTimeout(async () => {
              try {
                setSyncStatus('syncing');
                const ok = await upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
                // A failed upload stays "error" and is retried by the next sync (local is newer)
                setSyncStatus(ok ? 'synced' : (typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error'));
              } catch (err) {
                console.warn('Failed cloud upsert:', err);
                setSyncStatus('error');
              } finally {
                delete cloudSaveTimers.current[id];
              }
            }, 300);
          }

          return updated;
        }
        return note;
      })
    );
  }, [user]);

  // Encrypts what's in an opened note and stores that. Edits made meanwhile are included in another round.
  const sealOpenedNote = useCallback(async (id: string, extra: Partial<Note> = {}) => {
    unsealedEditsRef.current.add(id);
    if (sealingRef.current.has(id)) return;
    sealingRef.current.add(id);
    try {
      while (unsealedEditsRef.current.delete(id)) {
        const opened = openedRef.current.get(id);
        if (!opened) return;
        const { plain, title } = opened;
        const sealed = await sealNote(title, plain, opened.lock);
        if (openedRef.current.get(id) !== opened) return; // Its lock was removed, or the account switched
        opened.sealed = sealed.drawingStrokes;
        applyUpdate(id, { ...sealed, ...extra, title }, true);
      }
    } finally {
      sealingRef.current.delete(id);
    }
  }, [applyUpdate]);

  // Update note
  const updateNote = useCallback((id: string, updates: Partial<Note>) => {
    const opened = openedRef.current.get(id);
    if (!opened) return applyUpdate(id, updates);
    const { title, content, plainTextPreview, drawingStrokes, isChecklist, ...rest } = updates;
    if (CONTENT_FIELDS.some((field) => field in updates)) {
      const plain = { ...opened.plain };
      if (content !== undefined) plain.content = content;
      if (plainTextPreview !== undefined) plain.plainTextPreview = plainTextPreview;
      if ('drawingStrokes' in updates) plain.drawingStrokes = drawingStrokes;
      if (isChecklist !== undefined) plain.isChecklist = isChecklist;
      const isChanged =
        (title !== undefined && title !== opened.title) ||
        (Object.keys(plain) as (keyof PlainNote)[]).some((field) => plain[field] !== opened.plain[field]);
      opened.plain = plain;
      opened.title = title ?? opened.title;
      if (isChanged) {
        setOpenedVersion((v) => v + 1);
        // With its own time given, it's the same version in a newer format: stored with the next edit
        if (rest.updatedAt === undefined) sealOpenedNote(id);
      }
      delete rest.updatedAt;
    }
    if (Object.keys(rest).length > 0) applyUpdate(id, rest);
  }, [applyUpdate, sealOpenedNote]);

  // An opened note changed on another device: show that, or close it if its password was changed there
  useEffect(() => {
    openedRef.current.forEach(async (opened, id) => {
      if (sealingRef.current.has(id)) return;
      const note = notes.find((n) => n.id === id);
      if (note && note.drawingStrokes === opened.sealed) return;
      const plain = note && isSealedNote(note) ? await openSealedNote(note, opened.lock.key) : null;
      if (openedRef.current.get(id) !== opened || sealingRef.current.has(id)) return;
      if (note && plain) {
        opened.plain = plain;
        opened.title = note.title;
        opened.sealed = note.drawingStrokes;
      } else {
        openedRef.current.delete(id);
        setUnlockedNoteIds((prev) => new Set([...prev].filter((x) => x !== id)));
      }
      setOpenedVersion((v) => v + 1);
    });
  }, [notes]);

  // Opens a specific note/checklist by ID, automatically switching library/folder so Checklists never search inside Notes
  const openNoteFromWidget = useCallback((targetId: string, triggerQuickAdd = false) => {
    if (!targetId) return;
    const targetNote = notesRef.current.find((n) => n.id === targetId);
    if (!targetNote) {
      pendingWidgetOpenNoteIdRef.current = targetId;
      return;
    }

    pendingWidgetOpenNoteIdRef.current = null;
    const isTargetChecklist = noteKind(targetNote) === 'checklist';
    const targetFolder = targetNote.isTrash
      ? 'trash'
      : isTargetChecklist
      ? 'checklists'
      : (targetNote.folderId && targetNote.folderId !== 'checklists' ? targetNote.folderId : 'default');

    setSearchQuery('');
    setSelectedFolderIdState(targetFolder);
    discardDrafts(targetId);
    setActiveNoteIdState(targetId);
    setMobileViewState('editor');

    // Also pull any widget task toggles/adds immediately onto the opened checklist
    applyPendingWidgetOps();

    if (triggerQuickAdd) {
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('editor:quick-add-checklist'));
      }, 300);
    }
  }, [discardDrafts, applyPendingWidgetOps]);

  // Complete a deferred widget open if cloud sync just delivered the requested note
  useEffect(() => {
    const pendingId = pendingWidgetOpenNoteIdRef.current;
    if (!pendingId) return;
    if (notes.some((n) => n.id === pendingId)) {
      openNoteFromWidget(pendingId);
    }
  }, [notes, openNoteFromWidget]);

  const processPendingWidgetLaunch = useCallback(async () => {
    const pending = await consumePendingWidgetLaunch();
    if (!pending) return;

    if (pending.action === 'new_note') {
      setSearchQuery('');
      createNote('default');
    } else if (pending.action === 'add_checklist_item') {
      if (pending.noteId) {
        openNoteFromWidget(pending.noteId, true);
      } else {
        setSearchQuery('');
        createNote('checklists');
      }
    } else if (pending.action === 'open_note' && pending.noteId) {
      openNoteFromWidget(pending.noteId);
    }
  }, [createNote, openNoteFromWidget]);

  // Listen to native Electron bridge actions and Android widget launch events
  useEffect(() => {
    const electronAPI = (window as unknown as { electronAPI?: { sendNewNote: (cb: () => void) => void } })?.electronAPI;
    if (electronAPI?.sendNewNote) {
      electronAPI.sendNewNote(() => {
        createNote();
      });
    }

    const handleWidgetNewNote = () => {
      setSearchQuery('');
      createNote('default');
    };
    const handleWidgetOpenNote = (e: any) => {
      const targetId = e.detail?.noteId;
      if (targetId) {
        openNoteFromWidget(targetId);
      }
    };
    const handleWidgetAddChecklistItem = (e: any) => {
      const targetId = e.detail?.noteId;
      if (targetId) {
        openNoteFromWidget(targetId, true);
      } else {
        setSearchQuery('');
        createNote('checklists');
      }
    };
    const handleWidgetLaunchEvent = () => {
      processPendingWidgetLaunch();
    };

    // Consume any cold-start widget launch intent stored by MainActivity before React mounted
    processPendingWidgetLaunchRef.current = processPendingWidgetLaunch;
    processPendingWidgetLaunch();

    window.addEventListener('action:new-note', handleWidgetNewNote);
    window.addEventListener('action:open-note', handleWidgetOpenNote);
    window.addEventListener('action:add-checklist-item', handleWidgetAddChecklistItem);
    window.addEventListener('action:widget-launch', handleWidgetLaunchEvent);
    return () => {
      window.removeEventListener('action:new-note', handleWidgetNewNote);
      window.removeEventListener('action:open-note', handleWidgetOpenNote);
      window.removeEventListener('action:add-checklist-item', handleWidgetAddChecklistItem);
      window.removeEventListener('action:widget-launch', handleWidgetLaunchEvent);
    };
  }, [createNote, openNoteFromWidget, processPendingWidgetLaunch]);

  const dismissImportedSharedToast = useCallback(() => {
    setImportedSharedToast(null);
  }, []);

  const toggleWidgetPinnedNote = useCallback((noteId: string) => {
    triggerHaptic();
    setWidgetPinnedNoteIdState((prev) => {
      const next = prev === noteId ? null : noteId;
      setWidgetPinnedNoteId(next);
      setTimeout(() => {
        syncNoteToAndroidWidget(notesRef.current, next || activeNoteId);
      }, 50);
      return next;
    });
  }, [activeNoteId]);

  // Decode and load shared note into in-app preview mode (WITHOUT auto-saving to private library)
  useEffect(() => {
    if (sharedPayloadProcessedRef.current) return;

    const setupPreview = (sharedData: { title?: string; content?: string; strokes?: string }) => {
      let plainSnippet = '';
      if (typeof document !== 'undefined') {
        try {
          // Parsed without running anything in it: the link can come from anyone
          const tmp = new DOMParser().parseFromString(sharedData.content || '', 'text/html').body;
          plainSnippet = (tmp.textContent || tmp.innerText || '').trim().substring(0, 150);
        } catch (_) {}
      }
      if (!plainSnippet && sharedData.strokes) {
        plainSnippet = '[Handwritten Drawing / Annotation]';
      }

      const previewNote: Note = {
        id: 'shared-preview-note',
        title: sharedData.title || 'Shared Note',
        content: sharedData.content || '<p></p>',
        drawingStrokes: sharedData.strokes || undefined,
        plainTextPreview: plainSnippet || 'Shared note preview',
        folderId: 'default',
        isChecklist: Boolean(
          sharedData.title === 'To-Do List' &&
          sharedData.content?.startsWith('<h1>To-Do List</h1><ul data-type="taskList">')
        ),
        isPinned: false,
        isTrash: false,
        createdAt: serverNow(),
        updatedAt: serverNow(),
      };

      // Set as preview only: DO NOT mutate private notes or write to storage
      setSharedPreviewNote(previewNote);
      setActiveNoteId('shared-preview-note');
      setMobileView('editor');
    };

    // 1. Check for short Supabase slug (e.g. /s/<slug> or ?s=<slug>)
    const slug = getShareSlugFromUrl();
    if (slug) {
      sharedPayloadProcessedRef.current = true;
      setSharedNoteLoading(true);
      setSharedNoteError(null);
      fetchSharedNoteFromSupabase(slug).then((sharedData) => {
        if (sharedData) {
          setupPreview(sharedData);
          setSharedNoteLoading(false);
        } else {
          setSharedNoteLoading(false);
          setSharedNoteError('This shared note could not be found. The link may have expired or is invalid.');
        }
      }).catch(() => {
        setSharedNoteLoading(false);
        setSharedNoteError('Failed to load the shared note. Please check your connection and try again.');
      });
      return;
    }

    // 2. Check for compressed or legacy payload in URL hash/query
    const payloadStr = getSharePayloadFromUrl();
    if (payloadStr) {
      sharedPayloadProcessedRef.current = true;
      const sharedData = parseSharedPayload(payloadStr);
      if (sharedData) {
        setupPreview(sharedData);
      }
    }
  }, [setActiveNoteId]);

  // Saves the previewed shared note into the user's permanent personal notes collection
  const saveSharedPreviewToNotes = useCallback(() => {
    if (!sharedPreviewNote) return;
    triggerHaptic();

    const permanentNote: Note = {
      ...sharedPreviewNote,
      id: `note-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: serverNow(),
      updatedAt: serverNow(),
    };

    setNotes((prev) => [permanentNote, ...prev]);
    setSharedPreviewNote(null);
    // The section it belongs to, or it would close again straight away
    if (noteKind(permanentNote) === 'whiteboard') setSelectedFolderIdState('whiteboards');
    setActiveNoteId(permanentNote.id);
    cleanShareUrl();
    setImportedSharedToast(`"${permanentNote.title}" saved to your notes`);
  }, [sharedPreviewNote, setActiveNoteId]);

  // Dismisses the shared note preview without touching the user's private library
  const dismissSharedPreview = useCallback(() => {
    triggerHaptic();
    setSharedPreviewNote(null);
    cleanShareUrl();
    setActiveNoteId(null);
    setMobileView('list');
  }, [setActiveNoteId]);

  const hasInitialWidgetSyncCompletedRef = useRef(!hasWidgets());

  // Keep Android Home Screen Widget in sync with the user's latest checklist / note
  useEffect(() => {
    if (!hasInitialWidgetSyncCompletedRef.current) return;
    const timer = setTimeout(() => {
      syncNoteToAndroidWidget(notes, activeNoteId);
    }, 350);
    return () => clearTimeout(timer);
  }, [notes, activeNoteId]);

  // Wire up the widget-op applier: cloud pull first (when signed in), then replay remaining widget edits
  applyWidgetOpsRef.current = async () => {
    if (!hasWidgets()) return;
    if (user && encryptionKeyRef.current) {
      try {
        await syncWithCloud(false, true);
      } catch (_) {}
    } else {
      // Signed in but the session / key is still being restored: wait (this re-runs once ready)
      // instead of applying widget edits to a possibly stale local copy.
      try {
        const { data } = await supabase.auth.getSession();
        if (data?.session) return;
      } catch (_) {}
    }
    await syncPendingWidgetToggles(notesRef.current, updateNote);
  };

  // Apply any checklist items toggled on the Android widget while app was backgrounded
  useEffect(() => {
    let mounted = true;
    const pullWidgetOps = async () => {
      await applyPendingWidgetOps();
      if (mounted && !hasInitialWidgetSyncCompletedRef.current) {
        hasInitialWidgetSyncCompletedRef.current = true;
        setTimeout(() => {
          syncNoteToAndroidWidget(notesRef.current, activeNoteIdRef.current);
        }, 100);
      }
    };

    pullWidgetOps();

    const handleFocusOrResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      applyPendingWidgetOps();
    };

    window.addEventListener('focus', handleFocusOrResume);
    window.addEventListener('visibilitychange', handleFocusOrResume);
    return () => {
      mounted = false;
      window.removeEventListener('focus', handleFocusOrResume);
      window.removeEventListener('visibilitychange', handleFocusOrResume);
    };
  }, [applyPendingWidgetOps, user, encryptionKey]);

  // Move note to Recycle Bin (or discard unedited draft immediately without cluttering Recycle Bin)
  const deleteNote = useCallback((id: string) => {
    const target = notesRef.current.find(n => n.id === id);
    if (!target) return;

    triggerHaptic();
    if (target.isDraft) {
      setNotes(prev => prev.filter(n => n.id !== id));
      if (activeNoteId === id) {
        setActiveNoteIdState(null);
        setMobileView('list');
      }
      return;
    }

    if (target.isTrash) {
      setPendingTrashDelete({ type: 'single', id: target.id, title: target.title });
      return;
    }

    const trashed: Note = {
      ...target,
      isTrash: true,
      isPinned: false,
      deletedAt: serverNow(),
      updatedAt: serverNow(),
    };
    setNotes(prev => prev.map(n => (n.id === id ? trashed : n)));
    if (user) {
      upsertNoteToCloud(trashed, user.id, encryptionKeyRef.current);
    }

    if (activeNoteId === id) {
      const isMobileViewport = !isDesktopWidth();
      if (isMobileViewport) {
        setActiveNoteIdState(null);
        setMobileView('list');
      } else {
        const remaining = filteredNotes.filter(n => n.id !== id);
        setActiveNoteId(remaining.length > 0 ? remaining[0].id : null);
        if (remaining.length === 0) {
          setMobileView('list');
        }
      }
    }
  }, [activeNoteId, filteredNotes, user, setActiveNoteId, setMobileView]);

  const permanentlyDeleteNote = useCallback((id: string) => {
    const target = notesRef.current.find(n => n.id === id);
    triggerHaptic();
    setPendingTrashDelete({ type: 'single', id, title: target?.title });
  }, []);

  const restoreNote = useCallback((id: string) => {
    triggerHaptic();
    setNotes(prev =>
      prev.map(n => {
        if (n.id === id) {
          const restored: Note = {
            ...n,
            isTrash: false,
            deletedAt: undefined,
            updatedAt: serverNow(),
          };
          if (user) {
            upsertNoteToCloud(restored, user.id, encryptionKeyRef.current);
          }
          return restored;
        }
        return n;
      })
    );
  }, [user]);

  const togglePinNote = useCallback((id: string) => {
    triggerHaptic();
    setNotes(prev =>
      prev.map(n => {
        if (n.id === id) {
          const updated: Note = { ...n, isPinned: !n.isPinned, updatedAt: serverNow() };
          if (user) {
            upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          }
          return updated;
        }
        return n;
      })
    );
  }, [user]);

  const moveNoteToFolder = useCallback((noteId: string, folderId: string) => {
    setNotes(prev =>
      prev.map(n => {
        if (n.id === noteId) {
          const isChecklist = noteKind(n) === 'checklist';
          // Strict type isolation: notes cannot be moved to checklists, checklists cannot be moved to notes
          if (!isChecklist && folderId === 'checklists') {
            return n;
          }
          if (isChecklist && folderId === 'default') {
            return n;
          }
          const updated: Note = {
            ...n,
            folderId,
            isChecklist: isChecklist && !isSealedNote(n),
            updatedAt: serverNow(),
          };
          if (user) {
            upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          }
          return updated;
        }
        return n;
      })
    );
  }, [user]);

  const createFolder = useCallback((name: string, options?: { select?: boolean }): string | null => {
    triggerHaptic();
    const trimmed = name.trim();
    if (!trimmed) return null;
    const newFolder: Folder = {
      id: `folder-${Date.now()}`,
      name: trimmed,
    };
    setFolders(prev => [...prev, newFolder]);
    if (options?.select !== false) {
      setSelectedFolderId(newFolder.id);
    }
    if (user) {
      upsertFolderToCloud(newFolder, user.id, encryptionKeyRef.current);
    }
    return newFolder.id;
  }, [user]);

  const renameFolder = useCallback((id: string, newName: string) => {
    triggerHaptic();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setFolders(prev =>
      prev.map(f => {
        if (f.id === id) {
          const updated = { ...f, name: trimmed };
          if (user) {
            upsertFolderToCloud(updated, user.id, encryptionKeyRef.current);
          }
          return updated;
        }
        return f;
      })
    );
  }, [user]);

  const deleteFolder = useCallback((id: string) => {
    triggerHaptic();
    setFolders(prev => prev.filter(f => f.id !== id));
    setNotes(prev =>
      prev.map(n => {
        if (n.folderId === id) {
          const updated = { ...n, folderId: 'default', updatedAt: serverNow() };
          if (user) upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          return updated;
        }
        return n;
      })
    );
    if (selectedFolderId === id) {
      setSelectedFolderId('default');
    }
    if (user) {
      deleteFolderFromCloud(id);
    }
  }, [selectedFolderId, user]);

  const deleteFolders = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    triggerHaptic();
    const idSet = new Set(ids);
    setFolders(prev => prev.filter(f => !idSet.has(f.id)));
    setNotes(prev =>
      prev.map(n => {
        if (n.folderId && idSet.has(n.folderId)) {
          const updated = { ...n, folderId: 'default', updatedAt: serverNow() };
          if (user) upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          return updated;
        }
        return n;
      })
    );
    if (selectedFolderId && idSet.has(selectedFolderId)) {
      setSelectedFolderId('default');
    }
    if (user) {
      ids.forEach(id => deleteFolderFromCloud(id));
    }
  }, [selectedFolderId, user]);

  // Export current note (preserves line breaks cleanly & includes drawings in PDF)
  const exportCurrentNote = useCallback(
    async (formatType: 'markdown' | 'txt' | 'html' | 'pdf', specificNote?: Note) => {
      const targetNote = specificNote || activeNote;
      if (!targetNote) return;
      if (isSealedNote(targetNote)) {
        setImportedSharedToast('Unlock this note to export it');
        return;
      }
      try {
        await exportSingleNote(targetNote, formatType);
      } catch (err) {
        console.error('Export failed:', err);
        setImportedSharedToast("Couldn't export this note");
      }
    },
    [activeNote]
  );

  // Bulk export selected notes as a ZIP archive
  const exportSelectedNotes = useCallback(
    async (formatType: 'txt' | 'markdown' | 'html' | 'pdf' = 'txt') => {
      if (selectedNoteIds.length === 0) return;
      const idSet = new Set(selectedNoteIds);
      const selected = notesRef.current.filter((n) => idSet.has(n.id));
      const readable = selected.filter((n) => !n.isLocked);
      const locked = selected.length - readable.length;
      try {
        if (readable.length > 0) await exportNotesAsZip(readable, formatType);
      } catch (err) {
        console.error('Export failed:', err);
        setImportedSharedToast("Couldn't export these notes");
        return;
      }
      if (locked > 0) {
        setImportedSharedToast(locked === 1 ? '1 locked note was left out' : `${locked} locked notes were left out`);
      }
      setIsSelectionMode(false);
      setSelectedNoteIds([]);
    },
    [selectedNoteIds]
  );

  const exportRef = useRef<Promise<ExportResult> | null>(null);
  // Everything except Recently Deleted, as one file (see noteBackup.ts)
  const createExport = useCallback(async (): Promise<ExportResult> => {
    // Include what was just typed into opened locked notes
    for (let i = 0; i < 60 && (sealingRef.current.size > 0 || unsealedEditsRef.current.size > 0); i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const all = notesRef.current.filter(
      (n) => !n.isTrash && !n.isPurged && !n.isDraft && !(n.id === WELCOME_NOTE_ID && isWelcomeContent(n.content))
    );
    const kept = all.filter((n) => !isUnencryptedLock(n));
    const result = { count: kept.length, leftOutLocked: all.length - kept.length, unreadable: unreadableRef.current.size };
    if (kept.length === 0) return { ...result, isSaved: false };
    const blob = await createBackupZip(kept, foldersRef.current.filter((f) => !f.isSystem));
    const day = new Date();
    const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    return { ...result, isSaved: await saveOrShareBlob(blob, `texo-all-notes-${date}.zip`) };
  }, []);

  // Tapped again after leaving Settings: wait for the one being made, both would write the same file
  const exportAllNotes = useCallback((): Promise<ExportResult> => {
    exportRef.current ??= createExport().finally(() => (exportRef.current = null));
    return exportRef.current;
  }, [createExport]);

  const restoreBackup = useCallback((backup: Backup): number => {
    const { notes: restored, folders: newFolders } = planRestore(backup, notesRef.current, foldersRef.current, serverNow());
    if (newFolders.length > 0) {
      foldersRef.current = [...foldersRef.current, ...newFolders];
      setFolders((prev) => [...prev, ...newFolders]);
    }
    if (restored.length > 0) {
      notesRef.current = [...restored, ...notesRef.current];
      setNotes((prev) => [...restored, ...prev]);
    }
    if (user && encryptionKeyRef.current) {
      batchUpsertFoldersToCloud(newFolders, user.id, encryptionKeyRef.current);
      batchUpsertNotesToCloud(restored, user.id, encryptionKeyRef.current);
    }
    const parts = [`${restored.length} ${restored.length === 1 ? 'note' : 'notes'} added`];
    const same = backup.notes.length - restored.length;
    if (same > 0) parts.push(`${same} already here`);
    if (backup.damaged > 0) parts.push(`${backup.damaged} couldn't be read`);
    setImportedSharedToast(parts.join(', '));
    return restored.length;
  }, [user]);

  // Import text / markdown / html / zip files into notes
  const importNotes = useCallback(
    async (allFiles: FileList | File[]): Promise<number> => {
      const files: File[] = [];
      let restoredCount = 0;
      let hasBackup = false;
      for (const file of Array.from(allFiles)) {
        const backup = /\.zip$/i.test(file.name) ? await readBackupZip(file) : null;
        if (backup) {
          hasBackup = true;
          restoredCount += restoreBackup(backup);
        } else files.push(file);
      }
      const parsed = await parseImportedFiles(files);
      if (parsed.length === 0) {
        if (!hasBackup) setImportedSharedToast('No notes found in that file');
        return restoredCount;
      }

      const targetFolder =
        selectedFolderId === 'trash' ||
        selectedFolderId === 'all' ||
        selectedFolderId === 'pinned'
          ? 'default'
          : selectedFolderId;

      const now = serverNow();
      const created: Note[] = parsed.map((item, idx) => ({
        id: `note-${now + idx}-${Math.random().toString(36).substring(2, 6)}`,
        title: item.title,
        content: item.content,
        plainTextPreview: item.plainTextPreview,
        folderId: targetFolder,
        isPinned: item.isPinned === true,
        isTrash: false,
        createdAt: item.createdAt ?? item.updatedAt ?? now + idx,
        updatedAt: item.updatedAt ?? item.createdAt ?? now + idx,
      }));

      setNotes((prev) => [...created, ...prev]);
      if (created.length > 0) {
        setActiveNoteId(created[0].id);
        setMobileView('editor');
      }

      if (user) {
        created.forEach((note) => {
          upsertNoteToCloud(note, user.id, encryptionKeyRef.current);
        });
      }

      return created.length + restoredCount;
    },
    [selectedFolderId, user, setActiveNoteId, restoreBackup]
  );

  // Locked notes (see lockedNote.ts)
  const setUnlocked = useCallback((noteId: string, isUnlocked: boolean) => {
    setUnlockedNoteIds((prev) => {
      const next = new Set(prev);
      if (isUnlocked) next.add(noteId);
      else next.delete(noteId);
      return next;
    });
  }, []);

  const closeOpenedNotes = useCallback((ids: string[]) => {
    ids.forEach((id) => {
      setUnlocked(id, false);
      // The editor may still hand over its last change (a whiteboard does while closing)
      const opened = openedRef.current.get(id);
      setTimeout(() => {
        setUnlockedNoteIds((prev) => {
          if (!prev.has(id) && openedRef.current.get(id) === opened && !sealingRef.current.has(id)) openedRef.current.delete(id);
          return prev;
        });
      }, 1500);
    });
  }, [setUnlocked]);
  closeOpenedRef.current = closeOpenedNotes;

  /** Encrypts a readable note, and removes every readable copy of it from this device. */
  const encryptNote = useCallback(async (noteId: string, password: string, extra: Partial<Note>) => {
    const lock = await createNoteLock(password);
    const note = notesRef.current.find((n) => n.id === noteId);
    if (!note || isSealedNote(note)) throw new Error("This note can't be locked right now. Try again.");
    // Never replace the text before knowing that the password opens it again
    const trial = await sealNote(note.title, pickPlain(note), lock);
    const check = await openWithPassword({ ...note, ...trial }, password);
    if (check?.plain.content !== note.content || check.plain.drawingStrokes !== note.drawingStrokes) {
      throw new Error("Encrypting didn't work, so the note wasn't locked.");
    }
    const latest = notesRef.current.find((n) => n.id === noteId) ?? note;
    openedRef.current.set(noteId, { plain: pickPlain(latest), title: latest.title, lock });
    try {
      await sealOpenedNote(noteId, extra);
    } catch (err) {
      openedRef.current.delete(noteId); // Still readable, so keep saving it as before
      throw err;
    }
    forgetBaseText(noteId);
    forgetVersions(noteId).catch(() => {});
    saveNoteKey(noteId, lock.key);
  }, [sealOpenedNote]);

  const isEarlierPassword = async (note: Note, password: string) =>
    note.passwordHash === (await hashNotePassword(password, note.id)) || note.passwordHash === (await hashNotePassword(password));

  const unlockNote = useCallback(async (noteId: string, password: string): Promise<boolean> => {
    const note = notesRef.current.find((n) => n.id === noteId);
    if (!note) return false;
    if (isSealedNote(note)) {
      const result = await openWithPassword(note, password);
      if (!result) return false;
      openedRef.current.set(noteId, { ...result, title: note.title, sealed: note.drawingStrokes });
      saveNoteKey(noteId, result.lock.key);
    } else {
      // Locked before notes were encrypted: do that now
      if (!note.passwordHash || !(await isEarlierPassword(note, password))) return false;
      await encryptNote(noteId, password, {});
    }
    setUnlocked(noteId, true);
    triggerHaptic();
    return true;
  }, [encryptNote, setUnlocked]);

  const unlockNoteWithBiometrics = useCallback(async (noteId: string): Promise<boolean> => {
    const note = notesRef.current.find((n) => n.id === noteId);
    if (!note || !isSealedNote(note)) return false;
    const key = await readNoteKey(noteId, `Unlock "${note.title || 'Note'}"`);
    if (!key) return false;
    const plain = await openSealedNote(note, key);
    const lock = lockWithKey(note, key);
    if (!plain || !lock) {
      await forgetNoteKey(noteId); // From an earlier password
      return false;
    }
    openedRef.current.set(noteId, { plain, title: note.title, lock, sealed: note.drawingStrokes });
    setUnlocked(noteId, true);
    triggerHaptic();
    return true;
  }, [setUnlocked]);

  const lockNoteWithPassword = useCallback(
    async (noteId: string, password: string, hint?: string): Promise<void> => {
      await encryptNote(noteId, password, { passwordHint: hint?.trim() || undefined });
      closeOpenedNotes([noteId]);
      triggerHaptic();
    },
    [encryptNote, closeOpenedNotes]
  );

  const removeNotePassword = useCallback(
    async (noteId: string, password: string): Promise<boolean> => {
      const note = notesRef.current.find((n) => n.id === noteId);
      if (!note) return false;
      let plain: Partial<Note> = {};
      if (isSealedNote(note)) {
        const result = await openWithPassword(note, password);
        if (!result) return false;
        const opened = openedRef.current.get(noteId); // Has edits that may not be stored yet
        plain = { ...(opened?.plain ?? result.plain), title: opened?.title ?? note.title };
        openedRef.current.delete(noteId);
        if (plain.isChecklist) plain.folderId = 'checklists';
        forgetVersions(noteId).catch(() => {});
        forgetNoteKey(noteId);
      } else if (!note.passwordHash || !(await isEarlierPassword(note, password))) {
        return false;
      }
      applyUpdate(noteId, { ...plain, isLocked: false, passwordHash: undefined, passwordHint: undefined }, true);
      setUnlocked(noteId, false);
      triggerHaptic();
      return true;
    },
    [applyUpdate, setUnlocked]
  );

  const relockNote = useCallback((noteId: string): void => {
    closeOpenedNotes([noteId]);
    triggerHaptic();
  }, [closeOpenedNotes]);

  // Version history
  const getNoteVersions = useCallback(async (noteId: string): Promise<NoteVersion[]> => {
    const versions = await getVersions(noteId);
    const opened = openedRef.current.get(noteId);
    const readable = await Promise.all(
      versions.map(async (v) => {
        if (!isSealedNote(v)) return v;
        const plain = opened && (await openSealedNote(v, opened.lock.key));
        return plain ? { ...v, ...plain } : null;
      })
    );
    return readable.filter((v): v is NoteVersion => v !== null);
  }, []);

  const restoreNoteVersion = useCallback((version: NoteVersion) => {
    const note = notesRef.current.find((n) => n.id === version.noteId);
    if (!note) return;
    const { title, content, plainTextPreview, drawingStrokes, isChecklist } = version;
    // What's there now becomes a version too, so restoring can be undone
    recordChange(notesOwner, note, { ...note, title, content: `${content} `, drawingStrokes: isSealedNote(note) ? note.drawingStrokes : drawingStrokes }, true);
    updateNote(version.noteId, { title, content, plainTextPreview, drawingStrokes, isChecklist });
    triggerHaptic();
  }, [notesOwner, updateNote]);

  // Auto-exit selection mode if active folder changes
  useEffect(() => {
    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, [selectedFolderId]);

  // Multi-selection actions
  const enterSelectionMode = useCallback((initialNoteId?: string) => {
    triggerHaptic();
    setIsSelectionMode(true);
    setSelectedNoteIds(initialNoteId ? [initialNoteId] : []);
  }, []);

  const exitSelectionMode = useCallback(() => {
    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, []);

  const toggleSelectNote = useCallback((noteId: string) => {
    setSelectedNoteIds(prev =>
      prev.includes(noteId) ? prev.filter(id => id !== noteId) : [...prev, noteId]
    );
  }, []);

  const selectAllNotes = useCallback(() => {
    setSelectedNoteIds(filteredNotes.map(n => n.id));
  }, [filteredNotes]);

  const deselectAllNotes = useCallback(() => {
    setSelectedNoteIds([]);
  }, []);

  const deleteSelectedNotes = useCallback(() => {
    if (selectedNoteIds.length === 0) return;
    const idsToDelete = new Set(selectedNoteIds);
    const targetNotes = notesRef.current.filter(n => idsToDelete.has(n.id));
    const hasTrashedNotes = targetNotes.some(n => n.isTrash);

    // Require explicit "Are you sure?" confirmation if permanently deleting from Recycle Bin
    if (hasTrashedNotes) {
      setPendingTrashDelete({
        type: 'bulk',
        ids: targetNotes.filter(n => n.isTrash).map(n => n.id),
      });
      return;
    }

    triggerHaptic();
    const deletedAt = serverNow();
    setNotes(prev =>
      prev.map(note => {
        if (idsToDelete.has(note.id)) {
          const trashed: Note = { ...note, isTrash: true, isPinned: false, deletedAt, updatedAt: serverNow() };
          if (user) upsertNoteToCloud(trashed, user.id, encryptionKeyRef.current);
          return trashed;
        }
        return note;
      })
    );

    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, [selectedNoteIds, user]);

  const confirmPendingTrashDelete = useCallback(() => {
    if (!pendingTrashDelete) return;
    triggerHaptic();

    const idsToRemove = new Set(
      pendingTrashDelete.type === 'single' ? [pendingTrashDelete.id] : pendingTrashDelete.ids
    );

    const removed = notesRef.current.filter(n => idsToRemove.has(n.id));
    setNotes(prev => prev.filter(n => !idsToRemove.has(n.id)));
    if (user) {
      // Leave a tombstone in the cloud so other devices delete it too instead of re-uploading it
      removed.forEach(n => purgeNoteInCloud(n.id, user.id, encryptionKeyRef.current, n.createdAt));
    }

    if (activeNoteId && idsToRemove.has(activeNoteId)) {
      const isMobileViewport = !isDesktopWidth();
      if (isMobileViewport) {
        setActiveNoteIdState(null);
        setMobileView('list');
      } else {
        const remaining = filteredNotes.filter(n => !idsToRemove.has(n.id));
        setActiveNoteIdState(remaining.length > 0 ? remaining[0].id : null);
        if (remaining.length === 0) {
          setMobileView('list');
        }
      }
    }

    if (pendingTrashDelete.type === 'bulk') {
      setIsSelectionMode(false);
      setSelectedNoteIds([]);
    }

    setPendingTrashDelete(null);
  }, [pendingTrashDelete, user, activeNoteId, filteredNotes]);

  const cancelPendingTrashDelete = useCallback(() => {
    setPendingTrashDelete(null);
  }, []);

  const restoreSelectedNotes = useCallback(() => {
    if (selectedNoteIds.length === 0) return;
    triggerHaptic();
    const idsToRestore = new Set(selectedNoteIds);

    setNotes(prev =>
      prev.map(note => {
        if (idsToRestore.has(note.id)) {
          const restored: Note = {
            ...note,
            isTrash: false,
            deletedAt: undefined,
            updatedAt: serverNow(),
          };
          if (user) upsertNoteToCloud(restored, user.id, encryptionKeyRef.current);
          return restored;
        }
        return note;
      })
    );

    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, [selectedNoteIds, user]);

  const togglePinSelectedNotes = useCallback(() => {
    if (selectedNoteIds.length === 0) return;
    triggerHaptic();
    const idsToToggle = new Set(selectedNoteIds);
    const selectedNotes = notes.filter(n => idsToToggle.has(n.id));
    const allPinned = selectedNotes.every(n => n.isPinned);
    const targetPinned = !allPinned;

    setNotes(prev =>
      prev.map(note => {
        if (idsToToggle.has(note.id)) {
          const updated: Note = { ...note, isPinned: targetPinned, updatedAt: serverNow() };
          if (user) upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          return updated;
        }
        return note;
      })
    );

    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, [selectedNoteIds, notes, user]);

  const moveSelectedNotesToFolder = useCallback((folderId: string) => {
    if (selectedNoteIds.length === 0) return;
    triggerHaptic();
    const idsToMove = new Set(selectedNoteIds);

    setNotes(prev =>
      prev.map(note => {
        if (idsToMove.has(note.id)) {
          const isChecklist = noteKind(note) === 'checklist';
          // Strict type isolation: notes cannot be moved to checklists, checklists cannot be moved to notes
          if (!isChecklist && folderId === 'checklists') {
            return note;
          }
          if (isChecklist && folderId === 'default') {
            return note;
          }
          const updated: Note = {
            ...note,
            folderId,
            isChecklist: isChecklist && !isSealedNote(note),
            updatedAt: serverNow(),
          };
          if (user) upsertNoteToCloud(updated, user.id, encryptionKeyRef.current);
          return updated;
        }
        return note;
      })
    );

    setIsSelectionMode(false);
    setSelectedNoteIds([]);
  }, [selectedNoteIds, user]);

  return (
    <NotesContext.Provider
      value={{
        notes,
        folders,
        activeNoteId,
        activeNote,
        selectedFolderId,
        searchQuery,
        viewMode,
        isSidebarOpen,
        mobileView,
        theme,
        filteredNotes,
        pinnedNotes,
        unpinnedNotes,
        currentFolder,
        isSelectionMode,
        selectedNoteIds,
        enterSelectionMode,
        exitSelectionMode,
        toggleSelectNote,
        selectAllNotes,
        deselectAllNotes,
        deleteSelectedNotes,
        togglePinSelectedNotes,
        moveSelectedNotesToFolder,
        restoreSelectedNotes,
        exportSelectedNotes,
        pendingTrashDelete,
        confirmPendingTrashDelete,
        cancelPendingTrashDelete,
        setActiveNoteId: (id) => {
          setActiveNoteId(id);
          if (id) setMobileView('editor');
        },
        setSelectedFolderId,
        setSearchQuery,
        setViewMode,
        setMobileView,
        toggleSidebar,
        toggleTheme,
        createNote,
        updateNote,
        deleteNote,
        restoreNote,
        permanentlyDeleteNote,
        togglePinNote,
        moveNoteToFolder,
        createFolder,
        renameFolder,
        deleteFolder,
        deleteFolders,
        exportCurrentNote,
        importNotes,
        exportAllNotes,
        unlockedNoteIds,
        unlockNote,
        unlockNoteWithBiometrics,
        lockNoteWithPassword,
        removeNotePassword,
        relockNote,
        getNoteVersions,
        restoreNoteVersion,
        widgetPinnedNoteId,
        toggleWidgetPinnedNote,
        importedSharedToast,
        dismissImportedSharedToast,
        sharedPreviewNote,
        saveSharedPreviewToNotes,
        dismissSharedPreview,
        sharedNoteLoading,
        sharedNoteError,
        syncWithCloud,
        syncBeforeSignOut,
        removeAccountNotes,
        detachAccountNotes,
        guestNotesCount: user ? guestNotesCount : 0,
        answerGuestNotes,
        unreadableCount: user ? unreadableCount : 0,
        storageOk,
        unreadableFolderCount: user ? folders.filter((f) => f.name === LOCKED_FOLDER).length : 0,
        openWithEarlierPassword,
      }}
    >
      {children}
    </NotesContext.Provider>
  );
};

export const useNotes = () => {
  const context = useContext(NotesContext);
  if (!context) {
    throw new Error('useNotes must be used within a NotesProvider');
  }
  return context;
};
