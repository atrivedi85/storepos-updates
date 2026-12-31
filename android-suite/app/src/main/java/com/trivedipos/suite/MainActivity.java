package com.trivedipos.suite;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.Message;
import android.os.SystemClock;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.util.Log;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * "Trivedi": Ledger Desk, PdfStudio and TrivediAI in one app. Each is the website's own page in its own web view, which stays alive while
 * you switch, so nothing being worked on is lost. One sign-in (the website's sign-in page) covers all three; the app never sees or stores
 * the password, only the website's cookies. The rules (which apps show, which links stay inside) are in SuiteLogic.
 */
public class MainActivity extends Activity {
    static final String TAG = "TrivediSuite";
    static final String SIGNIN_URL = SuiteLogic.SIGNIN_URL;
    static final int REQ_FILE = 2, REQ_CAM_CHOOSER = 3, REQ_WEB_PERM = 4;
        static final Set<String> ORIGINS = new HashSet<>(Arrays.asList(SuiteLogic.BASE, "https://www." + SuiteLogic.HOST));

    enum Screen { LOADING, SIGNIN, HOME, TOOL, PAGE }

    /** One web view and what belongs to it. */
    static final class Pane {
        SuiteLogic.Tool tool;                 // null = the sign-in or account screen
        WebView web;
        SwipeRefreshLayout frame;
        FrameLayout box;
        View error, placeholder, progress;
        boolean started, clearHistory, failed;
        String failedUrl;                     // the address the website just answered with an error
        volatile boolean canPull;
        boolean ownLayout;                    // the page says it has its own in-app layout
        int chrome;                           // the colour at the top of its page (0 = not told yet)
        boolean pageTabs;                     // TrivediAI's page says its own tabs (with an "Apps" button) are showing: no "Apps" row of ours
        int tabsTurn;                         // counts what the page said about its tabs, so a late "not showing" is dropped
    }

    private final Handler ui = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private Files files;
    private String shim = "";
    private boolean demo;

    private Screen screen = Screen.LOADING;
    private final EnumMap<SuiteLogic.Tool, Pane> panes = new EnumMap<>(SuiteLogic.Tool.class);
    private Pane gate;                        // the sign-in page; after signing in it becomes Ledger Desk's web view (the books stay unlocked)
    private Pane page;                        // My account, delete account, privacy
    private WebView popup;                    // a preview the page opened in a new window
    private SuiteLogic.Tool current;
    private List<SuiteLogic.Tool> enabled = new ArrayList<>();
    private String userName = "";
    private boolean knowAccess, checking;
    private SuiteLogic.Tool returnTo;         // the app that was open when the sign-in ended or Android closed us: go back there
    private float fontScale = 1f;
    private TextView privacyFoot;
    private long lastCheck;
    private String homeNote = "";

    private LinearLayout root, pageBar, bottomBar, tabs;
    private View topStrip, signinFoot, appsRow, appsLine;
    private boolean ledgerScans;              // the website's Ledger Desk can scan a receipt
    private FrameLayout content, popupBox;
    private ImageButton backButton;
    private TextView barTitle;
    private Object backCallback;              // Android 13+: registered only while the app has something to go back to
    private View homeView, loadingView;
    private Home home;
    private Ui look;
    private Lock lock;
    private final Voice voice = new Voice();
    private SharedIn waitingShare;
    private String gauge = "";
    private boolean entered;                  // Home's cards come in once, not every time you return
    private LinearLayout savedBar;

    private ValueCallback<Uri[]> fileCb;
    private File cameraFile;
    private WebChromeClient.FileChooserParams pendingParams;
    private PermissionRequest pendingPerm;
    private TextToSpeech tts;
    private boolean ttsReady;
    private String[] ttsWaiting;
    private WebView printWeb;                 // kept until Android has made the print job

    // ---------------------------------------------------------------- start

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences("suite", MODE_PRIVATE);
        Upgrade.run(this);   // first start over the old TrivediAI app: take over what it kept
        files = new Files(this);
        look = new Ui(this);
        lock = new Lock(this, look);
        fontScale = getResources().getConfiguration().fontScale;
        files.onSaved = this::savedBar;
        Jobs.resume(this);   // a phone restart forgets the 15-minute check: start it again if something was being made
        demo = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 && getIntent().getBooleanExtra("demo", false);
        ledgerScans = demo || prefs.getBoolean("ledgerScans", false);
        try (InputStream in = getAssets().open("shim.js")) { shim = readAll(in); } catch (Exception e) { Log.e(TAG, "no shim", e); }
        paintTop(Ui.NIGHT);
        getWindow().setNavigationBarColor(Ui.NIGHT);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        CookieManager.getInstance().setAcceptCookie(true);
        buildFrame();
        trace("activity created" + (b != null ? " (restored)" : ""));
        if (demo) Demo.start(this, getIntent().getStringExtra("screen"));
        else {
            lock.start((ViewGroup) findViewById(android.R.id.content));
            if (b == null) waitingShare = SharedIn.from(getIntent());
            else returnTo = SuiteLogic.tool(b.getString("tool"));
            show(Screen.LOADING);
            checkAccess(true);
        }
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        // Android may close the app while it is in the background: remember which app was open
        boolean inApp = screen == Screen.TOOL || screen == Screen.PAGE && cameFromTool;
        SuiteLogic.Tool here = inApp ? current : screen == Screen.LOADING || screen == Screen.SIGNIN ? returnTo : null;
        if (here != null) out.putString("tool", here.name());
    }

    /** Rotation, a fold, or a new text size: the pages stay as they are (not reloaded); the app's own parts are laid out again. */
    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (c.fontScale != fontScale) {
            fontScale = c.fontScale;
            barTitle.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, Ui.HEAD);
            privacyFoot.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, Ui.BODY);
            for (Pane p : panes.values()) { p.web.getSettings().setTextZoom(Math.round(fontScale * 100)); if (p.error != null) showError(p); }
            if (page != null) page.web.getSettings().setTextZoom(Math.round(fontScale * 100));
            if (gate != null) gate.web.getSettings().setTextZoom(Math.round(fontScale * 100));
        }
        savedBar.setVisibility(View.GONE);
        savedBar.getLayoutParams().width = Math.min(getResources().getDisplayMetrics().widthPixels - dp(24), dp(480));
        ui.post(() -> {
            if (isFinishing() || isDestroyed()) return;
            if (screen == Screen.HOME && !demo) showHome(); else updateBars();
        });
    }

    @Override protected void onNewIntent(Intent in) {
        super.onNewIntent(in);
        setIntent(in);
        if (demo) return;
        SharedIn s = SharedIn.from(in);
        if (s != null) { waitingShare = s; if (knowAccess && screen != Screen.SIGNIN) takeShare(); }
        else if (in.getBooleanExtra("openAi", false) && enabled.contains(SuiteLogic.Tool.AI)) openTool(SuiteLogic.Tool.AI, null);
    }

    private int dp(int v) { return look.dp(v); }

    /** Test builds only: one line in the phone's log when a screen is made, thrown away or lost. */
    private void trace(String what) { if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) Log.i(TAG, "life " + what); }

    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    /**
     * No app bar over the three apps: each web page's own header leads, with a strip behind the status bar in the same colour. A slim bar
     * is used only over account and privacy pages and preview windows, which need a way back.
     */
    private void buildFrame() {
        root = look.column();
        root.setBackgroundColor(Ui.NIGHT);
        topStrip = new View(this);
        root.addView(topStrip, new LinearLayout.LayoutParams(MATCH, 0));
        root.setOnApplyWindowInsetsListener((v, in) -> {
            int l, t, r, bt;
            boolean keyboard = false;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                l = i.left; t = i.top; r = i.right; bt = i.bottom;
                keyboard = in.isVisible(WindowInsets.Type.ime());
            } else {
                l = in.getSystemWindowInsetLeft(); t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); bt = in.getSystemWindowInsetBottom();
                keyboard = bt > dp(150);
            }
            v.setPadding(l, 0, r, bt);
            if (topStrip.getLayoutParams().height != t) { topStrip.getLayoutParams().height = t; topStrip.requestLayout(); }
            if (keyboard != keyboardUp) { keyboardUp = keyboard; ui.post(this::updateBars); }   // the tabs make room while typing
            return in;
        });

        pageBar = new LinearLayout(this);
        pageBar.setGravity(Gravity.CENTER_VERTICAL);
        pageBar.setMinimumHeight(dp(56));
        pageBar.setPadding(dp(4), 0, dp(16), 0);
        backButton = look.iconButton(R.drawable.ic_back, "Back");
        backButton.setOnClickListener(v -> { if (popup != null) closePopup(); else leavePage(); });
        pageBar.addView(backButton, new LinearLayout.LayoutParams(dp(48), dp(48)));
        barTitle = look.text("", Ui.HEAD, Ui.PAPER, true);
        LinearLayout.LayoutParams title = new LinearLayout.LayoutParams(0, WRAP, 1);
        title.leftMargin = dp(8);
        pageBar.addView(barTitle, title);
        root.addView(pageBar, new LinearLayout.LayoutParams(MATCH, WRAP));

        FrameLayout middle = new FrameLayout(this);
        content = new FrameLayout(this);
        middle.addView(content, new FrameLayout.LayoutParams(MATCH, MATCH));
        popupBox = new FrameLayout(this);
        popupBox.setVisibility(View.GONE);
        middle.addView(popupBox, new FrameLayout.LayoutParams(MATCH, MATCH));
        savedBar = new LinearLayout(this);
        savedBar.setVisibility(View.GONE);
        FrameLayout.LayoutParams sp = new FrameLayout.LayoutParams(Math.min(getResources().getDisplayMetrics().widthPixels - dp(24), dp(480)), WRAP, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        sp.bottomMargin = dp(12);
        middle.addView(savedBar, sp);
        appsRow = appsRow();
        appsRow.setVisibility(View.GONE);
        middle.addView(appsRow, new FrameLayout.LayoutParams(MATCH, dp(SuiteLogic.APPS_ROW), Gravity.BOTTOM));
        root.addView(middle, new LinearLayout.LayoutParams(MATCH, 0, 1));

        bottomBar = look.column();
        View hairline = new View(this);
        hairline.setBackgroundColor(Ui.LINE);
        bottomBar.addView(hairline, new LinearLayout.LayoutParams(MATCH, dp(1)));
        tabs = new LinearLayout(this);
        tabs.setBaselineAligned(false);
        tabs.setPadding(dp(4), 0, dp(4), 0);
        bottomBar.addView(tabs, new LinearLayout.LayoutParams(MATCH, WRAP));
        root.addView(bottomBar, new LinearLayout.LayoutParams(MATCH, WRAP));

        // the only thing the app itself shows on the sign-in screen: the privacy and delete-account link, quietly at the bottom
        TextView privacyLink = look.text("Privacy and delete account", Ui.BODY, Ui.MIST, false);
        privacyLink.setGravity(Gravity.CENTER);
        privacyLink.setMinHeight(dp(56));
        privacyLink.setBackground(look.touch(Ui.NIGHT, Ui.R_CONTROL));
        privacyLink.setClickable(true);
        privacyLink.setFocusable(true);
        privacyLink.setOnClickListener(v -> privacy());
        signinFoot = privacyFoot = privacyLink;
        root.addView(signinFoot, new LinearLayout.LayoutParams(MATCH, WRAP));

        LinearLayout load = look.column();
        load.setGravity(Gravity.CENTER);
        load.setBackgroundColor(Ui.NIGHT);
        load.addView(look.image(R.drawable.ic_splash_mark, "Trivedi"), look.lp(dp(128), dp(128), 0, 0));
        load.setContentDescription("Opening your apps");
        loadingView = load;
        content.addView(loadingView, new FrameLayout.LayoutParams(MATCH, MATCH));
        setContentView(root);
    }

    private boolean keyboardUp;

    // ---------------------------------------------------------------- screens

    private void show(Screen s) {
        Screen was = screen;
        screen = s;
        savedBar.setVisibility(View.GONE);
        loadingView.setVisibility(s == Screen.LOADING ? View.VISIBLE : View.GONE);
        if (homeView != null) homeView.setVisibility(s == Screen.HOME ? View.VISIBLE : View.GONE);
        if (gate != null) gate.frame.setVisibility(s == Screen.SIGNIN ? View.VISIBLE : View.GONE);
        if (page != null) page.frame.setVisibility(s == Screen.PAGE ? View.VISIBLE : View.GONE);
        for (Pane p : panes.values()) {
            boolean here = s == Screen.TOOL && p.tool == current;
            if (here) {
                boolean fresh = was != Screen.TOOL || p.frame.getVisibility() != View.VISIBLE;
                p.frame.setVisibility(View.VISIBLE);
                p.frame.bringToFront();
                if (fresh) Ui.fadeIn(p.frame);
            } else if (s == Screen.TOOL && was == Screen.TOOL && p.frame.getVisibility() == View.VISIBLE && Ui.animations()) {
                // switching apps: the one being left stays under the new one until the crossfade is over
                ui.postDelayed(() -> { if (screen != Screen.TOOL || p.tool != current) p.frame.setVisibility(View.INVISIBLE); }, Ui.MOTION + 20);
            } else p.frame.setVisibility(View.INVISIBLE);
        }
        updateBars();
    }

    /** The slim "Apps" row: the whole width opens the list, by a tap or a swipe up. */
    private View appsRow() {
        FrameLayout row = new FrameLayout(this);
        appsLine = new View(this);
        appsLine.setBackgroundColor(Ui.LINE);
        row.addView(appsLine, new FrameLayout.LayoutParams(MATCH, dp(1), Gravity.TOP));
        LinearLayout pill = new LinearLayout(this);
        pill.setGravity(Gravity.CENTER);
        pill.setPadding(dp(14), 0, dp(16), 0);
        pill.setBackground(look.shape(Ui.RAISED, 14));
        ImageView icon = look.image(R.drawable.ic_apps, null);
        icon.setImageTintList(ColorStateList.valueOf(Ui.AMBER));
        pill.addView(icon, new LinearLayout.LayoutParams(dp(16), dp(16)));
        TextView words = look.text("Apps", Ui.CAPTION, Ui.PAPER, true);
        words.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, Ui.CAPTION);   // the row has one height
        pill.addView(words, look.lp(WRAP, WRAP, 8, 0));
        row.addView(pill, new FrameLayout.LayoutParams(WRAP, dp(28), Gravity.CENTER));
        row.setFocusable(true);
        final float[] down = new float[1];
        row.setOnTouchListener((v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN) down[0] = e.getRawY();
            else if (e.getActionMasked() == MotionEvent.ACTION_UP && down[0] - e.getRawY() > dp(24)) { apps(); return true; }
            return false;
        });
        row.setOnClickListener(v -> { v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK); apps(); });
        return row;
    }

    /** The list behind the "Apps" row. */
    private void apps() {
        final SuiteLogic.Tool open = screen == Screen.TOOL ? current : null;
        List<String> words = SuiteLogic.switcherItems(enabled, open);
        Ui.Sheet s = look.new Sheet("Apps", null);
        s.row(R.drawable.ic_tab_home, words.get(0), this::showHome);
        for (int i = 0; i < enabled.size(); i++) {
            final SuiteLogic.Tool t = enabled.get(i);
            s.row(t == SuiteLogic.Tool.LEDGER ? R.drawable.ic_tab_ledger : t == SuiteLogic.Tool.PDF ? R.drawable.ic_tab_pdf : R.drawable.ic_tab_ai,
                    words.get(i + 1), () -> { if (!(screen == Screen.TOOL && t == current)) openTool(t, null); });
        }
        s.row(R.drawable.ic_tab_more, words.get(words.size() - 1), this::menu);
        s.show();
    }

    /** Tells a page how much of its bottom the app covers (0 unless the "Apps" row lies over it). */
    private void tellInset(Pane p) {
        if (p == null || p.web == null) return;
        boolean shown = appsRow.getVisibility() == View.VISIBLE && screen == Screen.TOOL && panes.get(current) == p;
        int px = SuiteLogic.bottomInset(shown, p.ownLayout, widthDp());
        p.web.evaluateJavascript(SuiteLogic.insetScript(px), demo && px > 0 ? v -> p.web.evaluateJavascript("document.documentElement.style.getPropertyValue('--app-bottom-inset')", got -> Log.i(TAG, "inset told " + px + " page has " + got)) : null);
    }

    private int widthDp() { return getResources().getConfiguration().screenWidthDp; }

    private void updateBars() {
        boolean tool = screen == Screen.TOOL, pg = screen == Screen.PAGE;
        boolean bar = pg || popup != null;
        pageBar.setVisibility(bar ? View.VISIBLE : View.GONE);
        backButton.setImageResource(popup != null ? R.drawable.ic_close : R.drawable.ic_back);
        backButton.setContentDescription(popup != null ? "Close preview" : "Back");
        barTitle.setText(popup != null ? "Preview" : pg && page != null ? SuiteLogic.pageTitle(page.web.getUrl() != null ? page.web.getUrl() : pageUrl) : "");
        boolean switcher = (tool || pg) && popup == null && !keyboardUp && !enabled.isEmpty();
        boolean compact = SuiteLogic.compactSwitcher(widthDp());
        bottomBar.setVisibility(switcher && !compact ? View.VISIBLE : View.GONE);
        Pane p = tool ? panes.get(current) : null;
        boolean over = p != null && p.error == null && SuiteLogic.rowOverPage(p.ownLayout, widthDp());
        // TrivediAI's own tabs carry an "Apps" button: then no row of ours (the page said so; see "tabs" in message())
        boolean pageApps = switcher && p != null && SuiteLogic.pageHasApps(p.tool, p.pageTabs, p.error != null, widthDp());
        boolean row = SuiteLogic.appsRowShown(switcher, widthDp(), pageApps);
        appsRow.setVisibility(row ? View.VISIBLE : View.GONE);
        appsRow.setBackgroundColor(over ? 0 : Ui.NIGHT);
        appsLine.setVisibility(over ? View.GONE : View.VISIBLE);
        appsRow.setContentDescription(SuiteLogic.switcherSays(enabled, tool ? current : null));
        FrameLayout.LayoutParams cp = (FrameLayout.LayoutParams) content.getLayoutParams();
        int under = row && !over ? dp(SuiteLogic.APPS_ROW) : 0;
        if (cp.bottomMargin != under) { cp.bottomMargin = under; content.setLayoutParams(cp); }
        FrameLayout.LayoutParams sp = (FrameLayout.LayoutParams) savedBar.getLayoutParams();
        sp.bottomMargin = dp(SuiteLogic.savedBarLift(row, pageApps));
        savedBar.setLayoutParams(sp);
        tellInset(p);
        signinFoot.setVisibility(screen == Screen.SIGNIN && popup == null && !keyboardUp ? View.VISIBLE : View.GONE);
        Pane shownPane = screen == Screen.SIGNIN ? gate : p;
        int top = shownPane != null && popup == null && shownPane.chrome != 0 && shownPane.error == null ? shownPane.chrome : Ui.NIGHT;
        paintTop(top);
        signinFoot.setBackgroundColor(screen == Screen.SIGNIN ? top : Ui.NIGHT);   // the sign-in card's page and the foot are one colour
        updateBack();
        if (!switcher || compact) return;
        drawTabs(tool);
    }

    /** The status bar takes the colour of the top of what is showing, with dark or light clock and battery to suit. */
    private void paintTop(int color) {
        getWindow().setStatusBarColor(color);
        if (topStrip != null) topStrip.setBackgroundColor(color);
        View d = getWindow().getDecorView();
        int f = d.getSystemUiVisibility();
        d.setSystemUiVisibility(SuiteLogic.isLight(color) ? f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
    }

    /** Home, the apps this login has, and More (reload, account, app lock, privacy, sign out). */
    private void drawTabs(boolean tool) {
        tabs.removeAllViews();
        int count = enabled.size() + 2;
        int each = Math.min(getResources().getConfiguration().screenWidthDp, 640) / count;
        float scale = getResources().getConfiguration().fontScale;
        tabs.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams lp;
        lp = new LinearLayout.LayoutParams(0, WRAP, 1);
        tabs.addView(tab("Home", "Home", R.drawable.ic_tab_home, false, this::showHome), lp);
        for (final SuiteLogic.Tool t : enabled) {
            boolean here = tool && t == current;
            tabs.addView(tab(SuiteLogic.tabLabel(t, each, scale), here ? t.title + ", open now" : "Switch to " + t.title,
                    t == SuiteLogic.Tool.LEDGER ? R.drawable.ic_tab_ledger : t == SuiteLogic.Tool.PDF ? R.drawable.ic_tab_pdf : R.drawable.ic_tab_ai,
                    here, () -> { if (!(screen == Screen.TOOL && t == current)) openTool(t, null); }), new LinearLayout.LayoutParams(0, WRAP, 1));
        }
        tabs.addView(tab("More", "Account, settings and sign out", R.drawable.ic_tab_more, false, this::menu), new LinearLayout.LayoutParams(0, WRAP, 1));
        int side = Math.max(0, (getResources().getConfiguration().screenWidthDp - 640) / 2);   // tablets: tabs stay together in the middle
        tabs.setPadding(dp(4 + side), 0, dp(4 + side), 0);
    }

    private View tab(String label, String says, int icon, boolean here, Runnable run) {
        LinearLayout tab = look.column();
        tab.setGravity(Gravity.CENTER);
        tab.setMinimumHeight(dp(58));
        tab.setPadding(0, dp(8), 0, dp(8));
        tab.setContentDescription(says);
        tab.setSelected(here);
        tab.setBackground(look.touch(Ui.NIGHT, Ui.R_CONTROL));
        ImageView i = look.image(icon, null);
        i.setImageTintList(ColorStateList.valueOf(here ? Ui.AMBER : Ui.MIST));
        tab.addView(i, new LinearLayout.LayoutParams(dp(24), dp(24)));
        TextView words = look.text(label, Ui.CAPTION, here ? Ui.AMBER : Ui.MIST, here);
        float scale = getResources().getConfiguration().fontScale;   // tab names grow a little with large text, not without end
        words.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, Ui.CAPTION * Math.min(scale, 1.15f) / Math.max(scale, 0.01f));
        words.setGravity(Gravity.CENTER);
        words.setSingleLine(true);
        tab.addView(words, look.lp(WRAP, WRAP, 0, 4));
        look.pressable(tab);
        tab.setOnClickListener(v -> { v.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK); run.run(); });
        return tab;
    }

    private void menu() {
        Ui.Sheet s = look.new Sheet(userName.isEmpty() ? "Trivedi" : userName, null);
        if (screen == Screen.TOOL) s.row(R.drawable.ic_reload, "Reload this page", () -> { Pane p = panes.get(current); if (p != null) reload(p); });
        s.row(R.drawable.ic_person, "My account", () -> openPage(SuiteLogic.BASE + "/account"));
        if ("ok".equals(lock.status())) s.toggle(R.drawable.ic_lock, "App lock (fingerprint or PIN)", lock.on(), this::setLock);
        s.row(R.drawable.ic_shield, "Privacy policy", () -> openPage(SuiteLogic.BASE + "/trivedi-privacy"));
        s.row(R.drawable.ic_delete, "Delete my account", () -> openPage(SuiteLogic.BASE + "/delete-account"));
        s.row(R.drawable.ic_leave, "Sign out", this::askSignOut);
        s.show();
    }

    private void setLock(boolean on) {
        lock.set(on);
        Pane p = panes.get(SuiteLogic.Tool.PDF);
        if (p != null) p.web.evaluateJavascript("window.__trivediLock&&(window.__trivediLock.on=" + lock.on() + ")", null);
    }

    private void privacy() {
        look.new Sheet("Privacy and delete account", null)
                .row(R.drawable.ic_shield, "Privacy policy", () -> openPage(SuiteLogic.BASE + "/trivedi-privacy"))
                .row(R.drawable.ic_delete, "Delete my account", () -> openPage(SuiteLogic.BASE + "/delete-account"))
                .show();
    }

    void showHome() {
        if (gate != null && !knowAccess) { show(Screen.SIGNIN); return; }   // not signed in: there is no Home yet
        boolean again = screen == Screen.HOME;
        if (homeView != null) content.removeView(homeView);
        home = new Home(look, SuiteLogic.greeting(Calendar.getInstance().get(Calendar.HOUR_OF_DAY), userName), userName, enabled, SuiteLogic.quickActions(enabled, ledgerScans), homeNote, gauge, !entered, new Home.Actions() {
            @Override public void open(SuiteLogic.Tool t) { openTool(t, null); }
            @Override public void quick(SuiteLogic.Quick q) { openTool(q.tool, null); press(q, 0); }
            @Override public void menu() { MainActivity.this.menu(); }
        });
        entered = true;
        SwipeRefreshLayout r = new SwipeRefreshLayout(this);   // pull down on Home: check again what is turned on
        r.setColorSchemeColors(Ui.AMBER);
        r.setProgressBackgroundColorSchemeColor(Ui.RAISED);
        r.addView(home.view);
        r.setOnRefreshListener(() -> { if (demo) r.setRefreshing(false); else checkAccess(false); });
        homeView = r;
        content.addView(homeView, new FrameLayout.LayoutParams(MATCH, MATCH));
        show(Screen.HOME);
        if (!again) Ui.fadeIn(homeView);
        askGauge();
    }

    /** A Home shortcut: once the app's page is ready, press the thing in it (give up quietly after a while; the app is open either way). */
    private void press(final SuiteLogic.Quick q, final int tries) {
        final Pane p = panes.get(q.tool);
        if (p == null || isFinishing() || screen != Screen.TOOL || current != q.tool) return;
        p.web.evaluateJavascript(q.script, v -> {
            if (!"true".equals(v)) { if (tries < (q == SuiteLogic.Quick.RECEIPT ? 300 : 40)) ui.postDelayed(() -> press(q, tries + 1), 300); return; }
            if (demo) Log.i(TAG, "shortcut " + q.name());
            if (q == SuiteLogic.Quick.ASK) {
                android.view.inputmethod.InputMethodManager k = (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                p.web.requestFocus();
                ui.postDelayed(() -> k.showSoftInput(p.web, 0), 150);
            }
        });
    }

    /** Does the website's Ledger Desk have receipt scanning? Then Home offers "Scan a receipt". */
    private void askScan() {
        final String cookie = CookieManager.getInstance().getCookie(SuiteLogic.BASE + "/");
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(SuiteLogic.SCAN_CHECK).openConnection();
                c.setConnectTimeout(6000);
                c.setReadTimeout(8000);
                c.setInstanceFollowRedirects(false);
                if (cookie != null) c.setRequestProperty("Cookie", cookie);
                int code = c.getResponseCode();
                if (code >= 500) return;
                final boolean has = SuiteLogic.scanCheckSays(code, c.getContentType());
                ui.post(() -> {
                    if (has == ledgerScans || !knowAccess) return;
                    ledgerScans = has;
                    prefs.edit().putBoolean("ledgerScans", has).apply();
                    if (screen == Screen.HOME) showHome();
                });
            } catch (Exception ignored) { } finally { if (c != null) c.disconnect(); }
        }).start();
    }

    /** "Mac: Ready / Busy" for Home, from the same call the chip inside TrivediAI makes, with the same sign-in. */
    private void askGauge() {
        if (demo || !enabled.contains(SuiteLogic.Tool.AI)) return;
        final String cookie = CookieManager.getInstance().getCookie(SuiteLogic.BASE + "/");
        if (cookie == null) return;
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(SuiteLogic.BASE + "/api/tai/load").openConnection();
                c.setConnectTimeout(6000);
                c.setReadTimeout(8000);
                c.setInstanceFollowRedirects(false);
                c.setRequestProperty("Cookie", cookie);
                c.setRequestProperty("x-ld", "1");
                if (c.getResponseCode() != 200) return;
                try (InputStream in = c.getInputStream()) {
                    JSONObject j = new JSONObject(readAll(in));
                    final String line = SuiteLogic.gaugeLine(j.optBoolean("online", true), j.optString("state"), j.optInt("busy"), j.optInt("max", 3));
                    ui.post(() -> setGauge(line));
                }
            } catch (Exception ignored) { } finally { if (c != null) c.disconnect(); }
        }).start();
    }

    void setGauge(String line) {
        gauge = line;
        if (home != null) home.hint(line);
    }

    /** "Saved to Downloads" with Open and Share, over whatever is on screen. */
    private void savedBar(String name, Uri uri, String mime) {
        savedBar.removeAllViews();
        savedBar.setGravity(Gravity.CENTER_VERTICAL);
        savedBar.setPadding(dp(16), dp(8), dp(8), dp(8));
        savedBar.setBackground(look.shape(Ui.RAISED, Ui.R_CARD));   // 20 = 12 (buttons) + 8 (padding)
        savedBar.setElevation(dp(6));
        LinearLayout words = look.column();
        words.addView(look.text("Saved to Downloads", Ui.BODY, Ui.PAPER, true));
        TextView n = look.text(name, Ui.CAPTION, Ui.MIST, false);
        n.setSingleLine(true);
        n.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        words.addView(n, look.lp(WRAP, WRAP, 0, 4));
        savedBar.addView(words, new LinearLayout.LayoutParams(0, WRAP, 1));
        for (final String what : new String[]{"Open", "Share"}) {
            TextView b = look.button(what, false);
            b.setPadding(dp(14), dp(12), dp(14), dp(12));
            b.setOnClickListener(v -> {
                savedBar.setVisibility(View.GONE);
                Intent i = what.equals("Open") ? new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime)
                        : new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                i.setClipData(ClipData.newRawUri(name, uri));
                try { startActivity(what.equals("Open") ? i : Intent.createChooser(i, "Share")); }
                catch (Exception e) { files.toast("No app on this phone can open this kind of file."); }
            });
            savedBar.addView(b, look.lp(WRAP, WRAP, 4, 0));
        }
        savedBar.setVisibility(View.VISIBLE);
        Ui.fadeIn(savedBar);
        ui.removeCallbacks(hideSaved);
        ui.postDelayed(hideSaved, 7000);
    }

    private final Runnable hideSaved = () -> { if (savedBar.getVisibility() == View.VISIBLE) Ui.fadeOut(savedBar); };

    // ---------------------------------------------------------------- files and words shared from other apps

    private void takeShare() {
        final SharedIn s = waitingShare;
        if (s == null || demo) return;
        waitingShare = null;
        if (!enabled.contains(s.tool)) { files.toast(s.tool.title + " is not turned on for your account."); return; }
        openTool(s.tool, null);
        new Thread(() -> {
            try {
                final JSONArray f = s.read(getContentResolver());
                ui.post(() -> handIn(s, f, 0));
            } catch (Throwable e) {
                String m = e.getMessage();
                files.toast(m != null && m.startsWith("That is") ? m : "Could not open that file.");
            }
        }).start();
    }

    /** Waits until the page is ready, then gives it the shared files. */
    private void handIn(final SharedIn s, final JSONArray f, final int tries) {
        final Pane p = panes.get(s.tool);
        if (p == null || isFinishing()) return;
        String ready = s.tool == SuiteLogic.Tool.PDF ? "typeof window.pdfAndroidOpen==='function'" : "!!(window.__trivediShare&&document.getElementById('q')&&(!window.trivediAI||window.trivediAI.ready))";
        p.web.evaluateJavascript(ready, v -> {
            if (!"true".equals(v)) {
                if (tries < 120) ui.postDelayed(() -> handIn(s, f, tries + 1), 500);
                else files.toast("The page did not open, so the file was not added. Share it again.");
                return;
            }
            if (s.tool == SuiteLogic.Tool.PDF) {
                for (int i = 0; i < f.length(); i++) {
                    JSONObject o = f.optJSONObject(i);
                    p.web.evaluateJavascript("window.pdfAndroidOpen(" + JSONObject.quote(o.optString("name")) + "," + JSONObject.quote(o.optString("b64")) + ")", null);
                }
            } else p.web.evaluateJavascript("window.__trivediShare(" + JSONObject.quote(s.text) + "," + f + ")", null);
        });
    }

    // ---------------------------------------------------------------- who is signed in, and what they have

    private static String readAll(InputStream in) throws java.io.IOException {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder sb = new StringBuilder();
        char[] b = new char[4096];
        int n;
        while ((n = r.read(b)) > 0 && sb.length() < 400000) sb.append(b, 0, n);
        return sb.toString();
    }

    /** Asks the website who is signed in and which apps they have (/api/my-access). first = the app is just starting or just signed in. */
    private void checkAccess(final boolean first) {
        if (demo || checking) return;
        checking = true;
        lastCheck = SystemClock.elapsedRealtime();
        final String cookie = CookieManager.getInstance().getCookie(SuiteLogic.BASE + "/");
        new Thread(() -> {
            int code = 0;
            JSONObject body = null;
            HttpURLConnection c = null;
            try {
                if (cookie == null || !cookie.contains("ld_s=")) code = 401;
                else {
                    c = (HttpURLConnection) new URL(SuiteLogic.BASE + "/api/my-access").openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestProperty("Cookie", cookie);
                    c.setRequestProperty("Accept", "application/json");
                    c.setRequestProperty("x-ld", "1");
                    code = c.getResponseCode();
                    if (code == 200) try (InputStream in = c.getInputStream()) { body = new JSONObject(readAll(in)); }
                }
            } catch (Exception e) { code = 0; } finally { if (c != null) c.disconnect(); }
            final int got = code;
            final JSONObject json = body;
            ui.post(() -> { checking = false; if (!isFinishing() && !isDestroyed()) answered(got, json, first); });
        }).start();
    }

    private void answered(int code, JSONObject json, boolean first) {
        if (homeView instanceof SwipeRefreshLayout) ((SwipeRefreshLayout) homeView).setRefreshing(false);
        if (code == 401) { signedOut(); return; }
        if (code == 200) checkDeleted = false;
        if (code == 200 && json != null) {
            JSONObject user = json.optJSONObject("user"), apps = json.optJSONObject("apps");
            if (user == null || apps == null) return;
            String who = user.optString("email", "") + "|" + user.optString("name", "");
            String before = prefs.getString("who", "");
            if (!before.isEmpty() && !before.equals(who)) { dropPanes(); WebStorage.getInstance().deleteAllData(); Jobs.clear(this); Upgrade.forget(this); returnTo = null; }   // another person: nothing of the last one stays
            userName = user.optString("name", "");
            List<SuiteLogic.Tool> now = SuiteLogic.enabled(apps.optBoolean("books"), apps.optBoolean("pdf"), apps.optBoolean("ai"), apps.optBoolean("aimedia"));
            boolean changed = !now.equals(enabled);
            enabled = now;
            knowAccess = true;
            homeNote = "";
            prefs.edit().putString("who", who).putString("name", userName).putString("apps", csv(now)).apply();
            boolean typedPassword = screen == Screen.SIGNIN;
            boolean signingIn = typedPassword || screen == Screen.LOADING;
            for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) if (!now.contains(t)) drop(t);
            if (now.contains(SuiteLogic.Tool.LEDGER)) askScan();
            if (signingIn) {
                keepSignInView();
                SuiteLogic.Tool only = SuiteLogic.openAfterSignIn(typedPassword, now);
                if (returnTo != null && now.contains(returnTo)) only = returnTo;
                returnTo = null;
                if (waitingShare != null) takeShare();
                else if (getIntent().getBooleanExtra("openAi", false) && now.contains(SuiteLogic.Tool.AI)) openTool(SuiteLogic.Tool.AI, null);
                else if (only != null) openTool(only, null); else showHome();
            } else if (screen == Screen.HOME) showHome();
            else if (screen == Screen.TOOL && !now.contains(current)) showHome();
            else if (changed) updateBars();
            return;
        }
        // the website could not be reached
        if (!knowAccess && first) {
            String saved = prefs.getString("apps", null);
            if (saved != null) {
                enabled = fromCsv(saved);
                userName = prefs.getString("name", "");
                knowAccess = true;
                homeNote = offline() + " Then pull down to check again.";
                showHome();
            } else openSignIn();   // shows its own "Try again" if there is no internet
        } else if (screen == Screen.HOME) { homeNote = offline() + " Then pull down to check again."; showHome(); }
        else if (screen == Screen.SIGNIN) files.toast(offline());
    }

    private boolean connected() {
        android.net.ConnectivityManager m = (android.net.ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        android.net.NetworkInfo n = m == null ? null : m.getActiveNetworkInfo();
        return n != null && n.isConnected();
    }

    private String offline() {
        return connected() ? "trivedipos.com is not answering. Wait a minute." : "You're offline. Check Wi-Fi or mobile data.";
    }

    private static String csv(List<SuiteLogic.Tool> l) {
        StringBuilder sb = new StringBuilder();
        for (SuiteLogic.Tool t : l) sb.append(t.name()).append(',');
        return sb.toString();
    }

    private static List<SuiteLogic.Tool> fromCsv(String s) {
        List<SuiteLogic.Tool> out = new ArrayList<>();
        for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) if (Arrays.asList(s.split(",")).contains(t.name())) out.add(t);
        return out;
    }

    void openSignIn() {
        closePopup();
        if (gate == null) gate = newPane(null, "page");
        gate.started = true;
        show(Screen.SIGNIN);
        gate.web.loadUrl(SuiteLogic.inApp(SIGNIN_URL));
    }

    /**
     * The sign-in page unlocks the person's books inside its own web view. That web view therefore becomes Ledger Desk's,
     * so the password is not asked a second time. Without Ledger Desk it is thrown away.
     */
    private void keepSignInView() {
        if (gate == null) return;
        Pane g = gate;
        gate = null;
        if (enabled.contains(SuiteLogic.Tool.LEDGER) && !panes.containsKey(SuiteLogic.Tool.LEDGER)) {
            content.removeView(g.frame);
            drop(g);
            Pane p = newPane(SuiteLogic.Tool.LEDGER, "ledger", g.web);
            p.started = false;
            p.clearHistory = true;
            panes.put(SuiteLogic.Tool.LEDGER, p);
        } else destroy(g);
    }

    private void signedOut() {
        if (screen == Screen.SIGNIN) return;
        if (screen == Screen.TOOL) returnTo = current;
        else if (screen == Screen.PAGE) returnTo = cameFromTool ? current : null;
        // signed out from the delete-account page: the account is gone, so nothing of it stays on the phone
        if (checkDeleted || page != null && String.valueOf(page.web.getUrl()).contains("/delete-account")) { returnTo = null; forgetPerson(); }
        checkDeleted = false;
        dropPanes();
        enabled = new ArrayList<>();
        knowAccess = false;
        openSignIn();
    }

    private void askSignOut() {
        look.new Sheet("Sign out?", "You will sign in again to use Ledger Desk, PdfStudio and TrivediAI on this phone.")
                .buttons("Sign out", this::signOut, "Stay signed in").show();
    }

    private void signOut() {
        if (demo) return;
        CookieManager cm = CookieManager.getInstance();
        final String cookie = cm.getCookie(SuiteLogic.BASE + "/"), pdfCookie = cm.getCookie(SuiteLogic.BASE + "/pdfstudio/");
        new Thread(() -> {
            post("/api/logout", cookie);
            post("/pdfstudio/api/logout", pdfCookie);
        }).start();
        // ends the session on this phone even with no internet. The "trust this device" cookie (ld_t) stays.
        cm.setCookie(SuiteLogic.BASE + "/", "ld_s=; Path=/; Max-Age=0; Secure");
        cm.setCookie(SuiteLogic.BASE + "/pdfstudio", "pdfs_session=; Path=/pdfstudio; Max-Age=0; Secure");
        cm.flush();
        dropPanes();
        forgetPerson();
        returnTo = null;
        enabled = new ArrayList<>();
        knowAccess = false;
        openSignIn();
    }

    /** Everything the app and the pages keep about the signed-in person (the app lock setting belongs to the phone and stays). */
    private void forgetPerson() {
        prefs.edit().clear().apply();
        Jobs.clear(this);
        Upgrade.forget(this);
        ((android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancelAll();
        gauge = "";
        userName = "";
        WebStorage.getInstance().deleteAllData();   // recent PDFs and drafts kept by the pages
        deleteFolder(new File(getCacheDir(), "shared"));
        deleteFolder(new File(getCacheDir(), "camera"));
    }

    private static void deleteFolder(File d) {
        File[] f = d.listFiles();
        if (f != null) for (File x : f) x.delete();
    }

    private static void post(String path, String cookie) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(SuiteLogic.BASE + path).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("x-ld", "1");
            c.setRequestProperty("Origin", SuiteLogic.BASE);
            c.setRequestProperty("Content-Type", "application/json");
            if (cookie != null) c.setRequestProperty("Cookie", cookie);
            try (OutputStream o = c.getOutputStream()) { o.write("{}".getBytes(StandardCharsets.UTF_8)); }
            c.getResponseCode();
        } catch (Exception ignored) { } finally { if (c != null) c.disconnect(); }
    }

    // ---------------------------------------------------------------- opening apps and pages

    void openTool(SuiteLogic.Tool t, String url) {
        closePopup();
        if (!enabled.contains(t)) { files.toast(t.title + " is not turned on for your account."); return; }
        Pane p = panes.get(t);
        if (p == null) { p = newPane(t, t == SuiteLogic.Tool.LEDGER ? "ledger" : t == SuiteLogic.Tool.PDF ? "pdf" : "ai"); panes.put(t, p); }
        current = t;
        prefs.edit().putString("last", t.name()).apply();
        show(Screen.TOOL);
        p.web.requestFocus();
        if (url == null && !p.started && demo) { p.started = true; Demo.load(this, t); return; }
        if (url != null || !p.started) {
            p.started = true;
            p.web.loadUrl(SuiteLogic.inApp(url != null ? url : t.url()));
        }
    }

    private String pageUrl;

    private void openPage(String url) {
        closePopup();
        pageUrl = url;
        if (screen != Screen.PAGE) cameFromTool = screen == Screen.TOOL;
        if (page == null) page = newPane(null, "page");
        page.started = true;
        page.clearHistory = true;
        show(Screen.PAGE);
        page.web.loadUrl(SuiteLogic.inApp(url));
    }

    private void leavePage() {
        // the account may have been deleted or signed out on that page: ask the website again
        boolean account = page != null && !String.valueOf(page.web.getUrl()).contains("privacy");
        final boolean deleting = page != null && String.valueOf(page.web.getUrl()).contains("/delete-account");
        if (account && knowAccess) { if (deleting) checkDeleted = true; checkAccess(false); }
        if (page != null) { destroy(page); page = null; }
        if (current != null && panes.containsKey(current) && cameFromTool) show(Screen.TOOL); else showHome();
    }

    private boolean cameFromTool;
    private boolean checkDeleted;             // just left the delete-account page: "signed out" now means the account is gone

    /** A link in one of our web views. true = we dealt with it, the web view must not load it. */
    private boolean link(Pane from, Uri uri) {
        SuiteLogic.Route r = SuiteLogic.route(uri.toString());
        boolean signingIn = from == gate;
        switch (r.kind) {
            case INSIDE: return false;
            case SIGN_IN:
                if (signingIn) return false;
                checkAccess(false);   // signed out in there? Then the sign-in screen comes up.
                return true;
            case HOME:
                if (signingIn) { checkAccess(false); return true; }
                checkAccess(false);
                showHome();
                return true;
            case ACCOUNT:
                if (signingIn) {
                    if ("/account".equals(uri.getPath())) { CookieManager.getInstance().flush(); checkAccess(true); return true; }   // signed in
                    return false;
                }
                if (from == page) return false;
                openPage(uri.toString());
                return true;
            case TOOL:
                if (signingIn) { checkAccess(true); return true; }
                if (from.tool == r.tool) return false;
                openTool(r.tool, uri.toString());
                return true;
            case BROWSER: browser(uri); return true;
            default: return true;
        }
    }

    private void browser(Uri u) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (Exception e) { files.toast("No app on this phone can open that link."); }
    }

    private void reload(Pane p) {
        p.failed = false;
        p.failedUrl = null;
        hideError(p);
        String u = p.web.getUrl();
        if (u == null || u.startsWith("about:") || u.startsWith("chrome-error:")) p.web.loadUrl(SuiteLogic.inApp(p == gate ? SIGNIN_URL : p.tool != null ? p.tool.url() : SuiteLogic.BASE + "/account"));
        else p.web.reload();
    }

    // ---------------------------------------------------------------- web views

    private void settings(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        w.setBackgroundColor(Ui.NIGHT);
        w.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);   // password managers can fill the sign-in
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false);
    }

    private Pane newPane(SuiteLogic.Tool tool, String kind) { return newPane(tool, kind, new WebView(this)); }

    private Pane newPane(SuiteLogic.Tool tool, String kind, final WebView web) {
        trace("web view for " + kind);
        final Pane p = new Pane();
        p.tool = tool;
        p.web = web;
        boolean fresh = web.getTag() == null;
        web.setTag(p);
        if (fresh) {
            settings(web);
            web.getSettings().setUserAgentString(SuiteLogic.userAgent(web.getSettings().getUserAgentString(), versionName(), "pdf".equals(kind)));
            web.getSettings().setSupportMultipleWindows(true);
        }
        setUpScripts(web, kind, fresh);
        web.setDownloadListener((url, agent, disposition, mime, len) -> {
            if (url.startsWith("blob:") || url.startsWith("data:")) { web.evaluateJavascript("(function(u){var a=document.createElement('a');a.href=u;a.download='';a.click()})(" + JSONObject.quote(url) + ")", null); return; }
            files.download(url, agent, mime, Files.guess(url, disposition, mime));
        });
        web.setWebChromeClient(chrome(web));
        web.setWebViewClient(client());

        p.frame = new SwipeRefreshLayout(this);
        p.frame.setColorSchemeColors(Ui.AMBER);
        p.frame.setProgressBackgroundColorSchemeColor(Ui.RAISED);
        FrameLayout box = new FrameLayout(this);
        p.box = box;
        box.addView(web, new FrameLayout.LayoutParams(MATCH, MATCH));
        p.placeholder = placeholder(tool);
        box.addView(p.placeholder, new FrameLayout.LayoutParams(MATCH, MATCH));
        View line = new View(this);   // the thin line that shows a page is loading
        line.setBackgroundColor(Ui.AMBER);
        line.setPivotX(0);
        line.setVisibility(View.GONE);
        p.progress = line;
        box.addView(line, new FrameLayout.LayoutParams(MATCH, dp(2), Gravity.TOP));
        p.frame.addView(box, new ViewGroup.LayoutParams(MATCH, MATCH));
        // pull to refresh in Ledger Desk only: TrivediAI would lose what is typed, and PdfStudio's page is drawn on with the finger
        p.frame.setEnabled(tool == SuiteLogic.Tool.LEDGER);
        p.frame.setOnChildScrollUpCallback((parent, child) -> !p.canPull || p.web.getScrollY() > 0);
        p.frame.setOnRefreshListener(() -> { reload(p); ui.postDelayed(() -> p.frame.setRefreshing(false), 1500); });
        web.setOnTouchListener((v, e) -> { if (e.getActionMasked() == MotionEvent.ACTION_DOWN) p.canPull = false; return false; });
        p.frame.setVisibility(View.INVISIBLE);
        content.addView(p.frame, new FrameLayout.LayoutParams(MATCH, MATCH));
        return p;
    }

    private View placeholder(SuiteLogic.Tool t) {
        LinearLayout l = look.column();
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(Ui.NIGHT);
        l.addView(look.image(t == null ? R.drawable.ic_splash_mark : Ui.appIcon(t), null), look.lp(dp(t == null ? 128 : 56), dp(t == null ? 128 : 56), 0, 0));
        if (t != null) l.addView(look.text(t.title, Ui.BODY, Ui.MIST, false), look.lp(WRAP, WRAP, 0, 16));
        l.setContentDescription("Opening " + (t == null ? "trivedipos.com" : t.title));
        return l;
    }

    private void showError(Pane p) {
        hideError(p);
        boolean on = connected();
        p.error = look.state(on ? R.drawable.ic_reload : R.drawable.ic_offline, on ? "trivedipos.com is not answering" : "You're offline",
                on ? "Wait a minute, then tap Try again." : "Check Wi-Fi or mobile data, then tap Try again.", "Try again", () -> reload(p));
        p.box.addView(p.error, new FrameLayout.LayoutParams(MATCH, MATCH));
        p.placeholder.setVisibility(View.GONE);
        p.progress.setVisibility(View.GONE);
        updateBars();
    }

    private void hideError(Pane p) {
        if (p.error != null) p.box.removeView(p.error);
        p.error = null;
    }

    /** Our helper script and message channel, only for pages of trivedipos.com. */
    private void setUpScripts(final WebView web, String kind, boolean fresh) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            if (fresh) files.toast("Please update \"Android System WebView\" in Google Play: saving files and printing need it.");
            return;
        }
        if (fresh) WebViewCompat.addWebMessageListener(web, "TrivediNative", ORIGINS, (view, message, origin, isMainFrame, reply) -> {
            if (!isMainFrame || !SuiteLogic.isOurHost(origin.getHost()) || !"https".equals(origin.getScheme())) return;
            Object pane = view.getTag();
            if (pane instanceof Pane && message.getData() != null) message((Pane) pane, message.getData());
        });
        // The sign-in web view later becomes Ledger Desk's, so it (and the account screen) get the Ledger Desk script from the start.
        if (fresh) WebViewCompat.addDocumentStartJavaScript(web, "window.__trivediTool=" + JSONObject.quote("page".equals(kind) ? "ledger" : kind)
                + ";" + SuiteLogic.appFlag(versionName())
                + Upgrade.script(this)
                + "window.__trivediVersion=" + JSONObject.quote(versionName()) + ";window.__trivediSpeech=" + Voice.available(this)
                + ";window.__trivediLock={status:" + JSONObject.quote(lock.status()) + ",on:" + lock.on() + "};\n" + shim, ORIGINS);
    }

    /** A message from our helper script (assets/shim.js). */
    private void message(Pane p, String data) {
        try {
            JSONObject m = new JSONObject(data);
            String t = m.optString("t");
            if (demo) Log.i(TAG, "message " + t + " " + m.optString("name"));
            boolean pdf = p.tool == SuiteLogic.Tool.PDF, ai = p.tool == SuiteLogic.Tool.AI;
            switch (t) {
                case "pull": p.canPull = m.optBoolean("ok"); break;
                case "chrome": p.chrome = SuiteLogic.parseColor(m.optString("color")); if (screen == Screen.TOOL && panes.get(current) == p || screen == Screen.SIGNIN && p == gate) updateBars(); break;
                case "layout": p.ownLayout = m.optBoolean("own");   // each new page says for itself (not reset on page start: that can arrive after this)
                    if (demo) Log.i(TAG, "layout own " + p.ownLayout); if (screen == Screen.TOOL && panes.get(current) == p) updateBars(); break;
                // TrivediAI's page only (it is the only one given these two calls, in shim.js). "apps" takes nothing from the page and only opens
                // the list the "Apps" row opens. "tabs" says whether the page's own tabs (with their "Apps" button) are showing.
                case "apps": if (ai && screen == Screen.TOOL && panes.get(current) == p && popup == null && SystemClock.elapsedRealtime() - appsAsked > 700) { appsAsked = SystemClock.elapsedRealtime(); apps(); } break;
                case "tabs": if (ai) pageTabs(p, m.optBoolean("on")); break;
                case "save": {
                    String mime = m.optString("mime");
                    files.save(Base64.decode(m.optString("data"), Base64.DEFAULT), mime, SuiteLogic.fileName(m.optString("name"), null, null, mime), null);
                    break;
                }
                case "url": {
                    String url = m.optString("url");
                    if (SuiteLogic.isOurHost(Uri.parse(url).getHost())) files.download(url, p.web.getSettings().getUserAgentString(), null, SuiteLogic.fileName(m.optString("name"), null, url, null));
                    else browser(Uri.parse(url));
                    break;
                }
                case "tooBig": files.toast("That file is too big to save here."); break;
                case "saveFailed": files.toast("Could not save the file."); break;
                case "print": printPage(p.web, p.tool == null ? "Trivedi" : p.tool.title); break;
                case "printHtml": if (ai) printHtml(m.optString("html")); break;
                case "pdfSave": if (pdf) {
                    String name = SuiteLogic.fileName(m.optString("name"), null, null, "application/pdf");
                    final WebView w = p.web;
                    files.save(pdfBytes(m), mimeOf(name), name, saved -> w.evaluateJavascript("window.pdfAndroidSaved&&window.pdfAndroidSaved(" + (saved != null) + "," + JSONObject.quote(saved != null ? saved : "Could not save.") + ")", null));
                } break;
                case "pdfShare": if (pdf) { String name = SuiteLogic.fileName(m.optString("name"), null, null, "application/pdf"); files.share(pdfBytes(m), mimeOf(name), name); } break;
                case "pdfPrint": if (pdf) files.printPdf(SuiteLogic.fileName(m.optString("name"), null, null, "application/pdf"), pdfBytes(m)); break;
                case "speak": if (ai) speak(m.optString("text"), m.optString("lang")); break;
                case "hush": if (ai && tts != null) tts.stop(); ttsWaiting = null; break;
                case "copy":
                    ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Copied", m.optString("text")));
                    break;
                case "shareText":
                    startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, m.optString("text")), "Share"));
                    break;
                case "job": if (ai) { Jobs.seen(this, m.optString("job"), m.optString("mode"), m.optString("state")); if (!SuiteLogic.jobFinished(m.optString("state"))) files.askNotif(); } break;
                case "mic": if (ai) listen(p, m.optString("lang")); break;
                case "micStop": voice.stop(); break;
                case "micAbort": voice.cancel(); break;
                case "lock": if (pdf) setLock(m.optBoolean("on")); break;
                default: break;
            }
        } catch (Throwable e) {
            Log.w(TAG, "message", e);
            files.toast("That did not work.");
        }
    }

    private long appsAsked;

    /** A new page is on the screen: ask it whether its own tabs are showing, so a page without them always gets our "Apps" row back. */
    private void askTabs(final Pane p) {
        if (p.tool != SuiteLogic.Tool.AI || !p.pageTabs) return;
        final WebView w = p.web;
        w.evaluateJavascript("(function(){try{return !!(window.__trivediTabs&&window.__trivediTabs())}catch(e){return false}})()", v -> {
            if (w.getTag() == p && !"true".equals(v)) pageTabs(p, false);
        });
    }

    /**
     * The page's own tabs came or went. "Showing" is believed at once (our row goes). "Not showing" waits a moment, because every new page
     * starts with it and TrivediAI's next page says "showing" right after: without the wait the row would flash on each change of page.
     */
    private void pageTabs(final Pane p, boolean on) {
        final int turn = ++p.tabsTurn;
        if (on) { if (!p.pageTabs) { p.pageTabs = true; if (screen == Screen.TOOL && panes.get(current) == p) updateBars(); tabsLog(p); } return; }
        if (!p.pageTabs) return;
        ui.postDelayed(() -> {
            if (p.tabsTurn != turn || isFinishing() || isDestroyed()) return;
            p.pageTabs = false;
            if (screen == Screen.TOOL && panes.get(current) == p) updateBars();
            tabsLog(p);
        }, 1200);
    }

    /** Test builds only: one line in the phone's log for the self-test. */
    private void tabsLog(Pane p) { if (demo) Log.i(TAG, "page tabs " + p.pageTabs + ", Apps row " + (appsRow.getVisibility() == View.VISIBLE ? "shown" : "gone")); }

    private static byte[] pdfBytes(JSONObject m) {
        String b = m.optString("data");
        if (b.startsWith("data:")) b = b.substring(b.indexOf(',') + 1);
        return Base64.decode(b, Base64.DEFAULT);
    }

    private static String mimeOf(String name) {
        String n = name.toLowerCase(Locale.ROOT);
        return n.endsWith(".png") ? "image/png" : n.endsWith(".jpg") || n.endsWith(".jpeg") ? "image/jpeg" : n.endsWith(".txt") ? "text/plain" : "application/pdf";
    }

    private WebViewClient client() {
        return new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                if (!req.isForMainFrame()) return false;   // previews inside a page load inside their own frame
                Object p = view.getTag();
                return p instanceof Pane && link((Pane) p, req.getUrl());
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                Object o = view.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                if (url != null && url.equals(p.failedUrl)) p.failedUrl = null;   // this is the error answer itself arriving
                else { p.failed = false; hideError(p); }
                // in case the page moved on without asking: signed in
                if (p == gate && url != null && SuiteLogic.route(url).kind == SuiteLogic.Kind.ACCOUNT && "/account".equals(Uri.parse(url).getPath())) { view.stopLoading(); CookieManager.getInstance().flush(); checkAccess(true); }
            }
            @Override public void onPageFinished(WebView view, String url) {
                Object o = view.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                p.frame.setRefreshing(false);
                if (p.placeholder.getVisibility() == View.VISIBLE) Ui.fadeOut(p.placeholder);
                p.progress.setVisibility(View.GONE);
                askTabs(p);
                CookieManager.getInstance().flush();
                tellInset(p);
                if (p.clearHistory && !p.failed) { p.clearHistory = false; view.clearHistory(); }
                // PdfStudio shows its own sign-in form when the session has ended
                if (p.tool == SuiteLogic.Tool.PDF && view.getTitle() != null && view.getTitle().contains("Sign in")) checkAccess(false);
            }
            @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) { updateBack(); }
            @Override public void onPageCommitVisible(WebView view, String url) { Object o = view.getTag(); if (o instanceof Pane) askTabs((Pane) o); }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) { if (req.isForMainFrame()) fail(view, null); }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse resp) { if (req.isForMainFrame() && resp.getStatusCode() >= 500) fail(view, req.getUrl().toString()); }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android closed the page to free memory: start the screens again instead of crashing
                trace("renderer gone, crashed=" + (Build.VERSION.SDK_INT >= 26 && detail.didCrash()));
                ui.post(MainActivity.this::recreate);
                return true;
            }
            private void fail(WebView view, String errorAnswerFor) {
                Object o = view.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                p.failed = true;
                p.failedUrl = errorAnswerFor;
                showError(p);
            }
        };
    }

    private WebChromeClient chrome(final WebView owner) {
        return new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) { return showChooser(cb, p); }
            @Override public void onProgressChanged(WebView w, int percent) {
                Object o = w.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                p.progress.setVisibility(percent < 100 && !p.failed ? View.VISIBLE : View.GONE);
                p.progress.setScaleX(Math.max(5, percent) / 100f);
                if (percent >= 90 && p.placeholder.getVisibility() == View.VISIBLE && !p.failed) Ui.fadeOut(p.placeholder);
            }
            @Override public void onPermissionRequest(PermissionRequest req) { webPermission(owner, req); }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) { if (pendingPerm == req) pendingPerm = null; }
            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message result) {
                if (!userGesture) return false;
                closePopup();
                WebView w = newPopup();
                ((WebView.WebViewTransport) result.obj).setWebView(w);
                result.sendToTarget();
                return true;
            }
        };
    }

    // ---------------------------------------------------------------- windows a page opens (previews, full-size pictures, links)

    private WebView newPopup() {
        final WebView w = new WebView(this);   // no helper script and no message channel in here
        settings(w);
        w.getSettings().setBuiltInZoomControls(true);
        w.getSettings().setDisplayZoomControls(false);
        w.getSettings().setSupportZoom(true);
        w.getSettings().setUseWideViewPort(true);
        w.setWebViewClient(new WebViewClient() {
            private boolean away(String url) {
                SuiteLogic.Route r = SuiteLogic.route(url);
                if (r.kind == SuiteLogic.Kind.INSIDE) return false;
                if (r.kind == SuiteLogic.Kind.TOOL && url.startsWith(SuiteLogic.BASE)) return false;   // e.g. PdfStudio's "verify" page, a video page
                ui.post(() -> { if (popup != w) return; closePopup(); if (r.kind == SuiteLogic.Kind.BROWSER) browser(Uri.parse(url)); else if (r.kind == SuiteLogic.Kind.ACCOUNT) openPage(url); });
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) { return req.isForMainFrame() && away(req.getUrl().toString()); }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) { if (url != null && !url.startsWith("about:") && away(url)) view.stopLoading(); }
        });
        w.setDownloadListener((url, agent, disposition, mime, len) -> {
            if (url.startsWith("https://")) files.download(url, agent, mime, Files.guess(url, disposition, mime));
            else files.toast("Use the Download button on the card to save this.");
            ui.post(this::closePopup);
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public void onCloseWindow(WebView window) { closePopup(); }
        });
        popup = w;
        popupBox.addView(w, new FrameLayout.LayoutParams(MATCH, MATCH));
        popupBox.setVisibility(View.VISIBLE);
        updateBars();
        return w;
    }

    private void closePopup() {
        if (popup == null) return;
        WebView w = popup;
        popup = null;
        popupBox.removeAllViews();
        popupBox.setVisibility(View.GONE);
        w.destroy();
        updateBars();
    }

    private void drop(Pane p) { p.web.setOnTouchListener(null); ViewGroup parent = (ViewGroup) p.web.getParent(); if (parent != null) parent.removeView(p.web); }

    private void destroy(Pane p) {
        trace("web view gone " + (p.tool == null ? "page" : p.tool.name()));
        content.removeView(p.frame);
        drop(p);
        p.web.setTag(null);
        p.web.destroy();
    }

    private void drop(SuiteLogic.Tool t) {
        Pane p = panes.remove(t);
        if (p != null) destroy(p);
    }

    private void dropPanes() {
        closePopup();
        for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) drop(t);
        if (page != null) { destroy(page); page = null; }
        if (gate != null) { destroy(gate); gate = null; }
        current = null;
    }

    // ---------------------------------------------------------------- printing and reading aloud

    private void printPage(final WebView w, String name) {
        try {
            final PrintDocumentAdapter inner = w.createPrintDocumentAdapter(name);
            ((PrintManager) getSystemService(PRINT_SERVICE)).print(name, new PrintDocumentAdapter() {
                @Override public void onStart() { inner.onStart(); }
                @Override public void onLayout(PrintAttributes o, PrintAttributes n, android.os.CancellationSignal c, LayoutResultCallback cb, Bundle x) { inner.onLayout(o, n, c, cb, x); }
                @Override public void onWrite(android.print.PageRange[] pages, android.os.ParcelFileDescriptor d, android.os.CancellationSignal c, WriteResultCallback cb) { inner.onWrite(pages, d, c, cb); }
                @Override public void onFinish() { inner.onFinish(); if (w.getTag() != null) w.evaluateJavascript("window.dispatchEvent(new Event('afterprint'))", null); }
            }, new PrintAttributes.Builder().build());
        } catch (Exception e) { files.toast("Could not print."); }
    }

    /** A document the AI wrote: drawn in a web view with scripts OFF and no access to the site, only to print it. */
    private void printHtml(String html) {
        if (html == null || html.isEmpty()) return;
        printWeb = new WebView(this);
        printWeb.getSettings().setJavaScriptEnabled(false);
        printWeb.getSettings().setAllowFileAccess(false);
        printWeb.getSettings().setBlockNetworkLoads(true);
        printWeb.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) { return true; }
            @Override public void onPageFinished(WebView view, String url) {
                try { ((PrintManager) getSystemService(PRINT_SERVICE)).print("TrivediAI document", view.createPrintDocumentAdapter("TrivediAI document"), new PrintAttributes.Builder().build()); }
                catch (Exception e) { files.toast("Could not print."); }
            }
        });
        printWeb.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private void speak(String words, String lang) {
        if (words == null || words.isEmpty()) return;
        if (tts == null) {
            ttsWaiting = new String[]{words, lang};
            tts = new TextToSpeech(this, status -> {
                ttsReady = status == TextToSpeech.SUCCESS;
                if (!ttsReady) { files.toast("This phone cannot read aloud."); spoken(); return; }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { }
                    @Override public void onDone(String id) { if (id.startsWith("last")) ui.post(MainActivity.this::spoken); }
                    @Override public void onError(String id) { ui.post(MainActivity.this::spoken); }
                });
                if (ttsWaiting != null) { say(ttsWaiting[0], ttsWaiting[1]); ttsWaiting = null; }
            });
        } else if (ttsReady) say(words, lang);
        else ttsWaiting = new String[]{words, lang};
    }

    private void say(String words, String lang) {
        tts.stop();
        if (lang != null && !lang.isEmpty()) tts.setLanguage(Locale.forLanguageTag(lang));
        int max = Math.min(3500, TextToSpeech.getMaxSpeechInputLength() - 1);
        for (int i = 0, n = 0; i < words.length(); n++) {
            int end = Math.min(words.length(), i + max);
            if (end < words.length()) { int sp = words.lastIndexOf(' ', end); if (sp > i) end = sp; }
            tts.speak(words.substring(i, end), n == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, (end >= words.length() ? "last" : "part") + n);
            i = end;
        }
    }

    private void spoken() {
        Pane p = panes.get(SuiteLogic.Tool.AI);
        if (p != null) p.web.evaluateJavascript("window.__trivediSpoken&&window.__trivediSpoken()", null);
    }

    // ---------------------------------------------------------------- speaking instead of typing

    private static final int REQ_MIC = 5;
    private Pane micPane;
    private String micLang = "en-US";

    private void listen(Pane p, String lang) {
        micPane = p;
        micLang = lang.isEmpty() ? "en-US" : lang;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC); return; }
        voice.start(this, micLang, new Voice.Heard() {
            @Override public void words(String text, boolean last) { heard("words(" + JSONObject.quote(text) + "," + last + ")"); }
            @Override public void error(String code) { if (code.equals("not-allowed")) micRefused(); else heard("error(" + JSONObject.quote(code) + ")"); }
            @Override public void end() { heard("end()"); }
        });
    }

    private void micRefused() {
        files.toast("Turn on the microphone: Settings > Apps > Trivedi.");
        heard("error('aborted')");   // the page stops listening without its own message
        heard("end()");
    }

    private void heard(String call) {
        if (micPane != null && micPane.web.getTag() == micPane) micPane.web.evaluateJavascript("window.__trivediSR&&window.__trivediSR." + call, null);
    }

    // ---------------------------------------------------------------- camera, microphone, choosing files

    /** The pages may use the camera (PdfStudio's scanner) and the microphone (speaking instead of typing); only our own site. */
    private void webPermission(WebView from, PermissionRequest req) {
        Uri o = req.getOrigin();
        Object p = from.getTag();
        if (!"https".equals(o.getScheme()) || !SuiteLogic.isOurHost(o.getHost()) || !(p instanceof Pane) || ((Pane) p).tool == null) { req.deny(); return; }
        List<String> need = new ArrayList<>();
        for (String r : req.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) need.add(Manifest.permission.RECORD_AUDIO);
            else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r) && ((Pane) p).tool == SuiteLogic.Tool.PDF) need.add(Manifest.permission.CAMERA);
            else { req.deny(); return; }
        }
        boolean have = true;
        for (String n : need) have &= checkSelfPermission(n) == PackageManager.PERMISSION_GRANTED;
        if (have) { req.grant(req.getResources()); return; }
        if (pendingPerm != null) pendingPerm.deny();
        pendingPerm = req;
        requestPermissions(need.toArray(new String[0]), REQ_WEB_PERM);
    }

    @Override public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        boolean ok = results.length > 0;
        for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
        if (req == REQ_MIC) {
            if (ok && micPane != null) listen(micPane, micLang); else micRefused();
        } else if (req == REQ_WEB_PERM && pendingPerm != null) {
            if (ok) pendingPerm.grant(pendingPerm.getResources()); else { pendingPerm.deny(); files.toast("Not allowed. See Settings > Apps > Trivedi."); }
            pendingPerm = null;
        } else if (req == REQ_CAM_CHOOSER && pendingParams != null) {
            launchChooser(pendingParams, ok);
            pendingParams = null;
        } else files.onPermission(req, ok);
    }

    private boolean showChooser(ValueCallback<Uri[]> cb, WebChromeClient.FileChooserParams p) {
        if (fileCb != null) fileCb.onReceiveValue(null);
        fileCb = cb;
        boolean images = false;
        for (String a : p.getAcceptTypes()) {
            String x = a == null ? "" : a.toLowerCase(Locale.ROOT);
            images |= x.contains("image/") || x.contains(".jpg") || x.contains(".png") || x.contains(".jpeg");
        }
        if (images && getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) launchChooser(p, true);
            else { pendingParams = p; requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAM_CHOOSER); }
        } else launchChooser(p, false);
        return true;
    }

    private static String toMime(String a) {
        String x = a.trim().toLowerCase(Locale.ROOT);
        if (x.indexOf('/') > 0) return x;
        switch (x) {
            case ".pdf": return "application/pdf";
            case ".jpg": case ".jpeg": return "image/jpeg";
            case ".png": return "image/png";
            case ".webp": return "image/webp";
            default: return null;
        }
    }

    private void launchChooser(WebChromeClient.FileChooserParams p, boolean withCamera) {
        try {
            List<String> mimes = new ArrayList<>();
            boolean unknown = false;   // e.g. ".csv,.qbo": Android has no kind for some endings, so then every file must be choosable
            for (String a : p.getAcceptTypes()) {
                if (a == null) continue;
                for (String part : a.split(",")) {
                    if (part.trim().isEmpty()) continue;
                    String m = toMime(part);
                    if (m == null) unknown = true; else if (!mimes.contains(m)) mimes.add(m);
                }
            }
            Intent get = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
            if (!unknown && mimes.size() == 1) get.setType(mimes.get(0));
            else {
                get.setType("*/*");
                if (!unknown && mimes.size() > 1) get.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
            }
            if (p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) get.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            Intent chooser = Intent.createChooser(get, "Choose file");
            cameraFile = null;
            if (withCamera) {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                cameraFile = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
                Uri out = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).path("/camera/" + cameraFile.getName()).build();
                Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, out);
                cam.setClipData(ClipData.newRawUri("photo", out));
                cam.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
            }
            lock.expectReturn = true;
            // "Take a photo" asks for the camera itself: open it straight away
            Intent direct = p.isCaptureEnabled() && withCamera ? (Intent) ((android.os.Parcelable[]) chooser.getParcelableArrayExtra(Intent.EXTRA_INITIAL_INTENTS))[0] : null;
            startActivityForResult(direct != null ? direct : chooser, REQ_FILE);
        } catch (ActivityNotFoundException e) {
            if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == Lock.REQ_UNLOCK) { lock.result(res == RESULT_OK); return; }
        if (req != REQ_FILE || fileCb == null) return;
        Uri[] out = null;
        if (res == RESULT_OK) {
            if (data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    List<Uri> list = new ArrayList<>();
                    for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) list.add(clip.getItemAt(i).getUri());
                    if (!list.isEmpty()) out = list.toArray(new Uri[0]);
                }
                if (out == null && data.getData() != null) out = new Uri[]{data.getData()};
            }
            if (out == null && cameraFile != null && cameraFile.length() > 0) out = new Uri[]{Uri.fromFile(cameraFile)};
        }
        fileCb.onReceiveValue(out);
        fileCb = null;
    }

    // ---------------------------------------------------------------- back, pause, resume

    /**
     * Android 13+ predictive back: the app takes "back" only while it has somewhere to go; on Home and on the first sign-in page the
     * phone shows its own "back to the home screen" movement.
     */
    private void updateBack() {
        if (Build.VERSION.SDK_INT < 33) return;
        boolean ours = popup != null || screen == Screen.TOOL || screen == Screen.PAGE || (screen == Screen.SIGNIN && gate != null && gate.web.canGoBack());
        if (ours && backCallback == null) {
            android.window.OnBackInvokedCallback cb = this::onBackPressed;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
            backCallback = cb;
        } else if (!ours && backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((android.window.OnBackInvokedCallback) backCallback);
            backCallback = null;
        }
    }

    @Override public void onBackPressed() {
        if (lock.locked()) { moveTaskToBack(true); return; }
        final Pane p = screen == Screen.TOOL ? panes.get(current) : screen == Screen.PAGE ? page : screen == Screen.SIGNIN ? gate : null;
        if (screen == Screen.TOOL && p == null && popup == null) { showHome(); return; }
        back(p, false);
    }

    private void back(final Pane p, boolean pageAsked) {
        boolean canGoBack = p != null && p.web.canGoBack();
        switch (SuiteLogic.back(popup != null, popup != null && popup.canGoBack(), screen == Screen.TOOL, screen == Screen.PAGE, screen == Screen.SIGNIN, pageAsked, canGoBack)) {
            case PREVIEW_BACK: popup.goBack(); break;
            case CLOSE_PREVIEW: closePopup(); break;
            case ASK_PAGE:   // the page closes its own sheets, dialogs and screens first
                p.web.evaluateJavascript("(function(){try{return window.__trivediBack?!!window.__trivediBack():false}catch(e){return false}})()", v -> {
                    if (!"true".equals(v) && screen == Screen.TOOL && panes.get(current) == p && popup == null) back(p, true);
                });
                break;
            case PAGE_BACK: p.web.goBack(); break;
            case HOME: showHome(); break;
            case LEAVE_PAGE: leavePage(); break;
            default: moveTaskToBack(true);   // keep the pages as they are
        }
    }

    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        for (Pane p : panes.values()) p.web.onPause();
        if (tts != null) { tts.stop(); spoken(); }
        voice.stop();
        lock.pause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        lock.resume();
        for (Pane p : panes.values()) p.web.onResume();
        if (knowAccess && SystemClock.elapsedRealtime() - lastCheck > 60_000) checkAccess(false);   // signed out elsewhere, or an app switched on or off
    }

    @Override protected void onDestroy() {
        if (tts != null) tts.shutdown();
        voice.cancel();
        dropPanes();
        super.onDestroy();
    }

    private String versionName() {
        try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "1.0.0"; }
    }

    // ---------------------------------------------------------------- for the screenshots and the self-test (test builds only, see Demo)

    void demoSetUp(String name, List<SuiteLogic.Tool> apps) {
        userName = name;
        enabled = apps;
        knowAccess = false;
    }

    void demoLast(SuiteLogic.Tool t) { prefs.edit().putString("last", t.name()).apply(); }

    void demoSignIn() {
        userName = "";
        openSignIn();
    }

    void demoOffline() {
        openTool(SuiteLogic.Tool.LEDGER, "about:blank");
        ui.postDelayed(() -> showError(panes.get(SuiteLogic.Tool.LEDGER)), 800);
    }

    void demoWeb(SuiteLogic.Tool t, String html) { panes.get(t).web.loadDataWithBaseURL(SuiteLogic.BASE + t.path + "demo", html, "text/html", "utf-8", null); }

    /** For the pictures: switch to another app the way a tap on its tab does, or press a Home shortcut. */
    void demoSwitch(SuiteLogic.Tool t) { ui.postDelayed(() -> openTool(t, null), 3500); }

    void demoQuick(SuiteLogic.Quick q) { ui.postDelayed(() -> { openTool(q.tool, null); press(q, 0); }, 1500); }

    void demoPrivacy() { openPage(SuiteLogic.BASE + "/ai/privacy"); }

    void demoMenu() { ui.postDelayed(this::menu, 600); }

    void demoApps() { ui.postDelayed(this::apps, 3000); }

    /** For the pictures: press the "Apps" button at the end of TrivediAI's own tabs, the way a finger does. */
    void demoPageApps() { ui.postDelayed(() -> panes.get(SuiteLogic.Tool.AI).web.evaluateJavascript("document.querySelector('[data-lkapps]').click()", null), 4000); }

    void demoSaved() { files.save("made-up".getBytes(StandardCharsets.UTF_8), "text/csv", "March sales.csv", null); }

    /** As if another app had shared a file: the same hand-over to the page. */
    void demoShare(SuiteLogic.Tool t, String text, String name, String mime) {
        try {
            JSONArray f = new JSONArray().put(new JSONObject().put("name", name).put("mime", mime).put("b64", Base64.encodeToString("made-up file".getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP)));
            SharedIn s = SharedIn.demo(t, text);
            ui.postDelayed(() -> handIn(s, f, 0), 1500);
        } catch (Exception e) { Log.w(TAG, "demo share", e); }
    }

    void demoPage(SuiteLogic.Tool t, String html) {
        openTool(t, "about:blank");
        panes.get(t).web.loadDataWithBaseURL(SuiteLogic.BASE + t.path + "demo", html, "text/html", "utf-8", null);
    }
}
