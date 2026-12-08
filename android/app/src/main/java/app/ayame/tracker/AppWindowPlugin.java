package app.ayame.tracker;

import android.graphics.Color;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Colours the window behind the WebView. With an Android System WebView older
 * than 140, Capacitor keeps the page clear of the status and navigation bars,
 * so this colour shows there; it should match the app's theme, not the
 * phone's. SystemBars.setStyle resets it, so set it after that.
 */
@CapacitorPlugin(name = "AppWindow")
public class AppWindowPlugin extends Plugin {
    @PluginMethod
    public void setBackground(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (IllegalArgumentException e) {
            call.reject("Invalid colour.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(color);
            call.resolve();
        });
    }
}
