import { Capacitor } from '@capacitor/core';

/** A phone or tablet, where keyboard shortcuts mean nothing. */
export const isTouchDevice = (): boolean =>
  Capacitor.isNativePlatform() ||
  (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
