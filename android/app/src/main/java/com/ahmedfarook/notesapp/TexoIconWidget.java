package com.ahmedfarook.notesapp;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

/**
 * 1x1 app shortcut drawn without any background. Launchers fill transparent app icons with their own
 * black or white tile, so a widget is the only way to show the bare "t" on every home screen.
 */
public class TexoIconWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        boolean classic = WidgetAppearance.ICON_CLASSIC.equals(WidgetAppearance.getIconStyle(context));

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent open = PendingIntent.getActivity(context, 3, intent, flags);

        for (int appWidgetId : appWidgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_texo_icon);
            views.setViewVisibility(R.id.widget_icon_mark, classic ? View.GONE : View.VISIBLE);
            views.setViewVisibility(R.id.widget_icon_classic, classic ? View.VISIBLE : View.GONE);
            views.setOnClickPendingIntent(R.id.widget_icon_root, open);
            appWidgetManager.updateAppWidget(appWidgetId, views);
        }
    }
}
