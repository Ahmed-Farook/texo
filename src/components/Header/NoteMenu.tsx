import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  Download,
  History,
  KeyRound,
  Lock,
  LockKeyholeOpen,
  Moon,
  MoreHorizontal,
  Pin,
  PinOff,
  Sun,
  Trash2,
} from 'lucide-react';
import { isWhiteboardNote } from '../../utils/whiteboard';
import { Note } from '../../types/note';
import { roundButtonClass } from '../Mobile/MobilePageHeader';
import { triggerHaptic } from '../../utils/haptics';

type ExportFormat = 'pdf' | 'markdown' | 'txt' | 'html';

const EXPORT_FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'txt', label: 'Plain text' },
  { id: 'html', label: 'HTML' },
];

const BOARD_FORMATS: typeof EXPORT_FORMATS = [{ id: 'pdf', label: 'Picture (PNG)' }];

interface NoteMenuProps {
  note: Note;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  isSharedPreview: boolean;
  isUnlocked: boolean;
  isDark: boolean;
  syncLabel: string;
  hasSyncProblem: boolean;
  onTogglePin: () => void;
  onExport: (format: ExportFormat) => void;
  onHistory: () => void;
  onLock: () => void;
  onRelock: () => void;
  onRemoveLock: () => void;
  onSync: () => void;
  onToggleTheme: () => void;
  onDelete: () => void;
}

const itemClass =
  'w-full h-11 px-4 flex items-center gap-3 text-sm text-left active:bg-black/5 dark:active:bg-white/5 transition-colors';

/** Three-dot menu holding every action for the open note on phones. */
export const NoteMenu: React.FC<NoteMenuProps> = ({
  note,
  isOpen,
  onOpenChange,
  isSharedPreview,
  isUnlocked,
  isDark,
  syncLabel,
  hasSyncProblem,
  onTogglePin,
  onExport,
  onHistory,
  onLock,
  onRelock,
  onRemoveLock,
  onSync,
  onToggleTheme,
  onDelete,
}) => {
  const [showFormats, setShowFormats] = useState(false);

  useEffect(() => {
    if (!isOpen) setShowFormats(false);
  }, [isOpen]);

  // Never stay open behind the notes list
  useEffect(() => () => onOpenChange(false), [onOpenChange]);

  const run = (action: () => void) => () => {
    triggerHaptic();
    onOpenChange(false);
    action();
  };

  const canEdit = !isSharedPreview && !note.isTrash;

  return (
    <div className="md:hidden relative">
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          onOpenChange(!isOpen);
        }}
        aria-label={hasSyncProblem ? 'Note options, sync problem' : 'Note options'}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={roundButtonClass}
      >
        <MoreHorizontal size={20} />
        {hasSyncProblem && <span className="absolute top-0 right-0 w-3 h-3 rounded-full bg-red-500 ring-2 ring-kyoto-page dark:ring-kyoto-pageDark" />}
      </button>

      {isOpen && (
        <>
          {/* Catches the closing tap so it doesn't also edit or draw on the note */}
          <div className="fixed inset-0 h-[100dvh] z-40" onClick={() => onOpenChange(false)} />
          <div
            role="menu"
            className="absolute right-0 top-full mt-2 w-60 max-h-[80dvh] overflow-y-auto py-2 z-50 rounded-[22px] bg-kyoto-card dark:bg-kyoto-cardDark border border-kyoto-line dark:border-kyoto-lineDark shadow-xl text-kyoto-ink dark:text-kyoto-inkDark animate-in fade-in zoom-in-95 duration-100"
          >
            {canEdit && (
              <button type="button" role="menuitem" onClick={run(onTogglePin)} className={itemClass}>
                {note.isPinned ? <PinOff size={17} /> : <Pin size={17} />} {note.isPinned ? 'Unpin' : 'Pin'}
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              aria-expanded={showFormats}
              onClick={() => setShowFormats((prev) => !prev)}
              className={itemClass}
            >
              <Download size={17} /> <span className="flex-1">Export</span>
              <ChevronDown size={16} className={`opacity-60 transition-transform ${showFormats ? 'rotate-180' : ''}`} />
            </button>
            {showFormats &&
              (isWhiteboardNote(note) ? BOARD_FORMATS : EXPORT_FORMATS).map((format) => (
                <button
                  key={format.id}
                  type="button"
                  role="menuitem"
                  onClick={run(() => onExport(format.id))}
                  className={`${itemClass} pl-[45px] text-[#5A6E82] dark:text-[#B4C6D6]`}
                >
                  {format.label}
                </button>
              ))}

            {canEdit && (!note.isLocked || isUnlocked) && (
              <button type="button" role="menuitem" onClick={run(onHistory)} className={itemClass}>
                <History size={17} /> Version history
              </button>
            )}

            {canEdit &&
              (note.isLocked && isUnlocked ? (
                <>
                  <button type="button" role="menuitem" onClick={run(onRelock)} className={itemClass}>
                    <Lock size={17} /> Lock now
                  </button>
                  <button type="button" role="menuitem" onClick={run(onRemoveLock)} className={itemClass}>
                    <KeyRound size={17} /> Remove lock
                  </button>
                </>
              ) : (
                <button type="button" role="menuitem" onClick={run(onLock)} className={itemClass}>
                  {note.isLocked ? <LockKeyholeOpen size={17} /> : <Lock size={17} />}
                  {note.isLocked ? 'Unlock' : 'Lock'}
                </button>
              ))}

            <div className="my-1.5 h-px bg-apple-border dark:bg-apple-borderDark" />

            <button type="button" role="menuitem" onClick={run(onSync)} className={itemClass}>
              <Cloud size={17} className={hasSyncProblem ? 'text-red-500' : ''} /> {syncLabel}
            </button>
            <button type="button" role="menuitem" onClick={run(onToggleTheme)} className={itemClass}>
              {isDark ? <Sun size={17} /> : <Moon size={17} />} {isDark ? 'Light mode' : 'Dark mode'}
            </button>

            {!isSharedPreview && (
              <>
                <div className="my-1.5 h-px bg-apple-border dark:bg-apple-borderDark" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={run(onDelete)}
                  className={`${itemClass} text-red-600 dark:text-red-400`}
                >
                  <Trash2 size={17} /> Delete
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
