import { useSyncExternalStore } from 'react';

/**
 * Where the desktop layout starts: tailwind.config.js uses the same text for `md`, so keep them equal.
 * A phone held sideways is wide but very short, and keeps the phone layout. The width limit leaves out
 * tablets, which get just as short while their keyboard is open.
 */
export const DESKTOP_QUERY =
  '(min-width: 960px), (min-width: 768px) and (min-height: 501px), (min-width: 768px) and (pointer: fine)';

const desktopQuery = window.matchMedia(DESKTOP_QUERY);
export const isDesktopWidth = () => desktopQuery.matches;

const onWidthChange = (callback: () => void) => {
  desktopQuery.addEventListener('change', callback);
  return () => desktopQuery.removeEventListener('change', callback);
};
export const useIsDesktop = (): boolean => useSyncExternalStore(onWidthChange, isDesktopWidth);
