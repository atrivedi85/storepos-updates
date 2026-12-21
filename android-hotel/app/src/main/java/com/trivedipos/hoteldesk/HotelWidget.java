package com.trivedipos.hoteldesk;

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
 * Home-screen widget "Hotel Desk today" (Dec 20 2026, two sizes: HotelWidgetSmall 2x1 and HotelWidgetMedium 4x2).
 * Shows the numbers the owner chose (HotelWidgetConfig; up to 4 on the small one, 8 on the medium one) for one hotel, or "All hotels" for a login that can open
 * several; tap the hotel name to switch. Tap the gear to change the numbers, the refresh arrow to refresh now, a number to open that screen in Hotel Desk
 * (In house, Arrivals, Departures, the owner view for money), anywhere else to open the app on that hotel's arrivals.
 * It asks https://trivedipos.com/hotel/api/overview?lite=1 (read-only, counts, and money only for logins that see money) with the Hotel Desk sign-in the app already keeps (MainActivity.KEY_SESSION).
 * It refreshes by itself every 30 minutes (updatePeriodMillis: Android's own battery-friendly timer, no alarms or services of ours) and keeps only the counts.
 */
public abstract class HotelWidget extends AppWidgetProvider {
    static final String ACTION_REFRESH = "com.trivedipos.hoteldesk.WIDGET_REFRESH", ACTION_SWITCH = "com.trivedipos.hoteldesk.WIDGET_SWITCH";
    static final int[] TILE = { R.id.w_t0, R.id.w_t1, R.id.w_t2, R.id.w_t3, R.id.w_t4, R.id.w_t5, R.id.w_t6, R.id.w_t7 };
    static final int[] VAL = { R.id.w_v0, R.id.w_v1, R.id.w_v2, R.id.w_v3, R.id.w_v4, R.id.w_v5, R.id.w_v6, R.id.w_v7 };
    static final int[] LAB = { R.id.w_l0, R.id.w_l1, R.id.w_l2, R.id.w_l3, R.id.w_l4, R.id.w_l5, R.id.w_l6, R.id.w_l7 };
    static final String WPREFS = "hoteldesk_widget";   // counts, time and which hotel each widget shows
    static final String API_URL = "https://trivedipos.com/hotel/api/overview?lite=1";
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
                List<WidgetData.Hotel> ch = WidgetData.choices(load(ctx));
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
        if (!hasAny(ctx)) ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE).edit().clear().apply();   // the last widget is gone: forget the counts too
    }

    // ------------------------------------------------------------------ the website

    /** Asks the website for today's counts with the saved sign-in and keeps them. Never throws. */
    static void fetch(Context ctx) {
        SharedPreferences wp = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE);
        String tok = ctx.getSharedPreferences(MainActivity.PREFS, Context.MODE_PRIVATE).getString(MainActivity.KEY_SESSION, "");
        if (tok == null || !MainActivity.SESSION_RE.matcher(tok).matches()) { wp.edit().putString("state", S_SIGNIN).apply(); return; }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(API_URL).openConnection();
            c.setConnectTimeout(6000); c.setReadTimeout(6000); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Cookie", "hd_s=" + tok); c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "HotelDeskWidget/1");
            int code = c.getResponseCode();
            if (code == 401) { wp.edit().putString("state", S_SIGNIN).apply(); return; }
            if (code == 403) { wp.edit().putString("state", S_NONE).apply(); return; }   // housekeeping logins, or a hotel that is switched off
            if (code != 200) { wp.edit().putString("state", S_OFFLINE).apply(); return; }
            String body = read(c.getInputStream());
            JSONArray arr = new JSONObject(body).getJSONArray("hotels");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject h = arr.getJSONObject(i); String id = h.optString("id", "");
                JSONObject t = h.optJSONObject("today"); if (t == null || !WidgetData.HOTEL_ID.matcher(id).matches()) continue;
                JSONObject k = new JSONObject();   // only counts (and the hotel's own name)
                k.put("id", id); k.put("name", h.optString("name", "Hotel").substring(0, Math.min(40, h.optString("name", "Hotel").length())));
                k.put("arr", t.optInt("arrivalsLeft")); k.put("dep", t.optInt("departuresLeft"));
                k.put("inh", t.optInt("inHouse", t.optInt("sold"))); k.put("ooo", t.optInt("ooo", -1)); k.put("dirty", t.optInt("dirty", -1));
                JSONObject wm = h.optJSONObject("wm");   // money: only there for logins that see money in the owner view
                if (wm != null) { JSONObject m = new JSONObject(); m.put("rev", wm.optLong("roomRev")); m.put("cash", wm.optLong("cash")); m.put("card", wm.optLong("card")); m.put("gro", wm.optLong("grocery")); m.put("tot", wm.optLong("total")); m.put("yrev", wm.optLong("yRoomRev")); m.put("yadr", wm.optLong("yAdr")); m.put("ysold", wm.optLong("ySold")); k.put("m", m); }
                k.put("sold", t.optInt("sold")); k.put("sell", Math.max(0, t.optInt("total") - t.optInt("ooo"))); k.put("left", t.optInt("roomsLeft"));
                keep.put(k);
            }
            wp.edit().putString("hotels", keep.toString()).putLong("at", System.currentTimeMillis()).putString("state", keep.length() == 0 ? S_NONE : S_OK).apply();
        } catch (Throwable e) {
            wp.edit().putString("state", S_OFFLINE).apply();   // keep the old counts; the widget says it could not refresh
        } finally { if (c != null) c.disconnect(); }
    }

    private static String read(InputStream in) throws java.io.IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)); StringBuilder sb = new StringBuilder(); char[] b = new char[2048]; int n;
        while ((n = r.read(b)) > 0 && sb.length() < 200000) sb.append(b, 0, n);
        return sb.toString();
    }

    static List<WidgetData.Hotel> load(Context ctx) {
        List<WidgetData.Hotel> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE).getString("hotels", "[]"));
            for (int i = 0; i < a.length(); i++) { JSONObject k = a.getJSONObject(i); 
                JSONObject m = k.optJSONObject("m");
                WidgetData.Money mo = m == null ? null : new WidgetData.Money(m.optLong("rev"), m.optLong("cash"), m.optLong("card"), m.optLong("gro"), m.optLong("tot"), m.optLong("yrev"), m.optLong("yadr"), m.optLong("ysold"));
                out.add(new WidgetData.Hotel(k.getString("id"), k.getString("name"), k.getInt("arr"), k.getInt("dep"), k.getInt("sold"), k.getInt("sell"), k.getInt("left"), k.optInt("inh", k.getInt("sold")), k.optInt("ooo", -1), k.optInt("dirty", -1), mo)); }
        } catch (Throwable ignored) { out.clear(); }
        return out;
    }

    // ------------------------------------------------------------------ drawing

    static boolean hasAny(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        return m.getAppWidgetIds(new ComponentName(ctx, HotelWidgetSmall.class)).length + m.getAppWidgetIds(new ComponentName(ctx, HotelWidgetMedium.class)).length > 0;
    }

    static void renderAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        for (int id : m.getAppWidgetIds(new ComponentName(ctx, HotelWidgetSmall.class))) m.updateAppWidget(id, views(ctx, id, true));
        for (int id : m.getAppWidgetIds(new ComponentName(ctx, HotelWidgetMedium.class))) m.updateAppWidget(id, views(ctx, id, false));
    }

    private static PendingIntent self(Context ctx, Class<?> cls, String action, int id, int req) {
        Intent i = new Intent(ctx, cls).setAction(action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        return PendingIntent.getBroadcast(ctx, id * 100 + req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static RemoteViews views(Context ctx, int id, boolean small) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), small ? R.layout.widget_small : R.layout.widget_medium);
        Class<?> cls = small ? HotelWidgetSmall.class : HotelWidgetMedium.class;
        SharedPreferences p = ctx.getSharedPreferences(WPREFS, Context.MODE_PRIVATE);
        List<WidgetData.Hotel> ch = WidgetData.choices(load(ctx));
        String state = p.getString("state", S_SIGNIN); long at = p.getLong("at", 0);
        boolean have = !ch.isEmpty() && at > 0;
        WidgetData.Hotel h = have ? ch.get(WidgetData.indexOf(ch, p.getString("sel" + id, ""))) : null;
        v.setTextViewText(R.id.w_name, h == null ? "Hotel Desk" : h.name + (ch.size() > 1 ? "  \u25BE" : ""));
        // the numbers this widget was set to show (nothing saved yet: the defaults, so a widget made before choosing existed keeps working)
        List<String> keys = WidgetData.parseKeys(p.getString("keys" + id, null), small);
        String hid = h == null ? "" : h.id;
        for (int i = 0; i < (small ? 4 : 8); i++) {
            if (i >= keys.size()) { v.setViewVisibility(TILE[i], View.GONE); continue; }   // fewer numbers: the others share the width
            WidgetData.Metric m = WidgetData.metric(keys.get(i));
            String val = WidgetData.valueText(h, m.key);
            v.setViewVisibility(TILE[i], View.VISIBLE);
            v.setTextViewText(VAL[i], val); v.setTextViewTextSize(VAL[i], android.util.TypedValue.COMPLEX_UNIT_SP, WidgetData.textSp(val));
            v.setTextColor(VAL[i], "left".equals(m.key) && h != null ? 0xFF4FD18B : 0xFFFFFFFF);
            v.setTextViewText(LAB[i], m.shortLabel);
            Intent go = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    .putExtra(MainActivity.EXTRA_OPEN, "widget").putExtra("hotel", hid).putExtra("to", m.route);
            v.setOnClickPendingIntent(TILE[i], PendingIntent.getActivity(ctx, id * 100 + 10 + i, go, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        if (!small) v.setViewVisibility(R.id.w_row2, keys.size() > 4 ? View.VISIBLE : View.GONE);   // one row only when 4 or fewer: it gets the whole height
        String when = at > 0 ? DateFormat.getTimeInstance(DateFormat.SHORT).format(new Date(at)) : "";
        String note;
        if (S_SIGNIN.equals(state) && !have) note = small ? "Sign in first" : "Open Hotel Desk and sign in";
        else if (S_SIGNIN.equals(state)) note = "Sign in again \u00B7 last " + when;
        else if (S_NONE.equals(state) && !have) note = "Not available for this login";
        else if (S_OFFLINE.equals(state)) note = have ? "Could not refresh \u00B7 last " + when : "No connection";
        else note = have ? "Updated " + when : "Loading\u2026";
        v.setTextViewText(R.id.w_updated, note);
        v.setViewVisibility(R.id.w_updated, View.VISIBLE);
        // taps: the name switches hotel, the gear changes the numbers, the arrow refreshes, a number opens its screen, the rest opens the app on that hotel's arrivals
        v.setOnClickPendingIntent(R.id.w_name, self(ctx, cls, ACTION_SWITCH, id, 1));
        v.setOnClickPendingIntent(R.id.w_refresh, self(ctx, cls, ACTION_REFRESH, id, 2));
        Intent cfg = new Intent(ctx, HotelWidgetConfig.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        v.setOnClickPendingIntent(R.id.w_gear, PendingIntent.getActivity(ctx, id * 100 + 4, cfg, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        Intent open = new Intent(ctx, MainActivity.class).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(MainActivity.EXTRA_OPEN, "arrivals").putExtra("hotel", hid);
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(ctx, id * 100 + 3, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        return v;
    }
}
