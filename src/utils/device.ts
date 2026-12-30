import { Capacitor } from '@capacitor/core';

/** texō in a browser, or added to a home screen from one. Not the Android, Mac or Windows app. */
export const isWebsite: boolean =
  typeof window !== 'undefined' &&
  window.location.protocol.startsWith('http') &&
  !Capacitor.isNativePlatform() &&
  !window.electronAPI;

/** A phone or tablet, where keyboard shortcuts mean nothing. */
export const isTouchDevice = (): boolean =>
  Capacitor.isNativePlatform() ||
  (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
