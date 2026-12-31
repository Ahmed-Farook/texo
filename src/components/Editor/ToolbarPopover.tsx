import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useCloseOnBack } from '../../utils/backButton';

interface ToolbarPopoverProps {
  anchor: HTMLButtonElement;
  onClose: () => void;
  children: React.ReactNode;
  menuId?: string;
}

/** The editor clips its contents. Keep tool menus in the viewport, above a bottom bar or below a top bar. */
export function ToolbarPopover({ anchor, onClose, children, menuId }: ToolbarPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  useCloseOnBack(true, onClose);

  useLayoutEffect(() => {
    const panel = ref.current!;
    const rect = anchor.getBoundingClientRect();
    const bar = anchor.closest('.editor-toolbar')?.getBoundingClientRect() ?? rect;
    const above = bar.top > window.innerHeight / 2;
    const edge = above ? window.innerHeight - bar.top : bar.bottom;
    const left = menuId ? rect.right - panel.offsetWidth : rect.left;
    panel.style.left = `${Math.max(8, Math.min(left, window.innerWidth - panel.offsetWidth - 8))}px`;
    panel.style[above ? 'bottom' : 'top'] = `${edge + 4}px`;
    panel.style.maxHeight = `${Math.max(0, window.innerHeight - edge - 12)}px`;

    const items = () => [...panel.querySelectorAll<HTMLButtonElement>('button:enabled')];
    // Pointer users keep their text selection and on-screen keyboard.
    if (document.activeElement === anchor) items()[0]?.focus({ preventScroll: true });

    const dismissOutside = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(panel) && !path.includes(anchor)) onClose();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation(); // Escape would otherwise close the note.
        if (panel.contains(document.activeElement)) anchor.focus({ preventScroll: true });
        onClose();
      } else if (menuId && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const buttons = items();
        if (!buttons.length) return;
        const index = buttons.findIndex(button => button === document.activeElement);
        const next = event.key === 'Home' ? 0
          : event.key === 'End' ? buttons.length - 1
          : event.key === 'ArrowDown' ? index + 1
          : index < 0 ? buttons.length - 1 : index - 1;
        buttons[(next + buttons.length) % buttons.length].focus();
      }
    };

    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', dismissOutside, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', dismissOutside, true);
      window.removeEventListener('resize', onClose);
    };
  }, [anchor, menuId, onClose]);

  return createPortal(
    <div
      ref={ref}
      id={menuId}
      role={menuId ? 'menu' : undefined}
      aria-label={menuId ? 'More tools' : undefined}
      onMouseDown={event => event.preventDefault()}
      className={`toolbar-popover fixed z-50 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain select-none rounded-xl shadow-xl text-xs bg-[#FAF6EF] dark:bg-[#1C2733] border border-apple-border dark:border-apple-borderDark ${menuId ? 'w-56 p-1' : 'w-72 p-3'}`}
    >
      {children}
    </div>,
    document.body
  );
}
