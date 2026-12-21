package com.trivedipos.hoteldesk;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.KeyguardManager;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import com.google.android.gms.tasks.OnCanceledListener;
import com.google.android.gms.tasks.OnFailureListener;
import com.google.android.gms.tasks.OnSuccessListener;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanner;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

/**
 * Hotel Desk for Android: a full-screen WebView around https://trivedipos.com/hotel/ plus a few native helpers
 * (stay signed in, fingerprint / face lock, ID barcode scanner, camera / file picker, back button).
 * The JavaScript side is described in android-hotel/README.md.
 */
public class MainActivity extends Activity {
    static final String APP_URL = "https://trivedipos.com/hotel/";
    static final String OFFLINE_URL = "file:///android_asset/offline.html";
    static final String BASE_HOST = "trivedipos.com";
    private boolean cameraDirect = false;   // the last picker was the camera itself (not the Camera / Files chooser)
    static final int REQ_FILE = 2, REQ_CAM_WEB = 3, REQ_CAM_CHOOSER = 4, REQ_UNLOCK = 5, REQ_NOTIF = 6;
    static final String PREFS = "hoteldesk_app", KEY_SESSION = "session", KEY_LD = "ld_session", KEY_LOCK = "applock", EXTRA_OPEN = "open", EXTRA_URL = "openUrl";
    private static volatile MainActivity live;   // for PushService: a new Firebase token is passed to the open page
    static final Pattern SESSION_RE = Pattern.compile("[a-f0-9]{64}");
    static final long RELOCK_AFTER_MS = 2 * 60_000L;   // app lock: ask again after this long in the background
    static final long PICKER_GRACE_MS = 5 * 60_000L;   // ...but not while a picker / camera / scanner we opened is on top
    static final int BG = 0xFF0B1424;

    private WebView web;
    private FrameLayout rootView;
    private SharedPreferences prefs;
    private volatile String curUrl = "";   // page now showing (UI thread writes); the bridge only answers our own Hotel Desk pages
    private Handler ui;

    // web file chooser
    private ValueCallback<Uri[]> fileCb;
    private File cameraFile;
    private WebChromeClient.FileChooserParams pendingParams;

    // web camera permission
    private PermissionRequest pendingPerm;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ui = new Handler(Looper.getMainLooper());
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);

        FrameLayout root = new FrameLayout(this);
        rootView = root;
        root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                int l, t, r, bt;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    l = i.left; t = i.top; r = i.right; bt = i.bottom;
                } else {
                    l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop();
                    r = in.getSystemWindowInsetRight(); bt = in.getSystemWindowInsetBottom();
                }
                v.setPadding(l, t, r, bt);
                return in;
            }
        });

        web = new WebView(this);
        web.setBackgroundColor(BG);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        // Offline (Dec 20 2026): the page keeps its app files in a service worker (hotel/app/sw.js) and its last saved copy in IndexedDB (DOM storage, on above).
        // Service workers run in a WebView by default on Android 7+; this only says how they may read the network and files.
        try {
            android.webkit.ServiceWorkerWebSettings sw = android.webkit.ServiceWorkerController.getInstance().getServiceWorkerWebSettings();
            sw.setCacheMode(WebSettings.LOAD_DEFAULT);
            sw.setAllowContentAccess(false);
            sw.setAllowFileAccess(false);
        } catch (Throwable ignored) { /* the app still works online */ }
        s.setUserAgentString(s.getUserAgentString() + " HotelDeskAndroid/" + versionName());

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(web, true);

        web.addJavascriptInterface(new Bridge(), "HotelAndroid");
        web.setDownloadListener(new DownloadListener() {
            @Override public void onDownloadStart(String url, String ua, String cd, String mime, long len) { startDownload(url, ua, cd, mime); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(final PermissionRequest req) { handleWebPermission(req); }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) { if (pendingPerm == req) pendingPerm = null; }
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
                // No internet and the service worker could not answer: try the phone's own saved copy of the page once, then show the plain offline page.
                if (!triedCache && !isOnline() && req.getUrl() != null && "https".equals(req.getUrl().getScheme())) {
                    triedCache = true;
                    view.getSettings().setCacheMode(WebSettings.LOAD_CACHE_ELSE_NETWORK);
                    view.loadUrl(req.getUrl().toString());
                    return;
                }
                view.loadUrl(OFFLINE_URL);
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) { curUrl = url == null ? "" : url; }
            @Override public void onPageFinished(WebView view, String url) {
                curUrl = url == null ? "" : url; CookieManager.getInstance().flush();
                if (curUrl.startsWith("https://")) { view.getSettings().setCacheMode(WebSettings.LOAD_DEFAULT); if (isOnline()) triedCache = false; }   // the saved-copy mode is only for loading the page itself
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, android.webkit.WebResourceResponse resp) {
                // The server was busy (5xx) for the main page: show "Try again" instead of a blank or login-looking page.
                if (req.isForMainFrame() && resp != null && resp.getStatusCode() >= 500) view.loadUrl(OFFLINE_URL);
            }
        });

        restoreSessionCookie();
        if (lockEnabled()) { locked = true; autoPrompt = true; showCover(true); }
        web.loadUrl(startUrl(getIntent()));   // tapped a Staff Chat or hotel notification, or the home-screen widget: open that screen
        live = this;
        startPush();
    }

    // ---------------------------------------------------------------- Staff Chat notifications (Firebase; owner, Dec 7 2026)

    // Only when the build had the Firebase settings (google-services.json from the GitHub secret): otherwise the app works as before, without them.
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
            a.web.evaluateJavascript("try{window.chAppToken&&window.chAppToken(" + org.json.JSONObject.quote(t) + ")}catch(e){}", null);
        } });
    }

    private boolean triedCache = false;

    private boolean isOnline() {
        try {
            android.net.ConnectivityManager cm = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            android.net.NetworkInfo ni = cm == null ? null : cm.getActiveNetworkInfo();
            return ni != null && ni.isConnected();
        } catch (Throwable e) { return true; }
    }

    static boolean isOurHost(String h) {
        return h != null && (h.equals(BASE_HOST) || h.endsWith("." + BASE_HOST));
    }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1.0.0"; }
    }

    // ---------------------------------------------------------------- lifecycle

    /** Where the page starts: the chat after a notification tap, a hotel's arrivals after a widget tap (see WidgetData.openUrl), else Home. */
    private String startUrl(Intent i) {
        if (i == null) return APP_URL;
        String open = i.getStringExtra(EXTRA_OPEN);
        if ("chat".equals(open)) return APP_URL + "#chat";
        if ("arrivals".equals(open)) return WidgetData.openUrl(APP_URL, i.getStringExtra("hotel"), System.currentTimeMillis());
        if ("widget".equals(open)) return WidgetData.openUrl(APP_URL, i.getStringExtra("hotel"), System.currentTimeMillis(), i.getStringExtra("to"));   // a tapped widget number
        String go = goRoute(i);
        return go != null ? APP_URL + "#go=" + go : APP_URL;
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (i != null && "chat".equals(i.getStringExtra(EXTRA_OPEN))) web.evaluateJavascript("try{window.chOpenFromApp&&window.chOpenFromApp()}catch(e){}", null);
        if (i != null && ("arrivals".equals(i.getStringExtra(EXTRA_OPEN)) || "widget".equals(i.getStringExtra(EXTRA_OPEN)))) web.loadUrl(startUrl(i));   // the widget: open that hotel on its arrivals
        String go = goRoute(i);
        if (go != null) web.evaluateJavascript("try{window.pnOpenRoute&&window.pnOpenRoute(" + org.json.JSONObject.quote(go) + ")}catch(e){}", null);
    }

    // A hotel notification carries "/hotel/#go=<hotel id>/<screen>" (PushService.safeUrl checked it). Returns the part after "#go=" or null.
    private static String goRoute(Intent i) {
        if (i == null || !"url".equals(i.getStringExtra(EXTRA_OPEN))) return null;
        String u = PushService.safeUrl(i.getStringExtra(EXTRA_URL)); int k = u == null ? -1 : u.indexOf("#go=");
        return k < 0 ? null : u.substring(k + 4);
    }

    @Override protected void onPause() {
        PushService.inFront = false;
        CookieManager.getInstance().flush();
        // App lock: hide the page right away so the recent-apps picture shows the lock screen, not the guests.
        if (lockEnabled()) {
            pausedAt = SystemClock.elapsedRealtime();
            if (cover == null) showCover(false);
            if (Build.VERSION.SDK_INT >= 33) { try { setRecentsScreenshotEnabled(false); } catch (Throwable ignored) { } }
        }
        web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        PushService.inFront = true;
        web.onResume();
        restoreSessionCookie();
        if (Build.VERSION.SDK_INT >= 33) { try { setRecentsScreenshotEnabled(true); } catch (Throwable ignored) { } }
        if (!lockEnabled()) {                      // lock is off (or the phone no longer has a screen lock): never lock anyone out
            locked = false; removeCover();
        } else if (cover != null && !locked) {     // we only covered the page on pause: lock again only after a longer absence
            long away = SystemClock.elapsedRealtime() - pausedAt;
            boolean exempt = pickerOpen && away < PICKER_GRACE_MS;
            if (away > RELOCK_AFTER_MS && !exempt) { locked = true; autoPrompt = true; updateCover(); }
            else removeCover();
        }
        pickerOpen = false;
        if (locked && autoPrompt && !authBusy) promptUnlock();
    }

    /** Screens we open and expect an answer from (file / photo picker, camera, ID scanner) must not count as "left the app". */
    @Override public void startActivityForResult(Intent i, int code, Bundle opts) {
        if (code >= 0) pickerOpen = true;
        super.startActivityForResult(i, code, opts);
    }

    @Override protected void onDestroy() {
        if (live == this) live = null;
        try { web.destroy(); } catch (Exception ignored) { }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (locked) { moveTaskToBack(true); return; }
        web.evaluateJavascript("(function(){try{return window.hotelAndroidBack ? !!window.hotelAndroidBack() : false;}catch(e){return false;}})()", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if ("true".equals(v)) return;
                if (web.canGoBack()) web.goBack(); else finish();
            }
        });
    }

    // ---------------------------------------------------------------- JavaScript bridge

    private void jsScan(String text, String error) {
        final String js = "window.hotelAndroidScan && window.hotelAndroidScan(" + JSONObject.quote(text == null ? "" : text) + "," + JSONObject.quote(error == null ? "" : error) + ")";
        ui.post(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
    }

    public class Bridge {
        @JavascriptInterface
        public String getVersion() { return versionName(); }

        /** Video calls: this version of the app can hand the microphone to the page (call.js looks for this). */
        @JavascriptInterface
        public boolean micOk() { return true; }

        @JavascriptInterface
        public String getPushToken() { return trustedPage() ? prefs.getString(PushService.KEY_TOKEN, "") : ""; }

        /** Print (Dec 8): the web view has no window.print() of its own, so the page asks the app. Android's print screen opens
         *  (any printer the phone knows, or Save as PDF). The page has already put the report into its #print area; the print style shows only that. */
        @JavascriptInterface
        public void print() {
            if (!trustedPage()) return;
            runOnUiThread(() -> {
                try {
                    PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (pm == null) return;
                    String job = "Hotel Desk";
                    PrintDocumentAdapter ad = web.createPrintDocumentAdapter(job);
                    pm.print(job, ad, new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.NA_LETTER).build());
                } catch (Throwable ignored) { }
            });
        }

        // ---- stay signed in: the Hotel Desk session cookie (hd_s) is kept in the app's private storage. The password is never stored. ----
        @JavascriptInterface
        public void saveSession() {
            if (!trustedPage()) return;
            try {
                String t = readSessionCookie();
                if (t != null) prefs.edit().putString(KEY_SESSION, t).apply();
                String ld = readCookie("ld_s");   // the Trivedi account too, so Ledger Desk / PdfStudio from the Apps button don't ask to sign in again (Dec 8)
                if (ld != null) prefs.edit().putString(KEY_LD, ld).apply();
            } catch (Throwable ignored) { }
        }

        @JavascriptInterface
        public void clearSession() {
            if (!trustedPage()) return;
            prefs.edit().remove(KEY_SESSION).remove(KEY_LD).apply();
        }

        // ---- app lock (fingerprint / face / phone PIN) ----
        /** "ok" = can be turned on, "none" = the phone has no screen lock / fingerprint set up, "unavailable" = this phone cannot do it. */
        @JavascriptInterface
        public String biometricStatus() { return lockStatus(); }

        @JavascriptInterface
        public void setAppLock(final boolean on) {
            if (!trustedPage()) return;
            if (on && !"ok".equals(lockStatus())) return;
            prefs.edit().putBoolean(KEY_LOCK, on).apply();
            if (!on) ui.post(new Runnable() { @Override public void run() { locked = false; autoPrompt = false; removeCover(); } });
        }

        @JavascriptInterface
        public boolean getAppLock() { return prefs.getBoolean(KEY_LOCK, false) && "ok".equals(lockStatus()); }

        // ---- ID barcode scanner ----
        @JavascriptInterface
        public void scanId() {
            if (!trustedPage()) { jsScan("", "The scanner is not allowed on this page."); return; }
            ui.post(new Runnable() { @Override public void run() { startScan(); } });
        }

        // ---- tablet check-in kiosk (Dec 20 2026): keeps the screen on, and (pin = true) pins the app so the guest cannot leave it with Home / Recents.
        //      Android asks the person at the tablet to confirm the pinning once. Turned off again by kioskMode(false, false) after a manager PIN. ----
        @JavascriptInterface
        public void kioskMode(final boolean on, final boolean pin) {
            if (!trustedPage()) return;
            ui.post(new Runnable() { @Override public void run() {
                try {
                    if (on) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    if (Build.VERSION.SDK_INT >= 21) { if (on && pin) startLockTask(); else if (!on) stopLockTask(); }
                } catch (Throwable ignored) { }   // a tablet that refuses pinning still runs the kiosk page
            } });
        }

        // ---- card terminal (PAX A35 on the same Wi-Fi, POSLink over TCP; see PaxLink.java). Each call takes a JSON text
        //      {"ecr","ip","port","version","timeoutSec","cents","tranNo"}; the answer comes back through window.hotelCardResult(json). ----
        @JavascriptInterface public void cardSale(String json) { cardRun("sale", json); }
        @JavascriptInterface public void cardRefund(String json) { cardRun("refund", json); }
        @JavascriptInterface public void cardVoid(String json) { cardRun("void", json); }
        @JavascriptInterface public void cardTest(String json) { cardRun("test", json); }
        @JavascriptInterface public void cardBatch(String json) { cardRun("batch", json); }
        @JavascriptInterface public void cardCancel(String json) { cardRun("cancel", json); }
        @JavascriptInterface public void cardLookup(String json) { cardRun("lookup", json); }
    }

    private final ExecutorService cardPool = Executors.newCachedThreadPool();

    /** Runs one card request on a background thread and sends only the safe answer (PaxLink.Res) back to the page. */
    private void cardRun(final String op, String json) {
        final PaxLink.Req q = new PaxLink.Req();
        q.op = op;
        try {
            if (!trustedPage()) { cardAnswer(op, "", errorRes(op, "", "The card terminal is not allowed on this page.")); return; }
            JSONObject j = new JSONObject(json == null ? "{}" : json);
            q.ecr = j.optString("ecr", ""); q.ip = j.optString("ip", ""); q.port = j.optInt("port", 10009); q.version = j.optString("version", "1.28");
            q.timeoutSec = j.optInt("timeoutSec", 300); q.cents = j.optLong("cents", 0); q.tranNo = j.optString("tranNo", "");
        } catch (Throwable e) { cardAnswer(op, "", errorRes(op, "", "The card request was not understood.")); return; }
        if (locked) { cardAnswer(op, q.ecr, errorRes(op, q.ecr, "Unlock the app first.")); return; }
        cardPool.execute(new Runnable() {
            @Override public void run() {
                PaxLink.Res r;
                try { r = PaxLink.run(q); }
                catch (Throwable e) { r = errorRes(op, q.ecr, "The card request failed."); }
                cardAnswer(op, q.ecr, r);
            }
        });
    }

    private static PaxLink.Res errorRes(String op, String ecr, String message) {
        PaxLink.Res r = new PaxLink.Res(); r.op = op; r.ecr = ecr; r.status = "error"; r.message = message; return r;
    }

    /** window.hotelCardResult('{"ecr":..,"op":..,"result":{...}}'): only the fields Hotel Desk needs, never a card number. */
    private void cardAnswer(String op, String ecr, PaxLink.Res r) {
        try {
            JSONObject o = new JSONObject();
            o.put("status", r.status); o.put("message", r.message); o.put("ecr", r.ecr); o.put("op", r.op); o.put("approvedCents", r.approvedCents);
            if (r.status.equals("approved") || r.status.equals("partial")) { o.put("brand", r.brand); o.put("last4", r.last4); o.put("entry", r.entry); o.put("authCode", r.authCode); o.put("tranNo", r.tranNo); }
            if (r.recovered) o.put("recovered", true);
            if (r.notFound) o.put("notFound", true);
            if (r.busy) o.put("busy", true);
            if (r.unreachable) o.put("unreachable", true);
            if (op.equals("batch") && r.status.equals("ok")) { o.put("batchNo", r.batchNo); o.put("batchTotalCents", r.batchTotalCents); o.put("batchCount", r.batchCount); }
            if (op.equals("test")) { o.put("model", r.model); o.put("serial", r.serial); o.put("firmware", r.firmware); }
            JSONObject m = new JSONObject();
            m.put("ecr", ecr); m.put("op", op); m.put("result", o);
            final String js = "window.hotelCardResult && window.hotelCardResult(" + JSONObject.quote(m.toString()) + ")";
            ui.post(new Runnable() { @Override public void run() { web.evaluateJavascript(js, null); } });
        } catch (Throwable ignored) { }
    }

    /** Opens Google's code scanner for the PDF417 barcode on the back of a US / Canadian driver license. */
    private void startScan() {
        if (locked) { jsScan("", "Unlock the app first."); return; }
        try {
            GmsBarcodeScannerOptions opts = new GmsBarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_PDF417)
                .build();
            GmsBarcodeScanner scanner = GmsBarcodeScanning.getClient(this, opts);
            pickerOpen = true;
            scanner.startScan()
                .addOnSuccessListener(new OnSuccessListener<Barcode>() {
                    @Override public void onSuccess(Barcode code) {
                        String text = code.getRawValue();
                        if (text == null || text.length() == 0) {
                            byte[] raw = code.getRawBytes();
                            if (raw != null) text = new String(raw, StandardCharsets.ISO_8859_1);
                        }
                        if (text == null || text.length() == 0) jsScan("", "The barcode could not be read. Try again.");
                        else jsScan(text, "");
                    }
                })
                .addOnCanceledListener(new OnCanceledListener() {
                    @Override public void onCanceled() { jsScan("", "Cancelled"); }
                })
                .addOnFailureListener(new OnFailureListener() {
                    @Override public void onFailure(Exception e) {
                        String m = e == null || e.getMessage() == null ? "" : e.getMessage();
                        jsScan("", "The scanner could not start" + (m.length() > 0 ? " (" + m + ")" : "") + ". Check that Google Play services is up to date and you are online.");
                    }
                });
        } catch (Throwable e) {
            jsScan("", "The scanner could not start.");
        }
    }

    /** Only our own Hotel Desk pages may use the bridge. */
    private boolean trustedPage() {
        try {
            Uri u = Uri.parse(curUrl);
            String p = u.getPath();
            return "https".equals(u.getScheme()) && isOurHost(u.getHost()) && p != null && (p.equals("/hotel") || p.startsWith("/hotel/"));
        } catch (Exception e) { return false; }
    }

    /** The hd_s cookie the web view holds right now (the cookie is HttpOnly, so only the app, not the page, can see it), or null. */
    private String readSessionCookie() { return readCookie("hd_s"); }

    /** One of our sign-in cookies (hd_s, ld_s) as the web view holds it for the Hotel Desk address, or null. */
    private String readCookie(String name) {
        String ck = CookieManager.getInstance().getCookie(APP_URL);
        if (ck == null) return null;
        for (String part : ck.split(";")) {
            part = part.trim();
            if (part.startsWith(name + "=")) {
                String v = part.substring(name.length() + 1);
                if (SESSION_RE.matcher(v).matches()) return v;
            }
        }
        return null;
    }

    /** Puts the saved sign-in back into the web view's cookie jar if the web view lost it (same cookie the server set at sign-in). */
    private void restoreSessionCookie() {
        try {
            CookieManager cm = CookieManager.getInstance();
            String t = prefs.getString(KEY_SESSION, "");
            if (t != null && SESSION_RE.matcher(t).matches() && readSessionCookie() == null)
                cm.setCookie("https://" + BASE_HOST + "/hotel", "hd_s=" + t + "; Path=/hotel; Max-Age=" + (14 * 86400) + "; Secure; HttpOnly; SameSite=Strict");
            String ld = prefs.getString(KEY_LD, "");
            if (ld != null && SESSION_RE.matcher(ld).matches() && readCookie("ld_s") == null)
                cm.setCookie("https://" + BASE_HOST + "/", "ld_s=" + ld + "; Path=/; Max-Age=" + (30 * 86400) + "; Secure; HttpOnly; SameSite=Strict");
            cm.flush();
        } catch (Throwable ignored) { }
    }

    // ---------------------------------------------------------------- app lock

    private boolean locked;            // the person must unlock before using the app
    private boolean autoPrompt;        // open the unlock prompt by itself when the app comes to the front
    private boolean authBusy;          // an unlock prompt is on screen
    private boolean pickerOpen;        // a picker / camera / save screen opened by us is on top
    private long pausedAt;
    private View cover;
    private TextView coverMsg;
    private Button coverBtn;
    private CancellationSignal bioCancel;

    private String lockStatus() {
        try {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null) return "unavailable";
            if (Build.VERSION.SDK_INT >= 30) {
                BiometricManager bm = (BiometricManager) getSystemService(Context.BIOMETRIC_SERVICE);
                if (bm == null) return km.isDeviceSecure() ? "ok" : "none";
                int r = bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
                if (r == BiometricManager.BIOMETRIC_SUCCESS) return "ok";
                if (r == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) return "none";
                return km.isDeviceSecure() ? "ok" : "unavailable";
            }
            return km.isDeviceSecure() ? "ok" : "none";
        } catch (Throwable e) { return "unavailable"; }
    }

    /** The lock is on AND the phone can still do it (if the person removed their screen lock, we never lock them out). */
    private boolean lockEnabled() { return prefs.getBoolean(KEY_LOCK, false) && "ok".equals(lockStatus()); }

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private void showCover(boolean needAuth) {
        if (cover != null || rootView == null) return;
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(BG);
        l.setClickable(true);
        l.setFocusable(true);
        l.setPadding(dp(32), dp(32), dp(32), dp(32));
        TextView logo = new TextView(this);
        logo.setText("Hotel Desk");
        logo.setTextColor(Color.WHITE);
        logo.setTextSize(TypedValue.COMPLEX_UNIT_SP, 32);
        logo.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        logo.setGravity(Gravity.CENTER);
        TextView msg = new TextView(this);
        msg.setText("Hotel Desk is locked");
        msg.setTextColor(0xFFB8BCD0);
        msg.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        msg.setGravity(Gravity.CENTER);
        msg.setPadding(0, dp(8), 0, dp(24));
        Button b = new Button(this);
        b.setText("Unlock");
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF2F7DFF);
        bg.setCornerRadius(dp(24));
        b.setBackground(bg);
        b.setPadding(dp(40), dp(12), dp(40), dp(12));
        b.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { autoPrompt = true; setLockMessage(""); promptUnlock(); }
        });
        TextView note = new TextView(this);
        note.setTextColor(0xFFFF8A8A);
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        note.setGravity(Gravity.CENTER);
        note.setPadding(0, dp(16), 0, 0);
        LinearLayout.LayoutParams wrap = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        l.addView(logo, wrap);
        l.addView(msg, wrap);
        l.addView(b, wrap);
        l.addView(note, wrap);
        rootView.addView(l, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        cover = l; coverBtn = b; coverMsg = note;
        updateCover();
    }

    private void updateCover() {
        if (coverBtn != null) coverBtn.setVisibility(locked ? View.VISIBLE : View.INVISIBLE);
    }

    private void setLockMessage(String m) { if (coverMsg != null) coverMsg.setText(m == null ? "" : m); }

    private void removeCover() {
        if (cover != null && rootView != null) rootView.removeView(cover);
        cover = null; coverBtn = null; coverMsg = null;
    }

    private void unlock() {
        locked = false; autoPrompt = false; authBusy = false;
        removeCover();
    }

    private void promptUnlock() {
        if (!locked || authBusy) return;
        authBusy = true;
        autoPrompt = false;
        try {
            if (Build.VERSION.SDK_INT >= 28) promptBiometric();
            else promptKeyguard();
        } catch (Throwable e) {
            authBusy = false;
            setLockMessage("Could not open the unlock screen. Tap Unlock to try again.");
        }
    }

    /** Pre-Android 9: the phone's own PIN / pattern screen. */
    private void promptKeyguard() {
        KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
        Intent i = km == null ? null : km.createConfirmDeviceCredentialIntent("Unlock Hotel Desk", null);
        if (i == null) { unlock(); return; }          // no screen lock on the phone any more: nothing to ask
        startActivityForResult(i, REQ_UNLOCK);
    }

    @SuppressWarnings("deprecation")
    private void promptBiometric() {
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(this).setTitle("Unlock Hotel Desk");
        boolean negative = false;
        if (Build.VERSION.SDK_INT >= 30) {
            b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
        } else if (Build.VERSION.SDK_INT >= 29) {
            b.setDeviceCredentialAllowed(true);
        } else {
            // Android 9 cannot offer the phone PIN inside the prompt: a button hands over to the PIN screen instead.
            negative = true;
        }
        if (negative) {
            b.setNegativeButton("Use phone PIN", getMainExecutor(), new android.content.DialogInterface.OnClickListener() {
                @Override public void onClick(android.content.DialogInterface d, int w) { try { promptKeyguard(); } catch (Throwable e) { authBusy = false; } }
            });
        }
        BiometricPrompt p = b.build();
        bioCancel = new CancellationSignal();
        p.authenticate(bioCancel, getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { unlock(); }
            @Override public void onAuthenticationError(int code, CharSequence err) {
                authBusy = false;
                // 10 = person pressed Cancel / outside, 13 = negative button: stay locked and wait for the Unlock button.
                // 5 = the system closed it (app went to the background): ask again when we are back.
                if (code == 10 || code == 13) { autoPrompt = false; setLockMessage(""); }
                else if (code == 5) { autoPrompt = true; }
                else { autoPrompt = false; setLockMessage(err == null ? "" : err.toString()); }
            }
        });
    }

    // ---------------------------------------------------------------- downloads

    private void startDownload(String url, String ua, String cd, String mime) {
        if (url == null || !url.startsWith("http")) {
            Toast.makeText(this, "This download is handled inside Hotel Desk.", Toast.LENGTH_LONG).show();
            return;
        }
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            String fn = URLUtil.guessFileName(url, cd, mime);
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

    // ---------------------------------------------------------------- camera permission for the web scanner

    // The web page may ask for the camera (ID scanner, video calls) and the microphone (video calls in Staff Chat). Only our own site gets them,
    // and only what the user allowed on the phone is passed on.
    private void handleWebPermission(PermissionRequest req) {
        boolean video = false, audio = false;
        for (String r : req.getResources()) { if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) video = true; if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) audio = true; }
        if ((!video && !audio) || !isOurHost(req.getOrigin().getHost())) { req.deny(); return; }
        java.util.ArrayList<String> need = new java.util.ArrayList<>();
        if (video && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
        if (audio && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
        if (need.isEmpty()) { grantWeb(req); return; }
        if (pendingPerm != null) pendingPerm.deny();
        pendingPerm = req;
        requestPermissions(need.toArray(new String[0]), REQ_CAM_WEB);
    }

    private void grantWeb(PermissionRequest req) {
        java.util.ArrayList<String> ok = new java.util.ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) ok.add(r);
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ok.add(r);
        }
        if (ok.isEmpty()) req.deny(); else req.grant(ok.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == REQ_CAM_WEB) {
            PermissionRequest r = pendingPerm;
            pendingPerm = null;
            if (r != null) {
                try {
                    grantWeb(r);   // passes on whatever was allowed (camera, microphone or both); nothing allowed = denied
                } catch (Exception ignored) { }
            }
        } else if (code == REQ_CAM_CHOOSER) {
            WebChromeClient.FileChooserParams p = pendingParams;
            pendingParams = null;
            if (p != null) launchChooser(p, ok);
        }
    }

    // ---------------------------------------------------------------- file chooser (<input type=file>)

    private boolean showChooser(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
        fileCb = cb;
        boolean wantCamera = p.isCaptureEnabled() && acceptsImages(p.getAcceptTypes());
        if (wantCamera && getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                launchChooser(p, true);
            } else {
                pendingParams = p;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM_CHOOSER);
            }
        } else {
            launchChooser(p, false);
        }
        return true;
    }

    private static boolean acceptsImages(String[] acc) {
        if (acc == null) return false;
        for (String a : acc) {
            if (a == null) continue;
            String x = a.trim().toLowerCase(Locale.ROOT);
            if (x.startsWith("image/") || x.equals(".jpg") || x.equals(".jpeg") || x.equals(".png")) return true;
        }
        return false;
    }

    private static String toMime(String a) {
        String x = a.trim().toLowerCase(Locale.ROOT);
        if (x.length() == 0) return null;
        if (x.indexOf('/') > 0) return x;
        switch (x) {
            case ".pdf": return "application/pdf";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".png": return "image/png";
            case ".webp": return "image/webp";
            case ".gif": return "image/gif";
            case ".txt": return "text/plain";
            default: return null;
        }
    }

    private void launchChooser(WebChromeClient.FileChooserParams p, boolean withCamera) {
        try {
            ArrayList<String> mimes = new ArrayList<String>();
            String[] acc = p.getAcceptTypes();
            if (acc != null) {
                for (String a : acc) {
                    if (a == null) continue;
                    for (String part : a.split(",")) {
                        String m = toMime(part);
                        if (m != null && !mimes.contains(m)) mimes.add(m);
                    }
                }
            }
            Intent content = new Intent(Intent.ACTION_GET_CONTENT);
            content.addCategory(Intent.CATEGORY_OPENABLE);
            if (mimes.size() == 1) {
                content.setType(mimes.get(0));
            } else {
                content.setType("*/*");
                if (mimes.size() > 1) content.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
            }
            if (p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) content.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);

            Intent chooser = Intent.createChooser(content, "Choose file");
            cameraFile = null;
            if (withCamera) {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                cameraFile = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
                Uri out = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).path("/camera/" + cameraFile.getName()).build();
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                cam.putExtra(MediaStore.EXTRA_OUTPUT, out);
                cam.setClipData(ClipData.newRawUri("photo", out));
                cam.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                // The page asked for the camera (a "Take a photo" button): open the camera straight away, no "Camera or Files?"
                // question. "Choose a picture" buttons do not ask for the camera, so they still get the file picker.
                try { cameraDirect = true; startActivityForResult(cam, REQ_FILE); return; }
                catch (Exception noCameraApp) { cameraDirect = false; }
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
            }
            cameraDirect = false;
            startActivityForResult(chooser, REQ_FILE);
        } catch (Exception e) {
            if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
        }
    }

    // ---------------------------------------------------------------- results

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_UNLOCK) {
            authBusy = false;
            if (res == RESULT_OK) unlock(); else { autoPrompt = false; setLockMessage(""); }
            return;
        }
        if (req == REQ_FILE) {
            ValueCallback<Uri[]> cb = fileCb;
            fileCb = null;
            if (cb == null) return;
            Uri[] out = null;
            boolean direct = cameraDirect; cameraDirect = false;
            if (res == RESULT_OK && direct) {
                if (cameraFile != null && cameraFile.length() > 0) out = new Uri[]{Uri.fromFile(cameraFile)};
            } else if (res == RESULT_OK) {
                if (data != null) {
                    ClipData clip = data.getClipData();
                    if (clip != null && clip.getItemCount() > 0) {
                        ArrayList<Uri> list = new ArrayList<Uri>();
                        for (int i = 0; i < clip.getItemCount(); i++) {
                            Uri u = clip.getItemAt(i).getUri();
                            if (u != null) list.add(u);
                        }
                        if (!list.isEmpty()) out = list.toArray(new Uri[0]);
                    }
                    if (out == null && data.getData() != null) out = new Uri[]{ data.getData() };
                }
                if (out == null && cameraFile != null && cameraFile.length() > 0) out = new Uri[]{Uri.fromFile(cameraFile)};
            }
            cb.onReceiveValue(out);
        }
    }
}
