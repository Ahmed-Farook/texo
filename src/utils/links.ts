import { Capacitor } from '@capacitor/core';

const SAFE_PROTOCOLS = ['https:', 'http:', 'mailto:', 'tel:'];

/** Notes can come from other people, so only web, email and phone links count as links. */
export function isSafeLink(url: string | null | undefined): url is string {
  try {
    return SAFE_PROTOCOLS.includes(new URL(url || '').protocol);
  } catch (_) {
    return false;
  }
}

/** Turns what someone typed ("example.com", "me@example.com") into a link. Null if it can't be one. */
export function toLink(typed: string): string | null {
  const text = typed.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(text)) return isSafeLink(text) ? text : null;
  if (/^[^@/:]+@[^@/:]+\.[^@/:.]+$/.test(text)) return `mailto:${text}`;
  // "javascript:..." and the like; "example.com:8080" is fine
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)) return null;
  return /^[^/?#]+\.[^/?#.]{2,}([/?#]|$)|^[^/?#]+\.[^/?#]+:\d+([/?#]|$)/.test(text) && isSafeLink(`https://${text}`) ? `https://${text}` : null;
}

const WEB_ADDRESS = /(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;

/** Web addresses written out in a text, and where they are. */
export function findWebAddresses(text: string): { start: number; end: number; url: string }[] {
  if (!/:\/\/|www\./i.test(text)) return [];
  const found: { start: number; end: number; url: string }[] = [];
  for (const match of text.matchAll(WEB_ADDRESS)) {
    if (/[\p{L}\p{N}_]/u.test(text[match.index - 1] || '')) continue;
    let address = match[0];
    // The end of a sentence isn't part of the address, but the bracket in "wiki/Mercury_(planet)" is
    for (;;) {
      const last = address[address.length - 1];
      const opening = ({ ')': '(', ']': '[', '}': '{' } as Record<string, string | undefined>)[last];
      const isExtra = opening ? address.split(last).length > address.split(opening).length : /[.,;:!?*_~…”’»]/.test(last);
      if (!isExtra) break;
      address = address.slice(0, -1);
    }
    const url = toLink(address);
    if (url) found.push({ start: match.index, end: match.index + address.length, url });
  }
  return found;
}

/** Opens a link in the browser (or the mail or phone app). */
export function openLink(url: string): void {
  if (isSafeLink(url)) window.open(url, '_blank', 'noopener,noreferrer');
}

/** "example.com" for a web address, the address itself for email and phone. */
export function linkName(url: string): string {
  try {
    const { protocol, host, pathname } = new URL(url);
    return protocol.startsWith('http') ? host.replace(/^www\./, '') : decodeURIComponent(pathname);
  } catch (_) {
    return url;
  }
}

/** Downloads a picture from a website. Null if the site doesn't allow it or it isn't a picture. */
export async function loadPicture(url: string): Promise<Blob | null> {
  if (!/^https?:/i.test(url)) return null;
  try {
    let blob: Blob;
    const viaDesktop = window.electronAPI?.loadPicture;
    if (viaDesktop) {
      const file = await viaDesktop(url);
      if (!file) return null;
      blob = await (await fetch(`data:${file.type};base64,${file.data}`)).blob();
    } else if (Capacitor.isNativePlatform()) {
      const { CapacitorHttp } = await import('@capacitor/core');
      const { status, data, headers } = await CapacitorHttp.get({ url, responseType: 'blob', connectTimeout: 15000, readTimeout: 20000 });
      const type = Object.entries(headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1]?.split(';')[0].trim();
      if (status !== 200 || !type?.startsWith('image/')) return null;
      blob = await (await fetch(`data:${type};base64,${String(data).replace(/\s/g, '')}`)).blob();
    } else {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) });
      if (!response.ok) return null;
      blob = await response.blob();
    }
    return blob.type.startsWith('image/') ? blob : null;
  } catch (_) {
    return null;
  }
}
