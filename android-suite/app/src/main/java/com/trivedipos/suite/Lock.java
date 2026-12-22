package com.trivedipos.suite;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * App lock (fingerprint, face or the phone's PIN), as in the PdfStudio Android app, here for the whole app so the books are covered too.
 * Off until the person turns it on. Asks again after a minute away.
 */
final class Lock {
    static final int REQ_UNLOCK = 21;
    private static final long RELOCK_AFTER_MS = 60_000L;
    private final Activity a;
    private final Ui ui;
    private final SharedPreferences prefs;
    private ViewGroup root;
    private View cover;
    private TextView button;
    private boolean locked, autoPrompt, busy;
    private long pausedAt;
    /** The app itself opened a file chooser or the camera: coming back is not "away". */
    boolean expectReturn;

    Lock(Activity a, Ui ui) {
        this.a = a;
        this.ui = ui;
        prefs = a.getSharedPreferences("suite-lock", Context.MODE_PRIVATE);   // kept across sign-out: it belongs to the phone
    }

    /** "ok" = can be turned on, "none" = the phone has no screen lock set up, "unavailable" = this phone cannot do it. */
    String status() {
        try {
            KeyguardManager km = (KeyguardManager) a.getSystemService(Context.KEYGUARD_SERVICE);
            if (km == null) return "unavailable";
            return km.isDeviceSecure() ? "ok" : "none";
        } catch (Throwable e) { return "unavailable"; }
    }

    boolean on() { return prefs.getBoolean("on", false) && "ok".equals(status()); }

    boolean locked() { return locked; }

    void set(boolean on) {
        if (on && !"ok".equals(status())) return;
        prefs.edit().putBoolean("on", on).apply();
        if (!on) remove();
    }

    void start(ViewGroup root) {
        this.root = root;
        if (on()) { locked = true; autoPrompt = true; cover(); }
    }

    void pause() {
        if (!on()) return;
        pausedAt = SystemClock.elapsedRealtime();
        if (cover == null) cover();   // so the recent-apps picture does not show the page
    }

    void resume() {
        if (!on()) { remove(); return; }
        if (cover != null && !locked) {
            if (!expectReturn && SystemClock.elapsedRealtime() - pausedAt > RELOCK_AFTER_MS) { locked = true; autoPrompt = true; button.setVisibility(View.VISIBLE); }
            else remove();
        }
        expectReturn = false;
        if (locked && autoPrompt && !busy) prompt();
    }

    private void cover() {
        LinearLayout l = ui.column();
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(Ui.NIGHT);
        l.setClickable(true);
        l.setFocusable(true);
        l.addView(ui.image(R.drawable.ic_splash_mark, null), ui.lp(ui.dp(112), ui.dp(112), 0, 0));
        l.addView(ui.text("Trivedi is locked", Ui.HEAD, Ui.PAPER, true), ui.lp(Ui.WRAP, Ui.WRAP, 0, 8));
        button = ui.button("Unlock", true);
        button.setOnClickListener(v -> { autoPrompt = false; prompt(); });
        button.setVisibility(locked ? View.VISIBLE : View.INVISIBLE);
        l.addView(button, ui.lp(Ui.WRAP, Ui.WRAP, 0, 24));
        l.setElevation(ui.dp(20));
        root.addView(l, new ViewGroup.LayoutParams(Ui.MATCH, Ui.MATCH));
        cover = l;
    }

    private void remove() {
        locked = false;
        autoPrompt = false;
        if (cover != null) root.removeView(cover);
        cover = null;
    }

    private void unlock() {
        busy = false;
        remove();
    }

    private void prompt() {
        if (!locked || busy) return;
        busy = true;
        autoPrompt = false;
        try {
            if (Build.VERSION.SDK_INT >= 29) biometric();
            else {
                KeyguardManager km = (KeyguardManager) a.getSystemService(Context.KEYGUARD_SERVICE);
                Intent i = km == null ? null : km.createConfirmDeviceCredentialIntent("Unlock Trivedi", null);
                if (i == null) unlock(); else a.startActivityForResult(i, REQ_UNLOCK);
            }
        } catch (Throwable e) { busy = false; }
    }

    @SuppressWarnings("deprecation")
    private void biometric() {
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(a).setTitle("Unlock Trivedi");
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL);
        else b.setDeviceCredentialAllowed(true);
        b.build().authenticate(new CancellationSignal(), a.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) { unlock(); }
            @Override public void onAuthenticationError(int code, CharSequence err) {
                busy = false;
                if (code == 5) autoPrompt = true;   // closed by the system: ask again when we are back
            }
        });
    }

    void result(boolean ok) {
        busy = false;
        if (ok) unlock();
    }
}
