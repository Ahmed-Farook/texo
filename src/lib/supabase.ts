import { createClient } from '@supabase/supabase-js';
import { createAuthFetch } from './authFetch';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://fbkwajfibdbqbzfhaycx.supabase.co';
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_ID7MzXfTFabTtFPApRsYbg_SgpkigOH';

/**
 * The link in a "forgot password" email opens the website with a short-lived login in the address.
 * It is taken out here, before anything else reads it, and only used by the reset page: the notes of
 * whoever is signed in to this browser are never touched.
 */
export interface PasswordResetLink {
  accessToken: string;
  refreshToken: string;
}

function takePasswordResetLink(): PasswordResetLink | 'expired' | null {
  if (typeof window === 'undefined' || !window.location.protocol.startsWith('http')) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const isReset = params.get('type') === 'recovery' && accessToken && refreshToken;
  if (!isReset && !(params.get('error') && params.get('error_code') === 'otp_expired')) return null;
  window.history.replaceState({}, '', '/');
  return isReset ? { accessToken, refreshToken } : 'expired';
}

export const passwordResetLink = takePasswordResetLink();

// Any other login in the address is dropped, never used: a link someone sends must not be able to
// switch this browser to their account
if (typeof window !== 'undefined' && /[#&](access_token|refresh_token)=/.test(window.location.hash)) {
  window.history.replaceState({}, '', window.location.pathname + window.location.search);
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: createAuthFetch(SUPABASE_URL, SUPABASE_ANON_KEY) },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    // Override browser LockManager (navigator.locks) to eliminate the 30-40s deadlock on launch
    lock: async (_name, _acquireTimeout, fn) => {
      return await fn();
    },
  },
});

