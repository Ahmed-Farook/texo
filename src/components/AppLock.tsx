import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { TexoMark } from './common/TexoMark';
import { AWAY_MS, applyRecentsPreview, canUseAppLock, confirmOwner, getReason, isAppLockOn } from '../utils/appLock';

/**
 * With the app lock on, nothing below this is on the page until the owner is recognised: when texō
 * opens, and after a minute away. Notes keep syncing, because that happens above it.
 */
export const AppLock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isLocked, setIsLocked] = useState(isAppLockOn);
  const [isAsking, setIsAsking] = useState(false);
  const isAskingRef = useRef(false);
  const awaySinceRef = useRef<number | null>(document.hidden ? Date.now() : null);

  const unlock = useCallback(async () => {
    if (isAskingRef.current) return;
    isAskingRef.current = true;
    setIsAsking(true);
    // Without a screen lock there's nothing to ask for. Removing it needed the owner's PIN.
    const isOwner = !(await canUseAppLock()) || (await confirmOwner(getReason('open your notes')));
    isAskingRef.current = false;
    setIsAsking(false);
    // Entering a PIN happens on another screen, which doesn't count as leaving
    awaySinceRef.current = null;
    if (isOwner) setIsLocked(false);
  }, []);

  useEffect(() => {
    applyRecentsPreview();
    const onChange = () => {
      if (document.hidden) {
        awaySinceRef.current ??= Date.now();
        return;
      }
      const awaySince = awaySinceRef.current;
      awaySinceRef.current = null;
      if (awaySince !== null && Date.now() - awaySince >= AWAY_MS && isAppLockOn() && !isAskingRef.current) setIsLocked(true);
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  // Ask right away, but only on a screen someone is looking at
  useEffect(() => {
    if (!isLocked) return;
    if (!document.hidden) {
      unlock();
      return;
    }
    const onShow = () => !document.hidden && unlock();
    document.addEventListener('visibilitychange', onShow, { once: true });
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [isLocked, unlock]);

  if (!isLocked) return <>{children}</>;
  return (
    <main className="h-full w-full flex flex-col items-center justify-center gap-6 p-6 bg-[#F7F2EA] dark:bg-[#131B24] text-[#1C2B36] dark:text-[#E8EEF3] select-none [app-region:drag]">
      <TexoMark size={64} />
      <div className="text-center space-y-1">
        <h1 className="text-lg font-semibold">texō is locked</h1>
        <p className="text-sm text-[#4A5D6E] dark:text-[#A9BCCD]">Unlock it to see your notes.</p>
      </div>
      <button
        type="button"
        disabled={isAsking}
        onClick={unlock}
        className="h-12 px-8 flex items-center gap-2 rounded-xl bg-[#213A50] dark:bg-[#345A7D] text-white text-base font-semibold disabled:opacity-60 [app-region:no-drag]"
      >
        <Lock size={18} />
        Unlock
      </button>
    </main>
  );
};
