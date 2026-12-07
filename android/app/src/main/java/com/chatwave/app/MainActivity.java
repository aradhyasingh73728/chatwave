package com.chatwave.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.content.res.Configuration;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePushGuardPlugin.class);
        registerPlugin(AppIconPlugin.class);
        registerPlugin(ContactsImportPlugin.class);
        registerPlugin(PipPlugin.class);
        super.onCreate(savedInstanceState);
        createDefaultNotificationChannels();
        configureWebViewForRealtimeMedia();
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        PipPlugin.tryEnterPipMode(this);
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        PipPlugin.notifyPipStateChanged(isInPictureInPictureMode);
    }

    private void createDefaultNotificationChannels() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager == null) return;

                Uri defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                AudioAttributes notificationAudio = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();

                NotificationChannel messagesChannel = new NotificationChannel(
                    "chatwave_messages",
                    "Messages",
                    NotificationManager.IMPORTANCE_HIGH
                );
                messagesChannel.setDescription("Real-time ChatWave message notifications");
                messagesChannel.enableVibration(true);
                messagesChannel.setVibrationPattern(new long[] { 0, 220, 120, 220 });
                messagesChannel.setShowBadge(true);
                messagesChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
                if (defaultSoundUri != null) {
                    messagesChannel.setSound(defaultSoundUri, notificationAudio);
                }
                manager.createNotificationChannel(messagesChannel);

                Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                AudioAttributes callAudio = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();

                NotificationChannel callsChannel = new NotificationChannel(
                    "chatwave_calls",
                    "Calls",
                    NotificationManager.IMPORTANCE_HIGH
                );
                callsChannel.setDescription("Incoming ChatWave voice and video call alerts");
                callsChannel.enableVibration(true);
                callsChannel.setVibrationPattern(new long[] { 0, 400, 200, 400 });
                callsChannel.setShowBadge(true);
                callsChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                if (ringtoneUri != null) {
                    callsChannel.setSound(ringtoneUri, callAudio);
                }
                manager.createNotificationChannel(callsChannel);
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
