package com.trivedipos.hoteldesk;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.widget.CheckBox;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * "What should this widget show?" (Dec 20 2026). Opens when the widget is added, when the owner long-presses it and chooses Reconfigure (Android 12+),
 * and from the small gear on the widget. A dark check list of the numbers (WidgetData.METRICS), plus the hotel when the login has more than one.
 * Small widget: up to 4 numbers; medium: up to 8 (WidgetData.maxFor). Saved per widget in the widget's own preferences ("keys<id>", "sel<id>").
 */
public class HotelWidgetConfig extends Activity {
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private boolean small = true;
    private List<String> keys = new ArrayList<>();
    private List<WidgetData.Hotel> choices = new ArrayList<>();
    private String selHotel = "";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setResult(RESULT_CANCELED);   // backing out leaves the widget as it was (and a new one is not added)
        Intent in = getIntent();
        if (in != null) widgetId = in.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#0B1424")));
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        small = info == null || info.provider == null || HotelWidgetSmall.class.getName().equals(info.provider.getClassName());
        setContentView(R.layout.activity_widget_config);
        SharedPreferences p = getSharedPreferences(HotelWidget.WPREFS, Context.MODE_PRIVATE);
        keys = WidgetData.parseKeys(p.getString("keys" + widgetId, null), small);
        selHotel = p.getString("sel" + widgetId, "");
        ((TextView) findViewById(R.id.c_limit)).setText(small ? "Pick up to " + WidgetData.MAX_SMALL + " numbers (small widget)." : "Pick up to " + WidgetData.MAX_MEDIUM + " numbers (medium widget).");
        choices = WidgetData.choices(HotelWidget.load(this));
        buildHotels();
        buildList();
        findViewById(R.id.c_save).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { save(); } });
        findViewById(R.id.c_cancel).setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { finish(); } });
        if (choices.isEmpty()) {   // first time: no hotel list yet. Ask the website once, then show it.
            final Context app = getApplicationContext();
            new Thread(new Runnable() { @Override public void run() {
                HotelWidget.fetch(app);
                runOnUiThread(new Runnable() { @Override public void run() { if (isFinishing()) return; choices = WidgetData.choices(HotelWidget.load(app)); buildHotels(); } });
            } }).start();
        }
    }

    private void buildHotels() {
        RadioGroup g = (RadioGroup) findViewById(R.id.c_hotels);
        g.removeAllViews();
        boolean several = choices.size() > 1;   // "All hotels" + at least 2 hotels; with one hotel there is nothing to choose
        findViewById(R.id.c_hotel_title).setVisibility(several ? View.VISIBLE : View.GONE);
        g.setVisibility(several ? View.VISIBLE : View.GONE);
        if (!several) return;
        int at = WidgetData.indexOf(choices, selHotel);
        for (int i = 0; i < choices.size(); i++) {
            RadioButton r = new RadioButton(this); r.setId(1000 + i); r.setText(choices.get(i).name); r.setTextColor(Color.WHITE); r.setTextSize(17); r.setPadding(8, 14, 8, 14);
            g.addView(r, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
            if (i == at) r.setChecked(true);
        }
        g.setOnCheckedChangeListener(new RadioGroup.OnCheckedChangeListener() { @Override public void onCheckedChanged(RadioGroup group, int id) {
            int i = id - 1000; if (i >= 0 && i < choices.size()) selHotel = choices.get(i).id; } });
    }

    private void buildList() {
        LinearLayout list = (LinearLayout) findViewById(R.id.c_list);
        list.removeAllViews();
        for (final WidgetData.Metric m : WidgetData.METRICS) {
            final CheckBox c = new CheckBox(this);
            c.setText(m.longLabel + (m.money ? "  (owner / manager)" : "")); c.setTextColor(Color.WHITE); c.setTextSize(16); c.setPadding(8, 16, 8, 16);
            c.setChecked(keys.contains(m.key));
            c.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) {
                if (c.isChecked()) {
                    List<String> n = WidgetData.tick(keys, m.key, small);
                    if (n == keys) { c.setChecked(false); Toast.makeText(HotelWidgetConfig.this, "That is the most this widget can show (" + WidgetData.maxFor(small) + "). Untick one first.", Toast.LENGTH_SHORT).show(); }
                    else keys = n;
                } else keys = WidgetData.untick(keys, m.key);
                updateCount();
            } });
            list.addView(c, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        }
        updateCount();
    }

    private void updateCount() {
        TextView t = (TextView) findViewById(R.id.c_count);
        t.setText(keys.size() + " of " + WidgetData.maxFor(small) + " picked");
        t.setTextColor(WidgetData.full(keys, small) ? Color.parseColor("#4FD18B") : Color.parseColor("#7CC0FF"));
    }

    private void save() {
        if (keys.isEmpty()) { Toast.makeText(this, "Pick at least one number.", Toast.LENGTH_SHORT).show(); return; }
        SharedPreferences.Editor e = getSharedPreferences(HotelWidget.WPREFS, Context.MODE_PRIVATE).edit();
        e.putString("keys" + widgetId, WidgetData.joinKeys(keys));
        if (choices.size() > 1) e.putString("sel" + widgetId, selHotel);
        e.apply();
        final Context app = getApplicationContext();
        HotelWidget.renderAll(app);   // show the choice at once from what we have
        new Thread(new Runnable() { @Override public void run() { HotelWidget.fetch(app); HotelWidget.renderAll(app); } }).start();   // then fresh numbers
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        finish();
    }
}
