import React, { useState, useRef, useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { TopNavbar } from './Header/TopNavbar';
import { FolderList } from './Sidebar/FolderList';
import { NotesList } from './NotesList/NotesList';
import { Editor } from './Editor/Editor';
import { useNotes } from '../store/NotesContext';
import { useAuth } from '../store/AuthContext';
import { Sparkles, FileText } from 'lucide-react';
import { useAppUpdater } from '../hooks/useAppUpdater';
import { UpdateBanner } from './Updates/UpdateBanner';
import { UpdateModal } from './Updates/UpdateModal';
import { SettingsModal } from './Settings/SettingsModal';
import { WidgetSettingsModal } from './Widget/WidgetSettingsModal';
import { ConfirmDeleteModal } from './common/ConfirmDeleteModal';
import { MobileNav, MobileTab, NewItemKind } from './Mobile/MobileNav';
import { MobileFolders } from './Mobile/MobileFolders';
import { Whiteboard } from './Whiteboard/Whiteboard';
import { isWhiteboardNote } from '../utils/whiteboard';
import { handleBack, useOpenCount } from '../utils/backButton';
import { isDesktopWidth, useIsDesktop } from '../utils/screen';
import { isWebsite } from '../utils/device';
import { useBrowserBack } from '../hooks/useBrowserBack';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';

// Sections with a place of their own in the phone's bottom bar; anything else is a folder
const SECTION_IDS = ['default', 'checklists', 'whiteboards'];

export const Layout: React.FC = () => {
  const {
    isSidebarOpen,
    createNote,
    setActiveNoteId,
    mobileView,
    setMobileView,
    searchQuery,
    setSearchQuery,
    selectedFolderId,
    setSelectedFolderId,
    isSelectionMode,
    exitSelectionMode,
    pendingTrashDelete,
    confirmPendingTrashDelete,
    cancelPendingTrashDelete,
    importedSharedToast,
    dismissImportedSharedToast,
    sharedPreviewNote,
    dismissSharedPreview,
    sharedNoteLoading,
    sharedNoteError,
    activeNote,
    unlockedNoteIds,
  } = useNotes();
  // Both layouts are always in the page, but only one board may be open at a time
  const isDesktop = useIsDesktop();
  // A locked board shows the note's own lock screen first
  const board =
    activeNote && isWhiteboardNote(activeNote) && !(activeNote.isLocked && !unlockedNoteIds.has(activeNote.id))
      ? activeNote
      : null;
  const boardRef = useRef(board);
  boardRef.current = board;
  const boardPane = board && (
    <Whiteboard key={board.id} note={board} isSharedPreview={board.id === sharedPreviewNote?.id} />
  );
  const { isAuthModalOpen, closeAuthModal } = useAuth();
  const [showFormatToolbar, setShowFormatToolbar] = useState(true);
  const checklistActionRef = useRef<(() => void) | null>(null);
  const updater = useAppUpdater();
  const [settingsView, setSettingsView] = useState<null | 'main' | 'widgets'>(null);
  const settingsViewRef = useRef(settingsView);
  settingsViewRef.current = settingsView;
  // Widget settings open from the settings window on a computer, and from the Settings page on a phone
  const stepBackInSettings = () =>
    setSettingsView(settingsViewRef.current === 'widgets' && isDesktopWidth() ? 'main' : null);

  // Phone: which page the bottom bar shows. Notes and Checklists are both the list, filtered.
  const [mobilePage, setMobilePage] = useState<'list' | 'folders' | 'settings'>('list');
  const mobilePageRef = useRef(mobilePage);
  mobilePageRef.current = mobilePage;
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const isSearchOpenRef = useRef(isSearchOpen);
  isSearchOpenRef.current = isSearchOpen;
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);
  const isCreateMenuOpenRef = useRef(isCreateMenuOpen);
  isCreateMenuOpenRef.current = isCreateMenuOpen;
  const [startDrawing, setStartDrawing] = useState(false);
  const isKeyboardOpen = useKeyboardOpen();
  const [isNoteMenuOpen, setIsNoteMenuOpen] = useState(false);
  const isNoteMenuOpenRef = useRef(isNoteMenuOpen);
  isNoteMenuOpenRef.current = isNoteMenuOpen;

  // Desktop Resizable Notes List Width (persisted to localStorage)
  const [notesListWidth, setNotesListWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('texo_notes_list_width');
      if (saved) {
        const val = parseInt(saved, 10);
        if (val >= 220 && val <= 520) return val;
      }
    } catch (_) {}
    return 288;
  });

  const isResizingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(288);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    isResizingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = notesListWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const deltaX = moveEvent.clientX - startXRef.current;
      const newWidth = Math.min(520, Math.max(220, startWidthRef.current + deltaX));
      setNotesListWidth(newWidth);
    };

    const handleMouseUp = () => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      setNotesListWidth((currentWidth) => {
        try {
          localStorage.setItem('texo_notes_list_width', String(currentWidth));
        } catch (_) {}
        return currentWidth;
      });
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // State refs for hardware back button handler
  const mobileViewRef = useRef(mobileView);
  mobileViewRef.current = mobileView;

  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;

  const selectedFolderIdRef = useRef(selectedFolderId);
  selectedFolderIdRef.current = selectedFolderId;

  const isAuthModalOpenRef = useRef(isAuthModalOpen);
  isAuthModalOpenRef.current = isAuthModalOpen;

  const isUpdaterModalOpenRef = useRef(updater.isModalOpen);
  isUpdaterModalOpenRef.current = updater.isModalOpen;

  const isSelectionModeRef = useRef(isSelectionMode);
  isSelectionModeRef.current = isSelectionMode;

  const sharedPreviewNoteRef = useRef(sharedPreviewNote);
  sharedPreviewNoteRef.current = sharedPreviewNote;

  const setActiveNoteIdRef = useRef(setActiveNoteId);
  setActiveNoteIdRef.current = setActiveNoteId;

  // Auto-dismiss shared note import toast
  useEffect(() => {
    if (!importedSharedToast) return;
    const timer = setTimeout(() => {
      dismissImportedSharedToast();
    }, 4500);
    return () => clearTimeout(timer);
  }, [importedSharedToast, dismissImportedSharedToast]);

  /** One step back on a phone. Returns false at the first screen, where there's nothing to go back to. */
  const goBack = (): boolean => {
    if (handleBack()) return true;

    // -2. Close the note menu if open
    if (isNoteMenuOpenRef.current) {
      setIsNoteMenuOpen(false);
      return true;
    }

    // -1. If viewing shared preview note, dismiss preview cleanly
    if (sharedPreviewNoteRef.current) {
      dismissSharedPreview();
      return true;
    }

    // 0. Exit multi-selection mode if active
    if (isSelectionModeRef.current) {
      exitSelectionMode();
      return true;
    }

    // 1. Close updater modal if open
    if (isUpdaterModalOpenRef.current) {
      updater.closeModal();
      return true;
    }

    // 1b. Step back through settings
    if (settingsViewRef.current) {
      stepBackInSettings();
      return true;
    }

    // 2. Close auth modal if open
    if (isAuthModalOpenRef.current) {
      closeAuthModal();
      return true;
    }

    // 3. Close the + menu if open
    if (isCreateMenuOpenRef.current) {
      setIsCreateMenuOpen(false);
      return true;
    }

    // 4. If inside a note on mobile, navigate back to notes list and clear active note
    if (mobileViewRef.current === 'editor') {
      setMobileView('list');
      setActiveNoteIdRef.current(null);
      return true;
    }

    // 4b. From Folders go to Notes, from Settings to the list that was open
    if (mobilePageRef.current !== 'list') {
      if (mobilePageRef.current === 'folders' && !SECTION_IDS.includes(selectedFolderIdRef.current)) setSelectedFolderId('default');
      setMobilePage('list');
      return true;
    }

    // 5. Close search
    if (isSearchOpenRef.current || searchQueryRef.current.trim().length > 0) {
      setSearchQuery('');
      setIsSearchOpen(false);
      return true;
    }

    // 6. Folders and Recently Deleted open from Folders; other sections go back to Notes
    if (!SECTION_IDS.includes(selectedFolderIdRef.current)) {
      setMobilePage('folders');
      return true;
    }
    if (selectedFolderIdRef.current !== 'default') {
      setSelectedFolderId('default');
      return true;
    }

    return false;
  };
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;

  // Android's Back button leaves the app from the first screen
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = CapApp.addListener('backButton', () => {
      if (!goBackRef.current()) CapApp.exitApp();
    });
    return () => {
      listener.then((l) => l.remove());
    };
  }, []);

  // On the website the browser's Back does the same. Counts the steps goBack can take from here.
  const openCount = useOpenCount();
  const isFolderOpen = !SECTION_IDS.includes(selectedFolderId);
  const stepsBack =
    openCount +
    [
      isNoteMenuOpen,
      isSelectionMode,
      updater.isModalOpen,
      settingsView !== null,
      isAuthModalOpen,
      isCreateMenuOpen,
      mobileView === 'editor',
      mobilePage !== 'list',
      isSearchOpen || searchQuery.trim().length > 0,
    ].filter(Boolean).length +
    // A folder opens from the Folders page, which opens from Notes
    (mobilePage === 'folders' || selectedFolderId === 'default' ? 0 : isFolderOpen ? 2 : 1);
  useBrowserBack(isWebsite && !isDesktop ? stepsBack : 0, goBack);

  // Global Keyboard Shortcuts (Cmd/Ctrl + N for new note, Esc to close/deselect note)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isCmdOrCtrl = e.metaKey || e.ctrlKey;

      if (isCmdOrCtrl && e.key.toLowerCase() === 'n') {
        if (selectedFolderIdRef.current !== 'trash') {
          e.preventDefault();
          createNote();
        }
        return;
      }

      // An open whiteboard uses Escape and Cmd/Ctrl + F itself, unless a menu is open over it
      if (boardRef.current && !isNoteMenuOpenRef.current && !settingsViewRef.current) return;

      // Cmd/Ctrl + F: Focus Search Bar
      if (isCmdOrCtrl && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        const searchInput = document.querySelector<HTMLInputElement>('input[placeholder*="Search"]');
        if (searchInput) {
          searchInput.focus();
          searchInput.select();
        }
        return;
      }

      // Escape key: close active note & deselect across Mac, Windows, and Web
      if (e.key === 'Escape') {
        if (isNoteMenuOpenRef.current) {
          setIsNoteMenuOpen(false);
          return;
        }
        if (isAuthModalOpenRef.current) return;
        if (settingsViewRef.current) {
          stepBackInSettings();
          return;
        }
        if (isCreateMenuOpenRef.current) {
          setIsCreateMenuOpen(false);
          return;
        }
        if (isSelectionMode) {
          exitSelectionMode();
          return;
        }
        if (searchQueryRef.current && searchQueryRef.current.trim().length > 0) {
          setSearchQuery('');
          return;
        }

        // Close the active note and bring to no notes selected
        setActiveNoteId(null);
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [createNote, setActiveNoteId, isSelectionMode, exitSelectionMode, setSearchQuery]);

  // However a note was opened (+, a widget, a shared link), leaving it shows the list it's in
  useEffect(() => {
    if (mobileView === 'editor') {
      setMobilePage('list');
      setIsCreateMenuOpen(false);
      // What was searched for stays; an empty search field doesn't
      setIsSearchOpen(false);
    } else {
      setStartDrawing(false);
    }
  }, [mobileView]);

  const settingsProps = {
    onOpenWidgetSettings: () => setSettingsView('widgets'),
    updateInfo: updater.updateInfo,
    isCheckingUpdates: updater.isChecking,
    updateError: updater.error,
    onCheckUpdates: () => updater.checkAgain(),
    onOpenUpdate: () => {
      setSettingsView(null);
      updater.openModal();
    },
  };

  const activeTab: MobileTab | null =
    mobilePage === 'settings'
      ? null
      : mobilePage === 'folders' || isFolderOpen
      ? 'folders'
      : selectedFolderId === 'checklists'
      ? 'checklists'
      : selectedFolderId === 'whiteboards'
      ? 'whiteboards'
      : 'notes';

  const handleSelectTab = (tab: MobileTab) => {
    setSearchQuery('');
    setIsSearchOpen(false);
    if (tab === 'folders') {
      setMobilePage(tab);
      return;
    }
    setSelectedFolderId(tab === 'notes' ? 'default' : tab);
    setMobilePage('list');
  };

  // A note goes in the folder that's open, or in Notes when none is
  const createFromBar = (kind: NewItemKind) => {
    const isInFolder = mobilePage === 'list' && isFolderOpen && selectedFolderId !== 'trash';
    setSearchQuery('');
    setStartDrawing(kind === 'drawing');
    createNote(kind === 'checklist' ? 'checklists' : kind === 'whiteboard' ? 'whiteboards' : isInFolder ? undefined : 'default');
  };

  const handleToggleChecklist = () => {
    if (checklistActionRef.current) {
      checklistActionRef.current();
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] min-h-[100dvh] w-screen overflow-hidden bg-[#F7F2EA] dark:bg-[#131B24] phone:bg-kyoto-page dark:phone:bg-kyoto-pageDark font-sans pb-[env(safe-area-inset-bottom,0px)]">
      {/* Shared Note Loading / Error Full-Screen State */}
      {(sharedNoteLoading || sharedNoteError) && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[#F7F2EA] dark:bg-[#131B24]">
          <div className="text-center space-y-3 p-6 max-w-sm">
            {sharedNoteLoading ? (
              <>
                <div className="w-8 h-8 border-2 border-apple-yellow dark:border-[#7EAAD0] border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-sm font-medium text-[#1C2B36] dark:text-[#E8EEF3]">Loading shared note…</p>
                <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4]">Fetching from cloud</p>
              </>
            ) : (
              <>
                <FileText size={36} className="mx-auto text-neutral-400 dark:text-neutral-500 stroke-1" />
                <p className="text-sm font-bold text-[#1C2B36] dark:text-[#E8EEF3]">Note Not Found</p>
                <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">{sharedNoteError}</p>
                <button
                  onClick={() => { window.location.href = window.location.origin; }}
                  className="mt-2 px-5 py-2.5 bg-apple-yellow hover:bg-apple-yellowHover text-white rounded-xl text-xs font-semibold shadow-sm active:scale-95 transition-all"
                >
                  Open texō
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {/* Top Navbar */}
      <TopNavbar
        onToggleChecklist={handleToggleChecklist}
        onFormatClick={() => setShowFormatToolbar(prev => !prev)}
        onOpenSettings={() => setSettingsView('main')}
        isNoteMenuOpen={isNoteMenuOpen}
        onNoteMenuOpenChange={setIsNoteMenuOpen}
        hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
      />

      {/* The phone's list screens have no top bar: keep them clear of the status bar */}
      {mobileView === 'list' && (
        <div className="md:hidden shrink-0 h-[env(safe-area-inset-top,0px)] bg-kyoto-page dark:bg-kyoto-pageDark" />
      )}

      {/* Software Update Notification Banner */}
      {updater.isBannerVisible && updater.updateInfo && (
        <UpdateBanner
          updateInfo={updater.updateInfo}
          onOpenDetails={updater.openModal}
          onDismiss={updater.dismissBanner}
        />
      )}

      {/* Main Container */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Desktop 3-Pane Layout */}
        <div className="hidden md:flex flex-1 overflow-hidden">
          {/* Pane 1: Folders / Tags Sidebar */}
          {isSidebarOpen && (
            <FolderList
              onCheckUpdates={updater.openModal}
              hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
            />
          )}

          {/* Pane 2: Notes List & Search */}
          <NotesList
            width={notesListWidth}
            onCheckUpdates={updater.openModal}
            hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
            updateInfo={updater.updateInfo}
          />

          {/* Draggable Divider Splitter Bar with Col-Resize Cursor */}
          <div
            onMouseDown={handleResizeStart}
            className="w-1.5 hover:w-2 -ml-1 hover:-ml-1.5 z-20 cursor-col-resize select-none transition-all flex items-center justify-center group hover:bg-apple-yellow/40 dark:hover:bg-[#7EAAD0]/40"
            title="Drag to resize notes list"
          >
            <div className="w-0.5 h-8 rounded-full bg-black/10 dark:bg-white/10 group-hover:bg-apple-yellow dark:group-hover:bg-[#7EAAD0] transition-colors" />
          </div>

          {/* Pane 3: Rich Text Editor */}
          {(isDesktop && boardPane) || (
          <Editor
            showToolbar={showFormatToolbar}
            onRegisterToggleChecklist={(fn) => {
              checklistActionRef.current = fn;
            }}
          />
          )}
        </div>

        {/* Mobile / Android Responsive Layout */}
        <div className="flex md:hidden flex-1 overflow-hidden relative">
          {mobileView === 'list' ? !isDesktop && (
            <div className="w-full h-full flex flex-col relative">
              <div className="flex-1 min-h-0">
                {mobilePage === 'folders' ? (
                  <MobileFolders
                    onOpenSettings={() => setMobilePage('settings')}
                    onOpenSearch={() => {
                      setSelectedFolderId('default');
                      setIsSearchOpen(true);
                      setMobilePage('list');
                    }}
                    hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
                    onOpenFolder={(id) => {
                      setSelectedFolderId(id);
                      setMobilePage('list');
                    }}
                  />
                ) : mobilePage === 'settings' ? (
                  <SettingsModal isPage isOpen onClose={() => setMobilePage('list')} {...settingsProps} />
                ) : (
                  <NotesList
                    isMobile
                    isSearchOpen={isSearchOpen}
                    onSearchOpenChange={setIsSearchOpen}
                    onOpenSettings={() => setMobilePage('settings')}
                    onBackToFolders={() => setMobilePage('folders')}
                    onCheckUpdates={updater.openModal}
                    hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
                    updateInfo={updater.updateInfo}
                  />
                )}
              </div>
              {/* Selecting notes swaps the bar for its own actions; the keyboard needs the room */}
              {!isSelectionMode && !isKeyboardOpen && (
                <MobileNav
                  active={activeTab}
                  isMenuOpen={isCreateMenuOpen}
                  onMenuOpenChange={setIsCreateMenuOpen}
                  onSelect={handleSelectTab}
                  onCreate={() => createFromBar(
                      activeTab === 'checklists' ? 'checklist' : activeTab === 'whiteboards' ? 'whiteboard' : 'note'
                    )}
                  onCreateKind={createFromBar}
                />
              )}
            </div>
          ) : (
            <div className="w-full h-full flex flex-col">
              {(!isDesktop && boardPane) || (
              <Editor
                startDrawing={startDrawing}
                showToolbar={showFormatToolbar}
                onRegisterToggleChecklist={(fn) => {
                  checklistActionRef.current = fn;
                }}
              />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Settings */}
      <SettingsModal
        isOpen={settingsView === 'main'}
        onClose={() => setSettingsView(null)}
        {...settingsProps}
      />
      <WidgetSettingsModal isOpen={settingsView === 'widgets'} onClose={stepBackInSettings} />

      {/* Software Update Modal */}
      <UpdateModal
        isOpen={updater.isModalOpen}
        onClose={updater.closeModal}
        updateInfo={updater.updateInfo}
        isChecking={updater.isChecking}
        error={updater.error}
        onCheckAgain={updater.checkAgain}
      />

      {/* Recycle Bin Permanent Delete Confirmation Modal */}
      <ConfirmDeleteModal
        isOpen={Boolean(pendingTrashDelete)}
        onClose={cancelPendingTrashDelete}
        onConfirm={confirmPendingTrashDelete}
        count={pendingTrashDelete?.type === 'bulk' ? pendingTrashDelete.ids.length : 1}
        noteTitle={pendingTrashDelete?.type === 'single' ? pendingTrashDelete.title : undefined}
      />

      {/* Shared Note Opened Toast */}
      {importedSharedToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[200] max-w-sm px-4 py-2.5 rounded-2xl bg-[#1C2B36] text-[#FAF6EF] dark:bg-[#FAF6EF] dark:text-[#1C2B36] shadow-2xl border border-white/10 dark:border-black/10 flex items-center space-x-2.5 animate-in fade-in slide-in-from-top-3 duration-200">
          <Sparkles size={16} className="text-[#A9C8E4] dark:text-[#213A50] shrink-0" />
          <span className="text-xs font-medium truncate">{importedSharedToast}</span>
          <button
            onClick={dismissImportedSharedToast}
            className="text-xs opacity-70 hover:opacity-100 font-semibold underline shrink-0 pl-1"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
};
