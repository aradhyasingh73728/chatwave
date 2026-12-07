package com.chatwave.app;

import android.app.Activity;
import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Rational;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "PipMode")
public class PipPlugin extends Plugin {

    private static volatile boolean callActive = false;
    private static volatile boolean videoCallActive = false;
    private static volatile PipPlugin activeInstance = null;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    public static boolean isCallActive() {
        return callActive;
    }

    public static boolean tryEnterPipMode(Activity activity) {
        if (activity == null || !callActive || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return false;
        }
        try {
            PackageManager pm = activity.getPackageManager();
            if (pm == null || !pm.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                return false;
            }
            Rational ratio = videoCallActive ? new Rational(9, 16) : new Rational(16, 9);
            PictureInPictureParams params = new PictureInPictureParams.Builder()
                .setAspectRatio(ratio)
                .build();
            return activity.enterPictureInPictureMode(params);
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void notifyPipStateChanged(boolean inPip) {
        PipPlugin instance = activeInstance;
        if (instance == null) return;
        JSObject data = new JSObject();
        data.put("inPip", inPip);
        instance.notifyListeners("pipModeChanged", data, true);
    }

    @PluginMethod
    public void setCallActive(PluginCall call) {
        callActive = Boolean.TRUE.equals(call.getBoolean("active", false));
        videoCallActive = Boolean.TRUE.equals(call.getBoolean("isVideo", false));
        JSObject result = new JSObject();
        result.put("active", callActive);
        call.resolve(result);
    }

    @PluginMethod
    public void enterPip(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("Activity unavailable");
            return;
        }
        activity.runOnUiThread(() -> {
            boolean entered = tryEnterPipMode(activity);
            JSObject result = new JSObject();
            result.put("entered", entered);
            call.resolve(result);
        });
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        boolean supported = false;
        Activity activity = getActivity();
        if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            PackageManager pm = activity.getPackageManager();
            supported = pm != null && pm.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        }
        JSObject result = new JSObject();
        result.put("supported", supported);
        call.resolve(result);
    }
}
