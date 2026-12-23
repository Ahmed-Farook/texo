import React, { useState, useRef } from 'react';
import { Pin, Trash2, RotateCcw, Check, Lock, Shapes, ListTodo } from 'lucide-react';
import { Note, ViewMode } from '../../types/note';
import { formatListDate } from '../../utils/dateUtils';
import { useNotes } from '../../store/NotesContext';
import { triggerHaptic } from '../../utils/haptics';
import { noteKind } from '../../utils/lockedNote';
import { isChecklistNote } from '../../utils/storage';

const PHONE_PREVIEW_LENGTH = 32;

/** The first few words, so the phone list stays easy to scan */
const shortPreview = (text: string): string => {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= PHONE_PREVIEW_LENGTH) return clean;
  const cut = clean.slice(0, PHONE_PREVIEW_LENGTH + 1);
  const lastSpace = cut.lastIndexOf(' ');
  // One very long word (a link, or a language without spaces) is cut where it is
  const short = lastSpace > PHONE_PREVIEW_LENGTH / 2 ? cut.slice(0, lastSpace) : Array.from(cut).slice(0, -1).join('');
  return `${short.replace(/[\s.,;:!?…-]+$/, '')}…`;
};

interface NoteCardProps {
  note: Note;
  isSelected: boolean;
  viewMode: ViewMode;
}

export const NoteCard: React.FC<NoteCardProps> = ({ note, isSelected, viewMode }) => {
  const {
    setActiveNoteId,
    togglePinNote,
    deleteNote,
    restoreNote,
    isSelectionMode,
    selectedNoteIds,
    toggleSelectNote,
    enterSelectionMode,
    unlockedNoteIds,
    widgetPinnedNoteId,
  } = useNotes();

  const isChecked = selectedNoteIds.includes(note.id);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressRef = useRef(false);

  // Mobile Touch Swipe Gesture State
  const [swipeOffset, setSwipeOffset] = useState(0);
  const swipeOffsetRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const isSwipingRef = useRef(false);
  const hasTriggeredHapticRef = useRef(false);

  const startLongPress = () => {
    isLongPressRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      triggerHaptic();
      enterSelectionMode(note.id);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isSelectionMode) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isSwipingRef.current = false;
    hasTriggeredHapticRef.current = false;
    startLongPress();
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isSelectionMode || touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.touches[0].clientX - touchStartXRef.current;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // If scrolling vertically, let the parent scroll view handle it without triggering horizontal swipe
    if (!isSwipingRef.current && absY > 8 && absY * 1.3 > absX) {
      cancelLongPress();
      return;
    }

    // Require deliberate horizontal movement (at least 18px and dominant over vertical) to start swipe
    if (!isSwipingRef.current && absX > 18 && absX > absY * 1.5) {
      isSwipingRef.current = true;
      cancelLongPress();
    }

    if (isSwipingRef.current) {
      cancelLongPress();
      // Allow sliding across the entire note box (just like in Apple Notes)
      const sign = dx > 0 ? 1 : -1;
      const clamped = sign * Math.min(340, absX);

      // Trigger a subtle tactile haptic pulse exactly when crossing the full-swipe threshold (180px)
      const FULL_SWIPE_THRESHOLD = 180;
      if (Math.abs(clamped) >= FULL_SWIPE_THRESHOLD && !hasTriggeredHapticRef.current) {
        hasTriggeredHapticRef.current = true;
        triggerHaptic();
      } else if (Math.abs(clamped) < FULL_SWIPE_THRESHOLD) {
        hasTriggeredHapticRef.current = false;
      }

      swipeOffsetRef.current = clamped;
      setSwipeOffset(clamped);
    }
  };

  const handleTouchEnd = () => {
    cancelLongPress();
    const currentOffset = swipeOffsetRef.current;
    const wasSwiping = isSwipingRef.current;

    touchStartXRef.current = null;
    touchStartYRef.current = null;
    swipeOffsetRef.current = 0;
    hasTriggeredHapticRef.current = false;

    // Full swipe threshold: only delete or pin when swiped from one end to another (180px)
    const FULL_SWIPE_THRESHOLD = 180;

    if (wasSwiping) {
      if (currentOffset < -FULL_SWIPE_THRESHOLD) {
        // Swiped from right to left end: Delete note
        triggerHaptic();
        deleteNote(note.id);
      } else if (currentOffset > FULL_SWIPE_THRESHOLD) {
        // Swiped from left to right end: Pin or restore
        triggerHaptic();
        if (note.isTrash) {
          restoreNote(note.id);
        } else {
          togglePinNote(note.id);
        }
      }
    }

    setSwipeOffset(0);
    setTimeout(() => {
      isSwipingRef.current = false;
    }, 120);
  };

  const handleClick = (e: React.MouseEvent) => {
    if (isLongPressRef.current) {
      isLongPressRef.current = false;
      return;
    }
    if (isSelectionMode) {
      e.stopPropagation();
      toggleSelectNote(note.id);
    } else {
      setActiveNoteId(note.id);
    }
  };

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
        onClick={handleClick}
        onTouchStart={startLongPress}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
        onContextMenu={(e) => {
          if (!isSelectionMode) {
            e.preventDefault();
            enterSelectionMode(note.id);
          }
        }}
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
      {/* Swipe reveal background actions: Solid full-width background matching Apple Notes */}
      {swipeOffset !== 0 && (
        <div
          className={`absolute inset-0 flex items-center rounded-xl overflow-hidden pointer-events-none select-none transition-colors ${
            swipeOffset > 0
              ? note.isTrash
                ? 'bg-emerald-700 dark:bg-emerald-800'
                : 'bg-[#213A50] dark:bg-[#2A4763]'
              : 'bg-red-600 dark:bg-red-700'
          }`}
        >
          {/* Swiping Right: Pin / Unpin (or Restore if in trash) */}
          {swipeOffset > 0 && (
            <div className="h-full w-full flex items-center px-5 justify-start text-white">
              <div
                className={`flex items-center space-x-2 transition-transform duration-150 ${
                  Math.abs(swipeOffset) >= 180 ? 'scale-110 font-bold' : 'scale-100 font-medium'
                }`}
              >
                {note.isTrash ? (
                  <>
                    <RotateCcw size={17} className="stroke-[2.5]" />
                    <span className="text-xs tracking-wide">
                      {Math.abs(swipeOffset) >= 180 ? 'Release to Restore' : 'Restore'}
                    </span>
                  </>
                ) : (
                  <>
                    <Pin
                      size={17}
                      className={
                        note.isPinned
                          ? 'stroke-[2.5]'
                          : 'fill-white stroke-[2.5]'
                      }
                    />
                    <span className="text-xs tracking-wide">
                      {Math.abs(swipeOffset) >= 180
                        ? note.isPinned
                          ? 'Release to Unpin'
                          : 'Release to Pin'
                        : note.isPinned
                        ? 'Unpin'
                        : 'Pin'}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Swiping Left: Delete */}
          {swipeOffset < 0 && (
            <div className="h-full w-full flex items-center px-5 justify-end text-white">
              <div
                className={`flex items-center space-x-2 transition-transform duration-150 ${
                  Math.abs(swipeOffset) >= 180 ? 'scale-110 font-bold' : 'scale-100 font-medium'
                }`}
              >
                <span className="text-xs tracking-wide">
                  {Math.abs(swipeOffset) >= 180 ? 'Release to Delete' : 'Delete'}
                </span>
                <Trash2 size={17} className="stroke-[2.5]" />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Foreground Note Card */}
      <div
        onClick={handleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          transform: `translateX(${swipeOffset}px)`,
          transition: isSwipingRef.current ? 'none' : 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)',
        }}
        onContextMenu={(e) => {
          if (!isSelectionMode) {
            e.preventDefault();
            enterSelectionMode(note.id);
          }
        }}
        className={`group relative px-2 md:px-3 py-2.5 rounded-xl transition-colors cursor-pointer select-none active:scale-[0.99] flex items-center border ${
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
        <div className="flex items-center justify-between mb-[7px] md:mb-0.5">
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
              className={`font-semibold text-sm leading-5 md:text-xs md:leading-snug truncate ${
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

            {/* On phones the time sits here, away from the preview */}
            <span
              className={`md:hidden pl-1 text-xs whitespace-nowrap ${
                !isSelectionMode && isSelected ? 'text-white/70' : 'text-[#5A6E82] dark:text-[#8AA0B4]'
              }`}
            >
              {formatListDate(note.updatedAt)}
            </span>
          </div>
        </div>

        <div className="flex items-baseline md:space-x-1.5 text-xs md:text-[11px] overflow-hidden">
          <span
            className={`hidden md:inline shrink-0 font-normal ${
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
              if (!note.plainTextPreview) return 'No additional text';
              return (
                <>
                  <span className="md:hidden">{shortPreview(note.plainTextPreview)}</span>
                  <span className="hidden md:inline">{note.plainTextPreview}</span>
                </>
              );
            })()}
          </span>
        </div>
      </div>
    </div>
  </div>
);
};

