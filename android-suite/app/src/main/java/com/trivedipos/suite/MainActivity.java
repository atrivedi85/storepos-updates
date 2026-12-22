package com.trivedipos.suite;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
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
import android.util.TypedValue;
import android.view.Gravity;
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
import android.widget.PopupMenu;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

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
    static final String SIGNIN_URL = SuiteLogic.BASE + "/signin?next=%2Faccount";
    static final int REQ_FILE = 2, REQ_CAM_CHOOSER = 3, REQ_WEB_PERM = 4;
    static final int BG = 0xFF0B1424, BAR = 0xFF111E36, CARD = 0xFF16253F, ACCENT = 0xFF7CC0FF, TEXT = 0xFFFFFFFF, MUTED = 0xFF9FB0C8, OFF = 0xFF5C6B85;
    static final Set<String> ORIGINS = new HashSet<>(Arrays.asList(SuiteLogic.BASE, "https://www." + SuiteLogic.HOST));

    enum Screen { LOADING, SIGNIN, HOME, TOOL, PAGE }

    /** One web view and what belongs to it. */
    static final class Pane {
        SuiteLogic.Tool tool;                 // null = the sign-in or account screen
        WebView web;
        SwipeRefreshLayout frame;
        LinearLayout error;
        boolean started, clearHistory, failed;
        volatile boolean canPull;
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
    private long lastCheck;
    private String homeNote = "";

    private LinearLayout topBar, bottomBar;
    private FrameLayout content, popupBox;
    private ImageButton homeButton;
    private TextView barTitle;
    private View homeView, loadingView;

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
        files = new Files(this);
        demo = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0 && getIntent().getBooleanExtra("demo", false);
        try (InputStream in = getAssets().open("shim.js")) { shim = readAll(in); } catch (Exception e) { Log.e(TAG, "no shim", e); }
        getWindow().setStatusBarColor(BG);
        getWindow().setNavigationBarColor(BG);
        CookieManager.getInstance().setAcceptCookie(true);
        buildFrame();
        if (demo) Demo.start(this, getIntent().getStringExtra("screen"));
        else {
            show(Screen.LOADING);
            checkAccess(true);
        }
    }

    private int dp(int v) { return (int) TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()); }

    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private static GradientDrawable round(int color, float r) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(r);
        return g;
    }

    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    private ImageButton iconButton(int icon, String says) {
        ImageButton b = new ImageButton(this);
        b.setImageResource(icon);
        b.setImageTintList(ColorStateList.valueOf(TEXT));
        TypedValue tv = new TypedValue();
        getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, tv, true);
        b.setBackgroundResource(tv.resourceId);
        b.setContentDescription(says);
        b.setMinimumWidth(dp(56));
        return b;
    }

    private void buildFrame() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG);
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
            v.setPadding(l, t, r, bt);
            if (keyboard != keyboardUp) { keyboardUp = keyboard; ui.post(this::updateBars); }   // the switcher makes room while typing
            return in;
        });

        topBar = new LinearLayout(this);
        topBar.setBackgroundColor(BAR);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        homeButton = iconButton(R.drawable.ic_home, "Home");
        homeButton.setOnClickListener(v -> { closePopup(); if (screen == Screen.SIGNIN) return; showHome(); });
        topBar.addView(homeButton, new LinearLayout.LayoutParams(dp(56), dp(52)));
        barTitle = text("", 18, TEXT, true);
        topBar.addView(barTitle, new LinearLayout.LayoutParams(0, WRAP, 1));
        ImageButton more = iconButton(R.drawable.ic_more, "More");
        more.setOnClickListener(this::menu);
        topBar.addView(more, new LinearLayout.LayoutParams(dp(56), dp(52)));
        root.addView(topBar, new LinearLayout.LayoutParams(MATCH, WRAP));

        FrameLayout middle = new FrameLayout(this);
        content = new FrameLayout(this);
        middle.addView(content, new FrameLayout.LayoutParams(MATCH, MATCH));
        popupBox = new FrameLayout(this);
        popupBox.setVisibility(View.GONE);
        middle.addView(popupBox, new FrameLayout.LayoutParams(MATCH, MATCH));
        root.addView(middle, new LinearLayout.LayoutParams(MATCH, 0, 1));

        bottomBar = new LinearLayout(this);
        bottomBar.setBackgroundColor(BAR);
        root.addView(bottomBar, new LinearLayout.LayoutParams(MATCH, dp(62)));

        LinearLayout load = new LinearLayout(this);
        load.setGravity(Gravity.CENTER);
        load.setBackgroundColor(BG);
        load.addView(text("Opening…", 17, MUTED, false));
        loadingView = load;
        content.addView(loadingView, new FrameLayout.LayoutParams(MATCH, MATCH));
        setContentView(root);
    }

    private boolean keyboardUp;

    // ---------------------------------------------------------------- screens

    private void show(Screen s) {
        screen = s;
        loadingView.setVisibility(s == Screen.LOADING ? View.VISIBLE : View.GONE);
        if (homeView != null) homeView.setVisibility(s == Screen.HOME ? View.VISIBLE : View.GONE);
        if (gate != null) gate.frame.setVisibility(s == Screen.SIGNIN ? View.VISIBLE : View.GONE);
        if (page != null) page.frame.setVisibility(s == Screen.PAGE ? View.VISIBLE : View.GONE);
        for (Pane p : panes.values()) p.frame.setVisibility(s == Screen.TOOL && p.tool == current ? View.VISIBLE : View.INVISIBLE);
        updateBars();
    }

    private void updateBars() {
        boolean tool = screen == Screen.TOOL, pg = screen == Screen.PAGE;
        topBar.setVisibility(tool || pg || popup != null ? View.VISIBLE : View.GONE);
        barTitle.setText(popup != null ? "Preview" : tool && current != null ? current.title : pg ? "My account" : "");
        bottomBar.setVisibility((tool || pg) && popup == null && !keyboardUp && enabled.size() > 1 ? View.VISIBLE : View.GONE);
        bottomBar.removeAllViews();
        for (SuiteLogic.Tool t : enabled) {
            boolean here = tool && t == current;
            LinearLayout tab = new LinearLayout(this);
            tab.setOrientation(LinearLayout.VERTICAL);
            tab.setGravity(Gravity.CENTER);
            tab.setClickable(true);
            tab.setContentDescription("Switch to " + t.title);
            ImageView i = new ImageView(this);
            i.setImageResource(t == SuiteLogic.Tool.LEDGER ? R.drawable.ic_tab_ledger : t == SuiteLogic.Tool.PDF ? R.drawable.ic_tab_pdf : R.drawable.ic_tab_ai);
            i.setImageTintList(ColorStateList.valueOf(here ? ACCENT : MUTED));
            i.setPadding(dp(14), dp(2), dp(14), dp(2));
            if (here) i.setBackground(round(0xFF213A63, dp(14)));
            tab.addView(i, new LinearLayout.LayoutParams(dp(58), dp(30)));
            tab.addView(text(t.title, 12, here ? TEXT : MUTED, here));
            tab.setOnClickListener(v -> openTool(t, null));
            bottomBar.addView(tab, new LinearLayout.LayoutParams(0, MATCH, 1));
        }
    }

    private void menu(View anchor) {
        PopupMenu m = new PopupMenu(this, anchor);
        if (screen == Screen.TOOL) m.getMenu().add(0, 1, 0, "Reload this page");
        m.getMenu().add(0, 2, 0, "My account");
        m.getMenu().add(0, 3, 0, "Privacy and delete account");
        m.getMenu().add(0, 4, 0, "Sign out");
        m.setOnMenuItemClickListener(i -> {
            if (i.getItemId() == 1) { Pane p = panes.get(current); if (p != null) reload(p); }
            else if (i.getItemId() == 2) openPage(SuiteLogic.BASE + "/account");
            else if (i.getItemId() == 3) privacy();
            else askSignOut();
            return true;
        });
        m.show();
    }

    private void privacy() {
        final String[] names = {"PdfStudio privacy policy", "TrivediAI privacy policy", "Delete my account"};
        final String[] paths = {"/pdfstudio-privacy", "/ai/privacy", "/delete-account"};
        new AlertDialog.Builder(this).setTitle("Privacy and delete account").setItems(names, (d, w) -> openPage(SuiteLogic.BASE + paths[w])).show();
    }

    void showHome() {
        if (homeView != null) content.removeView(homeView);
        homeView = buildHome();
        content.addView(homeView, new FrameLayout.LayoutParams(MATCH, MATCH));
        show(Screen.HOME);
    }

    private View buildHome() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setPadding(dp(20), dp(20), dp(20), dp(24));

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout who = new LinearLayout(this);
        who.setOrientation(LinearLayout.VERTICAL);
        who.addView(text("Trivedi", 30, TEXT, true));
        who.addView(text(userName.isEmpty() ? "Signed in" : "Signed in as " + userName, 15, MUTED, false));
        head.addView(who, new LinearLayout.LayoutParams(0, WRAP, 1));
        TextView out = text("Sign out", 15, ACCENT, true);
        out.setPadding(dp(14), dp(12), dp(4), dp(12));
        out.setOnClickListener(v -> askSignOut());
        head.addView(out);
        l.addView(head, new LinearLayout.LayoutParams(MATCH, WRAP));

        if (!homeNote.isEmpty()) {
            TextView n = text(homeNote, 14, 0xFFFFD27A, false);
            n.setPadding(0, dp(12), 0, 0);
            l.addView(n);
        }

        for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) {
            boolean on = enabled.contains(t);
            LinearLayout card = new LinearLayout(this);
            card.setGravity(Gravity.CENTER_VERTICAL);
            card.setPadding(dp(16), dp(18), dp(16), dp(18));
            card.setBackground(round(on ? CARD : 0xFF101B30, dp(18)));
            ImageView icon = new ImageView(this);
            icon.setImageResource(t == SuiteLogic.Tool.LEDGER ? R.drawable.ic_ledger : t == SuiteLogic.Tool.PDF ? R.drawable.ic_pdf : R.drawable.ic_ai);
            if (!on) { icon.setAlpha(0.35f); android.graphics.ColorMatrix gray = new android.graphics.ColorMatrix(); gray.setSaturation(0); icon.setColorFilter(new android.graphics.ColorMatrixColorFilter(gray)); }
            card.addView(icon, new LinearLayout.LayoutParams(dp(56), dp(56)));
            LinearLayout words = new LinearLayout(this);
            words.setOrientation(LinearLayout.VERTICAL);
            words.setPadding(dp(16), 0, 0, 0);
            words.addView(text(t.title, 20, on ? TEXT : OFF, true));
            words.addView(text(SuiteLogic.cardLine(t, on), 14, on ? MUTED : OFF, false));
            card.addView(words, new LinearLayout.LayoutParams(0, WRAP, 1));
            if (on) card.setOnClickListener(v -> openTool(t, null));
            card.setContentDescription(t.title + ". " + SuiteLogic.cardLine(t, on));
            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(MATCH, WRAP);
            lp.topMargin = dp(16);
            l.addView(card, lp);
        }

        LinearLayout links = new LinearLayout(this);
        links.setGravity(Gravity.CENTER);
        links.setPadding(0, dp(22), 0, 0);
        TextView acct = text("My account", 14, ACCENT, false), priv = text("Privacy and delete account", 14, ACCENT, false);
        acct.setPadding(dp(10), dp(12), dp(10), dp(12));
        priv.setPadding(dp(10), dp(12), dp(10), dp(12));
        acct.setOnClickListener(v -> openPage(SuiteLogic.BASE + "/account"));
        priv.setOnClickListener(v -> privacy());
        links.addView(acct);
        links.addView(priv);
        l.addView(links, new LinearLayout.LayoutParams(MATCH, WRAP));

        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(BG);
        sv.addView(l);
        SwipeRefreshLayout r = new SwipeRefreshLayout(this);   // pull down on Home: check again what is turned on
        r.setColorSchemeColors(ACCENT);
        r.setProgressBackgroundColorSchemeColor(CARD);
        r.addView(sv);
        r.setOnRefreshListener(() -> { if (demo) r.setRefreshing(false); else checkAccess(false); });
        return r;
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
        if (code == 200 && json != null) {
            JSONObject user = json.optJSONObject("user"), apps = json.optJSONObject("apps");
            if (user == null || apps == null) return;
            String who = user.optString("email", "") + "|" + user.optString("name", "");
            String before = prefs.getString("who", "");
            if (!before.isEmpty() && !before.equals(who)) { dropPanes(); WebStorage.getInstance().deleteAllData(); }   // another person: nothing of the last one stays
            userName = user.optString("name", "");
            List<SuiteLogic.Tool> now = SuiteLogic.enabled(apps.optBoolean("books"), apps.optBoolean("pdf"), apps.optBoolean("ai"), apps.optBoolean("aimedia"));
            boolean changed = !now.equals(enabled);
            enabled = now;
            knowAccess = true;
            homeNote = "";
            prefs.edit().putString("who", who).putString("name", userName).putString("apps", csv(now)).apply();
            boolean signingIn = screen == Screen.SIGNIN || screen == Screen.LOADING;
            for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) if (!now.contains(t)) drop(t);
            if (signingIn) {
                keepSignInView();
                SuiteLogic.Tool only = SuiteLogic.shortcut(now);
                if (only != null) openTool(only, null); else showHome();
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
                homeNote = "Could not reach trivedipos.com. Check your internet, then pull down to try again.";
                showHome();
            } else openSignIn();   // shows its own "Try again" if there is no internet
        } else if (screen == Screen.HOME) { homeNote = "Could not reach trivedipos.com. Check your internet, then pull down to try again."; showHome(); }
        else if (screen == Screen.SIGNIN) files.toast("Could not reach trivedipos.com. Check your internet.");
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
        gate.web.loadUrl(SIGNIN_URL);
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
        dropPanes();
        enabled = new ArrayList<>();
        knowAccess = false;
        openSignIn();
    }

    private void askSignOut() {
        new AlertDialog.Builder(this).setTitle("Sign out?").setMessage("You will sign in again to use Ledger Desk, PdfStudio and TrivediAI on this phone.")
                .setPositiveButton("Sign out", (d, w) -> signOut()).setNegativeButton("Stay signed in", null).show();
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
        prefs.edit().clear().apply();
        dropPanes();
        WebStorage.getInstance().deleteAllData();   // recent PDFs and drafts kept by the pages
        deleteFolder(new File(getCacheDir(), "shared"));
        deleteFolder(new File(getCacheDir(), "camera"));
        enabled = new ArrayList<>();
        knowAccess = false;
        openSignIn();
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
        show(Screen.TOOL);
        p.web.requestFocus();
        if (url != null || !p.started) {
            p.started = true;
            p.web.loadUrl(url != null ? url : t.url());
        }
    }

    private void openPage(String url) {
        closePopup();
        if (screen != Screen.PAGE) cameFromTool = screen == Screen.TOOL;
        if (page == null) page = newPane(null, "page");
        page.started = true;
        page.clearHistory = true;
        show(Screen.PAGE);
        page.web.loadUrl(url);
    }

    private void leavePage() {
        if (page != null) { destroy(page); page = null; }
        if (current != null && panes.containsKey(current) && cameFromTool) show(Screen.TOOL); else showHome();
    }

    private boolean cameFromTool;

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
        p.error.setVisibility(View.GONE);
        String u = p.web.getUrl();
        if (u == null || u.startsWith("about:") || u.startsWith("chrome-error:")) p.web.loadUrl(p == gate ? SIGNIN_URL : p.tool != null ? p.tool.url() : SuiteLogic.BASE + "/account");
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
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportZoom(false);
        w.setBackgroundColor(BG);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false);
    }

    private Pane newPane(SuiteLogic.Tool tool, String kind) { return newPane(tool, kind, new WebView(this)); }

    private Pane newPane(SuiteLogic.Tool tool, String kind, final WebView web) {
        final Pane p = new Pane();
        p.tool = tool;
        p.web = web;
        boolean fresh = web.getTag() == null;
        web.setTag(p);
        if (fresh) {
            settings(web);
            String ua = web.getSettings().getUserAgentString() + " TrivediApp/" + versionName();
            if ("pdf".equals(kind)) ua += " PdfStudioAndroid/" + versionName();   // PdfStudio's phone layout
            web.getSettings().setUserAgentString(ua);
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
        p.frame.setColorSchemeColors(ACCENT);
        p.frame.setProgressBackgroundColorSchemeColor(CARD);
        FrameLayout box = new FrameLayout(this);
        box.addView(web, new FrameLayout.LayoutParams(MATCH, MATCH));
        p.error = errorPanel(p);
        box.addView(p.error, new FrameLayout.LayoutParams(MATCH, MATCH));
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

    private LinearLayout errorPanel(final Pane p) {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(BG);
        l.setClickable(true);
        l.setPadding(dp(32), dp(32), dp(32), dp(32));
        l.addView(text("Could not open this page", 20, TEXT, true));
        TextView why = text("Check your internet connection, then try again.", 15, MUTED, false);
        why.setGravity(Gravity.CENTER);
        why.setPadding(0, dp(10), 0, dp(20));
        l.addView(why);
        TextView again = text("Try again", 16, 0xFF06101F, true);
        again.setBackground(round(ACCENT, dp(22)));
        again.setPadding(dp(34), dp(12), dp(34), dp(12));
        again.setOnClickListener(v -> reload(p));
        l.addView(again, new LinearLayout.LayoutParams(WRAP, WRAP));
        l.setVisibility(View.GONE);
        return l;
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
                + ";window.__trivediVersion=" + JSONObject.quote(versionName()) + ";\n" + shim, ORIGINS);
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
                default: break;
            }
        } catch (Throwable e) {
            Log.w(TAG, "message", e);
            files.toast("That did not work.");
        }
    }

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
                p.failed = false;
                p.error.setVisibility(View.GONE);
                // in case the page moved on without asking: signed in
                if (p == gate && url != null && SuiteLogic.route(url).kind == SuiteLogic.Kind.ACCOUNT && "/account".equals(Uri.parse(url).getPath())) { view.stopLoading(); CookieManager.getInstance().flush(); checkAccess(true); }
            }
            @Override public void onPageFinished(WebView view, String url) {
                Object o = view.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                p.frame.setRefreshing(false);
                CookieManager.getInstance().flush();
                if (p.clearHistory && !p.failed) { p.clearHistory = false; view.clearHistory(); }
                // PdfStudio shows its own sign-in form when the session has ended
                if (p.tool == SuiteLogic.Tool.PDF && view.getTitle() != null && view.getTitle().contains("Sign in")) checkAccess(false);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) { if (req.isForMainFrame()) fail(view); }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse resp) { if (req.isForMainFrame() && resp.getStatusCode() >= 500) fail(view); }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // Android closed the page to free memory: start the screens again instead of crashing
                ui.post(MainActivity.this::recreate);
                return true;
            }
            private void fail(WebView view) {
                Object o = view.getTag();
                if (!(o instanceof Pane)) return;
                Pane p = (Pane) o;
                p.failed = true;
                p.error.setVisibility(View.VISIBLE);
            }
        };
    }

    private WebChromeClient chrome(final WebView owner) {
        return new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> cb, FileChooserParams p) { return showChooser(cb, p); }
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
        if (req == REQ_WEB_PERM && pendingPerm != null) {
            if (ok) pendingPerm.grant(pendingPerm.getResources()); else { pendingPerm.deny(); files.toast("Not allowed. You can allow it in Android Settings > Apps > Trivedi > Permissions."); }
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
            startActivityForResult(chooser, REQ_FILE);
        } catch (ActivityNotFoundException e) {
            if (fileCb != null) { fileCb.onReceiveValue(null); fileCb = null; }
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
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

    @Override public void onBackPressed() {
        if (popup != null) { if (popup.canGoBack()) popup.goBack(); else closePopup(); return; }
        if (screen == Screen.TOOL) {
            final Pane p = panes.get(current);
            if (p == null) { showHome(); return; }
            // PdfStudio closes its own dialogs and screens first
            p.web.evaluateJavascript("(function(){try{return window.pdfAndroidBack?!!window.pdfAndroidBack():false}catch(e){return false}})()", v -> {
                if ("true".equals(v) || screen != Screen.TOOL || panes.get(current) != p) return;
                if (p.web.canGoBack()) p.web.goBack(); else showHome();
            });
        } else if (screen == Screen.PAGE) { if (page != null && page.web.canGoBack()) page.web.goBack(); else leavePage(); }
        else if (screen == Screen.SIGNIN && gate != null && gate.web.canGoBack()) gate.web.goBack();
        else moveTaskToBack(true);   // keep the pages as they are
    }

    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        for (Pane p : panes.values()) p.web.onPause();
        if (tts != null) { tts.stop(); spoken(); }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        for (Pane p : panes.values()) p.web.onResume();
        if (knowAccess && SystemClock.elapsedRealtime() - lastCheck > 60_000) checkAccess(false);   // signed out elsewhere, or an app switched on or off
    }

    @Override protected void onDestroy() {
        if (tts != null) tts.shutdown();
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

    void demoPage(SuiteLogic.Tool t, String html) {
        openTool(t, "about:blank");
        panes.get(t).web.loadDataWithBaseURL(SuiteLogic.BASE + t.path + "demo", html, "text/html", "utf-8", null);
    }
}
