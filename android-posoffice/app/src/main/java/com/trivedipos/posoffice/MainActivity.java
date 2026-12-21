package com.trivedipos.posoffice;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.regex.Pattern;

/**
 * Store POS Back Office for Android: a full-screen dark WebView around https://trivedipos.com/pos/ (the web back office, which shows its phone layout on a narrow screen).
 * Copied from the Hotel Desk app's pattern: stays signed in with the Trivedi account (the sign-in cookie is kept in the app's private storage, never the password),
 * the Back button, file downloads (Excel / PDF / CSV), pull to refresh, and notifications. The page side is described in android-posoffice/README.md.
 */
public class MainActivity extends Activity {
    static final String APP_URL = "https://trivedipos.com/pos/";
    static final String OFFLINE_URL = "file:///android_asset/offline.html";
    static final String BASE_HOST = "trivedipos.com";
    static final int REQ_FILE = 2, REQ_NOTIF = 6;
    static final String PREFS = "posoffice_app", KEY_SESSION = "session", EXTRA_URL = "openUrl";
    static final Pattern SESSION_RE = Pattern.compile("[a-f0-9]{64}");
    static final int BG = 0xFF0B1424;
    static final long MAX_BLOB = 30L * 1024 * 1024;
    private static volatile MainActivity live;   // for PushService: a new Firebase token is passed to the open page

    private WebView web;
    private SwipeRefreshLayout refresh;
    private SharedPreferences prefs;
    private Handler ui;
    private volatile String curUrl = "";   // page now showing; the bridge only answers our own pages
    private volatile boolean atTop = true;   // the page tells us when its list is scrolled to the top (pull to refresh only then)
    private boolean triedCache = false;
    private ValueCallback<Uri[]> fileCb;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ui = new Handler(Looper.getMainLooper());
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                int l, t, r, bt;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    l = i.left; t = i.top; r = i.right; bt = i.bottom;
                } else {
                    l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); bt = in.getSystemWindowInsetBottom();
                }
                v.setPadding(l, t, r, bt);
                return in;
            }
        });

        web = new WebView(this);
        web.setBackgroundColor(BG);
        refresh = new SwipeRefreshLayout(this);
        refresh.setColorSchemeColors(0xFF7CC0FF);
        refresh.setProgressBackgroundColorSchemeColor(0xFF16253F);
        refresh.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        refresh.setOnChildScrollUpCallback(new SwipeRefreshLayout.OnChildScrollUpCallback() {
            @Override public boolean canChildScrollUp(SwipeRefreshLayout parent, View child) { return !atTop || web.getScrollY() > 0; }
        });
        refresh.setOnRefreshListener(new SwipeRefreshLayout.OnRefreshListener() {
            @Override public void onRefresh() { doRefresh(); }
        });
        root.addView(refresh, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " StorePosOfficeAndroid/" + versionName());

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "PosAndroid");
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String ua, String cd, String mime, long len) { startDownload(url, ua, cd, mime); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) { return showChooser(cb, p); }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                String sc = u.getScheme() == null ? "" : u.getScheme();
                if (sc.equals("about") || sc.equals("blob") || sc.equals("data")) return false;
                if (sc.equals("file")) return !OFFLINE_URL.equals(u.toString());
                if (sc.equals("https") && isOurHost(u.getHost())) { triedCache = false; return false; }
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (!req.isForMainFrame()) return;
                if (!triedCache && !isOnline() && req.getUrl() != null && "https".equals(req.getUrl().getScheme())) {   // no internet: try the phone's saved copy of the page once
                    triedCache = true;
                    view.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
                    view.loadUrl(req.getUrl().toString());
                    return;
                }
                view.loadUrl(OFFLINE_URL);
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { curUrl = url == null ? "" : url; atTop = true; }
            @Override public void onPageFinished(WebView view, String url) {
                curUrl = url == null ? "" : url;
                if (curUrl.startsWith("https://")) { view.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); if (isOnline()) triedCache = false; saveSession(); }
                refresh.setRefreshing(false);
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, android.webkit.WebResourceResponse resp) {
                if (req.isForMainFrame() && resp != null && resp.getStatusCode() >= 500) view.loadUrl(OFFLINE_URL);   // the server was busy: show "Try again"
            }
        });

        restoreSessionCookie();
        web.loadUrl(startUrl(getIntent()));
        live = this;
        startPush();
    }

    // ---------------------------------------------------------------- notifications (Firebase; silent when the build has no google-services.json)

    private void startPush() {
        try {
            if (com.google.firebase.FirebaseApp.getApps(this).isEmpty() && com.google.firebase.FirebaseApp.initializeApp(this) == null) return;
            PushService.channels(this);
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t -> {
                if (t == null || t.isEmpty()) return;
                prefs.edit().putString(PushService.KEY_TOKEN, t).apply();
                tokenChanged(t);
            });
        } catch (Throwable ignored) { /* no notifications on this phone */ }
    }

    static void tokenChanged(final String t) {
        final MainActivity a = live; if (a == null || a.web == null) return;
        a.ui.post(new Runnable() { @Override public void run() {
            if (!a.trustedPage()) return;
            a.web.evaluateJavascript("try{window.chAppToken&&window.chAppToken(" + JSONObject.quote(t) + ")}catch(e){}", null);
        } });
    }

    private boolean isOnline() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            android.net.NetworkInfo ni = cm == null ? null : cm.getActiveNetworkInfo();
            return ni != null && ni.isConnected();
        } catch (Throwable e) { return true; }
    }

    static boolean isOurHost(String h) { return h != null && (h.equals(BASE_HOST) || h.endsWith("." + BASE_HOST)); }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1.0.0"; }
    }

    private String startUrl(Intent i) {
        String u = i == null ? null : PushService.safeUrl(i.getStringExtra(EXTRA_URL));
        return u != null ? "https://" + BASE_HOST + u : APP_URL;
    }

    // ---------------------------------------------------------------- lifecycle, refresh, back

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); }

    @Override protected void onPause() { saveSession(); CookieManager.getInstance().flush(); web.onPause(); super.onPause(); }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        restoreSessionCookie();
        if (curUrl.startsWith("file:")) web.loadUrl(APP_URL);   // came back from the offline page: try again
    }

    @Override protected void onDestroy() {
        if (live == this) live = null;
        try { web.destroy(); } catch (Exception ignored) { }
        super.onDestroy();
    }

    /** Pull to refresh: the page re-reads the store data (window.boRefresh). If the page is not there (offline page, sign-in page) the page is reloaded. */
    private void doRefresh() {
        web.evaluateJavascript("(function(){try{return window.boRefresh?(window.boRefresh(),true):false}catch(e){return false}})()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if (!"true".equals(v)) web.reload();
                ui.postDelayed(new Runnable() { @Override public void run() { refresh.setRefreshing(false); } }, "true".equals(v) ? 900 : 4000);
            }
        });
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(){try{return window.posAndroidBack ? !!window.posAndroidBack() : false;}catch(e){return false;}})()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if ("true".equals(v)) return;
                if (web.canGoBack()) web.goBack(); else finish();
            }
        });
    }

    // ---------------------------------------------------------------- JavaScript bridge (only our own /pos pages may use it)

    public class Bridge {
        @JavascriptInterface public String getVersion() { return versionName(); }

        @JavascriptInterface public String getPushToken() { return trustedPage() ? prefs.getString(PushService.KEY_TOKEN, "") : ""; }

        /** The page tells us whether its list is scrolled to the top, so pull to refresh does not fight with scrolling. */
        @JavascriptInterface public void setAtTop(boolean top) { atTop = top; }

        /** A download the page made in memory (CSV / Excel / PDF from Reports): the page hands over the bytes, we put the file into Downloads. */
        @JavascriptInterface public void saveBlob(String base64, String mime, String name) {
            if (!trustedPage() || base64 == null) return;
            if (base64.length() > MAX_BLOB * 4 / 3) { toast("That file is too big to save here."); return; }
            try { saveToDownloads(Base64.decode(base64, Base64.DEFAULT), mime, name); } catch (Throwable e) { toast("Could not save the file."); }
        }
    }

    private void toast(final String m) { ui.post(new Runnable() { @Override public void run() { Toast.makeText(MainActivity.this, m, Toast.LENGTH_LONG).show(); } }); }

    /** Only our own Back Office pages may use the bridge. */
    private boolean trustedPage() {
        try {
            Uri u = Uri.parse(curUrl); String p = u.getPath();
            return "https".equals(u.getScheme()) && isOurHost(u.getHost()) && p != null && (p.equals("/pos") || p.startsWith("/pos/"));
        } catch (Exception e) { return false; }
    }

    // ---------------------------------------------------------------- stay signed in (the Trivedi account cookie ld_s)

    private String readCookie(String name) {
        String ck = CookieManager.getInstance().getCookie("https://" + BASE_HOST + "/");
        if (ck == null) return null;
        for (String part : ck.split(";")) {
            part = part.trim();
            if (part.startsWith(name + "=")) { String v = part.substring(name.length() + 1); if (SESSION_RE.matcher(v).matches()) return v; }
        }
        return null;
    }

    /** Keeps the sign-in cookie (also used by the home-screen widget). After a sign-out the cookie is gone, so the saved copy is forgotten too. */
    private void saveSession() {
        try {
            String t = readCookie("ld_s");
            if (t != null) prefs.edit().putString(KEY_SESSION, t).apply();
            else if (curUrl.startsWith("https://") && !curUrl.contains("/books/login") && !curUrl.contains("/signin")) prefs.edit().remove(KEY_SESSION).apply();
        } catch (Throwable ignored) { }
    }

    /** Puts the saved sign-in back into the web view's cookie jar if the web view lost it. */
    private void restoreSessionCookie() {
        try {
            String t = prefs.getString(KEY_SESSION, "");
            if (t != null && SESSION_RE.matcher(t).matches() && readCookie("ld_s") == null) {
                CookieManager cm = CookieManager.getInstance();
                cm.setCookie("https://" + BASE_HOST + "/", "ld_s=" + t + "; Path=/; Max-Age=" + (30 * 86400) + "; Secure; HttpOnly; SameSite=Strict");
                cm.flush();
            }
        } catch (Throwable ignored) { }
    }

    // ---------------------------------------------------------------- downloads

    private void startDownload(String url, String ua, String cd, String mime) {
        if (url == null) return;
        String fn = URLUtil.guessFileName(url, cd, mime);
        if (url.startsWith("blob:")) {   // made in the page's memory: ask the page for the bytes
            String js = "(function(u,m,n){try{fetch(u).then(function(r){return r.blob()}).then(function(b){var f=new FileReader();f.onloadend=function(){try{PosAndroid.saveBlob(String(f.result).split(',')[1]||'',m,n)}catch(e){}};f.readAsDataURL(b)})}catch(e){}})("
                    + JSONObject.quote(url) + "," + JSONObject.quote(mime == null ? "" : mime) + "," + JSONObject.quote(fn) + ")";
            web.evaluateJavascript(js, null);
            return;
        }
        if (!url.startsWith("http")) { Toast.makeText(this, "This download can't be saved here.", Toast.LENGTH_LONG).show(); return; }
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            r.setMimeType(mime);
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) r.addRequestHeader("Cookie", ck);
            if (ua != null) r.addRequestHeader("User-Agent", ua);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fn);
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(r);
            Toast.makeText(this, "Downloading " + fn, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Download failed.", Toast.LENGTH_LONG).show();
        }
    }

    private void saveToDownloads(byte[] data, String mime, String name) throws Exception {
        String fn = (name == null || name.isEmpty() ? "report" : name).replaceAll("[^A-Za-z0-9._ -]", "_");
        if (fn.length() > 80) fn = fn.substring(fn.length() - 80);
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.Downloads.DISPLAY_NAME, fn);
            if (mime != null && !mime.isEmpty()) cv.put(MediaStore.Downloads.MIME_TYPE, mime);
            cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (u == null) throw new Exception("no file");
            try (OutputStream o = getContentResolver().openOutputStream(u)) { o.write(data); }
        } else {
            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS); dir.mkdirs();
            try (FileOutputStream o = new FileOutputStream(new File(dir, fn))) { o.write(data); }
        }
        toast("Saved to Downloads: " + fn);
    }

    // ---------------------------------------------------------------- file chooser (Settings > Import)

    private boolean showChooser(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        try {
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            String[] types = p == null ? null : p.getAcceptTypes();
            if (types != null && types.length == 1 && types[0] != null && !types[0].isEmpty() && types[0].contains("/")) i.setType(types[0]);
            startActivityForResult(i, REQ_FILE);
            return true;
        } catch (Throwable e) { fileCb.onReceiveValue(null); fileCb = null; return false; }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req != REQ_FILE || fileCb == null) return;
        Uri[] r = null;
        if (res == RESULT_OK && data != null && data.getData() != null) r = new Uri[]{data.getData()};
        fileCb.onReceiveValue(r); fileCb = null;
    }
}
