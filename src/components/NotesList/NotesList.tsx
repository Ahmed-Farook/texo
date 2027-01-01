import React, { useState, useMemo } from 'react';
import {
  Search,
  Check,
  X,
  FileText,
  Plus,
  Folder,
  FolderPlus,
  Trash2,
  Pin,
  RotateCcw,
  FolderInput,
  Download,
  ListTodo,
  Shapes,
} from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { useNotes } from '../../store/NotesContext';
import { NoteCard } from './NoteCard';
import { triggerHaptic } from '../../utils/haptics';
import { getDateBucket } from '../../utils/dateUtils';
import { count, useListSummary } from '../../hooks/useListSummary';
import type { UpdateInfo } from '../../utils/updateChecker';
import type { Note } from '../../types/note';
import { mobileHeaderButtonClass } from '../Mobile/MobilePageHeader';
import { BUCKETS, MobileNotes } from '../Mobile/MobileNotes';
import { noteKind } from '../../utils/lockedNote';

interface NotesListProps {
  width?: number;
  onCheckUpdates?: () => void;
  hasUpdate?: boolean;
  updateInfo?: UpdateInfo | null;
  /** The phone layout: the same notes and actions on a page of its own look */
  isMobile?: boolean;
  /** Phone only: leaves a folder or Recently Deleted */
  onBackToFolders?: () => void;
  /** Phone only */
  onOpenSettings?: () => void;
  /** Phone only */
  isSearchOpen?: boolean;
  onSearchOpenChange?: (open: boolean) => void;
}

/** "New Folder..." row that turns into an inline name field */
const NewFolderRow: React.FC<{ onCreate: (name: string) => void }> = ({ onCreate }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');

  const close = () => {
    setIsOpen(false);
    setName('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    close();
    onCreate(trimmed);
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          setIsOpen(true);
        }}
        className="w-full px-3.5 py-2.5 flex items-center space-x-2.5 text-xs font-medium text-[#213A50] dark:text-[#7EAAD0] hover:bg-[#E5DCCB] dark:hover:bg-[#202E3C] transition-colors text-left"
      >
        <div className="w-6 h-6 rounded-md bg-[#213A50]/10 dark:bg-[#7EAAD0]/15 flex items-center justify-center shrink-0">
          <FolderPlus size={14} className="text-[#213A50] dark:text-[#7EAAD0]" />
        </div>
        <span className="font-semibold">New Folder...</span>
      </button>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="px-3.5 py-2 flex items-center space-x-2 bg-[#F2EAE0] dark:bg-[#16202B]">
      <FolderPlus size={16} className="text-[#213A50] dark:text-[#7EAAD0] shrink-0" />
      <input
        type="text"
        autoFocus
        placeholder="Folder name..."
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation(); // cancel naming only, not the popup or note selection
            close();
          }
        }}
        className="w-full text-xs px-2.5 py-1 rounded bg-[#FAF6EF] dark:bg-[#1C2733] border border-[#DFD3C0] dark:border-[#2B3F54] text-[#1C2B36] dark:text-[#E8EEF3] placeholder-[#5A6E82]/70 dark:placeholder-[#8AA0B4]/60 outline-none focus:border-[#213A50] dark:focus:border-[#7EAAD0]"
      />
      <button
        type="submit"
        disabled={!name.trim()}
        title="Create folder"
        className={`p-1.5 rounded-md transition-colors ${
          name.trim()
            ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 active:scale-95'
            : 'text-neutral-400/60 dark:text-[#526D85] cursor-not-allowed'
        }`}
      >
        <Check size={16} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={close}
        title="Cancel"
        className="p-1.5 rounded-md text-neutral-500 hover:text-neutral-700 dark:text-[#95ACC0] dark:hover:text-[#E8EEF3] hover:bg-neutral-200/50 dark:hover:bg-neutral-700/50 transition-colors"
      >
        <X size={16} strokeWidth={2} />
      </button>
    </form>
  );
};

export const NotesList: React.FC<NotesListProps> = ({
  width,
  onCheckUpdates,
  hasUpdate,
  updateInfo,
  isMobile = false,
  onBackToFolders,
  onOpenSettings,
  isSearchOpen = false,
  onSearchOpenChange,
}) => {
  const {
    notes,
    filteredNotes,
    pinnedNotes,
    unpinnedNotes,
    activeNoteId,
    searchQuery,
    setSearchQuery,
    viewMode,
    currentFolder,
    createNote,
    createFolder,
    folders,
    selectedFolderId,
    setSelectedFolderId,
    isSelectionMode,
    selectedNoteIds,
    enterSelectionMode,
    exitSelectionMode,
    selectAllNotes,
    deselectAllNotes,
    deleteSelectedNotes,
    togglePinSelectedNotes,
    moveSelectedNotesToFolder,
    restoreSelectedNotes,
    exportSelectedNotes,
    unreadableCount,
    storageOk,
  } = useNotes();
  const { openAuthModal, user } = useAuth();

  const [showMovePicker, setShowMovePicker] = useState(false);
  const [showBulkExportMenu, setShowBulkExportMenu] = useState(false);

  // Type analysis of selected notes for Move Picker isolation
  const selectedNotesList = useMemo<Note[]>(
    () => notes.filter((n: Note) => selectedNoteIds.includes(n.id)),
    [notes, selectedNoteIds]
  );
  const hasSelectedChecklist = selectedNotesList.some((n: Note) => noteKind(n) === 'checklist');
  const hasSelectedNormalNote = selectedNotesList.some((n: Note) => noteKind(n) !== 'checklist');
  const areAllSelectedChecklists = hasSelectedChecklist && !hasSelectedNormalNote;
  const areAllSelectedNotes = hasSelectedNormalNote && !hasSelectedChecklist;

  const handleCreateFolderAndMove = (name: string) => {
    const folderId = createFolder(name, { select: false });
    if (!folderId) return;
    moveSelectedNotesToFolder(folderId);
    setShowMovePicker(false);
  };

  const isChecklists = selectedFolderId === 'checklists';
  const isTrash = selectedFolderId === 'trash';
  const isWhiteboards = selectedFolderId === 'whiteboards';
  const isSearching = searchQuery.trim().length > 0;
  // Boards are easier to tell apart by what's on them
  const isGallery = (isWhiteboards && !isSearching) || viewMode === 'gallery';
  const { title, subtitle } = useListSummary();
  const groups = (
    isSearching
      ? [{ label: count(filteredNotes.length, 'result'), notes: filteredNotes }]
      : [
          { label: 'Pinned', notes: pinnedNotes },
          ...(isWhiteboards ? [{ label: 'Recent', notes: unpinnedNotes }] : BUCKETS.map(([bucket, label]) => ({
            label,
            notes: unpinnedNotes.filter((n) => getDateBucket(n.updatedAt) === bucket),
          }))),
        ]
  ).filter((g) => g.notes.length > 0);

  const allSelected = filteredNotes.length > 0 && selectedNoteIds.length === filteredNotes.length;

  const noticeClass = isMobile ? 'px-4 py-3 border rounded-[18px] text-[13px] leading-snug' : 'mx-3 mb-3 px-3.5 py-2.5 border rounded-[16px] text-xs leading-snug !w-auto';
  const notices = (
    <>
      {/* 7-day auto-purge notice in Recently Deleted */}
      {selectedFolderId === 'trash' && (
        <div className={isMobile ? 'px-1 text-[13px] leading-snug text-kyoto-muted dark:text-kyoto-mutedDark' : 'px-4 pb-3 text-xs leading-snug text-kyoto-muted dark:text-kyoto-mutedDark shrink-0'}>
          Notes in Recently Deleted are permanently deleted after 7 days.
        </div>
      )}

      {/* The device is full: changes are kept in memory and saved once there's room */}
      {!storageOk && (
        <div role="alert" className={`bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50 text-red-800 dark:text-red-200 shrink-0 ${noticeClass}`}>
          <span className="font-semibold">Your latest changes aren't saved on this device yet.</span> This usually means
          it's out of space. Free up some space and texō will save them automatically.{user ? ' They still sync to your account.' : ''}
        </div>
      )}

      {/* Notes that need an earlier password: never let them look deleted */}
      {unreadableCount > 0 && (
        <button
          type="button"
          onClick={openAuthModal}
          className={`w-full bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200 text-left shrink-0 hover:bg-amber-100 dark:hover:bg-amber-950/50 transition-colors ${noticeClass}`}
        >
          {unreadableCount} {unreadableCount === 1 ? "note can't" : "notes can't"} be opened.{' '}
          <span className="font-semibold underline">Use an earlier password</span>
        </button>
      )}
    </>
  );

  return (
    <section
      style={width ? { width: `${width}px` } : undefined}
      className={`w-full ${width ? 'min-w-[220px] shrink' : 'md:w-72 shrink-0'} bg-kyoto-page dark:bg-kyoto-pageDark h-full flex flex-col select-none relative animate-list-enter md:animate-none`}
    >
      {/* Top Header: Selection Header vs Normal Folder Selector Pill */}
      {isSelectionMode ? (
        <div className={`flex items-center justify-between shrink-0 ${isMobile ? 'min-h-[60px] px-1.5 pt-1' : 'h-[66px] px-4'}`}>
          <button
            onClick={() => {
              triggerHaptic();
              allSelected ? deselectAllNotes() : selectAllNotes();
            }}
            className={isMobile ? mobileHeaderButtonClass : 'text-xs font-semibold text-apple-yellow hover:text-apple-yellowHover dark:text-[#7EAAD0] dark:hover:text-[#9DC3E6]'}
          >
            {allSelected ? 'Deselect All' : 'Select All'}
          </button>
          <span className={`${isMobile ? 'text-base' : 'text-xs'} font-semibold text-[#1C2B36] dark:text-[#E8EEF3]`}>
            {selectedNoteIds.length} Selected
          </span>
          <button
            onClick={() => {
              triggerHaptic();
              exitSelectionMode();
            }}
            className={isMobile ? mobileHeaderButtonClass : 'text-xs font-semibold text-apple-yellow hover:text-apple-yellowHover dark:text-[#7EAAD0] dark:hover:text-[#9DC3E6]'}
          >
            Done
          </button>
        </div>
      ) : isMobile ? null : (
        <div className="px-4 pt-1.5 flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0 text-[25px] leading-[30px] tracking-[-0.02em]">
            <h2 className="font-normal truncate text-kyoto-ink dark:text-kyoto-inkDark">{title}</h2>
            <p className="font-light truncate text-kyoto-soft dark:text-kyoto-softDark">{subtitle}</p>
          </div>
          {filteredNotes.length > 0 && (
            <button
              onClick={() => {
                triggerHaptic();
                enterSelectionMode();
              }}
              className="shrink-0 h-[30px] -mr-1 px-2 text-xs font-medium text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark transition-colors"
            >
              Select
            </button>
          )}
        </div>
      )}

      {/* Search Bar */}
      {!isMobile && (
        <div className="px-3 pt-3.5 pb-3 shrink-0">
          <div className="relative flex items-center">
            <Search size={15} className="absolute left-3 text-kyoto-muted dark:text-kyoto-mutedDark pointer-events-none" />
            <input
              type="text"
              placeholder="Search all notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-9 pl-9 pr-8 text-[13px] rounded-full bg-kyoto-card dark:bg-kyoto-cardDark border border-transparent focus:border-[#C2B5A1] dark:focus:border-[#4B708B] text-kyoto-ink dark:text-kyoto-inkDark placeholder-kyoto-muted dark:placeholder-kyoto-mutedDark transition-colors"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-3 text-kyoto-muted dark:text-kyoto-mutedDark hover:text-kyoto-ink dark:hover:text-kyoto-inkDark"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {!isMobile && notices}

      {/* Notes List / Gallery container */}
      {isMobile ? (
        <MobileNotes
          isSearchOpen={isSearchOpen}
          onSearchOpenChange={(open) => onSearchOpenChange?.(open)}
          onBackToFolders={onBackToFolders}
          onOpenSettings={() => onOpenSettings?.()}
          hasUpdate={hasUpdate}
          notices={notices}
        />
      ) : (
        <div className="flex-1 overflow-y-auto px-3 pb-3">
          {filteredNotes.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-4">
              {selectedFolderId === 'checklists' ? (
                <ListTodo size={36} className="mb-2 stroke-1 text-[#395060] dark:text-[#7EAAD0] opacity-80" />
              ) : isWhiteboards ? (
                <Shapes size={36} className="mb-2 stroke-1 text-[#395060] dark:text-[#7EAAD0] opacity-80" />
              ) : (
                <FileText size={36} className="mb-2 stroke-1 text-[#395060] dark:text-[#7EAAD0] opacity-80" />
              )}
              <p className="text-sm font-semibold text-[#1C2B36] dark:text-[#CBD8E3]">
                {searchQuery
                  ? `No notes matching "${searchQuery}"`
                  : selectedFolderId === 'checklists'
                  ? 'No checklists yet'
                  : isWhiteboards
                  ? 'No whiteboards yet'
                  : unreadableCount > 0
                  ? 'Your notes are still locked'
                  : isTrash ? 'Nothing deleted' : 'No notes yet'}
              </p>
              {!searchQuery && currentFolder?.id !== 'trash' && !isSelectionMode && (
                <button
                  onClick={() => createNote()}
                  className="mt-3.5 inline-flex items-center space-x-1.5 px-4 h-9 rounded-full text-xs font-semibold text-kyoto-ink dark:text-kyoto-inkDark bg-kyoto-card dark:bg-kyoto-cardDark transition-transform active:scale-95"
                >
                  <Plus size={14} className="stroke-[2.5]" />
                  <span>{selectedFolderId === 'checklists' ? 'Create a checklist' : isWhiteboards ? 'Create a whiteboard' : 'Create a note'}</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {groups.map((group) => (
                <section key={group.label} className="space-y-2">
                  <h3 className="px-1 text-xs leading-4 font-semibold text-kyoto-ink dark:text-kyoto-inkDark">{group.label}</h3>
                  <div
                    className={
                      isGallery
                        ? 'grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2'
                        : 'rounded-[18px] overflow-hidden bg-kyoto-card dark:bg-kyoto-cardDark'
                    }
                  >
                    {group.notes.map((note) => (
                      <NoteCard
                        key={note.id}
                        note={note}
                        isSelected={note.id === activeNoteId}
                        viewMode={isGallery ? 'gallery' : 'list'}
                        showProgress={isChecklists && !isSearching}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bulk Action Bottom Toolbar (Active during Multi-Select) */}
      {isSelectionMode && (
        <div className={`relative flex items-center justify-between shrink-0 z-30 ${isMobile ? 'mx-3.5 mb-3 px-6 h-[64px] rounded-full bg-kyoto-card dark:bg-kyoto-cardDark shadow-[0_8px_24px_rgba(60,45,20,0.16)]' : 'mx-3 mb-3 px-4 h-[58px] rounded-full bg-kyoto-card dark:bg-kyoto-cardDark shadow-[0_8px_24px_rgba(60,45,20,0.16)]'}`}>
          {/* Bulk ZIP Export Format Popover */}
          {showBulkExportMenu && selectedNoteIds.length > 0 && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowBulkExportMenu(false)}
              />
              <div className="absolute right-3 bottom-full mb-2 w-48 bg-[#FAF6EF] dark:bg-[#1C2733] rounded-xl shadow-2xl border border-apple-border dark:border-apple-borderDark py-1.5 z-50 text-xs backdrop-blur-md animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1 font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px]">
                  Export {selectedNoteIds.length} Notes (.zip)
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    setShowBulkExportMenu(false);
                    await exportSelectedNotes('pdf');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 font-medium transition-colors"
                >
                  PDF Documents (.pdf ZIP)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    setShowBulkExportMenu(false);
                    await exportSelectedNotes('txt');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
                >
                  Plain Text (.txt in ZIP)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    setShowBulkExportMenu(false);
                    await exportSelectedNotes('markdown');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
                >
                  Markdown (.md in ZIP)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    triggerHaptic();
                    setShowBulkExportMenu(false);
                    await exportSelectedNotes('html');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-neutral-100 dark:hover:bg-neutral-700/60 text-neutral-700 dark:text-neutral-200 transition-colors"
                >
                  HTML (.html in ZIP)
                </button>
              </div>
            </>
          )}

          {selectedFolderId === 'trash' ? (
            <>
              {/* Restore */}
              <button
                onClick={restoreSelectedNotes}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-neutral-700 dark:text-neutral-300 hover:text-emerald-600 dark:hover:text-emerald-400 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <RotateCcw size={18} />
                <span className="text-[10px] font-medium">Restore</span>
              </button>

              {/* Export ZIP */}
              <button
                onClick={() => {
                  triggerHaptic();
                  setShowBulkExportMenu((prev) => !prev);
                }}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-neutral-700 dark:text-[#CBD8E3] hover:text-apple-yellow dark:hover:text-[#7EAAD0] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Download size={18} />
                <span className="text-[10px] font-medium">Export</span>
              </button>

              {/* Delete Permanently */}
              <button
                onClick={deleteSelectedNotes}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-red-500 hover:text-red-600 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Trash2 size={18} />
                <span className="text-[10px] font-medium">Delete Forever</span>
              </button>
            </>
          ) : (
            <>
              {/* Move to folder */}
              <button
                onClick={() => {
                  triggerHaptic();
                  setShowMovePicker(true);
                }}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-neutral-700 dark:text-[#CBD8E3] hover:text-apple-yellow dark:hover:text-[#7EAAD0] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <FolderInput size={18} />
                <span className="text-[10px] font-medium">Move</span>
              </button>

              {/* Pin / Unpin */}
              <button
                onClick={togglePinSelectedNotes}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-neutral-700 dark:text-[#CBD8E3] hover:text-apple-yellow dark:hover:text-[#7EAAD0] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Pin size={18} />
                <span className="text-[10px] font-medium">Pin / Unpin</span>
              </button>

              {/* Export ZIP */}
              <button
                onClick={() => {
                  triggerHaptic();
                  setShowBulkExportMenu((prev) => !prev);
                }}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-neutral-700 dark:text-[#CBD8E3] hover:text-apple-yellow dark:hover:text-[#7EAAD0] disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Download size={18} />
                <span className="text-[10px] font-medium">Export</span>
              </button>

              {/* Delete */}
              <button
                onClick={deleteSelectedNotes}
                disabled={selectedNoteIds.length === 0}
                className="flex flex-col items-center space-y-1 text-red-500 hover:text-red-600 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Trash2 size={18} />
                <span className="text-[10px] font-medium">Delete</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Move Notes Folder Picker Bottom Sheet */}
      {showMovePicker && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div
            className="absolute inset-0"
            onClick={() => setShowMovePicker(false)}
          />

          <div
            className="relative w-full max-w-sm bg-kyoto-page dark:bg-kyoto-pageDark rounded-t-3xl sm:rounded-[26px] shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-in slide-in-from-bottom duration-250 z-10"
            role="dialog"
            aria-modal="true"
          >
            {/* Grabber */}
            <div className="pt-2.5 pb-1 flex justify-center sm:hidden">
              <div className="w-9 h-1 bg-neutral-300 dark:bg-neutral-600 rounded-full" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3 border-b border-[#DFD3C0]/70 dark:border-[#223344]">
              <div className="flex items-center space-x-2">
                <FolderInput size={17} className="text-[#395060] dark:text-[#7EAAD0]" />
                <h3 className="text-sm font-semibold text-[#1C2B36] dark:text-[#E8EEF3]">
                  {areAllSelectedChecklists
                    ? `Move ${selectedNoteIds.length} ${selectedNoteIds.length === 1 ? 'Checklist' : 'Checklists'} To`
                    : areAllSelectedNotes
                    ? `Move ${selectedNoteIds.length} ${selectedNoteIds.length === 1 ? 'Note' : 'Notes'} To`
                    : `Move ${selectedNoteIds.length} Items To Folder`}
                </h3>
              </div>
              <button
                onClick={() => setShowMovePicker(false)}
                className="text-xs font-semibold text-apple-yellow hover:text-apple-yellowHover dark:text-[#7EAAD0] dark:hover:text-[#9DC3E6] py-1 px-2 rounded-lg transition-colors"
              >
                Cancel
              </button>
            </div>

            {/* Folder choices */}
            <div className="p-3 space-y-3 overflow-y-auto">
              <div className="bg-[#FAF6EF] dark:bg-[#1C2733] rounded-xl overflow-hidden shadow-xs divide-y divide-[#DFD3C0]/50 dark:divide-[#223344]">
                <NewFolderRow onCreate={handleCreateFolderAndMove} />

                {/* Notes (Default section): Only visible when moving normal notes */}
                {!hasSelectedChecklist && (
                  <button
                    onClick={() => {
                      moveSelectedNotesToFolder('default');
                      setShowMovePicker(false);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-[#1C2B36] dark:text-[#E8EEF3] hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors text-left"
                  >
                    <div className="flex items-center space-x-2.5">
                      <div className="w-6 h-6 rounded-md bg-[#E8F1F7] dark:bg-[#203448] text-[#213A50] dark:text-[#7EAAD0] flex items-center justify-center shrink-0">
                        <Folder size={14} />
                      </div>
                      <span className="font-medium">Notes</span>
                    </div>
                    {selectedNotesList.length > 0 &&
                      selectedNotesList.every((n: Note) => n.folderId === 'default' || !n.folderId) && (
                        <span className="text-[10px] text-neutral-400">Current</span>
                      )}
                  </button>
                )}

                {/* Checklists section: Only visible when moving checklists */}
                {!hasSelectedNormalNote && (
                  <button
                    onClick={() => {
                      moveSelectedNotesToFolder('checklists');
                      setShowMovePicker(false);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-[#1C2B36] dark:text-[#E8EEF3] hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors text-left"
                  >
                    <div className="flex items-center space-x-2.5">
                      <div className="w-6 h-6 rounded-md bg-[#E8F1F7] dark:bg-[#203448] text-[#213A50] dark:text-[#7EAAD0] flex items-center justify-center shrink-0">
                        <ListTodo size={14} />
                      </div>
                      <span className="font-medium">Checklists</span>
                    </div>
                    {selectedNotesList.length > 0 &&
                      selectedNotesList.every((n: Note) => n.folderId === 'checklists') && (
                        <span className="text-[10px] text-neutral-400">Current</span>
                      )}
                  </button>
                )}

                {/* Custom folders: Can receive both notes and checklists */}
                {folders.map(f => (
                  <button
                    key={f.id}
                    onClick={() => {
                      moveSelectedNotesToFolder(f.id);
                      setShowMovePicker(false);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors text-left"
                  >
                    <div className="flex items-center space-x-2.5 truncate pr-2">
                      <div className="w-6 h-6 rounded-md bg-[#E8F1F7] dark:bg-[#203448] text-[#213A50] dark:text-[#7EAAD0] flex items-center justify-center shrink-0">
                        <Folder size={14} />
                      </div>
                      <span className="font-medium truncate">{f.name}</span>
                    </div>
                    {selectedNotesList.length > 0 &&
                      selectedNotesList.every((n: Note) => n.folderId === f.id) && (
                        <span className="text-[10px] text-neutral-400">Current</span>
                      )}
                  </button>
                ))}

                {hasSelectedChecklist && hasSelectedNormalNote && folders.length === 0 && (
                  <div className="p-4 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    Notes and checklists cannot be moved into each other&apos;s library. Create a folder first to organize them together.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

