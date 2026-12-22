package com.trivedipos.suite;

import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.animation.StateListAnimator;
import android.animation.ValueAnimator;
import android.app.Dialog;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

/**
 * The look of the app's own parts (the design plan is in android-suite/README.md): dark only, one amber accent kept for the main action
 * and the open tab, each app tinted with its own colour, one type family in four sizes, an 8dp grid.
 */
final class Ui {
    static final int NIGHT = 0xFF101217, SURFACE = 0xFF191C23, RAISED = 0xFF232833, PAPER = 0xFFECEEF3, MIST = 0xFF99A1B0, AMBER = 0xFFF2B84B;
    static final int ON_AMBER = 0xFF231800, LINE = 0xFF272B35;
    static final int TITLE = 28, HEAD = 17, BODY = 14, CAPTION = 12;
    static final int R_CONTROL = 12, R_CARD = 20, R_SHEET = 28;
    static final int MOTION = 200;
    static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT, WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    final Context c;

    Ui(Context c) { this.c = c; }

    int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, c.getResources().getDisplayMetrics())); }

    static int appIcon(SuiteLogic.Tool t) { return t == SuiteLogic.Tool.LEDGER ? R.drawable.ic_ledger : t == SuiteLogic.Tool.PDF ? R.drawable.ic_pdf : R.drawable.ic_ai; }

    static int mix(int over, int under, float a) {
        int r = Math.round(((over >> 16) & 255) * a + ((under >> 16) & 255) * (1 - a));
        int g = Math.round(((over >> 8) & 255) * a + ((under >> 8) & 255) * (1 - a));
        int b = Math.round((over & 255) * a + (under & 255) * (1 - a));
        return 0xFF000000 | r << 16 | g << 8 | b;
    }

    TextView text(String s, int sp, int color, boolean strong) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setTypeface(Typeface.create(strong ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        t.setFontFeatureSettings("tnum");
        t.setIncludeFontPadding(false);
        t.setLineSpacing(dp(3), 1f);
        return t;
    }

    GradientDrawable shape(int color, float radiusDp) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(radiusDp));
        return g;
    }

    /** A rounded background that ripples when touched and shows a ring when reached with a keyboard or remote. */
    RippleDrawable touch(int color, float radiusDp) {
        android.graphics.drawable.StateListDrawable states = new android.graphics.drawable.StateListDrawable();
        GradientDrawable focused = shape(color, radiusDp);
        focused.setStroke(dp(2), AMBER);
        states.addState(new int[]{android.R.attr.state_focused}, focused);
        states.addState(new int[]{}, shape(color, radiusDp));
        return new RippleDrawable(ColorStateList.valueOf(0x22FFFFFF), states, shape(0xFFFFFFFF, radiusDp));
    }

    /** Shrinks a little while pressed. Android's "remove animations" setting turns this off by itself. */
    void pressable(View v) {
        v.setClickable(true);
        v.setFocusable(true);
        StateListAnimator s = new StateListAnimator();
        s.addState(new int[]{android.R.attr.state_pressed}, scale(v, 0.97f));
        s.addState(new int[]{}, scale(v, 1f));
        v.setStateListAnimator(s);
    }

    private static AnimatorSet scale(View v, float to) {
        AnimatorSet a = new AnimatorSet();
        a.playTogether(ObjectAnimator.ofFloat(v, View.SCALE_X, to), ObjectAnimator.ofFloat(v, View.SCALE_Y, to));
        a.setDuration(120);
        return a;
    }

    static boolean animations() { return Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled(); }

    /** The one entrance: Home's cards come up one after another, once per start. */
    void enter(View v, int order) {
        if (!animations()) return;
        v.setAlpha(0f);
        v.setTranslationY(dp(8));
        v.animate().alpha(1f).translationY(0).setStartDelay(order * 40L).setDuration(MOTION).setInterpolator(new DecelerateInterpolator()).start();
    }

    static void fadeIn(View v) {
        v.animate().cancel();
        if (!animations()) { v.setAlpha(1f); return; }
        v.setAlpha(0f);
        v.animate().alpha(1f).setStartDelay(0).setDuration(MOTION).setInterpolator(new DecelerateInterpolator()).start();
    }

    static void fadeOut(final View v) {
        if (!animations()) { v.setVisibility(View.GONE); return; }
        v.animate().alpha(0f).setDuration(150).withEndAction(() -> { v.setVisibility(View.GONE); v.setAlpha(1f); }).start();
    }

    ImageView image(int res, String says) {
        ImageView i = new ImageView(c);
        i.setImageResource(res);
        if (says == null) i.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        else i.setContentDescription(says);
        return i;
    }

    static void grey(ImageView i) {
        ColorMatrix m = new ColorMatrix();
        m.setSaturation(0);
        i.setColorFilter(new ColorMatrixColorFilter(m));
        i.setAlpha(0.45f);
    }

    ImageButton iconButton(int icon, String says) {
        ImageButton b = new ImageButton(c);
        b.setImageResource(icon);
        b.setImageTintList(ColorStateList.valueOf(PAPER));
        b.setScaleType(ImageView.ScaleType.CENTER);
        TypedValue tv = new TypedValue();
        c.getTheme().resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, tv, true);
        b.setBackgroundResource(tv.resourceId);
        b.setContentDescription(says);
        return b;
    }

    /** The main button: amber, only one on a screen. */
    TextView button(String words, boolean main) {
        TextView t = text(words, BODY, main ? ON_AMBER : PAPER, true);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(48));
        t.setPadding(dp(24), dp(12), dp(24), dp(12));
        t.setBackground(touch(main ? AMBER : RAISED, R_CONTROL));
        pressable(t);
        return t;
    }

    LinearLayout column() {
        LinearLayout l = new LinearLayout(c);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    LinearLayout.LayoutParams lp(int w, int h, int left, int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(w, h);
        p.leftMargin = dp(left);
        p.topMargin = dp(top);
        return p;
    }

    /** A centred message with a picture and one thing to do: no internet, the server not answering. */
    LinearLayout state(int icon, String title, String words, String action, Runnable run) {
        LinearLayout l = column();
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(NIGHT);
        l.setClickable(true);
        l.setPadding(dp(32), dp(32), dp(32), dp(32));
        ImageView i = image(icon, null);
        i.setImageTintList(ColorStateList.valueOf(MIST));
        i.setPadding(dp(18), dp(18), dp(18), dp(18));
        i.setBackground(shape(SURFACE, R_CARD));
        l.addView(i, lp(dp(72), dp(72), 0, 0));
        TextView h = text(title, HEAD, PAPER, true);
        h.setGravity(Gravity.CENTER);
        l.addView(h, lp(WRAP, WRAP, 0, 20));
        TextView w = text(words, BODY, MIST, false);
        w.setGravity(Gravity.CENTER);
        w.setMaxWidth(dp(320));
        l.addView(w, lp(WRAP, WRAP, 0, 8));
        TextView b = button(action, true);
        b.setOnClickListener(v -> run.run());
        l.addView(b, lp(WRAP, WRAP, 0, 24));
        return l;
    }

    // ------------------------------------------------------------------ the sheet that comes up from the bottom (menu, questions)

    final class Sheet {
        final Dialog d;
        final LinearLayout list;

        Sheet(String title, String words) {
            d = new Dialog(c, android.R.style.Theme_Material_Dialog_NoActionBar);
            d.requestWindowFeature(Window.FEATURE_NO_TITLE);
            list = column();
            list.setPadding(dp(12), dp(8), dp(12), dp(16));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(SURFACE);
            float r = dp(R_SHEET);
            bg.setCornerRadii(new float[]{r, r, r, r, 0, 0, 0, 0});
            View grip = new View(c);
            grip.setBackground(shape(LINE, 2));
            LinearLayout.LayoutParams g = lp(dp(32), dp(4), 0, 0);
            g.gravity = Gravity.CENTER_HORIZONTAL;
            list.addView(grip, g);
            if (title != null) list.addView(text(title, HEAD, PAPER, true), pad(16));
            if (words != null) list.addView(text(words, BODY, MIST, false), pad(8));
            ScrollView s = new ScrollView(c);
            s.setBackground(bg);
            s.addView(list);
            d.setContentView(s);
        }

        private LinearLayout.LayoutParams pad(int top) {
            LinearLayout.LayoutParams p = lp(MATCH, WRAP, 12, top);
            p.rightMargin = dp(12);
            return p;
        }

        Sheet row(int icon, String words, Runnable run) {
            LinearLayout r = line(icon, words);
            r.setOnClickListener(v -> { d.dismiss(); run.run(); });
            return this;
        }

        Sheet toggle(int icon, String words, boolean on, java.util.function.Consumer<Boolean> run) {
            LinearLayout r = line(icon, words);
            Switch s = new Switch(c);
            s.setChecked(on);
            s.setClickable(false);
            s.setFocusable(false);
            s.setThumbTintList(ColorStateList.valueOf(on ? AMBER : MIST));
            r.addView(s);
            r.setOnClickListener(v -> { boolean now = !s.isChecked(); s.setChecked(now); s.setThumbTintList(ColorStateList.valueOf(now ? AMBER : MIST)); run.accept(now); });
            return this;
        }

        private LinearLayout line(int icon, String words) {
            LinearLayout r = new LinearLayout(c);
            r.setGravity(Gravity.CENTER_VERTICAL);
            r.setMinimumHeight(dp(56));
            r.setPadding(dp(12), dp(8), dp(12), dp(8));
            r.setBackground(touch(SURFACE, R_CONTROL));
            r.setClickable(true);
            r.setFocusable(true);
            ImageView i = image(icon, null);
            i.setImageTintList(ColorStateList.valueOf(MIST));
            r.addView(i, lp(dp(24), dp(24), 0, 0));
            LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, WRAP, 1);
            w.leftMargin = dp(16);
            r.addView(text(words, BODY, PAPER, false), w);
            list.addView(r, lp(MATCH, WRAP, 0, 4));
            return r;
        }

        Sheet buttons(String yes, Runnable run, String no) {
            TextView y = button(yes, true), n = button(no, false);
            y.setOnClickListener(v -> { d.dismiss(); run.run(); });
            n.setOnClickListener(v -> d.dismiss());
            list.addView(y, pad(20));
            list.addView(n, pad(8));
            return this;
        }

        void show() {
            d.show();
            Window w = d.getWindow();
            if (w == null) return;
            w.setBackgroundDrawable(new ColorDrawable(0));
            w.setGravity(Gravity.BOTTOM);
            int screen = c.getResources().getDisplayMetrics().widthPixels;
            w.setLayout(Math.min(screen, dp(560)), WindowManager.LayoutParams.WRAP_CONTENT);
            w.setDimAmount(0.6f);
        }
    }
}
