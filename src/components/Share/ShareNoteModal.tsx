import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Share2, Copy, Check, Loader2, Globe, Link2 } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { useCloseOnBack } from '../../utils/backButton';
import { Note } from '../../types/note';
import { useAuth } from '../../store/AuthContext';
import {
  createShareLink,
  findNoteShare,
  NoteShare,
  ShareError,
  stopSharingNote,
  updateNoteShare,
} from '../../utils/shareUtils';

const primaryClass =
  'w-full min-h-[40px] rounded-xl bg-apple-yellow hover:bg-apple-yellowHover text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50';

interface ShareNoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  note: Note | null;
}

export const ShareNoteModal: React.FC<ShareNoteModalProps> = ({
  isOpen,
  onClose,
  note,
}) => {
  const { user } = useAuth();
  const [copied, setCopied] = useState(false);
  const [share, setShare] = useState<NoteShare | null>(null);
  const [busy, setBusy] = useState<'checking' | 'creating' | 'updating' | 'stopping' | null>(null);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [checkFailed, setCheckFailed] = useState(false);

  const noteId = note?.id;
  const userId = user?.id ?? null;
  const noteRef = useRef(note);
  noteRef.current = note;

  // Opening this window never shares anything: it only looks up whether the note is shared already
  useCloseOnBack(isOpen, onClose);
  useEffect(() => {
    setShare(null);
    setMessage(null);
    setCopied(false);
    setBusy(null);
    setCheckFailed(false);
    if (!isOpen || !noteRef.current || !userId) return;
    let isCurrent = true;
    setBusy('checking');
    findNoteShare(noteRef.current, userId)
      .then((found) => isCurrent && setShare(found))
      .catch(() => {
        if (!isCurrent) return;
        setCheckFailed(true);
        setMessage({ text: "Couldn't check whether this note is shared. Check your connection.", isError: true });
      })
      .finally(() => isCurrent && setBusy(null));
    return () => {
      isCurrent = false;
    };
  }, [isOpen, noteId, userId, attempt]);

  if (!isOpen || !note) return null;

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch (_) {
      setMessage({ text: "Couldn't copy it. Select the link and copy it yourself.", isError: true });
    }
  };

  const handleCreate = async () => {
    triggerHaptic();
    setBusy('creating');
    setMessage(null);
    try {
      setShare(await createShareLink(note, userId));
    } catch (err) {
      setMessage({ text: err instanceof ShareError ? err.message : "Couldn't create a link. Try again.", isError: true });
    } finally {
      setBusy(null);
    }
  };

  const handleUpdate = async () => {
    if (!share) return;
    triggerHaptic();
    setBusy('updating');
    setMessage(null);
    try {
      await updateNoteShare(share.slug, note);
      setShare({ ...share, isOutdated: false });
      setMessage({ text: 'The link now shows your latest version.', isError: false });
    } catch (err) {
      setMessage({ text: err instanceof ShareError ? err.message : "Couldn't update the link. Try again.", isError: true });
    } finally {
      setBusy(null);
    }
  };

  const handleStop = async () => {
    if (!userId) return;
    triggerHaptic();
    setBusy('stopping');
    setMessage(null);
    try {
      await stopSharingNote(note.id, userId);
      setShare(null);
      setMessage({ text: 'Sharing stopped. The link no longer works.', isError: false });
    } catch (_) {
      setMessage({ text: "Couldn't stop sharing, so the link still works. Try again.", isError: true });
    } finally {
      setBusy(null);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150 select-none [app-region:no-drag]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm my-auto bg-[#FAF6EF] dark:bg-[#16202A] rounded-2xl shadow-2xl border border-apple-border dark:border-apple-borderDark p-5 animate-in zoom-in-95 duration-150 text-[#1C2B36] dark:text-[#E8EEF3] [app-region:no-drag] space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-apple-yellow/15 text-apple-yellow dark:text-[#7EAAD0] flex items-center justify-center shrink-0">
              <Share2 size={16} />
            </div>
            <div>
              <h3 className="font-bold text-sm tracking-tight text-[#1C2B36] dark:text-[#E8EEF3]">
                Share Note
              </h3>
              <p className="text-[11px] text-[#6E8092] dark:text-[#8AA0B4] flex items-center gap-1">
                <Globe size={11} />
                <span>{share ? 'Anyone with the link can read it' : busy === 'checking' ? 'Checking...' : checkFailed ? 'Unknown' : 'No link right now'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 rounded-lg text-[#6E8092] dark:text-[#8AA0B4] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {message && (
          <p
            role={message.isError ? 'alert' : 'status'}
            className={`text-xs leading-relaxed ${
              message.isError ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {message.text}
          </p>
        )}

        {busy === 'checking' ? (
          <div className="h-10 flex items-center justify-center">
            <Loader2 size={16} className="animate-spin text-apple-yellow dark:text-[#7EAAD0]" />
          </div>
        ) : checkFailed ? (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={primaryClass}>
            Try again
          </button>
        ) : !share ? (
          <div className="space-y-2.5">
            <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
              {userId
                ? 'Create a link to let other people read this note. You can stop sharing at any time.'
                : 'Create a link to let other people read this note. Sign in first if you want a short link you can stop sharing later.'}
            </p>
            <button type="button" disabled={busy !== null} onClick={handleCreate} className={primaryClass}>
              {busy === 'creating' ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}
              <span>{busy === 'creating' ? 'Creating link...' : 'Create link'}</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center space-x-2">
              <input
                type="text"
                readOnly
                aria-label="Share link"
                value={share.url}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl bg-white dark:bg-[#121922] border border-[#DFD3C0] dark:border-[#2C4054] text-[#1C2B36] dark:text-[#CBD8E3] outline-none select-all truncate font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  copy(share.url);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center space-x-1.5 shrink-0 transition-all active:scale-95 text-white ${
                  copied ? 'bg-emerald-600' : 'bg-apple-yellow hover:bg-apple-yellowHover'
                }`}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'Copied' : 'Copy link'}</span>
              </button>
            </div>

            {share.isOutdated && (
              <div className="flex items-center justify-between gap-3 text-xs text-[#5A6E82] dark:text-[#8AA0B4]">
                <span>The link shows an earlier version of this note.</span>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleUpdate}
                  className="shrink-0 px-2 py-1.5 font-semibold text-[#213A50] dark:text-[#7EAAD0] disabled:opacity-50"
                >
                  {busy === 'updating' ? 'Updating...' : 'Update'}
                </button>
              </div>
            )}

            {share.canStop ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleStop}
                className="w-full min-h-[40px] rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {busy === 'stopping' ? 'Stopping...' : 'Stop sharing'}
              </button>
            ) : (
              <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
                {!userId
                  ? "You're not signed in, so this link holds the note itself and can't be stopped later."
                  : "The cloud couldn't be reached, so this link holds the note itself and can't be stopped later."}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
