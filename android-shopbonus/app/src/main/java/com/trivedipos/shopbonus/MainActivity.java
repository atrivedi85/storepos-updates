package com.trivedipos.shopbonus;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Shop Schedule & Bonus. Shows the pages packed into the app (shopbonus/app) and gives them four things a page cannot do alone:
 * keep the numbers in a file inside the app, print, save a backup file, and read one back. The app has no internet permission.
 */
public class MainActivity extends Activity {
    private static final int REQ_BACKUP = 11, REQ_RESTORE = 12;
    private static final int MAX_RESTORE = 8 * 1024 * 1024;
    private WebView web;
    private String pendingBackup;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.setBackgroundColor(0xFFF3F5F9);
        // Android 15+ draws apps under the status and navigation bars. Padding on a WebView itself does not move the page,
        // so the WebView sits in a navy frame and the FRAME is padded: the pages stay clear of the bars and the keyboard.
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.setBackgroundColor(0xFF1F3864);
        root.addView(web, new android.widget.FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                if (android.os.Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                } else {
                    v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
                }
                return in;
            }
        });
        root.requestApplyInsets();
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);          // only to read the app's own packed pages (file:///android_asset/)
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            // the pages never leave the app: any other address is refused
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !String.valueOf(r.getUrl()).startsWith("file:///android_asset/");
            }
        });
        web.addJavascriptInterface(new Bridge(), "ShopAndroid");
        web.loadUrl("file:///android_asset/index.html");
    }

    private File dataFile() { return new File(getFilesDir(), "data.json"); }

    private static String readAll(InputStream in, int max) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); if (out.size() > max) throw new Exception("too big"); }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    /** What the pages can ask the app to do (window.ShopAndroid in shopbonus/app/app.js). */
    private class Bridge {
        @JavascriptInterface public String version() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; }
        }
        @JavascriptInterface public synchronized String load() {
            File f = dataFile();
            if (!f.exists()) f = new File(getFilesDir(), "data.bak");
            if (!f.exists()) return "";
            try (InputStream in = new FileInputStream(f)) { return readAll(in, 64 * 1024 * 1024); } catch (Exception e) { return ""; }
        }
        /** Written to a new file first and then swapped in, so a crash in the middle never leaves half a file. The file before is kept as data.bak. */
        @JavascriptInterface public synchronized void save(String json) throws Exception {
            File tmp = new File(getFilesDir(), "data.tmp"), f = dataFile(), bak = new File(getFilesDir(), "data.bak");
            try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(json.getBytes(StandardCharsets.UTF_8)); out.getFD().sync(); }
            if (f.exists()) { bak.delete(); f.renameTo(bak); }
            if (!tmp.renameTo(f)) throw new Exception("could not save");
        }
        @JavascriptInterface public void print(final String title, final boolean landscape) {
            runOnUiThread(new Runnable() { @Override public void run() {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                PrintAttributes.Builder a = new PrintAttributes.Builder();
                a.setMediaSize(landscape ? PrintAttributes.MediaSize.NA_LETTER.asLandscape() : PrintAttributes.MediaSize.NA_LETTER.asPortrait());
                pm.print(title, web.createPrintDocumentAdapter(title), a.build());
            } });
        }
        @JavascriptInterface public void backup(String text, String name) {
            pendingBackup = text;
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("application/json");
            i.putExtra(Intent.EXTRA_TITLE, name);
            startActivityForResult(i, REQ_BACKUP);
        }
        @JavascriptInterface public void restore() {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            startActivityForResult(i, REQ_RESTORE);
        }
    }

    private void js(String code) { web.evaluateJavascript(code, null); }
    private void toast(String t) { js("window.ShopApp&&ShopApp.toast(" + JSONObject.quote(t) + ")"); }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        Uri uri = res == RESULT_OK && data != null ? data.getData() : null;
        if (req == REQ_BACKUP) {
            String text = pendingBackup; pendingBackup = null;
            if (uri == null || text == null) return;
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) { out.write(text.getBytes(StandardCharsets.UTF_8)); toast("Backup saved."); }
            catch (Exception e) { toast("The backup could not be saved there."); }
        } else if (req == REQ_RESTORE) {
            if (uri == null) return;
            try (InputStream in = getContentResolver().openInputStream(uri)) { js("window.ShopApp&&ShopApp.restored(" + JSONObject.quote(readAll(in, MAX_RESTORE)) + ")"); }
            catch (Exception e) { toast("That file could not be read."); }
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("(window.ShopApp&&ShopApp.back())?'1':'0'", new android.webkit.ValueCallback<String>() {
            @Override public void onReceiveValue(String v) { if (v == null || !v.contains("1")) moveTaskToBack(true); }
        });
    }
}
