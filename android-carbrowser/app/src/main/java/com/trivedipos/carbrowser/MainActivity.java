package com.trivedipos.carbrowser;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.content.res.ColorStateList;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.webkit.UserAgentMetadata;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;

/**
 * Car Browser: big tiles, an address bar and full-screen video, on the phone and on the Android Auto screen while parked.
 * Android Auto itself hides the app when the car leaves Park; when that happens onPause / onStop stop picture and sound here.
 */
public class MainActivity extends Activity {
    private static final int INK = 0xFF111318, PANEL = 0xFF1C2029, LINE = 0xFF2B313D, TEXT = 0xFFF2F4F8, DIM = 0xFFA3ACBB, BLUE = 0xFF4C8DFF;
    private static final String[][] TILES = {
        {"YouTube", "https://www.youtube.com/", "#D93025"}, {"Netflix", "https://www.netflix.com/browse", "#8E1B22"},
        {"Prime Video", "https://www.amazon.com/gp/video/storefront", "#1469A8"}, {"Disney+", "https://www.disneyplus.com/", "#1B3A8A"},
        {"Hulu", "https://www.hulu.com/", "#14794B"}, {"HBO Max", "https://www.hbomax.com/", "#4B2A9B"},
        {"Tubi", "https://tubitv.com/", "#6B2FB3"}, {"Pluto TV", "https://pluto.tv/", "#8A6D0B"},
        {"Twitch", "https://www.twitch.tv/", "#6A3FC4"}, {"Google", "https://www.google.com/", "#3A4252"}};

    private SharedPreferences prefs;
    private FrameLayout root, pages, videoLayer;
    private LinearLayout main, bar;
    private ScrollView home;
    private EditText address;
    private ProgressBar progress;
    private String phoneAgent;
    private final ArrayList<WebView> stack = new ArrayList<>();   // first = the page, the rest = sign-in windows a site opened
    private View video;
    private WebChromeClient.CustomViewCallback videoDone;

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }
    private WebView web() { return stack.get(stack.size() - 1); }
    private boolean desktop() { return prefs.getBoolean("desktop", true); }
    private String engine() { return Links.ENGINES[Math.max(0, Math.min(2, prefs.getInt("engine", 0)))][1]; }

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs = getSharedPreferences("carbrowser", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new FrameLayout(this); root.setBackgroundColor(INK);
        main = new LinearLayout(this); main.setOrientation(LinearLayout.VERTICAL);
        root.addView(main, new FrameLayout.LayoutParams(-1, -1));
        videoLayer = new FrameLayout(this); videoLayer.setBackgroundColor(Color.BLACK); videoLayer.setVisibility(View.GONE);
        root.addView(videoLayer, new FrameLayout.LayoutParams(-1, -1));
        buildBar();
        pages = new FrameLayout(this); main.addView(pages, new LinearLayout.LayoutParams(-1, 0, 1));
        home = new ScrollView(this); home.setBackgroundColor(INK); home.setFillViewport(true);
        setContentView(root);
        main.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
            } else v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in;
        });
        // narrow screen (phone upright): smaller buttons, so the address box keeps its room
        bar.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (r - l != or - ol) bar.post(() -> {
            int w = dp(bar.getWidth() < dp(520) ? 38 : 52), gap = dp(bar.getWidth() < dp(520) ? 1 : 3);
            for (int i = 0; i < bar.getChildCount(); i++) { View c = bar.getChildAt(i); if (c == address) continue; LinearLayout.LayoutParams p = (LinearLayout.LayoutParams) c.getLayoutParams(); p.width = w; p.setMargins(gap, 0, gap, 0); c.setLayoutParams(p); }
        }); });
        home.addOnLayoutChangeListener((v, l, t, r, b, ol, ot, or, ob) -> { if (r - l != or - ol && r > l) home.post(this::drawTiles); });
        pages.addView(home, new FrameLayout.LayoutParams(-1, -1));
        addWeb();
        String u = getIntent().getDataString();
        if (Links.isWeb(u)) open(u);
        else if (saved != null && Links.isWeb(saved.getString("url"))) open(saved.getString("url"));
        else if (prefs.getBoolean("resume", false) && Links.isWeb(prefs.getString("last", ""))) open(prefs.getString("last", ""));
        else showHome();
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); if (Links.isWeb(i.getDataString())) open(i.getDataString()); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (home.getVisibility() != View.VISIBLE) b.putString("url", stack.get(0).getUrl()); }

    /* ---------- the bar ---------- */
    private GradientDrawable box(int color, float r) { GradientDrawable d = new GradientDrawable(); d.setColor(color); d.setCornerRadius(dp(r)); return d; }
    private RippleDrawable press(int color, float r) { return new RippleDrawable(ColorStateList.valueOf(0x44FFFFFF), box(color, r), null); }

    private void button(String sign, String name, Runnable go) {
        TextView b = new TextView(this);
        b.setText(sign); b.setTextColor(TEXT); b.setTextSize(22); b.setGravity(Gravity.CENTER); b.setContentDescription(name);
        b.setBackground(press(PANEL, 12)); b.setFocusable(true); b.setClickable(true); b.setOnClickListener(v -> go.run());
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(52), dp(48)); p.setMargins(dp(3), 0, dp(3), 0);
        bar.addView(b, p);
    }

    private void buildBar() {
        bar = new LinearLayout(this); bar.setGravity(Gravity.CENTER_VERTICAL); bar.setPadding(dp(6), dp(6), dp(6), dp(6)); bar.setBackgroundColor(INK);
        button("\u2302", "Home", this::showHome);
        button("\u2190", "Back", this::goBack);
        button("\u21BB", "Reload", () -> { if (home.getVisibility() != View.VISIBLE) web().reload(); });
        address = new EditText(this);
        address.setSingleLine(true); address.setSelectAllOnFocus(true); address.setHint("Search or type a web address");
        address.setHintTextColor(DIM); address.setTextColor(TEXT); address.setTextSize(17); address.setPadding(dp(14), 0, dp(14), 0);
        address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); address.setImeOptions(EditorInfo.IME_ACTION_GO | EditorInfo.IME_FLAG_NO_EXTRACT_UI);
        address.setBackground(box(PANEL, 12));
        address.setOnEditorActionListener((v, a, e) -> {
            if (e != null && e.getAction() != android.view.KeyEvent.ACTION_DOWN) return true;
            String u = Links.fromTyped(address.getText().toString(), engine()); if (!u.isEmpty()) open(u); return true;
        });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(48), 1); p.setMargins(dp(3), 0, dp(3), 0);
        bar.addView(address, p);
        button("\u2606", "Add this page to Home", this::addCurrent);
        button("\u2699", "Settings", this::settings);
        main.addView(bar, new LinearLayout.LayoutParams(-1, -2));
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal); progress.setMax(100); progress.setVisibility(View.INVISIBLE);
        main.addView(progress, new LinearLayout.LayoutParams(-1, dp(3)));
    }

    private void hideKeyboard() {
        ((InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(address.getWindowToken(), 0); address.clearFocus();
    }

    /* ---------- home tiles ---------- */
    private JSONArray tiles() {
        try { String s = prefs.getString("tiles", null); if (s != null) return new JSONArray(s); } catch (Exception e) { /* start again below */ }
        JSONArray a = new JSONArray();
        for (String[] t : TILES) a.put(tile(t[0], t[1], t[2]));
        return a;
    }
    private static JSONObject tile(String n, String u, String c) { try { return new JSONObject().put("n", n).put("u", u).put("c", c); } catch (Exception e) { throw new IllegalStateException(e); } }
    private void saveTiles(JSONArray a) { prefs.edit().putString("tiles", a.toString()).apply(); drawTiles(); }

    private void showHome() {
        hideKeyboard(); quiet();
        while (stack.size() > 1) closeTop();
        home.setVisibility(View.VISIBLE); home.bringToFront(); address.setText(""); progress.setVisibility(View.INVISIBLE); drawTiles();
    }

    private void drawTiles() {
        int width = home.getWidth(); if (width <= 0) return;
        home.removeAllViews();
        LinearLayout col = new LinearLayout(this); col.setOrientation(LinearLayout.VERTICAL); col.setPadding(dp(8), dp(8), dp(8), dp(16));
        JSONArray a = tiles();
        int per = Math.max(2, Math.min(6, (width - dp(16)) / dp(170)));
        LinearLayout row = null;
        for (int i = 0; i <= a.length(); i++) {
            if (i % per == 0) { row = new LinearLayout(this); col.addView(row, new LinearLayout.LayoutParams(-1, -2)); }
            final int at = i; final boolean add = i == a.length(); final JSONObject t = a.optJSONObject(i);
            TextView v = new TextView(this);
            v.setText(add ? "+ Add a site" : t.optString("n")); v.setTextColor(add ? DIM : TEXT); v.setTextSize(20); v.setGravity(Gravity.CENTER); v.setMaxLines(2);
            v.setTypeface(android.graphics.Typeface.DEFAULT_BOLD); v.setPadding(dp(8), dp(8), dp(8), dp(8)); v.setFocusable(true); v.setClickable(true);
            int c = PANEL; if (!add) try { c = Color.parseColor(t.optString("c")); } catch (Exception e) { /* grey */ }
            v.setBackground(press(c, 16));
            v.setOnClickListener(x -> { if (add) editTile(-1, "", "https://"); else open(t.optString("u")); });
            if (!add) v.setOnLongClickListener(x -> { editTile(at, t.optString("n"), t.optString("u")); return true; });
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(96), 1); p.setMargins(dp(6), dp(6), dp(6), dp(6));
            row.addView(v, p);
        }
        for (int i = a.length() + 1; i % per != 0; i++) { View gap = new View(this); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, 1, 1); p.setMargins(dp(6), 0, dp(6), 0); row.addView(gap, p); }
        TextView tip = new TextView(this); tip.setText("Hold a tile to change or remove it. Video works only while the car is parked."); tip.setTextColor(DIM); tip.setTextSize(15); tip.setPadding(dp(8), dp(10), dp(8), 0);
        col.addView(tip);
        home.addView(col, new FrameLayout.LayoutParams(-1, -2));
    }

    private void editTile(int at, String name, String url) {
        LinearLayout f = new LinearLayout(this); f.setOrientation(LinearLayout.VERTICAL); f.setPadding(dp(24), dp(8), dp(24), 0);
        EditText n = new EditText(this), u = new EditText(this);
        n.setHint("Name"); n.setSingleLine(true); n.setText(name); u.setHint("Web address"); u.setSingleLine(true); u.setText(url); u.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        f.addView(n); f.addView(u);
        AlertDialog.Builder b = new AlertDialog.Builder(this).setTitle(at < 0 ? "Add a site" : "Change tile").setView(f).setNegativeButton("Cancel", null)
            .setPositiveButton("Save", (d, w) -> {
                String link = Links.fromTyped(u.getText().toString(), engine()), nm = n.getText().toString().trim();
                Uri host = Uri.parse(link); if (!Links.isWeb(link) || host.getHost() == null) { Toast.makeText(this, "That is not a web address.", Toast.LENGTH_LONG).show(); return; }
                if (nm.isEmpty()) nm = host.getHost().replaceFirst("^www\\.", "");
                try { JSONArray a = tiles(); if (at < 0) a.put(tile(nm, link, "#2F5D8C")); else a.put(at, tile(nm, link, a.getJSONObject(at).optString("c"))); saveTiles(a); } catch (Exception e) { /* keep the old tiles */ }
            });
        if (at >= 0) b.setNeutralButton("Remove", (d, w) -> { JSONArray a = tiles(); a.remove(at); saveTiles(a); });
        b.show();
    }

    private void addCurrent() {
        if (home.getVisibility() == View.VISIBLE) { editTile(-1, "", "https://"); return; }
        String t = web().getTitle(); editTile(-1, t == null ? "" : t.length() > 24 ? t.substring(0, 24) : t, String.valueOf(web().getUrl()));
    }

    /* ---------- pages ---------- */
    private void open(String url) {
        hideKeyboard();
        while (stack.size() > 1) closeTop();
        home.setVisibility(View.GONE); sound(true); address.setText(url); web().loadUrl(url); web().requestFocus();
    }

    private void dress(WebView w) {
        WebSettings s = w.getSettings();
        if (phoneAgent == null) phoneAgent = WebSettings.getDefaultUserAgent(this).replace("; wv", "").replaceFirst("Version/\\S+ ", "");
        s.setUserAgentString(desktop() ? Links.desktopAgent(phoneAgent) : phoneAgent);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) try {
            UserAgentMetadata m = WebSettingsCompat.getUserAgentMetadata(s);
            WebSettingsCompat.setUserAgentMetadata(s, new UserAgentMetadata.Builder(m).setMobile(!desktop()).setPlatform(desktop() ? "Linux" : "Android").build());
        } catch (Exception e) { /* the site just sees the plain browser name */ }
        s.setTextZoom(prefs.getInt("zoom", 100));
    }

    private WebView addWeb() {
        WebView w = new WebView(this); w.setBackgroundColor(Color.WHITE);   // plain pages have dark text and no color of their own
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false);
        s.setSupportMultipleWindows(true); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setGeolocationEnabled(false);
        CookieManager.getInstance().setAcceptCookie(true); CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);   // some sign-ins need it
        dress(w);
        w.setWebViewClient(new WebViewClient() {
            // stay in the browser: links that try to open or install another app are ignored
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !Links.isWeb(String.valueOf(r.getUrl())); }
            @Override public void onPageStarted(WebView v, String u, Bitmap i) { if (v == web() && !address.hasFocus() && home.getVisibility() != View.VISIBLE) address.setText(u); }
            @Override public void doUpdateVisitedHistory(WebView v, String u, boolean re) {
                if (v == web() && !address.hasFocus() && home.getVisibility() != View.VISIBLE) address.setText(u);
                if (v == stack.get(0) && Links.isWeb(u)) prefs.edit().putString("last", u).apply();
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { Toast.makeText(MainActivity.this, "That page stopped. Opening again.", Toast.LENGTH_LONG).show(); recreate(); return true; }
        });
        w.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) { if (v != web()) return; progress.setProgress(p); progress.setVisibility(p < 100 && home.getVisibility() != View.VISIBLE ? View.VISIBLE : View.INVISIBLE); }
            @Override public void onShowCustomView(View v, CustomViewCallback cb) {
                if (video != null) { cb.onCustomViewHidden(); return; }
                video = v; videoDone = cb; videoLayer.addView(v, new FrameLayout.LayoutParams(-1, -1)); videoLayer.setVisibility(View.VISIBLE); main.setVisibility(View.INVISIBLE); bars(false);
            }
            @Override public void onHideCustomView() { endVideo(); }
            // protected video (Netflix and others) needs this one; camera and microphone are never given to a site
            @Override public void onPermissionRequest(PermissionRequest r) {
                for (String x : r.getResources()) if (PermissionRequest.RESOURCE_PROTECTED_MEDIA_ID.equals(x)) { r.grant(new String[]{x}); return; }
                r.deny();
            }
            // only windows opened by a tap (sign-in windows), never by themselves (ads)
            @Override public boolean onCreateWindow(WebView v, boolean dialog, boolean tap, Message msg) {
                if (!tap || stack.size() > 3) return false;
                WebView n = addWeb(); ((WebView.WebViewTransport) msg.obj).setWebView(n); msg.sendToTarget(); return true;
            }
            @Override public void onCloseWindow(WebView v) { if (stack.size() > 1 && v == web()) closeTop(); }
        });
        stack.add(w); pages.addView(w, new FrameLayout.LayoutParams(-1, -1)); if (stack.size() == 1) home.bringToFront();
        return w;
    }

    private void closeTop() {
        WebView w = stack.remove(stack.size() - 1); pages.removeView(w); w.destroy();
        if (home.getVisibility() != View.VISIBLE) address.setText(String.valueOf(web().getUrl()));
    }

    private void goBack() {
        if (video != null) { endVideo(); return; }
        if (home.getVisibility() == View.VISIBLE) return;
        if (web().canGoBack()) web().goBack(); else if (stack.size() > 1) closeTop(); else showHome();
    }
    @Override public void onBackPressed() { if (video == null && home.getVisibility() == View.VISIBLE) super.onBackPressed(); else goBack(); }

    private void endVideo() {
        if (video == null) return;
        videoLayer.removeView(video); video = null; videoLayer.setVisibility(View.GONE); main.setVisibility(View.VISIBLE); bars(true);
        WebChromeClient.CustomViewCallback cb = videoDone; videoDone = null; if (cb != null) cb.onCustomViewHidden();
    }

    private void bars(boolean show) {
        if (Build.VERSION.SDK_INT < 30) { getWindow().getDecorView().setSystemUiVisibility(show ? 0 : View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY); return; }
        WindowInsetsController c = getWindow().getInsetsController(); if (c == null) return;
        c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (show) c.show(WindowInsets.Type.systemBars()); else c.hide(WindowInsets.Type.systemBars());
    }

    /* ---------- leaving the screen (the car leaves Park): picture and sound stop ---------- */
    private void sound(boolean on) { if (WebViewFeature.isFeatureSupported(WebViewFeature.MUTE_AUDIO)) for (WebView w : stack) WebViewCompat.setAudioMuted(w, !on); }
    private void quiet() { for (WebView w : stack) w.evaluateJavascript("document.querySelectorAll('video,audio').forEach(function(m){m.pause()})", null); sound(false); }
    @Override protected void onPause() { quiet(); for (WebView w : stack) w.onPause(); CookieManager.getInstance().flush(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); for (WebView w : stack) w.onResume(); sound(home.getVisibility() != View.VISIBLE); }
    @Override protected void onDestroy() { for (WebView w : stack) { pages.removeView(w); w.destroy(); } super.onDestroy(); }

    /* ---------- settings ---------- */
    private void settings() {
        int z = prefs.getInt("zoom", 100);
        String[] rows = {
            "Search with: " + Links.ENGINES[prefs.getInt("engine", 0)][0], "Show sites as: " + (desktop() ? "computer (best for Netflix)" : "phone"),
            "Text size: " + z + "%", "When it opens: " + (prefs.getBoolean("resume", false) ? "my last page" : "Home tiles"), "Put the first tiles back", "Sign out everywhere and clear history"};
        new AlertDialog.Builder(this).setTitle("Settings").setItems(rows, (d, i) -> {
            SharedPreferences.Editor e = prefs.edit();
            if (i == 0) e.putInt("engine", (prefs.getInt("engine", 0) + 1) % 3).apply();
            if (i == 1) { e.putBoolean("desktop", !desktop()).apply(); for (WebView w : stack) dress(w); if (home.getVisibility() != View.VISIBLE) web().reload(); }
            if (i == 2) { e.putInt("zoom", z >= 200 ? 75 : z + 25).apply(); for (WebView w : stack) dress(w); }
            if (i == 3) e.putBoolean("resume", !prefs.getBoolean("resume", false)).apply();
            if (i < 4) { settings(); return; }
            new AlertDialog.Builder(this).setTitle(i == 4 ? "Put the first tiles back?" : "Sign out of every site?").setMessage(i == 4 ? "Tiles you added will be gone." : "This clears sign-ins, history and saved pages in Car Browser.")
                .setNegativeButton("Cancel", null).setPositiveButton("Yes", (x, y) -> {
                    if (i == 4) { prefs.edit().remove("tiles").apply(); drawTiles(); return; }
                    CookieManager.getInstance().removeAllCookies(null); WebStorage.getInstance().deleteAllData(); prefs.edit().remove("last").apply();
                    showHome(); WebView w = stack.get(0); w.clearCache(true); w.loadUrl("about:blank"); w.postDelayed(w::clearHistory, 500);
                }).show();
        }).setPositiveButton("Done", null).show();
    }
}
