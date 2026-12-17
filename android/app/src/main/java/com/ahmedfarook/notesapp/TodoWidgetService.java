package com.ahmedfarook.notesapp;

import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.text.SpannableString;
import android.text.style.StrikethroughSpan;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class TodoWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TodoRemoteViewsFactory(this.getApplicationContext(), intent);
    }

    static class TodoRemoteViewsFactory implements RemoteViewsService.RemoteViewsFactory {
        private final Context mContext;
        private final int mAppWidgetId;
        private String mNoteId = "";
        private final List<TodoItem> mItems = new ArrayList<>();

        static class TodoItem {
            String id;
            String text;
            boolean checked;

            TodoItem(String id, String text, boolean checked) {
                this.id = id;
                this.text = text;
                this.checked = checked;
            }
        }

        private void addItems(JSONArray itemsArr) {
            if (itemsArr == null) return;
            WidgetTaskOps.ensureIds(itemsArr);
            for (int j = 0; j < itemsArr.length(); j++) {
                JSONObject itemObj = itemsArr.optJSONObject(j);
                if (itemObj == null) continue;
                mItems.add(new TodoItem(
                        itemObj.optString("id", ""),
                        itemObj.optString("text", ""),
                        itemObj.optBoolean("checked", false)));
            }
        }

        public TodoRemoteViewsFactory(Context context, Intent intent) {
            mContext = context;
            mAppWidgetId = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        }

        @Override
        public void onCreate() {
            loadItems();
        }

        @Override
        public void onDataSetChanged() {
            loadItems();
        }

        private void loadItems() {
            mItems.clear();
            SharedPreferences prefs = mContext.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);

            mNoteId = prefs.getString(TodoWidgetConfigureActivity.PREF_PREFIX_KEY + mAppWidgetId, "");

            String allJson = prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]");
            boolean found = false;

            try {
                JSONArray arr = new JSONArray(allJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.getJSONObject(i);
                    String id = obj.optString("id", "");
                    if (id.equals(mNoteId) || (mNoteId.isEmpty() && i == 0)) {
                        mNoteId = id;
                        addItems(obj.optJSONArray("items"));
                        found = true;
                        break;
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }

            String singleFallbackId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
            if (!found && mItems.isEmpty() && (mNoteId.isEmpty() || mNoteId.equals(singleFallbackId))) {
                String singleJson = prefs.getString(TodoWidget.KEY_ITEMS_JSON, "[]");
                try {
                    addItems(new JSONArray(singleJson));
                } catch (Exception ignored) {}
            }
        }

        @Override
        public void onDestroy() {
            mItems.clear();
        }

        @Override
        public int getCount() {
            return mItems.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= mItems.size()) {
                return null;
            }

            boolean isLightFg = WidgetAppearance.isLightForeground(mContext);
            TodoItem item = mItems.get(position);
            // Android 12+: the row redraws itself from its checkbox state (see layout-v31)
            boolean instantRow = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S;
            int layout = instantRow && isLightFg ? R.layout.widget_todo_item_dark : R.layout.widget_todo_item;
            RemoteViews views = new RemoteViews(mContext.getPackageName(), layout);

            SpannableString struck = new SpannableString(item.text);
            struck.setSpan(new StrikethroughSpan(), 0, item.text.length(), 0);

            if (instantRow) {
                views.setTextViewText(R.id.widget_todo_item_text, item.text);
                views.setTextViewText(R.id.widget_todo_item_checkbox, struck);
                views.setCompoundButtonChecked(R.id.widget_todo_item_checkbox, item.checked);
            } else {
                int box = item.checked
                        ? (isLightFg ? R.drawable.widget_checkbox_checked_dark : R.drawable.widget_checkbox_checked)
                        : (isLightFg ? R.drawable.widget_checkbox_unchecked_dark : R.drawable.widget_checkbox_unchecked);
                views.setImageViewResource(R.id.widget_todo_item_check, box);
                views.setTextViewText(R.id.widget_todo_item_text, item.checked ? struck : item.text);
            }
            views.setTextColor(R.id.widget_todo_item_text, item.checked
                    ? WidgetAppearance.completedTextColor(isLightFg)
                    : WidgetAppearance.primaryTextColor(isLightFg));
            views.setInt(R.id.widget_todo_item_delete, "setColorFilter", WidgetAppearance.secondaryTextColor(isLightFg));

            // Fill-in intent for Toggle (tapping the checkbox)
            Intent toggleFillIn = new Intent();
            toggleFillIn.putExtra("widget_action", "toggle");
            toggleFillIn.putExtra("item_index", position);
            toggleFillIn.putExtra("item_text", item.text);
            toggleFillIn.putExtra("item_id", item.id);
            toggleFillIn.putExtra("note_id", mNoteId);
            toggleFillIn.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
            if (instantRow) {
                views.setOnCheckedChangeResponse(R.id.widget_todo_item_checkbox,
                        RemoteViews.RemoteResponse.fromFillInIntent(toggleFillIn));
            } else {
                views.setOnClickFillInIntent(R.id.widget_todo_item_toggle_area, toggleFillIn);
            }

            // Fill-in intent for Edit (tapping the task text opens the edit sheet)
            Intent editFillIn = new Intent();
            editFillIn.putExtra("widget_action", "edit");
            editFillIn.putExtra("item_index", position);
            editFillIn.putExtra("item_text", item.text);
            editFillIn.putExtra("item_id", item.id);
            editFillIn.putExtra("note_id", mNoteId);
            editFillIn.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
            views.setOnClickFillInIntent(
                    instantRow ? R.id.widget_todo_item_edit_area : R.id.widget_todo_item_text, editFillIn);

            // Fill-in intent for Delete (clicking × button on the right)
            Intent deleteFillIn = new Intent();
            deleteFillIn.putExtra("widget_action", "delete");
            deleteFillIn.putExtra("item_index", position);
            deleteFillIn.putExtra("item_text", item.text);
            deleteFillIn.putExtra("item_id", item.id);
            deleteFillIn.putExtra("note_id", mNoteId);
            deleteFillIn.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
            views.setOnClickFillInIntent(R.id.widget_todo_item_delete, deleteFillIn);

            return views;
        }

        @Override
        public RemoteViews getLoadingView() {
            return new RemoteViews(mContext.getPackageName(), R.layout.widget_todo_loading);
        }

        @Override
        public int getViewTypeCount() {
            return 2; // light and dark rows
        }

        @Override
        public long getItemId(int position) {
            if (position < 0 || position >= mItems.size()) return position;
            // Follow the task, not the row number, so a reorder doesn't rebind every row
            long h = 1125899906842597L;
            String id = mItems.get(position).id;
            for (int i = 0; i < id.length(); i++) h = 31 * h + id.charAt(i);
            return h;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
