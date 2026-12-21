package com.trivedipos.posoffice;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Notifications for Store POS Back Office (end-of-day summary, low stock, large refund, no-sale drawer open), sent by trivedipos.com through Firebase Cloud Messaging.
 * Same idea as the Hotel Desk app's PushService. One channel for each kind, so each can be muted on its own in the phone's settings.
 * The token is kept in the app's settings; the page reads it (PosAndroid.getPushToken) and tells the server which login this phone belongs to.
 * Without the Firebase settings in the build, none of this runs and the app works as before.
 */
public class PushService extends FirebaseMessagingService {
    static final String KEY_TOKEN = "fcmToken";
    static final String[][] CH = {   // kind, channel id, channel name
        {"eod", "po_eod", "End-of-day summary"}, {"low", "po_low", "Low stock"}, {"refund", "po_refund", "Large refunds"}, {"nosale", "po_nosale", "No-sale drawer opens"}, {"test", "po_test", "Test messages"}};

    @Override public void onNewToken(String token) {
        getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE).edit().putString(KEY_TOKEN, token).apply();
        MainActivity.tokenChanged(token);
    }

    @Override public void onMessageReceived(RemoteMessage m) {
        Map<String, String> d = m.getData();
        String title = d.get("title"), body = d.get("body");
        if (title == null && m.getNotification() != null) { title = m.getNotification().getTitle(); body = m.getNotification().getBody(); }
        show(this, d.get("kind"), title == null ? "Store POS Back Office" : title, body == null ? "" : body, d.get("tag"), d.get("url"));
    }

    static String channelFor(String kind) {
        for (String[] k : CH) if (k[0].equals(kind)) return k[1];
        return "po_eod";
    }

    // Only a path of our own site is ever opened from a notification ("/pos/..."); anything else is ignored.
    static String safeUrl(String u) {
        return u != null && u.startsWith("/pos/") && u.length() < 300 && !u.contains("://") && !u.contains("\\") ? u : null;
    }

    static void show(Context c, String kind, String title, String body, String tag, String url) {
        channels(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        String safe = safeUrl(url);
        if (safe != null) open.putExtra(MainActivity.EXTRA_URL, safe);
        int id = 100 + (Math.abs((tag == null ? String.valueOf(kind) : tag).hashCode()) % 100000);   // the same thing again replaces its message instead of piling up
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channelFor(kind)) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_chart).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
         .setContentIntent(pi).setAutoCancel(true).setCategory(Notification.CATEGORY_EVENT);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(id, b.build()); } catch (SecurityException ignored) { }
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        for (String[] k : CH) {
            if (nm.getNotificationChannel(k[1]) != null) continue;
            NotificationChannel ch = new NotificationChannel(k[1], k[2], NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Store POS Back Office: " + k[2].toLowerCase());
            nm.createNotificationChannel(ch);
        }
    }
}
