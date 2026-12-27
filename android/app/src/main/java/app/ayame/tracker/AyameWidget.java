package app.ayame.tracker;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.HashMap;
import java.util.Map;

/**
 * Home-screen widget: the shows and books in progress, with a +1 button each.
 * Wide, it lists them with a small cover each; at 2×2 it shows a grid of
 * covers with a ring for how far along each is.
 *
 * The library lives in the WebView's storage, which a widget can't reach, so
 * the app hands the widget a short list (HomeWidgetPlugin.update) and the
 * widget keeps its +1 taps in a queue that the app applies, with history,
 * the next time it opens (HomeWidgetPlugin.takePending).
 */
public class AyameWidget extends AppWidgetProvider {
    static final String PREFS = "ayame_widget";
    static final String KEY_ENTRIES = "entries"; // JSON array of { id, title, current, total, released, unit, cover }
    static final String KEY_PENDING = "pending"; // JSON object id -> +n not yet in the library
    static final String ACTION_STEP = "app.ayame.tracker.WIDGET_STEP";
    static final int ROWS = 4;

    private static final int[] ROW_IDS = { R.id.widget_row_0, R.id.widget_row_1, R.id.widget_row_2, R.id.widget_row_3 };
    private static final int[] TITLE_IDS = { R.id.widget_title_0, R.id.widget_title_1, R.id.widget_title_2, R.id.widget_title_3 };
    private static final int[] COUNT_IDS = { R.id.widget_count_0, R.id.widget_count_1, R.id.widget_count_2, R.id.widget_count_3 };
    private static final int[] STEP_IDS = { R.id.widget_step_0, R.id.widget_step_1, R.id.widget_step_2, R.id.widget_step_3 };
    private static final int[] PROGRESS_IDS = { R.id.widget_progress_0, R.id.widget_progress_1, R.id.widget_progress_2, R.id.widget_progress_3 };
    private static final int[] COVER_IDS = { R.id.widget_cover_0, R.id.widget_cover_1, R.id.widget_cover_2, R.id.widget_cover_3 };
    private static final int[] LETTER_IDS = { R.id.widget_letter_0, R.id.widget_letter_1, R.id.widget_letter_2, R.id.widget_letter_3 };

    private static final int[] CELL_IDS = { R.id.widget_cell_0, R.id.widget_cell_1, R.id.widget_cell_2, R.id.widget_cell_3 };
    private static final int[] CELL_COVER_IDS = { R.id.widget_cell_cover_0, R.id.widget_cell_cover_1, R.id.widget_cell_cover_2, R.id.widget_cell_cover_3 };
    private static final int[] CELL_LETTER_IDS = { R.id.widget_cell_letter_0, R.id.widget_cell_letter_1, R.id.widget_cell_letter_2, R.id.widget_cell_letter_3 };
    private static final int[] CELL_RING_IDS = { R.id.widget_cell_ring_0, R.id.widget_cell_ring_1, R.id.widget_cell_ring_2, R.id.widget_cell_ring_3 };
    private static final int[] CELL_STEP_IDS = { R.id.widget_cell_step_0, R.id.widget_cell_step_1, R.id.widget_cell_step_2, R.id.widget_cell_step_3 };

    // Below this width (dp) the widget is a grid of covers rather than a list
    private static final float LIST_MIN_WIDTH = 200f;
    private static final float ROW_HEIGHT = 54f;
    private static final float PADDING = 18f;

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
        // Loaded once and shared by every layout below, so each is sent once
        Bitmap[] covers = loadCovers(context, entries);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Android 12+ picks the largest of these that fits the widget:
            // the grid when it's narrow, else a list of as many entries as
            // have room for their cover, title, count and progress line.
            Map<SizeF, RemoteViews> bySize = new HashMap<>();
            bySize.put(new SizeF(100f, 100f), buildGrid(context, entries, covers));
            for (int rows = 1; rows <= ROWS; rows++) {
                bySize.put(new SizeF(LIST_MIN_WIDTH, PADDING + ROW_HEIGHT * rows), buildList(context, entries, covers, rows));
            }
            manager.updateAppWidget(widgetIds, new RemoteViews(bySize));
        } else {
            // Older Android: one layout per widget, from its size in portrait.
            for (int id : widgetIds) {
                Bundle options = manager.getAppWidgetOptions(id);
                int width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
                int height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
                if (width > 0 && width < LIST_MIN_WIDTH) {
                    manager.updateAppWidget(id, buildGrid(context, entries, covers));
                } else {
                    int rows = height > 0 ? Math.max(1, Math.min(ROWS, (int) ((height - PADDING) / ROW_HEIGHT))) : ROWS;
                    manager.updateAppWidget(id, buildList(context, entries, covers, rows));
                }
            }
        }
    }

    /** Where the app keeps the widget's cover thumbnails (HomeWidgetPlugin.update). */
    static File coverDir(Context context) {
        return new File(context.getFilesDir(), "widget_covers");
    }

    static File coverFile(Context context, String id) {
        return new File(coverDir(context), id.replaceAll("[^A-Za-z0-9_-]", "_") + ".jpg");
    }

    private static Bitmap[] loadCovers(Context context, JSONArray entries) {
        Bitmap[] covers = new Bitmap[ROWS];
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inPreferredConfig = Bitmap.Config.RGB_565; // covers have no transparency
        for (int i = 0; i < ROWS && i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e == null) continue;
            File file = coverFile(context, e.optString("id"));
            if (file.isFile()) covers[i] = BitmapFactory.decodeFile(file.getPath(), opts);
        }
        return covers;
    }

    private static PendingIntent openApp(Context context) {
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        return PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent stepIntent(Context context, int index, JSONObject e) {
        Intent step = new Intent(context, AyameWidget.class)
            .setAction(ACTION_STEP)
            .setData(Uri.parse("ayame-widget://step/" + Uri.encode(e.optString("id"))));
        return PendingIntent.getBroadcast(context, index + 1, step, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** The cover, or the title's first letter while there's none. */
    private static void showCover(RemoteViews views, int coverId, int letterId, Bitmap cover, JSONObject e) {
        if (cover != null) {
            views.setImageViewBitmap(coverId, cover);
            views.setViewVisibility(coverId, View.VISIBLE);
            views.setViewVisibility(letterId, View.GONE);
        } else {
            String title = e.optString("title").trim();
            views.setTextViewText(letterId, title.isEmpty() ? "" : title.substring(0, title.offsetByCodePoints(0, 1)).toUpperCase());
            views.setViewVisibility(coverId, View.GONE);
            views.setViewVisibility(letterId, View.VISIBLE);
        }
    }

    /** What the progress is measured against: the total, or the count out so far. */
    private static int outOf(JSONObject e) {
        int total = e.optInt("total", 0);
        return total > 0 ? total : e.optInt("released", 0);
    }

    private static boolean finished(JSONObject e) {
        int total = e.optInt("total", 0);
        return total > 0 && e.optInt("current", 0) >= total;
    }

    private static RemoteViews buildList(Context context, JSONArray entries, Bitmap[] covers, int rows) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ayame_widget);
        PendingIntent open = openApp(context);
        views.setOnClickPendingIntent(android.R.id.background, open);
        views.setViewVisibility(R.id.widget_empty, entries.length() == 0 ? View.VISIBLE : View.GONE);

        for (int i = 0; i < ROWS; i++) {
            JSONObject e = i < rows ? entries.optJSONObject(i) : null;
            if (e == null) {
                views.setViewVisibility(ROW_IDS[i], View.GONE);
                continue;
            }
            views.setViewVisibility(ROW_IDS[i], View.VISIBLE);
            showCover(views, COVER_IDS[i], LETTER_IDS[i], covers[i], e);
            views.setTextViewText(TITLE_IDS[i], e.optString("title"));
            views.setTextViewText(COUNT_IDS[i], countText(e));
            views.setOnClickPendingIntent(ROW_IDS[i], open);

            int of = outOf(e);
            if (of > 0) {
                views.setViewVisibility(PROGRESS_IDS[i], View.VISIBLE);
                views.setProgressBar(PROGRESS_IDS[i], of, Math.min(e.optInt("current", 0), of), false);
            } else {
                views.setViewVisibility(PROGRESS_IDS[i], View.GONE);
            }

            views.setViewVisibility(STEP_IDS[i], finished(e) ? View.INVISIBLE : View.VISIBLE);
            views.setOnClickPendingIntent(STEP_IDS[i], stepIntent(context, i, e));
        }
        return views;
    }

    private static RemoteViews buildGrid(Context context, JSONArray entries, Bitmap[] covers) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.ayame_widget_grid);
        PendingIntent open = openApp(context);
        int count = Math.min(ROWS, entries.length());
        views.setOnClickPendingIntent(android.R.id.background, open);
        views.setViewVisibility(R.id.widget_empty, count == 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_grid_row_0, count > 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_grid_row_1, count > 2 ? View.VISIBLE : View.GONE);

        for (int i = 0; i < ROWS; i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e == null) {
                // Keep the grid's shape on a row that has one cover
                views.setViewVisibility(CELL_IDS[i], (i == 1 && count >= 1) || (i == 3 && count == 3) ? View.INVISIBLE : View.GONE);
                continue;
            }
            views.setViewVisibility(CELL_IDS[i], View.VISIBLE);
            views.setContentDescription(CELL_IDS[i], e.optString("title") + ", " + countText(e));
            showCover(views, CELL_COVER_IDS[i], CELL_LETTER_IDS[i], covers[i], e);
            views.setOnClickPendingIntent(CELL_IDS[i], open);

            int of = outOf(e);
            if (of > 0) {
                views.setViewVisibility(CELL_RING_IDS[i], View.VISIBLE);
                views.setProgressBar(CELL_RING_IDS[i], of, Math.min(e.optInt("current", 0), of), false);
            } else {
                views.setViewVisibility(CELL_RING_IDS[i], View.GONE);
            }

            views.setViewVisibility(CELL_STEP_IDS[i], finished(e) ? View.INVISIBLE : View.VISIBLE);
            views.setOnClickPendingIntent(CELL_STEP_IDS[i], stepIntent(context, i, e));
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
