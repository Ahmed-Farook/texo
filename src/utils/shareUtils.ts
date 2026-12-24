import { Capacitor } from '@capacitor/core';
import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate';
import { supabase } from '../lib/supabase';

export interface SharedNoteData {
  title: string;
  content: string;
  strokes?: string;
}

const SLUG_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateShareSlug(length: number = 12): string {
  let slug = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const randomBytes = new Uint8Array(length);
    crypto.getRandomValues(randomBytes);
    for (let i = 0; i < length; i++) {
      slug += SLUG_ALPHABET[randomBytes[i] % SLUG_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      slug += SLUG_ALPHABET.charAt(Math.floor(Math.random() * SLUG_ALPHABET.length));
    }
  }
  return slug;
}

/**
 * The end of a link's code comes from the note's id, so any of the account's devices can find the
 * links of a note. The random part before it is what keeps the link secret.
 */
async function noteCode(noteId: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`texo-share:${noteId}`));
  return Array.from(new Uint8Array(hash).slice(0, 6), (b) => SLUG_ALPHABET[b % SLUG_ALPHABET.length]).join('');
}

function siteBase(): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (origin.startsWith('http') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
    return origin.replace(/\/$/, '');
  }
  return 'https://texo-notes.vercel.app';
}

type ShareableNote = { id: string; title?: string; content?: string; drawingStrokes?: string };

const sharedCopyOf = (note: ShareableNote) => ({
  title: note.title?.trim() || 'Shared Note',
  content: note.content || '',
  strokes: note.drawingStrokes || null,
});

export interface NoteShare {
  url: string;
  /** Empty when the link holds the note itself */
  slug: string;
  /** Only links made while signed in can be stopped */
  canStop: boolean;
  /** The note was edited after it was shared; the link still shows the earlier version */
  isOutdated: boolean;
}

// Longer links get cut off by chat apps and browsers
const MAX_LINK_LENGTH = 30_000;

/** Its message is shown to the reader. */
export class ShareError extends Error {}

function limitError(err: unknown): ShareError | null {
  const hint = (err as { hint?: string } | null)?.hint;
  if (hint === 'share_too_big') return new ShareError('This note is too big to share. Remove some pictures and try again.');
  if (hint === 'share_limit') {
    return new ShareError('Your shared notes take up too much space. Stop sharing some in Settings, then try again.');
  }
  return null;
}

/**
 * Creates a short link like `https://texo-notes.vercel.app/s/<code>`. Only someone with it can open the note.
 * Without an account, or if the cloud can't be reached, the link holds the note itself.
 */
export async function createShareLink(note: ShareableNote, userId: string | null): Promise<NoteShare> {
  if (!userId) return createSelfContainedLink(note, 'This note is too long to share without an account. Sign in, then create the link.');
  try {
    const slug = generateShareSlug() + (await noteCode(note.id));
    const { error } = await supabase
      .from('shared_notes')
      .insert([{ slug, ...sharedCopyOf(note), user_id: userId }]);
    if (error) throw error;
    return { url: `${siteBase()}/s/${slug}`, slug, canStop: true, isOutdated: false };
  } catch (err) {
    const limit = limitError(err);
    if (limit) throw limit;
    console.warn('Could not create a short share link:', err);
    return createSelfContainedLink(note, "Couldn't reach the cloud to create a link. Check your connection and try again.");
  }
}

function createSelfContainedLink(note: ShareableNote, tooLong: string): NoteShare {
  const url = buildShareUrl(note);
  if (url.length > MAX_LINK_LENGTH) throw new ShareError(tooLong);
  return { url, slug: '', canStop: false, isOutdated: false };
}

/** The link this note is already shared with, if any. Throws if the cloud can't be reached. */
export async function findNoteShare(note: ShareableNote, userId: string): Promise<NoteShare | null> {
  const { data, error } = await supabase
    .from('shared_notes')
    .select('slug, title, content, strokes')
    .eq('user_id', userId)
    .like('slug', `%${await noteCode(note.id)}`)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  const now = sharedCopyOf(note);
  return {
    url: `${siteBase()}/s/${row.slug}`,
    slug: row.slug,
    canStop: true,
    isOutdated: row.title !== now.title || row.content !== now.content || (row.strokes || null) !== now.strokes,
  };
}

/** Shows the note as it is now to everyone who has the link. */
export async function updateNoteShare(slug: string, note: ShareableNote): Promise<void> {
  const { data, error } = await supabase
    .from('shared_notes')
    .update(sharedCopyOf(note))
    .eq('slug', slug)
    .select('slug');
  if (error) throw limitError(error) ?? error;
  if (!data?.length) throw new Error('This link is no longer shared');
}

/** Turns off every link of one note. */
export async function stopSharingNote(noteId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('shared_notes')
    .delete()
    .eq('user_id', userId)
    .like('slug', `%${await noteCode(noteId)}`);
  if (error) throw error;
}

export interface SharedLink {
  slug: string;
  title: string;
  createdAt: string;
  url: string;
}

/** Every link this account has shared, including ones made by older versions. */
export async function listSharedLinks(userId: string): Promise<SharedLink[]> {
  const { data, error } = await supabase
    .from('shared_notes')
    .select('slug, title, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => ({
    slug: row.slug,
    title: row.title || 'Shared Note',
    createdAt: row.created_at,
    url: `${siteBase()}/s/${row.slug}`,
  }));
}

export async function stopSharedLink(slug: string, userId: string): Promise<void> {
  const { error } = await supabase.from('shared_notes').delete().eq('user_id', userId).eq('slug', slug);
  if (error) throw error;
}

/**
 * Fetches a public shared note by its short slug from Supabase.
 */
export async function fetchSharedNoteFromSupabase(slug: string): Promise<SharedNoteData | null> {
  if (!slug || !slug.trim()) return null;
  const cleanSlug = slug.trim();

  try {
    let { data, error } = await supabase.rpc('get_shared_note', { p_slug: cleanSlug }).maybeSingle<SharedNoteData>();
    if (error?.code === 'PGRST202') {
      // supabase/private_share_links_migration.sql hasn't been run yet
      ({ data, error } = await supabase
        .from('shared_notes')
        .select('title, content, strokes')
        .eq('slug', cleanSlug)
        .maybeSingle<SharedNoteData>());
    }

    if (error || !data) {
      console.warn('Shared note lookup failed or not found for slug:', cleanSlug, error);
      return null;
    }

    return {
      title: data.title || 'Shared Note',
      content: data.content || '',
      strokes: data.strokes || undefined,
    };
  } catch (err) {
    console.warn('Error fetching shared note from Supabase:', err);
    return null;
  }
}

/**
 * Detects if the current URL contains a short slug (/s/<slug> or ?s=<slug>).
 */
export function getShareSlugFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (Capacitor.isNativePlatform()) return null;

  try {
    // 1. Path format: /s/<slug> or /share/<slug>
    const pathname = window.location.pathname;
    const match = pathname.match(/^\/(?:s|share)\/([a-zA-Z0-9_-]+)/i);
    if (match && match[1] && match[1].length <= 20) {
      return match[1].trim();
    }

    // 2. Query param: ?s=<slug> or ?share=<slug> (short, alphanumeric)
    const params = new URLSearchParams(window.location.search);
    const paramSlug = params.get('s') || params.get('slug') || params.get('share');
    if (paramSlug && paramSlug.length <= 20 && /^[a-zA-Z0-9_-]+$/.test(paramSlug)) {
      return paramSlug.trim();
    }

    // 3. Hash format: #s=<slug> (short, alphanumeric, not a base64 block)
    const hash = window.location.hash;
    if (hash.startsWith('#s=') || hash.startsWith('#/s/')) {
      const hashVal = hash.replace(/^#(?:\/s\/|s=)/, '').split('&')[0];
      if (hashVal && hashVal.length <= 20 && /^[a-zA-Z0-9_-]+$/.test(hashVal)) {
        return hashVal.trim();
      }
    }
  } catch (_) {}

  return null;
}

function uint8ToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToUint8(str: string): Uint8Array {
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Creates a highly compressed, URL-safe base64 string for sharing a note.
 */
export function createSharePayload(note: { title?: string; content?: string; drawingStrokes?: string }): string {
  try {
    const compact = note.drawingStrokes
      ? [note.title || '', note.content || '', note.drawingStrokes]
      : [note.title || '', note.content || ''];
    const jsonStr = JSON.stringify(compact);
    const u8 = strToU8(jsonStr);
    const compressed = deflateSync(u8, { level: 9 });
    return uint8ToBase64Url(compressed);
  } catch (e) {
    console.warn('Payload compression fallback:', e);
    const fallback = JSON.stringify({
      title: note.title || '',
      content: note.content || '',
      strokes: note.drawingStrokes || undefined,
    });
    return btoa(unescape(encodeURIComponent(fallback)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }
}

/**
 * Builds the full share URL with compact hash fragment.
 */
export function buildShareUrl(note: { title?: string; content?: string; drawingStrokes?: string }): string {
  const payload = createSharePayload(note);

  let base = '';
  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    if (origin && origin.startsWith('http') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
      base = origin;
    }
  }
  if (!base) {
    base = 'https://texo-notes.vercel.app';
  }

  base = base.replace(/\/$/, '');
  const path = (typeof window !== 'undefined' && window.location.pathname !== '/' && !window.location.pathname.endsWith('.html'))
    ? window.location.pathname.replace(/\/$/, '')
    : '';

  return `${base}${path}/#s=${payload}`;
}

/**
 * Extracts raw share payload from URL hash or query parameters.
 */
export function getSharePayloadFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  if (Capacitor.isNativePlatform()) return null;

  try {
    // 1. Check hash fragment: #s=<payload> or #share=<payload>
    const hash = window.location.hash;
    if (hash.includes('s=')) {
      const val = hash.split('s=')[1]?.split('&')[0];
      if (val && val.trim()) return val.trim();
    }
    if (hash.includes('share=')) {
      const val = hash.split('share=')[1]?.split('&')[0];
      if (val && val.trim()) return val.trim();
    }
    if (hash.includes('data=')) {
      const val = hash.split('data=')[1]?.split('&')[0];
      if (val && val.trim()) return val.trim();
    }

    // 2. Check query parameter: ?s=<payload> or ?share=<payload>
    const params = new URLSearchParams(window.location.search);
    const sParam = params.get('s') || params.get('share');
    if (sParam && sParam.trim()) {
      return sParam.trim();
    }
  } catch (_) {}

  return null;
}

/**
 * Decodes compressed or legacy note payload safely across all formats.
 */
export function parseSharedPayload(payloadStr: string): SharedNoteData | null {
  if (!payloadStr) return null;
  const cleanStr = payloadStr.trim();

  // 1. Try compressed base64url format
  try {
    const bytes = base64UrlToUint8(cleanStr);
    const decompressed = inflateSync(bytes);
    const jsonStr = strFromU8(decompressed);
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return {
        title: parsed[0] || 'Shared Note',
        content: parsed[1] || '',
        strokes: parsed[2] || undefined,
      };
    }
  } catch (_) {}

  // 2. Try legacy uncompressed base64 JSON array or object
  try {
    let raw = cleanStr;
    try {
      raw = decodeURIComponent(cleanStr);
    } catch (_) {}
    const base64 = raw.replace(/-/g, '+').replace(/_/g, '/').replace(/ /g, '+');
    let jsonStr = '';
    try {
      jsonStr = decodeURIComponent(escape(atob(base64)));
    } catch (_) {
      jsonStr = atob(base64);
    }
    const parsed = JSON.parse(jsonStr);
    if (Array.isArray(parsed)) {
      return {
        title: parsed[0] || 'Shared Note',
        content: parsed[1] || '',
        strokes: parsed[2] || undefined,
      };
    }
    if (parsed && typeof parsed === 'object') {
      return {
        title: parsed.title || 'Shared Note',
        content: parsed.content || '',
        strokes: parsed.strokes || undefined,
      };
    }
  } catch (_) {}

  return null;
}

/**
 * Cleans share parameters from the URL without triggering a page reload.
 */
export function cleanShareUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('s');
    url.searchParams.delete('share');

    let newHash = window.location.hash;
    if (newHash.includes('s=') || newHash.includes('share=')) {
      newHash = newHash
        .replace(/#?(?:s|share)=[^&]*&?/, '')
        .replace(/^#$/, '');
    }

    const cleanPath = url.pathname + (url.search ? url.search : '') + (newHash ? '#' + newHash : '');
    window.history.replaceState({}, '', cleanPath || '/');
  } catch (_) {}
}
