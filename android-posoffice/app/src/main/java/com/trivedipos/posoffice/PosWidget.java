package com.trivedipos.posoffice;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;

/**
 * Home-screen widget "Store POS today" (two sizes: PosWidgetSmall 4x1 and PosWidgetMedium 4x2), copied from the Hotel Desk widget.
 * Shows the numbers the owner chose (PosWidgetConfig; up to 4 on the small one, 8 on the medium one) for one store, or "All stores" for a login that can open
 * several; tap the store name to switch. Tap the gear to change the numbers, the arrow to refresh now, anywhere else to open the app.
 * It asks https://trivedipos.com/api/pos/widget (read-only, numbers only; money only for owner / manager / reports logins) with the Trivedi sign-in the app keeps (MainActivity.KEY_SESSION).
 * It refreshes by itself every 30 minutes (updatePeriodMillis: Android's own battery-friendly timer, no alarms or services of ours) and keeps only the numbers.
 * Today's numbers are only as fresh as the last time the store PC sent its totals (the widget says when).
 */
public abstract class PosWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.trivedipos.posoffice.WIDGET_REFRESH", ACTION_SWITCH = "com.trivedipos.posoffice.WIDGET_SWITCH";
    static final int[] TILE = { R.id.w_t0, R.id.w_t1, R.id.w_t2, R.id.w_t3, R.id.w_t4, R.id.w_t5, R.id.w_t6, R.id.w_t7 };
    static final int[] VAL = { R.id.w_v0, R.id.w_v1, R.id.w_v2, R.id.w_v3, R.id.w_v4, R.id.w_v5, R.id.w_v6, R.id.w_v7 };
    static final int[] LAB = { R.id.w_l0, R.id.w_l1, R.id.w_l2, R.id.w_l3, R.id.w_l4, R.id.w_l5, R.id.w_l6, R.id.w_l7 };
    static final String WPREFS = "posoffice_widget";   // numbers, time and which store each widget shows
    static final String API_URL = "https://trivedipos.com/api/pos/widget";
    static final String S_OK = "ok", S_SIGNIN = "signin", S_OFFLINE = "offline", S_NONE = "none";

    abstract boolean small();

    @Override public void onUpdate(final Context ctx, final AppWidgetManager mgr, final int[] ids) {
        renderAll(ctx);   // what we know right away
        final PendingResult pr = goAsync();   // then ask the website off the main thread (a few seconds at most)
        new Thread(new Runnable() { @Override public void run() { try { fetch(ctx); renderAll(ctx); } finally { pr.finish(); } } }).start();
    }

    @Override public void onReceive(final Context ctx, Intent in) {
        String a = in == null ? null : in.getAction();
        if (ACTION_REFRESH.equals(a)) { onUpdate(ctx, AppWidgetManager.getInstance(ctx), new int[0]); return; }
        if (ACTION_SWITCH.equals(a)) {
            int id = in.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id != AppWidgetManager.INVALID_APPWIDGET_ID) {
                List<WidgetData.Store> ch = WidgetData.choices(load(ctx));
                SharedPreferences p = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE);
                int cur = WidgetData.indexOf(ch, p.getString("sel" + id, ""));
                if (!ch.isEmpty()) p.edit().putString("sel" + id, ch.get(WidgetData.next(cur, ch.size())).id).apply();
                renderAll(ctx);
            }
            return;
        }
        super.onReceive(ctx, in);
    }

    @Override public void onDeleted(Context ctx, int[] ids) {
        SharedPreferences.Editor e = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE).edit();
        for (int id : ids) e.remove("sel" + id).remove("keys" + id);
        e.apply();
    }

    @Override public void onDisabled(Context ctx) {
        if (!hasAny(ctx)) ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE).edit().clear().apply();   // the last widget is gone: forget the numbers too
    }

    // ------------------------------------------------------------------ the website

    /** Asks the website for today's numbers with the saved sign-in and keeps them. Never throws. */
    static void fetch(Context ctx) {
        SharedPreferences wp = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE);
        String tok = ctx.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE).getString(MainActivity.KEY_SESSION, "");
        if (tok == null || !MainActivity.SESSION_RE.matcher(tok).matches()) { wp.edit().putString("state", S_SIGNIN).apply(); return; }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(API_URL).openConnection();
            c.setConnectTimeout(6000); c.setReadTimeout(6000); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cookie", "ld_s=" + tok); c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "StorePosOfficeWidget/1");
            int code = c.getResponseCode();
            if (code == 401) { wp.edit().putString("state", S_SIGNIN).apply(); return; }
            if (code == 403) { wp.edit().putString("state", S_NONE).apply(); return; }   // the Store POS app is switched off for this login
            if (code != 200) { wp.edit().putString("state", S_OFFLINE).apply(); return; }
            JSONArray arr = new JSONObject(read(c.getInputStream())).getJSONArray("stores");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject s = arr.getJSONObject(i); String id = s.optString("id", "");
                JSONObject t = s.optJSONObject("today"), y = s.optJSONObject("yesterday"), w = s.optJSONObject("week");
                if (t == null || !ID_RE.matcher(id).matches()) continue;
                boolean money = s.optBoolean("money", false);
                JSONObject k = new JSONObject();   // only numbers (and the store's own name)
                String nm = s.optString("name", "Store"); k.put("id", id); k.put("name", nm.substring(0, Math.min(40, nm.length())));
                k.put("money", money); k.put("count", t.optInt("sales")); k.put("rc", t.optInt("refunds")); k.put("at", s.optLong("updatedAt"));
                if (money) {
                    k.put("sales", t.optDouble("amount")); k.put("avg", t.optDouble("avg")); k.put("cash", t.optDouble("cash")); k.put("card", t.optDouble("card")); k.put("ref", t.optDouble("refundAmt"));
                    if (y != null) k.put("y", y.optDouble("amount")); if (w != null) k.put("w", w.optDouble("amount"));
                }
                keep.put(k);
            }
            wp.edit().putString("stores", keep.toString()).putLong("at", System.currentTimeMillis()).putString("state", keep.length() == 0 ? S_NONE : S_OK).apply();
        } catch (Throwable e) {
            wp.edit().putString("state", S_OFFLINE).apply();   // keep the old numbers; the widget says it could not refresh
        } finally { if (c != null) c.disconnect(); }
    }

    static final java.util.regex.Pattern ID_RE = java.util.regex.Pattern.compile("[A-Za-z0-9_-]{1,64}");

    private static String read(InputStream in) throws java.io.IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)); StringBuilder sb = new StringBuilder(); char[] b = new char[2048]; int n;
        while ((n = r.read(b)) > 0 && sb.length() < 200000) sb.append(b, 0, n);
        return sb.toString();
    }

    private static Long money(JSONObject k, String key) { return k.has(key) && !k.isNull(key) ? WidgetData.cents(k.optDouble(key)) : null; }

    static List<WidgetData.Store> load(Context ctx) {
        List<WidgetData.Store> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE).getString("stores", "[]"));
            for (int i = 0; i < a.length(); i++) {
                JSONObject k = a.getJSONObject(i); boolean m = k.optBoolean("money", false);
                out.add(new WidgetData.Store(k.getString("id"), k.getString("name"), m, k.optInt("count"), k.optInt("rc"),
                        m ? money(k, "sales") : null, m ? money(k, "avg") : null, m ? money(k, "cash") : null, m ? money(k, "card") : null, m ? money(k, "ref") : null, m ? money(k, "y") : null, m ? money(k, "w") : null, k.optLong("at")));
            }
        } catch (Throwable ignored) { out.clear(); }
        return out;
    }

    // ------------------------------------------------------------------ drawing

    static boolean hasAny(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        return m.getAppWidgetIds(new ComponentName(ctx, PosWidgetSmall.class)).length + m.getAppWidgetIds(new ComponentName(ctx, PosWidgetMedium.class)).length > 0;
    }

    static void renderAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        for (int id : m.getAppWidgetIds(new ComponentName(ctx, PosWidgetSmall.class))) m.updateAppWidget(id, views(ctx, id, true));
        for (int id : m.getAppWidgetIds(new ComponentName(ctx, PosWidgetMedium.class))) m.updateAppWidget(id, views(ctx, id, false));
    }

    private static PendingIntent self(Context ctx, Class<?> cls, String action, int id, int req) {
        Intent i = new Intent(ctx, cls).setAction(action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        return PendingIntent.getBroadcast(ctx, id * 100 + req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews views(Context ctx, int id, boolean small) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), small ? R.layout.widget_small : R.layout.widget_medium);
        Class<?> cls = small ? PosWidgetSmall.class : PosWidgetMedium.class;
        SharedPreferences p = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE);
        List<WidgetData.Store> ch = WidgetData.choices(load(ctx));
        String state = p.getString("state", S_SIGNIN); long at = p.getLong("at", 0);
        boolean have = !ch.isEmpty() && at > 0;
        WidgetData.Store h = have ? ch.get(WidgetData.indexOf(ch, p.getString("sel" + id, ""))) : null;
        v.setTextViewText(R.id.w_name, h == null ? "Store POS" : h.name + (ch.size() > 1 ? "  \u25BE" : ""));
        List<String> keys = WidgetData.parseKeys(p.getString("keys" + id, null), small);
        for (int i = 0; i < (small ? 4 : 8); i++) {
            if (i >= keys.size()) { v.setViewVisibility(TILE[i], View.GONE); continue; }   // fewer numbers: the others share the width
            WidgetData.Metric m = WidgetData.metric(keys.get(i));
            String val = WidgetData.valueText(h, m.key);
            v.setViewVisibility(TILE[i], View.VISIBLE);
            v.setTextViewText(VAL[i], val); v.setTextViewTextSize(VAL[i], android.util.TypedValue.COMPLEX_UNIT_SP, WidgetData.textSp(val));
            v.setTextColor(VAL[i], 0xFFFFFFFF);
            v.setTextViewText(LAB[i], m.shortLabel);
        }
        if (!small) v.setViewVisibility(R.id.w_row2, keys.size() > 4 ? View.VISIBLE : View.GONE);   // one row only when 4 or fewer: it gets the whole height
        DateFormat tf = DateFormat.getTimeInstance(DateFormat.SHORT);
        String when = at > 0 ? tf.format(new Date(at)) : "";
        String pc = h != null && h.updatedAt > 0 ? tf.format(new Date(h.updatedAt)) : "";
        String note;
        if (S_SIGNIN.equals(state) && !have) note = small ? "Sign in first" : "Open Back Office and sign in";
        else if (S_SIGNIN.equals(state)) note = "Sign in again \u00B7 last " + when;
        else if (S_NONE.equals(state) && !have) note = "Not available for this login";
        else if (S_OFFLINE.equals(state)) note = have ? "Could not refresh \u00B7 last " + when : "No connection";
        else if (!have) note = "Loading\u2026";
        else note = small ? (h.updatedAt > 0 ? "PC " + pc : "no PC totals yet") : "Updated " + when + " \u00B7 " + WidgetData.pcNote(h.updatedAt, pc);
        v.setTextViewText(R.id.w_updated, note);
        v.setViewVisibility(R.id.w_updated, View.VISIBLE);
        // taps: the name switches store, the gear changes the numbers, the arrow refreshes, the rest opens the app
        v.setOnClickPendingIntent(R.id.w_name, self(ctx, cls, ACTION_SWITCH, id, 1));
        v.setOnClickPendingIntent(R.id.w_refresh, self(ctx, cls, ACTION_REFRESH, id, 2));
        Intent cfg = new Intent(ctx, PosWidgetConfig.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        v.setOnClickPendingIntent(R.id.w_gear, PendingIntent.getActivity(ctx, id * 100 + 4, cfg, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        Intent open = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, id * 100 + 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        for (int i = 0; i < 8; i++) v.setOnClickPendingIntent(TILE[i], PendingIntent.getActivity(ctx, id * 100 + 10 + i, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }
}
