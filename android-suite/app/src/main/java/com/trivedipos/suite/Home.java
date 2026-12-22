package com.trivedipos.suite;

import android.content.res.Configuration;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Home, a calm launcher: a greeting, the three apps as three equal rows, then the shortcuts. An app the login does not have is an empty
 * outline that says so. On a tablet the apps and the shortcuts sit in two columns.
 */
final class Home {
    interface Actions {
        void open(SuiteLogic.Tool t);
        void quick(SuiteLogic.Quick q);
        void menu();
    }

    final View view;
    private TextView aiStatus;
    private LinearLayout aiStatusRow;
    private View aiDot;
    private final Ui ui;

    Home(Ui ui, String greeting, String name, List<SuiteLogic.Tool> enabled, List<SuiteLogic.Quick> actions, String note, String hint, boolean entrance, Actions act) {
        this.ui = ui;
        Configuration cfg = ui.c.getResources().getConfiguration();
        boolean wide = cfg.screenWidthDp >= 600;
        int side = wide ? 32 : 20;

        LinearLayout page = ui.column();
        page.setPadding(ui.dp(side), ui.dp(wide ? 40 : 20), ui.dp(side), ui.dp(32));

        LinearLayout head = new LinearLayout(ui.c);
        head.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout who = ui.column();
        who.addView(ui.text(new SimpleDateFormat("EEEE, MMMM d", Locale.US).format(new Date()), Ui.BODY, Ui.MIST, false));
        TextView hi = ui.text(greeting, Ui.TITLE, Ui.PAPER, true);
        hi.setLetterSpacing(-0.01f);
        if (android.os.Build.VERSION.SDK_INT >= 28) hi.setAccessibilityHeading(true);
        who.addView(hi, ui.lp(Ui.WRAP, Ui.WRAP, 0, 4));
        head.addView(who, new LinearLayout.LayoutParams(0, Ui.WRAP, 1));
        head.addView(profile(name, act), ui.lp(ui.dp(48), ui.dp(48), 12, 0));
        page.addView(head, ui.lp(Ui.MATCH, Ui.WRAP, 0, 0));

        if (!note.isEmpty()) {
            TextView n = ui.text(note, Ui.BODY, Ui.PAPER, false);
            n.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
            n.setBackground(ui.shape(Ui.RAISED, Ui.R_CONTROL));
            page.addView(n, ui.lp(Ui.MATCH, Ui.WRAP, 0, 20));
        }

        LinearLayout apps = ui.column();
        int order = 0;
        for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) {
            View row = row(t, enabled.contains(t), hint, act);
            apps.addView(row, ui.lp(Ui.MATCH, Ui.WRAP, 0, apps.getChildCount() == 0 ? 0 : 12));
            if (entrance) ui.enter(row, order++);
        }

        LinearLayout quick = ui.column();
        if (!actions.isEmpty()) {
            TextView label = ui.text("Shortcuts", Ui.BODY, Ui.MIST, true);
            label.setPadding(ui.dp(4), 0, 0, 0);
            if (android.os.Build.VERSION.SDK_INT >= 28) label.setAccessibilityHeading(true);
            quick.addView(label);
            boolean stacked = wide || cfg.fontScale > 1.15f || actions.size() > 2;
            LinearLayout set = new LinearLayout(ui.c);
            set.setOrientation(stacked ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
            set.setBaselineAligned(false);
            for (SuiteLogic.Quick q : actions) {
                LinearLayout.LayoutParams p = stacked ? new LinearLayout.LayoutParams(Ui.MATCH, Ui.WRAP) : new LinearLayout.LayoutParams(0, Ui.MATCH, 1);
                if (set.getChildCount() > 0) { if (stacked) p.topMargin = ui.dp(12); else p.leftMargin = ui.dp(12); }
                set.addView(shortcut(q, act), p);
            }
            quick.addView(set, ui.lp(Ui.MATCH, Ui.WRAP, 0, 12));
            if (entrance) ui.enter(quick, order);
        }

        if (wide && !actions.isEmpty()) {
            LinearLayout body = new LinearLayout(ui.c);
            body.setBaselineAligned(false);
            body.addView(apps, new LinearLayout.LayoutParams(0, Ui.WRAP, 3));
            LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, Ui.WRAP, 2);
            p.leftMargin = ui.dp(24);
            body.addView(quick, p);
            page.addView(body, ui.lp(Ui.MATCH, Ui.WRAP, 0, 32));
        } else {
            page.addView(apps, ui.lp(Ui.MATCH, Ui.WRAP, 0, 28));
            page.addView(quick, ui.lp(Ui.MATCH, Ui.WRAP, 0, 28));
        }

        FrameLayout centre = new FrameLayout(ui.c);
        int width = cfg.screenWidthDp > 880 ? ui.dp(880) : Ui.MATCH;
        centre.addView(page, new FrameLayout.LayoutParams(width, Ui.WRAP, wide ? Gravity.CENTER : Gravity.CENTER_HORIZONTAL));   // tablets: balanced, not stuck to the top
        ScrollView sv = new ScrollView(ui.c);
        sv.setBackgroundColor(Ui.NIGHT);
        sv.setFillViewport(true);
        sv.addView(centre);
        view = sv;
    }

    /** The round button with the person's initials: account, settings and sign out live behind it. */
    private View profile(String name, Actions act) {
        FrameLayout b = new FrameLayout(ui.c);
        String letters = SuiteLogic.initials(name);
        View face;
        if (letters.isEmpty()) {
            ImageView i = ui.image(R.drawable.ic_person, null);
            i.setImageTintList(android.content.res.ColorStateList.valueOf(Ui.PAPER));
            i.setScaleType(ImageView.ScaleType.CENTER);
            face = i;
        } else {
            TextView t = ui.text(letters, Ui.BODY, Ui.PAPER, true);
            t.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, 14);
            t.setGravity(Gravity.CENTER);
            face = t;
        }
        face.setBackground(ui.shape(Ui.RAISED, 20));
        b.addView(face, new FrameLayout.LayoutParams(ui.dp(40), ui.dp(40), Gravity.CENTER));
        b.setContentDescription("Account, settings and sign out");
        ui.pressable(b);
        b.setOnClickListener(v -> act.menu());
        return b;
    }

    /** The line about the Mac on TrivediAI's row, filled in when the answer arrives. */
    void hint(String words) {
        if (aiStatus == null) return;
        aiStatus.setText(words);
        aiStatusRow.setVisibility(words.isEmpty() ? View.GONE : View.VISIBLE);
        aiDot.setBackground(ui.shape(words.endsWith("Ready") ? 0xFF58C08A : words.endsWith("Off") ? Ui.MIST : Ui.AMBER, 4));
    }

    private View row(SuiteLogic.Tool t, boolean on, String hint, Actions act) {
        LinearLayout card = new LinearLayout(ui.c);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setMinimumHeight(ui.dp(88));
        card.setPadding(ui.dp(16), ui.dp(16), ui.dp(12), ui.dp(16));
        if (on) card.setBackground(ui.touch(Ui.SURFACE, Ui.R_CARD));
        else {
            GradientDrawable g = ui.shape(Ui.NIGHT, Ui.R_CARD);
            g.setStroke(ui.dp(1), Ui.LINE);
            card.setBackground(g);
        }
        ImageView icon = ui.image(Ui.appIcon(t), null);
        if (!on) Ui.grey(icon);
        card.addView(icon, ui.lp(ui.dp(48), ui.dp(48), 0, 0));
        LinearLayout words = ui.column();
        words.addView(ui.text(t.title, Ui.HEAD, on ? Ui.PAPER : Ui.MIST, true));
        words.addView(ui.text(SuiteLogic.cardLine(t, on), Ui.BODY, Ui.MIST, false), ui.lp(Ui.WRAP, Ui.WRAP, 0, 4));
        if (on && t == SuiteLogic.Tool.AI) {
            aiStatusRow = new LinearLayout(ui.c);
            aiStatusRow.setGravity(Gravity.CENTER_VERTICAL);
            aiDot = new View(ui.c);
            aiStatusRow.addView(aiDot, ui.lp(ui.dp(8), ui.dp(8), 0, 0));
            aiStatus = ui.text("", Ui.CAPTION, Ui.PAPER, false);
            aiStatusRow.addView(aiStatus, ui.lp(Ui.WRAP, Ui.WRAP, 8, 0));
            words.addView(aiStatusRow, ui.lp(Ui.WRAP, Ui.WRAP, 0, 8));
            hint(hint);
        }
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, Ui.WRAP, 1);
        w.leftMargin = ui.dp(16);
        card.addView(words, w);
        if (on) {
            ImageView go = ui.image(R.drawable.ic_chevron, null);
            card.addView(go, ui.lp(ui.dp(20), ui.dp(20), 8, 0));
            ui.pressable(card);
            card.setOnClickListener(v -> act.open(t));
        }
        return card;
    }

    private View shortcut(SuiteLogic.Quick q, Actions act) {
        LinearLayout b = new LinearLayout(ui.c);
        b.setGravity(Gravity.CENTER_VERTICAL);
        b.setMinimumHeight(ui.dp(56));
        b.setPadding(ui.dp(16), ui.dp(12), ui.dp(12), ui.dp(12));
        b.setBackground(ui.touch(Ui.SURFACE, Ui.R_CARD));
        ImageView i = ui.image(q == SuiteLogic.Quick.ASK ? R.drawable.ic_tab_ai : q == SuiteLogic.Quick.RECEIPT ? R.drawable.ic_tab_ledger : R.drawable.ic_scan, null);
        i.setImageTintList(android.content.res.ColorStateList.valueOf(Ui.AMBER));
        b.addView(i, ui.lp(ui.dp(22), ui.dp(22), 0, 0));
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, Ui.WRAP, 1);
        w.leftMargin = ui.dp(12);
        b.addView(ui.text(q.title, Ui.BODY, Ui.PAPER, true), w);
        ui.pressable(b);
        b.setOnClickListener(v -> act.quick(q));
        return b;
    }
}
