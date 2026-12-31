import React, { Component, lazy, Suspense, useEffect, useState } from 'react';
import { BookmarkPlus, Loader2 } from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import type { Note } from '../../types/note';
import { isTouchDevice } from '../../utils/device';
import { describeBoard, parseBoard } from '../../utils/whiteboard';

const WhiteboardCanvas = lazy(() => import('./WhiteboardCanvas'));

/** A board that can't load must not take the rest of the app down with it. */
class BoardBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.error('Whiteboard failed:', err);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center text-sm">
        <p>This whiteboard couldn't be opened. It's still saved.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-3 py-1.5 rounded-md bg-apple-yellow text-white text-xs font-semibold"
        >
          Reload texō
        </button>
      </div>
    );
  }
}

export const Whiteboard: React.FC<{ note: Note; isSharedPreview: boolean }> = ({ note, isSharedPreview }) => {
  const { updateNote, theme, saveSharedPreviewToNotes } = useNotes();
  const [title, setTitle] = useState(note.title);
  useEffect(() => setTitle(note.title), [note.title]);
  const readOnly = isSharedPreview || Boolean(note.isTrash);

  const saveTitle = () => {
    if (readOnly || title.trim() === note.title) return;
    const described = describeBoard(title, parseBoard(note.drawingStrokes).elements);
    setTitle(described.title);
    updateNote(note.id, described);
  };

  return (
    <div className="flex-1 min-w-0 h-full flex flex-col phone:rounded-t-[30px] phone:overflow-hidden bg-[#FAF6EF] dark:bg-[#16202A] phone:bg-kyoto-card dark:phone:bg-kyoto-cardDark text-[#1C2B36] dark:text-[#E8EEF3]">
      <div className="h-11 phone:h-[52px] px-4 phone:px-5 flex items-center gap-3 shrink-0 border-b border-apple-border dark:border-apple-borderDark">
        <input
          type="text"
          aria-label="Whiteboard name"
          value={title}
          readOnly={readOnly}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            e.stopPropagation();
          }}
          className="flex-1 min-w-0 h-9 bg-transparent text-base md:text-sm font-semibold outline-none truncate"
        />
        {isSharedPreview && (
          <button
            type="button"
            onClick={saveSharedPreviewToNotes}
            className="shrink-0 h-8 px-3 rounded-lg bg-apple-yellow text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <BookmarkPlus size={14} />
            Save a copy
          </button>
        )}
      </div>
      <div className={`texo-board flex-1 min-h-0 ${isTouchDevice() ? 'texo-board--touch' : ''}`}>
        <BoardBoundary>
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center">
                <Loader2 size={20} className="animate-spin" aria-label="Loading whiteboard" />
              </div>
            }
          >
            <WhiteboardCanvas
              value={note.drawingStrokes}
              isDark={theme === 'dark'}
              readOnly={readOnly}
              isNew={Boolean(note.isDraft)}
              onSave={(drawingStrokes, elements) =>
                updateNote(note.id, { drawingStrokes, ...describeBoard(title, elements) })
              }
            />
          </Suspense>
        </BoardBoundary>
      </div>
    </div>
  );
};
