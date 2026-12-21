package com.trivedipos.posoffice;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Checks the Store POS Back Office widget maths. Run: sh android-posoffice/test/run-widget-test.sh  (no phone needed). All names and numbers are made up. */
public class WidgetDataTest {
    static int n = 0;
    static void eq(Object want, Object got, String what) { n++; if (!String.valueOf(want).equals(String.valueOf(got))) { System.out.println("FAIL " + what + ": wanted " + want + " got " + got); System.exit(1); } }

    static WidgetData.Store store(String id, String name, boolean money, int count) {
        return money ? new WidgetData.Store(id, name, true, count, 2, 123456L, 2057L, 40000L, 83456L, 8349L, 99900L, 450000L, 1000L)
                     : new WidgetData.Store(id, name, false, count, 2, null, null, null, null, null, null, null, 1000L);
    }

    public static void main(String[] a) {
        // the check list: 4 on the small widget, 8 on the medium, known numbers only, in list order
        eq("sales,count,avg,cash", WidgetData.joinKeys(WidgetData.parseKeys(null, true)), "defaults");
        eq("sales,count", WidgetData.joinKeys(WidgetData.parseKeys("count,nonsense,sales,sales", true)), "clean and ordered");
        eq(4, WidgetData.parseKeys("sales,count,avg,cash,card,refunds,yesterday,week", true).size(), "small max 4");
        eq(8, WidgetData.parseKeys("sales,count,avg,cash,card,refunds,yesterday,week", false).size(), "medium max 8");
        List<String> k = new ArrayList<>(Arrays.asList("sales", "count", "avg", "cash"));
        eq(true, WidgetData.full(k, true), "small full at 4");
        eq(true, WidgetData.tick(k, "card", true) == k, "a fifth number is refused on the small widget");
        eq(5, WidgetData.tick(k, "card", false).size(), "but fits on the medium");
        eq("sales,count,cash,card", WidgetData.joinKeys(WidgetData.tick(WidgetData.untick(k, "avg"), "card", true)), "untick then tick keeps list order");
        eq(true, WidgetData.tick(k, "nope", false) == k, "unknown number refused");
        eq("sales,count,avg,cash,week", WidgetData.joinKeys(WidgetData.tick(k, "week", false)), "ticked number goes back in list order");

        // money text
        eq("$1,235", WidgetData.dollars(123456), "dollars");
        eq("$0", WidgetData.dollars(0), "zero");
        eq("$123.5k", WidgetData.dollars(12345678), "k");
        eq("-$83", WidgetData.dollars(-8349), "negative");
        eq(123456L, WidgetData.cents(1234.56), "cents from dollars");
        eq(2L, WidgetData.cents(0.0150000001), "rounding");
        eq(null, WidgetData.cents(null), "no money");

        // one store, owner/manager
        WidgetData.Store s = store("s1", "Sample Smoke Shop", true, 60);
        eq("$1,235", WidgetData.valueText(s, "sales"), "sales");
        eq("60", WidgetData.valueText(s, "count"), "count");
        eq("$21", WidgetData.valueText(s, "avg"), "avg");
        eq("$400", WidgetData.valueText(s, "cash"), "cash");
        eq("$835", WidgetData.valueText(s, "card"), "card");
        eq("$83", WidgetData.valueText(s, "refunds"), "refunds");
        eq("$999", WidgetData.valueText(s, "yesterday"), "yesterday");
        eq("$4,500", WidgetData.valueText(s, "week"), "week");
        eq(WidgetData.DASH, WidgetData.valueText(s, "bogus"), "unknown key");
        eq(WidgetData.DASH, WidgetData.valueText(null, "sales"), "no store yet");

        // a cashier: counts only, a dash for every money number
        WidgetData.Store c = store("s1", "Sample Smoke Shop", false, 60);
        eq("60", WidgetData.valueText(c, "count"), "cashier count");
        for (String key : new String[]{"sales", "avg", "cash", "card", "refunds", "yesterday", "week"}) eq(WidgetData.DASH, WidgetData.valueText(c, key), "cashier " + key);

        // All stores
        List<WidgetData.Store> two = Arrays.asList(store("s1", "Sample Smoke Shop", true, 60), store("s2", "Sample Corner Store", true, 40));
        List<WidgetData.Store> ch = WidgetData.choices(two);
        eq(3, ch.size(), "All stores + 2");
        eq("All stores", ch.get(0).name, "first choice");
        eq("100", WidgetData.valueText(ch.get(0), "count"), "total count");
        eq("$2,469", WidgetData.valueText(ch.get(0), "sales"), "total sales");
        eq("$25", WidgetData.valueText(ch.get(0), "avg"), "average over both");
        eq("$9,000", WidgetData.valueText(ch.get(0), "week"), "week total");
        List<WidgetData.Store> mixed = Arrays.asList(store("s1", "A", true, 60), store("s2", "B", false, 40));
        eq(WidgetData.DASH, WidgetData.valueText(WidgetData.choices(mixed).get(0), "sales"), "no money total when one store hides money");
        eq("100", WidgetData.valueText(WidgetData.choices(mixed).get(0), "count"), "but the count is still added");
        eq(1, WidgetData.choices(Arrays.asList(store("s1", "A", true, 1))).size(), "one store: nothing to choose");
        eq(0, WidgetData.choices(new ArrayList<WidgetData.Store>()).size(), "no stores");

        // switching stores by tapping the name
        eq(1, WidgetData.indexOf(ch, "s1"), "saved store found");
        eq(0, WidgetData.indexOf(ch, "gone"), "removed store: first choice");
        eq(2, WidgetData.next(1, 3), "next");
        eq(0, WidgetData.next(2, 3), "round and round");
        eq(0, WidgetData.next(0, 0), "empty");

        // text size and the freshness note
        eq(20, WidgetData.textSp("60"), "sp short"); eq(16, WidgetData.textSp("$1,235"), "sp mid"); eq(13, WidgetData.textSp("$12,345"), "sp long");
        eq("store PC 1:05 PM", WidgetData.pcNote(5L, "1:05 PM"), "pc note");
        eq("no totals from the store PC yet", WidgetData.pcNote(0, ""), "never sent");
        System.out.println("widget maths: " + n + " checks ALL PASSED");
    }
}
