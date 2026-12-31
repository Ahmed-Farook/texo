import React from 'react';
import { Pin, Trash2, RotateCcw, Check, Lock, Shapes, ListTodo } from 'lucide-react';
import { Note, ViewMode } from '../../types/note';
import { formatListDate } from '../../utils/dateUtils';
import { useNotes } from '../../store/NotesContext';
import { noteKind } from '../../utils/lockedNote';
import { isChecklistNote } from '../../utils/storage';
import { useNoteGestures } from './useNoteGestures';
import { SwipeActions } from './SwipeActions';

interface NoteCardProps {
  note: Note;
  isSelected: boolean;
  viewMode: ViewMode;
}

export const NoteCard: React.FC<NoteCardProps> = ({ note, isSelected, viewMode }) => {
  const {
    togglePinNote,
    deleteNote,
    restoreNote,
    unlockedNoteIds,
    widgetPinnedNoteId,
  } = useNotes();

  const { isSelectionMode, isChecked, swipeOffset, isSwiping, holdHandlers, swipeHandlers } = useNoteGestures(note);

  const handlePin = (e: React.MouseEvent) => {
    e.stopPropagation();
    togglePinNote(note.id);
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    deleteNote(note.id);
  };

  const handleRestore = (e: React.MouseEvent) => {
    e.stopPropagation();
    restoreNote(note.id);
  };

  if (viewMode === 'gallery') {
    return (
      <div
        {...holdHandlers}
        className={`group relative flex flex-col justify-between p-3.5 rounded-xl border transition-all cursor-pointer select-none aspect-[4/3] active:scale-[0.98] ${
          isSelectionMode
            ? isChecked
              ? 'border-2 border-apple-yellow dark:border-[#7EAAD0] bg-apple-yellowLight dark:bg-[#203448] shadow-sm'
              : 'border-[#DFD3C0] dark:border-[#223344] bg-[#FAF6EF] dark:bg-[#1C2733] hover:border-[#C2B5A1] dark:hover:border-[#354E66]'
            : isSelected
            ? 'border-2 border-apple-yellow dark:border-[#7EAAD0] bg-apple-yellowLight dark:bg-[#203448] shadow-sm'
            : 'border-[#DFD3C0] dark:border-[#223344] bg-[#FAF6EF] dark:bg-[#1C2733] hover:border-[#C2B5A1] dark:hover:border-[#354E66] shadow-[0_1px_3px_rgba(0,0,0,0.05)]'
        }`}
      >
        <div className="space-y-1.5 overflow-hidden">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-1.5 truncate pr-1">
              {isSelectionMode && (
                <div className="shrink-0">
                  {isChecked ? (
                    <div className="w-4 h-4 rounded-full bg-apple-yellow dark:bg-[#345A7D] flex items-center justify-center text-white shadow-xs">
                      <Check size={10} strokeWidth={3} />
                    </div>
                  ) : (
                    <div className="w-4 h-4 rounded-full border-2 border-neutral-300 dark:border-neutral-600 bg-white/60 dark:bg-neutral-800/60" />
                  )}
                </div>
              )}
              <h4 className="font-semibold text-xs text-neutral-900 dark:text-neutral-100 truncate">
                {note.title || 'New Note'}
              </h4>
              {widgetPinnedNoteId === note.id && (
                <span title="Pinned to Home Screen Widget" className="shrink-0 ml-1">
                  <ListTodo size={12} className="text-apple-yellow dark:text-[#E5A93C]" />
                </span>
              )}
            </div>
            {/* Gallery Pin Button: Single button for both pinning and unpinning */}
            {!note.isTrash && (
              <button
                onClick={handlePin}
                title={note.isPinned ? 'Unpin note' : 'Pin note'}
                className={`p-1 rounded hover:scale-110 active:scale-95 transition-all shrink-0 ${
                  note.isPinned
                    ? 'text-apple-yellow dark:text-[#7EAAD0]'
                    : 'hidden md:inline-flex opacity-0 group-hover:opacity-100 text-neutral-400 hover:text-apple-yellow dark:hover:text-[#7EAAD0]'
                }`}
              >
                <Pin
                  size={15}
                  className={note.isPinned ? 'fill-apple-yellow dark:fill-[#7EAAD0] text-apple-yellow dark:text-[#7EAAD0]' : ''}
                />
              </button>
            )}
          </div>
          <p className="text-[11px] text-[#485B6D] dark:text-[#A0B5C8] line-clamp-3 leading-relaxed">
            {note.isLocked ? 'Locked note' : note.plainTextPreview || 'No additional text'}
          </p>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[#DFD3C0]/50 dark:border-[#223344] text-[10px] text-[#6E7E8E] dark:text-[#8299AD] font-normal">
          <span>{formatListDate(note.updatedAt)}</span>
          {/* Desktop-only hover actions */}
          <div className="hidden md:flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
            {note.isTrash ? (
              <button
                onClick={handleRestore}
                title="Restore note"
                className="p-1 rounded hover:scale-110 active:scale-95 hover:text-green-500 text-neutral-400 transition-all"
              >
                <RotateCcw size={15} />
              </button>
            ) : (
              <button
                onClick={handleDelete}
                title="Delete note"
                className="p-1 rounded hover:scale-110 active:scale-95 hover:text-red-500 text-neutral-400 transition-all"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Standard List View Card (Apple Notes style with mobile swipe actions)
  return (
    <div className="relative overflow-hidden rounded-xl">
      <SwipeActions note={note} offset={swipeOffset} />

      {/* Foreground Note Card */}
      <div
        {...swipeHandlers}
        style={{
          transform: `translateX(${swipeOffset}px)`,
          transition: isSwiping ? 'none' : 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)',
        }}
        className={`group relative px-3 py-2.5 rounded-xl transition-colors cursor-pointer select-none active:scale-[0.99] flex items-center border ${
          isSelectionMode
            ? isChecked
              ? 'border-2 border-apple-yellow dark:border-[#7EAAD0] bg-apple-yellowLight dark:bg-[#203448] shadow-xs text-neutral-900 dark:text-[#E8EEF3]'
              : 'border-2 border-transparent bg-[#F6EFE4] dark:bg-[#16202A] hover:bg-[#EBE2D3] dark:hover:bg-[#202D3A] text-neutral-900 dark:text-neutral-100'
            : isSelected
            ? 'border-transparent bg-apple-yellow dark:bg-[#253D56] text-white shadow-sm'
            : 'border-transparent bg-[#F6EFE4] dark:bg-[#16202A] hover:bg-[#EBE2D3] dark:hover:bg-[#202D3A] text-[#1C2B36] dark:text-[#E8EEF3]'
        }`}
      >
      {/* Checkbox circle when in multi-select mode */}
      {isSelectionMode && (
        <div className="mr-3 shrink-0 flex items-center justify-center">
          {isChecked ? (
            <div className="w-5 h-5 rounded-full bg-apple-yellow dark:bg-[#345A7D] flex items-center justify-center text-white shadow-xs">
              <Check size={12} strokeWidth={3} />
            </div>
          ) : (
            <div className="w-5 h-5 rounded-full border-2 border-[#DFD3C0] dark:border-[#223344] bg-[#FAF6EF]/60 dark:bg-[#1C2733]/60" />
          )}
        </div>
      )}

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-0.5">
          <div className="flex items-center space-x-1.5 min-w-0 pr-2">
            {noteKind(note) === 'whiteboard' && (
              <Shapes size={13} aria-label="Whiteboard" className="shrink-0 opacity-70" />
            )}
            {note.isLocked && (
              <Lock
                size={12}
                className={`shrink-0 ${
                  !isSelectionMode && isSelected
                    ? 'text-white'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              />
            )}
            <h4
              className={`font-semibold text-xs leading-snug truncate ${
                !isSelectionMode && isSelected ? 'text-white' : 'text-[#1C2B36] dark:text-[#E8EEF3]'
              }`}
            >
              {note.title || 'New Note'}
            </h4>
          </div>
          <div className="flex items-center space-x-1 shrink-0">
            {/* Desktop-only hover actions (hidden on mobile to prevent misclicks) */}
            <div
              className={`hidden md:flex items-center opacity-0 group-hover:opacity-100 transition-opacity ${
                !isSelectionMode && isSelected ? 'text-white' : 'text-neutral-400'
              }`}
            >
              {note.isTrash ? (
                <button
                  onClick={handleRestore}
                  title="Restore note"
                  className="p-1 hover:scale-110 active:scale-95 hover:text-green-500 transition-all"
                >
                  <RotateCcw size={15} />
                </button>
              ) : (
                <button
                  onClick={handleDelete}
                  title="Delete note"
                  className="p-1 hover:scale-110 active:scale-95 hover:text-red-500 transition-all"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>

            {/* Pin Button: Single button for both pinning and unpinning */}
            {!note.isTrash && (
              <button
                onClick={handlePin}
                title={note.isPinned ? 'Unpin note' : 'Pin note'}
                className={`p-1 rounded hover:scale-110 active:scale-95 transition-all ${
                  note.isPinned
                    ? !isSelectionMode && isSelected
                      ? 'text-white'
                      : 'text-apple-yellow dark:text-[#7EAAD0]'
                    : `hidden md:inline-flex opacity-0 group-hover:opacity-100 ${
                        !isSelectionMode && isSelected
                          ? 'text-white/80 hover:text-white'
                          : 'text-[#8A9BA8] dark:text-[#6E8092] hover:text-apple-yellow dark:hover:text-[#7EAAD0]'
                      }`
                }`}
              >
                <Pin
                  size={15}
                  className={
                    note.isPinned
                      ? !isSelectionMode && isSelected
                        ? 'fill-white text-white'
                        : 'fill-apple-yellow text-apple-yellow dark:fill-[#7EAAD0] dark:text-[#7EAAD0]'
                      : ''
                  }
                />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-baseline space-x-1.5 text-[11px] leading-4 overflow-hidden">
          <span
            className={`shrink-0 font-normal ${
              !isSelectionMode && isSelected
                ? 'text-white/70'
                : 'text-[#6E7E8E] dark:text-[#8299AD]'
            }`}
          >
            {formatListDate(note.updatedAt)}
          </span>
          <span
            className={`truncate ${
              !isSelectionMode && isSelected
                ? 'text-white/75'
                : 'text-[#485B6D] dark:text-[#A0B5C8]'
            } ${note.isLocked && !unlockedNoteIds.has(note.id) ? 'italic opacity-85' : ''}`}
          >
            {(() => {
              if (note.isLocked) {
                return unlockedNoteIds.has(note.id) ? 'Unlocked' : 'Locked note';
              }
              const isChecklist = isChecklistNote(note);
              if (isChecklist) {
                const totalTasks = (note.content?.match(/data-type="taskItem"/g) || []).length;
                const completedTasks = (note.content?.match(/data-checked="true"/g) || []).length;
                if (totalTasks > 0) {
                  return `✓ ${completedTasks}/${totalTasks} completed`;
                }
              }
              return note.plainTextPreview || 'No additional text';
            })()}
          </span>
        </div>
      </div>
    </div>
  </div>
);
};

