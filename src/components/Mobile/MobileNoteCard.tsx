import React from 'react';
import { Check, Lock, Pin, Shapes } from 'lucide-react';
import type { Note } from '../../types/note';
import { useNotes } from '../../store/NotesContext';
import { formatShortDate } from '../../utils/dateUtils';
import { noteKind } from '../../utils/lockedNote';
import { parseChecklist } from '../../utils/checklistHtml';
import { useNoteGestures } from '../NotesList/useNoteGestures';
import { SwipeActions } from '../NotesList/SwipeActions';
import { BoardPreview } from './BoardPreview';

const PREVIEW_LENGTH = 32;

/** The first few words, so the list stays easy to scan */
const shortPreview = (text: string): string => {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= PREVIEW_LENGTH) return clean;
  const cut = clean.slice(0, PREVIEW_LENGTH + 1);
  const lastSpace = cut.lastIndexOf(' ');
  // One very long word (a link, or a language without spaces) is cut where it is
  const short = lastSpace > PREVIEW_LENGTH / 2 ? cut.slice(0, lastSpace) : Array.from(cut).slice(0, -1).join('');
  return `${short.replace(/[\s.,;:!?…-]+$/, '')}…`;
};

export const usePreview = (note: Note): string => {
  const { unlockedNoteIds } = useNotes();
  if (note.isLocked) return unlockedNoteIds.has(note.id) ? 'Unlocked' : 'Locked';
  if (noteKind(note) === 'checklist') {
    const { tasks } = parseChecklist(note.content);
    if (tasks.length > 0) return `${tasks.filter((t) => t.checked).length} of ${tasks.length} done`;
  }
  return shortPreview(note.plainTextPreview || '') || 'No additional text';
};

export const cardClass = 'rounded-[22px] overflow-hidden bg-kyoto-card dark:bg-kyoto-cardDark';
const mutedClass = 'text-kyoto-muted dark:text-kyoto-mutedDark';

export const SelectMark: React.FC<{ isChecked: boolean }> = ({ isChecked }) => (
  <span
    className={`w-6 h-6 shrink-0 rounded-full border-2 flex items-center justify-center ${
      isChecked
        ? 'bg-apple-yellow border-apple-yellow dark:bg-[#A8CEF0] dark:border-[#A8CEF0] text-white dark:text-kyoto-pageDark'
        : 'border-[#B5A98F] dark:border-[#4B6075]'
    }`}
  >
    {isChecked && <Check size={13} strokeWidth={3} />}
  </span>
);

/** How much of a checklist is done, as a ring */
export const ProgressRing: React.FC<{ done: number; total: number; size?: number; isOnDark?: boolean }> = ({
  done,
  total,
  size = 40,
  isOnDark,
}) => {
  const length = 2 * Math.PI * 15;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" strokeWidth="4" aria-hidden="true" className="shrink-0">
      <circle cx="20" cy="20" r="15" className={isOnDark ? 'stroke-white/25' : 'stroke-kyoto-line dark:stroke-kyoto-lineDark'} />
      {done > 0 && (
        <circle
          cx="20"
          cy="20"
          r="15"
          strokeLinecap="round"
          strokeDasharray={`${(length * done) / total} ${length}`}
          transform="rotate(-90 20 20)"
          className={isOnDark ? 'stroke-white' : 'stroke-apple-yellow dark:stroke-[#A8CEF0]'}
        />
      )}
    </svg>
  );
};

/** One note in a group: tap to open, hold to select, swipe to pin or delete. */
export const MobileNoteRow: React.FC<{ note: Note; showProgress?: boolean }> = ({ note, showProgress }) => {
  const { isSelectionMode, isChecked, swipeOffset, isSwiping, swipeHandlers } = useNoteGestures(note);
  const preview = usePreview(note);
  const kind = noteKind(note);
  const tasks = showProgress && !note.isLocked ? parseChecklist(note.content).tasks : [];
  const next = tasks.find((t) => !t.checked);
  const done = tasks.filter((t) => t.checked).length;

  return (
    <div className="relative overflow-hidden border-b last:border-b-0 border-kyoto-line dark:border-kyoto-lineDark">
      <SwipeActions note={note} offset={swipeOffset} />
      <div
        {...swipeHandlers}
        data-note-row
        role={isSelectionMode ? 'checkbox' : 'button'}
        aria-checked={isSelectionMode ? isChecked : undefined}
        style={{
          transform: swipeOffset ? `translateX(${swipeOffset}px)` : undefined,
          transition: isSwiping ? 'none' : 'transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1)',
        }}
        className={`relative min-h-[64px] px-3.5 py-3 flex items-center gap-3 select-none cursor-pointer active:bg-kyoto-line/40 dark:active:bg-kyoto-lineDark/60 ${
          swipeOffset ? 'bg-kyoto-card dark:bg-kyoto-cardDark' : ''
        }`}
      >
        {isSelectionMode && <SelectMark isChecked={isChecked} />}
        {!isSelectionMode && tasks.length > 0 && <ProgressRing done={done} total={tasks.length} />}
        <div className="flex-1 min-w-0 space-y-[3px]">
          <div className="flex items-center justify-between gap-2.5">
            <h4 className="min-w-0 truncate text-[15px] leading-5 font-semibold text-kyoto-ink dark:text-kyoto-inkDark">
              {note.title || 'New Note'}
            </h4>
            <span className={`shrink-0 flex items-center gap-1.5 text-xs ${mutedClass}`}>
              {note.isPinned && !note.isTrash && <Pin size={12} fill="currentColor" aria-label="Pinned" />}
              {kind === 'whiteboard' && <Shapes size={13} aria-label="Whiteboard" />}
              {note.isLocked && <Lock size={12} aria-label="Locked" />}
              {tasks.length > 0 ? `${done} of ${tasks.length}` : formatShortDate(note.updatedAt)}
            </span>
          </div>
          <p className={`truncate text-[13px] leading-[18px] ${mutedClass}`}>
            {tasks.length > 0 ? (next ? `Next: ${shortPreview(next.text)}` : 'All done') : preview}
          </p>
        </div>
      </div>
    </div>
  );
};

/** A pinned note, in the row at the top. The first one stands out. */
export const MobilePinnedCard: React.FC<{ note: Note; isFirst: boolean; isScrolling: boolean }> = ({ note, isFirst, isScrolling }) => {
  const { folders } = useNotes();
  const { holdHandlers } = useNoteGestures(note);
  const preview = usePreview(note);
  const folder = folders.find((f) => f.id === note.folderId && !['default', 'checklists', 'trash'].includes(f.id));
  const muted = isFirst ? 'text-[#C3D2DF]' : mutedClass;

  return (
    <div
      {...holdHandlers}
      role="button"
      className={`h-[122px] p-3.5 rounded-[22px] flex flex-col gap-1 select-none cursor-pointer active:opacity-80 ${
        isScrolling ? 'w-[164px] shrink-0' : 'flex-1 min-w-0'
      } ${isFirst ? 'bg-kyoto-lift dark:bg-kyoto-liftDark text-white' : 'bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark'}`}
    >
      <h4 className="truncate text-[15px] leading-[19px] font-semibold">{note.title || 'New Note'}</h4>
      <p className={`line-clamp-2 text-[13px] leading-[18px] break-words ${muted}`}>{preview}</p>
      <p className={`mt-auto flex items-center gap-1.5 text-xs ${muted}`}>
        {note.isLocked && <Lock size={12} className="shrink-0" />}
        <span className="truncate">{folder?.name ?? formatShortDate(note.updatedAt)}</span>
      </p>
    </div>
  );
};

/** A whiteboard, with a small picture of what's on it. */
export const MobileBoardTile: React.FC<{ note: Note }> = ({ note }) => {
  const { isSelectionMode, isChecked, holdHandlers } = useNoteGestures(note);
  return (
    <div
      {...holdHandlers}
      role={isSelectionMode ? 'checkbox' : 'button'}
      aria-checked={isSelectionMode ? isChecked : undefined}
      className={`relative min-w-0 p-2 pb-3.5 rounded-[24px] select-none cursor-pointer active:opacity-80 bg-kyoto-card dark:bg-kyoto-cardDark ${
        isChecked && isSelectionMode ? 'ring-2 ring-apple-yellow dark:ring-[#A8CEF0]' : ''
      }`}
    >
      {note.isLocked ? (
        <div className={`aspect-[4/3] rounded-[17px] flex items-center justify-center bg-[#F4EDE0] dark:bg-[#141D27] ${mutedClass}`}>
          <Lock size={24} strokeWidth={1.6} />
        </div>
      ) : (
        <BoardPreview value={note.drawingStrokes} />
      )}
      {isSelectionMode && (
        <span className="absolute top-3.5 left-3.5 rounded-full bg-kyoto-card dark:bg-kyoto-cardDark">
          <SelectMark isChecked={isChecked} />
        </span>
      )}
      <div className="pt-2.5 px-1.5">
        <h4 className="truncate text-[15px] leading-5 font-semibold text-kyoto-ink dark:text-kyoto-inkDark">{note.title || 'Whiteboard'}</h4>
        <p className={`mt-0.5 flex items-center gap-1.5 text-xs leading-4 ${mutedClass}`}>
          {note.isPinned && <Pin size={11} fill="currentColor" aria-label="Pinned" />}
          {formatShortDate(note.updatedAt)}
        </p>
      </div>
    </div>
  );
};
