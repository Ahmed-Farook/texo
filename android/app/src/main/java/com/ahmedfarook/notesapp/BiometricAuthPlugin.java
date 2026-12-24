package com.ahmedfarook.notesapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.spec.MGF1ParameterSpec;
import java.security.spec.X509EncodedKeySpec;

import javax.crypto.Cipher;
import javax.crypto.spec.OAEPParameterSpec;
import javax.crypto.spec.PSource;

/**
 * Keeps the keys of locked notes so a fingerprint (or the phone's screen lock) can open them.
 * They're encrypted with a key pair in Android's Keystore: anyone may add a key, but Android itself
 * only lets the private half read one within seconds of recognising the owner.
 */
@CapacitorPlugin(name = "BiometricAuth")
public class BiometricAuthPlugin extends Plugin {

    private static final String TAG = "NoteKeys";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String ALIAS = "texo_note_keys";
    private static final int ALLOWED =
            BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL;
    private static final int VALID_SECONDS = 15;
    /** For the app lock. Nothing is decrypted with it, so face unlock counts too, and it works on every Android version. */
    private static final int OWNER =
            BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("texo_note_keys", Context.MODE_PRIVATE);
    }

    private boolean canAuthenticate() {
        return BiometricManager.from(getContext()).canAuthenticate(ALLOWED) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private static Cipher cipher(int mode, java.security.Key key) throws Exception {
        Cipher cipher = Cipher.getInstance("RSA/ECB/OAEPWithSHA-256AndMGF1Padding");
        // The Keystore always uses SHA-1 for the mask, so say so on both sides
        cipher.init(mode, key, new OAEPParameterSpec("SHA-256", "MGF1", MGF1ParameterSpec.SHA1, PSource.PSpecified.DEFAULT));
        return cipher;
    }

    private static KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance(KEYSTORE);
        store.load(null);
        return store;
    }

    private static PublicKey publicKey() throws Exception {
        KeyStore store = keyStore();
        if (!store.containsAlias(ALIAS)) {
            KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(2048)
                    .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA1)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_RSA_OAEP)
                    .setUserAuthenticationRequired(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                spec.setUserAuthenticationParameters(VALID_SECONDS,
                        KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
            } else {
                spec.setUserAuthenticationValidityDurationSeconds(VALID_SECONDS);
            }
            KeyPairGenerator generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, KEYSTORE);
            generator.initialize(spec.build());
            generator.generateKeyPair();
            store = keyStore();
        }
        // A plain copy: the Keystore's own object would ask for the fingerprint here too
        byte[] encoded = store.getCertificate(ALIAS).getPublicKey().getEncoded();
        return KeyFactory.getInstance("RSA").generatePublic(new X509EncodedKeySpec(encoded));
    }

    @PluginMethod
    public void hasKey(PluginCall call) {
        String id = call.getString("id");
        call.resolve(new JSObject().put("value", id != null && prefs().contains(id) && canAuthenticate()));
    }

    @PluginMethod
    public void saveKey(PluginCall call) {
        String id = call.getString("id");
        String key = call.getString("key");
        if (id == null || key == null || !canAuthenticate()) {
            call.resolve();
            return;
        }
        try {
            byte[] locked = cipher(Cipher.ENCRYPT_MODE, publicKey()).doFinal(key.getBytes(StandardCharsets.UTF_8));
            prefs().edit().putString(id, Base64.encodeToString(locked, Base64.NO_WRAP)).apply();
            call.resolve();
        } catch (Exception e) {
            Log.w(TAG, "Saving failed", e);
            call.reject("Couldn't keep the key");
        }
    }

    @PluginMethod
    public void removeKey(PluginCall call) {
        String id = call.getString("id");
        if (id != null) prefs().edit().remove(id).apply();
        call.resolve();
    }

    /** Resolves with the key, or without one if it was cancelled or can't be read any more. */
    @PluginMethod
    public void readKey(PluginCall call) {
        String id = call.getString("id", "");
        String saved = prefs().getString(id, null);
        if (saved == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(call.getString("reason", "Unlock note"))
                        .setAllowedAuthenticators(ALLOWED)
                        .build();
                new BiometricPrompt((FragmentActivity) getActivity(), ContextCompat.getMainExecutor(getContext()),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationError(int code, @NonNull CharSequence message) {
                                call.resolve();
                            }

                            @Override
                            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                                call.resolve(open(id, saved));
                            }
                        }).authenticate(info);
            } catch (Exception e) {
                Log.w(TAG, "Prompt failed", e);
                call.resolve();
            }
        });
    }

    /** Whether the phone has a screen lock or fingerprint to ask for. */
    @PluginMethod
    public void canConfirmOwner(PluginCall call) {
        boolean can = BiometricManager.from(getContext()).canAuthenticate(OWNER) == BiometricManager.BIOMETRIC_SUCCESS;
        call.resolve(new JSObject().put("value", can));
    }

    /** Asks for the fingerprint, face or screen lock. Resolves with whether it was the owner. */
    @PluginMethod
    public void confirmOwner(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                // While the app is in the background, Android ignores the request and never answers
                if (((FragmentActivity) getActivity()).getSupportFragmentManager().isStateSaved()) {
                    call.resolve(new JSObject().put("value", false));
                    return;
                }
                BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(call.getString("reason", "Open tex\u014d"))
                        .setAllowedAuthenticators(OWNER)
                        .setConfirmationRequired(false)
                        .build();
                new BiometricPrompt((FragmentActivity) getActivity(), ContextCompat.getMainExecutor(getContext()),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationError(int code, @NonNull CharSequence message) {
                                call.resolve(new JSObject().put("value", false));
                            }

                            @Override
                            public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                                call.resolve(new JSObject().put("value", true));
                            }
                        }).authenticate(info);
            } catch (Exception e) {
                Log.w(TAG, "Prompt failed", e);
                call.resolve(new JSObject().put("value", false));
            }
        });
    }

    /** With the app lock on, the list of recent apps doesn't show the open note (Android 13 and newer). */
    @PluginMethod
    public void setRecentsPreview(PluginCall call) {
        boolean isShown = Boolean.TRUE.equals(call.getBoolean("shown", true));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getActivity().runOnUiThread(() -> getActivity().setRecentsScreenshotEnabled(isShown));
        }
        call.resolve();
    }

    private JSObject open(String id, String saved) {
        JSObject result = new JSObject();
        try {
            PrivateKey key = (PrivateKey) keyStore().getKey(ALIAS, null);
            byte[] raw = cipher(Cipher.DECRYPT_MODE, key).doFinal(Base64.decode(saved, Base64.NO_WRAP));
            result.put("key", new String(raw, StandardCharsets.UTF_8));
        } catch (Exception e) {
            // For example the phone's screen lock was removed since. The note's password still opens it.
            Log.w(TAG, "Reading failed", e);
            prefs().edit().remove(id).apply();
        }
        return result;
    }
}
