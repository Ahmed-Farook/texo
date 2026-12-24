import { Capacitor } from '@capacitor/core';
import type { Session } from '@supabase/supabase-js';

/**
 * Network layer for the Supabase client. It fixes two things a plain fetch gets wrong here:
 *
 * 1. On Android the home screen widget syncs with the same login. A login's refresh token works once;
 *    using an old one makes Supabase cancel the login everywhere. So every refresh goes through the
 *    native side, which refreshes one at a time and always holds the newest token.
 * 2. Without a valid login, Supabase answers notes requests with "no rows" instead of an error, which
 *    a sync would read as "everything was deleted". Those requests fail here instead.
 */

const json = (status: number, body: string) =>
  new Response(body, { status, headers: { 'Content-Type': 'application/json' } });

/** The login saved on this device, even if it can't be refreshed right now (e.g. offline). */
export function readStoredSession(supabaseUrl: string): Session | null {
  try {
    const key = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
    const session = JSON.parse(localStorage.getItem(key) || 'null');
    return session?.refresh_token && session?.user?.id ? session : null;
  } catch (_) {
    return null;
  }
}

/** Null when the native side has no login for this account; the app then refreshes by itself. */
async function refreshThroughWidget(supabaseUrl: string, init?: RequestInit): Promise<Response | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const plugin = (window as any).Capacitor?.Plugins?.NotesWidget;
  const stored = readStoredSession(supabaseUrl);
  if (!plugin?.refreshCloudSession || !stored || typeof init?.body !== 'string') return null;

  let result: any;
  try {
    result = await plugin.refreshCloudSession({
      refreshToken: JSON.parse(init.body).refresh_token,
      expiresAt: stored.expires_at || 0,
      userId: stored.user.id,
    });
  } catch (err) {
    console.warn('Native login refresh unavailable:', err);
    return null;
  }
  if (!result?.handled) return null;
  if (!result.status) throw new TypeError('Failed to fetch'); // No connection: Supabase tries again later
  if (result.status >= 200 && result.status < 300) {
    const body = JSON.parse(result.body);
    return json(200, JSON.stringify({ ...body, user: body.user ?? stored.user }));
  }
  return json(result.status, result.body || '{}');
}

export function createAuthFetch(supabaseUrl: string, anonKey: string): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url.includes('/auth/v1/token?grant_type=refresh_token')) {
      const response = await refreshThroughWidget(supabaseUrl, init);
      if (response) return response;
    }

    if (/\/rest\/v1\/(notes|folders)(\?|$)/.test(url)) {
      const authorization = new Headers(init?.headers).get('Authorization');
      if (!authorization || authorization === `Bearer ${anonKey}`) {
        return json(401, JSON.stringify({ code: 'no_login', message: 'Not signed in right now' }));
      }
    }

    return fetch(input, init);
  };
}
