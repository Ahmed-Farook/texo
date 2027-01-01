export interface Placement {
  top?: number;
  bottom?: number;
  left: number;
  maxWidth: number;
  maxHeight: number;
}

const EDGE = 8;

/** Where a panel opens beside a toolbar button: away from the nearer edge, and never off the screen. */
export function placeNear(button: HTMLElement, width: number, height: number): Placement {
  const rect = button.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(rect.left, window.innerWidth - width - EDGE));
  const maxWidth = window.innerWidth - EDGE * 2;
  const above = rect.top - EDGE * 2;
  const below = window.innerHeight - rect.bottom - EDGE * 2;
  const opensUp = rect.top > window.innerHeight / 2;
  const room = opensUp ? above : below;
  // A very short window (zoomed in a lot) has no room on either side: cover the bar and scroll
  if (room < Math.min(height, 160)) return { top: EDGE, left, maxWidth, maxHeight: window.innerHeight - EDGE * 2 };
  return opensUp
    ? { bottom: window.innerHeight - rect.top + EDGE, left, maxWidth, maxHeight: room }
    : { top: rect.bottom + EDGE, left, maxWidth, maxHeight: room };
}
