package com.trivedipos.carbrowser;

import java.net.URLEncoder;

/** What was typed in the address box: a web address or something to search for. Plain Java, tested by test/LinksTest.java. */
final class Links {
    static final String[][] ENGINES = {
        {"Google", "https://www.google.com/search?q="}, {"Bing", "https://www.bing.com/search?q="}, {"DuckDuckGo", "https://duckduckgo.com/?q="}};

    static boolean isWeb(String u) { String l = u == null ? "" : u.toLowerCase(java.util.Locale.ROOT); return l.startsWith("https://") || l.startsWith("http://"); }

    static String fromTyped(String typed, String engine) {
        String t = typed == null ? "" : typed.trim();
        if (t.isEmpty()) return "";
        if (isWeb(t)) return t;
        if (!t.contains(" ") && t.matches("(?i)([a-z0-9-]+\\.)+[a-z]{2,}(:\\d+)?([/?#].*)?")) return "https://" + t;
        if (t.matches("\\d{1,3}(\\.\\d{1,3}){3}(:\\d+)?(/.*)?")) return "http://" + t;
        try { return engine + URLEncoder.encode(t, "UTF-8"); } catch (Exception e) { return engine; }
    }

    /** Same browser, but asks for the computer version of a site (the phone version often only says "get our app"). */
    static String desktopAgent(String agent) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/(\\d+)").matcher(agent == null ? "" : agent);
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + (m.find() ? m.group(1) : "140") + ".0.0.0 Safari/537.36";
    }
    private Links() {}
}
