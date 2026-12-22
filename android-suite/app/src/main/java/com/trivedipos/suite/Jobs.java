package com.trivedipos.suite;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.CookieManager;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.stream.Collectors;

/**
 * "Tell me when it is done" for TrivediAI, as in its own Android app: pictures, videos, ads and documents are made on the Mac and can take
 * many minutes. The page tells us which ones are unfinished (assets/shim.js); while the app is closed this asks every 15 minutes (the
 * shortest Android allows) and shows a notification when one is finished.
 */
public class Jobs extends JobService {
    private static final String CHANNEL = "done", PREFS = "suite-jobs";
    private static final int ID = 7;

    private static SharedPreferences store(Context c) { return c.getSharedPreferences(PREFS, MODE_PRIVATE); }

    /** The page reports a job: remember it while unfinished, forget it once finished (the person saw that on screen). */
    static void seen(Context c, String job, String mode, String state) {
        if (job.isEmpty()) return;
        SharedPreferences p = store(c);
        if (SuiteLogic.jobFinished(state)) p.edit().remove(job).apply();
        else p.edit().putString(job, mode.isEmpty() ? p.getString(job, "") : mode).apply();
        schedule(c);
    }

    static void resume(Context c) { schedule(c); }

    static void clear(Context c) {
        store(c).edit().clear().apply();
        schedule(c);
    }

    private static void schedule(Context c) {
        JobScheduler s = (JobScheduler) c.getSystemService(JOB_SCHEDULER_SERVICE);
        if (store(c).getAll().isEmpty()) { s.cancel(ID); return; }
        if (s.getPendingJob(ID) != null) return;
        s.schedule(new JobInfo.Builder(ID, new ComponentName(c, Jobs.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(15 * 60_000L)
                // kept over a phone restart where the build asks for that permission (the TrivediAI update, which already had it)
                .setPersisted(c.checkSelfPermission(Manifest.permission.RECEIVE_BOOT_COMPLETED) == PackageManager.PERMISSION_GRANTED).build());
    }

    @Override public boolean onStartJob(final JobParameters params) {
        new Thread(() -> {
            try { check(this); } finally { jobFinished(params, false); }
        }).start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) { return false; }

    static void check(Context c) {
        String cookie = CookieManager.getInstance().getCookie(SuiteLogic.BASE + "/");
        if (cookie == null || !cookie.contains("ld_s=")) return;
        for (java.util.Map.Entry<String, ?> e : store(c).getAll().entrySet()) {
            String job = e.getKey(), mode = String.valueOf(e.getValue());
            HttpURLConnection h = null;
            try {
                h = (HttpURLConnection) new URL(SuiteLogic.BASE + "/api/tai/" + ("ad".equals(mode) ? "ad" : "media") + "/job?job=" + android.net.Uri.encode(job)).openConnection();
                h.setConnectTimeout(10000);
                h.setReadTimeout(20000);
                h.setInstanceFollowRedirects(false);
                h.setRequestProperty("Cookie", cookie);
                h.setRequestProperty("x-ld", "1");
                int code = h.getResponseCode();
                if (code == 400 || code == 404) { store(c).edit().remove(job).apply(); continue; }
                if (code != 200) continue;
                JSONObject j;
                try (InputStream in = h.getInputStream()) {
                    j = new JSONObject(new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines().collect(Collectors.joining("\n"))).getJSONObject("job");
                }
                String state = j.optString("state");
                if (!SuiteLogic.jobFinished(state)) continue;
                store(c).edit().remove(job).apply();
                String words = SuiteLogic.doneText(mode, state, j.isNull("error") ? "" : j.optString("error"));
                if (words != null) tell(c, job.hashCode(), words);
            } catch (Exception ignored) { /* next time */ } finally { if (h != null) h.disconnect(); }
        }
        schedule(c);
    }

    static void tell(Context c, int id, String words) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Finished pictures, videos, ads and documents", NotificationManager.IMPORTANCE_DEFAULT));
        Intent open = new Intent(c, MainActivity.class).putExtra("openAi", true).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(c, ID, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        nm.notify(id, new Notification.Builder(c, CHANNEL).setSmallIcon(R.drawable.ic_stat_download).setColor(Ui.AMBER)
                .setContentTitle("TrivediAI").setContentText(words).setContentIntent(pi).setAutoCancel(true).build());
    }
}
