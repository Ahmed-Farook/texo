package com.ahmedfarook.notesapp;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Set;
import java.util.UUID;

/**
 * Applies checklist operations made on the home-screen widget (toggle / delete / edit / add).
 *
 * Every operation identifies its task by TEXT (with the list position only as a tie-breaker),
 * never by position alone. Positions drift as soon as the checklist is edited anywhere else
 * (web, another device), and replaying a position-based op on a different list version is what
 * used to complete / un-complete the wrong tasks.
 *
 * All reads and writes of the pending-ops queue and the checklist snapshot go through {@link #LOCK}
 * so the widget receiver, the background cloud sync and the app plugin never interleave.
 */
public final class WidgetTaskOps {

    public static final Object LOCK = new Object();

    private WidgetTaskOps() {}

    // ---------------------------------------------------------------------------------------------
    // Stable task ids (must match src/utils/checklistHtml.ts)
    // ---------------------------------------------------------------------------------------------

    /** 32-bit FNV-1a over UTF-16 code units, 8 hex chars — same as fnv1a() in checklistHtml.ts. */
    static String fnv1a(String str) {
        long h = 0x811c9dc5L;
        for (int i = 0; i < str.length(); i++) {
            h ^= str.charAt(i);
            h = (h * 0x01000193L) & 0xffffffffL;
        }
        String hex = Long.toHexString(h);
        while (hex.length() < 8) hex = "0" + hex;
        return hex;
    }

    /** Deterministic id for a task saved before ids existed — same as deriveTaskId() in the app. */
    static String deriveTaskId(String text, int occurrence) {
        return "t" + fnv1a(text.trim()) + (occurrence > 0 ? "-" + occurrence : "");
    }

    static String newTaskId() {
        return "task-w" + Long.toString(System.currentTimeMillis(), 36) + "-"
                + UUID.randomUUID().toString().substring(0, 6);
    }

    /** Gives every item an id (derived from its text when missing), keeping ids unique. */
    static void ensureIds(JSONArray items) {
        if (items == null) return;
        java.util.Map<String, Integer> seen = new java.util.HashMap<>();
        java.util.Set<String> used = new java.util.HashSet<>();
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null) continue;
            String text = it.optString("text", "").trim();
            int occ = seen.containsKey(text) ? seen.get(text) : 0;
            seen.put(text, occ + 1);
            String id = it.optString("id", "").trim();
            if (id.isEmpty()) id = deriveTaskId(text, occ);
            if (used.contains(id)) id = id + "~" + i;
            used.add(id);
            try {
                it.put("id", id);
            } catch (Exception ignored) {}
        }
    }

    // ---------------------------------------------------------------------------------------------
    // Pure list operations
    // ---------------------------------------------------------------------------------------------

    /**
     * Finds the task an op refers to: the item at {@code hintIndex} if its text matches,
     * otherwise the first item with that exact text (preferring one in {@code preferChecked} state
     * when given). Returns -1 if no item has that text, in which case the op is skipped.
     */
    static int findItemIndex(JSONArray items, String itemId, String text, int hintIndex, Boolean preferChecked) {
        if (items == null) return -1;
        if (itemId != null && !itemId.isEmpty()) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it != null && itemId.equals(it.optString("id", ""))) return i;
            }
        }
        if (text == null) return -1;
        String target = text.trim();
        if (target.isEmpty()) return -1;

        if (hintIndex >= 0 && hintIndex < items.length()) {
            JSONObject it = items.optJSONObject(hintIndex);
            if (it != null && target.equals(it.optString("text", "").trim())) {
                return hintIndex;
            }
        }

        int firstMatch = -1;
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.optJSONObject(i);
            if (it == null || !target.equals(it.optString("text", "").trim())) continue;
            if (preferChecked == null || it.optBoolean("checked", false) == preferChecked) {
                return i;
            }
            if (firstMatch < 0) firstMatch = i;
        }
        return firstMatch;
    }

    private static JSONArray copy(JSONArray source) {
        JSONArray out = new JSONArray();
        if (source == null) return out;
        for (int i = 0; i < source.length(); i++) {
            JSONObject it = source.optJSONObject(i);
            if (it == null) continue;
            try {
                JSONObject c = new JSONObject();
                if (!it.optString("id", "").isEmpty()) c.put("id", it.optString("id", ""));
                c.put("text", it.optString("text", ""));
                c.put("checked", it.optBoolean("checked", false));
                out.put(c);
            } catch (Exception ignored) {}
        }
        return out;
    }

    /**
     * Sets the checked state of one item and moves it like the app does:
     * newly checked → top of Completed, newly unchecked → end of Active.
     */
    private static JSONArray setCheckedAndReorder(JSONArray items, int index, boolean checked) throws Exception {
        JSONArray active = new JSONArray();
        JSONArray completed = new JSONArray();
        JSONObject target = items.getJSONObject(index);
        target.put("checked", checked);
        for (int i = 0; i < items.length(); i++) {
            if (i == index) continue;
            JSONObject it = items.getJSONObject(i);
            if (it.optBoolean("checked", false)) completed.put(it); else active.put(it);
        }
        JSONArray result = new JSONArray();
        for (int i = 0; i < active.length(); i++) result.put(active.get(i));
        result.put(target);
        for (int i = 0; i < completed.length(); i++) result.put(completed.get(i));
        return result;
    }

    /**
     * Applies one op to a copy of {@code items} and returns the new list
     * (an unchanged copy if the op's task cannot be found).
     */
    static JSONArray applyOp(JSONArray items, JSONObject op) {
        JSONArray list = copy(items);
        ensureIds(list);
        if (op == null) return list;
        try {
            String type = op.optString("op", "");
            String itemId = op.optString("itemId", "");
            String itemText = op.optString("itemText", "");
            int hint = op.optInt("itemIndex", -1);

            if ("add".equals(type)) {
                String text = op.optString("text", "").trim();
                if (text.isEmpty()) return list;
                JSONObject newItem = new JSONObject();
                newItem.put("id", itemId.isEmpty() ? newTaskId() : itemId);
                newItem.put("text", text);
                newItem.put("checked", false);
                // New tasks go to the very top of the list
                JSONArray result = new JSONArray();
                result.put(newItem);
                for (int i = 0; i < list.length(); i++) result.put(list.get(i));
                return result;
            }

            if ("toggle".equals(type)) {
                boolean checked = op.optBoolean("checked", false);
                int idx = findItemIndex(list, itemId, itemText, hint, !checked);
                if (idx < 0) return list;
                if (list.getJSONObject(idx).optBoolean("checked", false) == checked) return list; // already applied
                return setCheckedAndReorder(list, idx, checked);
            }

            if ("delete".equals(type)) {
                int idx = findItemIndex(list, itemId, itemText, hint, null);
                if (idx < 0) return list;
                JSONArray result = new JSONArray();
                for (int i = 0; i < list.length(); i++) {
                    if (i != idx) result.put(list.get(i));
                }
                return result;
            }

            if ("edit".equals(type)) {
                String newText = op.optString("text", "").replaceAll("[\\r\\n]+", " ").trim();
                if (newText.isEmpty()) return list;
                int idx = findItemIndex(list, itemId, itemText, hint, null);
                if (idx < 0) return list;
                list.getJSONObject(idx).put("text", newText);
                return list;
            }
        } catch (Exception ignored) {}
        return list;
    }

    // ---------------------------------------------------------------------------------------------
    // Pending ops queue
    // ---------------------------------------------------------------------------------------------

    static JSONArray readOps(SharedPreferences prefs) {
        try {
            return new JSONArray(prefs.getString(TodoWidget.KEY_PENDING_WIDGET_OPS, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    /** Removes the ops with the given ids from the queue. Caller must hold {@link #LOCK}. */
    static void removeOps(SharedPreferences prefs, Set<String> opIds) {
        if (opIds == null || opIds.isEmpty()) return;
        JSONArray ops = readOps(prefs);
        JSONArray kept = new JSONArray();
        for (int i = 0; i < ops.length(); i++) {
            JSONObject op = ops.optJSONObject(i);
            if (op == null) continue;
            if (!opIds.contains(op.optString("opId", ""))) kept.put(op);
        }
        prefs.edit().putString(TodoWidget.KEY_PENDING_WIDGET_OPS, kept.toString()).apply();
    }

    // ---------------------------------------------------------------------------------------------
    // Apply an op made on the widget to the local snapshot and queue it
    // ---------------------------------------------------------------------------------------------

    /**
     * Applies a widget op to the local checklist snapshot (so the widget updates instantly) and
     * appends it to the pending queue for cloud / app sync.
     *
     * @param type      "toggle", "delete", "edit" or "add"
     * @param itemIndex position of the tapped row (hint only), -1 for add
     * @param itemText  text of the tapped row as rendered (identity of the task), null for add
     * @param newText   new text for edit/add, null otherwise
     * @return the resolved note id, or "" if nothing was applied
     */
    public static String applyLocalAndRecord(
            Context context, String noteId, String type, int itemIndex, String itemId, String itemText, String newText) {
        return applyLocalAndRecord(context, noteId, type, itemIndex, itemId, itemText, newText, null);
    }

    /** @param desiredChecked for "toggle": the state to set, or null to flip the current one */
    public static String applyLocalAndRecord(
            Context context, String noteId, String type, int itemIndex, String itemId, String itemText, String newText,
            Boolean desiredChecked) {
        SharedPreferences prefs = context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        String resolvedId = noteId != null ? noteId : "";
        long now = WidgetCloudSyncHelper.serverNow(context);

        synchronized (LOCK) {
            try {
                JSONArray all = new JSONArray(prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]"));
                JSONObject noteObj = null;
                for (int i = 0; i < all.length(); i++) {
                    JSONObject obj = all.getJSONObject(i);
                    String id = obj.optString("id", "");
                    if (id.equals(resolvedId) || resolvedId.isEmpty()) {
                        noteObj = obj;
                        resolvedId = id;
                        break;
                    }
                }

                String singleId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
                boolean useSingle = !singleId.isEmpty() && singleId.equals(resolvedId);
                if (resolvedId.isEmpty() && noteObj == null) {
                    resolvedId = singleId;
                    useSingle = !singleId.isEmpty();
                }
                if (resolvedId.isEmpty()) return "";

                JSONArray baseItems = noteObj != null
                        ? noteObj.optJSONArray("items")
                        : (useSingle ? new JSONArray(prefs.getString(TodoWidget.KEY_ITEMS_JSON, "[]")) : null);
                if (baseItems == null) baseItems = new JSONArray();
                ensureIds(baseItems);

                JSONObject op = new JSONObject();
                op.put("opId", UUID.randomUUID().toString());
                op.put("op", type);
                op.put("noteId", resolvedId);
                op.put("timestamp", WidgetCloudSyncHelper.serverNow(context));

                if (!"add".equals(type)) {
                    // Resolve the tapped task by its rendered text; fall back to the row position only
                    // when the text was not passed (should not happen).
                    String text = itemText;
                    if ((text == null || text.trim().isEmpty()) && itemIndex >= 0 && itemIndex < baseItems.length()) {
                        text = baseItems.getJSONObject(itemIndex).optString("text", "");
                    }
                    int idx = findItemIndex(baseItems, itemId, text, itemIndex, null);
                    if (idx < 0) {
                        // The task no longer exists: redraw so a checkbox that already flipped is corrected
                        notifyTodoListsChanged(context);
                        return "";
                    }
                    JSONObject target = baseItems.getJSONObject(idx);
                    if ("toggle".equals(type) && desiredChecked != null
                            && target.optBoolean("checked", false) == desiredChecked) {
                        notifyTodoListsChanged(context);
                        return ""; // already in that state
                    }
                    op.put("itemId", target.optString("id", ""));
                    op.put("itemText", target.optString("text", ""));
                    op.put("itemIndex", idx);
                    if ("toggle".equals(type)) {
                        op.put("checked", !target.optBoolean("checked", false));
                    }
                }
                if (newText != null) op.put("text", newText);
                if ("add".equals(type)) op.put("itemId", newTaskId());

                JSONArray nextItems = applyOp(baseItems, op);

                SharedPreferences.Editor editor = prefs.edit();
                if (noteObj != null) {
                    noteObj.put("items", nextItems);
                    noteObj.put("updatedAt", now);
                    editor.putString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, all.toString());
                }
                if (useSingle) {
                    JSONArray singleItems = applyOp(new JSONArray(prefs.getString(TodoWidget.KEY_ITEMS_JSON, "[]")), op);
                    editor.putString(TodoWidget.KEY_ITEMS_JSON, singleItems.toString());
                }

                JSONArray ops = readOps(prefs);
                ops.put(op);
                editor.putString(TodoWidget.KEY_PENDING_WIDGET_OPS, ops.toString());
                // apply(): updates in memory instantly (all readers in this process see it) and
                // writes to disk in the background, so the tap isn't blocked on disk I/O
                editor.apply();
            } catch (Exception e) {
                e.printStackTrace();
                return "";
            }
        }

        // Only refresh the list rows (fast) — no full widget rebuild on every tap
        notifyTodoListsChanged(context);
        return resolvedId;
    }

    public static void notifyTodoListsChanged(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, TodoWidget.class));
            if (ids != null && ids.length > 0) {
                mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_todo_listview);
            }
        } catch (Exception ignored) {}
    }

    public static void notifyAllTodoWidgets(Context context) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(context);
            int[] ids = mgr.getAppWidgetIds(new ComponentName(context, TodoWidget.class));
            if (ids != null && ids.length > 0) {
                for (int id : ids) {
                    TodoWidget.updateAppWidget(context, mgr, id);
                }
                mgr.notifyAppWidgetViewDataChanged(ids, R.id.widget_todo_listview);
            }
        } catch (Exception ignored) {}
    }
}
