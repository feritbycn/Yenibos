package com.buspuzzle.deluxe3d;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;

/** Google hesabı seçme penceresi. Yalnızca Firebase girişinde kullanılan kimlik belgesini (idToken) döndürür. */
@CapacitorPlugin(name = "GoogleLogin")
public class GoogleLoginPlugin extends Plugin {

    private GoogleSignInClient client(String clientId) {
        GoogleSignInOptions.Builder b = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).requestEmail();
        if (clientId != null) b.requestIdToken(clientId);
        return GoogleSignIn.getClient(getActivity(), b.build());
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = call.getString("clientId");
        if (clientId == null || clientId.isEmpty()) { call.reject("clientId yok", "10"); return; }
        GoogleSignInClient c = client(clientId);
        // Önceki seçimi temizle: oyuncu her seferinde hesabını seçebilsin.
        c.signOut().addOnCompleteListener(t -> startActivityForResult(call, c.getSignInIntent(), "onResult"));
    }

    @ActivityCallback
    private void onResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        try {
            GoogleSignInAccount a = GoogleSignIn.getSignedInAccountFromIntent(data).getResult(ApiException.class);
            if (a == null || a.getIdToken() == null) { call.reject("idToken yok", "10"); return; }
            JSObject r = new JSObject();
            r.put("idToken", a.getIdToken());
            call.resolve(r);
        } catch (ApiException e) {
            call.reject("Google girişi: " + e.getStatusCode(), String.valueOf(e.getStatusCode()));
        }
    }

    @PluginMethod
    public void signOut(PluginCall call) {
        client(null).signOut().addOnCompleteListener(t -> call.resolve());
    }
}
