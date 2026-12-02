package com.ahmedfarook.notesapp;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONArray;
import org.json.JSONObject;

public class QuickAddTaskActivity extends AppCompatActivity {

    public static final String EXTRA_MODE = "sheet_mode";
    public static final String MODE_EDIT = "edit";

    private boolean isEditMode = false;
    private int editItemIndex = -1;
    private String editItemText = "";
    private String editItemId = "";
    private String noteId = "";
    private String noteTitle = "To-Do List";
    private int appWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_quick_add_task);

        Window win = getWindow();
        if (win != null) {
            win.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        }

        noteId = getIntent().getStringExtra("note_id");
        noteTitle = getIntent().getStringExtra("note_title");
        appWidgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        isEditMode = MODE_EDIT.equals(getIntent().getStringExtra(EXTRA_MODE));
        editItemIndex = getIntent().getIntExtra("item_index", -1);
        editItemText = getIntent().getStringExtra("item_text");
        if (editItemText == null) editItemText = "";
        editItemId = getIntent().getStringExtra("item_id");
        if (editItemId == null) editItemId = "";

        SharedPreferences prefs = getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);

        if (noteId == null || noteId.isEmpty()) {
            String allJson = prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]");
            try {
                JSONArray arr = new JSONArray(allJson);
                if (arr.length() > 0) {
                    JSONObject first = arr.getJSONObject(0);
                    noteId = first.optString("id", "");
                    noteTitle = first.optString("title", "To-Do List");
                }
            } catch (Exception ignored) {}

            if (noteId == null || noteId.isEmpty()) {
                noteId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
                noteTitle = prefs.getString(TodoWidget.KEY_NOTE_TITLE, "To-Do List");
            }
        }

        boolean isDark = TodoWidget.isDarkTheme(this);
        MainActivity.applySystemBarAppearance(this, isDark);

        View backdrop = findViewById(R.id.quick_add_backdrop);
        View sheet = findViewById(R.id.quick_add_sheet);
        TextView titleView = findViewById(R.id.quick_add_title);
        final EditText taskInput = findViewById(R.id.edit_quick_task);
        Button btnAdd = findViewById(R.id.btn_quick_add);
        Button btnCancel = findViewById(R.id.btn_quick_cancel);
        ImageButton btnClose = findViewById(R.id.btn_quick_close);

        // Apply Kyoto Light / Dark colors seamlessly
        if (sheet != null) {
            sheet.setBackgroundResource(isDark ? R.drawable.widget_sheet_bg_dark : R.drawable.widget_sheet_bg);
        }
        if (titleView != null) {
            titleView.setTextColor(Color.parseColor(isDark ? "#E8EEF3" : "#1C2B36"));
            if (isEditMode) {
                titleView.setText("Edit task");
            } else if (noteTitle != null && !noteTitle.isEmpty()) {
                titleView.setText("Add to " + noteTitle);
            }
        }
        if (taskInput != null) {
            taskInput.setBackgroundResource(isDark ? R.drawable.widget_input_bg_dark : R.drawable.widget_input_bg);
            taskInput.setTextColor(Color.parseColor(isDark ? "#E8EEF3" : "#1C2B36"));
            taskInput.setHintTextColor(Color.parseColor(isDark ? "#627788" : "#8AA0B4"));
            // Allow smooth word wrapping while keeping IME ActionDone button functional
            taskInput.setHorizontallyScrolling(false);
            taskInput.setMaxLines(5);
            if (isEditMode) {
                taskInput.setHint("Task");
                taskInput.setText(editItemText);
                taskInput.setSelection(taskInput.getText().length());
            }
        }
        if (btnCancel != null) {
            btnCancel.setTextColor(Color.parseColor(isDark ? "#8AA0B4" : "#5A6E82"));
        }
        if (btnAdd != null) {
            btnAdd.setBackgroundResource(isDark ? R.drawable.widget_btn_action_bg_dark : R.drawable.widget_btn_action_bg);
        }

        View.OnClickListener closeListener = v -> finishWithoutAnimation();
        if (backdrop != null) backdrop.setOnClickListener(closeListener);
        if (btnCancel != null) btnCancel.setOnClickListener(closeListener);
        if (btnClose != null) btnClose.setOnClickListener(closeListener);

        View.OnClickListener addListener = v -> {
            if (taskInput != null) {
                String text = taskInput.getText().toString().replaceAll("[\\r\\n]+", " ").trim();
                if (!text.isEmpty()) {
                    addTaskAndDismiss(text);
                }
            }
        };

        if (btnAdd != null) btnAdd.setOnClickListener(addListener);

        if (taskInput != null) {
            taskInput.setOnEditorActionListener((v, actionId, event) -> {
                if (actionId == EditorInfo.IME_ACTION_DONE ||
                    (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    String text = taskInput.getText().toString().replaceAll("[\\r\\n]+", " ").trim();
                    if (!text.isEmpty()) {
                        addTaskAndDismiss(text);
                        return true;
                    }
                }
                return false;
            });

            taskInput.requestFocus();
            taskInput.postDelayed(() -> {
                InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.showSoftInput(taskInput, InputMethodManager.SHOW_IMPLICIT);
                }
            }, 80);
        }
    }

    private void addTaskAndDismiss(String text) {
        try {
            String resolvedNoteId;
            if (isEditMode) {
                if (text.equals(editItemText.trim())) {
                    finishWithoutAnimation();
                    return;
                }
                resolvedNoteId = WidgetTaskOps.applyLocalAndRecord(this, noteId, "edit", editItemIndex, editItemId, editItemText, text);
            } else {
                // New tasks are inserted at the top of the checklist
                resolvedNoteId = WidgetTaskOps.applyLocalAndRecord(this, noteId, "add", -1, null, null, text);
            }

            // Immediately sync this change to the cloud in background via TodoWidget receiver
            if (resolvedNoteId != null && !resolvedNoteId.isEmpty()) {
                Intent syncIntent = new Intent(this, TodoWidget.class);
                syncIntent.setAction(TodoWidget.ACTION_SYNC_CLOUD);
                syncIntent.putExtra("note_id", resolvedNoteId);
                sendBroadcast(syncIntent);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        finishWithoutAnimation();
    }

    private void finishWithoutAnimation() {
        finish();
        overridePendingTransition(0, 0);
    }
}
