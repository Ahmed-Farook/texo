import React, { useEffect, useRef } from 'react';
import { FileText, ListTodo, Plus, Search, Shapes, X } from 'lucide-react';
import type { Note } from '../../types/note';
import { useAuth } from '../../store/AuthContext';
import { useNotes } from '../../store/NotesContext';
import { DateBucket, getDateBucket, isEditedToday } from '../../utils/dateUtils';
import { isSealedNote } from '../../utils/lockedNote';
import { parseChecklist } from '../../utils/checklistHtml';
import { MobilePageHeader, roundButtonClass, SearchButton, SectionHeading, SettingsButton } from './MobilePageHeader';
import { cardClass, MobileBoardTile, MobileNoteRow, MobilePinnedCard } from './MobileNoteCard';
import { CurrentChecklist } from './CurrentChecklist';

interface MobileNotesProps {
  isSearchOpen: boolean;
  onSearchOpenChange: (open: boolean) => void;
  onBackToFolders?: () => void;
  onOpenSettings: () => void;
  hasUpdate?: boolean;
  /** Warnings the computer's list shows too */
  notices?: React.ReactNode;
}

const BUCKETS: [DateBucket, string][] = [
  ['Today', 'Today'],
  ['Yesterday', 'Yesterday'],
  ['Previous 7 Days', 'Earlier this week'],
  ['Older', 'Older'],
];

const count = (n: number, name: string) => `${n} ${name}${n === 1 ? '' : 's'}`;

/** The phone's Notes, Checklists, Whiteboards, folder and Recently Deleted pages. */
export const MobileNotes: React.FC<MobileNotesProps> = ({
  isSearchOpen,
  onSearchOpenChange,
  onBackToFolders,
  onOpenSettings,
  hasUpdate,
  notices,
}) => {
  const {
    filteredNotes,
    pinnedNotes,
    unpinnedNotes,
    searchQuery,
    setSearchQuery,
    selectedFolderId,
    folders,
    isSelectionMode,
    enterSelectionMode,
    createNote,
    unreadableCount,
  } = useNotes();
  const { user, syncStatus } = useAuth();
  const searchRef = useRef<HTMLInputElement>(null);

  const isTrash = selectedFolderId === 'trash';
  const isChecklists = selectedFolderId === 'checklists';
  const isWhiteboards = selectedFolderId === 'whiteboards';
  const folder = folders.find((f) => f.id === selectedFolderId && f.id !== 'default');
  const isSearching = searchQuery.trim().length > 0;
  const showSearch = (isSearchOpen || isSearching) && !isSelectionMode;

  // Only when search was just opened: coming back from a found note shouldn't bring up the keyboard
  useEffect(() => {
    if (isSearchOpen) searchRef.current?.focus();
  }, [isSearchOpen]);

  const select = filteredNotes.length > 0 && !isSelectionMode ? { label: 'Select', onClick: () => enterSelectionMode() } : undefined;

  const subtitle = (): string => {
    const total = filteredNotes.length;
    if (isWhiteboards) return count(total, 'board');
    if (isChecklists) {
      if (total === 0) return 'No lists yet';
      const left = filteredNotes
        .filter((n) => !n.isLocked && !isSealedNote(n))
        .reduce((sum, n) => sum + parseChecklist(n.content).tasks.filter((t) => !t.checked).length, 0);
      return left === 0 ? 'All done' : `${count(left, 'task')} left`;
    }
    const today = filteredNotes.filter((n) => isEditedToday(n.updatedAt)).length;
    if (!isTrash && !folder && today > 0) return `${today} edited today`;
    return count(total, 'note');
  };

  const rows = (notes: Note[], showProgress = false) => (
    <div className={cardClass}>
      {notes.map((note) => (
        <MobileNoteRow key={note.id} note={note} showProgress={showProgress} />
      ))}
    </div>
  );

  const group = (title: string, content: React.ReactNode, isFirst: boolean) => (
    <section key={title} className="space-y-2.5">
      <SectionHeading action={isFirst ? select : undefined}>{title}</SectionHeading>
      {content}
    </section>
  );

  const groups = (): React.ReactNode => {
    if (isSearching) return group(count(filteredNotes.length, 'result'), rows(filteredNotes), true);
    if (isWhiteboards) {
      return group(
        'Recent',
        <div className="grid grid-cols-2 gap-2.5">
          {[...pinnedNotes, ...unpinnedNotes].map((note) => (
            <MobileBoardTile key={note.id} note={note} />
          ))}
        </div>,
        true
      );
    }
    if (isChecklists) {
      const all = [...pinnedNotes, ...unpinnedNotes];
      const current = isSelectionMode ? undefined : all.find((n) => !n.isLocked);
      const others = all.filter((n) => n !== current);
      return (
        <>
          {current && <CurrentChecklist key={current.id} note={current} />}
          {others.length > 0 && group(current ? 'Other lists' : 'Your lists', rows(others, true), true)}
        </>
      );
    }
    const dated = BUCKETS.map(([bucket, label]) => ({
      label,
      notes: unpinnedNotes.filter((n) => getDateBucket(n.updatedAt) === bucket),
    })).filter((g) => g.notes.length > 0);
    const isScrolling = pinnedNotes.length > 2;
    return (
      <>
        {pinnedNotes.length > 0 &&
          group(
            'Pinned',
            isSelectionMode ? (
              rows(pinnedNotes)
            ) : (
              <div className={`flex gap-2.5 ${isScrolling ? '-mx-4 px-4 overflow-x-auto no-scrollbar' : ''}`}>
                {pinnedNotes.map((note, i) => (
                  <MobilePinnedCard key={note.id} note={note} isFirst={i === 0} isScrolling={isScrolling} />
                ))}
              </div>
            ),
            true
          )}
        {dated.map((g, i) => group(g.label, rows(g.notes), i === 0 && pinnedNotes.length === 0))}
      </>
    );
  };

  const EmptyIcon = isChecklists ? ListTodo : isWhiteboards ? Shapes : FileText;

  return (
    <div
      className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 flex flex-col gap-[22px] ${
        isSelectionMode ? 'pb-6' : 'pb-28'
      }`}
    >
      {showSearch ? (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search size={18} className="absolute left-3.5 top-[13px] text-kyoto-muted dark:text-kyoto-mutedDark pointer-events-none" />
            <input
              ref={searchRef}
              type="text"
              enterKeyHint="search"
              placeholder="Search all notes..."
              value={searchQuery}
              onChange={(e) => {
                onSearchOpenChange(true);
                setSearchQuery(e.target.value);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="w-full h-11 pl-10 pr-4 rounded-full text-base bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark placeholder-kyoto-muted dark:placeholder-kyoto-mutedDark"
            />
          </div>
          <button
            type="button"
            aria-label="Close search"
            onClick={() => {
              setSearchQuery('');
              onSearchOpenChange(false);
            }}
            className={roundButtonClass}
          >
            <X size={20} strokeWidth={1.8} />
          </button>
        </div>
      ) : (
        !isSelectionMode && (
          <MobilePageHeader
            title={isTrash ? 'Recently Deleted' : isChecklists ? 'Checklists' : isWhiteboards ? 'Whiteboards' : folder?.name || 'Notes'}
            subtitle={subtitle()}
            onBack={isTrash || folder ? onBackToFolders : undefined}
            backLabel="Back to folders"
          >
            <SearchButton onClick={() => onSearchOpenChange(true)} />
            <SettingsButton onClick={onOpenSettings} hasUpdate={hasUpdate} hasSyncProblem={Boolean(user) && syncStatus === 'error'} />
          </MobilePageHeader>
        )
      )}

      {notices}

      {filteredNotes.length > 0 ? (
        groups()
      ) : (
        <div className="flex-1 min-h-[180px] flex flex-col items-center justify-center text-center gap-3 text-kyoto-ink dark:text-kyoto-inkDark">
          <EmptyIcon size={34} strokeWidth={1.2} className="text-kyoto-muted dark:text-kyoto-mutedDark" />
          <p className="text-[15px] font-medium">
            {isSearching
              ? `No notes matching "${searchQuery.trim()}"`
              : isTrash
              ? 'Nothing deleted'
              : unreadableCount > 0
              ? 'Your notes are still locked'
              : isChecklists
              ? 'No checklists yet'
              : isWhiteboards
              ? 'No whiteboards yet'
              : 'No notes yet'}
          </p>
          {!isSearching && !isTrash && !isSelectionMode && (
            <button
              type="button"
              onClick={() => createNote()}
              className="h-11 px-5 rounded-full flex items-center gap-1.5 text-sm font-semibold bg-kyoto-card dark:bg-kyoto-cardDark active:scale-95 transition-transform"
            >
              <Plus size={16} />
              {isChecklists ? 'Create a checklist' : isWhiteboards ? 'Create a whiteboard' : 'Create a note'}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
