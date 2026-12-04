package com.chatwave.app;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.List;

@CapacitorPlugin(name = "NativePushGuard")
public class NativePushGuardPlugin extends Plugin {

    @PluginMethod
    public void isFirebaseReady(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ready", checkFirebaseInitialized());
        call.resolve(result);
    }

    private boolean checkFirebaseInitialized() {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                return false;
            }
            int googleAppIdRes = ctx.getResources().getIdentifier(
                "google_app_id",
                "string",
                ctx.getPackageName()
            );
            if (googleAppIdRes == 0) {
                return false;
            }
            Class<?> firebaseAppClass = Class.forName("com.google.firebase.FirebaseApp");
            Method getAppsMethod = firebaseAppClass.getMethod("getApps", Context.class);
            Object appsObj = getAppsMethod.invoke(null, ctx);
            if (appsObj instanceof List<?>) {
                return !((List<?>) appsObj).isEmpty();
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }
}
