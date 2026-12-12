package app.ayame.tracker;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Home-screen widget: the shows and books in progress, with a +1 button each.
 *
 * The library lives in the WebView's storage, which a widget can't reach, so
 * the app hands the widget a short list (HomeWidgetPlugin.update) and the
 * widget keeps its +1 taps in a queue that the app applies, with history,
 * the next time it opens (HomeWidgetPlugin.takePending).
 */
public class AyameWidget extends AppWidgetProvider {
    static final String PREFS = "ayame_widget";
    static final String KEY_ENTRIES = "entries"; // JSON array of { id, title, current, total, released, unit }
    static final String KEY_PENDING = "pending"; // JSON object id -> +n not yet in the library
    static final String ACTION_STEP = "app.ayame.tracker.WIDGET_STEP";
    static final int ROWS = 4;

    private static final int[] ROW_IDS = { R.id.widget_row_0, R.id.widget_row_1, R.id.widget_row_2, R.id.widget_row_3 };
    private static final int[] TITLE_IDS = { R.id.widget_title_0, R.id.widget_title_1, R.id.widget_title_2, R.id.widget_title_3 };
    private static final int[] COUNT_IDS = { R.id.widget_count_0, R.id.widget_count_1, R.id.widget_count_2, R.id.widget_count_3 };
    private static final int[] STEP_IDS = { R.id.widget_step_0, R.id.widget_step_1, R.id.widget_step_2, R.id.widget_step_3 };
    private static final int[] PROGRESS_IDS = { R.id.widget_progress_0, R.id.widget_progress_1, R.id.widget_progress_2, R.id.widget_progress_3 };

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] widgetIds) {
        render(context, manager, widgetIds);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int widgetId, Bundle options) {
        render(context, manager, new int[] { widgetId }); // resized
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (!ACTION_STEP.equals(intent.getAction()) || intent.getData() == null) return;
        String id = intent.getData().getLastPathSegment();
        if (id != null && step(context, id)) refreshAll(context);
    }

    /** One more episode/chapter for entry `id`, unless it's already at its total. */
    static synchronized boolean step(Context context, String id) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray entries = new JSONArray(prefs.getString(KEY_ENTRIES, "[]"));
            for (int i = 0; i < entries.length(); i++) {
                JSONObject e = entries.getJSONObject(i);
                if (!id.equals(e.optString("id"))) continue;
                int current = e.optInt("current", 0);
                int total = e.optInt("total", 0);
                if (total > 0 && current >= total) return false;
                e.put("current", current + 1);
                if (e.optInt("released", 0) > 0 && current + 1 > e.optInt("released")) e.put("released", current + 1);
                JSONObject pending = new JSONObject(prefs.getString(KEY_PENDING, "{}"));
                pending.put(id, pending.optInt(id, 0) + 1);
                prefs.edit().putString(KEY_ENTRIES, entries.toString()).putString(KEY_PENDING, pending.toString()).apply();
                return true;
            }
        } catch (JSONException ignored) {
            // a bad list is replaced the next time the app opens
        }
        return false;
    }

    static void refreshAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, AyameWidget.class));
        if (ids.length > 0) render(context, manager, ids);
    }

    private static void render(Context context, AppWidgetManager manager, int[] widgetIds) {
        JSONArray entries;
        try {
            entries = new JSONArray(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_ENTRIES, "[]"));
        } catch (JSONException e) {
            entries = new JSONArray();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android 12+ picks the largest of these that fits the widget:
            // as many entries as have room for their title, count and
            // progress line (about 52dp each under a 52dp header).
            Map<SizeF, RemoteViews> bySize = new HashMap<>();
            for (int rows = 1; rows <= ROWS; rows++) {
                bySize.put(new SizeF(180f, 52f + 52f * rows), build(context, entries, rows));
            }
            RemoteViews views = new RemoteViews(bySize);
            manager.updateAppWidget(widgetIds, views);
        } else {
            // Older Android: one layout per widget, from its height in portrait.
            for (int id : widgetIds) {
                int height = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
                int rows = height > 0 ? Math.max(1, Math.min(ROWS, (height - 52) / 52)) : ROWS;
                manager.updateAppWidget(id, build(context, entries, rows));
            }
        }
    }

    private static RemoteViews build(Context context, JSONArray entries, int rows) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ayame_widget);
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        PendingIntent open = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        views.setOnClickPendingIntent(android.R.id.background, open);
        views.setViewVisibility(R.id.widget_empty, entries.length() == 0 ? View.VISIBLE : View.GONE);

        for (int i = 0; i < ROWS; i++) {
            JSONObject e = i < rows ? entries.optJSONObject(i) : null;
            if (e == null) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
            views.setTextViewText(TITLE_IDS[i], e.optString("title"));
            views.setTextViewText(COUNT_IDS[i], countText(e));
            views.setOnClickPendingIntent(ROW_IDS[i], open);

            int current = e.optInt("current", 0);
            int total = e.optInt("total", 0);
            int of = total > 0 ? total : e.optInt("released", 0);
            if (of > 0) {
                views.setViewVisibility(PROGRESS_IDS[i], View.VISIBLE);
                views.setProgressBar(PROGRESS_IDS[i], of, Math.min(current, of), false);
            } else {
                views.setViewVisibility(PROGRESS_IDS[i], View.GONE);
            }

            boolean done = total > 0 && current >= total;
            views.setViewVisibility(STEP_IDS[i], done ? View.INVISIBLE : View.VISIBLE);
            Intent step = new Intent(context, AyameWidget.class)
                .setAction(ACTION_STEP)
                .setData(Uri.parse("ayame-widget://step/" + Uri.encode(e.optString("id"))));
            views.setOnClickPendingIntent(STEP_IDS[i], PendingIntent.getBroadcast(
                context, i + 1, step, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        return views;
    }

    /** "7 / 12 ep", "58 / 120+ ch" or "58 ch". */
    private static String countText(JSONObject e) {
        int current = e.optInt("current", 0);
        int total = e.optInt("total", 0);
        int released = e.optInt("released", 0);
        String unit = e.optString("unit", "");
        String text = String.valueOf(current);
        if (total > 0) text += " / " + total;
        else if (released > 0) text += " / " + released + "+";
        return unit.isEmpty() ? text : text + " " + unit;
    }
}
