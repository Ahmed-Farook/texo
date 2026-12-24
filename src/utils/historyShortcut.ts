/** Cmd/Ctrl+Z is undo; Cmd/Ctrl+Shift+Z and Ctrl+Y are redo. */
export function getHistoryShortcut(e: KeyboardEvent): 'undo' | 'redo' | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const key = e.key.toLowerCase(); // Shift reports "Z"
  if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && e.ctrlKey && !e.shiftKey) return 'redo';
  return null;
}
