package com.buspuzzle.deluxe3d;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.ActivityResult;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Google Play tam ekran (immediate) güncellemesi. Play indirir, kurar ve oyunu yeniden açar.
 * Yarım kalmış güncellemeyi sürdürür; eski sürümün arka planda indirdiği güncelleme varsa onu kurar.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private AppUpdateManager manager;
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        manager = AppUpdateManagerFactory.create(getContext());
        launcher = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = pending;
            pending = null;
            if (call == null) return;
            int code = result.getResultCode();
            if (code == Activity.RESULT_OK) status(call, "ok");
            else if (code == Activity.RESULT_CANCELED) status(call, "cancel");
            else if (code == ActivityResult.RESULT_IN_APP_UPDATE_FAILED) call.reject("Play güncellemesi başarısız", "FAILED");
            else call.reject("Beklenmeyen sonuç " + code, "RESULT_" + code);
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        appState(false);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        appState(true);
    }

    private void appState(boolean active) {
        JSObject r = new JSObject();
        r.put("active", active);
        notifyListeners("appState", r);
    }

    private void status(PluginCall call, String s) {
        JSObject r = new JSObject();
        r.put("status", s);
        call.resolve(r);
    }

    private static String text(Exception e) {
        return e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
    }

    /** Çalışan sürüm: Play'e bağlı değildir, her kurulumda çalışır. */
    @PluginMethod
    public void version(PluginCall call) {
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            JSObject r = new JSObject();
            r.put("code", p.versionCode);
            r.put("name", p.versionName);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(text(e));
        }
    }

    @PluginMethod
    public void info(PluginCall call) {
        manager.getAppUpdateInfo().addOnSuccessListener(i -> {
            JSObject r = new JSObject();
            r.put("availability", i.updateAvailability());
            r.put("installStatus", i.installStatus());
            r.put("availableCode", i.availableVersionCode());
            r.put("immediate", i.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE));
            call.resolve(r);
        }).addOnFailureListener(e -> call.reject(text(e), "INFO"));
    }

    /** Bilgi her seferinde Play'den taze alınır; aynı AppUpdateInfo ikinci kez kullanılamaz. */
    @PluginMethod
    public void start(PluginCall call) {
        manager.getAppUpdateInfo().addOnSuccessListener(i -> begin(call, i)).addOnFailureListener(e -> call.reject(text(e), "INFO"));
    }

    private void begin(PluginCall call, AppUpdateInfo i) {
        if (i.installStatus() == InstallStatus.DOWNLOADED) {
            manager.completeUpdate().addOnSuccessListener(v -> status(call, "ok")).addOnFailureListener(e -> call.reject(text(e), "COMPLETE"));
            return;
        }
        int a = i.updateAvailability();
        if (a != UpdateAvailability.UPDATE_AVAILABLE && a != UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) {
            status(call, "none");
            return;
        }
        if (!i.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
            call.reject("Play tam ekran güncellemeye izin vermiyor", "NOT_ALLOWED");
            return;
        }
        if (pending != null) {
            call.reject("Güncelleme zaten açık", "BUSY");
            return;
        }
        pending = call;
        try {
            boolean ok = manager.startUpdateFlowForResult(i, launcher, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build());
            if (!ok) {
                pending = null;
                call.reject("Güncelleme ekranı açılamadı", "START");
            }
        } catch (Exception e) {
            pending = null;
            call.reject(text(e), "START");
        }
    }

    @PluginMethod
    public void openStore(PluginCall call) {
        String id = getContext().getPackageName();
        try {
            Intent m = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id));
            m.setPackage("com.android.vending");
            getActivity().startActivity(m);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            try {
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + id)));
                call.resolve();
            } catch (Exception e2) {
                call.reject(text(e2));
            }
        }
    }
}
