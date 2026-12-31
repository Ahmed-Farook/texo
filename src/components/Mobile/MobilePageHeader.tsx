import React from 'react';
import { ChevronLeft, Search, Settings } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';

interface MobilePageHeaderProps {
  title: string;
  /** The grey line under the title: something worth knowing about the page */
  subtitle?: string;
  /** Pages opened from another page: a way back, above the title */
  onBack?: () => void;
  backLabel?: string;
  children?: React.ReactNode;
}

export const roundButtonClass =
  'relative w-11 h-11 shrink-0 rounded-full flex items-center justify-center bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark active:scale-95 transition-transform';

/** The title every phone screen starts with. It scrolls with the page. */
export const MobilePageHeader: React.FC<MobilePageHeaderProps> = ({ title, subtitle, onBack, backLabel = 'Back', children }) => {
  const actions = children && <div className="flex items-center gap-2 shrink-0">{children}</div>;
  return (
    <div className="space-y-4">
      {onBack && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              onBack();
            }}
            aria-label={backLabel}
            className={roundButtonClass}
          >
            <ChevronLeft size={21} />
          </button>
          {actions}
        </div>
      )}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-[31px] leading-[37px] tracking-[-0.02em]">
          <h1 className="font-normal truncate text-kyoto-ink dark:text-kyoto-inkDark">{title}</h1>
          {subtitle && <p className="font-light truncate text-kyoto-soft dark:text-kyoto-softDark">{subtitle}</p>}
        </div>
        {!onBack && actions}
      </div>
    </div>
  );
};

/** The small heading above a group of cards, with an optional action on the right */
export const SectionHeading: React.FC<{ children: React.ReactNode; action?: { label: string; onClick: () => void } }> = ({
  children,
  action,
}) => (
  <div className="px-1 flex items-center justify-between gap-3">
    <h2 className="text-sm leading-[18px] font-semibold text-kyoto-ink dark:text-kyoto-inkDark">{children}</h2>
    {action && (
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          action.onClick();
        }}
        className="-my-3.5 -mr-1 h-11 px-2 text-[13px] font-medium text-kyoto-muted dark:text-kyoto-mutedDark active:opacity-60"
      >
        {action.label}
      </button>
    )}
  </div>
);

export const mobileHeaderButtonClass =
  'h-11 px-3 rounded-full text-sm font-semibold text-apple-yellow dark:text-[#A8CEF0] active:opacity-60 transition-opacity';

export const SearchButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={() => {
      triggerHaptic();
      onClick();
    }}
    aria-label="Search"
    className={roundButtonClass}
  >
    <Search size={20} strokeWidth={1.8} />
  </button>
);

export const SettingsButton: React.FC<{ onClick: () => void; hasUpdate?: boolean; hasSyncProblem?: boolean }> = ({
  onClick,
  hasUpdate,
  hasSyncProblem,
}) => (
  <button
    type="button"
    onClick={() => {
      triggerHaptic();
      onClick();
    }}
    aria-label={`Settings${hasSyncProblem ? ', sync problem' : ''}${hasUpdate ? ', update available' : ''}`}
    className={roundButtonClass}
  >
    <Settings size={20} strokeWidth={1.8} />
    {(hasUpdate || hasSyncProblem) && (
      <span
        className={`absolute top-0 right-0 w-3 h-3 rounded-full ring-2 ring-kyoto-page dark:ring-kyoto-pageDark ${
          hasSyncProblem ? 'bg-red-500' : 'bg-amber-500'
        }`}
      />
    )}
  </button>
);
