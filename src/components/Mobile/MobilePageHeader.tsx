import React from 'react';
import { Settings } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';

interface MobilePageHeaderProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  children?: React.ReactNode;
}

/** The title row every phone screen starts with. Actions go on the right. */
export const MobilePageHeader: React.FC<MobilePageHeaderProps> = ({ title, subtitle, leading, children }) => (
  <div className="px-4 pt-3 pb-2 min-h-[60px] flex items-center justify-between gap-3 shrink-0">
    <div className="flex items-center gap-1 min-w-0">
      {leading}
      <div className="min-w-0">
        <h1 className="text-2xl leading-tight font-bold tracking-tight text-[#1C2B36] dark:text-[#E8EEF3] truncate">{title}</h1>
        {subtitle && <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4]">{subtitle}</p>}
      </div>
    </div>
    <div className="flex items-center gap-1 shrink-0">{children}</div>
  </div>
);

export const mobileHeaderButtonClass =
  'h-10 px-3 rounded-xl text-sm font-semibold text-apple-yellow dark:text-[#7EAAD0] active:bg-[#E5DCCB] dark:active:bg-[#223344] transition-colors';

export const SettingsButton: React.FC<{ onClick: () => void; hasUpdate?: boolean }> = ({ onClick, hasUpdate }) => (
  <button
    type="button"
    onClick={() => {
      triggerHaptic();
      onClick();
    }}
    aria-label={hasUpdate ? 'Settings, update available' : 'Settings'}
    className="relative w-10 h-10 -mr-2 rounded-xl flex items-center justify-center text-[#5A6E82] dark:text-[#8AA0B4] active:bg-[#E5DCCB] dark:active:bg-[#223344]"
  >
    <Settings size={21} />
    {hasUpdate && (
      <span className="absolute top-2 right-1.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-[#F6EFE4] dark:ring-[#16202A]" />
    )}
  </button>
);
