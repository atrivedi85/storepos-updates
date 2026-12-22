package com.trivedipos.suite;

import android.content.res.Configuration;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

/**
 * Home. Not three equal cards: the app used last is large with the one amber button, the other two sit under it (beside it on a tablet),
 * each tinted with its own colour. An app the login does not have is an empty outline that says so.
 */
final class Home {
    interface Actions {
        void open(SuiteLogic.Tool t);
        void account();
        void privacy();
        void menu();
    }

    final View view;
    private TextView aiHint;

    Home(Ui ui, String greeting, List<SuiteLogic.Tool> enabled, SuiteLogic.Tool last, String note, String hint, boolean entrance, Actions act) {
        Configuration cfg = ui.c.getResources().getConfiguration();
        boolean wide = cfg.screenWidthDp >= 600;

        LinearLayout page = ui.column();
        page.setPadding(ui.dp(20), ui.dp(16), ui.dp(20), ui.dp(24));

        LinearLayout head = new LinearLayout(ui.c);
        head.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout who = ui.column();
        TextView hi = ui.text(greeting, Ui.TITLE, Ui.PAPER, true);
        if (android.os.Build.VERSION.SDK_INT >= 28) hi.setAccessibilityHeading(true);
        who.addView(hi);
        who.addView(ui.text("Your apps, one sign-in", Ui.BODY, Ui.MIST, false), ui.lp(Ui.WRAP, Ui.WRAP, 0, 4));
        head.addView(who, new LinearLayout.LayoutParams(0, Ui.WRAP, 1));
        ImageButton more = ui.iconButton(R.drawable.ic_more, "Account, settings and sign out");
        more.setOnClickListener(v -> act.menu());
        head.addView(more, ui.lp(ui.dp(48), ui.dp(48), 8, 0));
        page.addView(head, ui.lp(Ui.MATCH, Ui.WRAP, 0, 0));

        if (!note.isEmpty()) {
            TextView n = ui.text(note, Ui.BODY, Ui.PAPER, false);
            n.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
            n.setBackground(ui.shape(Ui.RAISED, 12));
            page.addView(n, ui.lp(Ui.MATCH, Ui.WRAP, 0, 16));
        }

        SuiteLogic.Tool big = SuiteLogic.featured(enabled, last);
        LinearLayout body = new LinearLayout(ui.c);
        body.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        LinearLayout rest = ui.column();
        int order = 0;
        if (big != null) {
            View hero = hero(ui, big, hint, act);
            body.addView(hero, wide ? new LinearLayout.LayoutParams(0, Ui.WRAP, 1) : new LinearLayout.LayoutParams(Ui.MATCH, Ui.WRAP));
            if (entrance) ui.enter(hero, order++);
        }
        for (SuiteLogic.Tool t : SuiteLogic.Tool.values()) {
            if (t == big) continue;
            View row = row(ui, t, enabled.contains(t), hint, act);
            rest.addView(row, ui.lp(Ui.MATCH, Ui.WRAP, 0, rest.getChildCount() == 0 ? 0 : 12));
            if (entrance) ui.enter(row, order++);
        }
        LinearLayout.LayoutParams rp = wide && big != null ? new LinearLayout.LayoutParams(0, Ui.WRAP, 1) : new LinearLayout.LayoutParams(Ui.MATCH, Ui.WRAP);
        if (wide && big != null) rp.leftMargin = ui.dp(16); else if (big != null) rp.topMargin = ui.dp(12);
        body.addView(rest, rp);
        page.addView(body, ui.lp(Ui.MATCH, Ui.WRAP, 0, 24));

        LinearLayout links = new LinearLayout(ui.c);
        links.setOrientation(cfg.fontScale > 1.15f ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
        links.setGravity(Gravity.CENTER);
        links.addView(link(ui, "My account", act::account));
        links.addView(link(ui, "Privacy and delete account", act::privacy));
        page.addView(links, ui.lp(Ui.MATCH, Ui.WRAP, 0, 24));

        FrameLayout centre = new FrameLayout(ui.c);
        int width = cfg.screenWidthDp > 880 ? ui.dp(880) : Ui.MATCH;
        centre.addView(page, new FrameLayout.LayoutParams(width, Ui.WRAP, Gravity.CENTER_HORIZONTAL));
        ScrollView sv = new ScrollView(ui.c);
        sv.setBackgroundColor(Ui.NIGHT);
        sv.addView(centre);
        view = sv;
    }

    /** "Mac: Ready" on TrivediAI's card, filled in when the answer arrives. */
    void hint(String words) {
        if (aiHint == null) return;
        aiHint.setText(words);
        aiHint.setVisibility(words.isEmpty() ? View.GONE : View.VISIBLE);
    }

    private TextView hintView(Ui ui, String hint) {
        aiHint = ui.text(hint, Ui.CAPTION, Ui.MIST, true);
        aiHint.setVisibility(hint.isEmpty() ? View.GONE : View.VISIBLE);
        return aiHint;
    }

    private View hero(Ui ui, SuiteLogic.Tool t, String hint, Actions act) {
        LinearLayout card = ui.column();
        card.setPadding(ui.dp(18), ui.dp(18), ui.dp(18), ui.dp(18));
        card.setBackground(ui.touch(Ui.mix(Ui.tint(t), Ui.SURFACE, 0.24f), 30));   // 30 = 12 (icon and button) + 18 (padding)
        card.addView(ui.image(Ui.appIcon(t), null), ui.lp(ui.dp(64), ui.dp(64), 0, 0));
        card.addView(ui.text(t.title, Ui.TITLE, Ui.PAPER, true), ui.lp(Ui.WRAP, Ui.WRAP, 0, 16));
        card.addView(ui.text(t.line, Ui.BODY, 0xFFC9D3E5, false), ui.lp(Ui.WRAP, Ui.WRAP, 0, 4));
        if (t == SuiteLogic.Tool.AI) card.addView(hintView(ui, hint), ui.lp(Ui.WRAP, Ui.WRAP, 0, 8));
        TextView open = ui.button("Open " + t.title, true);
        open.setOnClickListener(v -> act.open(t));
        card.addView(open, ui.lp(Ui.MATCH, Ui.WRAP, 0, 20));
        ui.pressable(card);
        card.setFocusable(false);   // the button inside takes the keyboard focus
        card.setOnClickListener(v -> act.open(t));
        return card;
    }

    private View row(Ui ui, SuiteLogic.Tool t, boolean on, String hint, Actions act) {
        LinearLayout card = new LinearLayout(ui.c);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setMinimumHeight(ui.dp(80));
        card.setPadding(ui.dp(14), ui.dp(14), ui.dp(14), ui.dp(14));
        if (on) card.setBackground(ui.touch(Ui.mix(Ui.tint(t), Ui.SURFACE, 0.12f), 24));   // 24 = 10 (icon) + 14 (padding)
        else {
            android.graphics.drawable.GradientDrawable g = ui.shape(Ui.NIGHT, 24);
            g.setStroke(ui.dp(1), Ui.LINE);
            card.setBackground(g);
        }
        ImageView icon = ui.image(Ui.appIcon(t), null);
        if (!on) Ui.grey(icon);
        card.addView(icon, ui.lp(ui.dp(48), ui.dp(48), 0, 0));
        LinearLayout words = ui.column();
        words.addView(ui.text(t.title, Ui.HEAD, on ? Ui.PAPER : Ui.MIST, true));
        words.addView(ui.text(SuiteLogic.cardLine(t, on), Ui.BODY, Ui.MIST, false), ui.lp(Ui.WRAP, Ui.WRAP, 0, 4));
        if (on && t == SuiteLogic.Tool.AI) words.addView(hintView(ui, hint), ui.lp(Ui.WRAP, Ui.WRAP, 0, 6));
        LinearLayout.LayoutParams w = new LinearLayout.LayoutParams(0, Ui.WRAP, 1);
        w.leftMargin = ui.dp(14);
        card.addView(words, w);
        if (on) {
            ui.pressable(card);
            card.setOnClickListener(v -> act.open(t));
        }
        return card;
    }

    private TextView link(Ui ui, String words, Runnable run) {
        TextView t = ui.text(words, Ui.BODY, Ui.MIST, true);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(ui.dp(48));
        t.setPadding(ui.dp(12), ui.dp(12), ui.dp(12), ui.dp(12));
        t.setBackground(ui.touch(Ui.NIGHT, 12));
        ui.pressable(t);
        t.setOnClickListener(v -> run.run());
        return t;
    }
}
