package com.trivedipos.hoteldesk;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Home-screen widget: the numbers the widget keeps and the small bits of maths around them (Dec 20 2026; choose-what-to-show added the same day).
 * Plain Java (no Android classes) so it can be tested on any computer: sh android-hotel/test/run-widget-test.sh
 * The widget keeps ONLY counts and totals per hotel. Money is there only when the server sent it (owner, manager, master); otherwise it shows a dash.
 * No guest names, no login details.
 */
final class WidgetData {
    private WidgetData() { }

    /** A hotel id from the server (also used in the web address that opens the app): letters, digits, _ and -, at most 64. */
    static final Pattern HOTEL_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    /** What a widget shows when a number is not there (money for the front desk, or the server has not answered yet). */
    static final String DASH = "\u2014";

    // ------------------------------------------------------------------ the numbers a widget can show

    /** One number a widget can show. key is what is saved; the order here is the order of the check list on the settings screen. */
    static final class Metric {
        final String key, shortLabel, longLabel, route; final boolean money;
        Metric(String key, String shortLabel, String longLabel, boolean money, String route) { this.key = key; this.shortLabel = shortLabel; this.longLabel = longLabel; this.money = money; this.route = route; }
    }

    /** route = the Hotel Desk screen a tap opens (see hotel/app/alerts.js pnOpenRoute): inhouse, arrivals, departures, owner (money), hk (dirty rooms), home. */
    static final Metric[] METRICS = {
        new Metric("inhouse",  "In house",        "In house (rooms with a guest now)",           false, "inhouse"),
        new Metric("arrivals", "Arrivals left",   "Arrivals left today",                          false, "arrivals"),
        new Metric("departures", "Departures left", "Departures left today",                      false, "departures"),
        new Metric("left",     "Rooms to sell",   "Rooms left to sell",                           false, "home"),
        new Metric("occ",      "Occupancy",       "Occupancy %",                                  false, "home"),
        new Metric("ooo",      "Out of order",    "Rooms out of order",                           false, "home"),
        new Metric("dirty",    "Dirty rooms",     "Dirty rooms",                                  false, "hk"),
        new Metric("rev",      "Room revenue",    "Room revenue so far today",                    true,  "owner"),
        new Metric("cash",     "Cash",            "Cash taken today",                             true,  "owner"),
        new Metric("card",     "Credit card",     "Credit card today",                            true,  "owner"),
        new Metric("grocery",  "Grocery",         "Grocery today",                                true,  "owner"),
        new Metric("total",    "Total revenue",   "Total revenue today (cash + card + grocery)",  true,  "owner"),
        new Metric("yrev",     "Yesterday room rev", "Yesterday's room revenue",                  true,  "owner"),
        new Metric("yadr",     "Yesterday ADR",   "Yesterday's ADR (average room rate)",          true,  "owner"),
    };

    /** What a new widget (and one made before choosing existed) shows: In house, Arrivals left, Rooms left to sell, Total revenue today. */
    static final String DEFAULT_KEYS = "inhouse,arrivals,left,total";

    static final int MAX_SMALL = 4, MAX_MEDIUM = 8;

    static int maxFor(boolean small) { return small ? MAX_SMALL : MAX_MEDIUM; }

    static Metric metric(String key) {
        for (Metric m : METRICS) if (m.key.equals(key)) return m;
        return null;
    }

    /** The saved text ("inhouse,arrivals,...") as a clean list: known numbers only, each once, in check-list order, at most max. Nothing saved (null) gives the defaults. */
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

    /** Ticking one more number: allowed only while there is room. Returns the new list (the same list when the limit stops it). */
    static List<String> tick(List<String> keys, String key, boolean small) {
        List<String> out = new ArrayList<>(keys);
        if (metric(key) == null || out.contains(key) || out.size() >= maxFor(small)) return keys;
        out.add(key);
        return parseKeys(joinKeys(out), small);   // back into check-list order
    }

    static List<String> untick(List<String> keys, String key) {
        List<String> out = new ArrayList<>(keys); out.remove(key); return out;
    }

    /** Is the limit reached (so the other boxes are refused)? */
    static boolean full(List<String> keys, boolean small) { return keys.size() >= maxFor(small); }

    // ------------------------------------------------------------------ one hotel's numbers

    /** Money of a hotel in cents; there only when the server sent it. */
    static final class Money {
        final long rev, cash, card, grocery, total, yRev, yAdr, ySold;
        Money(long rev, long cash, long card, long grocery, long total, long yRev, long yAdr, long ySold) {
            this.rev = rev; this.cash = cash; this.card = card; this.grocery = grocery; this.total = total; this.yRev = yRev; this.yAdr = yAdr; this.ySold = ySold;
        }
    }

    static final class Hotel {
        final String id, name;
        final int arrivals, departures, sold, sellable, left, inHouse, ooo, dirty;   // ooo and dirty are -1 when the server did not say (an older saved copy)
        final Money money;   // null: not for this login
        Hotel(String id, String name, int arrivals, int departures, int sold, int sellable, int left) { this(id, name, arrivals, departures, sold, sellable, left, sold, -1, -1, null); }
        Hotel(String id, String name, int arrivals, int departures, int sold, int sellable, int left, int inHouse, int ooo, int dirty, Money money) {
            this.id = id; this.name = name; this.arrivals = arrivals; this.departures = departures; this.sold = sold; this.sellable = sellable; this.left = left;
            this.inHouse = inHouse; this.ooo = ooo; this.dirty = dirty; this.money = money;
        }
        int occ() { return occPercent(sold, sellable); }
    }

    static int occPercent(int sold, int sellable) {
        if (sellable <= 0) return 0;
        return (int) Math.round(sold * 100.0 / sellable);
    }

    /** What one widget can show: index 0 is "All hotels" when there is more than one hotel, then each hotel. */
    static List<Hotel> choices(List<Hotel> hotels) {
        List<Hotel> out = new ArrayList<>();
        if (hotels.size() > 1) {
            int a = 0, d = 0, s = 0, c = 0, l = 0, ih = 0, oo = 0, di = 0; boolean ooKnown = true, diKnown = true, allMoney = true;
            long rev = 0, cash = 0, card = 0, gro = 0, tot = 0, yr = 0, ys = 0;
            for (Hotel h : hotels) {
                a += h.arrivals; d += h.departures; s += h.sold; c += h.sellable; l += h.left; ih += h.inHouse;
                if (h.ooo < 0) ooKnown = false; else oo += h.ooo;
                if (h.dirty < 0) diKnown = false; else di += h.dirty;
                if (h.money == null) allMoney = false;
                else { rev += h.money.rev; cash += h.money.cash; card += h.money.card; gro += h.money.grocery; tot += h.money.total; yr += h.money.yRev; ys += h.money.ySold; }
            }
            // a login that sees money in only some of its hotels gets no money total: a total of part of the hotels would be wrong
            Money m = allMoney ? new Money(rev, cash, card, gro, tot, yr, ys > 0 ? Math.round(yr / (double) ys) : 0, ys) : null;
            out.add(new Hotel("", "All hotels", a, d, s, c, l, ih, ooKnown ? oo : -1, diKnown ? di : -1, m));
        }
        out.addAll(hotels);
        return out;
    }

    /** The choice a widget shows: its saved hotel id if it is still there, else the first choice. */
    static int indexOf(List<Hotel> choices, String savedId) {
        for (int i = 0; i < choices.size(); i++) if (choices.get(i).id.equals(savedId == null ? "" : savedId)) return i;
        return 0;
    }

    /** Tap on the name: the next choice, round and round. */
    static int next(int index, int count) {
        return count <= 0 ? 0 : (index + 1) % count;
    }

    // ------------------------------------------------------------------ the text on the widget

    /** Cents as whole dollars with commas: 123456 -> $1,235. From $100,000 up: $123.5k. */
    static String dollars(long cents) {
        boolean neg = cents < 0; long d = Math.round(Math.abs(cents) / 100.0);
        String s;
        if (d >= 100000) s = "$" + (Math.round(d / 100.0) / 10.0) + "k";
        else s = "$" + String.format(java.util.Locale.US, "%,d", d);
        return neg ? "-" + s : s;
    }

    /** The number shown for one metric of one hotel; a dash when it is not there (money not for this login, or an older saved copy). */
    static String valueText(Hotel h, String key) {
        if (h == null) return DASH;
        switch (key) {
            case "inhouse": return String.valueOf(h.inHouse);
            case "arrivals": return String.valueOf(h.arrivals);
            case "departures": return String.valueOf(h.departures);
            case "left": return String.valueOf(h.left);
            case "occ": return h.occ() + "%";
            case "ooo": return h.ooo < 0 ? DASH : String.valueOf(h.ooo);
            case "dirty": return h.dirty < 0 ? DASH : String.valueOf(h.dirty);
            default: break;
        }
        if (h.money == null) return DASH;
        switch (key) {
            case "rev": return dollars(h.money.rev);
            case "cash": return dollars(h.money.cash);
            case "card": return dollars(h.money.card);
            case "grocery": return dollars(h.money.grocery);
            case "total": return dollars(h.money.total);
            case "yrev": return dollars(h.money.yRev);
            case "yadr": return dollars(h.money.yAdr);
            default: return DASH;
        }
    }

    /** Text size (sp) so a long number still fits its box: 4 across on the small widget, 4 per row on the medium one. */
    static int textSp(String text) {
        int n = text == null ? 0 : text.length();
        return n <= 4 ? 20 : n <= 6 ? 16 : 13;   // same for both sizes: 4 boxes across
    }

    // ------------------------------------------------------------------ what a tap opens

    /** The web address that opens the app on a hotel's arrivals; All hotels (empty id) just opens the app. (The first widget's link; kept.) */
    static String openUrl(String base, String hotelId, long stamp) {
        if (hotelId == null || !HOTEL_ID.matcher(hotelId).matches()) return base;
        return base + "?w=" + stamp + "#hotel=" + hotelId + "&go=arrivals";
    }

    /** The web address for a tapped number: the app opens that hotel on that screen (hotel/app/alerts.js #go=<hotel>/<screen>). "_" stands for All hotels. */
    static String openUrl(String base, String hotelId, long stamp, String route) {
        String r = route == null ? "" : route;
        boolean known = false; for (Metric m : METRICS) if (m.route.equals(r)) known = true;
        if (!known || (hotelId != null && !hotelId.isEmpty() && !HOTEL_ID.matcher(hotelId).matches())) return base;
        String id = hotelId == null || hotelId.isEmpty() ? "_" : hotelId;
        return base + "?w=" + stamp + "#go=" + id + "/" + r;
    }
}
