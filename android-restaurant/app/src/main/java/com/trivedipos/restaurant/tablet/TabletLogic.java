package com.trivedipos.restaurant.tablet;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The decisions of the tablet app, in plain Java (nothing from Android), so they can be tested on any PC:
 * sh android-restaurant/test/run-logic-test.sh
 */
final class TabletLogic {
    private TabletLogic() { }

    static final String PRODUCT = "Restaurant Desk";   // same name as PRODUCT_NAME in restaurant/shared/our-build.ts
    static final String SERVER = "server", KITCHEN = "kitchen", REGISTER = "register";
    static final int REGISTER_PORT = 3001, KITCHEN_PORT = 3002, SERVER_PORT = 3003;
    static final int LOST_AFTER = 2;       // health checks missed in a row, while the screen is open, before "Cannot reach" is shown
    static final int MIN_WEBVIEW = 111;    // the screens use colours older Android WebViews cannot draw

    /** A restaurant PC. A port of 0 means: that part was not found. */
    static final class Pc {
        final String name, host, version;
        final int register, server, kitchen;
        Pc(String name, String host, int register, int server, int kitchen, String version) {
            this.name = name == null || name.isEmpty() ? PRODUCT : name; this.host = host; this.register = register; this.server = server; this.kitchen = kitchen; this.version = version == null ? "" : version;
        }
        int port(String role) { return KITCHEN.equals(role) ? kitchen : SERVER.equals(role) ? server : register; }
        boolean samePlace(Pc o) { return o != null && host.equals(o.host) && server == o.server && kitchen == o.kitchen; }
    }

    // ---------------------------------------------------------------- the typed address

    static final class Address {
        final String host, error; final int port;   // port 0 = not typed
        Address(String host, int port, String error) { this.host = host; this.port = port; this.error = error; }
    }

    static final String E_EMPTY = "Type the address of the restaurant PC, for example 192.168.1.20";
    static final String E_FORM = "That does not look right. It should look like 192.168.1.20";
    static final String E_HTTPS = "Leave out https. Type only the numbers, for example 192.168.1.20";
    static final String E_PUBLIC = "That address is not on your own Wi-Fi. The PC's address usually starts with 192.168";

    static Address parseAddress(String typed) {
        String s = typed == null ? "" : typed.trim().toLowerCase(Locale.ROOT);
        if (s.isEmpty()) return bad(E_EMPTY);
        if (s.startsWith("https:")) return bad(E_HTTPS);
        if (s.startsWith("http://")) s = s.substring(7);
        int cut = s.indexOf('/'); if (cut >= 0) s = s.substring(0, cut);
        int port = 0, colon = s.indexOf(':');
        if (colon >= 0) {
            String p = s.substring(colon + 1); s = s.substring(0, colon);
            if (!p.matches("[0-9]{1,5}")) return bad(E_FORM);
            port = Integer.parseInt(p);
            if (port < 1 || port > 65535) return bad(E_FORM);
        }
        if (isLocalHost(s)) return new Address(s, port, null);
        return bad(ipv4(s) != null || s.matches("[a-z0-9-]+(\\.[a-z0-9-]+)*\\.[a-z]{2,}") ? E_PUBLIC : E_FORM);
    }

    private static Address bad(String why) { return new Address(null, 0, why); }

    /** The four numbers of an address written the normal way, or null. Odd spellings (010.1.1.1, 10.1, 0x0a.1.1.1) are refused. */
    static int[] ipv4(String s) {
        if (s == null || !s.matches("(0|[1-9][0-9]{0,2})(\\.(0|[1-9][0-9]{0,2})){3}")) return null;
        String[] p = s.split("\\."); int[] r = new int[4];
        for (int i = 0; i < 4; i++) { r[i] = Integer.parseInt(p[i]); if (r[i] > 255) return null; }
        return r;
    }

    /** True only for numbers used inside a home or shop network: 10.x, 172.16-31.x, 192.168.x, 169.254.x. */
    static boolean isLocalIp(String s) {
        int[] a = ipv4(s);
        if (a == null) return false;
        return a[0] == 10 || (a[0] == 172 && a[1] >= 16 && a[1] <= 31) || (a[0] == 192 && a[1] == 168) || (a[0] == 169 && a[1] == 254);
    }

    /** A local number, or a name ending in .local (its number is checked again before the app talks to it). */
    static boolean isLocalHost(String s) {
        return isLocalIp(s) || (s != null && s.length() <= 120 && s.matches("([a-z0-9]([a-z0-9-]*[a-z0-9])?\\.)+local"));
    }

    // ---------------------------------------------------------------- is it really Restaurant Desk? (the answer of GET /api/health)

    private static final Pattern SERVICE = Pattern.compile("\"service\"\\s*:\\s*\"" + PRODUCT + " (Local API|Kitchen|Server)\"");
    private static final Pattern VERSION = Pattern.compile("\"version\"\\s*:\\s*\"([0-9A-Za-z.+-]{1,40})\"");

    /** Which part of Restaurant Desk answered (SERVER, KITCHEN, REGISTER), or null when it is something else. */
    static String identify(String health) {
        Matcher m = SERVICE.matcher(health == null ? "" : health);
        if (!m.find()) return null;
        return m.group(1).equals("Server") ? SERVER : m.group(1).equals("Kitchen") ? KITCHEN : REGISTER;
    }

    static String version(String health) { Matcher m = VERSION.matcher(health == null ? "" : health); return m.find() ? m.group(1) : ""; }

    // ---------------------------------------------------------------- the PC's own announcement (mDNS)

    static boolean isOurAnnouncement(String serviceName) { return serviceName != null && serviceName.trim().toLowerCase(Locale.ROOT).startsWith(PRODUCT.toLowerCase(Locale.ROOT)); }

    /** What the PC announced: its port and the "kds_port" / "server_app_port" notes. Null when the address is not a local one. Nothing here is trusted until /api/health agrees. */
    static Pc fromAnnouncement(String name, String ip, int port, Map<String, String> txt) {
        if (!isLocalIp(ip)) return null;
        return new Pc(name, ip, port > 0 ? port : REGISTER_PORT, portOr(txt.get("server_app_port"), SERVER_PORT), portOr(txt.get("kds_port"), KITCHEN_PORT), txt.get("version"));
    }

    private static int portOr(String s, int or) {
        if (s == null || !s.matches("[0-9]{1,5}")) return or;
        int p = Integer.parseInt(s); return p >= 1 && p <= 65535 ? p : or;
    }

    /** Where the other two parts normally are when only one port is known (register, kitchen, server sit next to each other). */
    static Pc guessPorts(String host, int port, String partThatAnswered) {
        if (port <= 0 || partThatAnswered == null) return new Pc(PRODUCT, host, REGISTER_PORT, SERVER_PORT, KITCHEN_PORT, "");
        int reg = SERVER.equals(partThatAnswered) ? port - 2 : KITCHEN.equals(partThatAnswered) ? port - 1 : port;
        return new Pc(PRODUCT, host, reg, reg + 2, reg + 1, "");
    }

    /** One entry per address: the newest one wins, the order stays. */
    static void addFound(List<Pc> list, Pc pc) {
        for (int i = 0; i < list.size(); i++) if (list.get(i).host.equals(pc.host)) { list.set(i, pc); return; }
        list.add(pc);
    }

    /** The PC to go to without asking: only when exactly one was found that has the screen this tablet shows. With two, a person must choose. */
    static Pc chooseAlone(List<Pc> found, String role) {
        List<Pc> ok = new ArrayList<>();
        for (Pc p : found) if (p.port(role) > 0) ok.add(p);
        return ok.size() == 1 ? ok.get(0) : null;
    }

    // ---------------------------------------------------------------- when the PC cannot be reached

    /** Wait before try number n (1, 2, 3...): quick at first, then every 5 seconds for as long as it takes. */
    static long retryDelayMs(int n) { return n <= 1 ? 2000 : n <= 5 ? 3000 : 5000; }

    /** After these failed tries the app also searches the Wi-Fi, in case the router gave the PC a new address. */
    static boolean searchNow(int n) { return n == 2 || (n > 2 && n % 8 == 0); }

    /**
     * Load the screen again when the PC is back? Kitchen: always once. Server: not when the page was open and the PC is the same one,
     * because the page still holds the order being taken (it is only in the page until it is sent) and works on by itself.
     */
    static boolean reloadOnReturn(String role, boolean pageWasOpen, Pc before, Pc now) {
        if (!pageWasOpen || before == null || !before.samePlace(now) || !before.version.equals(now.version)) return true;
        return !SERVER.equals(role);
    }

    // ---------------------------------------------------------------- what may be loaded

    static String pageUrl(Pc pc, String role) { return "http://" + pc.host + ":" + pc.port(role) + (KITCHEN.equals(role) ? "/kds-standalone/" : "/server-standalone/"); }

    static final int IN_APP = 0, OUTSIDE = 1, BLOCK = 2;

    /** A link in the page: the PC's own pages stay in the app, a normal https web page may open in the browser, anything else is stopped. */
    static int linkGoes(String url, Pc pc, boolean tapped) {
        if (fromPc(url, pc)) return IN_APP;
        try { URI u = new URI(url); if (tapped && "https".equals(u.getScheme()) && u.getHost() != null) return OUTSIDE; } catch (Exception ignored) { }
        return BLOCK;
    }

    /** True when this address is on the saved PC, over plain http, on one of its three ports. */
    static boolean fromPc(String url, Pc pc) {
        if (url == null || pc == null || !isLocalHost(pc.host)) return false;
        try {
            URI u = new URI(url.length() > 4000 || url.indexOf('?') >= 0 ? url.substring(0, url.indexOf('?') >= 0 ? url.indexOf('?') : 4000) : url);
            int p = u.getPort() == -1 ? 80 : u.getPort();
            return "http".equals(u.getScheme()) && u.getRawUserInfo() == null && pc.host.equals(u.getHost()) && (p == pc.server || p == pc.kitchen || p == pc.register);
        } catch (Exception e) { return false; }
    }

    /** The Chrome number inside the web view's name, 0 when unknown. */
    static int webViewVersion(String userAgent) { Matcher m = Pattern.compile("Chrome/([0-9]{1,4})\\.").matcher(userAgent == null ? "" : userAgent); return m.find() ? Integer.parseInt(m.group(1)) : 0; }
}
