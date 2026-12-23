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
    return (
      <button
        type="button"
        onClick={() => {
          triggerHaptic();
          onMenuOpenChange(false);
          onSelect(id);
        }}
        aria-current={isActive ? 'page' : undefined}
        className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
          isActive ? 'text-apple-yellow dark:text-[#A8CEF0]' : 'text-[#5A6E82] dark:text-[#8AA0B4]'
        }`}
      >
        <span
          className={`relative w-12 h-7 rounded-full flex items-center justify-center transition-colors ${
            isActive ? 'bg-[#E5DCCB] dark:bg-[#254260]' : ''
          }`}
        >
          <Icon size={20} strokeWidth={isActive ? 2.25 : 1.9} />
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
            className="absolute z-40 bottom-[76px] left-1/2 -translate-x-1/2 w-52 rounded-2xl overflow-hidden border border-[#DFD3C0] dark:border-[#263747] bg-[#FAF6EF] dark:bg-[#1C2733] shadow-xl divide-y divide-[#DFD3C0]/60 dark:divide-[#263747]"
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
                className="w-full h-[52px] px-4 flex items-center gap-3 text-[15px] font-medium text-[#1C2B36] dark:text-[#E8EEF3] active:bg-[#E5DCCB] dark:active:bg-[#223344]"
              >
                <Icon size={19} className="text-apple-yellow dark:text-[#7EAAD0]" />
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      <nav
        aria-label="Main"
        className="relative z-40 h-16 shrink-0 grid grid-cols-5 items-center px-1 border-t border-apple-border dark:border-apple-borderDark bg-[#F7F2EA] dark:bg-[#131B24] select-none"
      >
        {tab('notes', 'Notes', FileText)}
        {tab('checklists', 'Checklists', ListTodo)}
        <div className="flex justify-center">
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
            className="w-[52px] h-[52px] rounded-full bg-apple-yellow dark:bg-[#345A7D] text-white shadow-md flex items-center justify-center active:scale-95 transition-transform [-webkit-touch-callout:none]"
          >
            <Plus size={26} className={`transition-transform duration-150 ${isMenuOpen ? 'rotate-45' : ''}`} />
          </button>
        </div>
        {tab('whiteboards', 'Whiteboards', Shapes)}
        {tab('folders', 'Folders', Folder)}
      </nav>
    </>
  );
};
