package com.ahmedfarook.notesapp;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

public class TodoWidgetConfigureActivity extends Activity {

    public static final String PREF_PREFIX_KEY = "widget_note_id_";
    public static final String PREF_TITLE_PREFIX_KEY = "widget_note_title_";

    private int mAppWidgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private boolean showingAppearance = false;

    private final List<Button> colorButtons = new ArrayList<>();

    private static final String[][] COLOR_OPTIONS = new String[][] {
        {WidgetAppearance.INDIGO, "Indigo"},
        {WidgetAppearance.PARCHMENT, "Parchment"}
    };

    private static class ChecklistOption {
        String id;
        String title;
        int taskCount;

        ChecklistOption(String id, String title, int taskCount) {
            this.id = id;
            this.title = title;
            this.taskCount = taskCount;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        setResult(RESULT_CANCELED);
        setContentView(R.layout.activity_widget_configure);

        boolean isDark = TodoWidget.isDarkTheme(this);
        MainActivity.applySystemBarAppearance(this, isDark);

        Intent intent = getIntent();
        Bundle extras = intent.getExtras();
        if (extras != null) {
            mAppWidgetId = extras.getInt(
                    AppWidgetManager.EXTRA_APPWIDGET_ID,
                    AppWidgetManager.INVALID_APPWIDGET_ID
            );
        }

        if (mAppWidgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish();
            return;
        }

        View root = findViewById(R.id.config_root);
        TextView heading = findViewById(R.id.config_heading);
        TextView sub = findViewById(R.id.config_sub);
        View divider = findViewById(R.id.config_divider);
        TextView emptyText = findViewById(R.id.config_empty_text);
        ListView listView = findViewById(R.id.config_checklist_list);
        View emptyState = findViewById(R.id.config_empty_state);
        ScrollView appearancePanel = findViewById(R.id.config_appearance_panel);
        Button btnToggleAppearance = findViewById(R.id.btn_toggle_appearance);
        Button btnOpenTexo = findViewById(R.id.btn_open_texo);
        Button btnCancel = findViewById(R.id.btn_cancel_config);

        if (isDark) {
            if (root != null) root.setBackgroundColor(Color.parseColor("#131B24"));
            if (heading != null) heading.setTextColor(Color.parseColor("#E8EEF3"));
            if (sub != null) sub.setTextColor(Color.parseColor("#8AA0B4"));
            if (divider != null) divider.setBackgroundColor(Color.parseColor("#223344"));
            if (emptyText != null) emptyText.setTextColor(Color.parseColor("#8AA0B4"));
            if (btnOpenTexo != null) btnOpenTexo.setBackgroundResource(R.drawable.widget_btn_action_bg_dark);
            if (btnToggleAppearance != null) btnToggleAppearance.setBackgroundResource(R.drawable.widget_btn_action_bg_dark);
            if (btnCancel != null) {
                btnCancel.setTextColor(Color.parseColor("#CBD8E3"));
                btnCancel.setBackgroundTintList(ColorStateList.valueOf(Color.parseColor("#1C2733")));
            }
            if (listView != null) {
                listView.setDivider(new ColorDrawable(Color.parseColor("#223344")));
                listView.setDividerHeight(1);
            }
        }

        SharedPreferences prefs = getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
        String allJson = prefs.getString(TodoWidget.KEY_ALL_CHECKLISTS_JSON, "[]");

        List<ChecklistOption> options = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(allJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("id", "");
                String title = obj.optString("title", "To-Do List");
                JSONArray items = obj.optJSONArray("items");
                int count = items != null ? items.length() : 0;
                if (!id.isEmpty()) {
                    options.add(new ChecklistOption(id, title, count));
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        if (options.isEmpty()) {
            String defaultId = prefs.getString(TodoWidget.KEY_NOTE_ID, "");
            String defaultTitle = prefs.getString(TodoWidget.KEY_NOTE_TITLE, "To-Do List");
            if (!defaultId.isEmpty()) {
                options.add(new ChecklistOption(defaultId, defaultTitle, 0));
            }
        }

        Runnable syncListVisibility = () -> {
            if (showingAppearance) {
                if (appearancePanel != null) appearancePanel.setVisibility(View.VISIBLE);
                listView.setVisibility(View.GONE);
                emptyState.setVisibility(View.GONE);
                btnToggleAppearance.setText("Pick Checklist");
                if (heading != null) heading.setText("Widget Appearance");
            } else {
                if (appearancePanel != null) appearancePanel.setVisibility(View.GONE);
                btnToggleAppearance.setText("Appearance");
                if (heading != null) heading.setText("Select a Checklist");
                if (options.isEmpty()) {
                    emptyState.setVisibility(View.VISIBLE);
                    listView.setVisibility(View.GONE);
                } else {
                    emptyState.setVisibility(View.GONE);
                    listView.setVisibility(View.VISIBLE);
                }
            }
        };

        setupAppearanceControls(isDark);
        syncListVisibility.run();

        btnToggleAppearance.setOnClickListener(v -> {
            showingAppearance = !showingAppearance;
            syncListVisibility.run();
        });

        btnCancel.setOnClickListener(v -> finish());
        btnOpenTexo.setOnClickListener(v -> {
            Intent launch = new Intent(this, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launch);
            finish();
        });

        if (!options.isEmpty()) {
            ChecklistAdapter adapter = new ChecklistAdapter(this, options, isDark);
            listView.setAdapter(adapter);

            listView.setOnItemClickListener((parent, view, position, id) -> {
                ChecklistOption chosen = options.get(position);

                SharedPreferences.Editor editor = prefs.edit();
                editor.putString(PREF_PREFIX_KEY + mAppWidgetId, chosen.id);
                editor.putString(PREF_TITLE_PREFIX_KEY + mAppWidgetId, chosen.title);
                editor.apply();

                AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(this);
                TodoWidget.updateAppWidget(this, appWidgetManager, mAppWidgetId);

                Intent resultValue = new Intent();
                resultValue.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, mAppWidgetId);
                setResult(RESULT_OK, resultValue);
                finish();
            });
        }
    }

    private void saveAppearance(String color, int opacity) {
        WidgetAppearance.save(this, color, opacity);
        NotesWidgetPlugin.refreshAllWidgetsStatic(this);
    }

    private void setupAppearanceControls(boolean isDark) {
        TextView lblOpacity = findViewById(R.id.lbl_opacity);
        TextView txtOpacityVal = findViewById(R.id.txt_opacity_value);
        SeekBar seekOpacity = findViewById(R.id.seek_widget_opacity);
        TextView lblColor = findViewById(R.id.lbl_color);
        LinearLayout colorRow = findViewById(R.id.color_row);

        int titleColor = Color.parseColor(isDark ? "#E8EEF3" : "#1C2B36");
        lblOpacity.setTextColor(titleColor);
        lblColor.setTextColor(titleColor);
        txtOpacityVal.setTextColor(Color.parseColor(isDark ? "#8AA0B4" : "#5A6E82"));

        int opacity = WidgetAppearance.getOpacity(this);
        seekOpacity.setProgress(opacity);
        txtOpacityVal.setText(opacity + "%");
        seekOpacity.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) {
                txtOpacityVal.setText(progress + "%");
            }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {
                saveAppearance(null, seekBar.getProgress());
            }
        });

        for (String[] option : COLOR_OPTIONS) {
            Button btn = createChipButton(option[1], isDark);
            btn.setTag(option[0]);
            btn.setOnClickListener(v -> {
                saveAppearance(option[0], seekOpacity.getProgress());
                updateChipSelections(isDark);
            });
            colorButtons.add(btn);
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
            lp.setMargins(4, 0, 4, 0);
            colorRow.addView(btn, lp);
        }
        updateChipSelections(isDark);
    }

    private Button createChipButton(String label, boolean isDark) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextSize(11.5f);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(6, 12, 6, 12);
        btn.setMinHeight(0);
        btn.setMinimumHeight(0);
        return btn;
    }

    private void updateChipSelections(boolean isDark) {
        String selected = WidgetAppearance.getColor(this);
        for (Button btn : colorButtons) styleChip(btn, selected.equals(btn.getTag()), isDark);
    }

    private void styleChip(Button btn, boolean active, boolean isDark) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(16f);
        if (active) {
            bg.setColor(Color.parseColor(isDark ? "#345A7D" : "#213A50"));
            btn.setTextColor(Color.WHITE);
        } else {
            bg.setColor(Color.parseColor(isDark ? "#1C2733" : "#EFE7D8"));
            bg.setStroke(2, Color.parseColor(isDark ? "#2C4054" : "#DFD3C0"));
            btn.setTextColor(Color.parseColor(isDark ? "#CBD8E3" : "#1C2B36"));
        }
        btn.setBackground(bg);
    }

    private static class ChecklistAdapter extends BaseAdapter {
        private final Context context;
        private final List<ChecklistOption> items;
        private final boolean isDark;

        ChecklistAdapter(Context context, List<ChecklistOption> items, boolean isDark) {
            this.context = context;
            this.items = items;
            this.isDark = isDark;
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public Object getItem(int position) {
            return items.get(position);
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public View getView(int position, View convertView, ViewGroup parent) {
            if (convertView == null) {
                convertView = LayoutInflater.from(context).inflate(R.layout.item_configure_checklist, parent, false);
            }

            ChecklistOption item = items.get(position);
            TextView titleView = convertView.findViewById(R.id.item_checklist_title);
            TextView subtitleView = convertView.findViewById(R.id.item_checklist_subtitle);

            titleView.setText(item.title);
            subtitleView.setText(item.taskCount + (item.taskCount == 1 ? " task" : " tasks"));
            titleView.setTextColor(Color.parseColor(isDark ? "#E8EEF3" : "#1C2B36"));
            subtitleView.setTextColor(Color.parseColor(isDark ? "#8AA0B4" : "#6E7E8E"));

            return convertView;
        }
    }
}
