package app.ayame.tracker;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * New-episode reminders (src/lib/episodeReminders.js). Uses an alarm window
 * (WINDOW_MS) rather than an exact alarm, which would need a permission
 * Android grants only in its settings: a reminder may come a few minutes
 * late, which is fine for "episode 5 is out". The list is kept so the alarms can be
 * set again after the phone restarts.
 */
@CapacitorPlugin(
    name = "Reminders",
    permissions = { @Permission(alias = "display", strings = { Manifest.permission.POST_NOTIFICATIONS }) }
)
public class RemindersPlugin extends Plugin {
    static final String PREFS = "ayame_reminders";
    static final String KEY_LIST = "list"; // JSON array of { id, title, body, at (ms) }
    static final String CHANNEL = "episodes";
    static final String ACTION_SHOW = "app.ayame.tracker.SHOW_REMINDER";
    static final long WINDOW_MS = 15 * 60 * 1000;

    @PluginMethod
    public void checkPermission(PluginCall call) {
        call.resolve(permissionResult());
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("display") == PermissionState.GRANTED) {
            call.resolve(permissionResult());
            return;
        }
        requestPermissionForAlias("display", call, "permissionAnswered");
    }

    @PermissionCallback
    private void permissionAnswered(PluginCall call) {
        call.resolve(permissionResult());
    }

    private JSObject permissionResult() {
        boolean granted = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        JSObject out = new JSObject();
        out.put("display", granted ? "granted" : "denied");
        return out;
    }

    /** Replace every scheduled reminder with `reminders` ([{ id, title, body, at }]). */
    @PluginMethod
    public void schedule(PluginCall call) {
        JSArray list = call.getArray("reminders", new JSArray());
        Context context = getContext();
        cancelAll(context);
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LIST, list.toString()).apply();
        armAll(context);
        call.resolve();
    }

    static void cancelAll(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        for (JSONObject r : stored(context)) alarms.cancel(showIntent(context, r));
    }

    static void armAll(Context context) {
        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        long now = System.currentTimeMillis();
        for (JSONObject r : stored(context)) {
            long at = r.optLong("at", 0);
            if (at > now) alarms.setWindow(AlarmManager.RTC_WAKEUP, at, WINDOW_MS, showIntent(context, r));
        }
    }

    private static java.util.List<JSONObject> stored(Context context) {
        java.util.List<JSONObject> out = new java.util.ArrayList<>();
        try {
            JSONArray list = new JSONArray(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LIST, "[]"));
            for (int i = 0; i < list.length(); i++) {
                JSONObject r = list.optJSONObject(i);
                if (r != null) out.add(r);
            }
        } catch (JSONException ignored) {
            // nothing usable stored
        }
        return out;
    }

    private static PendingIntent showIntent(Context context, JSONObject r) {
        Intent intent = new Intent(context, Receiver.class)
            .setAction(ACTION_SHOW)
            .setData(Uri.parse("ayame-reminder://" + r.optInt("id")))
            .putExtra("id", r.optInt("id"))
            .putExtra("title", r.optString("title"))
            .putExtra("body", r.optString("body"));
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Posts a reminder when its alarm fires, and re-arms them after a restart. */
    public static class Receiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) {
                armAll(context);
                return;
            }
            if (!ACTION_SHOW.equals(intent.getAction())) return;
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                manager.createNotificationChannel(new NotificationChannel(CHANNEL, "New episodes", NotificationManager.IMPORTANCE_DEFAULT));
            }
            Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
            PendingIntent open = PendingIntent.getActivity(context, 0, launch, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return;
            manager.notify(intent.getIntExtra("id", 0), new NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.ic_stat_ayame)
                .setContentTitle(intent.getStringExtra("title"))
                .setContentText(intent.getStringExtra("body"))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build());
        }
    }
}
