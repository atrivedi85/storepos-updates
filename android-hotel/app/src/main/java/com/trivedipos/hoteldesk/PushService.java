package com.trivedipos.hoteldesk;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * Staff Chat notifications when Hotel Desk is closed (owner, Dec 7 2026). The Hotel Desk server sends through Firebase Cloud Messaging
 * (project "Hotel Desk"); this shows the message. Calls ring on their own channel. Tapping opens the app on the chat.
 * The token is kept in the app's settings; the page reads it (HotelAndroid.getPushToken) and tells the server who this phone belongs to.
 */
public class PushService extends FirebaseMessagingService {
    static final String CH_CHAT = "staff_chat", CH_CALL = "staff_calls", KEY_TOKEN = "fcmToken";
    // Hotel notifications (Dec 20 2026): one channel for each kind, so each can be muted on its own in the phone's settings.
    static final String[][] ALERT_CH = {
        {"booked", "hd_bookings", "New bookings"}, {"cancelled", "hd_bookings", "New bookings"}, {"guestMsg", "hd_guests", "Guest messages"},
        {"roomClean", "hd_rooms", "Rooms marked clean"}, {"notIn", "hd_checkin", "Guests not checked in"}, {"audit", "hd_audit", "Night audit"},
        {"morning", "hd_morning", "Morning summary"}, {"test", "hd_guests", "Guest messages"}};
    static volatile boolean inFront = false;   // MainActivity sets this: an open app shows the chat itself, so only calls ring then

    @Override public void onNewToken(String token) {
        getSharedPreferences(MainActivity.PREFS, MODE_PRIVATE).edit().putString(KEY_TOKEN, token).apply();
        MainActivity.tokenChanged(token);
    }

    @Override public void onMessageReceived(RemoteMessage m) {
        Map<String, String> d = m.getData();
        String title = d.get("title"), body = d.get("body");
        if (title == null && m.getNotification() != null) { title = m.getNotification().getTitle(); body = m.getNotification().getBody(); }
        boolean call = "1".equals(d.get("call"));
        String kind = d.get("kind");
        if (kind != null && !kind.isEmpty()) {   // a hotel notification (booking, cancellation, room clean ...): shown even while the app is open
            showAlert(this, kind, title == null ? "Hotel Desk" : title, body == null ? "" : body, d.get("tag"), d.get("url"));
            return;
        }
        if (inFront && !call) return;
        show(this, title == null ? "Staff Chat" : title, body == null ? "" : body, call);
    }

    static String channelFor(String kind) {
        for (String[] k : ALERT_CH) if (k[0].equals(kind)) return k[1];
        return "hd_guests";
    }

    // Only a path of our own site is ever opened from a notification ("/hotel/#go=..."); anything else is ignored.
    static String safeUrl(String u) {
        return u != null && u.startsWith("/hotel/") && u.length() < 300 && !u.contains("://") && !u.contains("\\") ? u : null;
    }

    static void showAlert(Context c, String kind, String title, String body, String tag, String url) {
        channels(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        String safe = safeUrl(url);
        if (safe != null) open.putExtra(MainActivity.EXTRA_OPEN, "url").putExtra(MainActivity.EXTRA_URL, safe);
        int id = 100 + (Math.abs((tag == null ? kind : tag).hashCode()) % 100000);   // the same thing again replaces its message instead of piling up
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, channelFor(kind)) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_chat).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
         .setContentIntent(pi).setAutoCancel(true).setCategory(Notification.CATEGORY_EVENT);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(id, b.build()); } catch (SecurityException ignored) { }
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        for (String[] k : ALERT_CH) {
            if (nm.getNotificationChannel(k[1]) != null) continue;
            NotificationChannel ch = new NotificationChannel(k[1], k[2], NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Hotel Desk: " + k[2].toLowerCase());
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_CHAT) == null) {
            NotificationChannel ch = new NotificationChannel(CH_CHAT, "Staff Chat messages", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("New messages from other staff");
            nm.createNotificationChannel(ch);
        }
        if (nm.getNotificationChannel(CH_CALL) == null) {
            NotificationChannel ch = new NotificationChannel(CH_CALL, "Staff calls", NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("Video calls from other staff");
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
            ch.enableVibration(true);
            nm.createNotificationChannel(ch);
        }
    }

    static void show(Context c, String title, String body, boolean call) {
        channels(c);
        Intent open = new Intent(c, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra(MainActivity.EXTRA_OPEN, "chat");
        PendingIntent pi = PendingIntent.getActivity(c, call ? 2 : 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, call ? CH_CALL : CH_CHAT) : new Notification.Builder(c);
        b.setSmallIcon(R.drawable.ic_stat_chat).setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
         .setContentIntent(pi).setAutoCancel(true).setCategory(call ? Notification.CATEGORY_CALL : Notification.CATEGORY_MESSAGE);
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        if (call) b.setTimeoutAfter(45000);
        try { ((NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE)).notify(call ? 2 : 1, b.build()); } catch (SecurityException ignored) { }
    }
}
