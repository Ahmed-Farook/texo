import React, { useState, useRef, useEffect } from 'react';
import {
  PanelLeft,
  LayoutGrid,
  List as ListIcon,
  SquarePen,
  Sun,
  Moon,
  Download,
  Upload,
  ChevronLeft,
  Settings,
  Cloud,
  Folder,
  ChevronDown,
  Lock,
  LockKeyholeOpen,
  KeyRound,
  Share2,
  ListTodo,
  BookmarkPlus,
} from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import { useAuth } from '../../store/AuthContext';
import { triggerHaptic } from '../../utils/haptics';
import { TexoMark } from '../common/TexoMark';
import { NoteMenu } from './NoteMenu';
import { LockNoteModal } from '../common/LockNoteModal';
import { ShareNoteModal } from '../Share/ShareNoteModal';

interface TopNavbarProps {
  onToggleChecklist?: () => void;
  onFormatClick?: () => void;
  onOpenSettings?: () => void;
  hasUpdate?: boolean;
  isNoteMenuOpen: boolean;
  onNoteMenuOpenChange: (open: boolean) => void;
}

export const TopNavbar: React.FC<TopNavbarProps> = ({
  onOpenSettings,
  hasUpdate,
  isNoteMenuOpen,
  onNoteMenuOpenChange,
}) => {
  const {
    toggleSidebar,
    isSidebarOpen,
    viewMode,
    setViewMode,
    activeNote,
    createNote,
    deleteNote,
    theme,
    toggleTheme,
    exportCurrentNote,
    importNotes,
    mobileView,
    setMobileView,
    setActiveNoteId,
    currentFolder,
    selectedFolderId,
    setIsFolderPickerOpen,
    unlockedNoteIds,
    lockNoteWithPassword,
    unlockNote,
    unlockNoteWithBiometrics,
    removeNotePassword,
    relockNote,
    sharedPreviewNote,
    saveSharedPreviewToNotes,
    dismissSharedPreview,
    syncWithCloud,
  } = useNotes();
  const isSharedPreview = Boolean(sharedPreviewNote && activeNote?.id === sharedPreviewNote.id);
  const { user, openAuthModal, syncStatus } = useAuth();

  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showLockMenu, setShowLockMenu] = useState(false);
  const [isLockModalOpen, setIsLockModalOpen] = useState(false);
  const [lockModalMode, setLockModalMode] = useState<'lock' | 'unlock' | 'remove'>('lock');
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);

  const [isMacApp, setIsMacApp] = useState(() => {
    if (typeof window === 'undefined') return false;
    return (
      Boolean(window.electronAPI?.isMac) ||
      (navigator.userAgent.includes('Electron') && /Mac/i.test(navigator.userAgent))
    );
  });
  const exportRef = useRef<HTMLDivElement>(null);
  const lockMenuRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (window.electronAPI?.isMac) {
      setIsMacApp(true);
    }
  }, []);

  // Close export dropdown and lock menu when clicking or tapping outside
  useEffect(() => {
    if (!showExportMenu && !showLockMenu) return;

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
      if (lockMenuRef.current && !lockMenuRef.current.contains(e.target as Node)) {
        setShowLockMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showExportMenu, showLockMenu]);

  const noteToExport = activeNote;
  // Inside a note on a phone, every action lives in the NoteMenu instead of a row of icons
  const inMobileNote = mobileView === 'editor';
  const hideInMobileNote = inMobileNote ? 'max-md:hidden' : '';

  const openLockModal = (mode: 'lock' | 'unlock' | 'remove') => {
    setLockModalMode(mode);
    setIsLockModalOpen(true);
  };

  const handleLockClick = () => {
    if (!activeNote) return;
    triggerHaptic();
    if (!activeNote.isLocked) openLockModal('lock');
    else if (unlockedNoteIds.has(activeNote.id)) setShowLockMenu((prev) => !prev);
    else openLockModal('unlock');
  };

  return (
    <header className="min-h-[48px] h-[calc(48px+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] border-b border-apple-border dark:border-apple-borderDark bg-[#F2ECE0]/95 dark:bg-[#151E28]/95 backdrop-blur-md flex items-center justify-between px-3 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] shrink-0 select-none transition-colors [app-region:drag] relative z-40">
      {/* Left controls: Traffic light clearance on Mac + navigation */}
      <div className="flex items-center gap-1.5 [app-region:no-drag]">
        {/* Dedicated clearance spacer strictly for macOS window traffic lights */}
        {isMacApp && (
          <div className="w-[62px] h-12 shrink-0 [app-region:drag]" aria-hidden="true" />
        )}

        {/* Mobile Back Button (when inside editor on phone) */}
        {mobileView === 'editor' && (
          <button
            onClick={() => {
              if (isSharedPreview) {
                dismissSharedPreview();
              } else {
                setMobileView('list');
                setActiveNoteId(null);
              }
            }}
            className="md:hidden flex items-center space-x-1 text-apple-yellow hover:text-apple-yellowHover dark:text-[#7EAAD0] dark:hover:text-[#9DC3E6] text-xs font-semibold py-1 pr-1.5 pl-0.5 rounded active:opacity-70 transition-opacity"
          >
            <ChevronLeft size={18} />
            <span>Notes</span>
          </button>
        )}

        {/* Mobile Folder Selector Pill (when in list view on phone) */}
        {mobileView === 'list' && (
          <button
            onClick={() => {
              setIsFolderPickerOpen(true);
            }}
            className="md:hidden flex items-center space-x-1.5 text-xs font-semibold text-[#1C2B36] dark:text-[#E8EEF3] bg-[#E5DCCB]/80 dark:bg-[#1C2733] hover:bg-[#E5DCCB] dark:hover:bg-[#223344] px-2.5 py-1 rounded-full transition-all active:scale-95 border border-[#DFD3C0] dark:border-[#263747] shadow-xs"
          >
            <Folder size={13} className="text-[#395060] dark:text-[#7EAAD0]" />
            <span className="truncate max-w-[130px]">{currentFolder?.name || 'Notes'}</span>
            <ChevronDown size={12} className="text-[#8A9BA8] dark:text-[#6E8092]" />
          </button>
        )}

        {/* Desktop Sidebar Toggle */}
        <button
          onClick={toggleSidebar}
          title={isSidebarOpen ? 'Hide Folders' : 'Show Folders'}
          className={`hidden md:flex p-1.5 rounded-md hover:bg-[#E5DCCB] dark:hover:bg-[#1C2733] text-[#5A6D7E] dark:text-[#8AA0B4] transition-colors ${
            isSidebarOpen ? 'bg-[#E5DCCB]/80 dark:bg-[#1E2D3B] text-[#213A50] dark:text-[#E8EEF3]' : ''
          }`}
        >
          <PanelLeft size={18} />
        </button>

        <div className="hidden md:block h-4 w-px bg-[#DFD3C0] dark:bg-[#223344] mx-1" />

        {/* View Mode Toggle (Desktop only) */}
        <div className="hidden md:flex bg-[#E5DCCB] dark:bg-[#1A2530] border border-[#DFD3C0] dark:border-[#223344] rounded-md p-0.5">
          <button
            onClick={() => setViewMode('list')}
            title="List View"
            className={`p-1 rounded text-xs transition-colors ${
              viewMode === 'list'
                ? 'bg-[#FAF6EF] dark:bg-[#25394C] text-[#213A50] dark:text-[#E8EEF3] shadow-xs'
                : 'text-[#6E7E8E] dark:text-[#7A8F9F] hover:text-[#213A50] dark:hover:text-white'
            }`}
          >
            <ListIcon size={15} />
          </button>
          <button
            onClick={() => setViewMode('gallery')}
            title="Gallery View"
            className={`p-1 rounded text-xs transition-colors ${
              viewMode === 'gallery'
                ? 'bg-[#FAF6EF] dark:bg-[#25394C] text-[#213A50] dark:text-[#E8EEF3] shadow-xs'
                : 'text-[#6E7E8E] dark:text-[#7A8F9F] hover:text-[#213A50] dark:hover:text-white'
            }`}
          >
            <LayoutGrid size={15} />
          </button>
        </div>
      </div>

      {/* Center Brand Logo & Name (Desktop & Web only - untouched on mobile) */}
      <div className="hidden md:flex absolute left-1/2 -translate-x-1/2 items-center space-x-2 select-none [app-region:drag] pointer-events-none">
        <TexoMark size={20} />
        <span className="font-bold text-sm tracking-tight text-[#1C2B36] dark:text-[#E8EEF3]">
          texō
        </span>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-1 sm:gap-1.5 [app-region:no-drag]">
        {/* Hidden file input for importing .txt, .md, .html, or .zip archives */}
        <input
          ref={importInputRef}
          type="file"
          multiple
          accept=".txt,.md,.markdown,.html,.htm,.zip,text/plain,text/markdown,application/zip"
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files;
            if (files && files.length > 0) {
              await importNotes(files);
            }
            e.target.value = '';
          }}
        />

        {/* Import button */}
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          title="Import Notes (.txt, .md, .zip)"
          className={`${hideInMobileNote} p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors active:scale-95`}
        >
          <Upload size={17} />
        </button>

        {/* Export dropdown */}
        <div className={`relative ${hideInMobileNote}`} ref={exportRef}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowExportMenu((prev) => !prev);
            }}
            disabled={!noteToExport}
            title={noteToExport ? 'Export note' : 'Select a note to export'}
            className="p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 disabled:opacity-30 disabled:pointer-events-none transition-colors active:scale-95"
          >
            <Download size={17} />
          </button>

          {showExportMenu && noteToExport && (
            <div className="absolute right-0 top-full mt-1.5 w-48 bg-[#FAF6EF] dark:bg-[#1C2733] rounded-xl shadow-2xl border border-apple-border dark:border-apple-borderDark py-1.5 z-50 text-xs backdrop-blur-md animate-in fade-in zoom-in-95 duration-100">
              <div className="px-3 py-1 font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px]">
                Export Note As
              </div>
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic();
                  setShowExportMenu(false);
                  await exportCurrentNote('pdf', noteToExport);
                }}
                className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 font-medium transition-colors"
              >
                PDF Document (.pdf)
              </button>
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic();
                  setShowExportMenu(false);
                  await exportCurrentNote('markdown', noteToExport);
                }}
                className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
              >
                Markdown (.md)
              </button>
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic();
                  setShowExportMenu(false);
                  await exportCurrentNote('txt', noteToExport);
                }}
                className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
              >
                Plain Text (.txt)
              </button>
              <button
                type="button"
                onClick={async () => {
                  triggerHaptic();
                  setShowExportMenu(false);
                  await exportCurrentNote('html', noteToExport);
                }}
                className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
              >
                HTML (.html)
              </button>
            </div>
          )}
        </div>

        {/* Shared Preview Save Button */}
        {isSharedPreview && (
          <button
            type="button"
            onClick={saveSharedPreviewToNotes}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-apple-yellow hover:bg-apple-yellowHover text-white font-semibold text-xs shadow-xs active:scale-95 transition-all cursor-pointer"
            title="Save this shared note to your notes"
          >
            <BookmarkPlus size={15} />
            <span className="hidden sm:inline">Save</span>
          </button>
        )}

        {/* Share Note Public Link */}
        {activeNote && !activeNote.isTrash && !isSharedPreview && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setIsShareModalOpen(true);
            }}
            title="Share read-only public web link"
            className={`${hideInMobileNote} p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors active:scale-95`}
          >
            <Share2 size={17} />
          </button>
        )}

        {/* Lock Note with Password */}
        {activeNote && !activeNote.isTrash && !isSharedPreview && (
          <div className={`relative ${hideInMobileNote}`} ref={lockMenuRef}>
            <button
              type="button"
              onClick={handleLockClick}
              title={
                !activeNote.isLocked
                  ? 'Lock note with password'
                  : unlockedNoteIds.has(activeNote.id)
                  ? 'Note is unlocked (Click to lock or manage password)'
                  : 'Note is locked (Click to unlock)'
              }
              className={`p-1.5 rounded-md transition-colors active:scale-95 ${
                activeNote.isLocked
                  ? 'text-apple-yellow dark:text-[#7EAAD0] bg-apple-yellow/10 dark:bg-[#2C4A68]/30'
                  : 'hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300'
              }`}
            >
              {activeNote.isLocked ? (
                unlockedNoteIds.has(activeNote.id) ? (
                  <LockKeyholeOpen size={17} />
                ) : (
                  <Lock size={17} />
                )
              ) : (
                <Lock size={17} />
              )}
            </button>

            {showLockMenu && activeNote.isLocked && unlockedNoteIds.has(activeNote.id) && (
              <div className="absolute right-0 top-full mt-1.5 w-44 bg-[#FAF6EF] dark:bg-[#1C2733] rounded-xl shadow-2xl border border-apple-border dark:border-apple-borderDark py-1.5 z-50 text-xs backdrop-blur-md animate-in fade-in zoom-in-95 duration-100">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowLockMenu(false);
                    relockNote(activeNote.id);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 font-medium transition-colors flex items-center space-x-2"
                >
                  <Lock size={14} />
                  <span>Lock Note Now</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowLockMenu(false);
                    setLockModalMode('remove');
                    setIsLockModalOpen(true);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-red-600 dark:text-red-400 font-medium transition-colors flex items-center space-x-2"
                >
                  <KeyRound size={14} />
                  <span>Remove Lock</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Cloud Sync & Account Button */}
        <button
          onClick={() => {
            triggerHaptic();
            if (user) {
              syncWithCloud(true, true);
            }
            openAuthModal();
          }}
          title={
            user
              ? `Cloud Sync & Account (${user.email}) • Status: ${syncStatus}`
              : 'Sign in to Sync with Cloud'
          }
          className={`${hideInMobileNote} flex items-center space-x-1 p-1.5 rounded-md transition-colors active:scale-95 ${
            user
              ? syncStatus === 'error'
                ? 'text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30'
                : syncStatus === 'syncing'
                ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
              : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-800'
          }`}
        >
          <Cloud size={17} />
          {user && (
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                syncStatus === 'syncing'
                  ? 'bg-amber-400 animate-ping'
                  : syncStatus === 'error'
                  ? 'bg-red-500'
                  : 'bg-emerald-500'
              }`}
            />
          )}
        </button>

        {/* Dark/Light toggle */}
        <button
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className={`${hideInMobileNote} p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors active:scale-95`}
        >
          {theme === 'dark' ? <Sun size={17} className="text-yellow-400" /> : <Moon size={17} />}
        </button>

        {/* Settings (updates, widgets, account) */}
        <button
          type="button"
          onClick={() => {
            triggerHaptic();
            onOpenSettings?.();
          }}
          title={hasUpdate ? 'Settings (update available)' : 'Settings'}
          aria-label={hasUpdate ? 'Settings, update available' : 'Settings'}
          className={`relative p-1.5 rounded-md hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 transition-colors active:scale-95 ${
            hideInMobileNote
          }`}
        >
          <Settings size={17} />
          {hasUpdate && (
            <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-[#F2ECE0] dark:ring-[#151E28]" />
          )}
        </button>

        <div className="hidden md:block h-4 w-px bg-neutral-300 dark:bg-neutral-700 mx-0.5" />

        {inMobileNote && activeNote && (
          <NoteMenu
            note={activeNote}
            isOpen={isNoteMenuOpen}
            onOpenChange={onNoteMenuOpenChange}
            isSharedPreview={isSharedPreview}
            isUnlocked={unlockedNoteIds.has(activeNote.id)}
            isDark={theme === 'dark'}
            syncLabel={
              !user
                ? 'Sign in to sync'
                : syncStatus === 'syncing'
                ? 'Syncing...'
                : syncStatus === 'synced'
                ? 'Synced'
                : syncStatus === 'offline'
                ? 'Offline'
                : 'Sync problem'
            }
            hasSyncProblem={Boolean(user) && syncStatus === 'error'}
            onShare={() => setIsShareModalOpen(true)}
            onExport={(format) => exportCurrentNote(format, activeNote)}
            onLock={() => openLockModal(activeNote.isLocked ? 'unlock' : 'lock')}
            onRelock={() => relockNote(activeNote.id)}
            onRemoveLock={() => openLockModal('remove')}
            onSync={() => {
              if (user) syncWithCloud(true, true);
              openAuthModal();
            }}
            onToggleTheme={toggleTheme}
            onDelete={() => {
              deleteNote(activeNote.id);
              setActiveNoteId(null);
              setMobileView('list');
            }}
          />
        )}

        {/* Desktop New Note Button (greyed out when in Recently Deleted) */}
        <button
          onClick={() => {
            if (selectedFolderId !== 'trash') {
              createNote();
            }
          }}
          disabled={selectedFolderId === 'trash'}
          title={
            selectedFolderId === 'trash'
              ? 'Cannot create new notes in Recently Deleted'
              : 'Create New Note (Cmd/Ctrl + N)'
          }
          className={`hidden md:flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md font-medium text-xs transition-all ${
            selectedFolderId === 'trash'
              ? 'bg-[#E5DCCB]/60 dark:bg-[#1C2733]/60 text-[#8A9BA8] dark:text-[#6E8092] cursor-not-allowed border border-[#DFD3C0]/40 dark:border-[#263747]'
              : 'bg-apple-yellow dark:bg-[#2C4A68] hover:bg-apple-yellowHover dark:hover:bg-[#35587C] active:scale-95 text-white shadow-sm cursor-pointer'
          }`}
        >
          <SquarePen size={15} />
          <span>New Note</span>
        </button>
      </div>

      {/* Lock / Unlock / Remove Password Modal */}
      <LockNoteModal
        isOpen={isLockModalOpen}
        onClose={() => setIsLockModalOpen(false)}
        note={activeNote}
        mode={lockModalMode}
        onLockWithPassword={async (pwd, hint) => {
          if (!activeNote) return;
          await lockNoteWithPassword(activeNote.id, pwd, hint);
        }}
        onUnlockWithPassword={async (pwd) => {
          if (!activeNote) return false;
          return await unlockNote(activeNote.id, pwd);
        }}
        onUnlockWithBiometrics={async () => {
          if (!activeNote) return false;
          return await unlockNoteWithBiometrics(activeNote.id);
        }}
        onRemovePassword={async (pwd) => {
          if (!activeNote) return false;
          return await removeNotePassword(activeNote.id, pwd);
        }}
      />

      {/* Public Read-Only Share Modal */}
      <ShareNoteModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        note={activeNote}
      />
    </header>
  );
};
