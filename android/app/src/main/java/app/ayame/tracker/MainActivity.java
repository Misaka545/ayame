package app.ayame.tracker;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // App's own plugins must be registered before the bridge starts.
        registerPlugin(GoogleAuthPlugin.class);
        registerPlugin(AppWindowPlugin.class);
        registerPlugin(LanDiscoveryPlugin.class);
        registerPlugin(HomeWidgetPlugin.class);
        registerPlugin(RemindersPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
