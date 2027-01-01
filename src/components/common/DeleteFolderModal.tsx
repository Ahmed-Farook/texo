import React, { useEffect } from 'react';
import { Trash2, AlertTriangle } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';

interface DeleteFolderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  folderName?: string;
  folderCount?: number;
}

export const DeleteFolderModal: React.FC<DeleteFolderModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  folderName,
  folderCount = 1,
}) => {
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onConfirm]);

  if (!isOpen) return null;

  const isBulk = (folderCount ?? 1) > 1;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150 select-none"
      role="dialog"
      aria-modal="true"
    >
      {/* Backdrop click dismiss */}
      <div className="absolute inset-0" onClick={onClose} />

      {/* Dialog Card */}
      <div className="relative w-full max-w-sm bg-kyoto-card dark:bg-kyoto-cardDark rounded-[26px] shadow-2xl p-5 space-y-4 animate-in zoom-in-95 duration-150 z-10 text-[#1C2B36] dark:text-[#E8EEF3]">
        <div className="flex items-start space-x-3.5">
          <div className="w-10 h-10 rounded-full bg-red-500/10 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <Trash2 size={20} strokeWidth={2.2} />
          </div>
          <div className="space-y-1 pr-2">
            <h3 className="text-sm font-semibold text-[#1C2B36] dark:text-[#E8EEF3]">
              {isBulk ? `Delete ${folderCount} Folders?` : `Delete "${folderName || 'Folder'}"?`}
            </h3>
            <p className="text-xs text-[#6E7E8E] dark:text-[#8AA0B4] leading-relaxed">
              {isBulk
                ? `Are you sure you want to delete these ${folderCount} folders? All notes inside will be moved to the Notes folder.`
                : `Are you sure you want to delete "${folderName}"? All notes inside will be moved to the Notes folder.`}
            </p>
          </div>
        </div>

        {/* Buttons */}
        <div className="flex items-center justify-end space-x-2 pt-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              onClose();
            }}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#6E7E8E] dark:text-[#8AA0B4] bg-[#EFE7D8]/80 dark:bg-[#1C2733] hover:bg-[#E5DCCB] dark:hover:bg-[#25394C] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              onConfirm();
            }}
            className="px-3.5 py-2 rounded-full text-xs font-semibold text-white bg-red-600 hover:bg-red-700 active:scale-98 shadow-xs transition-all"
          >
            {isBulk ? `Delete Folders` : `Delete Folder`}
          </button>
        </div>
      </div>
    </div>
  );
};

