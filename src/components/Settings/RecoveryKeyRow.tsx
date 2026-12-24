import React, { useState } from 'react';
import { Check, ChevronDown, Copy, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { useNotes } from '../../store/NotesContext';
import { triggerHaptic } from '../../utils/haptics';

/** Settings: a key that opens the notes again after a forgotten password */
export const RecoveryKeyRow: React.FC<{ rowClass: string }> = ({ rowClass }) => {
  const { user, isKeyUnlocked, hasRecoveryKey, createRecoveryKey } = useAuth();
  const { unreadableCount, unreadableFolderCount } = useNotes();
  const [isOpen, setIsOpen] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The saved recovery key may be the only thing that opens notes left behind after a reset
  const isStillNeeded =
    !hasRecoveryKey && unreadableCount + unreadableFolderCount > 0 && Boolean(user?.user_metadata?.texo_recovery);

  const handleCreate = async () => {
    triggerHaptic();
    setIsBusy(true);
    setError(null);
    try {
      setNewKey(await createRecoveryKey());
    } catch (_) {
      setError("Couldn't create a recovery key. Check your connection and try again.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!newKey) return;
    triggerHaptic();
    try {
      await navigator.clipboard.writeText(newKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch (_) {
      setError("Couldn't copy it. Select the key and copy it yourself.");
    }
  };

  const buttonClass =
    'w-full min-h-[36px] bg-apple-yellow text-white rounded-lg text-xs font-semibold hover:bg-apple-yellowHover transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5';

  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen((prev) => !prev);
          setNewKey(null);
          setError(null);
        }}
        className={rowClass}
      >
        <span className="flex items-center gap-2.5">
          <ShieldCheck size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
          Recovery key
        </span>
        <span className="flex items-center gap-2 text-[11px] font-medium text-[#5A6E82] dark:text-[#8AA0B4]">
          {hasRecoveryKey ? 'Created' : 'Not set up'}
          <ChevronDown size={15} className={`text-neutral-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </span>
      </button>

      {isOpen && (
        <div className="px-3.5 pb-3.5 pt-1 space-y-2.5">
          {newKey ? (
            <>
              <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
                Save this somewhere safe outside texō, like a password manager or on paper. It won't be shown again.
              </p>
              <p
                data-testid="recovery-key"
                className="select-all break-all text-center font-mono text-sm leading-relaxed px-3 py-2.5 rounded-lg bg-white dark:bg-[#121922] border border-[#DFD3C0] dark:border-[#2C4054]"
              >
                {newKey}
              </p>
              <button type="button" onClick={handleCopy} className={buttonClass}>
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy key'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setNewKey(null);
                }}
                className="w-full min-h-[36px] text-xs font-semibold text-[#213A50] dark:text-[#7EAAD0]"
              >
                I've saved it
              </button>
            </>
          ) : !isKeyUnlocked ? (
            <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
              Unlock your notes first: tap the cloud icon and enter your password.
            </p>
          ) : isStillNeeded ? (
            <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
              Your earlier recovery key may still open the notes that are locked. Open those first: tap the cloud icon
              and enter it there.
            </p>
          ) : (
            <>
              <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
                {hasRecoveryKey
                  ? 'If you lost your key, create a new one. The old key will stop working.'
                  : 'Your notes are locked with your password. If you forget it, this key opens them again.'}
              </p>
              <button type="button" disabled={isBusy} onClick={handleCreate} className={buttonClass}>
                {isBusy ? <Loader2 size={13} className="animate-spin" /> : hasRecoveryKey ? 'Create a new key' : 'Create recovery key'}
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
