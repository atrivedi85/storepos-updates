package com.trivedipos.housetv;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.net.Inet4Address;
import org.json.JSONObject;

/**
 * The page with the house. The page itself is inside the app, but it is opened under the Home Assistant address
 * (path /__house/), so the page may talk to Home Assistant directly. Nothing is sent anywhere else.
 * The house (pictures, 3D models, the list of rooms and cameras) is NOT inside the app: it is fetched from the owner's
 * Home Assistant after sign-in, kept in the app's private folder "pack", and wiped on sign-out.
 */
final class House {
    static final String PATH = "/__house/", NOWHERE = "http://house.invalid";
    private String base = "";
    final WebView web;
    private final Context c;
    private final String mode;
    private final SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private NsdManager nsd;
    private NsdManager.DiscoveryListener looking;
    private WifiManager.MulticastLock lock;
    private boolean closed;
    final Updater updater;
    private volatile boolean packing;

    House(Context c, String mode) {
        this.c = c; this.mode = mode;
        prefs = c.getSharedPreferences("house", Context.MODE_PRIVATE);
        web = new WebView(c);
        web.setLayoutParams(new ViewGroup.LayoutParams(-1, -1));
        web.setBackgroundColor(0xff05080d);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setUseWideViewPort(true);      // the page is always 1920 wide
        s.setLoadWithOverviewMode(true);
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new android.webkit.WebChromeClient() {
            @Override public boolean onConsoleMessage(android.webkit.ConsoleMessage m) { android.util.Log.i("HouseTv", m.message()); return true; }
        });
        web.addJavascriptInterface(new Tv(), "Tv");
        updater = new Updater(c, prefs, s2 -> js("onUpdate", s2));
        open();
    }

    private void open() { open(true); }

    /** Home address on the home network, the outside address everywhere else. */
    void open(boolean always) {
        new Thread(() -> {
            String to = where();
            ui.post(() -> {
                if (closed || (!always && to.equals(base))) return;
                base = to;
                web.loadUrl(to + PATH + "index.html?mode=" + mode);
            });
        }).start();
    }

    private String where() {
        String home = "", away = "";
        try (java.io.InputStream i = new java.io.FileInputStream(new java.io.File(packDir(), "config.json"))) {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] x = new byte[8192];
            for (int n; (n = i.read(x)) > 0; ) b.write(x, 0, n);
            JSONObject j = new JSONObject(b.toString("UTF-8"));
            home = j.optString("address"); away = j.optString("away");
        } catch (Exception ignored) { }
        if (home.isEmpty() && away.isEmpty()) {
            // no house on this device yet: a copy signed for one household knows where its Home Assistant is (home.json is put in
            // when the app is signed, never in the repo), so it can go straight to the sign-in
            try (java.io.InputStream i = c.getAssets().open("house/home.json")) {
                java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] x = new byte[4096];
                for (int n; (n = i.read(x)) > 0; ) b.write(x, 0, n);
                JSONObject j = new JSONObject(b.toString("UTF-8"));
                home = j.optString("address"); away = j.optString("away");
            } catch (Exception ignored) { }
        }
        String typed = prefs.getString("ha", "");
        if (prefs.getBoolean("another", false)) return NOWHERE;             // the owner asked for another one
        if (!typed.isEmpty() && !typed.equals(home)) return typed;           // one he chose himself
        if (home.isEmpty()) return away.isEmpty() ? NOWHERE : away;
        if (away.isEmpty()) return home;
        return sameNetwork(home) && answers(home) ? home : away;
    }

    /** The sign-in is only ever sent to the home address when this device is on the home network's own addresses. */
    static boolean sameNetwork(String url) {
        try {
            byte[] h = java.net.InetAddress.getByName(Uri.parse(url).getHost()).getAddress();
            for (java.net.NetworkInterface n : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!n.isUp() || n.isLoopback()) continue;
                for (java.net.InterfaceAddress a : n.getInterfaceAddresses()) {
                    byte[] m = a.getAddress().getAddress(); int p = a.getNetworkPrefixLength();
                    if (m.length != 4 || h.length != 4 || p < 16 || p > 30) continue;
                    int mask = -1 << (32 - p);
                    if ((num(m) & mask) == (num(h) & mask)) return true;
                }
            }
        } catch (Exception ignored) { }
        return false;
    }
    private static int num(byte[] b) { return (b[0] & 255) << 24 | (b[1] & 255) << 16 | (b[2] & 255) << 8 | (b[3] & 255); }

    private static boolean answers(String url) {
        try {
            java.net.HttpURLConnection h = (java.net.HttpURLConnection) new java.net.URL(url + "/auth/providers").openConnection();
            h.setConnectTimeout(2500); h.setReadTimeout(2500); h.setInstanceFollowRedirects(false);
            try { return h.getResponseCode() == 200; } finally { h.disconnect(); }
        } catch (Exception e) { return false; }
    }

    void close() {
        closed = true;
        stopLooking();
        web.loadUrl("about:blank");
        ui.postDelayed(web::destroy, 300);
    }

    private void js(String fn, Object arg) {
        ui.post(() -> { if (!closed) web.evaluateJavascript("window." + fn + "&&" + fn + "(" + (arg instanceof String ? JSONObject.quote((String) arg) : arg) + ")", null); });
    }

    private void stopLooking() {
        try { if (looking != null) nsd.stopServiceDiscovery(looking); } catch (Exception ignored) { }
        looking = null;
        try { if (lock != null && lock.isHeld()) lock.release(); } catch (Exception ignored) { }
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String p = r.getUrl().getPath();
            if (p == null || !p.startsWith(PATH)) return null;
            String f = p.substring(PATH.length());
            try {
                if (f.contains("..")) throw new java.io.IOException("no");
                java.io.InputStream in;
                try { in = c.getAssets().open("house/" + f); }                                           // the page's own files
                catch (java.io.IOException e) { if (f.contains("/")) throw e; in = new java.io.FileInputStream(new java.io.File(packDir(), f)); }   // the house
                return new WebResourceResponse(type(f), "utf-8", in);
            } catch (java.io.IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", null, new ByteArrayInputStream(new byte[0]));
            }
        }
        // the page never leaves the app's own files
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            return u.getPath() == null || !u.getPath().startsWith(PATH);
        }
        @Override public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
            // the page was killed: if 3D was on or starting, it was most likely too much for this device, so it stays off here
            if (!prefs.getString("p_d3", "").isEmpty() || !prefs.getString("p_d3try", "").isEmpty())
                prefs.edit().putString("p_d3", "").putString("p_d3try", "").putString("p_d3bad", "1").commit();
            if (c instanceof MainActivity) ((MainActivity) c).finish();
            else if (c instanceof HouseDream) ((HouseDream) c).finish();
            return true;
        }
    }

    private static String type(String f) {
        if (f.endsWith(".html")) return "text/html";
        if (f.endsWith(".js")) return "text/javascript";
        if (f.endsWith(".json")) return "application/json";
        if (f.endsWith(".webp")) return "image/webp";
        if (f.endsWith(".jpg")) return "image/jpeg";
        if (f.endsWith(".png")) return "image/png";
        if (f.endsWith(".svg")) return "image/svg+xml";
        if (f.endsWith(".woff2")) return "font/woff2";
        if (f.endsWith(".wasm")) return "application/wasm";
        if (f.endsWith(".glb")) return "model/gltf-binary";
        return "application/octet-stream";
    }

    java.io.File packDir() { return new java.io.File(c.getFilesDir(), "pack"); }
    private static void wipe(java.io.File d) {
        java.io.File[] l = d.listFiles();
        if (l != null) for (java.io.File f : l) { if (f.isDirectory()) wipe(f); f.delete(); }
        d.delete();
    }
    /** Fetches the house from Home Assistant (signed paths made by the page) and swaps it in only when all of it is right. */
    private void fetchPack(String ver, String sha, String[] paths) {
        java.io.File tmp = new java.io.File(c.getCacheDir(), "pack.zip"), fresh = new java.io.File(c.getFilesDir(), "pack.new");
        try {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("SHA-256");
            try (java.io.OutputStream o = new java.io.FileOutputStream(tmp)) {
                for (String p : paths) {
                    if (!p.startsWith("/media/local/")) throw new java.io.IOException("path");
                    java.net.HttpURLConnection h = (java.net.HttpURLConnection) new java.net.URL(base + p).openConnection();
                    h.setConnectTimeout(15000); h.setReadTimeout(60000); h.setInstanceFollowRedirects(false);
                    try {
                        if (h.getResponseCode() != 200) throw new java.io.IOException("Home Assistant answered " + h.getResponseCode());
                        try (java.io.InputStream i = h.getInputStream()) { byte[] x = new byte[65536]; for (int n; (n = i.read(x)) > 0; ) { o.write(x, 0, n); md.update(x, 0, n); } }
                    } finally { h.disconnect(); }
                }
            }
            StringBuilder hex = new StringBuilder(); for (byte b : md.digest()) hex.append(String.format("%02x", b));
            if (!hex.toString().equals(sha)) throw new java.io.IOException("the files did not arrive whole");
            wipe(fresh); if (!fresh.mkdirs()) throw new java.io.IOException("no room");
            long total = 0;
            try (java.util.zip.ZipInputStream z = new java.util.zip.ZipInputStream(new java.io.FileInputStream(tmp))) {
                for (java.util.zip.ZipEntry e; (e = z.getNextEntry()) != null; ) {
                    String n = e.getName();
                    if (e.isDirectory() || !n.matches("[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}")) throw new java.io.IOException("name");   // flat, plain names only
                    try (java.io.OutputStream o = new java.io.FileOutputStream(new java.io.File(fresh, n))) {
                        byte[] x = new byte[65536]; for (int k; (k = z.read(x)) > 0; ) { total += k; if (total > 300L * 1024 * 1024) throw new java.io.IOException("too big"); o.write(x, 0, k); }
                    }
                }
            }
            if (!new java.io.File(fresh, "config.json").exists()) throw new java.io.IOException("no house in it");
            wipe(packDir()); if (!fresh.renameTo(packDir())) throw new java.io.IOException("could not keep it");
            // the address he typed is not needed once the house says where home and outside are
            try (java.io.InputStream i = new java.io.FileInputStream(new java.io.File(packDir(), "config.json"))) {
                java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream(); byte[] x = new byte[8192]; for (int n; (n = i.read(x)) > 0; ) b.write(x, 0, n);
                JSONObject j = new JSONObject(b.toString("UTF-8")); String t = prefs.getString("ha", "");
                if (t.equals(j.optString("address")) || t.equals(j.optString("away"))) prefs.edit().putString("ha", "").commit();
            } catch (Exception ignored) { }
            prefs.edit().putString("p_pack", ver).commit();
            js("onPack", "ok");
        } catch (Exception e) {
            wipe(fresh); js("onPack", "fail:" + e.getMessage());
        } finally { tmp.delete(); packing = false; }
    }

    private final class Tv {
        /** The house: fetch it (ver, sha256 of the whole, signed paths as a JSON list), or wipe it from this device. */
        @JavascriptInterface public void pack(String ver, String sha, String pathsJson) {
            if (packing) return; packing = true;
            new Thread(() -> {
                try { org.json.JSONArray a = new org.json.JSONArray(pathsJson); String[] p = new String[a.length()]; for (int k = 0; k < p.length; k++) p[k] = a.getString(k); fetchPack(ver, sha, p); }
                catch (Exception e) { packing = false; js("onPack", "fail:list"); }
            }).start();
        }
        @JavascriptInterface public void packClear() {   // signed out: nothing of the house stays here; the sign-in page stays on the same Home Assistant
            wipe(packDir()); prefs.edit().remove("p_pack").remove("p_cars").putString("ha", NOWHERE.equals(base) ? "" : base).commit();
        }
        @JavascriptInterface public void reload() { ui.post(House.this::open); }
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }
        /** Look for a newer app now. The page hears the answer in onUpdate(...). */
        @JavascriptInterface public void update() { updater.check(); }
        /** Install the update that is ready (the owner pressed the button). */
        @JavascriptInterface public void install() { updater.install(false); }
        @JavascriptInterface public String get(String k) { return prefs.getString("p_" + k, ""); }
        @JavascriptInterface public void set(String k, String v) {
            if (v == null || v.isEmpty()) prefs.edit().remove("p_" + k).apply(); else prefs.edit().putString("p_" + k, v).apply();
        }
        /** Remember the Home Assistant address and open the page again under it. */
        @JavascriptInterface public void useAddress(String url) {
            boolean none = url == null || url.isEmpty();
            prefs.edit().putString("ha", none ? "" : url).putBoolean("another", none).commit();
            ui.post(House.this::open);
        }
        /** No answer: maybe the device moved between home and outside. */
        @JavascriptInterface public void again() { open(false); }
        @JavascriptInterface public boolean isTv() {
            android.content.pm.PackageManager p = c.getPackageManager();
            return p.hasSystemFeature("android.software.leanback") || p.hasSystemFeature("amazon.hardware.fire_tv");
        }
        /** Look for Home Assistant on the home network. */
        @JavascriptInterface public void find() { ui.post(House.this::look); }

        @JavascriptInterface public boolean isSaver() {
            String s = Settings.Secure.getString(c.getContentResolver(), "screensaver_components");
            return s != null && s.contains(c.getPackageName());
        }
        /** Make this the screensaver, or put the old one back. The TV asks the owner to allow it. */
        @JavascriptInterface public void saver(boolean on) {
            new Thread(() -> {
                String mine = new ComponentName(c, HouseDream.class).flattenToString();
                String now = Settings.Secure.getString(c.getContentResolver(), "screensaver_components");
                String to = on ? mine : prefs.getString("oldSaver", "");
                if (on && now != null && !now.contains(c.getPackageName())) prefs.edit().putString("oldSaver", now).commit();
                // only a plain component name ever reaches the shell
                if (!to.matches("[A-Za-z0-9_.$/,]*")) { js("onSaver", "bad"); return; }
                String cmd = (to.isEmpty() ? "settings delete secure screensaver_components"
                        : "settings put secure screensaver_components " + to.replace("$", "\\$"))
                        + "; settings put secure screensaver_enabled 1";
                String err = "";
                Adb adb = new Adb(c); String said = "";
                try { said = adb.run(cmd, () -> js("onSaver", "ask")); }
                catch (Exception e) { err = e.getMessage() != null ? e.getMessage() : (e instanceof java.io.EOFException ? "closed" : e.getClass().getSimpleName()) + " at " + adb.stage; }
                if (err.isEmpty()) err = "the TV said: " + said.trim().replaceAll("[^A-Za-z0-9 .,:_/-]", " ");
                if (err.length() > 120) err = err.substring(0, 120);
                js("onSaver", isSaver() == on ? "ok" : "fail:" + err);
            }).start();
        }
    }

    private void look() {
        stopLooking();
        try {
            WifiManager w = (WifiManager) c.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            lock = w.createMulticastLock("house"); lock.acquire();
        } catch (Exception ignored) { }
        nsd = (NsdManager) c.getSystemService(Context.NSD_SERVICE);
        looking = new NsdManager.DiscoveryListener() {
            public void onStartDiscoveryFailed(String t, int e) { js("onFound", ""); }
            public void onStopDiscoveryFailed(String t, int e) { }
            public void onDiscoveryStarted(String t) { }
            public void onDiscoveryStopped(String t) { }
            public void onServiceLost(NsdServiceInfo i) { }
            public void onServiceFound(NsdServiceInfo i) {
                nsd.resolveService(i, new NsdManager.ResolveListener() {
                    public void onResolveFailed(NsdServiceInfo x, int e) { }
                    public void onServiceResolved(NsdServiceInfo x) {
                        if (x.getHost() instanceof Inet4Address) js("onFound", "http://" + x.getHost().getHostAddress() + ":" + x.getPort());
                    }
                });
            }
        };
        try { nsd.discoverServices("_home-assistant._tcp", NsdManager.PROTOCOL_DNS_SD, looking); } catch (Exception e) { js("onFound", ""); }
    }
}
