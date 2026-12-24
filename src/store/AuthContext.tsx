import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from 'react';
import { User, Session, AuthError } from '@supabase/supabase-js';
import { supabase, SUPABASE_URL } from '../lib/supabase';
import { readStoredSession } from '../lib/authFetch';
import {
  deriveKeyFromPassword,
  derivePasswordLock,
  generateNotesKey,
  lockWithPassword,
  exportKeyToString,
  importKeyFromString,
  deriveKeyFromRecovery,
  generateRecoveryKey,
  getKeyId,
  keyOpensNotes,
  LOST_KEY_RECORD,
  lockNotesKey,
  openNotesKey,
} from '../utils/crypto';
import { getDeviceKey, getKeyRecord, getRecoveryRecord } from '../utils/accountKeys';
import { checkPassword, LOGIN_MARK, makeLoginCode, rememberCode, signInWith } from '../utils/login';
import {
  syncCloudCredentialsToAndroidWidget,
  clearCloudCredentialsFromAndroidWidget,
} from '../utils/widgetSync';

/** The website, for links in emails */
const getWebsite = () =>
  typeof window !== 'undefined' &&
  window.location.protocol.startsWith('http') &&
  !window.location.hostname.includes('localhost') &&
  !window.location.hostname.includes('127.0.0.1')
    ? window.location.origin
    : 'https://texo-notes.vercel.app';

/**
 * needs-current: the notes can be opened, but the current password has to be entered first.
 * needs-earlier: that was the current password, and an earlier one or the recovery key is still needed.
 */
export type UnlockResult = 'unlocked' | 'wrong' | 'needs-current' | 'needs-earlier' | 'offline';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  isLoading: boolean;
  syncStatus: SyncStatus;
  setSyncStatus: (status: SyncStatus) => void;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  encryptionKey: CryptoKey | null;
  isKeyUnlocked: boolean;
  /** Takes the current or an earlier password, or the recovery key */
  unlockWithPassword: (secret: string) => Promise<UnlockResult>;
  /** Right after signing in with a reset password: use a new notes key. Notes that can't be opened stay in the cloud. */
  continueWithoutOldNotes: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<{ error: AuthError | null }>;
  hasRecoveryKey: boolean;
  /** Returns the new key, which is shown once. An earlier recovery key stops working. */
  createRecoveryKey: () => Promise<string>;
  signIn: (email: string, password: string) => Promise<{ error: AuthError | null; locked?: boolean }>;
  signUp: (email: string, password: string) => Promise<{ error: AuthError | null; needsEmailConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  /** Both ask for the current password, so an unlocked device isn't enough */
  changePassword: (currentPassword: string, newPassword: string) => Promise<{ error: Error | null }>;
  deleteAccount: (currentPassword: string) => Promise<{ error: Error | null }>;
}

async function checkCurrentPassword(email: string, password: string): Promise<Error | null> {
  const result = await checkPassword(email, password);
  if (result === 'right') return null;
  return new Error(
    result === 'wrong'
      ? "That isn't your current password. Nothing was changed."
      : "Couldn't check your password. Check your connection and try again."
  );
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [encryptionKey, setEncryptionKey] = useState<CryptoKey | null>(null);
  const [isKeyUnlocked, setIsKeyUnlocked] = useState<boolean>(false);

  // While signing in, signIn sets the key itself: the one stored here may be out of date
  const isSigningInRef = useRef(false);
  // Made from the current password, when only an earlier password opens the saved notes key
  const pendingPasswordKeyRef = useRef<CryptoKey | null>(null);

  const storeKey = useCallback(async (userId: string, key: CryptoKey) => {
    setEncryptionKey(key);
    setIsKeyUnlocked(true);
    try {
      localStorage.setItem(`apple_notes_e2ee_${userId}`, await exportKeyToString(key));
    } catch (err) {
      console.warn('Could not remember the notes key on this device:', err);
    }
  }, []);

  // Helper to load stored encryption key from local device storage
  const loadStoredKey = useCallback(async (user: User) => {
    try {
      const savedKeyStr = localStorage.getItem(`apple_notes_e2ee_${user.id}`);
      if (savedKeyStr) {
        const key = await importKeyFromString(savedKeyStr);
        const record = getKeyRecord(user);
        if (record && record.id !== (await getKeyId(key))) {
          // The account's notes use another key now: stop syncing with this one and ask for the password
          setEncryptionKey(null);
          setIsKeyUnlocked(false);
          setSyncStatus('error');
          await clearCloudCredentialsFromAndroidWidget();
          return null;
        }
        setEncryptionKey(key);
        setIsKeyUnlocked(true);
        return key;
      }
    } catch (err) {
      console.warn('Error loading stored encryption key:', err);
    }
    setIsKeyUnlocked(false);
    return null;
  }, []);

  useEffect(() => {
    let isMounted = true;

    // No connection (or a slow one) isn't a sign-out: while the login is still saved on this device,
    // stay signed in. Supabase keeps retrying and reports the renewed login below.
    const stayWithSavedLogin = async (): Promise<boolean> => {
      const saved = readStoredSession(SUPABASE_URL);
      if (!saved) return false;
      await loadStoredKey(saved.user);
      if (isMounted && readStoredSession(SUPABASE_URL)) setUser((prev) => (prev?.id === saved.user.id ? prev : saved.user));
      return true;
    };

    // 1. Restore the saved login
    const initAuth = async () => {
      const sessionPromise = supabase.auth.getSession();
      const timeoutPromise = new Promise<{ data: { session: null }; error: Error }>((resolve) =>
        setTimeout(() => resolve({ data: { session: null }, error: new Error('Session timeout') }), 3000)
      );

      Promise.race([sessionPromise, timeoutPromise])
        .then(async ({ data: { session }, error }: any) => {
          if (!isMounted) return;
          if (!error && session?.user) {
            setSession(session);
            await loadStoredKey(session.user);
            setUser(session.user);
          } else {
            await stayWithSavedLogin();
          }
          if (isMounted) setIsLoading(false);
        })
        .catch(() => {
          if (isMounted) setIsLoading(false);
        });
    };

    initAuth();

    // 2. Listen for ongoing auth state changes without blocking event queue
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!isMounted || (session && isSigningInRef.current)) return;
      setSession(session);
      if (session?.user) {
        await loadStoredKey(session.user);
        setUser(session.user);
      } else if (!(await stayWithSavedLogin())) {
        setUser(null);
        setEncryptionKey(null);
        setIsKeyUnlocked(false);
      }
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [loadStoredKey]);

  // Keep native Android widget cloud sync credentials synchronized whenever session or E2EE key updates
  useEffect(() => {
    if (user && encryptionKey && session?.access_token && session?.refresh_token) {
      syncCloudCredentialsToAndroidWidget({
        accessToken: session.access_token,
        refreshToken: session.refresh_token,
        expiresAt: session.expires_at,
        userId: user.id,
        encryptionKey,
      });
    }
  }, [user, session, encryptionKey]);

  /** From now on the current password opens this notes key. Only once a sign-in has checked that password. */
  const lockWithPendingPassword = useCallback(async (notesKey: CryptoKey): Promise<User | null> => {
    if (!pendingPasswordKeyRef.current) return null;
    const { data, error } = await supabase.auth.updateUser({
      data: { texo_key: await lockWithPassword(notesKey, pendingPasswordKeyRef.current) },
    });
    if (error) throw error;
    pendingPasswordKeyRef.current = null;
    return data.user;
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setSyncStatus('syncing');
    isSigningInRef.current = true;
    try {
      const { data, error } = await signInWith(supabase, email, password);
      if (error) {
        setSyncStatus('error');
        return { error };
      }

      // The notes key is made from the password, or saved with the account if that was changed
      let notesKey: CryptoKey | null = null;
      let account = data.user;
      pendingPasswordKeyRef.current = null;
      try {
        const record = getKeyRecord(data.user);
        notesKey = record
          ? await openNotesKey(record, await derivePasswordLock(password, email, record))
          : await deriveKeyFromPassword(password, email);
        if (record && !notesKey) {
          pendingPasswordKeyRef.current = await derivePasswordLock(password, email);
          // The password was reset, but this device was signed in before and still has the key
          const deviceKey = await getDeviceKey(supabase, data.user);
          if (deviceKey) {
            account = (await lockWithPendingPassword(deviceKey)) ?? account;
            notesKey = deviceKey;
          }
        }
      } catch (keyErr) {
        console.error('Failed to derive encryption key on sign-in:', keyErr);
      }

      if (notesKey) {
        await storeKey(data.user.id, notesKey);
      } else {
        setEncryptionKey(null);
        setIsKeyUnlocked(false);
      }
      setSession(data.session);
      setUser(account);
      setSyncStatus(notesKey ? 'synced' : 'error');
      setIsAuthModalOpen(!notesKey); // Stay open to ask for the earlier password
      return { error: null, locked: !notesKey };
    } finally {
      isSigningInRef.current = false;
    }
  }, [storeKey, lockWithPendingPassword]);

  const signUp = useCallback(async (email: string, password: string) => {
    setSyncStatus('syncing');

    // Verification landing page
    const emailRedirectTo = `${getWebsite()}/verified.html`;

    // Saved with the account from the start, so the first sign-in finds it also after confirming the email
    const notesKey = await generateNotesKey();
    const texo_key = await lockWithPassword(notesKey, await derivePasswordLock(password, email));

    const { data, error } = await supabase.auth.signUp({
      email,
      password: await makeLoginCode(password, email),
      options: {
        emailRedirectTo,
        data: { texo_key, ...LOGIN_MARK },
      },
    });
    if (error) {
      setSyncStatus('error');
      return { error };
    }

    const needsEmailConfirmation = !data.session;
    // Without a session the address may already belong to an older account
    if (data.session) rememberCode(email);
    if (data.session && data.user) {
      await storeKey(data.user.id, notesKey);
      setSession(data.session);
      setUser(data.user);
      setIsAuthModalOpen(false);
    }
    setSyncStatus('synced');
    return { error: null, needsEmailConfirmation };
  }, [storeKey]);

  const unlockWithPassword = useCallback(async (secret: string): Promise<UnlockResult> => {
    if (!user || !user.email) return 'wrong';
    try {
      const secretKey = await deriveKeyFromPassword(secret, user.email);
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) return 'offline';
      const account = data.user;
      const record = getKeyRecord(account);
      const isLost = record?.id === LOST_KEY_RECORD.id;

      let notesKey = record ? await openNotesKey(record, await derivePasswordLock(secret, user.email, record)) : null;
      if (!notesKey) {
        const recoveryKey = await deriveKeyFromRecovery(secret, user.email);
        const recovery = getRecoveryRecord(account);
        if (recoveryKey && recovery) notesKey = await openNotesKey(recovery, recoveryKey);
      }
      if (!notesKey && (!record || isLost)) {
        // Nothing saved to check against: the password must open one of the notes
        const opens = await keyOpensNotes(supabase, secretKey);
        if (opens === 'yes' || (opens === 'none' && !record)) notesKey = secretKey;
      }

      if (notesKey) {
        if (isLost && !pendingPasswordKeyRef.current) return 'needs-current';
        const updated = await lockWithPendingPassword(notesKey);
        if (updated) setUser(updated);
        await storeKey(user.id, notesKey);
        setSyncStatus('synced');
        return 'unlocked';
      }

      // It may be the current password, which is needed before an earlier one or the recovery key can help
      if (record && !pendingPasswordKeyRef.current) {
        const { error: signInError, locked } = await signIn(user.email, secret);
        if (!signInError) return locked ? 'needs-earlier' : 'unlocked';
        setSyncStatus('error');
      }
      return 'wrong';
    } catch (err) {
      console.error('Failed to unlock notes with password:', err);
      return 'offline';
    }
  }, [user, storeKey, signIn, lockWithPendingPassword]);

  const continueWithoutOldNotes = useCallback(async () => {
    if (!user || !pendingPasswordKeyRef.current) return false;
    try {
      const newKey = await generateNotesKey();
      const updated = await lockWithPendingPassword(newKey);
      if (updated) setUser(updated);
      await storeKey(user.id, newKey);
      setSyncStatus('synced');
      return true;
    } catch (err) {
      console.error('Failed to start with a new notes key:', err);
      return false;
    }
  }, [user, storeKey, lockWithPendingPassword]);

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${getWebsite()}/` });
    return { error };
  }, []);

  const createRecoveryKey = useCallback(async () => {
    if (!user?.email || !encryptionKey) throw new Error('Unlock your notes first.');
    const recoveryKey = generateRecoveryKey();
    const texo_recovery = await lockNotesKey(encryptionKey, (await deriveKeyFromRecovery(recoveryKey, user.email))!);
    const { data, error } = await supabase.auth.updateUser({ data: { texo_recovery } });
    if (error) throw error;
    setUser(data.user);
    return recoveryKey;
  }, [user, encryptionKey]);

  // A recovery key made for other notes (before starting over without them) doesn't count
  const [hasRecoveryKey, setHasRecoveryKey] = useState(false);
  useEffect(() => {
    let isCurrent = true;
    const record = user && getRecoveryRecord(user);
    if (!record || !encryptionKey) setHasRecoveryKey(false);
    else getKeyId(encryptionKey).then((id) => isCurrent && setHasRecoveryKey(id === record.id));
    return () => {
      isCurrent = false;
    };
  }, [user, encryptionKey]);

  const signOut = useCallback(async () => {
    setSyncStatus('syncing');
    if (user) {
      localStorage.removeItem(`apple_notes_e2ee_${user.id}`);
    }
    await clearCloudCredentialsFromAndroidWidget();
    // Only this device: the account stays signed in on the user's other devices
    await supabase.auth.signOut({ scope: 'local' });
    setSession(null);
    setUser(null);
    setEncryptionKey(null);
    setIsKeyUnlocked(false);
    setSyncStatus('synced');
  }, [user]);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    if (!user || !user.email) {
      return { error: new Error('User not logged in') };
    }
    if (!encryptionKey) {
      return { error: new Error('Unlock your notes first: tap the cloud icon and enter your password.') };
    }
    const problem = await checkCurrentPassword(user.email, currentPassword);
    if (problem) return { error: problem };
    setSyncStatus('syncing');
    try {
      // The notes keep their key. It is saved locked with the new password in the same request that
      // changes the password, so there is never a moment where neither password opens the notes.
      const texo_key = await lockWithPassword(encryptionKey, await derivePasswordLock(newPassword, user.email));
      const { data, error } = await supabase.auth.updateUser({
        password: await makeLoginCode(newPassword, user.email),
        data: { texo_key, ...LOGIN_MARK },
      });
      if (error) {
        setSyncStatus('error');
        return { error };
      }
      rememberCode(user.email);
      setUser(data.user);
      setSyncStatus('synced');
      return { error: null };
    } catch (err: any) {
      setSyncStatus('error');
      return { error: err };
    }
  }, [user, encryptionKey]);

  const deleteAccount = useCallback(async (currentPassword: string) => {
    if (!user || !user.email) {
      return { error: new Error('User not logged in') };
    }
    const problem = await checkCurrentPassword(user.email, currentPassword);
    if (problem) return { error: problem };
    setSyncStatus('syncing');

    try {
      // 1. Delete user notes from cloud via RLS
      const { error: notesErr } = await supabase.from('notes').delete().eq('user_id', user.id);
      if (notesErr) console.warn('Failed deleting notes table:', notesErr);

      // 2. Delete user custom folders from cloud via RLS
      const { error: foldersErr } = await supabase.from('folders').delete().eq('user_id', user.id);
      if (foldersErr) console.warn('Failed deleting folders table:', foldersErr);

      // Shared links would otherwise keep working with nobody left who can stop them
      const { error: sharedErr } = await supabase.from('shared_notes').delete().eq('user_id', user.id);
      if (sharedErr) console.warn('Failed deleting shared links:', sharedErr);

      // 3. Delete user account from Supabase auth.users via delete_user RPC
      const { error: rpcError } = await supabase.rpc('delete_user');
      if (rpcError) {
        console.error('RPC delete_user failed:', rpcError);
        setSyncStatus('error');
        const isNotFound = rpcError.message?.includes('Could not find') || rpcError.code === 'PGRST202';
        return {
          error: new Error(
            isNotFound
              ? 'Could not remove user from auth.users: The delete_user() function is not installed in your Supabase project. Please run supabase/schema.sql in your Supabase SQL Editor.'
              : `Failed to remove user from database: ${rpcError.message}`
          ),
        };
      }

      // 4. Remove local Zero-Knowledge E2EE key and widget cloud credentials
      localStorage.removeItem(`apple_notes_e2ee_${user.id}`);
      await clearCloudCredentialsFromAndroidWidget();

      // 5. Sign out and clear local session state
      await supabase.auth.signOut();
      setSession(null);
      setUser(null);
      setEncryptionKey(null);
      setIsKeyUnlocked(false);
      setSyncStatus('synced');
      return { error: null };
    } catch (err: any) {
      console.error('Failed to delete account:', err);
      setSyncStatus('error');
      return { error: err };
    }
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        isLoading,
        syncStatus,
        setSyncStatus,
        isAuthModalOpen,
        openAuthModal: () => setIsAuthModalOpen(true),
        closeAuthModal: () => setIsAuthModalOpen(false),
        encryptionKey,
        isKeyUnlocked,
        unlockWithPassword,
        continueWithoutOldNotes,
        sendPasswordReset,
        hasRecoveryKey,
        createRecoveryKey,
        signIn,
        signUp,
        signOut,
        changePassword,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
