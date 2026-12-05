package com.chatwave.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.Method;
import java.util.List;

@CapacitorPlugin(name = "NativePushGuard")
public class NativePushGuardPlugin extends Plugin {

    private JSObject pendingNotificationData = null;

    @Override
    public void load() {
        super.load();
        Activity activity = getActivity();
        if (activity != null) {
            extractNotificationIntent(activity.getIntent(), false);
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        extractNotificationIntent(intent, true);
    }

    private void extractNotificationIntent(Intent intent, boolean notifyNow) {
        if (intent == null) return;
        Bundle extras = intent.getExtras();
        if (extras == null) return;

        String conversationId = extras.getString("conversationId");
        String messageId = extras.getString("messageId");
        String category = extras.getString("category");
        String callId = extras.getString("callId");

        boolean hasChatWavePush =
            (conversationId != null && !conversationId.isEmpty()) ||
            (callId != null && !callId.isEmpty());

        if (!hasChatWavePush) {
            return;
        }

        JSObject payload = new JSObject();
        if (conversationId != null && !conversationId.isEmpty()) {
            payload.put("conversationId", conversationId);
        }
        if (messageId != null && !messageId.isEmpty()) {
            payload.put("messageId", messageId);
        }
        if (category != null && !category.isEmpty()) {
            payload.put("category", category);
        }
        if (callId != null && !callId.isEmpty()) {
            payload.put("callId", callId);
        }

        // Prevent duplicate replay if Activity recreates with the same Intent
        intent.removeExtra("conversationId");
        intent.removeExtra("messageId");
        intent.removeExtra("category");
        intent.removeExtra("callId");

        pendingNotificationData = payload;
        if (notifyNow) {
            notifyListeners("notificationTapped", payload, true);
        }
    }

    @PluginMethod
    public void getInitialNotificationData(PluginCall call) {
        JSObject result = new JSObject();
        if (pendingNotificationData != null) {
            result.put("data", pendingNotificationData);
            pendingNotificationData = null;
        } else {
            result.put("data", (Object) null);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            if (ctx == null) {
                call.reject("Context unavailable");
                return;
            }
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            call.resolve();
        } catch (Throwable err) {
            call.reject(err.getMessage() != null ? err.getMessage() : "Unable to open notification settings");
        }
    }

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
