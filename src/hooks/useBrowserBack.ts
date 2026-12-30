import { useEffect, useRef, useState } from 'react';

const depthOf = (state: unknown): number => (state as { texoDepth?: number } | null)?.texoDepth ?? 0;

/**
 * On the website, makes the phone's Back button or swipe step back through texō, like in the app,
 * instead of leaving it. The browser's history gets one entry for each step `goBack` can take.
 * @param depth How many steps there are now; 0 leaves Back to the browser
 */
export function useBrowserBack(depth: number, goBack: () => unknown): void {
  const goBackRef = useRef(goBack);
  goBackRef.current = goBack;
  /** The entries added so far, which a reload keeps */
  const entriesRef = useRef(depthOf(window.history.state));
  /** Set while the browser is still on its way to an entry we sent it to */
  const movingRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    const arrived = () => {
      if (movingRef.current) clearTimeout(movingRef.current);
      movingRef.current = null;
      entriesRef.current = depthOf(window.history.state);
      setRound((n) => n + 1);
    };
    const move = (steps: number) => {
      movingRef.current = setTimeout(arrived, 1000); // In case the browser never gets there
      window.history.go(steps);
    };

    const onPopState = () => {
      if (movingRef.current) return arrived();
      const entry = depthOf(window.history.state);
      const steps = entry - entriesRef.current;
      // Forward has nothing to reopen
      if (steps > 0) return move(-steps);
      if (steps === 0) return;
      entriesRef.current = entry;
      goBackRef.current();
      setRound((n) => n + 1);
    };
    window.addEventListener('popstate', onPopState);

    if (!movingRef.current) {
      // One entry per step, each added right after a tap: browsers skip entries that no tap led to
      while (entriesRef.current < depth) {
        entriesRef.current += 1;
        window.history.pushState({ texoDepth: entriesRef.current }, '');
      }
      if (entriesRef.current > depth) move(depth - entriesRef.current);
    }
    return () => window.removeEventListener('popstate', onPopState);
  }, [depth, round]);
}
