package com.trivedipos.restaurant.tablet;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.text.format.DateFormat;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Restaurant Desk for tablets: finds the restaurant PC on the Wi-Fi, then shows its order pad (Server tablet) or its kitchen screen, full screen.
 * How it works in plain words: android-restaurant/README.md. All decisions are in TabletLogic (tested), the network talk in PcCheck and PcFinder.
 */
public class MainActivity extends Activity {
    private static final int BG = 0xFF0F1B2D, CARD = 0xFF16243A, LINE = 0xFF31435F, TEXT = 0xFFF2F5FA, SOFT = 0xFFB4C2D6, BLUE = 0xFF2563C9, WARN = 0xFFFFC66B, FIELD = 0xFF0B1424;
    private static final long CHECK_EVERY_MS = 10000, SEARCH_MS = 12000, HOLD_MS = 3000;
    private static final int FIND = 1, ROLE = 2, OPENING = 3, OPEN = 4, LOST = 5;

    private SharedPreferences prefs;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ExecutorService work = Executors.newFixedThreadPool(3);
    private WebView web;
    private FrameLayout root, panel;      // panel: our own screens, on top of the page
    private PcFinder finder;

    private volatile TabletLogic.Pc pc;   // the PC in use (also read by the web view's own thread)
    private String role;                  // SERVER or KITCHEN, null until chosen
    private int state = 0, turn = 0;      // turn goes up when the app moves on, so late answers are ignored
    private volatile boolean onWifi = true;
    private boolean front = false, pageOpen = false, loadFailed = false, overlay = false, holding = false;
    private int missed = 0, tries = 0;
    private float holdX, holdY;
    private final List<TabletLogic.Pc> found = new ArrayList<>();
    private LinearLayout foundBox; private TextView findText, findError, lostText, lostWifi; private ProgressBar findSpin; private View searchAgain;
    private final Runnable holdDone = this::cornerHeld, heartbeat = this::heartbeat, retry = this::tryAgain, searchOver = this::searchOver;

    // ---------------------------------------------------------------- start and stop

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("tablet", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) { WindowManager.LayoutParams lp = getWindow().getAttributes(); lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES; getWindow().setAttributes(lp); }
        setVolumeControlStream(AudioManager.STREAM_MUSIC);   // the volume keys change the kitchen sound

        root = new FrameLayout(this); root.setBackgroundColor(BG);
        root.setOnApplyWindowInsetsListener((v, in) -> {   // keep clear of the camera hole and the keyboard
            int l, t, r, bt;
            if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); l = i.left; t = i.top; r = i.right; bt = i.bottom; }
            else { l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); bt = in.getSystemWindowInsetBottom(); }
            v.setPadding(l, t, r, bt); return in;
        });
        web = makeWeb(); root.addView(web, fill());
        panel = new FrameLayout(this); panel.setBackgroundColor(BG); panel.setClickable(true); root.addView(panel, fill());
        setContentView(root);
        finder = new PcFinder(this, work, this::pcFound);
        loadSaved();
        int wv = TabletLogic.webViewVersion(web.getSettings().getUserAgentString());
        if (wv > 0 && wv < TabletLogic.MIN_WEBVIEW) showOldWebView(); else begin();
    }

    private void loadSaved() {
        String host = prefs.getString("host", "");
        pc = !TabletLogic.isLocalHost(host) ? null : new TabletLogic.Pc(prefs.getString("name", ""), host, prefs.getInt("register", 0), prefs.getInt("server", 0), prefs.getInt("kitchen", 0), prefs.getString("version", ""));
        role = prefs.getString("role", null);
        if (!TabletLogic.SERVER.equals(role) && !TabletLogic.KITCHEN.equals(role)) role = null;
    }

    private void begin() { if (pc == null) showFind(); else if (role == null || pc.port(role) == 0) showRole(); else connect(); }

    @Override protected void onResume() {
        super.onResume(); front = true; web.onResume(); hideBars();
        if (state == OPEN) { ui.removeCallbacks(heartbeat); ui.post(heartbeat); }
        else if (state == LOST) tryAgain();
        else if (state == FIND) startSearch();
    }

    @Override protected void onPause() {
        front = false; holdStop(); ui.removeCallbacks(heartbeat); ui.removeCallbacks(retry); ui.removeCallbacks(searchOver); finder.stop();
        CookieManager.getInstance().flush(); web.onPause(); super.onPause();
    }

    @Override protected void onDestroy() {
        turn++; state = 0; finder.stop(); ui.removeCallbacksAndMessages(null); work.shutdownNow();
        try { root.removeView(web); web.destroy(); } catch (Exception ignored) { }
        super.onDestroy();
    }

    @Override public void onWindowFocusChanged(boolean has) { super.onWindowFocusChanged(has); if (has) hideBars(); }

    @SuppressWarnings("deprecation")
    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) { c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE); c.hide(WindowInsets.Type.systemBars()); }
        } else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    // ---------------------------------------------------------------- the page

    private WebView makeWeb() {
        WebView w = new WebView(this);
        w.setBackgroundColor(BG);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);        // the page keeps the sign-in here
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(false);   // the kitchen sound plays without a touch
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " RestaurantDeskTablet/" + versionName());
        CookieManager.getInstance().setAcceptCookie(true);
        w.setWebChromeClient(new WebChromeClient());
        w.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                int to = TabletLogic.linkGoes(req.getUrl().toString(), pc, req.hasGesture());
                if (to == TabletLogic.OUTSIDE && req.isForMainFrame()) try { startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl()).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (Exception ignored) { }
                return to != TabletLogic.IN_APP;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {   // nothing is loaded from anywhere but the saved PC
                String sc = req.getUrl().getScheme();
                if ("data".equals(sc) || "blob".equals(sc) || TabletLogic.fromPc(req.getUrl().toString(), pc)) return null;
                return new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError e) { if (req.isForMainFrame() && TabletLogic.fromPc(req.getUrl().toString(), pc)) pageFailed(); }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse r) { if (req.isForMainFrame() && r.getStatusCode() >= 500) pageFailed(); }
            @Override public void onPageFinished(WebView v, String url) {
                if (state != OPENING || loadFailed || !TabletLogic.fromPc(url, pc)) return;
                v.clearHistory(); pageOpen = true; opened();
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }   // the page ran out of memory: start again instead of closing the app
        });
        return w;
    }

    private void pageFailed() { loadFailed = true; pageOpen = false; if (state == OPENING || state == OPEN) lost(); }

    private void loadPage() {
        loadFailed = false; pageOpen = false; state = OPENING;
        if (!overlay) showWait(TabletLogic.KITCHEN.equals(role) ? "Opening the kitchen screen..." : "Opening the order pad...");
        web.loadUrl(TabletLogic.pageUrl(pc, role));
    }

    /** The page is there: take our screens away and keep an eye on the PC. */
    private void opened() {
        state = OPEN; missed = 0; tries = 0; finder.stop(); ui.removeCallbacks(retry); ui.removeCallbacks(searchOver); ui.removeCallbacks(heartbeat);
        if (!overlay) hidePanel();
        if (front) ui.postDelayed(heartbeat, CHECK_EVERY_MS);
    }

    /** Every 10 seconds: is the PC still there? */
    private void heartbeat() {
        ui.removeCallbacks(heartbeat);
        if (state != OPEN || !front) return;
        final int t = turn; final TabletLogic.Pc p = pc; final String r = role;
        run(() -> {
            onWifi = PcCheck.useLocalNetwork(this);
            final String v = PcCheck.alive(p, r);
            ui.post(() -> {
                if (t != turn || state != OPEN) return;
                missed = v != null ? 0 : missed + 1;
                if (missed >= TabletLogic.LOST_AFTER) lost(); else if (front) { ui.removeCallbacks(heartbeat); ui.postDelayed(heartbeat, missed > 0 ? 2000 : CHECK_EVERY_MS); }
            });
        });
    }

    // ---------------------------------------------------------------- connect, lose, find again

    private void connect() {
        turn++; tries = 0; state = OPENING; pageOpen = false; overlay = false;
        finder.stop(); ui.removeCallbacks(heartbeat); ui.removeCallbacks(retry); ui.removeCallbacks(searchOver);
        showWait("Connecting to the restaurant PC..."); check();
    }

    /** Asks the saved PC, then opens the page, or shows "Cannot reach". */
    private void check() {
        final int t = turn; final TabletLogic.Pc p = pc; final String r = role;
        run(() -> {
            onWifi = PcCheck.useLocalNetwork(this);
            final String v = PcCheck.alive(p, r);
            ui.post(() -> {
                if (t != turn) return;
                if (v == null) lost(); else back(new TabletLogic.Pc(p.name, p.host, p.register, p.server, p.kitchen, v));
            });
        });
    }

    private void back(TabletLogic.Pc now) {
        boolean reload = TabletLogic.reloadOnReturn(role, pageOpen, pc, now);
        turn++; ui.removeCallbacks(retry); save(now, role);
        if (reload) loadPage(); else opened();
    }

    private void lost() {
        turn++; tries++; ui.removeCallbacks(heartbeat);
        if (state != LOST) { state = LOST; if (!overlay) showLost(); }
        tellLost(false);
        if (!front) return;
        if (TabletLogic.searchNow(tries)) { finder.stop(); found.clear(); finder.start(); ui.removeCallbacks(searchOver); ui.postDelayed(searchOver, SEARCH_MS); }
        ui.removeCallbacks(retry); ui.postDelayed(retry, TabletLogic.retryDelayMs(tries));
    }

    private void tryAgain() { ui.removeCallbacks(retry); if (state != LOST || !front) return; tellLost(true); turn++; check(); }

    /** The search heard a PC, and the PC said it is Restaurant Desk. */
    private void pcFound(TabletLogic.Pc p) {
        TabletLogic.addFound(found, p);
        if (state == FIND) { fillFound(); findText.setText(found.size() == 1 ? "Found it. Tap to connect:" : "Tap your restaurant PC:"); }
        else if (state == LOST) { ui.removeCallbacks(searchOver); ui.postDelayed(searchOver, 2500); }   // wait a moment: is there a second one?
    }

    private void searchOver() {
        ui.removeCallbacks(searchOver); finder.stop();
        if (state == FIND) {
            findSpin.setVisibility(View.GONE); searchAgain.setVisibility(View.VISIBLE);
            if (found.isEmpty()) findText.setText(onWifi ? "No restaurant PC found. Please check:\n1.  The PC is switched on and Restaurant Desk is open on it.\n2.  This tablet is on the same Wi-Fi as the PC.\n3.  Windows on the PC has this network set to Private (Settings > Network & internet > your network > Private)." : "This tablet is not on Wi-Fi. Connect it to the restaurant's Wi-Fi, then tap Search again.");
            return;
        }
        if (state != LOST) return;
        TabletLogic.Pc p = TabletLogic.chooseAlone(found, role);
        if (p != null && !p.samePlace(pc)) back(p);   // Restaurant Desk at a new address
        else if (p == null && found.size() > 1 && !overlay) lostText.setText("More than one restaurant PC was found. Tap Settings, then Change PC, and choose yours.");
    }

    private void save(TabletLogic.Pc p, String r) {
        pc = p; role = r;
        prefs.edit().putString("name", p.name).putString("host", p.host).putString("version", p.version).putInt("register", p.register).putInt("server", p.server).putInt("kitchen", p.kitchen).putString("role", r).apply();
    }

    private void run(Runnable r) { try { work.execute(r); } catch (Exception ignored) { } }

    // ---------------------------------------------------------------- our screens

    private void showFind() {
        turn++; state = FIND; overlay = false; ui.removeCallbacks(heartbeat); ui.removeCallbacks(retry);
        LinearLayout c = card();
        title(c, "Find the restaurant PC");
        findSpin = new ProgressBar(this); findSpin.setIndeterminateTintList(ColorStateList.valueOf(0xFF7FB0FF)); add(c, findSpin, dp(36), dp(36), 18);
        findText = text(c, "", TEXT, 17, 14); findText.setLineSpacing(dp(4), 1); findText.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        foundBox = new LinearLayout(this); foundBox.setOrientation(LinearLayout.VERTICAL); add(c, foundBox, -1, -2, 0);
        searchAgain = button(c, "Search again", false, v -> startSearch());
        line(c);
        text(c, "Or type the address", TEXT, 19, 0).setTypeface(Typeface.DEFAULT_BOLD);
        text(c, "The PC's address on your network, for example 192.168.1.20", SOFT, 15, 4);
        final EditText e = new EditText(this);
        e.setHint("192.168.1.20"); e.setSingleLine(true); e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); e.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        e.setTextColor(TEXT); e.setHintTextColor(0xFF7F90A9); e.setTextSize(20); e.setPadding(dp(16), 0, dp(16), 0); e.setBackground(box(FIELD, 0xFF52688A, 12));
        add(c, e, -1, dp(60), 12);
        findError = text(c, "", WARN, 16, 10); findError.setVisibility(View.GONE); findError.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        final Button go = button(c, "Connect", true, v -> typed(e.getText().toString()));
        e.setOnEditorActionListener((v, a, k) -> { if (k == null || k.getAction() == android.view.KeyEvent.ACTION_DOWN) go.performClick(); return true; });
        if (prefs.contains("role")) button(c, "Cancel", false, v -> cancelFind());
        show(c); startSearch();
    }

    private void cancelFind() { loadSaved(); begin(); }

    private void startSearch() {
        if (state != FIND) return;
        finder.stop(); found.clear(); fillFound();
        findSpin.setVisibility(View.VISIBLE); searchAgain.setVisibility(View.GONE); findText.setText("Searching the Wi-Fi...");
        run(() -> onWifi = PcCheck.useLocalNetwork(this));
        finder.start(); ui.removeCallbacks(searchOver); ui.postDelayed(searchOver, SEARCH_MS);
    }

    private void fillFound() {
        foundBox.removeAllViews();
        for (final TabletLogic.Pc p : found) choice(foundBox, p.name, p.host, v -> { pc = p; showRole(); });
    }

    private void typed(String s) {
        TabletLogic.Address a = TabletLogic.parseAddress(s);
        if (a.error != null) { findError(a.error, WARN); return; }
        ((InputMethodManager) getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(root.getWindowToken(), 0);
        findError("Checking " + a.host + "...", SOFT);
        final int t = ++turn;
        run(() -> {
            onWifi = PcCheck.useLocalNetwork(this);
            final TabletLogic.Pc p = PcCheck.find(a.host, a.port);
            ui.post(() -> {
                if (t != turn || state != FIND) return;
                if (p != null) { pc = p; showRole(); }
                else findError(onWifi ? "Restaurant Desk did not answer at " + a.host + ". Check the address, and that the PC is on and Restaurant Desk is open." : "This tablet is not on Wi-Fi. Connect it to the restaurant's Wi-Fi first.", WARN);
            });
        });
    }

    private void findError(String m, int color) { findError.setText(m); findError.setTextColor(color); findError.setVisibility(View.VISIBLE); }

    private void showRole() {
        turn++; state = ROLE; overlay = false; finder.stop(); ui.removeCallbacks(searchOver); ui.removeCallbacks(heartbeat); ui.removeCallbacks(retry);
        LinearLayout c = card();
        title(c, "What is this tablet for?");
        text(c, "Restaurant PC: " + pc.host, SOFT, 16, 6).setGravity(Gravity.CENTER);
        final TextView err = text(c, "", WARN, 16, 12); err.setVisibility(View.GONE); err.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        choice(c, "Server tablet", "Take orders at the table", v -> choose(TabletLogic.SERVER, err));
        choice(c, "Kitchen screen", "Show the orders to cook", v -> choose(TabletLogic.KITCHEN, err));
        text(c, "The tablet remembers this. To change it later, press and hold the top left corner of the screen for 3 seconds.", SOFT, 15, 22);
        button(c, "Find a different PC", false, v -> showFind());
        show(c);
    }

    private void choose(String r, TextView err) {
        if (pc.port(r) > 0) { save(pc, r); connect(); return; }
        err.setText("One moment..."); err.setTextColor(SOFT); err.setVisibility(View.VISIBLE);
        final int t = ++turn; final TabletLogic.Pc p = pc;
        run(() -> {   // that part did not answer before: ask once more
            final TabletLogic.Pc n = PcCheck.find(p.host, p.register);
            ui.post(() -> {
                if (t != turn || state != ROLE) return;
                if (n != null && n.port(r) > 0) { save(n, r); connect(); return; }
                err.setTextColor(WARN); err.setText("The PC's " + (TabletLogic.KITCHEN.equals(r) ? "kitchen screen" : "server order pad") + " did not answer. Close Restaurant Desk on the PC, open it again, then try here.");
            });
        });
    }

    private void showWait(String m) {
        LinearLayout c = card(); c.setBackground(null);
        ProgressBar p = new ProgressBar(this); p.setIndeterminateTintList(ColorStateList.valueOf(0xFF7FB0FF)); add(c, p, dp(48), dp(48), 28);
        text(c, m, SOFT, 18, 18).setGravity(Gravity.CENTER);
        show(c);
    }

    private void showLost() {
        LinearLayout c = card();
        title(c, "Cannot reach the restaurant PC");
        lostWifi = text(c, "This tablet is not on Wi-Fi. Connect it to the restaurant's Wi-Fi.", WARN, 17, 14);
        text(c, "Please check:\n1.  The PC is switched on and Restaurant Desk is open on it.\n2.  This tablet is on the same Wi-Fi as the PC.", TEXT, 17, 14).setLineSpacing(dp(4), 1);
        lostText = text(c, "", SOFT, 16, 14);
        Button b = button(c, "Try again", true, v -> { tries = 0; tryAgain(); }); b.setTextSize(22); b.setMinHeight(dp(76));
        button(c, "Settings", false, v -> showSettings());
        show(c); tellLost(false);
    }

    private void tellLost(boolean trying) {
        if (state != LOST || lostText == null) return;
        lostWifi.setVisibility(onWifi ? View.GONE : View.VISIBLE);
        lostText.setText("The tablet keeps trying by itself.\n" + (trying ? "Trying " + pc.host + " now..." : "Last try: " + DateFormat.getTimeFormat(this).format(new Date()) + ", at " + pc.host));
    }

    /** Press and hold the top left corner, or the Settings button on the "Cannot reach" screen. */
    private void showSettings() {
        overlay = true;
        final boolean kitchen = TabletLogic.KITCHEN.equals(role);
        LinearLayout c = card();
        title(c, "Tablet settings");
        text(c, "This tablet is a " + (kitchen ? "Kitchen screen" : "Server tablet") + ".\nRestaurant PC: " + pc.host + (state == LOST ? " (not answering)" : ""), TEXT, 17, 10).setLineSpacing(dp(4), 1);
        if (!kitchen) text(c, "Send any open order first. An order that is not sent is lost when you change something here.", WARN, 16, 12);
        button(c, "Close", true, v -> closeOverlay());
        button(c, kitchen ? "Change to Server tablet" : "Change to Kitchen screen", false, v -> { String r = kitchen ? TabletLogic.SERVER : TabletLogic.KITCHEN; if (pc.port(r) > 0) { save(pc, r); connect(); } else showRole(); });
        button(c, "Change PC", false, v -> showFind());
        button(c, "Load the screen again", false, v -> connect());
        text(c, "Restaurant Desk tablet app, version " + versionName(), SOFT, 14, 22).setGravity(Gravity.CENTER);
        show(c);
    }

    private void askLeave() {
        overlay = true;
        LinearLayout c = card();
        title(c, "Leave Restaurant Desk?");
        text(c, TabletLogic.KITCHEN.equals(role) ? "The kitchen will not see or hear new orders on this tablet." : "An order that is not sent yet will be lost.", TEXT, 17, 12).setGravity(Gravity.CENTER);
        button(c, "Stay", true, v -> closeOverlay());
        button(c, "Leave", false, v -> finish());
        show(c);
    }

    private void closeOverlay() { overlay = false; if (state == OPEN) hidePanel(); else if (state == LOST) showLost(); else showWait("Opening..."); }

    private void showOldWebView() {
        state = 0; LinearLayout c = card();
        title(c, "This tablet needs an update");
        text(c, "Open the Play Store, search for \"Android System WebView\" and tap Update. Without it the screens can look wrong.", TEXT, 17, 12).setLineSpacing(dp(4), 1);
        button(c, "Continue anyway", true, v -> begin()); show(c);
    }

    @Override public void onBackPressed() {
        if (overlay) closeOverlay();
        else if (state == OPEN && web.canGoBack()) web.goBack();
        else if (state == OPEN || state == LOST || state == OPENING) askLeave();
        else if (state == ROLE) showFind();
        else if (state == FIND && prefs.contains("role")) cancelFind();
        else finish();
    }

    // ---------------------------------------------------------------- press and hold the top left corner (the page underneath still gets normal taps)

    @Override public boolean dispatchTouchEvent(MotionEvent e) {
        int a = e.getActionMasked();
        if (a == MotionEvent.ACTION_DOWN && state == OPEN && !overlay && e.getX() < dp(80) && e.getY() < dp(80)) { holding = true; holdX = e.getX(); holdY = e.getY(); ui.postDelayed(holdDone, HOLD_MS); }
        else if (holding && (a == MotionEvent.ACTION_UP || a == MotionEvent.ACTION_CANCEL || a == MotionEvent.ACTION_POINTER_DOWN || Math.abs(e.getX() - holdX) > dp(24) || Math.abs(e.getY() - holdY) > dp(24))) holdStop();
        return super.dispatchTouchEvent(e);
    }

    private void holdStop() { holding = false; ui.removeCallbacks(holdDone); }

    private void cornerHeld() {
        if (!holding || state != OPEN || overlay) return;
        holding = false;
        long now = SystemClock.uptimeMillis(); MotionEvent c = MotionEvent.obtain(now, now, MotionEvent.ACTION_CANCEL, holdX, holdY, 0);
        super.dispatchTouchEvent(c); c.recycle();   // so the page does not take it as a tap
        showSettings();
    }

    // ---------------------------------------------------------------- drawing helpers

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private static FrameLayout.LayoutParams fill() { return new FrameLayout.LayoutParams(-1, -1); }
    private String versionName() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1.0.0"; } }
    private GradientDrawable box(int color, int line, int r) { GradientDrawable g = new GradientDrawable(); g.setColor(color); g.setCornerRadius(dp(r)); if (line != 0) g.setStroke(dp(1.5f), line); return g; }

    private void hidePanel() { panel.setVisibility(View.GONE); panel.removeAllViews(); web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO); web.requestFocus(); hideBars(); }

    /** Puts a card in the middle; it scrolls when the screen is low or the keyboard is open. */
    private void show(LinearLayout c) {
        FrameLayout mid = new FrameLayout(this); mid.setPadding(dp(16), dp(16), dp(16), dp(16));
        int w = Math.min(dp(560), Math.min(getResources().getDisplayMetrics().widthPixels, getResources().getDisplayMetrics().heightPixels) - dp(32));
        mid.addView(c, new FrameLayout.LayoutParams(w, -2, Gravity.CENTER));
        ScrollView s = new ScrollView(this); s.setFillViewport(true); s.addView(mid, new ViewGroup.LayoutParams(-1, -2));
        s.setFocusableInTouchMode(true); s.setDescendantFocusability(ViewGroup.FOCUS_BEFORE_DESCENDANTS);   // so the keyboard does not jump up by itself
        if (Build.VERSION.SDK_INT >= 26) s.setDefaultFocusHighlightEnabled(false);   // no grey haze over the screen after a key press
        panel.removeAllViews(); panel.addView(s, fill()); panel.setVisibility(View.VISIBLE);
        web.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        s.requestFocus();
    }

    private LinearLayout card() {
        LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL); c.setBackground(box(CARD, LINE, 20)); c.setPadding(dp(28), dp(24), dp(28), dp(26));
        ImageView i = new ImageView(this); i.setImageResource(R.drawable.mark); i.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        add(c, i, dp(64), dp(64), 0); return c;
    }

    private void add(LinearLayout c, View v, int w, int h, int top) { LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(w, h); lp.topMargin = dp(top); lp.gravity = Gravity.CENTER_HORIZONTAL; c.addView(v, lp); }

    private void title(LinearLayout c, String s) { TextView t = text(c, s, TEXT, 26, 14); t.setTypeface(Typeface.DEFAULT_BOLD); t.setGravity(Gravity.CENTER); if (Build.VERSION.SDK_INT >= 28) t.setAccessibilityHeading(true); }

    private TextView text(LinearLayout c, String s, int color, int size, int top) { TextView t = new TextView(this); t.setText(s); t.setTextColor(color); t.setTextSize(size); add(c, t, -1, -2, top); return t; }

    private void line(LinearLayout c) { View v = new View(this); v.setBackgroundColor(LINE); add(c, v, -1, dp(1), 24); ((LinearLayout.LayoutParams) v.getLayoutParams()).bottomMargin = dp(20); }

    private Button button(LinearLayout c, String s, boolean main, View.OnClickListener l) {
        Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setTextSize(18); b.setTextColor(Color.WHITE); b.setTypeface(Typeface.DEFAULT_BOLD); b.setStateListAnimator(null); b.setMinHeight(dp(60)); b.setPadding(dp(16), dp(10), dp(16), dp(10));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), box(main ? BLUE : 0xFF22344F, main ? 0 : 0xFF4A5F80, 12), null)); b.setOnClickListener(l);
        add(c, b, -1, -2, 14); return b;
    }

    /** A big two-line button: name, and what it is. */
    private void choice(LinearLayout c, String big, String small, View.OnClickListener l) {
        LinearLayout b = new LinearLayout(this); b.setOrientation(LinearLayout.VERTICAL); b.setGravity(Gravity.CENTER_VERTICAL); b.setMinimumHeight(dp(88)); b.setPadding(dp(20), dp(12), dp(20), dp(12)); b.setFocusable(true);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), box(BLUE, 0, 14), null)); b.setOnClickListener(l); b.setContentDescription(big + ", " + small);
        text(b, big, Color.WHITE, 22, 0).setTypeface(Typeface.DEFAULT_BOLD); text(b, small, 0xFFE3ECFB, 16, 2);
        add(c, b, -1, -2, 16);
    }
}
