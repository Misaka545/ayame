package app.ayame.tracker;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;

/** The app's side of the home-screen widget (AyameWidget). */
@CapacitorPlugin(name = "HomeWidget")
public class HomeWidgetPlugin extends Plugin {
    /**
     * Show these entries (in order, at most AyameWidget.ROWS are used).
     * `covers` holds new cover thumbnails by entry id, as base64 JPEG, or ""
     * for an entry that no longer has one; covers of entries that left the
     * list are deleted.
     */
    @PluginMethod
    public void update(PluginCall call) {
        JSArray entries = call.getArray("entries", new JSArray());
        JSObject covers = call.getObject("covers", new JSObject());
        Context context = getContext();
        saveCovers(context, entries, covers);
        synchronized (AyameWidget.class) {
            context.getSharedPreferences(AyameWidget.PREFS, Context.MODE_PRIVATE)
                .edit().putString(AyameWidget.KEY_ENTRIES, entries.toString()).apply();
        }
        AyameWidget.refreshAll(context);
        call.resolve();
    }

    private static void saveCovers(Context context, JSArray entries, JSObject covers) {
        File dir = AyameWidget.coverDir(context);
        if (!dir.isDirectory() && !dir.mkdirs()) return;
        Set<String> keep = new HashSet<>();
        for (int i = 0; i < entries.length(); i++) {
            JSONObject e = entries.optJSONObject(i);
            if (e != null) keep.add(AyameWidget.coverFile(context, e.optString("id")).getName());
        }
        for (Iterator<String> ids = covers.keys(); ids.hasNext(); ) {
            String id = ids.next();
            File file = AyameWidget.coverFile(context, id);
            String data = covers.optString(id, "");
            if (data.isEmpty()) {
                file.delete();
                continue;
            }
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            } catch (IOException | IllegalArgumentException err) {
                file.delete();
            }
        }
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!keep.contains(f.getName())) f.delete();
        }
    }

    /** +1 taps made on the widget since the last call: { steps: { id: n } }, then cleared. */
    @PluginMethod
    public void takePending(PluginCall call) {
        JSObject out = new JSObject();
        synchronized (AyameWidget.class) {
            SharedPreferences prefs = getContext().getSharedPreferences(AyameWidget.PREFS, Context.MODE_PRIVATE);
            try {
                out.put("steps", new JSObject(prefs.getString(AyameWidget.KEY_PENDING, "{}")));
            } catch (JSONException e) {
                out.put("steps", new JSONObject());
            }
            prefs.edit().remove(AyameWidget.KEY_PENDING).apply();
        }
        call.resolve(out);
    }
}
