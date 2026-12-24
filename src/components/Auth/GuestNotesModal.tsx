import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { useNotes } from '../../store/NotesContext';
import { triggerHaptic } from '../../utils/haptics';

/** After signing in: asks if the notes written while signed out should join this account. */
export const GuestNotesModal: React.FC = () => {
  const { user, isAuthModalOpen } = useAuth();
  const { guestNotesCount, answerGuestNotes } = useNotes();
  const [isAdding, setIsAdding] = useState(false);

  if (!user || guestNotesCount === 0 || isAuthModalOpen) return null;

  const one = guestNotesCount === 1;
  const answer = async (add: boolean) => {
    triggerHaptic();
    setIsAdding(add);
    try {
      await answerGuestNotes(add);
    } finally {
      setIsAdding(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150 [app-region:no-drag]">
      <div
        className="w-full max-w-sm bg-[#FAF6EF] dark:bg-[#16202A] rounded-2xl shadow-2xl border border-apple-border dark:border-apple-borderDark p-5 space-y-4 text-[#1C2B36] dark:text-[#E8EEF3] animate-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-notes-title"
      >
        <div className="space-y-1.5">
          <h3 id="guest-notes-title" className="text-sm font-semibold">
            Add {one ? 'a note' : `${guestNotesCount} notes`} to this account?
          </h3>
          <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
            {one ? 'This note was' : 'These notes were'} on this device before you signed in as{' '}
            <span className="font-semibold break-words">{user.email}</span>. If you keep {one ? 'it' : 'them'} separate,{' '}
            {one ? "it won't" : "they won't"} sync and will show again when you sign out.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isAdding}
            onClick={() => answer(true)}
            className="flex-1 py-2 rounded-lg bg-apple-yellow hover:bg-apple-yellowHover text-white text-xs font-semibold transition-colors flex items-center justify-center disabled:opacity-50"
          >
            {isAdding ? <Loader2 size={14} className="animate-spin" /> : 'Add to account'}
          </button>
          <button
            type="button"
            disabled={isAdding}
            onClick={() => answer(false)}
            className="flex-1 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            Keep separate
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
