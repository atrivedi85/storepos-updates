package com.trivedipos.posoffice;

import java.util.ArrayList;
import java.util.List;

/**
 * Home-screen widget "Store POS today": the numbers it can show and the small bits of maths around them.
 * Plain Java (no Android classes) so it can be tested on any computer: sh android-posoffice/test/run-widget-test.sh
 * The widget keeps ONLY numbers per store (and the store's name). Money is there only when the server sent it (owner, manager, reports); a cashier gets a dash.
 */
final class WidgetData {
    private WidgetData() { }

    static final String DASH = "\u2014";
    static final int MAX_SMALL = 4, MAX_MEDIUM = 8;

    /** One number a widget can show. key is what is saved; the order here is the order of the check list on the settings screen. */
    static final class Metric {
        final String key, shortLabel, longLabel; final boolean money;
        Metric(String key, String shortLabel, String longLabel, boolean money) { this.key = key; this.shortLabel = shortLabel; this.longLabel = longLabel; this.money = money; }
    }

    static final Metric[] METRICS = {
        new Metric("sales",     "Sales today",   "Today's sales total",       true),
        new Metric("count",     "Sales",         "Number of sales today",     false),
        new Metric("avg",       "Average",       "Average sale today",        true),
        new Metric("cash",      "Cash",          "Cash today",                true),
        new Metric("card",      "Card",          "Card today",                true),
        new Metric("refunds",   "Refunds",       "Refunds today",             true),
        new Metric("yesterday", "Yesterday",     "Yesterday's total",         true),
        new Metric("week",      "This week",     "This week so far (from Sunday)", true),
    };

    static final String DEFAULT_KEYS = "sales,count,avg,cash";

    static int maxFor(boolean small) { return small ? MAX_SMALL : MAX_MEDIUM; }

    static Metric metric(String key) { for (Metric m : METRICS) if (m.key.equals(key)) return m; return null; }

    /** The saved text as a clean list: known numbers only, each once, in check-list order, at most max. Nothing saved (null) gives the defaults. */
    static List<String> parseKeys(String saved, boolean small) {
        if (saved == null) saved = DEFAULT_KEYS;
        List<String> want = new ArrayList<>();
        for (String k : saved.split(",")) want.add(k.trim());
        List<String> out = new ArrayList<>();
        for (Metric m : METRICS) { if (want.contains(m.key) && out.size() < maxFor(small)) out.add(m.key); }
        return out;
    }

    static String joinKeys(List<String> keys) {
        StringBuilder sb = new StringBuilder();
        for (String k : keys) { if (sb.length() > 0) sb.append(','); sb.append(k); }
        return sb.toString();
    }

    /** Ticking one more number: allowed only while there is room. Returns the same list when the limit (or an unknown / repeated key) stops it. */
    static List<String> tick(List<String> keys, String key, boolean small) {
        List<String> out = new ArrayList<>(keys);
        if (metric(key) == null || out.contains(key) || out.size() >= maxFor(small)) return keys;
        out.add(key);
        return parseKeys(joinKeys(out), small);
    }

    static List<String> untick(List<String> keys, String key) { List<String> out = new ArrayList<>(keys); out.remove(key); return out; }

    static boolean full(List<String> keys, boolean small) { return keys.size() >= maxFor(small); }

    // ------------------------------------------------------------------ one store's numbers (money in cents; null = not for this login)

    static final class Store {
        final String id, name; final boolean money; final int count, refundCount; final long updatedAt;
        final Long sales, avg, cash, card, refunds, yesterday, week;
        Store(String id, String name, boolean money, int count, int refundCount, Long sales, Long avg, Long cash, Long card, Long refunds, Long yesterday, Long week, long updatedAt) {
            this.id = id; this.name = name; this.money = money; this.count = count; this.refundCount = refundCount;
            this.sales = sales; this.avg = avg; this.cash = cash; this.card = card; this.refunds = refunds; this.yesterday = yesterday; this.week = week; this.updatedAt = updatedAt;
        }
    }

    /** Dollars as the server sends them (a decimal number, or null) to whole cents. */
    static Long cents(Double dollars) { return dollars == null ? null : Long.valueOf(Math.round(dollars * 100.0)); }

    private static Long add(Long a, Long b, boolean ok) { return !ok || a == null || b == null ? null : Long.valueOf(a + b); }

    /** What one widget can show: "All stores" first when there is more than one store, then each store. A login that sees money in only some stores gets no money total (a total of part of the stores would be wrong). */
    static List<Store> choices(List<Store> stores) {
        List<Store> out = new ArrayList<>();
        if (stores.size() > 1) {
            int c = 0, rc = 0; boolean allMoney = true; long ua = 0;
            Long sales = 0L, cash = 0L, card = 0L, ref = 0L, y = 0L, w = 0L;
            for (Store s : stores) {
                c += s.count; rc += s.refundCount; ua = Math.max(ua, s.updatedAt);
                if (!s.money) allMoney = false;
                sales = add(sales, s.sales, allMoney); cash = add(cash, s.cash, allMoney); card = add(card, s.card, allMoney); ref = add(ref, s.refunds, allMoney); y = add(y, s.yesterday, allMoney); w = add(w, s.week, allMoney);
            }
            Long avg = allMoney && sales != null ? Long.valueOf(c > 0 ? Math.round(sales / (double) c) : 0) : null;
            out.add(new Store("", "All stores", allMoney, c, rc, allMoney ? sales : null, avg, allMoney ? cash : null, allMoney ? card : null, allMoney ? ref : null, allMoney ? y : null, allMoney ? w : null, ua));
        }
        out.addAll(stores);
        return out;
    }

    static int indexOf(List<Store> choices, String savedId) {
        for (int i = 0; i < choices.size(); i++) if (choices.get(i).id.equals(savedId == null ? "" : savedId)) return i;
        return 0;
    }

    static int next(int index, int count) { return count <= 0 ? 0 : (index + 1) % count; }

    // ------------------------------------------------------------------ the text on the widget

    /** Cents as whole dollars with commas: 123456 -> $1,235. From $100,000 up: $123.5k. */
    static String dollars(long cents) {
        boolean neg = cents < 0; long d = Math.round(Math.abs(cents) / 100.0);
        String s;
        if (d >= 100000) s = "$" + (Math.round(d / 100.0) / 10.0) + "k";
        else s = "$" + String.format(java.util.Locale.US, "%,d", d);
        return neg ? "-" + s : s;
    }

    /** The number shown for one metric of one store; a dash when it is not there (money not for this login, or no totals sent yet). */
    static String valueText(Store s, String key) {
        if (s == null) return DASH;
        if ("count".equals(key)) return String.valueOf(s.count);
        Long v;
        switch (key) {
            case "sales": v = s.sales; break;
            case "avg": v = s.avg; break;
            case "cash": v = s.cash; break;
            case "card": v = s.card; break;
            case "refunds": v = s.refunds; break;
            case "yesterday": v = s.yesterday; break;
            case "week": v = s.week; break;
            default: return DASH;
        }
        return v == null ? DASH : dollars(v);
    }

    /** Text size (sp) so a long number still fits its box. */
    static int textSp(String text) {
        int n = text == null ? 0 : text.length();
        return n <= 4 ? 20 : n <= 6 ? 16 : 13;
    }

    /** The line about freshness: when the store PC last sent its totals (clock text made by the caller in the phone's own time). */
    static String pcNote(long updatedAt, String clock) { return updatedAt <= 0 ? "no totals from the store PC yet" : "store PC " + clock; }
}
