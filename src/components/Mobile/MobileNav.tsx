import React, { useEffect, useRef } from 'react';
import { FileText, Folder, ListTodo, PenLine, Plus, Shapes } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';

export type MobileTab = 'notes' | 'checklists' | 'whiteboards' | 'folders';
export type NewItemKind = 'note' | 'checklist' | 'drawing' | 'whiteboard';

interface MobileNavProps {
  /** Null on pages that aren't in the bar, like Settings */
  active: MobileTab | null;
  isMenuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onSelect: (tab: MobileTab) => void;
  /** Tapping +: a new item of the section that's open */
  onCreate: () => void;
  /** Holding + and picking a type */
  onCreateKind: (kind: NewItemKind) => void;
}

const HOLD_MS = 380;

type NavIcon = React.FC<{ size: number }>;

// Solid versions of the tab icons. Details are cut out in the bar's own color.
const solid = (children: React.ReactNode): NavIcon => ({ size }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);
const cutout = 'fill-none stroke-kyoto-card dark:stroke-kyoto-cardDark';

export const solidIcons: Record<MobileTab, NavIcon> = {
  notes: solid(
    <>
      <path d="M6 2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
      <path className={cutout} d="M8 9h3M8 13h8M8 17h8" />
    </>
  ),
  checklists: solid(
    <>
      <rect x="3" y="4" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <path className={cutout} strokeWidth={1.75} d="m4.6 17.6 1.4 1.4 2.5-2.7" />
      <path strokeWidth={2.75} d="M14.5 7.5H21M14.5 17.5H21" />
    </>
  ),
  whiteboards: ({ size }) => <Shapes size={size} fill="currentColor" />,
  folders: ({ size }) => <Folder size={size} fill="currentColor" />,
};

const menuItems = [
  { kind: 'note', label: 'Note', Icon: FileText },
  { kind: 'checklist', label: 'Checklist', Icon: ListTodo },
  { kind: 'drawing', label: 'Drawing', Icon: PenLine },
  { kind: 'whiteboard', label: 'Whiteboard', Icon: Shapes },
] as const;

export const MobileNav: React.FC<MobileNavProps> = ({
  active,
  isMenuOpen,
  onMenuOpenChange,
  onSelect,
  onCreate,
  onCreateKind,
}) => {
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasHeldRef = useRef(false);

  const cancelHold = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
  };
  useEffect(() => cancelHold, []);

  const startHold = () => {
    cancelHold();
    wasHeldRef.current = false;
    if (isMenuOpen) return;
    holdTimerRef.current = setTimeout(() => {
      wasHeldRef.current = true;
      triggerHaptic();
      onMenuOpenChange(true);
    }, HOLD_MS);
  };

  const tab = (id: MobileTab, label: string, Icon: typeof Folder) => {
    const isActive = active === id;
    const SolidIcon = solidIcons[id];
    return (
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          onMenuOpenChange(false);
          onSelect(id);
        }}
        aria-current={isActive ? 'page' : undefined}
        className={`flex-auto h-[60px] px-0.5 flex flex-col items-center justify-center gap-0.5 transition-colors ${
          isActive ? 'text-apple-yellow dark:text-[#A8CEF0]' : 'text-kyoto-muted dark:text-kyoto-mutedDark'
        }`}
      >
        <span className="h-7 flex items-center justify-center">
          {isActive ? <SolidIcon size={22} /> : <Icon size={22} strokeWidth={1.9} />}
        </span>
        <span className={`text-[11px] leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>{label}</span>
      </button>
    );
  };

  return (
    <>
      {isMenuOpen && (
        <>
          <div
            className="absolute inset-0 z-30 bg-black/30 dark:bg-black/50 animate-in fade-in duration-150"
            onClick={() => onMenuOpenChange(false)}
          />
          <div
            role="menu"
            aria-label="Create"
            className="absolute z-40 bottom-[84px] right-3.5 w-52 rounded-[22px] overflow-hidden bg-kyoto-card dark:bg-kyoto-cardDark shadow-xl divide-y divide-kyoto-line dark:divide-kyoto-lineDark"
          >
            {menuItems.map(({ kind, label, Icon }) => (
              <button
                key={kind}
                type="button"
                role="menuitem"
                onClick={() => {
                  onMenuOpenChange(false);
                  onCreateKind(kind);
                }}
                className="w-full h-[52px] px-4 flex items-center gap-3 text-[15px] font-medium text-kyoto-ink dark:text-kyoto-inkDark active:bg-kyoto-page dark:active:bg-kyoto-lineDark"
              >
                <Icon size={19} className="text-apple-yellow dark:text-[#7EAAD0]" />
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      {/* The list fades out behind the bar instead of being cut off by it */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 z-20 h-28 pointer-events-none bg-gradient-to-t from-kyoto-page dark:from-kyoto-pageDark from-30% to-transparent"
      />
      <nav
        aria-label="Main"
        className="absolute z-40 bottom-3 inset-x-3.5 mx-auto max-w-[480px] flex items-center gap-2.5 select-none"
      >
        <div className="flex-1 min-w-0 flex px-1.5 rounded-full bg-kyoto-card/95 dark:bg-kyoto-cardDark/95 shadow-[0_8px_24px_rgba(60,45,20,0.16)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
          {tab('notes', 'Notes', FileText)}
          {tab('checklists', 'Checklists', ListTodo)}
          {tab('whiteboards', 'Whiteboards', Shapes)}
          {tab('folders', 'Folders', Folder)}
        </div>
        <button
          type="button"
          aria-label={isMenuOpen ? 'Close menu' : active === 'checklists' ? 'New checklist' : active === 'whiteboards' ? 'New whiteboard' : 'New note'}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          onPointerDown={startHold}
          onPointerUp={cancelHold}
          onPointerLeave={cancelHold}
          onPointerCancel={cancelHold}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            cancelHold();
            if (wasHeldRef.current) {
              wasHeldRef.current = false;
              return;
            }
            if (isMenuOpen) onMenuOpenChange(false);
            else onCreate();
          }}
          className="w-[60px] h-[60px] shrink-0 rounded-full bg-apple-yellow dark:bg-[#A8CEF0] text-white dark:text-kyoto-pageDark shadow-[0_8px_24px_rgba(60,45,20,0.2)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] flex items-center justify-center active:scale-95 transition-transform [-webkit-touch-callout:none]"
        >
          <Plus size={26} className={`transition-transform duration-150 ${isMenuOpen ? 'rotate-45' : ''}`} />
        </button>
      </nav>
    </>
  );
};
