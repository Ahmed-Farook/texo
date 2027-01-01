import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { useCloseOnBack } from '../../utils/backButton';
import { Placement, placeNear } from './toolbarPlacement';
import type { ToolbarTool } from './EditorToolbar';

interface ToolbarMenuProps {
  anchor: HTMLElement;
  tools: ToolbarTool[];
  onRun: (tool: ToolbarTool) => void;
  onClose: () => void;
}

const WIDTH = 208;

/** The tools that didn't fit in the bar. The note keeps its selection while this is open. */
export const ToolbarMenu: React.FC<ToolbarMenuProps> = ({ anchor, tools, onRun, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  useCloseOnBack(true, onClose);

  useLayoutEffect(() => {
    setPlace(placeNear(anchor, WIDTH, tools.length * 36 + 12));
  }, [anchor, tools.length]);

  useEffect(() => {
    const items = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return onClose();
      const all = items();
      const at = all.indexOf(document.activeElement as HTMLElement);
      // Typing in the note goes on as usual unless the menu was opened from the keyboard
      const inMenu = at >= 0 || document.activeElement === anchor;
      if (e.key === 'Escape') {
        onClose();
        if (inMenu) anchor.focus();
      } else if (!inMenu) {
        return;
      } else if (e.key === 'ArrowDown') all[(at + 1) % all.length]?.focus();
      else if (e.key === 'ArrowUp') all[at <= 0 ? all.length - 1 : at - 1]?.focus();
      else if (e.key === 'Home') all[0]?.focus();
      else if (e.key === 'End') all[all.length - 1]?.focus();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const handleOutside = (e: Event) => {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', onClose);
    document.addEventListener('pointerdown', handleOutside, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('pointerdown', handleOutside, true);
    };
  }, [anchor, onClose]);

  if (!place) return null;
  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="More tools"
      onMouseDown={(e) => e.preventDefault()}
      style={{ position: 'fixed', ...place, width: WIDTH, zIndex: 9999999 }}
      className="overflow-y-auto p-1.5 rounded-[20px] bg-kyoto-card dark:bg-kyoto-cardDark border border-kyoto-line dark:border-kyoto-lineDark shadow-xl select-none"
    >
      {tools.map((tool, i) => (
        <React.Fragment key={tool.id}>
          {i > 0 && tools[i - 1].group !== tool.group && (
            <div className="h-px mx-3 my-1 bg-kyoto-line dark:bg-kyoto-lineDark" />
          )}
          <button
            type="button"
            role={tool.active === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={tool.active}
            disabled={tool.disabled}
            onClick={() => onRun(tool)}
            className={`w-full h-9 px-3 flex items-center gap-3 rounded-full text-[13px] text-left outline-none transition-colors hover:bg-kyoto-page dark:hover:bg-kyoto-lineDark focus-visible:bg-kyoto-page dark:focus-visible:bg-kyoto-lineDark disabled:opacity-35 disabled:pointer-events-none ${
              tool.danger ? 'text-red-600 dark:text-red-400' : 'text-kyoto-ink dark:text-kyoto-inkDark'
            }`}
          >
            <span className="w-4 flex justify-center text-sm font-semibold" aria-hidden="true">
              {tool.icon ?? tool.text?.[0]}
            </span>
            <span className="flex-1 truncate">{tool.label}</span>
            {tool.active && <Check size={14} className="shrink-0" />}
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body
  );
};
