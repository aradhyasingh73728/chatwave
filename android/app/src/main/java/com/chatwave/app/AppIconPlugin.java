package com.chatwave.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

@CapacitorPlugin(name = "AppIcon")
public class AppIconPlugin extends Plugin {

    private static final String PREFS_NAME = "chatwave_app_icon";
    private static final String PREF_SELECTED_ICON = "selected_icon";
    private static final String DEFAULT_ICON_KEY = "default";

    private static final Map<String, String> ICON_ALIAS_MAP;

    static {
        Map<String, String> map = new LinkedHashMap<>();
        map.put("default", "com.chatwave.app.MainActivityDefault");
        map.put("pink", "com.chatwave.app.MainActivityPink");
        map.put("pastel", "com.chatwave.app.MainActivityPastel");
        map.put("midnight", "com.chatwave.app.MainActivityMidnight");
        map.put("ocean", "com.chatwave.app.MainActivityOcean");
        map.put("sunset", "com.chatwave.app.MainActivitySunset");
        map.put("violet", "com.chatwave.app.MainActivityViolet");
        map.put("minimal", "com.chatwave.app.MainActivityMinimal");
        ICON_ALIAS_MAP = Collections.unmodifiableMap(map);
    }

    @PluginMethod
    public void getAvailableIcons(PluginCall call) {
        JSArray icons = new JSArray();
        for (String key : ICON_ALIAS_MAP.keySet()) {
            icons.put(key);
        }
        JSObject result = new JSObject();
        result.put("icons", icons);
        result.put("currentIcon", resolveActiveIconKey());
        call.resolve(result);
    }

    @PluginMethod
    public void getCurrentIcon(PluginCall call) {
        JSObject result = new JSObject();
        result.put("icon", resolveActiveIconKey());
        result.put("supported", true);
        call.resolve(result);
    }

    @PluginMethod
    public void setAppIcon(PluginCall call) {
        String iconKey = call.getString("icon");
        if (iconKey == null || !ICON_ALIAS_MAP.containsKey(iconKey)) {
            call.reject("Invalid icon identifier.");
            return;
        }

        try {
            applyLauncherAlias(iconKey);
            JSObject result = new JSObject();
            result.put("ok", true);
            result.put("icon", iconKey);
            call.resolve(result);
        } catch (SecurityException | IllegalArgumentException err) {
            call.reject("This Android launcher does not allow changing the app icon dynamically.", err);
        } catch (Throwable err) {
            call.reject("Failed to switch Android launcher icon.", new Exception(err));
        }
    }

    @PluginMethod
    public void resetAppIcon(PluginCall call) {
        try {
            applyLauncherAlias(DEFAULT_ICON_KEY);
            JSObject result = new JSObject();
            result.put("ok", true);
            result.put("icon", DEFAULT_ICON_KEY);
            call.resolve(result);
        } catch (Throwable err) {
            call.reject("Failed to reset Android launcher icon to default.", new Exception(err));
        }
    }

    @PluginMethod
    public void createCustomPhotoShortcut(PluginCall call) {
        String imageBase64 = call.getString("imageBase64", "");
        String label = call.getString("label", "ChatWave");
        String shape = call.getString("shape", "rounded");

        if (imageBase64 == null || imageBase64.trim().isEmpty()) {
            call.reject("Select a photo first.");
            return;
        }

        String trimmedLabel = label == null || label.trim().isEmpty() ? "ChatWave" : label.trim();
        if (trimmedLabel.length() > 24) {
            trimmedLabel = trimmedLabel.substring(0, 24);
        }

        try {
            String rawPayload = imageBase64;
            int commaIdx = rawPayload.indexOf(',');
            if (commaIdx != -1) {
                rawPayload = rawPayload.substring(commaIdx + 1);
            }
            byte[] decoded = Base64.decode(rawPayload, Base64.DEFAULT);
            Bitmap decodedBitmap = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (decodedBitmap == null) {
                call.reject("Could not read selected image file.");
                return;
            }

            Bitmap shapedBitmap = buildShapedIconBitmap(decodedBitmap, 256, shape);
            decodedBitmap.recycle();

            Context context = getContext();
            Intent launchIntent = new Intent(context, MainActivity.class);
            launchIntent.setAction(Intent.ACTION_MAIN);
            launchIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ShortcutManager shortcutManager = context.getSystemService(ShortcutManager.class);
                if (shortcutManager == null || !shortcutManager.isRequestPinShortcutSupported()) {
                    call.reject("Your Android launcher does not support pinning custom photo shortcuts.");
                    return;
                }

                String shortcutId = "chatwave_custom_" + System.currentTimeMillis();
                ShortcutInfo pinShortcutInfo = new ShortcutInfo.Builder(context, shortcutId)
                    .setShortLabel(trimmedLabel)
                    .setLongLabel(trimmedLabel)
                    .setIcon(Icon.createWithBitmap(shapedBitmap))
                    .setIntent(launchIntent)
                    .build();

                boolean requested = shortcutManager.requestPinShortcut(pinShortcutInfo, null);
                JSObject res = new JSObject();
                res.put("ok", requested);
                res.put("mode", "pinned_shortcut");
                res.put(
                    "message",
                    requested
                        ? "Confirm the Android prompt to add your custom photo icon to the Home Screen."
                        : "Your launcher declined pinning the custom icon shortcut."
                );
                call.resolve(res);
                return;
            }

            // Legacy Android (< 8.0) Home Screen shortcut broadcast fallback
            Intent addIntent = new Intent("com.android.launcher.action.INSTALL_SHORTCUT");
            addIntent.putExtra(Intent.EXTRA_SHORTCUT_INTENT, launchIntent);
            addIntent.putExtra(Intent.EXTRA_SHORTCUT_NAME, trimmedLabel);
            addIntent.putExtra(Intent.EXTRA_SHORTCUT_ICON, shapedBitmap);
            context.sendBroadcast(addIntent);

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("mode", "legacy_shortcut");
            res.put("message", "Custom photo icon added to your Home Screen.");
            call.resolve(res);
        } catch (Throwable err) {
            call.reject("Unable to create custom photo icon on this device.", new Exception(err));
        }
    }

    private Bitmap buildShapedIconBitmap(Bitmap source, int size, String shape) {
        int srcW = source.getWidth();
        int srcH = source.getHeight();
        int cropSize = Math.min(srcW, srcH);
        int left = (srcW - cropSize) / 2;
        int top = (srcH - cropSize) / 2;

        Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

        Path clipPath = new Path();
        RectF bounds = new RectF(0, 0, size, size);
        if ("circle".equals(shape)) {
            clipPath.addOval(bounds, Path.Direction.CW);
        } else if ("squircle".equals(shape)) {
            float radius = size * 0.32f;
            clipPath.addRoundRect(bounds, radius, radius, Path.Direction.CW);
        } else {
            float radius = size * 0.22f;
            clipPath.addRoundRect(bounds, radius, radius, Path.Direction.CW);
        }

        canvas.drawPath(clipPath, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        Rect srcRect = new Rect(left, top, left + cropSize, top + cropSize);
        Rect dstRect = new Rect(0, 0, size, size);
        canvas.drawBitmap(source, srcRect, dstRect, paint);
        return output;
    }

    private void applyLauncherAlias(String targetKey) {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        String packageName = context.getPackageName();

        // Enable target launcher alias first so Android always retains at least one active launcher entry
        String targetClass = ICON_ALIAS_MAP.get(targetKey);
        if (targetClass == null) {
            throw new IllegalArgumentException("Unknown launcher alias: " + targetKey);
        }

        ComponentName targetComponent = new ComponentName(packageName, targetClass);
        pm.setComponentEnabledSetting(
            targetComponent,
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED,
            PackageManager.DONT_KILL_APP
        );

        // Disable all other launcher aliases without killing the running app
        for (Map.Entry<String, String> entry : ICON_ALIAS_MAP.entrySet()) {
            if (!entry.getKey().equals(targetKey)) {
                ComponentName otherComponent = new ComponentName(packageName, entry.getValue());
                pm.setComponentEnabledSetting(
                    otherComponent,
                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
                );
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(PREF_SELECTED_ICON, targetKey).apply();
    }

    private String resolveActiveIconKey() {
        Context context = getContext();
        PackageManager pm = context.getPackageManager();
        String packageName = context.getPackageName();

        for (Map.Entry<String, String> entry : ICON_ALIAS_MAP.entrySet()) {
            ComponentName cn = new ComponentName(packageName, entry.getValue());
            int state = pm.getComponentEnabledSetting(cn);
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                return entry.getKey();
            }
            if (entry.getKey().equals(DEFAULT_ICON_KEY)
                && state == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) {
                return DEFAULT_ICON_KEY;
            }
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getString(PREF_SELECTED_ICON, DEFAULT_ICON_KEY);
    }
}
