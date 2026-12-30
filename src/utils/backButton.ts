import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Things on top of the page that the phone's Back closes first, the latest one first. */
const open: (() => void)[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

export function closeOnBack(close: () => void): () => void {
  open.push(close);
  changed();
  return () => {
    const i = open.lastIndexOf(close);
    if (i >= 0) open.splice(i, 1);
    changed();
  };
}

export function useCloseOnBack(isOpen: boolean, onClose: () => void): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => (isOpen ? closeOnBack(() => closeRef.current()) : undefined), [isOpen]);
}

/** Returns whether there was something to close. */
export function handleBack(): boolean {
  const close = open[open.length - 1];
  close?.();
  return Boolean(close);
}

/** How many of those things are open. */
export const useOpenCount = (): number =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open.length
  );
