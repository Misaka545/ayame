package app.ayame.tracker;

import android.app.Activity;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import java.util.ArrayList;
import java.util.List;

/**
 * Google access tokens for the Drive cover archive, from Google Play services'
 * authorization API. Google matches this app to its OAuth client by package
 * name and signing certificate, so no client ID or secret lives in the app.
 * Tokens last about an hour; asking again without `interactive` renews one
 * silently once the user has agreed.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {
    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;

    @Override
    public void load() {
        // Registered while the activity is being created, as Android requires.
        consent = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                PluginCall call = waiting;
                waiting = null;
                if (call == null) return;
                if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                    call.reject("Google sign-in was cancelled.", "CANCELLED");
                    return;
                }
                try {
                    AuthorizationResult auth = Identity.getAuthorizationClient(getActivity())
                        .getAuthorizationResultFromIntent(result.getData());
                    resolve(call, auth);
                } catch (ApiException e) {
                    call.reject("Google sign-in failed.", "FAILED", e);
                }
            }
        );
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        List<Scope> scopes = new ArrayList<>();
        JSArray requested = call.getArray("scopes", new JSArray());
        for (int i = 0; i < requested.length(); i++) {
            String s = requested.optString(i, "");
            if (!s.isEmpty()) scopes.add(new Scope(s));
        }
        if (scopes.isEmpty()) {
            call.reject("No scopes requested.");
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener(auth -> {
                if (!auth.hasResolution()) {
                    resolve(call, auth);
                    return;
                }
                if (!interactive) {
                    call.reject("Sign in to Google again.", "NEEDS_SIGN_IN");
                    return;
                }
                if (waiting != null || auth.getPendingIntent() == null) {
                    call.reject("A Google sign-in is already open.", "BUSY");
                    return;
                }
                waiting = call;
                consent.launch(new IntentSenderRequest.Builder(auth.getPendingIntent().getIntentSender()).build());
            })
            .addOnFailureListener(e -> call.reject("Google sign-in failed: " + e.getMessage(), "FAILED", e));
    }

    private void resolve(PluginCall call, AuthorizationResult auth) {
        if (auth.getAccessToken() == null) {
            call.reject("Google didn't give access to Drive.", "FAILED");
            return;
        }
        JSObject out = new JSObject();
        out.put("accessToken", auth.getAccessToken());
        call.resolve(out);
    }
}
