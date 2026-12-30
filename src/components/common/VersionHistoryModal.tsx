import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, Loader2, X } from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import { Note } from '../../types/note';
import { NoteVersion } from '../../utils/noteHistory';
import { noteKind } from '../../utils/lockedNote';
import { parseBoard } from '../../utils/whiteboard';
import { triggerHaptic } from '../../utils/haptics';
import { useCloseOnBack } from '../../utils/backButton';

const formatTime = (time: number) =>
  new Date(time).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The version as plain lines: enough to recognise it, and nothing in it can run. */
function describe(version: NoteVersion): string[] {
  if (noteKind(version as unknown as Note) === 'whiteboard') {
    const elements = parseBoard(version.drawingStrokes).elements.filter((el: any) => !el.isDeleted);
    const words = elements.map((el: any) => el.text).filter(Boolean);
    return [`${elements.length} ${elements.length === 1 ? 'item' : 'items'} on the board`, ...words];
  }
  const doc = new DOMParser().parseFromString(version.content, 'text/html');
  doc.querySelector('h1')?.remove();
  const lines: string[] = [];
  doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, pre, img, [data-latex]').forEach((el) => {
    const box = el.closest('[data-type="taskItem"]');
    const text =
      el.tagName === 'IMG' ? '[Picture]' : el.hasAttribute('data-latex') ? el.getAttribute('data-latex')! : el.textContent?.trim() || '';
    if (text) lines.push(box ? `${box.getAttribute('data-checked') === 'true' ? '☑' : '☐'} ${text}` : text);
  });
  if (version.drawingStrokes) lines.push('[Drawing]');
  return lines.length > 0 ? lines : ['No text'];
}

/** Earlier versions of the open note, kept on this device. */
export const VersionHistoryModal: React.FC<{ note: Note | null; isOpen: boolean; onClose: () => void }> = ({
  note,
  isOpen,
  onClose,
}) => {
  const { getNoteVersions, restoreNoteVersion } = useNotes();
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [shown, setShown] = useState<NoteVersion | null>(null);
  const noteId = note?.id;

  useCloseOnBack(isOpen, onClose);
  useEffect(() => {
    if (!isOpen || !noteId) return;
    let isCurrent = true;
    setVersions(null);
    setHasFailed(false);
    setShown(null);
    getNoteVersions(noteId).then(
      (found) => isCurrent && setVersions(found),
      () => isCurrent && setHasFailed(true)
    );
    return () => {
      isCurrent = false;
    };
  }, [isOpen, noteId, getNoteVersions]);

  if (!isOpen || !note) return null;
  // What's in the note right now isn't an earlier version
  const earlier = versions?.filter(
    (v) => v.content !== note.content || v.title !== note.title || (v.drawingStrokes || '') !== (note.drawingStrokes || '')
  );
  const muted = 'text-[#4A5D6E] dark:text-[#A9BCCD]';

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 select-none [app-region:no-drag]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Version history"
        className="w-full max-w-md max-h-[80dvh] flex flex-col bg-[#FAF6EF] dark:bg-[#16202A] rounded-2xl shadow-2xl border border-apple-border dark:border-apple-borderDark text-[#1C2B36] dark:text-[#E8EEF3]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 pl-4 pr-2 py-2 border-b border-apple-border dark:border-apple-borderDark">
          {shown && (
            <button type="button" onClick={() => setShown(null)} aria-label="Back to all versions" className="w-9 h-9 -ml-2 flex items-center justify-center rounded-lg">
              <ChevronLeft size={20} />
            </button>
          )}
          <h3 className="flex-1 min-w-0 truncate font-semibold text-base">{shown ? formatTime(shown.savedAt) : 'Version history'}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 flex items-center justify-center rounded-lg">
            <X size={18} />
          </button>
        </div>

        {shown ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-1.5 text-sm leading-relaxed select-text">
              <p className="font-semibold text-base">{shown.title}</p>
              {describe(shown).map((line, i) => (
                <p key={i} className="break-words whitespace-pre-wrap">
                  {line}
                </p>
              ))}
            </div>
            <div className="p-4 border-t border-apple-border dark:border-apple-borderDark space-y-2">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  restoreNoteVersion(shown);
                  onClose();
                }}
                className="w-full h-11 rounded-xl bg-[#213A50] dark:bg-[#345A7D] text-white text-sm font-semibold"
              >
                Restore this version
              </button>
              <p className={`text-xs text-center ${muted}`}>The note as it is now stays in the history.</p>
            </div>
          </>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-2">
            {hasFailed ? (
              <p className={`p-3 text-sm ${muted}`}>Couldn't open the history. Close this and try again.</p>
            ) : !earlier ? (
              <Loader2 size={18} className="animate-spin m-4" aria-label="Loading" />
            ) : earlier.length === 0 ? (
              <p className={`p-3 text-sm leading-relaxed ${muted}`}>
                No earlier versions yet. texō saves one when you start editing again after a break, and before a big deletion.
              </p>
            ) : (
              earlier.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setShown(v)}
                  className="w-full px-3 py-2.5 rounded-lg text-left hover:bg-black/5 dark:hover:bg-white/5 active:bg-black/5"
                >
                  <span className="block text-sm font-medium">{formatTime(v.savedAt)}</span>
                  <span className={`block text-xs truncate ${muted}`}>{describe(v).join(' · ').slice(0, 120)}</span>
                </button>
              ))
            )}
            <p className={`px-3 pt-2 pb-1 text-xs ${muted}`}>Kept on this device for up to 60 days.</p>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
