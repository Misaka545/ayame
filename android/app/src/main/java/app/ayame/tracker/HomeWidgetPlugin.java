package app.ayame.tracker;

import android.content.Context;
import android.content.SharedPreferences;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;
import org.json.JSONObject;

/** The app's side of the home-screen widget (AyameWidget). */
@CapacitorPlugin(name = "HomeWidget")
public class HomeWidgetPlugin extends Plugin {
    /** Show these entries (in order, at most AyameWidget.ROWS are used). */
    @PluginMethod
    public void update(PluginCall call) {
        JSArray entries = call.getArray("entries", new JSArray());
        Context context = getContext();
        synchronized (AyameWidget.class) {
            context.getSharedPreferences(AyameWidget.PREFS, Context.MODE_PRIVATE)
                .edit().putString(AyameWidget.KEY_ENTRIES, entries.toString()).apply();
        }
        AyameWidget.refreshAll(context);
        call.resolve();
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
