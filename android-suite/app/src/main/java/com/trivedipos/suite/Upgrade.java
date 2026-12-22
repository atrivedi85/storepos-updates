package com.trivedipos.suite;

import android.app.job.JobScheduler;
import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.Set;

/**
 * This app installed over the separate TrivediAI app (same app id, Google Play update). The sign-in needs nothing: both keep the
 * website's cookies in the phone's one web view store. What the old app kept besides: its settings ("tai" preferences), the unfinished
 * pictures / videos it was watching, WorkManager's database and scheduled checks (their code is gone), and temporary files.
 * Its notification channel has the same id ("done") here, so the person's notification choices stay.
 */
final class Upgrade {
    static final String OLD_ID = "com.trivedipos.trivediai";
    private static final String PREFS = "upgrade", OLD_PREFS = "tai";

    private Upgrade() { }

    static synchronized void run(Context c) {
        if (!OLD_ID.equals(BuildConfig.APPLICATION_ID)) return;
        SharedPreferences mine = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (mine.getBoolean("done", false)) return;
        try {
            // before anything of ours is scheduled: the old checks would hold job numbers and point at code that is no longer there
            ((JobScheduler) c.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancelAll();
            SharedPreferences old = c.getSharedPreferences(OLD_PREFS, Context.MODE_PRIVATE);
            try {
                JSONArray a = new JSONArray(old.getString("jobs", "[]"));
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.getJSONObject(i);
                    Jobs.seen(c, o.optString("job"), o.optString("mode"), o.optString("state"));
                }
            } catch (Exception ignored) { /* nothing to watch */ }
            mine.edit().putString("web", settings(old).toString()).apply();
            c.deleteSharedPreferences(OLD_PREFS);
            c.deleteDatabase(new File(c.getNoBackupFilesDir(), "androidx.work.workdb").getPath());
            File[] cache = c.getCacheDir().listFiles();
            if (cache != null) for (File f : cache) {
                String n = f.getName();
                if (n.equals("cam") || n.equals("share") || n.equals("image_cache") || n.startsWith("scan-")) delete(f);
            }
        } catch (Exception e) {
            android.util.Log.w(MainActivity.TAG, "upgrade", e);   // never stop the app from opening
        }
        mine.edit().putBoolean("done", true).apply();
    }

    /** The old app's switches, under the names the website keeps them in (cloud/site/ai: app.js, apps.js, spell.js). */
    private static JSONObject settings(SharedPreferences old) throws org.json.JSONException {
        JSONObject out = new JSONObject();
        if (old.contains("model")) out.put("tai.model", old.getString("model", ""));
        if (old.contains("micLang")) out.put("tai.micLang", old.getString("micLang", "en-US"));
        if (old.contains("showCode")) out.put("tai.showCode", old.getBoolean("showCode", false) ? "1" : "0");
        if (old.contains("spellFix")) out.put("tai.spell.on", old.getBoolean("spellFix", true) ? "1" : "0");
        Set<String> keep = old.getStringSet("spellKeep", null);
        if (keep != null) out.put("tai.spell.keep", new JSONArray(keep).toString());
        JSONArray off = new JSONArray();   // apps the person told TrivediAI not to look into
        for (String id : old.getString("appsOff", "").split(",")) if (!id.trim().isEmpty()) off.put(id.trim());
        if (off.length() > 0) out.put("tai.apps.off", off.toString());
        return out;
    }

    private static void delete(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File x : in) delete(x);
        f.delete();
    }

    /** For the script put into the pages (assets/shim.js). Empty for a phone that never had the old app. */
    static String script(Context c) {
        String web = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("web", "");
        return web.length() > 2 ? "window.__trivediOld=" + web + ";" : "";
    }

    /** Signed out, or another person: the old app's settings were the last person's. */
    static void forget(Context c) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove("web").apply(); }
}
