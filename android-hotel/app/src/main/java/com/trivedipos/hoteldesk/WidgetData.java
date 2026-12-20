package com.trivedipos.hoteldesk;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Home-screen widget (Dec 20 2026): the few numbers the widget keeps and the small bits of maths around them.
 * Plain Java (no Android classes) so it can be tested on any computer: sh android-hotel/test/run-widget-test.sh
 * The widget keeps ONLY these counts per hotel: arrivals still to come, departures still to go, rooms sold, rooms that can be sold, rooms left to sell.
 * No guest names, no money, no login details.
 */
final class WidgetData {
    private WidgetData() { }

    /** A hotel id from the server (also used in the web address that opens the app): letters, digits, _ and -, at most 64. */
    static final Pattern HOTEL_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    static final class Hotel {
        final String id, name;
        final int arrivals, departures, sold, sellable, left;
        Hotel(String id, String name, int arrivals, int departures, int sold, int sellable, int left) {
            this.id = id; this.name = name; this.arrivals = arrivals; this.departures = departures; this.sold = sold; this.sellable = sellable; this.left = left;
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
            int a = 0, d = 0, s = 0, c = 0, l = 0;
            for (Hotel h : hotels) { a += h.arrivals; d += h.departures; s += h.sold; c += h.sellable; l += h.left; }
            out.add(new Hotel("", "All hotels", a, d, s, c, l));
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

    /** The web address that opens the app on a hotel's arrivals; All hotels (empty id) just opens the app. */
    static String openUrl(String base, String hotelId, long stamp) {
        if (hotelId == null || !HOTEL_ID.matcher(hotelId).matches()) return base;
        return base + "?w=" + stamp + "#hotel=" + hotelId + "&go=arrivals";
    }
}
