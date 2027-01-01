import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Download, Share2 } from 'lucide-react';
import { closeOnBack } from '../../utils/backButton';
import { triggerHaptic } from '../../utils/haptics';

type Choice = 'save' | 'share' | null;

const Sheet: React.FC<{ filename: string; onChoose: (choice: Choice) => void }> = ({ filename, onChoose }) => {
  useEffect(() => closeOnBack(() => onChoose(null)), [onChoose]);
  const option = (choice: Choice, icon: React.ReactNode, title: string, detail: string) => (
    <button
      type="button"
      onClick={() => {
        triggerHaptic();
        onChoose(choice);
      }}
      className="w-full min-h-[60px] px-4 py-2.5 flex items-center gap-4 text-left rounded-xl active:bg-black/5 dark:active:bg-white/10"
    >
      <span className="shrink-0 text-[#213A50] dark:text-[#7EAAD0]">{icon}</span>
      <span>
        <span className="block text-base font-semibold">{title}</span>
        <span className="block text-sm text-[#4A5D6E] dark:text-[#A9BCCD]">{detail}</span>
      </span>
    </button>
  );
  return (
    <div className="fixed inset-0 z-[160] flex items-end sm:items-center justify-center bg-black/50 select-none" onClick={() => onChoose(null)}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        onClick={(e) => e.stopPropagation()}
        style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
        className="w-full sm:max-w-sm p-3 rounded-t-3xl sm:rounded-3xl bg-kyoto-card dark:bg-kyoto-cardDark text-[#1C2B36] dark:text-[#E8EEF3] shadow-2xl"
      >
        <p className="px-4 pt-2 pb-2 text-sm font-medium break-all text-[#4A5D6E] dark:text-[#A9BCCD]">{filename}</p>
        {option('save', <Download size={22} />, 'Save to this phone', 'Choose the folder')}
        {option('share', <Share2 size={22} />, 'Share', 'Send it to another app')}
        <button type="button" onClick={() => onChoose(null)} className="w-full h-12 mt-1 text-base font-semibold rounded-xl">
          Cancel
        </button>
      </div>
    </div>
  );
};

/** Android: asks where an exported file should go. Null if it was cancelled. */
export function askSaveOrShare(filename: string): Promise<Choice> {
  return new Promise((resolve) => {
    const mount = document.body.appendChild(document.createElement('div'));
    const root = createRoot(mount);
    let isDone = false;
    const onChoose = (choice: Choice) => {
      if (isDone) return;
      isDone = true;
      resolve(choice);
      setTimeout(() => {
        root.unmount();
        mount.remove();
      });
    };
    root.render(<Sheet filename={filename} onChoose={onChoose} />);
  });
}
