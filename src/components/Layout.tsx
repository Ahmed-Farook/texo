import React, { useState, useRef, useEffect } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { TopNavbar } from './Header/TopNavbar';
import { FolderList } from './Sidebar/FolderList';
import { NotesList } from './NotesList/NotesList';
import { Editor } from './Editor/Editor';
import { useNotes } from '../store/NotesContext';
import { useAuth } from '../store/AuthContext';
import { Plus, Sparkles, FileText } from 'lucide-react';
import { triggerHaptic } from '../utils/haptics';
import { useAppUpdater } from '../hooks/useAppUpdater';
import { UpdateBanner } from './Updates/UpdateBanner';
import { UpdateModal } from './Updates/UpdateModal';
import { SettingsModal } from './Settings/SettingsModal';
import { WidgetSettingsModal } from './Widget/WidgetSettingsModal';
import { ConfirmDeleteModal } from './common/ConfirmDeleteModal';

export const Layout: React.FC = () => {
  const {
    isSidebarOpen,
    createNote,
    setActiveNoteId,
    mobileView,
    setMobileView,
    isFolderPickerOpen,
    setIsFolderPickerOpen,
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
  } = useNotes();
  const { isAuthModalOpen, closeAuthModal } = useAuth();
  const [showFormatToolbar, setShowFormatToolbar] = useState(true);
  const checklistActionRef = useRef<(() => void) | null>(null);
  const updater = useAppUpdater();
  const [settingsView, setSettingsView] = useState<null | 'main' | 'widgets'>(null);
  const settingsViewRef = useRef(settingsView);
  settingsViewRef.current = settingsView;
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

  const isFolderPickerOpenRef = useRef(isFolderPickerOpen);
  isFolderPickerOpenRef.current = isFolderPickerOpen;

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

  // Android Hardware Back Button navigation
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let listenerHandle: any = null;

    const setupListener = async () => {
      listenerHandle = await CapApp.addListener('backButton', () => {
        // -2. Close the note menu if open
        if (isNoteMenuOpenRef.current) {
          setIsNoteMenuOpen(false);
          return;
        }

        // -1. If viewing shared preview note, dismiss preview cleanly
        if (sharedPreviewNoteRef.current) {
          dismissSharedPreview();
          return;
        }

        // 0. Exit multi-selection mode if active
        if (isSelectionModeRef.current) {
          exitSelectionMode();
          return;
        }

        // 1. Close updater modal if open
        if (isUpdaterModalOpenRef.current) {
          updater.closeModal();
          return;
        }

        // 1b. Step back through settings
        if (settingsViewRef.current) {
          setSettingsView(settingsViewRef.current === 'widgets' ? 'main' : null);
          return;
        }

        // 2. Close auth modal if open
        if (isAuthModalOpenRef.current) {
          closeAuthModal();
          return;
        }

        // 3. Close mobile folder bottom sheet if open
        if (isFolderPickerOpenRef.current) {
          setIsFolderPickerOpen(false);
          return;
        }

        // 4. If inside a note on mobile, navigate back to notes list and clear active note
        if (mobileViewRef.current === 'editor') {
          setMobileView('list');
          setActiveNoteIdRef.current(null);
          return;
        }

        // 5. If search query is active, clear it
        if (searchQueryRef.current && searchQueryRef.current.trim().length > 0) {
          setSearchQuery('');
          return;
        }

        // 6. If in custom folder or trash, navigate back to main Notes section
        if (selectedFolderIdRef.current !== 'default') {
          setSelectedFolderId('default');
          return;
        }

        // 7. If at root notes page with no modals open, exit app
        CapApp.exitApp();
      });
    };

    setupListener();

    return () => {
      if (listenerHandle?.remove) {
        listenerHandle.remove();
      }
    };
  }, [updater, closeAuthModal, setIsFolderPickerOpen, setMobileView, setSearchQuery, setSelectedFolderId]);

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
          setSettingsView(settingsViewRef.current === 'widgets' ? 'main' : null);
          return;
        }
        if (isFolderPickerOpenRef.current) {
          setIsFolderPickerOpen(false);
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
  }, [createNote, setActiveNoteId, isSelectionMode, exitSelectionMode, setIsFolderPickerOpen, setSearchQuery]);

  const handleToggleChecklist = () => {
    if (checklistActionRef.current) {
      checklistActionRef.current();
    }
  };

  return (
    <div className="flex flex-col h-[100dvh] min-h-[100dvh] w-screen overflow-hidden bg-[#F7F2EA] dark:bg-[#131B24] font-sans pb-[env(safe-area-inset-bottom,0px)]">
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
          <Editor
            showToolbar={showFormatToolbar}
            onRegisterToggleChecklist={(fn) => {
              checklistActionRef.current = fn;
            }}
          />
        </div>

        {/* Mobile / Android Responsive Layout */}
        <div className="flex md:hidden flex-1 overflow-hidden relative">
          {mobileView === 'list' ? (
            <div className="w-full h-full flex flex-col relative">
              <NotesList
                onCheckUpdates={updater.openModal}
                hasUpdate={Boolean(updater.updateInfo?.hasUpdate)}
                updateInfo={updater.updateInfo}
              />
              {/* Android & Mobile Floating Action Button (FAB) - safely elevated above bottom address bar & safe areas */}
              {!isSelectionMode && selectedFolderId !== 'trash' && !isFolderPickerOpen && (
                <button
                  onClick={() => {
                    triggerHaptic();
                    createNote();
                  }}
                  className="absolute right-5 bottom-[calc(1.75rem+env(safe-area-inset-bottom,0px))] md:bottom-6 w-14 h-14 rounded-full bg-apple-yellow dark:bg-[#345A7D] text-white shadow-xl flex items-center justify-center active:scale-90 transition-transform z-30 touch-manipulation"
                  title="New Note"
                  aria-label="New Note"
                >
                  <Plus size={28} />
                </button>
              )}
            </div>
          ) : (
            <div className="w-full h-full flex flex-col">
              <Editor
                showToolbar={showFormatToolbar}
                onRegisterToggleChecklist={(fn) => {
                  checklistActionRef.current = fn;
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Settings */}
      <SettingsModal
        isOpen={settingsView === 'main'}
        onClose={() => setSettingsView(null)}
        onOpenWidgetSettings={() => setSettingsView('widgets')}
        updateInfo={updater.updateInfo}
        isCheckingUpdates={updater.isChecking}
        updateError={updater.error}
        onCheckUpdates={() => updater.checkAgain()}
        onOpenUpdate={() => {
          setSettingsView(null);
          updater.openModal();
        }}
      />
      <WidgetSettingsModal isOpen={settingsView === 'widgets'} onClose={() => setSettingsView('main')} />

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
          <Sparkles size={16} className="text-apple-yellow shrink-0" />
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
