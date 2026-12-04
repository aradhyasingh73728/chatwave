package com.chatwave.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePushGuardPlugin.class);
        super.onCreate(savedInstanceState);
        createDefaultNotificationChannel();
        configureWebViewForRealtimeMedia();
    }

    private void createDefaultNotificationChannel() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager == null) return;

                NotificationChannel channel = new NotificationChannel(
                    "chatwave_messages",
                    "Messages & Calls",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Real-time ChatWave message and call notifications");
                channel.enableVibration(true);
                manager.createNotificationChannel(channel);
            }
        } catch (Throwable ignored) {
            // Keep app launch resilient across OEM Android ROMs
        }
    }

    private void configureWebViewForRealtimeMedia() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebSettings settings = this.bridge.getWebView().getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
            }
        } catch (Throwable ignored) {
            // Ignore if WebView settings cannot be modified early
        }
    }
}
