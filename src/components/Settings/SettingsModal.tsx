import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Key,
  Loader2,
  Lock,
  LogIn,
  Moon,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { useNotes } from '../../store/NotesContext';
import { RecoveryKeyRow } from './RecoveryKeyRow';
import { SharedLinksRow } from './SharedLinksRow';
import { MobilePageHeader } from '../Mobile/MobilePageHeader';
import { cardClass as phoneCardClass } from '../Mobile/MobileNoteCard';
import { syncLabel } from '../../utils/syncLabel';
import { triggerHaptic } from '../../utils/haptics';
import { MIN_PASSWORD_LENGTH } from '../../utils/crypto';
import { sendsPassword } from '../../utils/login';
import { hasWidgets } from '../../utils/widgetSync';
import { canUseAppLock, isAppLockOn, setAppLock } from '../../utils/appLock';
import { CURRENT_VERSION, UpdateInfo } from '../../utils/updateChecker';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenWidgetSettings: () => void;
  updateInfo: UpdateInfo | null;
  isCheckingUpdates: boolean;
  updateError: string | null;
  onCheckUpdates: () => void;
  onOpenUpdate: () => void;
  /** Phone: a full page instead of a window */
  isPage?: boolean;
}

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h4 className="px-1 text-[11px] phone:text-sm font-semibold text-[#5A6E82] dark:text-[#8AA0B4] phone:text-kyoto-ink dark:phone:text-kyoto-inkDark">{children}</h4>
);

const Switch: React.FC<{ isOn: boolean }> = ({ isOn }) => (
  <span className={`w-11 h-6 shrink-0 rounded-full p-0.5 transition-colors ${isOn ? 'bg-[#4B80AD]' : 'bg-[#C9BEAA]'}`}>
    <span className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${isOn ? 'translate-x-5' : ''}`} />
  </span>
);

const windowCardClass =
  'rounded-xl border border-[#DFD3C0] dark:border-[#263747] bg-[#EFE7D8]/60 dark:bg-[#1C2733]/70 overflow-hidden divide-y divide-[#DFD3C0]/70 dark:divide-[#263747]';
const rowClass =
  'w-full px-3.5 py-3 flex items-center justify-between gap-3 text-xs font-semibold text-left hover:bg-[#E5DCCB]/70 dark:hover:bg-[#223344] transition-colors';
const inputClass =
  'w-full text-xs px-3 py-2 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 outline-none focus:border-apple-yellow';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onOpenWidgetSettings,
  updateInfo,
  isCheckingUpdates,
  updateError,
  onCheckUpdates,
  onOpenUpdate,
  isPage = false,
}) => {
  const { user, openAuthModal, syncStatus, changePassword, deleteAccount, sendPasswordReset } = useAuth();
  const { detachAccountNotes, theme, toggleTheme, importNotes, exportAllNotes, syncWithCloud } = useNotes();
  const importInputRef = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  // Only where the device can recognise its owner: phones with a screen lock, and Macs
  const [appLock, setAppLockState] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let isCurrent = true;
    canUseAppLock().then((can) => isCurrent && setAppLockState(can ? isAppLockOn() : null));
    return () => {
      isCurrent = false;
    };
  }, [isOpen]);

  // Never leave a typed password or an open delete confirmation behind
  useEffect(() => {
    if (isOpen) return;
    setIsChangingPassword(false);
    setIsConfirmingDelete(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setErrorMsg(null);
    setSuccessMsg(null);
    setExportMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setErrorMsg(`Use at least ${MIN_PASSWORD_LENGTH} characters. A few random words work well.`);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    triggerHaptic();
    setIsBusy(true);
    try {
      const { error } = await changePassword(currentPassword, newPassword);
      if (error) {
        setErrorMsg(error.message);
      } else {
        setSuccessMsg('Password updated.');
        setCurrentPassword('');
        setNewPassword('');
        setConfirmNewPassword('');
        setIsChangingPassword(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to update password.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    triggerHaptic();
    setIsBusy(true);
    setErrorMsg(null);
    try {
      const { error } = await deleteAccount(currentPassword);
      if (error) {
        setErrorMsg(error.message);
      } else {
        await detachAccountNotes();
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete account.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!user?.email) return;
    triggerHaptic();
    setErrorMsg(null);
    setIsBusy(true);
    const { error } = await sendPasswordReset(user.email).finally(() => setIsBusy(false));
    if (error) setErrorMsg("The email couldn't be sent. Try again in a few minutes.");
    else setSuccessMsg(`We sent a link to ${user.email}. Open it to choose a new password.`);
  };

  const handleExportAll = async () => {
    triggerHaptic();
    setIsExporting(true);
    setExportMsg(null);
    try {
      const { isSaved, count, leftOutLocked, unreadable } = await exportAllNotes();
      const parts: string[] = [];
      if (count === 0) parts.push('There are no notes to export yet.');
      else if (isSaved) parts.push(count === 1 ? '1 note exported.' : `${count} notes exported.`);
      if (isSaved || count === 0) {
        if (leftOutLocked > 0) {
          parts.push(
            leftOutLocked === 1
              ? "1 locked note was left out because it isn't encrypted yet. Open it once with its password, then export again."
              : `${leftOutLocked} locked notes were left out because they aren't encrypted yet. Open each once with its password, then export again.`
          );
        }
        if (unreadable > 0) {
          parts.push(`${unreadable === 1 ? '1 note' : `${unreadable} notes`} in your account can't be opened on this device, so ${unreadable === 1 ? "it isn't" : "they aren't"} in the file.`);
        }
      }
      setExportMsg(parts.length > 0 ? { text: parts.join(' '), isError: count > 0 && leftOutLocked + unreadable > 0 } : null);
    } catch (err) {
      console.error('Export failed:', err);
      setExportMsg({ text: "The file couldn't be saved. Check that this device has free space, then try again.", isError: true });
    } finally {
      setIsExporting(false);
    }
  };

  const hasUpdate = Boolean(updateInfo?.hasUpdate);
  const updateText = isCheckingUpdates
    ? 'Checking for updates...'
    : hasUpdate
    ? `Version ${updateInfo?.latestVersion} is ready to install`
    : updateError
    ? "Couldn't check for updates"
    : updateInfo
    ? "You're on the latest version"
    : "Updates haven't been checked yet";

  // A phone page has room for bigger text and touch targets than the window
  const row = isPage ? `${rowClass} !text-[15px] !font-medium !px-4 min-h-[56px] active:!bg-kyoto-line/40 dark:active:!bg-kyoto-lineDark/60 hover:!bg-transparent dark:hover:!bg-transparent` : rowClass;
  const cardClass = isPage ? `${phoneCardClass} divide-y divide-kyoto-line dark:divide-kyoto-lineDark` : windowCardClass;
  const input = isPage ? `${inputClass} !text-base h-11` : inputClass;

  const sections = (
    <>
      {/* Things the phone has no top bar for */}
      {isPage && (
        <section className="space-y-2">
          <SectionTitle>General</SectionTitle>
          <div className={cardClass}>
            <button
              type="button"
              role="switch"
              aria-checked={theme === 'dark'}
              onClick={() => {
                triggerHaptic();
                toggleTheme();
              }}
              className={row}
            >
              <span className="flex items-center gap-2.5">
                <Moon size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
                Dark mode
              </span>
              <Switch isOn={theme === 'dark'} />
            </button>
          </div>
        </section>
      )}

      {appLock !== null && (
        <section className="space-y-2">
          <SectionTitle>Privacy</SectionTitle>
          <div className={cardClass}>
            <button
              type="button"
              role="switch"
              aria-checked={appLock}
              onClick={async () => {
                triggerHaptic();
                setAppLockState(await setAppLock(!appLock));
              }}
              className={row}
            >
              <span className="flex items-start gap-2.5 min-w-0">
                <Lock size={15} className="mt-0.5 shrink-0 text-[#213A50] dark:text-[#7EAAD0]" />
                <span className="min-w-0">
                  App lock
                  <span className="mt-0.5 block text-[13px] font-normal leading-snug text-[#4A5D6E] dark:text-[#A9BCCD]">
                    {window.electronAPI
                      ? "Asks for Touch ID or your Mac's password when you open texō, or come back after a minute. The widget still shows your checklists."
                      : "Asks for your fingerprint, face or PIN when you open texō, or come back after a minute. The widget still shows your checklists."}
                  </span>
                </span>
              </span>
              <Switch isOn={appLock} />
            </button>
          </div>
        </section>
      )}

      <section className="space-y-2">
        <SectionTitle>Your notes</SectionTitle>
        <div className={cardClass}>
          <button type="button" disabled={isExporting} onClick={handleExportAll} className={row}>
            <span className="flex items-start gap-2.5 min-w-0">
              {isExporting ? (
                <Loader2 size={15} className="mt-0.5 shrink-0 animate-spin text-[#213A50] dark:text-[#7EAAD0]" />
              ) : (
                <Download size={15} className="mt-0.5 shrink-0 text-[#213A50] dark:text-[#7EAAD0]" />
              )}
              <span className="min-w-0">
                {isExporting ? 'Preparing your notes...' : 'Export all notes'}
                <span className="mt-0.5 block text-[13px] font-normal leading-snug text-[#4A5D6E] dark:text-[#A9BCCD]">
                  One .zip file you can import again. Only locked notes are encrypted in it, so keep it somewhere private.
                </span>
              </span>
            </span>
            <ChevronRight size={15} className="shrink-0 text-neutral-400" />
          </button>
          {exportMsg && (
            <p
              role="status"
              className={`px-3.5 py-3 flex items-start gap-2.5 text-[13px] leading-snug ${
                exportMsg.isError ? 'text-[#8A4B08] dark:text-[#F0B66B]' : 'text-[#4A5D6E] dark:text-[#A9BCCD]'
              }`}
            >
              {exportMsg.isError ? (
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
              )}
              <span>{exportMsg.text}</span>
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              importInputRef.current?.click();
            }}
            className={row}
          >
            <span className="flex items-center gap-2.5">
              <Upload size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
              Import notes
            </span>
            <ChevronRight size={15} className="text-neutral-400" />
          </button>
        </div>
        <input
          ref={importInputRef}
          type="file"
          multiple
          accept=".txt,.md,.markdown,.html,.htm,.zip,.enex,.json,.textpack,.bear2bk,text/plain,text/markdown,application/zip"
          className="hidden"
          onChange={async (e) => {
            const files = e.target.files;
            if (files && files.length > 0) await importNotes(files);
            e.target.value = '';
          }}
        />
      </section>

      {/* Customization (Android and Mac: widgets) */}
      {hasWidgets() && (
        <section className="space-y-2">
          <SectionTitle>Customization</SectionTitle>
          <div className={cardClass}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onOpenWidgetSettings();
              }}
              className={row}
            >
              <span className="flex items-center gap-2.5">
                <SlidersHorizontal size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
                Widgets
              </span>
              <ChevronRight size={15} className="text-neutral-400" />
            </button>
          </div>
        </section>
      )}

      {/* Updates */}
      <section className="space-y-2">
        <SectionTitle>Updates</SectionTitle>
        <div className={cardClass}>
          <div className="px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">texō {CURRENT_VERSION}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-[#4A5D6E] dark:text-[#A9BCCD]">{updateText}</p>
            </div>
            <button
              type="button"
              disabled={isCheckingUpdates}
              onClick={() => {
                triggerHaptic();
                if (hasUpdate) onOpenUpdate();
                else onCheckUpdates();
              }}
              className="shrink-0 h-9 flex items-center gap-1.5 px-4 rounded-lg bg-[#213A50] dark:bg-[#345A7D] text-white text-sm font-semibold active:scale-95 transition-transform disabled:opacity-50"
            >
              {!hasUpdate && <RefreshCw size={14} className={isCheckingUpdates ? 'animate-spin' : ''} />}
              {hasUpdate ? 'Update' : 'Check'}
            </button>
          </div>
        </div>
      </section>

      {/* Account */}
      <section className="space-y-2">
        <SectionTitle>Account</SectionTitle>

        {errorMsg && (
          <div className="flex items-start space-x-2 p-2.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg text-xs text-red-600 dark:text-red-400">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="flex items-start space-x-2 p-2.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg text-xs text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {!user ? (
          <div className={cardClass}>
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onClose();
                openAuthModal();
              }}
              className={row}
            >
              <span className="flex items-center gap-2.5">
                <LogIn size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
                Sign in to sync your notes
              </span>
              <ChevronRight size={15} className="text-neutral-400" />
            </button>
          </div>
        ) : (
          <div className={cardClass}>
            <p className="px-3.5 py-2.5 text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] truncate">{user.email}</p>

            {/* The phone's pages have no cloud button of their own */}
            {isPage && (
              <button
                type="button"
                aria-label={`Account and sync, ${syncLabel(true, syncStatus)}`}
                onClick={() => {
                  triggerHaptic();
                  syncWithCloud(true, true);
                  onClose();
                  openAuthModal();
                }}
                className={row}
              >
                <span className="flex items-center gap-2.5">
                  <Cloud size={15} className={syncStatus === 'error' ? 'text-red-500' : 'text-[#213A50] dark:text-[#7EAAD0]'} />
                  Account and sync
                </span>
                <span className="flex items-center gap-1.5 text-[13px] font-normal text-kyoto-muted dark:text-kyoto-mutedDark">
                  {syncLabel(true, syncStatus)}
                  <ChevronRight size={15} />
                </span>
              </button>
            )}

            <div>
              <button
                type="button"
                aria-expanded={isChangingPassword}
                onClick={() => {
                  setIsChangingPassword((prev) => !prev);
                  setIsConfirmingDelete(false);
                  setCurrentPassword('');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={row}
              >
                <span className="flex items-center gap-2.5">
                  <Key size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
                  Change password
                </span>
                <ChevronDown
                  size={15}
                  className={`text-neutral-400 transition-transform ${isChangingPassword ? 'rotate-180' : ''}`}
                />
              </button>
              {isChangingPassword && (
                <form onSubmit={handleChangePassword} className="px-3.5 pb-3.5 pt-1 space-y-2.5">
                  <p className="text-[11px] text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
                    Update texō on your other devices first. You'll need to sign in there again with the new password.
                    {sendsPassword(user) &&
                      ' From then on, your password never leaves your devices: signing in sends a code made from it.'}
                  </p>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    aria-label="Current password"
                    placeholder="Current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={input}
                  />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    aria-label="New password"
                    placeholder={`New password (at least ${MIN_PASSWORD_LENGTH} characters)`}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={input}
                  />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    aria-label="Confirm new password"
                    placeholder="Confirm new password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    className={input}
                  />
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="w-full py-2 bg-apple-yellow text-white rounded-lg text-xs font-semibold hover:bg-apple-yellowHover transition-colors disabled:opacity-50 flex items-center justify-center"
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : 'Update password'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleForgotPassword}
                    className="w-full py-1.5 text-xs font-semibold text-[#213A50] dark:text-[#7EAAD0] disabled:opacity-50"
                  >
                    Forgot your current password?
                  </button>
                </form>
              )}
            </div>

            <RecoveryKeyRow rowClass={row} />
            <SharedLinksRow rowClass={row} />

            {!isConfirmingDelete ? (
              <button
                type="button"
                onClick={() => {
                  setIsConfirmingDelete(true);
                  setIsChangingPassword(false);
                  setCurrentPassword('');
                  setErrorMsg(null);
                  setSuccessMsg(null);
                }}
                className={`${row} text-red-600 dark:text-red-400`}
              >
                <span className="flex items-center gap-2.5">
                  <Trash2 size={15} />
                  Delete account
                </span>
              </button>
            ) : (
              <form onSubmit={handleDeleteAccount} className="p-3.5 bg-red-50 dark:bg-red-950/30 space-y-2.5">
                <p className="text-xs font-semibold text-red-700 dark:text-red-300">Permanently delete account?</p>
                <p className="text-[11px] text-red-600/90 dark:text-red-400/90 leading-relaxed">
                  This will permanently delete all your encrypted notes, folders and shared links from the cloud and sign
                  you out. Notes already on this device stay here. This action cannot be undone.
                </p>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  aria-label="Current password"
                  placeholder="Your password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={input}
                />
                <div className="flex items-center space-x-2 pt-1">
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors flex items-center justify-center disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 size={13} className="animate-spin" /> : 'Yes, delete account'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setIsConfirmingDelete(false);
                      setCurrentPassword('');
                      setErrorMsg(null);
                    }}
                    className="px-3 py-2 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-semibold transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>
    </>
  );

  if (isPage) {
    return (
      <section className="w-full h-full overflow-y-auto no-scrollbar px-4 pt-3 pb-28 space-y-6 bg-kyoto-page dark:bg-kyoto-pageDark text-kyoto-ink dark:text-kyoto-inkDark">
        <MobilePageHeader title="Settings" subtitle={user ? syncLabel(true, syncStatus) : 'Not signed in'} onBack={onClose} />
        {sections}
      </section>
    );
  }

  const modalContent = (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150 [app-region:no-drag]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-sm max-h-[90vh] bg-[#FAF6EF] dark:bg-[#16202A] rounded-2xl shadow-2xl border border-apple-border dark:border-apple-borderDark overflow-hidden flex flex-col text-[#1C2B36] dark:text-[#E8EEF3] animate-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-apple-border dark:border-apple-borderDark bg-[#EFE7D8]/80 dark:bg-[#131B24]/80 shrink-0">
          <div className="flex items-center space-x-2">
            <Settings size={16} className="text-[#213A50] dark:text-[#7EAAD0]" />
            <h3 className="text-sm font-semibold">Settings</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 p-1 rounded-full transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-5 overflow-y-auto">{sections}</div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
