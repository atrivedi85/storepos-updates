package com.trivedipos.housetv;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.os.Build;
import java.io.File;
import org.json.JSONObject;

/**
 * The app updates itself from the owner's own site. It asks for the newest version, downloads it, checks that the file is
 * whole (SHA-256 from the site, over https), and hands it to Android to install. Android itself refuses a file that was
 * not signed with this app's own key. The update file has no house in it.
 */
final class Updater {
    interface Tell { void say(String s); }
    static final String SITE = "https://trivedipos.com/house";
    private final Context c; private final SharedPreferences prefs; private final Tell tell;
    private volatile boolean busy;

    Updater(Context c, SharedPreferences prefs, Tell tell) { this.c = c.getApplicationContext(); this.prefs = prefs; this.tell = tell; }

    /** The word this copy of the app says to the site. It is put into the app when it is signed; a build without it never asks. */
    private String word;
    private String word() {
        if (word == null) {
            try (java.io.InputStream i = c.getAssets().open("house/channel.txt")) { byte[] x = new byte[256]; int n = i.read(x); word = n > 0 ? new String(x, 0, n, "UTF-8").trim() : ""; }
            catch (Exception e) { word = ""; }
        }
        return word;
    }
    private File file() { return new File(c.getCacheDir(), "update.apk"); }
    private java.net.HttpURLConnection ask(String path) throws Exception {
        java.net.HttpURLConnection h = (java.net.HttpURLConnection) new java.net.URL(SITE + path).openConnection();
        h.setConnectTimeout(15000); h.setReadTimeout(60000); h.setRequestProperty("X-House-App", word());
        return h;
    }

    /** Is an update downloaded and waiting? Returns its version name, or "". */
    String ready() {
        int code = prefs.getInt("upCode", 0);
        if (code <= BuildConfig.VERSION_CODE || !file().exists()) { if (code != 0) { prefs.edit().remove("upCode").remove("upName").apply(); file().delete(); } return ""; }
        return prefs.getString("upName", "new");
    }

    void check() {
        if (word().isEmpty()) { tell.say("none"); return; }
        if (busy) { tell.say("getting"); return; }
        String r = ready(); if (!r.isEmpty()) { tell.say("ready:" + r); return; }
        busy = true;
        new Thread(() -> {
            try {
                java.net.HttpURLConnection h = ask("/latest.json");
                JSONObject j;
                try {
                    if (h.getResponseCode() != 200) { tell.say("nonet"); return; }
                    java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] x = new byte[8192];
                    try (java.io.InputStream i = h.getInputStream()) { for (int n; (n = i.read(x)) > 0 && b.size() < 65536; ) b.write(x, 0, n); }
                    j = new JSONObject(b.toString("UTF-8"));
                } finally { h.disconnect(); }
                int code = j.optInt("code"); String sha = j.optString("sha256"), name = j.optString("version");
                if (code <= BuildConfig.VERSION_CODE || !sha.matches("[0-9a-f]{64}")) { tell.say("none"); return; }
                tell.say("getting");
                File tmp = new File(c.getCacheDir(), "update.part");
                java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
                h = ask("/update.apk");
                try {
                    if (h.getResponseCode() != 200) { tell.say("nonet"); return; }
                    try (java.io.InputStream i = h.getInputStream(); java.io.OutputStream o = new java.io.FileOutputStream(tmp)) {
                        byte[] x = new byte[65536]; long all = 0;
                        for (int n; (n = i.read(x)) > 0; ) { all += n; if (all > 200L * 1024 * 1024) throw new java.io.IOException("too big"); o.write(x, 0, n); md.update(x, 0, n); }
                    }
                } finally { h.disconnect(); }
                StringBuilder hex = new StringBuilder(); for (byte b : md.digest()) hex.append(String.format("%02x", b));
                if (!hex.toString().equals(sha)) { tmp.delete(); tell.say("nonet"); return; }
                file().delete(); if (!tmp.renameTo(file())) { tell.say("nonet"); return; }
                prefs.edit().putInt("upCode", code).putString("upName", name).commit();
                tell.say("ready:" + name);
            } catch (Exception e) { tell.say("nonet");
            } finally { busy = false; }
        }).start();
    }

    /** quiet: the app just went to the background, so try without asking (Android 12 and newer may allow it). */
    void install(boolean quiet) {
        if (ready().isEmpty()) return;
        // without asking: only Android 12 and newer, and only for an app built for a new enough Android. Otherwise wait for the button.
        if (quiet && (Build.VERSION.SDK_INT < 31 || c.getApplicationInfo().targetSdkVersion < 31)) return;
        if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) {
            if (quiet) return;
            // one time: the owner allows this app to install its own updates
            try { c.startActivity(new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, android.net.Uri.parse("package:" + c.getPackageName())).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
            catch (Exception e) { try { c.startActivity(new Intent(android.provider.Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { } }
            tell.say("allow"); return;
        }
        new Thread(() -> {
            try {
                PackageInstaller pi = c.getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams sp = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                sp.setAppPackageName(c.getPackageName());
                if (Build.VERSION.SDK_INT >= 31 && quiet) sp.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                int id = pi.createSession(sp);
                try (PackageInstaller.Session s = pi.openSession(id)) {
                    File f = file();
                    try (java.io.OutputStream o = s.openWrite("app", 0, f.length()); java.io.InputStream i = new java.io.FileInputStream(f)) {
                        byte[] x = new byte[65536]; for (int n; (n = i.read(x)) > 0; ) o.write(x, 0, n); s.fsync(o);
                    }
                    Intent in = new Intent(c, UpdateReceiver.class).putExtra("quiet", quiet);
                    PendingIntent p = PendingIntent.getBroadcast(c, id, in, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0));
                    s.commit(p.getIntentSender());
                }
            } catch (Exception e) { if (!quiet) tell.say("fail:" + e.getMessage()); }
        }).start();
    }
}
