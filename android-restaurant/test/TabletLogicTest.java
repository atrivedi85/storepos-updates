package com.trivedipos.restaurant.tablet;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Checks the tablet app's decisions. Run: sh android-restaurant/test/run-logic-test.sh  (no tablet needed). */
public class TabletLogicTest {
    static int n = 0;
    static void eq(Object want, Object got, String what) { n++; if (!String.valueOf(want).equals(String.valueOf(got))) { System.out.println("FAIL " + what + ": wanted " + want + " got " + got); System.exit(1); } }
    static String addr(String typed) { TabletLogic.Address a = TabletLogic.parseAddress(typed); return a.error != null ? a.error : a.host + ":" + a.port; }

    public static void main(String[] x) {
        // typed address
        eq("192.168.1.20:0", addr("192.168.1.20"), "plain");
        eq("192.168.1.20:0", addr("  http://192.168.1.20/  "), "with http");
        eq("192.168.1.20:3003", addr("HTTP://192.168.1.20:3003/server-standalone/"), "with port and page");
        eq("10.0.2.2:0", addr("10.0.2.2"), "emulator");
        eq("172.16.0.1:0", addr("172.16.0.1"), "172.16");
        eq("172.31.255.1:0", addr("172.31.255.1"), "172.31");
        eq("169.254.10.9:0", addr("169.254.10.9"), "169.254");
        eq("flo.local:0", addr("Flo.local"), ".local");
        for (String s : new String[]{"8.8.8.8", "172.15.0.1", "172.32.0.1", "192.169.1.1", "11.0.0.1", "127.0.0.1", "0.0.0.0", "trivedipos.com", "http://trivedipos.com", "192.168.1.20.evil.com", "flo.local.evil.com", "10.0.0.1.nip.io"}) eq(TabletLogic.E_PUBLIC, addr(s), "public refused: " + s);
        for (String s : new String[]{"192.168.1", "192.168.1.256", "192.168.01.20", "192.168.1.20:0", "192.168.1.20:99999", "192.168.1.20:abc", "user@192.168.1.20", "192.168.1.20@evil.com", "0x0a.1.1.1", "3232235796", "[::1]", "a b", ".local", "local", "192.168.1.20\\evil.com", "192.168.1.20?x", "192.168.1.20#x", "ftp://192.168.1.20", "javascript:alert(1)"}) eq(TabletLogic.E_FORM, addr(s), "odd refused: " + s);
        eq(TabletLogic.E_HTTPS, addr("https://192.168.1.20"), "https");
        eq(TabletLogic.E_EMPTY, addr("  "), "empty"); eq(TabletLogic.E_EMPTY, addr(null), "null");

        // is it Restaurant Desk
        eq("server", TabletLogic.identify("{\"status\":\"ok\",\"service\":\"Restaurant Desk Server\",\"version\":\"3.19.5\"}"), "server");
        eq("kitchen", TabletLogic.identify("{\"service\": \"Restaurant Desk Kitchen\"}"), "kitchen");
        eq("register", TabletLogic.identify("{\"service\":\"Restaurant Desk Local API\"}"), "register");
        for (String s : new String[]{null, "", "<html>Restaurant Desk Server</html>", "{\"service\":\"Printer\"}", "{\"service\":\"Restaurant Desk Serverx\"}", "{\"service\":\"FloCafe Server\"}"}) eq(null, TabletLogic.identify(s), "not ours: " + s);
        eq("3.19.5", TabletLogic.version("{\"version\":\"3.19.5\"}"), "version"); eq("", TabletLogic.version("{}"), "no version");

        // announcement
        Map<String, String> t = new HashMap<>();
        TabletLogic.Pc p = TabletLogic.fromAnnouncement("Restaurant Desk", "192.168.1.20", 3001, t);
        eq("3001 3003 3002", p.register + " " + p.server + " " + p.kitchen, "normal ports");
        t.put("kds_port", "4002"); t.put("server_app_port", "4003"); t.put("version", "3.20.0");
        p = TabletLogic.fromAnnouncement("Restaurant Desk", "192.168.1.20", 4001, t);
        eq("4001 4003 4002 3.20.0", p.register + " " + p.server + " " + p.kitchen + " " + p.version, "announced ports");
        t.put("kds_port", "99999"); t.put("server_app_port", "x");
        p = TabletLogic.fromAnnouncement("Restaurant Desk", "192.168.1.20", 0, t);
        eq("3001 3003 3002", p.register + " " + p.server + " " + p.kitchen, "nonsense ports ignored");
        eq(null, TabletLogic.fromAnnouncement("Restaurant Desk", "8.8.8.8", 3001, t), "public address ignored");
        eq(null, TabletLogic.fromAnnouncement("Restaurant Desk", "fe80::1", 3001, t), "IPv6 ignored");
        eq(true, TabletLogic.isOurAnnouncement("Restaurant Desk"), "name"); eq(true, TabletLogic.isOurAnnouncement("Restaurant Desk (2)"), "second name"); eq(false, TabletLogic.isOurAnnouncement("HP LaserJet"), "printer"); eq(false, TabletLogic.isOurAnnouncement(null), "no name");

        // ports next to the typed one
        p = TabletLogic.guessPorts("10.0.0.5", 5003, "server"); eq("5001 5003 5002", p.register + " " + p.server + " " + p.kitchen, "from server");
        p = TabletLogic.guessPorts("10.0.0.5", 5002, "kitchen"); eq("5001 5003 5002", p.register + " " + p.server + " " + p.kitchen, "from kitchen");
        p = TabletLogic.guessPorts("10.0.0.5", 0, null); eq("3001 3003 3002", p.register + " " + p.server + " " + p.kitchen, "nothing typed");

        // choosing
        TabletLogic.Pc a = new TabletLogic.Pc("A", "192.168.1.20", 3001, 3003, 3002, "1"), b = new TabletLogic.Pc("B", "192.168.1.21", 3001, 3003, 0, "1");
        List<TabletLogic.Pc> l = new ArrayList<>();
        eq(null, TabletLogic.chooseAlone(l, "server"), "none");
        TabletLogic.addFound(l, a); TabletLogic.addFound(l, a); eq(1, l.size(), "same PC once"); eq("A", TabletLogic.chooseAlone(l, "server").name, "one");
        TabletLogic.addFound(l, b); eq(null, TabletLogic.chooseAlone(l, "server"), "two: ask"); eq("A", TabletLogic.chooseAlone(l, "kitchen").name, "only one has a kitchen screen");

        // retry
        eq("2000 3000 5000", TabletLogic.retryDelayMs(1) + " " + TabletLogic.retryDelayMs(3) + " " + TabletLogic.retryDelayMs(100), "delays");
        StringBuilder s = new StringBuilder(); for (int i = 1; i <= 24; i++) if (TabletLogic.searchNow(i)) s.append(i).append(' ');
        eq("2 8 16 24 ", s, "search tries");
        TabletLogic.Pc a2 = new TabletLogic.Pc("A", "192.168.1.33", 3001, 3003, 3002, "1"), newer = new TabletLogic.Pc("A", "192.168.1.20", 3001, 3003, 3002, "2");
        eq(false, TabletLogic.reloadOnReturn("server", true, a, a), "server keeps the open order");
        eq(true, TabletLogic.reloadOnReturn("kitchen", true, a, a), "kitchen reloads");
        eq(true, TabletLogic.reloadOnReturn("server", false, a, a), "page never opened");
        eq(true, TabletLogic.reloadOnReturn("server", true, a, a2), "new address"); eq(true, TabletLogic.reloadOnReturn("server", true, a, newer), "PC was updated");

        // what may load
        eq("http://192.168.1.20:3003/server-standalone/", TabletLogic.pageUrl(a, "server"), "server page"); eq("http://192.168.1.20:3002/kds-standalone/", TabletLogic.pageUrl(a, "kitchen"), "kitchen page");
        eq(true, TabletLogic.fromPc("http://192.168.1.20:3003/api/x?q=a|b", a), "own"); eq(true, TabletLogic.fromPc("http://192.168.1.20:3002/", a), "own kitchen");
        for (String u : new String[]{"http://192.168.1.21:3003/", "http://192.168.1.20:8080/", "http://192.168.1.20/", "https://192.168.1.20:3003/", "http://trivedipos.com:3003/", "http://192.168.1.20:3003@evil.com/", "http://x@192.168.1.20:3003/", "file:///sdcard/x", "javascript:1", null}) eq(false, TabletLogic.fromPc(u, a), "not own: " + u);
        eq(TabletLogic.IN_APP, TabletLogic.linkGoes("http://192.168.1.20:3003/a", a, false), "in app");
        eq(TabletLogic.OUTSIDE, TabletLogic.linkGoes("https://trivedipos.com/", a, true), "https outside");
        eq(TabletLogic.BLOCK, TabletLogic.linkGoes("https://trivedipos.com/", a, false), "not tapped"); eq(TabletLogic.BLOCK, TabletLogic.linkGoes("http://trivedipos.com/", a, true), "plain http"); eq(TabletLogic.BLOCK, TabletLogic.linkGoes("intent://x", a, true), "other apps");
        eq(113, TabletLogic.webViewVersion("Mozilla/5.0 Chrome/113.0.5672.136 Safari"), "web view"); eq(0, TabletLogic.webViewVersion("x"), "unknown");
        System.out.println("TabletLogic: " + n + " checks passed");
    }
}
