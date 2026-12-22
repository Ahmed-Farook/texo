package com.ahmedfarook.notesapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Synchronizes Android home-screen widget checklist edits directly to Supabase Cloud
 * with Zero-Knowledge AES-256-GCM encryption in the background — without requiring the app to be opened.
 */
public final class WidgetCloudSyncHelper {

    private static final String TAG = "WidgetCloudSync";
    private static final String ENCRYPTION_PREFIX = "enc:v1:";

    public static final String KEY_CLOUD_URL = "cloud_supabase_url";
    public static final String KEY_CLOUD_ANON_KEY = "cloud_supabase_anon_key";
    public static final String KEY_CLOUD_ACCESS_TOKEN = "cloud_access_token";
    public static final String KEY_CLOUD_REFRESH_TOKEN = "cloud_refresh_token";
    public static final String KEY_CLOUD_EXPIRES_AT = "cloud_expires_at";
    public static final String KEY_CLOUD_USER_ID = "cloud_user_id";
    public static final String KEY_CLOUD_E2EE_KEY = "cloud_e2ee_key_b64";
    public static final String KEY_CLOUD_DIRTY_NOTES = "cloud_dirty_note_ids";
    public static final String KEY_CLOUD_LAST_PULL_AT = "cloud_last_pull_at";
    public static final String KEY_CLOUD_CLOCK_OFFSET = "cloud_clock_offset_ms";

    /** Current time corrected by the measured offset to the server clock (see clock.ts in the app). */
    public static long serverNow(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        return System.currentTimeMillis() + prefs.getLong(KEY_CLOUD_CLOCK_OFFSET, 0L);
    }

    /** Records the offset to the server clock from an HTTP Date header (1 s resolution). */
    private static void recordServerDate(SharedPreferences prefs, long serverDateMs, long requestStart, long requestEnd) {
        if (serverDateMs <= 0 || requestEnd - requestStart > 5000) return;
        long offset = serverDateMs + 500 - (requestStart + requestEnd) / 2; // Date is truncated to the second
        if (Math.abs(offset) > 7L * 24 * 3600 * 1000) return;
        if (Math.abs(offset) < 1500) offset = 0; // within the header's precision
        prefs.edit().putLong(KEY_CLOUD_CLOCK_OFFSET, offset).apply();
    }

    /** Minimum gap between automatic (widget onUpdate) cloud pulls. */
    private static final long AUTO_PULL_MIN_INTERVAL_MS = 2 * 60 * 1000L;

    private static final Pattern TASK_LI = Pattern.compile("<li\\b([^>]*)>([\\s\\S]*?)</li>", Pattern.CASE_INSENSITIVE);
    private static final Pattern TAGS = Pattern.compile("<[^>]*>");
    private static final Pattern H1 = Pattern.compile("<h1[^>]*>([\\s\\S]*?)</h1>", Pattern.CASE_INSENSITIVE);

    private static final ExecutorService SYNC_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final Object DIRTY_LOCK = new Object();
    /** One login refresh at a time: the app and the widget share a refresh token that works only once. */
    private static final Object REFRESH_LOCK = new Object();
    /** Guards the saved login itself. Never held during network calls. */
    private static final Object LOGIN_LOCK = new Object();

    private WidgetCloudSyncHelper() {}

    public static void saveCloudCredentials(
            Context context,
            String supabaseUrl,
            String supabaseAnonKey,
            String accessToken,
            String refreshToken,
            long expiresAt,
            String userId,
            String e2eeKeyBase64
    ) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        String user = userId != null ? userId : "";
        synchronized (LOGIN_LOCK) {
            // The widget may have renewed the login since the app last looked: keep the newer one
            boolean savedIsNewer = user.equals(prefs.getString(KEY_CLOUD_USER_ID, ""))
                    && prefs.getLong(KEY_CLOUD_EXPIRES_AT, 0L) > expiresAt
                    && !SecureStore.get(prefs, KEY_CLOUD_REFRESH_TOKEN).isEmpty();
            SharedPreferences.Editor editor = prefs.edit()
                .putString(KEY_CLOUD_URL, supabaseUrl != null ? supabaseUrl : "")
                .putString(KEY_CLOUD_ANON_KEY, supabaseAnonKey != null ? supabaseAnonKey : "")
                .putString(KEY_CLOUD_USER_ID, user);
            // Secrets are stored encrypted with a hardware-backed Android Keystore key
            SecureStore.put(editor, KEY_CLOUD_E2EE_KEY, e2eeKeyBase64);
            if (!savedIsNewer) {
                editor.putLong(KEY_CLOUD_EXPIRES_AT, expiresAt);
                SecureStore.put(editor, KEY_CLOUD_ACCESS_TOKEN, accessToken);
                SecureStore.put(editor, KEY_CLOUD_REFRESH_TOKEN, refreshToken);
            }
            editor.commit();
        }
    }

    public static void clearCloudCredentials(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        synchronized (LOGIN_LOCK) {
            prefs.edit()
                .remove(KEY_CLOUD_ACCESS_TOKEN)
                .remove(KEY_CLOUD_REFRESH_TOKEN)
                .remove(KEY_CLOUD_EXPIRES_AT)
                .remove(KEY_CLOUD_USER_ID)
                .remove(KEY_CLOUD_E2EE_KEY)
                .remove(KEY_CLOUD_DIRTY_NOTES)
                .commit();
        }
    }

    interface SyncCallback {
        void onDone(boolean needsRetry);
    }

    /** Uploads waiting widget edits, then pulls changes made elsewhere. Called by WidgetSyncJobService. */
    static void syncAsync(Context context, SyncCallback callback) {
        final Context appContext = context.getApplicationContext();
        SYNC_EXECUTOR.execute(() -> {
            try {
                syncDirtyChecklistsNow(appContext);
                pullChecklistsFromCloudNow(appContext);
            } catch (Exception e) {
                Log.w(TAG, "Widget cloud sync error", e);
            } finally {
                SharedPreferences prefs = appContext.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
                boolean signedIn = !prefs.getString(KEY_CLOUD_ACCESS_TOKEN, "").isEmpty();
                callback.onDone(signedIn && !readDirtyNoteIds(prefs).isEmpty());
            }
        });
    }

    static void markDirtyNote(Context context, String noteId) {
        if (noteId == null || noteId.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        synchronized (DIRTY_LOCK) {
            Set<String> dirty = readDirtyNoteIds(prefs);
            dirty.add(noteId);
            writeDirtyNoteIds(prefs, dirty);
        }
    }

    private static Set<String> readDirtyNoteIds(SharedPreferences prefs) {
        Set<String> result = new LinkedHashSet<>();
        try {
            JSONArray arr = new JSONArray(prefs.getString(KEY_CLOUD_DIRTY_NOTES, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                String id = arr.optString(i, "");
                if (!id.isEmpty()) result.add(id);
            }
        } catch (Exception ignored) {}
        return result;
    }

    private static void writeDirtyNoteIds(SharedPreferences prefs, Set<String> ids) {
        JSONArray arr = new JSONArray();
        for (String id : ids) {
            arr.put(id);
        }
        prefs.edit().putString(KEY_CLOUD_DIRTY_NOTES, arr.toString()).apply();
    }

    // ---------------------------------------------------------------------------------------------
    // Pull from cloud (keeps the widget in sync with edits made on web / other devices)
    // ---------------------------------------------------------------------------------------------

    public static boolean shouldRefreshFromCloud(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        if (prefs.getString(KEY_CLOUD_ACCESS_TOKEN, "").isEmpty()) return false;
        long last = prefs.getLong(KEY_CLOUD_LAST_PULL_AT, 0L);
        return System.currentTimeMillis() - last >= AUTO_PULL_MIN_INTERVAL_MS
                || !readDirtyNoteIds(prefs).isEmpty();
    }

    /** Holds the connection details, refreshing the access token on demand. */
    private static final class Cloud {
        final SharedPreferences prefs;
        final String url;
        final String anonKey;
        final String userId;
        final String e2eeKeyB64;
        String accessToken;

        Cloud(SharedPreferences prefs) {
            this.prefs = prefs;
            String u = prefs.getString(KEY_CLOUD_URL, "");
            this.url = u.endsWith("/") ? u.substring(0, u.length() - 1) : u;
            this.anonKey = prefs.getString(KEY_CLOUD_ANON_KEY, "");
            this.userId = prefs.getString(KEY_CLOUD_USER_ID, "");
            this.e2eeKeyB64 = SecureStore.get(prefs, KEY_CLOUD_E2EE_KEY);
            this.accessToken = SecureStore.get(prefs, KEY_CLOUD_ACCESS_TOKEN);
        }

        boolean isConfigured() {
            return !url.isEmpty() && !anonKey.isEmpty() && !accessToken.isEmpty() && !userId.isEmpty();
        }

        void refreshIfExpiring() {
            long expiresAt = prefs.getLong(KEY_CLOUD_EXPIRES_AT, 0L);
            long nowSec = System.currentTimeMillis() / 1000L;
            if (expiresAt > 0 && nowSec >= (expiresAt - 60L)) refresh();
        }

        boolean refresh() {
            synchronized (REFRESH_LOCK) {
                String savedAccess = SecureStore.get(prefs, KEY_CLOUD_ACCESS_TOKEN);
                String savedRefresh = SecureStore.get(prefs, KEY_CLOUD_REFRESH_TOKEN);
                if (savedAccess.isEmpty() || savedRefresh.isEmpty()
                        || !userId.equals(prefs.getString(KEY_CLOUD_USER_ID, ""))) {
                    return false; // Signed out, or another account signed in, meanwhile
                }
                if (savedAccess.equals(accessToken)) {
                    if (refreshLogin(prefs, url, anonKey, savedRefresh, savedRefresh).status != 200) return false;
                    savedAccess = SecureStore.get(prefs, KEY_CLOUD_ACCESS_TOKEN);
                    if (savedAccess.isEmpty()) return false;
                }
                // else: the app already renewed it
                accessToken = savedAccess;
                return true;
            }
        }

        /** GET a PostgREST path; returns the body, or null on failure. Retries once after a token refresh. */
        String get(String pathAndQuery) throws Exception {
            HttpResult r = httpGet(url + pathAndQuery, anonKey, accessToken);
            if ((r.status == 401 || r.status == 403) && refresh()) {
                r = httpGet(url + pathAndQuery, anonKey, accessToken);
            }
            recordServerDate(prefs, r.serverDate, r.start, r.end);
            return (r.status >= 200 && r.status < 300) ? r.body : null;
        }

        int upsert(JSONObject payload) throws Exception {
            int status = postUpsertNote(url, anonKey, accessToken, payload);
            if ((status == 401 || status == 403) && refresh()) {
                status = postUpsertNote(url, anonKey, accessToken, payload);
            }
            return status;
        }
    }

    /** A decrypted remote checklist. */
    private static final class RemoteChecklist {
        String id;
        String title;
        JSONArray items;
        String folderId;
        boolean isPinned;
        boolean isTrash;
        boolean isChecklist;
        boolean isLocked;
        long createdAt;
        long updatedAt;
    }

    private static String enc(String v) throws Exception {
        return URLEncoder.encode(v, "UTF-8");
    }

    /**
     * Pulls every checklist from the cloud, re-applies any widget ops that are still waiting to be
     * uploaded, and rewrites the widget snapshot. Checklists that exist only locally are kept.
     */
    private static void pullChecklistsFromCloudNow(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        Cloud cloud = new Cloud(prefs);
        if (!cloud.isConfigured()) return;
        cloud.refreshIfExpiring();
        SecretKeySpec aesKey = buildKey(cloud.e2eeKeyB64);

        try {
            String idsBody = cloud.get("/rest/v1/notes?select=id&user_id=eq." + enc(cloud.userId));
            String rowsBody = cloud.get("/rest/v1/notes?select=*&user_id=eq." + enc(cloud.userId)
                    + "&folder_id=eq.checklists&is_trash=eq.false");
            if (idsBody == null || rowsBody == null) return;

            Set<String> remoteIds = new HashSet<>();
            JSONArray idRows = new JSONArray(idsBody);
            for (int i = 0; i < idRows.length(); i++) {
                remoteIds.add(idRows.getJSONObject(i).optString("id", ""));
            }

            Map<String, RemoteChecklist> live = new HashMap<>();
            List<RemoteChecklist> liveOrdered = new ArrayList<>();
            JSONArray rows = new JSONArray(rowsBody);
            for (int i = 0; i < rows.length(); i++) {
                RemoteChecklist rc = parseRemoteRow(rows.getJSONObject(i), aesKey);
                if (rc == null || rc.isTrash || rc.isLocked || !rc.isChecklist) continue;
                live.put(rc.id, rc);
                liveOrdered.add(rc);
            }
            // Newest first for checklists the widget hasn't seen yet
            java.util.Collections.sort(liveOrdered, (a, b) -> Long.compare(b.updatedAt, a.updatedAt));

            JSONArray before;
            JSONArray after;
            synchronized (WidgetTaskOps.LOCK) {
                JSONArray ops = WidgetTaskOps.readOps(prefs);
                JSONArray current = new JSONArray(prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]"));
                JSONArray next = new JSONArray();
                Set<String> placed = new HashSet<>();

                for (int i = 0; i < current.length(); i++) {
                    JSONObject local = current.getJSONObject(i);
                    String id = local.optString("id", "");
                    RemoteChecklist rc = live.get(id);
                    if (rc != null) {
                        next.put(snapshotFromRemote(rc, ops));
                        placed.add(id);
                    } else if (!remoteIds.contains(id)) {
                        // Not uploaded yet (e.g. created offline in the app) — keep as is
                        next.put(local);
                        placed.add(id);
                    }
                    // else: trashed / locked / no longer a checklist remotely → drop from widget
                }
                for (RemoteChecklist rc : liveOrdered) {
                    if (!placed.contains(rc.id)) next.put(snapshotFromRemote(rc, ops));
                }

                before = current;
                after = next;
                SharedPreferences.Editor editor = prefs.edit();
                editor.putString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, next.toString());

                // Keep the legacy single-list fallback in step too
                String singleId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
                RemoteChecklist single = live.get(singleId);
                if (single != null) {
                    editor.putString(TodoWidget.KEY_NOTE_TITLE, single.title);
                    editor.putString(TodoWidget.KEY_ITEMS_JSON,
                            snapshotFromRemote(single, ops).optJSONArray("items").toString());
                }
                editor.putLong(KEY_CLOUD_LAST_PULL_AT, System.currentTimeMillis());
                editor.apply();
            }

            WidgetTaskOps.refreshForChange(context, before, after);
        } catch (Exception e) {
            Log.w(TAG, "Failed pulling checklists for widget", e);
        }
    }

    private static JSONObject snapshotFromRemote(RemoteChecklist rc, JSONArray ops) throws Exception {
        JSONArray items = applyOpsForNote(rc.items, ops, rc.id);
        JSONObject obj = new JSONObject();
        obj.put("id", rc.id);
        obj.put("title", rc.title);
        obj.put("items", items);
        obj.put("folderId", rc.folderId);
        obj.put("isPinned", rc.isPinned);
        obj.put("createdAt", rc.createdAt);
        obj.put("updatedAt", rc.updatedAt);
        return obj;
    }

    private static JSONArray applyOpsForNote(JSONArray items, JSONArray ops, String noteId) {
        JSONArray result = items != null ? items : new JSONArray();
        for (int i = 0; i < ops.length(); i++) {
            JSONObject op = ops.optJSONObject(i);
            if (op == null || !noteId.equals(op.optString("noteId", ""))) continue;
            result = WidgetTaskOps.applyOp(result, op);
        }
        return result;
    }

    // ---------------------------------------------------------------------------------------------
    // Push widget edits (merge onto the latest cloud version, never overwrite it with a stale copy)
    // ---------------------------------------------------------------------------------------------

    private static void syncDirtyChecklistsNow(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        Cloud cloud = new Cloud(prefs);
        if (!cloud.isConfigured()) return;

        Set<String> dirtyIds = readDirtyNoteIds(prefs);
        if (dirtyIds.isEmpty()) return;

        cloud.refreshIfExpiring();
        SecretKeySpec aesKey = buildKey(cloud.e2eeKeyB64);

        Set<String> remainingDirty = new LinkedHashSet<>();
        for (String noteId : dirtyIds) {
            try {
                // 1. Snapshot the ops waiting for this note
                List<JSONObject> noteOps = new ArrayList<>();
                synchronized (WidgetTaskOps.LOCK) {
                    JSONArray ops = WidgetTaskOps.readOps(prefs);
                    for (int i = 0; i < ops.length(); i++) {
                        JSONObject op = ops.optJSONObject(i);
                        if (op != null && noteId.equals(op.optString("noteId", ""))
                                && !op.optString("opId", "").isEmpty()) {
                            noteOps.add(op);
                        }
                    }
                }
                if (noteOps.isEmpty()) continue;

                // 2. Fetch the latest version from the cloud
                String body = cloud.get("/rest/v1/notes?select=*&id=eq." + enc(noteId));
                if (body == null) {
                    remainingDirty.add(noteId); // offline / server error: retry later
                    continue;
                }
                JSONArray rows = new JSONArray(body);
                RemoteChecklist remote = rows.length() > 0 ? parseRemoteRow(rows.getJSONObject(0), aesKey) : null;
                if (rows.length() > 0 && remote == null) {
                    // Could not decrypt (e.g. key changed). Leave ops for the app to apply.
                    continue;
                }
                if (remote != null && (remote.isTrash || remote.isLocked || !remote.isChecklist)) {
                    // The checklist was deleted / locked / converted elsewhere — don't resurrect or clobber it.
                    // The app will reconcile the remaining ops when opened.
                    continue;
                }

                JSONObject toPush;
                long now = serverNow(context);
                if (remote != null) {
                    JSONArray merged = remote.items;
                    for (JSONObject op : noteOps) merged = WidgetTaskOps.applyOp(merged, op);
                    if (merged.toString().equals(remote.items.toString())) {
                        toPush = null; // nothing to change (ops already reflected in cloud)
                    } else {
                        toPush = new JSONObject();
                        toPush.put("id", remote.id);
                        toPush.put("title", remote.title);
                        toPush.put("items", merged);
                        toPush.put("folderId", remote.folderId);
                        toPush.put("isPinned", remote.isPinned);
                        toPush.put("createdAt", remote.createdAt);
                        toPush.put("updatedAt", Math.max(now, remote.updatedAt + 1));
                    }
                } else {
                    // Not in the cloud: either never uploaded or permanently deleted elsewhere.
                    // Don't resurrect it from the widget — the app reconciles these ops when opened.
                    continue;
                }

                if (toPush != null) {
                    int status = cloud.upsert(buildEncryptedDbPayload(toPush, cloud.userId, cloud.e2eeKeyB64));
                    if (status < 200 || status >= 300) {
                        remainingDirty.add(noteId);
                        continue;
                    }
                }

                // 3. These ops are now in the cloud: drop them so the app never replays them again
                Set<String> doneIds = new HashSet<>();
                for (JSONObject op : noteOps) doneIds.add(op.optString("opId", ""));
                synchronized (WidgetTaskOps.LOCK) {
                    WidgetTaskOps.removeOps(prefs, doneIds);
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed cloud sync for checklist " + noteId, e);
                remainingDirty.add(noteId);
            }
        }

        synchronized (DIRTY_LOCK) {
            // Keep ids that were marked dirty while we were syncing
            Set<String> latest = readDirtyNoteIds(prefs);
            latest.removeAll(dirtyIds);
            latest.addAll(remainingDirty);
            writeDirtyNoteIds(prefs, latest);
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Decrypt + parse a remote row
    // ---------------------------------------------------------------------------------------------

    private static SecretKeySpec buildKey(String e2eeKeyB64) {
        try {
            if (e2eeKeyB64 != null && !e2eeKeyB64.isEmpty()) {
                byte[] rawKey = Base64.decode(e2eeKeyB64, Base64.DEFAULT);
                if (rawKey != null && rawKey.length == 32) return new SecretKeySpec(rawKey, "AES");
            }
        } catch (Exception ignored) {}
        return null;
    }

    /** Returns null if the row cannot be decrypted. */
    private static RemoteChecklist parseRemoteRow(JSONObject row, SecretKeySpec key) {
        try {
            RemoteChecklist rc = new RemoteChecklist();
            rc.id = row.optString("id", "");
            rc.folderId = row.optString("folder_id", "checklists");
            rc.isPinned = row.optBoolean("is_pinned", false);
            rc.isTrash = row.optBoolean("is_trash", false);
            rc.createdAt = row.optLong("created_at", 0L);
            rc.updatedAt = row.optLong("updated_at", 0L);

            String content = decryptText(row.optString("content", ""), key);
            String title = decryptText(row.optString("title", ""), key);
            if (content == null || title == null) return null;

            String html = content;
            Boolean flag = null;
            if (content.startsWith("{\"html\":")) {
                JSONObject bundle = new JSONObject(content);
                html = bundle.optString("html", "");
                if (bundle.has("isChecklist")) flag = bundle.optBoolean("isChecklist", false);
                rc.isLocked = bundle.optBoolean("isLocked", false);
                if (bundle.optBoolean("purged", false)) rc.isTrash = true; // permanently deleted
            }
            rc.isChecklist = flag != null
                    ? flag
                    : ("checklists".equals(rc.folderId) && html.contains("data-type=\"taskList\""));

            if (title.trim().isEmpty()) {
                Matcher h1 = H1.matcher(html);
                if (h1.find()) title = decodeEntities(TAGS.matcher(h1.group(1)).replaceAll("")).trim();
            }
            rc.title = title.trim().isEmpty() ? "To-Do List" : title.trim();
            rc.items = extractItems(html);
            return rc;
        } catch (Exception e) {
            Log.w(TAG, "Failed parsing remote checklist", e);
            return null;
        }
    }

    private static final Pattern DATA_ID = Pattern.compile("data-id=\"([^\"]+)\"");

    /** Mirrors parseChecklist() in checklistHtml.ts (ids from data-id, else derived from text). */
    static JSONArray extractItems(String html) throws Exception {
        JSONArray items = new JSONArray();
        if (html == null) return items;
        Matcher m = TASK_LI.matcher(html);
        while (m.find()) {
            String attrs = m.group(1);
            if (!attrs.contains("data-type=\"taskItem\"")) continue;
            String text = decodeEntities(TAGS.matcher(m.group(2)).replaceAll("")).trim();
            if (text.isEmpty()) continue;
            JSONObject it = new JSONObject();
            Matcher idm = DATA_ID.matcher(attrs);
            if (idm.find()) it.put("id", decodeEntities(idm.group(1)));
            it.put("text", text);
            it.put("checked", attrs.contains("data-checked=\"true\""));
            items.put(it);
        }
        WidgetTaskOps.ensureIds(items);
        return items;
    }

    private static String decodeEntities(String s) {
        return s.replace("&nbsp;", "\u00A0")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&#x27;", "'")
                .replace("&amp;", "&");
    }

    /** Returns null when the text is encrypted and cannot be decrypted. */
    private static String decryptText(String text, SecretKeySpec key) {
        if (text == null) return "";
        if (!text.startsWith(ENCRYPTION_PREFIX)) return text;
        if (key == null) return null;
        try {
            String[] parts = text.substring(ENCRYPTION_PREFIX.length()).split(":");
            if (parts.length != 2) return null;
            byte[] iv = Base64.decode(parts[0], Base64.DEFAULT);
            byte[] data = Base64.decode(parts[1], Base64.DEFAULT);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(data), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private static final class HttpResult {
        int status;
        String body;
        long serverDate;
        long start;
        long end;
    }

    private static HttpResult httpGet(String fullUrl, String anonKey, String accessToken) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(fullUrl).openConnection();
        long start = System.currentTimeMillis();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Accept", "application/json");
            HttpResult r = new HttpResult();
            r.status = conn.getResponseCode();
            r.serverDate = conn.getDate();
            r.start = start;
            r.end = System.currentTimeMillis();
            r.body = (r.status >= 200 && r.status < 300) ? readStream(conn.getInputStream()) : "";
            return r;
        } finally {
            conn.disconnect();
        }
    }

    private static JSONObject findChecklistSnapshot(SharedPreferences prefs, String noteId) {
        try {
            JSONArray arr = new JSONArray(prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                if (noteId.equals(obj.optString("id", ""))) {
                    return obj;
                }
            }
        } catch (Exception ignored) {}

        String singleId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
        if (noteId.equals(singleId)) {
            try {
                JSONObject fallback = new JSONObject();
                fallback.put("id", singleId);
                fallback.put("title", prefs.getString(TodoWidget.KEY_NOTE_TITLE, "To-Do List"));
                fallback.put("items", new JSONArray(prefs.getString(TodoWidget.KEY_ITEMS_JSON, "[]")));
                fallback.put("folderId", "checklists");
                fallback.put("isPinned", false);
                fallback.put("createdAt", System.currentTimeMillis());
                fallback.put("updatedAt", System.currentTimeMillis());
                return fallback;
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static JSONObject buildEncryptedDbPayload(JSONObject noteObj, String userId, String e2eeKeyB64) throws Exception {
        String id = noteObj.getString("id");
        String title = noteObj.optString("title", "To-Do List");
        if (title.trim().isEmpty()) title = "To-Do List";
        JSONArray items = noteObj.optJSONArray("items");
        if (items == null) items = new JSONArray();
        WidgetTaskOps.ensureIds(items);

        StringBuilder activeLis = new StringBuilder();
        StringBuilder completedLis = new StringBuilder();
        int doneCount = 0;
        int totalCount = 0;

        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String text = item.optString("text", "").trim();
            if (text.isEmpty()) continue;
            boolean checked = item.optBoolean("checked", false);
            totalCount++;

            if (checked) {
                doneCount++;
                completedLis
                    .append("<li data-type=\"taskItem\" data-checked=\"true\" data-id=\"")
                    .append(escapeHtml(item.optString("id", "")))
                    .append("\"><label><input type=\"checkbox\" checked=\"checked\"><span></span></label><div><p>")
                    .append(escapeHtml(text))
                    .append("</p></div></li>");
            } else {
                activeLis
                    .append("<li data-type=\"taskItem\" data-checked=\"false\" data-id=\"")
                    .append(escapeHtml(item.optString("id", "")))
                    .append("\"><label><input type=\"checkbox\"><span></span></label><div><p>")
                    .append(escapeHtml(text))
                    .append("</p></div></li>");
            }
        }

        String combinedLis = activeLis.toString() + completedLis.toString();
        if (combinedLis.isEmpty()) {
            combinedLis = "<li data-type=\"taskItem\" data-checked=\"false\"><label><input type=\"checkbox\"><span></span></label><div><p></p></div></li>";
        }

        String html = "<h1>" + escapeHtml(title) + "</h1><ul data-type=\"taskList\">" + combinedLis + "</ul>";
        String plainTextPreview = totalCount > 0 ? (doneCount + "/" + totalCount + " completed") : "0 tasks completed";

        JSONObject bundledContent = new JSONObject();
        bundledContent.put("html", html);
        bundledContent.put("isChecklist", true);

        SecretKeySpec aesKey = null;
        if (e2eeKeyB64 != null && !e2eeKeyB64.isEmpty()) {
            byte[] rawKey = Base64.decode(e2eeKeyB64, Base64.DEFAULT);
            if (rawKey != null && rawKey.length == 32) {
                aesKey = new SecretKeySpec(rawKey, "AES");
            }
        }

        String encTitle = encryptText(title, aesKey);
        String encContent = encryptText(bundledContent.toString(), aesKey);
        String encPreview = encryptText(plainTextPreview, aesKey);

        String folderId = noteObj.optString("folderId", "checklists");
        if (folderId.isEmpty() || "default".equals(folderId)) {
            folderId = "checklists";
        }
        long now = System.currentTimeMillis();
        long createdAt = noteObj.optLong("createdAt", now);
        long updatedAt = noteObj.optLong("updatedAt", now);
        if (updatedAt <= 0) updatedAt = now;
        if (createdAt <= 0) createdAt = updatedAt;

        JSONObject payload = new JSONObject();
        payload.put("id", id);
        payload.put("title", encTitle);
        payload.put("content", encContent);
        payload.put("plain_text_preview", encPreview);
        payload.put("folder_id", folderId);
        payload.put("is_pinned", noteObj.optBoolean("isPinned", false));
        payload.put("is_trash", false);
        payload.put("created_at", createdAt);
        payload.put("updated_at", updatedAt);
        payload.put("user_id", userId);
        return payload;
    }

    private static String encryptText(String plainText, SecretKeySpec key) throws Exception {
        if (key == null || plainText == null || plainText.isEmpty()) {
            return plainText;
        }
        byte[] iv = new byte[12];
        SECURE_RANDOM.nextBytes(iv);

        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        GCMParameterSpec spec = new GCMParameterSpec(128, iv);
        cipher.init(Cipher.ENCRYPT_MODE, key, spec);
        byte[] encrypted = cipher.doFinal(plainText.getBytes(StandardCharsets.UTF_8));

        String ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP);
        String cipherB64 = Base64.encodeToString(encrypted, Base64.NO_WRAP);
        return ENCRYPTION_PREFIX + ivB64 + ":" + cipherB64;
    }

    private static String escapeHtml(String input) {
        if (input == null) return "";
        return input
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&#39;");
    }

    private static int postUpsertNote(String supabaseUrl, String anonKey, String accessToken, JSONObject payload) throws Exception {
        String baseUrl = supabaseUrl.endsWith("/") ? supabaseUrl.substring(0, supabaseUrl.length() - 1) : supabaseUrl;
        // No explicit on_conflict: PostgREST uses the table's primary key, which is `id` before the
        // sync-safety migration and (user_id, id) after it.
        URL url = new URL(baseUrl + "/rest/v1/notes");
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Authorization", "Bearer " + accessToken);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            conn.setRequestProperty("Prefer", "resolution=merge-duplicates,return=minimal");

            JSONArray bodyArr = new JSONArray();
            bodyArr.put(payload);
            byte[] bodyBytes = bodyArr.toString().getBytes(StandardCharsets.UTF_8);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(bodyBytes);
            }

            return conn.getResponseCode();
        } finally {
            conn.disconnect();
        }
    }

    /** Result of a login refresh. `status` is 0 when the server couldn't be reached. */
    static final class LoginRefresh {
        final int status;
        final String body;

        LoginRefresh(int status, String body) {
            this.status = status;
            this.body = body;
        }
    }

    /**
     * Renews the login for the app, or hands it the newer one the widget already got.
     * Returns null if there's no saved login for this account.
     */
    static LoginRefresh refreshLoginForApp(Context context, String appRefreshToken, long appExpiresAt, String userId) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        synchronized (REFRESH_LOCK) {
            String url;
            String anonKey;
            String access;
            String refresh;
            long expiresAt;
            synchronized (LOGIN_LOCK) {
                url = prefs.getString(KEY_CLOUD_URL, "");
                anonKey = prefs.getString(KEY_CLOUD_ANON_KEY, "");
                access = SecureStore.get(prefs, KEY_CLOUD_ACCESS_TOKEN);
                refresh = SecureStore.get(prefs, KEY_CLOUD_REFRESH_TOKEN);
                expiresAt = prefs.getLong(KEY_CLOUD_EXPIRES_AT, 0L);
                if (url.isEmpty() || refresh.isEmpty() || access.isEmpty() || userId == null || userId.isEmpty()
                        || !userId.equals(prefs.getString(KEY_CLOUD_USER_ID, ""))) {
                    return null;
                }
            }
            String token = refresh;
            if (!refresh.equals(appRefreshToken)) {
                if (appExpiresAt > expiresAt) {
                    token = appRefreshToken; // The app's login is the newer one
                } else {
                    long secondsLeft = expiresAt - System.currentTimeMillis() / 1000L;
                    if (secondsLeft > 120) {
                        try {
                            JSONObject saved = new JSONObject();
                            saved.put("access_token", access);
                            saved.put("refresh_token", refresh);
                            saved.put("token_type", "bearer");
                            saved.put("expires_in", secondsLeft);
                            saved.put("expires_at", expiresAt);
                            return new LoginRefresh(200, saved.toString());
                        } catch (Exception ignored) {}
                    }
                }
            }
            return refreshLogin(prefs, url, anonKey, token, refresh);
        }
    }

    /** Call with REFRESH_LOCK held. Saves the new login unless `savedToken` was replaced or removed meanwhile. */
    private static LoginRefresh refreshLogin(
            SharedPreferences prefs, String supabaseUrl, String anonKey, String refreshToken, String savedToken) {
        HttpURLConnection conn = null;
        try {
            String baseUrl = supabaseUrl.endsWith("/") ? supabaseUrl.substring(0, supabaseUrl.length() - 1) : supabaseUrl;
            URL url = new URL(baseUrl + "/auth/v1/token?grant_type=refresh_token");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setDoOutput(true);
            conn.setRequestProperty("apikey", anonKey);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

            JSONObject body = new JSONObject();
            body.put("refresh_token", refreshToken);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return new LoginRefresh(code, readStream(conn.getErrorStream()));

            String resp = readStream(conn.getInputStream());
            JSONObject json = new JSONObject(resp);
            String newAccess = json.optString("access_token", "");
            String newRefresh = json.optString("refresh_token", "");
            if (newAccess.isEmpty() || newRefresh.isEmpty()) return new LoginRefresh(0, "");
            long expiresIn = json.optLong("expires_in", 3600L);
            long expiresAt = json.optLong("expires_at", (System.currentTimeMillis() / 1000L) + expiresIn);
            synchronized (LOGIN_LOCK) {
                if (savedToken.equals(SecureStore.get(prefs, KEY_CLOUD_REFRESH_TOKEN))) {
                    SharedPreferences.Editor editor = prefs.edit().putLong(KEY_CLOUD_EXPIRES_AT, expiresAt);
                    SecureStore.put(editor, KEY_CLOUD_ACCESS_TOKEN, newAccess);
                    SecureStore.put(editor, KEY_CLOUD_REFRESH_TOKEN, newRefresh);
                    editor.commit(); // Written before it's used: the old token no longer works
                }
            }
            return new LoginRefresh(200, resp);
        } catch (Exception e) {
            Log.w(TAG, "Failed refreshing the login", e);
            return new LoginRefresh(0, "");
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readStream(InputStream is) throws Exception {
        if (is == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }
}
