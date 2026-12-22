import { useEffect, useState } from 'react';

/** True while the on-screen keyboard is taking up part of the page. */
export function useKeyboardOpen(): boolean {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    let width = window.innerWidth;
    let fullHeight = window.innerHeight;
    const check = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        fullHeight = window.innerHeight;
      }
      fullHeight = Math.max(fullHeight, window.innerHeight);
      const el = document.activeElement;
      const isTyping = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
      setIsOpen(isTyping && window.innerHeight < fullHeight - 150);
    };
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return isOpen;
}
