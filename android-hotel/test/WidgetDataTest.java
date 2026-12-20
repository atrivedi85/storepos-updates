package com.trivedipos.hoteldesk;

import java.util.ArrayList;
import java.util.List;

/** Checks the widget's small bits of maths (WidgetData.java). Use run-widget-test.sh. */
public class WidgetDataTest {
    static int pass = 0, fail = 0;
    static void check(String name, boolean ok) { if (ok) { pass++; System.out.println("ok   " + name); } else { fail++; System.out.println("FAIL " + name); } }
    static WidgetData.Hotel h(String id, String name, int arr, int dep, int sold, int sell, int left) { return new WidgetData.Hotel(id, name, arr, dep, sold, sell, left); }

    public static void main(String[] a) {
        check("occupancy rounds to a whole percent", WidgetData.occPercent(40, 55) == 73 && WidgetData.occPercent(25, 54) == 46 && WidgetData.occPercent(0, 54) == 0);
        check("no sellable rooms: 0 percent, no crash", WidgetData.occPercent(3, 0) == 0);
        List<WidgetData.Hotel> one = new ArrayList<>(); one.add(h("a1", "Lakeside", 3, 24, 39, 54, 12));
        check("one hotel: just that hotel, no 'All hotels'", WidgetData.choices(one).size() == 1 && WidgetData.choices(one).get(0).id.equals("a1"));
        List<WidgetData.Hotel> three = new ArrayList<>(); three.add(h("a1", "Lakeside", 3, 24, 39, 54, 12)); three.add(h("b2", "Harbor", 5, 27, 40, 55, 10)); three.add(h("c3", "Pinecrest", 7, 19, 25, 54, 22));
        List<WidgetData.Hotel> ch = WidgetData.choices(three); WidgetData.Hotel all = ch.get(0);
        check("several hotels: All hotels first, then each", ch.size() == 4 && all.name.equals("All hotels") && all.id.isEmpty() && ch.get(1).id.equals("a1"));
        check("All hotels adds the counts", all.arrivals == 15 && all.departures == 70 && all.sold == 104 && all.sellable == 163 && all.left == 44);
        check("All hotels occupancy is sold / sellable together, not an average of percents", all.occ() == 64);
        check("saved hotel found; unknown or empty falls back to the first", WidgetData.indexOf(ch, "b2") == 2 && WidgetData.indexOf(ch, "zzz") == 0 && WidgetData.indexOf(ch, null) == 0 && WidgetData.indexOf(ch, "") == 0);
        check("tap on the name goes round and round", WidgetData.next(0, 4) == 1 && WidgetData.next(3, 4) == 0 && WidgetData.next(0, 1) == 0 && WidgetData.next(0, 0) == 0);
        String base = "https://trivedipos.com/hotel/";
        check("opens a hotel on its arrivals", WidgetData.openUrl(base, "a1", 5L).equals(base + "?w=5#hotel=a1&go=arrivals"));
        check("All hotels (no id) just opens the app", WidgetData.openUrl(base, "", 5L).equals(base) && WidgetData.openUrl(base, null, 5L).equals(base));
        check("a strange hotel id is never put in the address", WidgetData.openUrl(base, "a1&go=x#y", 5L).equals(base) && WidgetData.openUrl(base, "a b", 5L).equals(base) && WidgetData.openUrl(base, "../x", 5L).equals(base));
        System.out.println(pass + " passed, " + fail + " failed"); if (fail > 0) System.exit(1);
    }
}
