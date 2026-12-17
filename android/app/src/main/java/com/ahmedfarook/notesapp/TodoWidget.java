package com.ahmedfarook.notesapp;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

public class TodoWidget extends AppWidgetProvider {

    public static final String ACTION_TOGGLE_TODO = "com.ahmedfarook.notesapp.ACTION_TOGGLE_TODO";
    public static final String ACTION_SYNC_CLOUD = "com.ahmedfarook.notesapp.ACTION_SYNC_CLOUD";
    /** Same value as RemoteViews.EXTRA_CHECKED (API 31), which the system adds to checkbox taps. */
    static final String EXTRA_CHECKED = "android.widget.extra.CHECKED";
    public static final String PREFS_NAME = "texo_widget_prefs";
    public static final String KEY_NOTE_ID = "widget_note_id";
    public static final String KEY_NOTE_TITLE = "widget_note_title";
    public static final String KEY_ITEMS_JSON = "widget_items_json";
    public static final String KEY_ALL_CHECKLISTS_JSON = "widget_all_checklists_json";
    public static final String KEY_PENDING_TOGGLES = "widget_pending_toggles";
    public static final String KEY_PENDING_ADDS = "widget_pending_adds";
    public static final String KEY_PENDING_WIDGET_OPS = "widget_pending_ops";
    public static final String KEY_WIDGET_THEME = "widget_theme";
    public static final String KEY_PENDING_LAUNCH_ACTION = "widget_pending_launch_action";
    public static final String KEY_PENDING_LAUNCH_NOTE_ID = "widget_pending_launch_note_id";

    public static boolean isDarkTheme(Context context) {
        if (context == null) return false;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String theme = prefs.getString(KEY_WIDGET_THEME, "");
        if ("dark".equals(theme)) return true;
        if ("light".equals(theme)) return false;
        int nightModeFlags = context.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        return nightModeFlags == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);

        String action = intent.getAction();
        if (ACTION_TOGGLE_TODO.equals(action)) {
            int itemIndex = intent.getIntExtra("item_index", -1);
            String noteId = intent.getStringExtra("note_id");
            String itemText = intent.getStringExtra("item_text");
            String itemId = intent.getStringExtra("item_id");
            String widgetAction = intent.getStringExtra("widget_action");
            int appWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);

            if (itemIndex < 0) return;

            if ("edit".equals(widgetAction)) {
                openEditSheet(context, noteId, itemIndex, itemId, itemText, appWidgetId);
                return;
            }

            String opType = "delete".equals(widgetAction) ? "delete" : "toggle";
            // Android 12+: the checkbox already flipped on screen and tells us the state it flipped to
            Boolean desiredChecked = "toggle".equals(opType) && intent.hasExtra(EXTRA_CHECKED)
                    ? (Boolean) intent.getBooleanExtra(EXTRA_CHECKED, false)
                    : null;
            String resolvedId = WidgetTaskOps.applyLocalAndRecord(
                    context, noteId, opType, itemIndex, itemId, itemText, null, desiredChecked);
            if (resolvedId != null && !resolvedId.isEmpty()) {
                // Taps arrive as foreground broadcasts, which must finish within 10 s. Hand the network
                // sync to a normal background broadcast (60 s) so a slow connection can't time out.
                WidgetCloudSyncHelper.markDirtyNote(context, resolvedId);
                Intent syncIntent = new Intent(context, TodoWidget.class);
                syncIntent.setAction(ACTION_SYNC_CLOUD);
                syncIntent.putExtra("note_id", resolvedId);
                context.sendBroadcast(syncIntent);
            }
        } else if (ACTION_SYNC_CLOUD.equals(action)) {
            String noteId = intent.getStringExtra("note_id");
            PendingResult pendingResult = goAsync();
            WidgetCloudSyncHelper.enqueueCloudSyncAsync(context, noteId, pendingResult);
        }
    }

    /** Opens the task edit sheet over the home screen, pre-filled with the tapped task. */
    private void openEditSheet(Context context, String noteId, int itemIndex, String itemId, String itemText, int appWidgetId) {
        String title = "To-Do List";
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_ALL_CHECKLISTS_JSON, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                if (obj.optString("id", "").equals(noteId)) {
                    title = obj.optString("title", title);
                    break;
                }
            }
        } catch (Exception ignored) {}

        Intent editIntent = new Intent(context, QuickAddTaskActivity.class);
        editIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        editIntent.putExtra(QuickAddTaskActivity.EXTRA_MODE, QuickAddTaskActivity.MODE_EDIT);
        editIntent.putExtra("note_id", noteId != null ? noteId : "");
        editIntent.putExtra("note_title", title);
        editIntent.putExtra("item_index", itemIndex);
        editIntent.putExtra("item_text", itemText != null ? itemText : "");
        editIntent.putExtra("item_id", itemId != null ? itemId : "");
        editIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        try {
            context.startActivity(editIntent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId);
        }
        // Pull checklist changes made on other devices / web so the widget never shows a stale list
        // (also pushes any widget edits still waiting from an earlier offline tap).
        if (WidgetCloudSyncHelper.shouldRefreshFromCloud(context)) {
            PendingResult pendingResult = goAsync();
            WidgetCloudSyncHelper.refreshFromCloudAsync(context, pendingResult);
        }
    }

    @Override
    public void onDeleted(Context context, int[] appWidgetIds) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        for (int appWidgetId : appWidgetIds) {
            editor.remove(TodoWidgetConfigureActivity.PREF_PREFIX_KEY + appWidgetId);
            editor.remove(TodoWidgetConfigureActivity.PREF_TITLE_PREFIX_KEY + appWidgetId);
        }
        editor.apply();
    }

    public static void updateAppWidget(Context context, AppWidgetManager appWidgetManager, int appWidgetId) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        String noteId = prefs.getString(TodoWidgetConfigureActivity.PREF_PREFIX_KEY + appWidgetId, "");
        String noteTitle = prefs.getString(TodoWidgetConfigureActivity.PREF_TITLE_PREFIX_KEY + appWidgetId, "");

        String allJson = prefs.getString(KEY_ALL_CHECKLISTS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(allJson);
            if (noteId.isEmpty() && arr.length() > 0) {
                JSONObject first = arr.getJSONObject(0);
                noteId = first.optString("id", "");
                noteTitle = first.optString("title", "To-Do List");
            } else if (!noteId.isEmpty()) {
                // Keep title in sync with latest renamed title
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.getJSONObject(i);
                    if (noteId.equals(obj.optString("id", ""))) {
                        String latestTitle = obj.optString("title", "");
                        if (!latestTitle.isEmpty()) noteTitle = latestTitle;
                        break;
                    }
                }
            }
        } catch (Exception ignored) {}

        if (noteId.isEmpty()) {
            noteId = prefs.getString(KEY_NOTE_ID, "");
            if (noteTitle.isEmpty()) {
                noteTitle = prefs.getString(KEY_NOTE_TITLE, "To-Do List");
            }
        }

        boolean isLightFg = WidgetAppearance.isLightForeground(context);
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_todo_list);

        // Apply customizable background preset, opacity, border, and contrast colors
        WidgetAppearance.applyWidgetContainer(context, views, R.id.widget_todo_bg_fill, R.id.widget_todo_bg_border);
        views.setTextColor(R.id.widget_todo_title, WidgetAppearance.primaryTextColor(isLightFg));
        views.setImageViewResource(R.id.widget_todo_btn_switch, R.drawable.ic_widget_switch_list);
        views.setInt(R.id.widget_todo_btn_switch, "setColorFilter", WidgetAppearance.secondaryTextColor(isLightFg));
        views.setInt(R.id.widget_todo_btn_add, "setBackgroundResource",
                isLightFg ? R.drawable.widget_circle_button_dark : R.drawable.widget_circle_button);
        views.setInt(R.id.widget_todo_divider, "setBackgroundColor",
                WidgetAppearance.dividerColor(context, isLightFg));
        views.setTextColor(R.id.widget_todo_empty, WidgetAppearance.secondaryTextColor(isLightFg));

        views.setTextViewText(R.id.widget_todo_title, (noteTitle == null || noteTitle.isEmpty()) ? "To-Do List" : noteTitle);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        // Tapping header title opens that exact checklist inside texō
        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!noteId.isEmpty()) {
            openIntent.putExtra("action", "open_note");
            openIntent.putExtra("note_id", noteId);
            openIntent.setAction("com.ahmedfarook.notesapp.OPEN_NOTE");
            openIntent.setData(Uri.parse("texo://open-note/" + appWidgetId + "/" + Uri.encode(noteId)));
        }
        PendingIntent openPending = PendingIntent.getActivity(context, 100 + appWidgetId, openIntent, flags);
        views.setOnClickPendingIntent(R.id.widget_todo_title_area, openPending);

        // Switch list button opens checklist chooser directly for this widget
        Intent switchIntent = new Intent(context, TodoWidgetConfigureActivity.class);
        switchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        switchIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        PendingIntent switchPending = PendingIntent.getActivity(context, 300 + appWidgetId, switchIntent, flags);
        views.setOnClickPendingIntent(R.id.widget_todo_btn_switch, switchPending);

        // Quick "+" button & Empty state: opens Google Tasks-style QuickAddTaskActivity sheet right over home screen
        Intent addIntent = new Intent(context, QuickAddTaskActivity.class);
        addIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        addIntent.putExtra("note_id", noteId);
        addIntent.putExtra("note_title", (noteTitle == null || noteTitle.isEmpty()) ? "To-Do List" : noteTitle);
        addIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        PendingIntent addPending = PendingIntent.getActivity(context, 200 + appWidgetId, addIntent, flags);
        views.setOnClickPendingIntent(R.id.widget_todo_btn_add, addPending);
        views.setOnClickPendingIntent(R.id.widget_todo_empty, addPending);

        // Connect scrollable ListView via RemoteViewsService
        Intent serviceIntent = new Intent(context, TodoWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_todo_listview, serviceIntent);
        views.setEmptyView(R.id.widget_todo_listview, R.id.widget_todo_empty);

        // PendingIntent template for per-row Toggle and Delete buttons inside ListView
        Intent rowActionIntent = new Intent(context, TodoWidget.class);
        rowActionIntent.setAction(ACTION_TOGGLE_TODO);
        // Without this the tap waits in the background queue, which is slow when the app isn't running
        rowActionIntent.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        rowActionIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);

        int templateFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            templateFlags |= PendingIntent.FLAG_MUTABLE;
        }
        // Offset request code: FLAG_UPDATE_CURRENT only swaps extras, so reusing the code from older versions
        // would keep their PendingIntent without the foreground flag
        PendingIntent rowActionPending = PendingIntent.getBroadcast(context, 500000 + appWidgetId, rowActionIntent, templateFlags);
        views.setPendingIntentTemplate(R.id.widget_todo_listview, rowActionPending);

        appWidgetManager.updateAppWidget(appWidgetId, views);
        appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetId, R.id.widget_todo_listview);
    }
}
