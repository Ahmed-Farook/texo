import React, { useEffect, useRef, useState } from 'react';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { PasswordResetLink, SUPABASE_ANON_KEY, SUPABASE_URL } from '../../lib/supabase';
import {
  derivePasswordLock,
  deriveKeyFromRecovery,
  isEncrypted,
  generateNotesKey,
  lockWithPassword,
  LOST_KEY_RECORD,
  MIN_PASSWORD_LENGTH,
  NotesKeyRecord,
  openNotesKey,
} from '../../utils/crypto';
import { getDeviceKey, getKeyRecord, getRecoveryRecord } from '../../utils/accountKeys';
import { LOGIN_MARK, makeLoginCode, rememberCode } from '../../utils/login';
import { TexoLogo } from '../common/TexoLogo';

interface Account {
  user: User;
  /** This browser was signed in before and still has the key of the notes */
  deviceKey: CryptoKey | null;
  recovery: NotesKeyRecord | null;
  hasLockedNotes: boolean;
}

const inputClass =
  'w-full h-11 px-3 text-base md:text-sm rounded-lg bg-white dark:bg-[#121922] border border-[#DFD3C0] dark:border-[#2C4054] outline-none focus:border-[#213A50] dark:focus:border-[#7EAAD0]';
const buttonClass =
  'w-full h-11 rounded-xl bg-[#213A50] dark:bg-[#345A7D] text-white text-sm font-semibold flex items-center justify-center disabled:opacity-50';

/** Opened by the link in a "forgot password" email. Uses its own login, separate from the app's. */
export const ResetPasswordPage: React.FC<{ link: PasswordResetLink | 'expired' }> = ({ link }) => {
  const clientRef = useRef<SupabaseClient | null>(null);
  const [step, setStep] = useState<'loading' | 'form' | 'done' | 'expired' | 'offline'>(
    link === 'expired' ? 'expired' : 'loading'
  );
  const [account, setAccount] = useState<Account | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [recoveryText, setRecoveryText] = useState('');
  const [withoutKey, setWithoutKey] = useState(false);
  const [notesStayLocked, setNotesStayLocked] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    try {
      const saved = localStorage.getItem('apple_notes_theme');
      if (saved) dark = saved === 'dark';
    } catch (_) {}
    document.documentElement.classList.toggle('dark', Boolean(dark));
  }, []);

  const load = async () => {
    if (link === 'expired') return;
    setStep('loading');
    try {
      clientRef.current ??= createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'texo-reset' },
      });
      const client = clientRef.current;
      const { data, error: sessionError } = await client.auth.setSession({
        access_token: link.accessToken,
        refresh_token: link.refreshToken,
      });
      if (sessionError || !data.user) {
        setStep(sessionError?.name === 'AuthRetryableFetchError' ? 'offline' : 'expired');
        return;
      }
      const user = data.user;
      const { data: rows, error: notesError } = await client.from('notes').select('content').like('content', 'enc:v1:%').limit(1);
      if (notesError) throw notesError;
      const record = getKeyRecord(user);
      const recovery = getRecoveryRecord(user);
      setAccount({
        user,
        deviceKey: await getDeviceKey(client, user),
        // A recovery key for notes that were left behind earlier doesn't open the current ones
        recovery: !record || record.id === LOST_KEY_RECORD.id || record.id === recovery?.id ? recovery : null,
        hasLockedNotes: (rows || []).some((r) => isEncrypted(r.content)),
      });
      setStep('form');
    } catch (err) {
      console.error('Opening the reset link failed:', err);
      setStep('offline');
    }
  };

  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    load();
  }, []);

  const asksForKey = Boolean(account && !account.deviceKey && account.recovery);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = clientRef.current;
    if (!account?.user.email || !client) return;
    setError(null);
    if (password.length < MIN_PASSWORD_LENGTH) return setError(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
    if (password !== confirm) return setError("The two passwords don't match.");

    setIsBusy(true);
    try {
      const { user, deviceKey, recovery, hasLockedNotes } = account;
      let notesKey = deviceKey;
      if (asksForKey && !withoutKey) {
        const recoveryKey = await deriveKeyFromRecovery(recoveryText, user.email!);
        notesKey = recoveryKey && (await openNotesKey(recovery!, recoveryKey));
        if (!notesKey) return setError("That isn't the recovery key for this account. Check it and try again.");
      }

      const passwordKey = await derivePasswordLock(password, user.email!);
      // Nothing encrypted yet, so nothing can be lost by using a new key
      if (!notesKey && !recovery && !hasLockedNotes) notesKey = await generateNotesKey();

      // The new password and what it opens are saved in one request, so they can never disagree
      const data = notesKey
        ? { texo_key: await lockWithPassword(notesKey, passwordKey) }
        : getKeyRecord(user)
        ? {}
        : { texo_key: LOST_KEY_RECORD };
      const { error: updateError } = await client.auth.updateUser({
        password: await makeLoginCode(password, user.email!),
        data: { ...data, ...LOGIN_MARK },
      });
      if (updateError) {
        return setError(
          updateError.name === 'AuthRetryableFetchError'
            ? "Couldn't reach texō, so your password hasn't changed. Try again."
            : updateError.message
        );
      }
      rememberCode(user.email!);
      setNotesStayLocked(!notesKey);
      setStep('done');
      client.auth.signOut({ scope: 'local' }).catch(() => {});
    } catch (err) {
      console.error('Resetting the password failed:', err);
      setError("Something went wrong. Try again.");
    } finally {
      setIsBusy(false);
    }
  };

  const openApp = () => window.location.assign('/');
  const lockedNote =
    "Your notes will stay locked until you enter an earlier password, or sign in on a device where texō was already signed in.";

  return (
    <main className="h-[100dvh] overflow-y-auto bg-[#F6EFE4] dark:bg-[#16202A] text-[#1C2B36] dark:text-[#E8EEF3]">
      <div className="min-h-full w-full max-w-sm mx-auto px-5 py-10 flex flex-col justify-center gap-5">
        <TexoLogo size={36} />
        {step === 'loading' && <Loader2 size={20} className="animate-spin" aria-label="Loading" />}

        {step === 'expired' && (
          <>
            <h1 className="text-xl font-semibold">This link has expired</h1>
            <p className="text-sm text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
              Links work once and only for a short time. Open texō, choose Sign in, then Forgot password to get a new one.
            </p>
            <button type="button" onClick={openApp} className={buttonClass}>
              Open texō
            </button>
          </>
        )}

        {step === 'offline' && (
          <>
            <h1 className="text-xl font-semibold">Couldn't reach texō</h1>
            <p className="text-sm text-[#5A6E82] dark:text-[#8AA0B4]">Nothing has changed. Check your connection.</p>
            <button type="button" onClick={load} className={buttonClass}>
              Try again
            </button>
          </>
        )}

        {step === 'form' && account && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <h1 className="text-xl font-semibold">Choose a new password</h1>
              <p className="text-sm text-[#5A6E82] dark:text-[#8AA0B4] truncate">{account.user.email}</p>
            </div>
            <input type="email" autoComplete="username" value={account.user.email} readOnly hidden />
            <label className="block space-y-1.5 text-sm font-medium">
              <span>New password</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>New password again</span>
              <input
                type="password"
                autoComplete="new-password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputClass}
              />
            </label>

            {asksForKey && !withoutKey && (
              <label className="block space-y-1.5 text-sm font-medium">
                <span>Recovery key</span>
                <input
                  type="text"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                  value={recoveryText}
                  onChange={(e) => setRecoveryText(e.target.value)}
                  className={`${inputClass} font-mono !text-[13px]`}
                />
                <span className="block text-xs font-normal text-[#5A6E82] dark:text-[#8AA0B4]">
                  This opens your notes again.
                </span>
              </label>
            )}
            {asksForKey && (
              <button
                type="button"
                onClick={() => setWithoutKey(!withoutKey)}
                className="min-h-[36px] text-sm font-medium text-[#213A50] dark:text-[#7EAAD0]"
              >
                {withoutKey ? 'I have my recovery key' : "I don't have my recovery key"}
              </button>
            )}
            {account.deviceKey ? (
              <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4]">
                This browser can still open your notes, so they'll work with your new password.
              </p>
            ) : (
              ((asksForKey && withoutKey) || (!account.recovery && account.hasLockedNotes)) && (
                <p className="p-3 rounded-lg text-xs leading-relaxed bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200">
                  {lockedNote}
                </p>
              )
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <button type="submit" disabled={isBusy} className={buttonClass}>
              {isBusy ? <Loader2 size={16} className="animate-spin" /> : 'Save new password'}
            </button>
          </form>
        )}

        {step === 'done' && (
          <>
            <h1 className="text-xl font-semibold">Your password is changed</h1>
            <p className="text-sm text-[#5A6E82] dark:text-[#8AA0B4] leading-relaxed">
              {notesStayLocked
                ? lockedNote
                : 'Sign in with it on all your devices. Your notes will open as before.'}
            </p>
            <button type="button" onClick={openApp} className={buttonClass}>
              Open texō
            </button>
          </>
        )}
      </div>
    </main>
  );
};
