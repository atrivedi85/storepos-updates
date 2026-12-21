package com.trivedipos.hoteldesk;

import java.util.ArrayList;
import java.util.List;

/** Checks the widget's small bits of maths (WidgetData.java). Use run-widget-test.sh. */
public class WidgetDataTest {
    static int pass = 0, fail = 0;
    static void check(String name, boolean ok) { if (ok) { pass++; System.out.println("ok   " + name); } else { fail++; System.out.println("FAIL " + name); } }
    static WidgetData.Hotel h(String id, String name, int arr, int dep, int sold, int sell, int left) { return new WidgetData.Hotel(id, name, arr, dep, sold, sell, left); }

    static int countMoney() { int n = 0; for (WidgetData.Metric m : WidgetData.METRICS) if (m.money) n++; return n; }
    static boolean distinctKeys() { java.util.Set<String> s = new java.util.HashSet<>(); for (WidgetData.Metric m : WidgetData.METRICS) s.add(m.key); return s.size() == WidgetData.METRICS.length; }
    static boolean routesKnown() { java.util.List<String> ok = java.util.Arrays.asList("inhouse", "arrivals", "departures", "owner", "hk", "home"); for (WidgetData.Metric m : WidgetData.METRICS) if (!ok.contains(m.route)) return false; return true; }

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

        // ---- choosing what to show (1.1.1)
        check("14 numbers to choose from, 7 of them money, keys all different", WidgetData.METRICS.length == 14 && countMoney() == 7 && distinctKeys());
        check("limits: small 4, medium 8", WidgetData.maxFor(true) == 4 && WidgetData.maxFor(false) == 8);
        check("nothing saved: the defaults (In house, Arrivals left, Rooms left to sell, Total revenue)", WidgetData.parseKeys(null, true).toString().equals("[inhouse, arrivals, left, total]") && WidgetData.parseKeys(null, false).size() == 4);
        check("saved text is cleaned: unknown and repeated numbers dropped, check-list order", WidgetData.parseKeys("total,zzz,inhouse,inhouse, left", true).toString().equals("[inhouse, left, total]"));
        check("a saved list longer than the limit is cut to the limit", WidgetData.parseKeys("inhouse,arrivals,departures,left,occ,ooo,dirty,rev,cash", true).size() == 4 && WidgetData.parseKeys("inhouse,arrivals,departures,left,occ,ooo,dirty,rev,cash", false).size() == 8);
        List<String> k = WidgetData.parseKeys("inhouse,arrivals,left", true);
        List<String> k4 = WidgetData.tick(k, "total", true);
        check("ticking a number adds it while there is room", k4.size() == 4 && k4.contains("total") && WidgetData.full(k4, true));
        check("a 5th number on the small widget is refused (same list back)", WidgetData.tick(k4, "cash", true) == k4);
        check("the medium widget takes 8 and refuses a 9th", WidgetData.tick(WidgetData.parseKeys("inhouse,arrivals,departures,left,occ,ooo,dirty,rev", false), "cash", false).size() == 8);
        check("a number that does not exist is never added; unticking frees a place", WidgetData.tick(k, "bogus", true) == k && WidgetData.untick(k4, "total").size() == 3);
        check("joined and parsed again gives the same list", WidgetData.parseKeys(WidgetData.joinKeys(k4), true).equals(k4));
        WidgetData.Money m = new WidgetData.Money(123456, 5000, 20000, 1500, 26500, 98000, 7000, 14);
        WidgetData.Hotel rich = new WidgetData.Hotel("a1", "Lakeside", 3, 24, 39, 54, 12, 39, 2, 5, m), desk = h("a1", "Lakeside", 3, 24, 39, 54, 12);
        check("count numbers", WidgetData.valueText(rich, "inhouse").equals("39") && WidgetData.valueText(rich, "arrivals").equals("3") && WidgetData.valueText(rich, "departures").equals("24") && WidgetData.valueText(rich, "left").equals("12") && WidgetData.valueText(rich, "occ").equals("72%") && WidgetData.valueText(rich, "ooo").equals("2") && WidgetData.valueText(rich, "dirty").equals("5"));
        check("money in whole dollars", WidgetData.valueText(rich, "rev").equals("$1,235") && WidgetData.valueText(rich, "cash").equals("$50") && WidgetData.valueText(rich, "card").equals("$200") && WidgetData.valueText(rich, "grocery").equals("$15") && WidgetData.valueText(rich, "total").equals("$265") && WidgetData.valueText(rich, "yrev").equals("$980") && WidgetData.valueText(rich, "yadr").equals("$70"));
        check("no money for this login: every money number is a dash, counts still show", WidgetData.valueText(desk, "total").equals("\u2014") && WidgetData.valueText(desk, "rev").equals("\u2014") && WidgetData.valueText(desk, "yadr").equals("\u2014") && WidgetData.valueText(desk, "arrivals").equals("3") && WidgetData.valueText(desk, "inhouse").equals("39"));
        check("an older saved copy (no out-of-order / dirty) shows a dash, nothing hotel-wide breaks", WidgetData.valueText(desk, "ooo").equals("\u2014") && WidgetData.valueText(desk, "dirty").equals("\u2014") && WidgetData.valueText(null, "left").equals("\u2014"));
        check("big and small money text", WidgetData.dollars(0).equals("$0") && WidgetData.dollars(12345678).equals("$123.5k") && WidgetData.dollars(-2500).equals("-$25") && WidgetData.dollars(99999900).equals("$1000.0k"));
        check("long numbers get smaller text so they fit", WidgetData.textSp("39") == 20 && WidgetData.textSp("$1,235") == 16 && WidgetData.textSp("$12,345") == 13);
        List<WidgetData.Hotel> two = new ArrayList<>(); two.add(new WidgetData.Hotel("a1", "A", 1, 2, 10, 20, 5, 10, 1, 2, new WidgetData.Money(10000, 1000, 2000, 300, 3300, 8000, 4000, 2))); two.add(new WidgetData.Hotel("b2", "B", 2, 3, 30, 40, 6, 30, 0, 4, new WidgetData.Money(20000, 500, 700, 0, 1200, 12000, 4000, 3)));
        WidgetData.Hotel all2 = WidgetData.choices(two).get(0);
        check("All hotels adds in house, out of order, dirty and the money", all2.inHouse == 40 && all2.ooo == 1 && all2.dirty == 6 && all2.money != null && all2.money.total == 4500 && all2.money.rev == 30000 && all2.money.cash == 1500);
        check("All hotels ADR is yesterday's room revenue / rooms sold, not an average of rates", all2.money.yAdr == 4000 && all2.money.yRev == 20000 && all2.money.ySold == 5);
        two.add(h("c3", "C", 0, 0, 5, 10, 5));
        WidgetData.Hotel all3 = WidgetData.choices(two).get(0);
        check("one hotel without money: All hotels has no money total (a partial total would be wrong)", all3.money == null && WidgetData.valueText(all3, "total").equals("\u2014") && all3.ooo == -1);
        check("a tapped number opens that hotel on that screen", WidgetData.openUrl(base, "a1", 5L, "inhouse").equals(base + "?w=5#go=a1/inhouse") && WidgetData.openUrl(base, "a1", 5L, "owner").equals(base + "?w=5#go=a1/owner"));
        check("All hotels uses _ in the address", WidgetData.openUrl(base, "", 5L, "departures").equals(base + "?w=5#go=_/departures") && WidgetData.openUrl(base, null, 5L, "arrivals").equals(base + "?w=5#go=_/arrivals"));
        check("a strange hotel id or screen never reaches the address", WidgetData.openUrl(base, "a1&x", 5L, "inhouse").equals(base) && WidgetData.openUrl(base, "a1", 5L, "../x").equals(base) && WidgetData.openUrl(base, "a1", 5L, null).equals(base));
        check("every number opens a screen Hotel Desk knows (inhouse, arrivals, departures, owner, hk, home); money opens the owner view", routesKnown() && WidgetData.metric("total").route.equals("owner") && WidgetData.metric("inhouse").route.equals("inhouse") && WidgetData.metric("arrivals").route.equals("arrivals") && WidgetData.metric("departures").route.equals("departures"));
        System.out.println(pass + " passed, " + fail + " failed"); if (fail > 0) System.exit(1);
    }
}
