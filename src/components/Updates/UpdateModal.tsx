import React, { useState, useEffect } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, X } from 'lucide-react';
import { TexoLogo } from '../common/TexoLogo';
import {
  UpdateInfo,
  CURRENT_VERSION,
} from '../../utils/updateChecker';
import { triggerHaptic } from '../../utils/haptics';

const primaryButton =
  'w-full h-11 rounded-xl bg-[#213A50] hover:bg-[#172A3C] dark:bg-[#345A7D] dark:hover:bg-[#3E6A92] text-white text-[15px] font-semibold active:scale-[0.98] transition';
const quietButton =
  'w-full h-11 rounded-xl text-[15px] font-medium text-[#3B4D5E] dark:text-[#CBD8E3] hover:bg-[#EFE7D8] dark:hover:bg-[#1F2D3A] transition-colors';
const secondaryText = 'text-sm leading-relaxed text-[#4A5D6E] dark:text-[#A9BCCD]';

/** Release notes as plain lines. Older releases only say which platforms they're for, which isn't news. */
function releaseNotes(body: string): string[] {
  return body
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*•]|#+)\s+/, '').replace(/\*\*|`/g, '').trim())
    .filter((line) => line && !/release for Android, macOS/i.test(line));
}

interface UpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: UpdateInfo | null;
  isChecking: boolean;
  error: string | null;
  onCheckAgain: (token?: string) => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  isOpen,
  onClose,
  updateInfo,
  isChecking,
  error,
  onCheckAgain,
}) => {
  const [isInstalling, setIsInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);

  useEffect(() => {
    if (window.electronAPI?.onUpdateProgress) {
      const unsubscribe = window.electronAPI.onUpdateProgress((percent) => {
        setInstallProgress(percent);
      });
      return () => unsubscribe();
    }
  }, []);

  // Android downloads in the background, then opens its own installer or reports what went wrong
  useEffect(() => {
    const plugin = (window as any).Capacitor?.Plugins?.AppUpdater;
    if (!plugin?.addListener) return;
    const handles = [
      plugin.addListener('updateDownloaded', () => setIsInstalling(false)),
      plugin.addListener('updateError', () => {
        setIsInstalling(false);
        setInstallError("The update couldn't be installed. Try again, or download the file instead.");
      }),
    ];
    return () => handles.forEach((h) => Promise.resolve(h).then((l: any) => l?.remove?.()));
  }, []);

  const handleInstallNow = async () => {
    if (!updateInfo) return;
    setIsInstalling(true);
    setInstallProgress(0);
    setInstallError(null);
    triggerHaptic();

    try {
      if (updateInfo.platform === 'web') {
        setInstallProgress(50);
        setTimeout(() => {
          setInstallProgress(100);
          setTimeout(() => {
            window.location.reload();
          }, 300);
        }, 500);
        return;
      }

      if (updateInfo.platform === 'android') {
        const win = window as any;
        if (win.Capacitor?.Plugins?.AppUpdater?.installUpdate) {
          try {
            await win.Capacitor.Plugins.AppUpdater.installUpdate({ url: updateInfo.downloadUrl });
          } catch (capErr: any) {
            setIsInstalling(false);
            setInstallError(capErr?.message || 'Automatic installer failed. Opening browser download.');
            if (win.Capacitor?.Plugins?.AppUpdater?.openInBrowser) {
              await win.Capacitor.Plugins.AppUpdater.openInBrowser({ url: updateInfo.downloadUrl });
            } else {
              window.open(updateInfo.downloadUrl, '_system');
            }
          }
          return;
        } else {
          window.open(updateInfo.downloadUrl, '_system');
          setInstallProgress(100);
          return;
        }
      }

      if (window.electronAPI?.installUpdate) {
        await window.electronAPI.installUpdate(updateInfo.downloadUrl);
        return;
      }

      window.location.href = updateInfo.downloadUrl;
      setInstallProgress(100);
    } catch (err: any) {
      setIsInstalling(false);
      // Electron puts its own wording in front of the message
      const message = String(err?.message || '').replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
      setInstallError(message || 'Failed to install update automatically');
    }
  };

  if (!isOpen) return null;

  const checkAgain = () => {
    triggerHaptic();
    setInstallError(null);
    onCheckAgain();
  };

  const platform = updateInfo?.platform;
  const notes = updateInfo?.hasUpdate ? releaseNotes(updateInfo.body || '') : [];
  // Android doesn't report how far the download is
  const showsPercent = platform === 'mac' || platform === 'windows';
  const title = isChecking
    ? 'Checking for updates'
    : error
    ? "Couldn't check for updates"
    : updateInfo?.hasUpdate
    ? 'Update available'
    : "You're up to date";

  const installingText =
    platform === 'android'
      ? 'Downloading the update. Android will ask you to install it when it’s ready.'
      : platform === 'web'
      ? 'Reloading texō...'
      : installProgress < 100
      ? 'Downloading the update...'
      : platform === 'mac'
      ? 'Installing. texō will restart by itself.'
      : 'Opening the installer...';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 animate-in fade-in duration-150">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-title"
        className="relative w-full max-w-sm max-h-[85vh] flex flex-col rounded-2xl shadow-2xl border border-[#DFD3C0] dark:border-[#2D435A] bg-[#FAF6EF] dark:bg-[#16202A] text-[#1C2B36] dark:text-[#E8EEF3] animate-in zoom-in-95 duration-150"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-2.5 right-2.5 w-10 h-10 flex items-center justify-center rounded-full text-[#4A5D6E] dark:text-[#A9BCCD] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
        >
          <X size={18} />
        </button>

        <div className="px-6 pt-6 pb-5 overflow-y-auto">
          {isChecking ? (
            <RefreshCw size={32} className="animate-spin text-[#395060] dark:text-[#7EAAD0]" />
          ) : error ? (
            <AlertCircle size={36} className="text-red-700 dark:text-red-400" />
          ) : updateInfo?.hasUpdate ? (
            <TexoLogo size={44} />
          ) : (
            <CheckCircle2 size={36} className="text-emerald-700 dark:text-emerald-400" />
          )}

          <h3 id="update-title" className="mt-4 text-xl font-bold tracking-tight">
            {title}
          </h3>
          <p className={`mt-1 ${secondaryText}`}>
            {isChecking
              ? 'This only takes a moment.'
              : error
              ? 'Check your internet connection and try again.'
              : updateInfo?.hasUpdate
              ? `Version ${updateInfo.latestVersion}. You have ${CURRENT_VERSION}.`
              : `texō ${CURRENT_VERSION} is the newest version.`}
          </p>

          {!isChecking && !error && notes.length > 0 && (
            <div className="mt-5">
              <h4 className="text-sm font-semibold">What's new</h4>
              <ul className="mt-2 pl-[18px] space-y-1.5 list-disc text-sm leading-relaxed text-[#2F414F] dark:text-[#CBD8E3] marker:text-[#5A6E82] dark:marker:text-[#7EAAD0]">
                {notes.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          )}

          {installError && !isInstalling && !isChecking && updateInfo?.hasUpdate && (
            <p role="alert" className="mt-4 text-sm leading-relaxed text-red-700 dark:text-red-400">
              {installError}
            </p>
          )}
        </div>

        {!isChecking && (
          <div className="px-6 pb-5 shrink-0">
            {error || !updateInfo?.hasUpdate ? (
              <div className="space-y-1">
                <button type="button" onClick={error ? checkAgain : onClose} className={primaryButton}>
                  {error ? 'Try again' : 'Done'}
                </button>
                {!error && (
                  <button type="button" onClick={checkAgain} className={quietButton}>
                    Check again
                  </button>
                )}
              </div>
            ) : isInstalling ? (
              <div role="status" className="space-y-2.5 pb-1">
                <div className="flex items-start justify-between gap-3 text-sm font-medium">
                  <span>{installingText}</span>
                  {showsPercent && <span className="tabular-nums">{Math.round(installProgress)}%</span>}
                </div>
                <div className="h-2 rounded-full overflow-hidden bg-[#DFD3C0] dark:bg-[#2A3B4B]">
                  <div
                    className={`h-full rounded-full bg-[#213A50] dark:bg-[#7EAAD0] transition-all duration-150 ${
                      showsPercent ? '' : 'animate-pulse'
                    }`}
                    style={{ width: showsPercent ? `${installProgress}%` : '100%' }}
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <button type="button" onClick={handleInstallNow} className={primaryButton}>
                  {platform === 'mac' ? 'Update and restart' : platform === 'web' ? 'Reload to update' : 'Update now'}
                </button>
                {installError && platform !== 'web' ? (
                  <a
                    href={updateInfo.downloadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${quietButton} flex items-center justify-center`}
                  >
                    Download the file instead
                  </a>
                ) : (
                  <button type="button" onClick={onClose} className={quietButton}>
                    Later
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
