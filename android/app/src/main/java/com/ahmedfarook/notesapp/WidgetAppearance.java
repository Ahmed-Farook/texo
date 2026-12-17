package com.ahmedfarook.notesapp;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;

/** Widget look: one of the two app colors, plus background opacity. Text color follows the color. */
public final class WidgetAppearance {

    public static final String INDIGO = "indigo";
    public static final String PARCHMENT = "parchment";

    private static final String KEY_WIDGET_BG_PRESET = "widget_bg_preset";
    private static final String KEY_WIDGET_OPACITY = "widget_opacity";

    private WidgetAppearance() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(TodoWidget.PREFS_NAME, Context.MODE_PRIVATE);
    }

    /** INDIGO or PARCHMENT. Follows the app theme until one is picked; maps colors from older versions. */
    public static String getColor(Context context) {
        switch (prefs(context).getString(KEY_WIDGET_BG_PRESET, "auto")) {
            case PARCHMENT:
            case "paper":
            case "white":
            case "sand":
                return PARCHMENT;
            case "auto":
                return TodoWidget.isDarkTheme(context) ? INDIGO : PARCHMENT;
            default:
                return INDIGO;
        }
    }

    public static int getOpacity(Context context) {
        return Math.max(0, Math.min(100, prefs(context).getInt(KEY_WIDGET_OPACITY, 100)));
    }

    /** @param color INDIGO or PARCHMENT, or null to leave it unchanged */
    public static void save(Context context, String color, int opacity) {
        SharedPreferences.Editor editor = prefs(context).edit()
                .putInt(KEY_WIDGET_OPACITY, Math.max(0, Math.min(100, opacity)));
        if (INDIGO.equals(color) || PARCHMENT.equals(color)) editor.putString(KEY_WIDGET_BG_PRESET, color);
        editor.apply();
    }

    /** True when text and icons should be light (indigo background). */
    public static boolean isLightForeground(Context context) {
        return INDIGO.equals(getColor(context));
    }

    public static int primaryTextColor(boolean lightForeground) {
        return Color.parseColor(lightForeground ? "#F2F6FA" : "#1C2B36");
    }

    public static int secondaryTextColor(boolean lightForeground) {
        return Color.parseColor(lightForeground ? "#B4C6D6" : "#5A6E82");
    }

    /** Keep in step with res/color/widget_task_done*.xml */
    public static int completedTextColor(boolean lightForeground) {
        return Color.parseColor(lightForeground ? "#8FA4B8" : "#8AA0B4");
    }

    public static int dividerColor(boolean lightForeground) {
        return lightForeground ? Color.argb(50, 255, 255, 255) : Color.argb(45, 33, 58, 80);
    }

    public static void applyBackground(Context context, RemoteViews views, int fillViewId) {
        int alpha = Math.round(getOpacity(context) * 2.55f);
        views.setViewVisibility(fillViewId, alpha <= 0 ? View.INVISIBLE : View.VISIBLE);
        views.setInt(fillViewId, "setColorFilter",
                Color.parseColor(isLightForeground(context) ? "#213A50" : "#FAF6EF"));
        views.setInt(fillViewId, "setImageAlpha", alpha);
    }
}
