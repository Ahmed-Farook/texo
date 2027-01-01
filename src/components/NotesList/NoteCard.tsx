import React from 'react';
import { ListTodo, Lock, Pin, RotateCcw, Shapes, Trash2 } from 'lucide-react';
import { Note, ViewMode } from '../../types/note';
import { formatShortDate } from '../../utils/dateUtils';
import { useNotes } from '../../store/NotesContext';
import { noteKind } from '../../utils/lockedNote';
import { parseChecklist } from '../../utils/checklistHtml';
import { BoardPreview } from '../Mobile/BoardPreview';
import { ProgressRing, SelectMark, usePreview } from '../Mobile/MobileNoteCard';
import { useNoteGestures } from './useNoteGestures';
import { SwipeActions } from './SwipeActions';

interface NoteCardProps {
  note: Note;
  isSelected: boolean;
  viewMode: ViewMode;
  /** Checklists: how far along each list is */
  showProgress?: boolean;
}

const mutedClass = 'text-kyoto-muted dark:text-kyoto-mutedDark';
const openClass = 'bg-kyoto-lift dark:bg-kyoto-liftDark text-white';

/** Pin and delete (or restore), shown in place of the date while the mouse is over a note */
const HoverActions: React.FC<{ note: Note; className?: string }> = ({ note, className = '' }) => {
  const { togglePinNote, deleteNote, restoreNote } = useNotes();
  const action = (title: string, Icon: typeof Pin, run: (id: string) => void, isFilled = false) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        run(note.id);
      }}
      className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/15 active:scale-95 transition"
    >
      <Icon size={14} fill={isFilled ? 'currentColor' : 'none'} />
    </button>
  );
  return (
    <span className={`flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${className}`}>
      {note.isTrash ? (
        action('Restore note', RotateCcw, restoreNote)
      ) : (
        <>
          {action('Delete note', Trash2, deleteNote)}
          {action(note.isPinned ? 'Unpin note' : 'Pin note', Pin, togglePinNote, note.isPinned)}
        </>
      )}
    </span>
  );
};

/** One note in the computer's list: a row in a card, or a tile in the gallery. */
export const NoteCard: React.FC<NoteCardProps> = ({ note, isSelected, viewMode, showProgress }) => {
  const { widgetPinnedNoteId, searchQuery } = useNotes();
  const { isSelectionMode, isChecked, swipeOffset, isSwiping, holdHandlers, swipeHandlers } = useNoteGestures(note);
  const preview = usePreview(note);
  const isBoard = noteKind(note) === 'whiteboard';
  const isOpen = isSelected && !isSelectionMode;
  const muted = isOpen ? 'text-[#C3D2DF]' : mutedClass;
  const selectProps = {
    role: isSelectionMode ? 'checkbox' : undefined,
    'aria-checked': isSelectionMode ? isChecked : undefined,
    'aria-current': isOpen ? ('true' as const) : undefined,
  };

  if (viewMode === 'gallery') {
    return (
      <div
        {...holdHandlers}
        {...selectProps}
        className={`group relative min-w-0 rounded-[20px] flex flex-col select-none cursor-pointer transition-colors ${
          isBoard ? 'p-1.5 pb-2.5' : 'p-3 h-[112px]'
        } ${isOpen ? openClass : 'bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark'} ${
          isSelectionMode && isChecked ? 'ring-2 ring-apple-yellow dark:ring-[#A8CEF0]' : ''
        }`}
      >
        {isBoard &&
          (note.isLocked ? (
            <div className={`aspect-[4/3] rounded-[15px] flex items-center justify-center bg-[#F4EDE0] dark:bg-[#141D27] ${mutedClass}`}>
              <Lock size={20} strokeWidth={1.6} />
            </div>
          ) : (
            <BoardPreview value={note.drawingStrokes} />
          ))}
        {isSelectionMode && (
          <span className="absolute top-2.5 right-2.5 rounded-full bg-kyoto-card dark:bg-kyoto-cardDark">
            <SelectMark isChecked={isChecked} />
          </span>
        )}
        <h4 className={`truncate text-[13px] leading-[18px] font-semibold ${isBoard ? 'mt-2 px-1' : isSelectionMode ? 'pr-7' : ''}`}>
          {note.title || (isBoard ? 'Whiteboard' : 'New Note')}
        </h4>
        {!isBoard && <p className={`mt-0.5 line-clamp-3 break-words text-xs leading-4 ${muted}`}>{preview}</p>}
        <div className={`relative flex items-center gap-1.5 text-[11px] leading-4 ${isBoard ? 'mt-0.5 px-1' : 'mt-auto pt-1'} ${muted}`}>
          {note.isPinned && !note.isTrash && <Pin size={11} fill="currentColor" aria-label="Pinned" className="shrink-0" />}
          {note.isLocked && !isBoard && <Lock size={11} aria-label="Locked" className="shrink-0" />}
          <span className="truncate">{formatShortDate(note.updatedAt)}</span>
          {!isSelectionMode && <HoverActions note={note} className="absolute right-0 -bottom-1" />}
        </div>
      </div>
    );
  }

  const tasks = showProgress && !note.isLocked ? parseChecklist(note.content).tasks : [];
  const done = tasks.filter((t) => t.checked).length;
  const next = tasks.find((t) => !t.checked);

  return (
    <div className="relative overflow-hidden border-b last:border-b-0 border-kyoto-line dark:border-kyoto-lineDark">
      <SwipeActions note={note} offset={swipeOffset} />
      <div
        {...swipeHandlers}
        {...selectProps}
        style={{
          transform: swipeOffset ? `translateX(${swipeOffset}px)` : undefined,
          transition: isSwiping ? 'none' : 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)',
        }}
        className={`group relative px-3.5 py-2.5 flex items-center gap-2.5 select-none cursor-pointer ${
          isOpen
            ? openClass
            : `text-kyoto-ink dark:text-kyoto-inkDark hover:bg-[#F5EEE1] dark:hover:bg-[#223040] ${
                swipeOffset ? 'bg-kyoto-card dark:bg-kyoto-cardDark' : isSelectionMode && isChecked ? 'bg-[#F5EEE1] dark:bg-[#223040]' : ''
              }`
        }`}
      >
        {isSelectionMode && <SelectMark isChecked={isChecked} />}
        {!isSelectionMode && tasks.length > 0 && <ProgressRing done={done} total={tasks.length} size={30} isOnDark={isOpen} />}
        <div className="flex-1 min-w-0 space-y-0.5">
          <div className="relative flex items-center justify-between gap-2.5">
            <h4 className={`min-w-0 truncate text-[13px] leading-[18px] font-semibold ${isSelectionMode ? '' : 'group-hover:pr-4'}`}>
              {note.title || 'New Note'}
            </h4>
            <span className={`shrink-0 flex items-center gap-1.5 text-[11px] transition-opacity ${isSelectionMode ? '' : 'group-hover:opacity-0'} ${muted}`}>
              {widgetPinnedNoteId === note.id && <ListTodo size={12} aria-label="Shown in the widget" />}
              {/* Otherwise it's already under Pinned */}
              {note.isPinned && !note.isTrash && searchQuery.trim() && <Pin size={11} fill="currentColor" aria-label="Pinned" />}
              {isBoard && <Shapes size={12} aria-label="Whiteboard" />}
              {note.isLocked && <Lock size={11} aria-label="Locked" />}
              {tasks.length > 0 ? `${done} of ${tasks.length}` : formatShortDate(note.updatedAt)}
            </span>
            {!isSelectionMode && <HoverActions note={note} className="absolute -right-1 -top-[3px]" />}
          </div>
          <p className={`truncate text-xs leading-4 ${muted}`}>
            {tasks.length > 0 ? (next ? `Next: ${next.text}` : 'All done') : preview}
          </p>
        </div>
      </div>
    </div>
  );
};
