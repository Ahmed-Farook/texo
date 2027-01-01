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
  Lock,
  LockKeyholeOpen,
  KeyRound,
  Share2,
  History,
  ListTodo,
  BookmarkPlus,
} from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import { useAuth } from '../../store/AuthContext';
import { triggerHaptic } from '../../utils/haptics';
import { TexoMark } from '../common/TexoMark';
import { NoteMenu } from './NoteMenu';
import { roundButtonClass } from '../Mobile/MobilePageHeader';
import { syncLabel } from '../../utils/syncLabel';
import { VersionHistoryModal } from '../common/VersionHistoryModal';
import { LockNoteModal } from '../common/LockNoteModal';
import { isWhiteboardNote } from '../../utils/whiteboard';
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
    togglePinNote,
    theme,
    toggleTheme,
    exportCurrentNote,
    importNotes,
    mobileView,
    setMobileView,
    setActiveNoteId,
    selectedFolderId,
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

  // Whiteboards always show as pictures
  const isBoards = selectedFolderId === 'whiteboards';
  const shownView = isBoards ? 'gallery' : viewMode;

  const noteToExport = activeNote;
  // Inside a note on a phone, every action lives in the NoteMenu instead of a row of icons
  const inMobileNote = mobileView === 'editor';
  const hideInMobileNote = inMobileNote ? 'phone:hidden' : '';

  const isStillLocked = Boolean(activeNote?.isLocked && !unlockedNoteIds.has(activeNote.id));
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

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
    <header className={`${inMobileNote ? '' : 'phone:hidden'} min-h-[48px] h-[calc(48px+env(safe-area-inset-top,0px))] phone:h-[calc(64px+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] bg-kyoto-page dark:bg-kyoto-pageDark flex items-center justify-between px-3 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] shrink-0 select-none transition-colors [app-region:drag] relative z-40`}>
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
            aria-label={`Back to ${selectedFolderId === 'whiteboards' ? 'whiteboards' : selectedFolderId === 'checklists' ? 'checklists' : 'notes'}`}
            className={`md:hidden ${roundButtonClass}`}
          >
            <ChevronLeft size={21} />
          </button>
        )}

        {/* Desktop Sidebar Toggle */}
        <button
          onClick={toggleSidebar}
          title={isSidebarOpen ? 'Hide Folders' : 'Show Folders'}
          aria-pressed={isSidebarOpen}
          className="hidden md:flex w-9 h-9 items-center justify-center rounded-full bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark active:scale-95 transition-transform"
        >
          <PanelLeft size={18} />
        </button>


        {/* View Mode Toggle (Desktop only) */}
        <div className="hidden md:flex h-9 items-center px-1 rounded-full bg-kyoto-card dark:bg-kyoto-cardDark">
          <button
            onClick={() => setViewMode('list')}
            disabled={isBoards}
            title={isBoards ? 'Whiteboards are always shown as pictures' : 'List View'}
            className={`w-8 h-7 flex items-center justify-center rounded-full transition-colors disabled:cursor-default ${
              shownView === 'list'
                ? 'bg-kyoto-page dark:bg-kyoto-lineDark text-kyoto-ink dark:text-kyoto-inkDark'
                : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark disabled:opacity-40'
            }`}
          >
            <ListIcon size={15} />
          </button>
          <button
            onClick={() => setViewMode('gallery')}
            disabled={isBoards}
            title="Gallery View"
            className={`w-8 h-7 flex items-center justify-center rounded-full transition-colors disabled:cursor-default ${
              shownView === 'gallery'
                ? 'bg-kyoto-page dark:bg-kyoto-lineDark text-kyoto-ink dark:text-kyoto-inkDark'
                : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark disabled:opacity-40'
            }`}
          >
            <LayoutGrid size={15} />
          </button>
        </div>
      </div>

      {/* Logo and name on computers. In a narrow window they sit in the gap, clear of the buttons. */}
      <div className="hidden md:flex lg:absolute lg:left-1/2 lg:-translate-x-1/2 items-center space-x-2 select-none [app-region:drag] pointer-events-none">
        <TexoMark size={20} />
        <span className="font-bold text-sm tracking-tight text-[#1C2B36] dark:text-[#E8EEF3]">
          texō
        </span>
      </div>

      {/* Right controls */}
      <div className="flex items-center gap-1 sm:gap-1.5 phone:gap-2 [app-region:no-drag]">
        {/* Hidden file input for importing .txt, .md, .html, or .zip archives */}
        <input
          ref={importInputRef}
          type="file"
          multiple
          accept=".txt,.md,.markdown,.html,.htm,.zip,.enex,.json,.textpack,.bear2bk,text/plain,text/markdown,application/zip"
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files;
            if (files && files.length > 0) {
              await importNotes(files);
            }
            e.target.value = '';
          }}
        />

        {/* On computers these sit together in one rounded bar */}
        <div className="contents md:flex md:items-center md:h-9 md:px-0.5 md:rounded-full md:bg-kyoto-card dark:md:bg-kyoto-cardDark">
        {/* Import button */}
        <button
          type="button"
          onClick={() => importInputRef.current?.click()}
          title="Import Notes (.txt, .md, .zip)"
          className={`${hideInMobileNote} w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors active:scale-95`}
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
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark disabled:opacity-30 disabled:pointer-events-none transition-colors active:scale-95"
          >
            <Download size={17} />
          </button>

          {showExportMenu && noteToExport && (
            <div className="absolute right-0 top-full mt-1.5 w-48 bg-kyoto-card dark:bg-kyoto-cardDark rounded-[18px] overflow-hidden shadow-xl border border-kyoto-line dark:border-kyoto-lineDark py-1.5 z-50 text-[13px] animate-in fade-in zoom-in-95 duration-100">
              <div className="px-3 py-1 text-xs text-kyoto-muted dark:text-kyoto-mutedDark">
                Export as
              </div>
              {(isWhiteboardNote(noteToExport)
                ? [['pdf', 'Picture (.png)'] as const]
                : ([
                    ['pdf', 'PDF Document (.pdf)'],
                    ['markdown', 'Markdown (.md)'],
                    ['txt', 'Plain Text (.txt)'],
                    ['html', 'HTML (.html)'],
                  ] as const)
              ).map(([format, label]) => (
                <button
                  key={format}
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    setShowExportMenu(false);
                    await exportCurrentNote(format, noteToExport);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-ink dark:text-kyoto-inkDark transition-colors"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Shared Preview Save Button */}
        {isSharedPreview && (
          <button
            type="button"
            onClick={saveSharedPreviewToNotes}
            className="flex items-center space-x-1.5 px-3 h-8 rounded-full bg-apple-yellow hover:bg-apple-yellowHover text-white font-semibold text-xs active:scale-95 transition-all cursor-pointer"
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
              if (isStillLocked) openLockModal('unlock');
              else setIsShareModalOpen(true);
            }}
            title="Share read-only public web link"
            className={`phone:w-11 phone:h-11 phone:rounded-full phone:flex phone:items-center phone:justify-center phone:bg-kyoto-card dark:phone:bg-kyoto-cardDark phone:text-kyoto-ink dark:phone:text-kyoto-inkDark phone:[&>svg]:w-[19px] phone:[&>svg]:h-[19px] w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors active:scale-95`}
          >
            <Share2 size={17} />
          </button>
        )}

        {/* Earlier versions */}
        {activeNote && !activeNote.isTrash && !isSharedPreview && !isStillLocked && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              setIsHistoryOpen(true);
            }}
            title="Version history"
            className={`${hideInMobileNote} w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors active:scale-95`}
          >
            <History size={17} />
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
              className={`w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark transition-colors active:scale-95 ${
                activeNote.isLocked
                  ? 'text-apple-yellow dark:text-[#A8CEF0]'
                  : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark'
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
              <div className="absolute right-0 top-full mt-1.5 w-44 bg-kyoto-card dark:bg-kyoto-cardDark rounded-[18px] overflow-hidden shadow-xl border border-kyoto-line dark:border-kyoto-lineDark py-1.5 z-50 text-[13px] animate-in fade-in zoom-in-95 duration-100">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowLockMenu(false);
                    relockNote(activeNote.id);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-ink dark:text-kyoto-inkDark font-medium transition-colors flex items-center space-x-2"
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
          className={`${hideInMobileNote} relative w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark transition-colors active:scale-95 ${
            user
              ? syncStatus === 'error'
                ? 'text-red-500'
                : syncStatus === 'syncing'
                ? 'text-kyoto-muted dark:text-kyoto-mutedDark'
                : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark'
              : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark'
          }`}
        >
          <Cloud size={17} />
          {user && (
            <span
              className={`absolute bottom-1.5 right-1.5 w-1.5 h-1.5 rounded-full ${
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
          className={`${hideInMobileNote} w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors active:scale-95`}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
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
          className={`relative w-8 h-8 flex items-center justify-center rounded-full hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors active:scale-95 ${
            hideInMobileNote
          }`}
        >
          <Settings size={17} />
          {hasUpdate && (
            <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-kyoto-card dark:ring-kyoto-cardDark" />
          )}
        </button>

        </div>

        {inMobileNote && activeNote && (
          <NoteMenu
            note={activeNote}
            isOpen={isNoteMenuOpen}
            onOpenChange={onNoteMenuOpenChange}
            isSharedPreview={isSharedPreview}
            isUnlocked={unlockedNoteIds.has(activeNote.id)}
            isDark={theme === 'dark'}
            syncLabel={syncLabel(Boolean(user), syncStatus)}
            hasSyncProblem={Boolean(user) && syncStatus === 'error'}
            onTogglePin={() => togglePinNote(activeNote.id)}
            onHistory={() => setIsHistoryOpen(true)}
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
          className={`hidden md:flex items-center gap-1.5 h-9 px-4 rounded-full font-semibold text-[13px] transition-all ${
            selectedFolderId === 'trash'
              ? 'bg-kyoto-card/60 dark:bg-kyoto-cardDark/60 text-[#8A9BA8] dark:text-[#6E8092] cursor-not-allowed'
              : 'bg-apple-yellow dark:bg-[#A8CEF0] hover:bg-apple-yellowHover dark:hover:bg-[#BBDAF5] active:scale-95 text-white dark:text-kyoto-pageDark'
          }`}
        >
          <SquarePen size={15} />
          <span>{selectedFolderId === 'whiteboards' ? 'New Whiteboard' : 'New Note'}</span>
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

      <VersionHistoryModal isOpen={isHistoryOpen} onClose={() => setIsHistoryOpen(false)} note={activeNote} />

      {/* Public Read-Only Share Modal */}
      <ShareNoteModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        note={activeNote}
      />
    </header>
  );
};
