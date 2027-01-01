import React from 'react';
import { X } from 'lucide-react';
import { UpdateInfo } from '../../utils/updateChecker';
import { triggerHaptic } from '../../utils/haptics';

interface UpdateBannerProps {
  updateInfo: UpdateInfo;
  onOpenDetails: () => void;
  onDismiss: () => void;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({ updateInfo, onOpenDetails, onDismiss }) => (
  <aside
    aria-label="Software update notification"
    className="mx-4 md:mx-3 mt-2 md:mt-0 md:mb-3 rounded-[18px] bg-kyoto-card dark:bg-kyoto-cardDark shrink-0 flex items-center gap-2 pl-4 pr-1.5 py-1.5 md:py-1 text-[#1C2B36] dark:text-[#E8EEF3] select-none animate-in slide-in-from-top-2 duration-200 [app-region:no-drag]"
  >
    <p className="flex-1 min-w-0 truncate text-sm md:text-[13px] font-medium">
      texō {updateInfo.latestVersion} is ready
    </p>
    <button
      type="button"
      onClick={() => {
        triggerHaptic();
        onOpenDetails();
      }}
      className="shrink-0 h-9 md:h-7 px-4 md:px-3.5 rounded-full bg-[#213A50] hover:bg-[#172A3C] dark:bg-[#345A7D] dark:hover:bg-[#3E6A92] text-white text-sm md:text-xs font-semibold active:scale-95 transition"
    >
      Update
    </button>
    <button
      type="button"
      onClick={() => {
        triggerHaptic();
        onDismiss();
      }}
      aria-label="Dismiss update"
      title="Dismiss"
      className="shrink-0 w-10 h-9 md:w-7 md:h-7 flex items-center justify-center rounded-full text-[#4A5D6E] dark:text-[#A9BCCD] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
    >
      <X size={16} />
    </button>
  </aside>
);
