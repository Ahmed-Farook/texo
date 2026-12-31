import React from 'react';
import { Pin, RotateCcw, Trash2 } from 'lucide-react';
import type { Note } from '../../types/note';

/** What shows behind a note while it's swiped aside. */
export const SwipeActions: React.FC<{ note: Note; offset: number }> = ({ note, offset }) => {
  if (offset === 0) return null;
  return (
    <div
      className={`absolute inset-0 flex items-center overflow-hidden pointer-events-none select-none transition-colors ${
        offset > 0
          ? note.isTrash
            ? 'bg-emerald-700 dark:bg-emerald-800'
            : 'bg-[#213A50] dark:bg-[#2A4763]'
          : 'bg-red-600 dark:bg-red-700'
      }`}
    >
      {/* Swiping Right: Pin / Unpin (or Restore if in trash) */}
      {offset > 0 && (
        <div className="h-full w-full flex items-center px-5 justify-start text-white">
          <div
            className={`flex items-center space-x-2 transition-transform duration-150 ${
              Math.abs(offset) >= 180 ? 'scale-110 font-bold' : 'scale-100 font-medium'
            }`}
          >
            {note.isTrash ? (
              <>
                <RotateCcw size={17} className="stroke-[2.5]" />
                <span className="text-xs tracking-wide">
                  {Math.abs(offset) >= 180 ? 'Release to Restore' : 'Restore'}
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
                  {Math.abs(offset) >= 180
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
      {offset < 0 && (
        <div className="h-full w-full flex items-center px-5 justify-end text-white">
          <div
            className={`flex items-center space-x-2 transition-transform duration-150 ${
              Math.abs(offset) >= 180 ? 'scale-110 font-bold' : 'scale-100 font-medium'
            }`}
          >
            <span className="text-xs tracking-wide">
              {Math.abs(offset) >= 180 ? 'Release to Delete' : 'Delete'}
            </span>
            <Trash2 size={17} className="stroke-[2.5]" />
          </div>
        </div>
      )}
    </div>
  );
};
