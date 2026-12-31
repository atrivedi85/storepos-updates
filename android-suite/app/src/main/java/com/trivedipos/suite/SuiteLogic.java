package com.trivedipos.suite;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** The rules of the app, in plain Java with nothing from Android, so they can be tested on any computer (test/SuiteLogicTest.java). */
public final class SuiteLogic {
    private SuiteLogic() { }

    public static final String HOST = "trivedipos.com";
    public static final String BASE = "https://" + HOST;

    /** The three apps inside "Trivedi". Nothing else belongs here. */
    public enum Tool {
        LEDGER("Ledger Desk", "/books/", "Bookkeeping and accounts for your business"),
        PDF("PdfStudio", "/pdfstudio/app/", "Edit, scan and sign PDF files"),
        AI("TrivediAI", "/ai/", "Your own AI assistant: ask, write and make things");

        public final String title, path, line;
        Tool(String title, String path, String line) { this.title = title; this.path = path; this.line = line; }
        public String url() { return BASE + path; }
    }

    /** The app with this name (as kept while Android has the app closed), or null. */
    public static Tool tool(String name) {
        for (Tool t : Tool.values()) if (t.name().equals(name)) return t;
        return null;
    }

    /** Which apps the login has, from the "apps" switches of /api/my-access (books, pdf, ai; aimedia is an older TrivediAI switch). */
    public static List<Tool> enabled(boolean books, boolean pdf, boolean ai, boolean aimedia) {
        List<Tool> out = new ArrayList<>();
        if (books) out.add(Tool.LEDGER);
        if (pdf) out.add(Tool.PDF);
        if (ai || aimedia) out.add(Tool.AI);
        return out;
    }

    /** The website's one Trivedi account sign-in (not an app's own address); after it, the website goes to My account and the app takes over. */
    public static final String SIGNIN_URL = BASE + "/signin?next=%2Faccount";

    /**
     * Where to go once the website says who is signed in. Just signed in on the sign-in screen: always Home (null).
     * Starting up already signed in: the one app of a one-app login, else Home.
     */
    public static Tool openAfterSignIn(boolean fromSignInScreen, List<Tool> enabled) { return fromSignInScreen ? null : shortcut(enabled); }

    /** With exactly one app, open it straight away (Home stays one tap away). Otherwise null: show Home. */
    public static Tool shortcut(List<Tool> enabled) { return enabled.size() == 1 ? enabled.get(0) : null; }

    /** The line under an app's name on its Home card. */
    public static String cardLine(Tool t, boolean on) { return on ? t.line : "Not turned on for your account"; }

    // ------------------------------------------------------------------ Home

    /**
     * The shortcuts under the apps on Home. Each one presses something that exists in that app's page today (the script answers true once
     * it did). A shortcut with nothing to press is not listed here: Ledger Desk has no address or button that opens receipt scanning.
     */
    public enum Quick {
        ASK(Tool.AI, "Ask TrivediAI",
                "(function(){var a=window.trivediAI;if(a&&a.newChat){a.newChat();a.focusComposer();return true}"
                        + "var n=document.getElementById('new'),q=document.getElementById('q');if(!n||!q)return false;n.click();q.focus();return true})()"),
        SCAN(Tool.PDF, "Scan to PDF",
                // the redesigned PdfStudio's big Scan button, else today's Scan tab
                "(function(){var b=document.querySelector('.mh-actions [data-id=scan]')||document.querySelector('.mh-nav [data-nav=scan]');if(!b)return false;b.click();return true})()"),
        /** Only the redesigned Ledger Desk has this (see quickActions): its own "scan" screen. */
        RECEIPT(Tool.LEDGER, "Scan a receipt",
                "(function(){var D=window.ledgerDesk;if(D&&D.ready&&D.scan){D.scan();return true}var L=window.ledgerDeskApp;if(!L||!L.views||!L.views.scan)return false;L.go('scan');return true})()");

        public final Tool tool;
        public final String title, script;
        Quick(Tool tool, String title, String script) { this.tool = tool; this.title = title; this.script = script; }
    }

    /** Only the shortcuts whose app this login has. */
    public static List<Quick> quickActions(List<Tool> enabled) { return quickActions(enabled, false); }

    /** ledgerScans = the website's Ledger Desk has its receipt scanning (the app asks the website; see SCAN_CHECK). */
    public static List<Quick> quickActions(List<Tool> enabled, boolean ledgerScans) {
        List<Quick> out = new ArrayList<>();
        for (Quick q : Quick.values()) if (enabled.contains(q.tool) && (q != Quick.RECEIPT || ledgerScans)) out.add(q);
        return out;
    }

    /** The file that is only there once Ledger Desk can scan a receipt. */
    public static final String SCAN_CHECK = BASE + "/books/scan.js";

    public static boolean scanCheckSays(int status, String contentType) {
        return status == 200 && contentType != null && contentType.toLowerCase(Locale.ROOT).contains("javascript");
    }

    // ------------------------------------------------------------------ inside the app: telling the pages, and the app switcher

    /** Every page of ours the app opens says so in its address (?inapp=1), keeping whatever the address already had. */
    public static String inApp(String url) {
        Route r = route(url);
        if (r.kind == Kind.BLOCK || r.kind == Kind.BROWSER || url == null || !url.startsWith("https://")) return url;
        int hash = url.indexOf('#');
        String head = hash < 0 ? url : url.substring(0, hash), tail = hash < 0 ? "" : url.substring(hash);
        int q = head.indexOf('?');
        if (q >= 0) for (String part : head.substring(q + 1).split("&")) if (part.equals("inapp=1")) return url;
        String join = q < 0 ? "?" : head.endsWith("?") || head.endsWith("&") ? "" : "&";
        return head + join + "inapp=1" + tail;
    }

    /** The web view's name with the app's added (PdfStudio also gets the name that switches its phone layout on). */
    public static String userAgent(String base, String version, boolean pdf) {
        return base + " TrivediApp/" + version + (pdf ? " PdfStudioAndroid/" + version : "");
    }

    /** window.trivediApp, set before the page's own scripts run. The version is our own build's (digits and dots). */
    public static String appFlag(String version) {
        return "window.trivediApp={platform:'android',version:'" + (version == null ? "" : version.replaceAll("[^0-9A-Za-z.\\-]", "")) + "'};";
    }

    /** The height of the slim "Apps" row, in dp (which is also the page's CSS pixel). */
    public static final int APPS_ROW = 40;

    /**
     * On a phone the pages have their own bottom bar (or message box), so the app shows only a slim "Apps" row, never a second tab bar.
     * Wider than 760 none of the pages has a bottom bar, and the app keeps its tabs.
     */
    public static boolean compactSwitcher(int widthDp) { return widthDp <= 760; }

    /**
     * Whether the slim row lies over the bottom of the page, which then keeps that much room free itself. Only for a page that says it
     * knows the app (ownLayout), on a phone; otherwise the row sits under the page.
     */
    public static boolean rowOverPage(boolean ownLayout, int widthDp) { return ownLayout && widthDp <= 600; }

    /** What the pages are told in --app-bottom-inset and --host-bottom-inset: how much of their bottom the app covers. */
    public static int bottomInset(boolean switcherShown, boolean ownLayout, int widthDp) {
        return switcherShown && compactSwitcher(widthDp) && rowOverPage(ownLayout, widthDp) ? APPS_ROW : 0;
    }

    /**
     * TrivediAI's page shows its own tabs on a phone, with an "Apps" button at the end that opens the app's list (it says so through
     * window.trivediApp.pageTabs). Then the app's slim row is not shown: never two bottom bars. Only TrivediAI, only on a phone-size
     * window, and not while the app's own "offline / try again" screen covers the page. Everything else keeps the row.
     */
    public static boolean pageHasApps(Tool open, boolean pageTabs, boolean errorShown, int widthDp) {
        return open == Tool.AI && pageTabs && !errorShown && compactSwitcher(widthDp);
    }

    /** Whether the slim "Apps" row shows. switcher: inside an app, no preview window, no keyboard, and the login has an app. */
    public static boolean appsRowShown(boolean switcher, int widthDp, boolean pageHasApps) {
        return switcher && compactSwitcher(widthDp) && !pageHasApps;
    }

    /** How far the "saved to Downloads" bar sits from the bottom, in dp: above the app's row, or above the page's own tabs. */
    public static int savedBarLift(boolean appsRow, boolean pageHasApps) { return (appsRow ? APPS_ROW : pageHasApps ? PAGE_TABS : 0) + 12; }

    /** The height of TrivediAI's own tab bar on the website (look.css: 4 + 44 + 6), in dp. */
    public static final int PAGE_TABS = 54;

    /** The script that sets both variables on the page. */
    public static String insetScript(int px) {
        return "(function(){var s=document.documentElement&&document.documentElement.style;if(!s)return;"
                + "s.setProperty('--app-bottom-inset','" + px + "px');s.setProperty('--host-bottom-inset','" + px + "px')})()";
    }

    /** The lines of the "Apps" list: Home, the apps this login has (the open one marked), then More. */
    public static List<String> switcherItems(List<Tool> enabled, Tool open) {
        List<String> out = new ArrayList<>();
        out.add("Home");
        for (Tool t : enabled) out.add(t == open ? t.title + " (open now)" : t.title);
        out.add("Account and settings");
        return out;
    }

    /** What TalkBack says for the "Apps" row. */
    public static String switcherSays(List<Tool> enabled, Tool open) {
        StringBuilder sb = new StringBuilder("Apps. Switch to Home");
        for (Tool t : enabled) if (t != open) sb.append(", ").append(t.title);
        if (open != null) sb.append(". ").append(open.title).append(" is open");
        return sb.toString();
    }

    // ------------------------------------------------------------------ Back

    public enum Back { CLOSE_PREVIEW, PREVIEW_BACK, ASK_PAGE, PAGE_BACK, HOME, LEAVE_PAGE, LEAVE_APP }

    /**
     * What Back does, in this order: a preview window first; in an app the page's own hook (ask it), then the page's history, then Home.
     * pageAsked = the hook has answered "nothing to close".
     */
    public static Back back(boolean preview, boolean previewCanGoBack, boolean inTool, boolean onPage, boolean onSignIn, boolean pageAsked, boolean canGoBack) {
        if (preview) return previewCanGoBack ? Back.PREVIEW_BACK : Back.CLOSE_PREVIEW;
        if (inTool) return !pageAsked ? Back.ASK_PAGE : canGoBack ? Back.PAGE_BACK : Back.HOME;
        if (onPage) return canGoBack ? Back.PAGE_BACK : Back.LEAVE_PAGE;
        if (onSignIn && canGoBack) return Back.PAGE_BACK;
        return Back.LEAVE_APP;
    }

    /** The one or two letters in the round account button ("Sam Sample" = "SS"; nothing usable = ""). */
    public static String initials(String name) {
        String n = name == null ? "" : name.trim();
        if (n.isEmpty() || n.indexOf('@') >= 0) return n.isEmpty() ? "" : n.substring(0, 1).toUpperCase(Locale.ROOT);
        String[] w = n.split("\\s+");
        String out = w[0].substring(0, w[0].offsetByCodePoints(0, 1));
        if (w.length > 1) out += w[w.length - 1].substring(0, w[w.length - 1].offsetByCodePoints(0, 1));
        return out.toUpperCase(Locale.ROOT);
    }

    /** The name under a tab: the short one when the tabs are narrow or the phone's text is large, so it is never cut off. */
    public static String tabLabel(Tool t, int tabDp, float fontScale) {
        if (tabDp / Math.max(1f, Math.min(fontScale, 1.15f)) >= 72) return t.title;
        return t == Tool.LEDGER ? "Ledger" : t == Tool.PDF ? "PDF" : "AI";
    }

    /** The title of the slim bar over an account or privacy page. */
    public static String pageTitle(String url) {
        String u = url == null ? "" : url;
        if (u.contains("/delete-account")) return "Delete account";
        if (u.contains("privacy")) return "Privacy";
        return "My account";
    }

    /** Whether a colour (0xAARRGGBB) is light, so the clock and battery over it must be dark. */
    public static boolean isLight(int color) {
        return 0.299 * ((color >> 16) & 255) + 0.587 * ((color >> 8) & 255) + 0.114 * (color & 255) > 150;
    }

    /** "#1b2030" from the page helper to a colour; 0 = not a colour. */
    public static int parseColor(String s) {
        if (s == null || !s.matches("#[0-9a-fA-F]{6}")) return 0;
        return 0xFF000000 | Integer.parseInt(s.substring(1), 16);
    }

    /** "Good morning, Sam" (hour 0-23, the person's full name; no name = no comma). */
    public static String greeting(int hour, String name) {
        String hi = hour >= 4 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
        String first = name == null ? "" : name.trim().split("\\s+")[0];
        if (first.length() > 24 || first.indexOf('@') >= 0) first = "";
        return first.isEmpty() ? hi : hi + ", " + first;
    }

    /** The line about the AI computer, from /api/tai/load (the same words as the chip inside TrivediAI). */
    public static String gaugeLine(boolean online, String state, int busy, int max) {
        if (!online) return "Mac: Off";
        if ("full".equals(state)) return "Mac: Full, you would wait in line";
        if ("busy".equals(state)) return "Mac: Busy, " + Math.max(0, busy) + " of " + Math.max(1, max);
        return "Mac: Ready";
    }

    // ------------------------------------------------------------------ finished jobs and shared files

    public static boolean jobFinished(String state) {
        return "done".equals(state) || "failed".equals(state) || "review".equals(state) || "cancelled".equals(state);
    }

    /** The words of the notification, the same as the TrivediAI app's; null = say nothing (cancelled by the person). */
    public static String doneText(String mode, String state, String error) {
        String what = "video".equals(mode) ? "Your video" : "ad".equals(mode) ? "Your ad" : "doc".equals(mode) ? "Your document" : "Your picture";
        if ("done".equals(state)) return what + " is ready.";
        if ("review".equals(state)) return "The plan for your ad is ready to check.";
        if ("failed".equals(state)) return what + " stopped: " + (blank(error) ? "a problem on the Mac." : error);
        return null;
    }

    /** Which app a share or "open with" is for, from the entry of the manifest it came through (null = an ordinary start). */
    public static Tool shareTarget(String component) {
        if (component == null) return null;
        if (component.endsWith(".ShareToAi")) return Tool.AI;
        if (component.endsWith(".OpenInPdf")) return Tool.PDF;
        return null;
    }

    // ------------------------------------------------------------------ where a link goes

    public enum Kind {
        TOOL,       // a page of one of the three apps (see Route.tool)
        SIGN_IN,    // the sign-in / sign-up page
        HOME,       // the website's front page
        ACCOUNT,    // My account, delete account, privacy pages: shown inside, on their own screen
        INSIDE,     // files and data of the three apps (/api/..., blob:, data:, about:): load where it is
        BROWSER,    // anything else on the web, e-mail and phone links: the phone's own apps
        BLOCK       // schemes we never follow (file:, intent:, javascript: ...)
    }

    public static final class Route {
        public final Kind kind; public final Tool tool;
        Route(Kind kind, Tool tool) { this.kind = kind; this.tool = tool; }
    }

    public static boolean isOurHost(String h) {
        if (h == null) return false;
        String x = h.toLowerCase(Locale.ROOT);
        return x.equals(HOST) || x.equals("www." + HOST);
    }

    private static Route r(Kind k) { return new Route(k, null); }

    public static Route route(String url) {
        if (url == null || url.isEmpty()) return r(Kind.BLOCK);
        int colon = url.indexOf(':');
        if (colon <= 0) return r(Kind.BLOCK);
        String scheme = url.substring(0, colon).toLowerCase(Locale.ROOT);
        if (scheme.equals("blob") || scheme.equals("data") || scheme.equals("about")) return r(Kind.INSIDE);
        if (scheme.equals("mailto") || scheme.equals("tel") || scheme.equals("sms") || scheme.equals("geo") || scheme.equals("http")) return r(Kind.BROWSER);
        if (!scheme.equals("https")) return r(Kind.BLOCK);
        if (!url.startsWith("//", colon + 1)) return r(Kind.BLOCK);
        int start = colon + 3, end = start;
        while (end < url.length() && "/?#\\".indexOf(url.charAt(end)) < 0) end++;
        String host = url.substring(start, end);
        if (host.endsWith(":443")) host = host.substring(0, host.length() - 4);
        if (!isOurHost(host)) return r(Kind.BROWSER);           // another site, or a look-alike (user@host, other ports)
        int stop = end;
        while (stop < url.length() && url.charAt(stop) != '?' && url.charAt(stop) != '#') stop++;
        String p = url.substring(end, stop);
        String low = p.toLowerCase(Locale.ROOT);
        if (low.contains("\\") || low.contains("%2e") || low.contains("%2f") || low.contains("%5c") || (low + "/").contains("/../") || (low + "/").contains("/./")) return r(Kind.BROWSER);
        if (p.length() > 1 && p.endsWith("/")) p = p.substring(0, p.length() - 1);
        if (p.isEmpty() || p.equals("/")) return r(Kind.HOME);
        if (p.equals("/signin") || p.equals("/signup") || p.equals("/books/login") || p.equals("/books/invite")) return r(Kind.SIGN_IN);
        if (p.equals("/account") || p.equals("/delete-account") || p.equals("/trivedi-privacy") || p.equals("/pdfstudio-privacy") || p.equals("/ai/privacy") || p.equals("/ai-privacy")) return r(Kind.ACCOUNT);
        if (p.equals("/ai/android")) return r(Kind.BROWSER);    // an app download
        if (under(p, "/books")) return new Route(Kind.TOOL, Tool.LEDGER);
        if (under(p, "/pdfstudio")) return new Route(Kind.TOOL, Tool.PDF);
        if (under(p, "/ai")) return new Route(Kind.TOOL, Tool.AI);
        if (under(p, "/api")) return r(Kind.INSIDE);
        return r(Kind.BROWSER);                                 // Hotel Desk, Store POS, the download page and the rest are not part of this app
    }

    private static boolean under(String p, String root) { return p.equals(root) || p.startsWith(root + "/"); }

    // ------------------------------------------------------------------ names for downloaded files

    public static String extensionFor(String mime) {
        String m = mime == null ? "" : mime.toLowerCase(Locale.ROOT);
        int semi = m.indexOf(';');
        if (semi >= 0) m = m.substring(0, semi);
        switch (m.trim()) {
            case "application/pdf": return ".pdf";
            case "text/csv": return ".csv";
            case "text/plain": return ".txt";
            case "text/html": return ".html";
            case "image/png": return ".png";
            case "image/jpeg": return ".jpg";
            case "image/webp": return ".webp";
            case "image/gif": return ".gif";
            case "image/svg+xml": return ".svg";
            case "video/mp4": return ".mp4";
            case "video/webm": return ".webm";
            case "audio/mpeg": return ".mp3";
            case "audio/wav": return ".wav";
            case "application/zip": return ".zip";
            case "application/json": return ".json";
            case "application/msword": return ".doc";
            case "application/vnd.ms-excel": return ".xls";
            case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": return ".xlsx";
            case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": return ".docx";
            case "application/vnd.openxmlformats-officedocument.presentationml.presentation": return ".pptx";
            default: return "";
        }
    }

    /** The name from a Content-Disposition header, or null. */
    static String dispositionName(String cd) {
        if (cd == null) return null;
        String plain = null;
        for (String part : cd.split(";")) {
            String x = part.trim(), l = x.toLowerCase(Locale.ROOT);
            if (l.startsWith("filename*=")) {
                String v = x.substring(10);
                int q = v.indexOf("''");
                if (q >= 0) v = v.substring(q + 2);
                try { return java.net.URLDecoder.decode(v.replace("+", "%2B"), "UTF-8"); } catch (Exception ignored) { }
            } else if (l.startsWith("filename=")) plain = x.substring(9).replace("\"", "");
        }
        return plain;
    }

    /**
     * A safe file name: the name the page gave, else the server's, else the last part of the address, else "Trivedi file";
     * no folders or odd characters, not hidden, not too long, and with the right ending for its kind.
     */
    public static String fileName(String suggested, String disposition, String url, String mime) {
        String n = suggested;
        if (blank(n)) n = dispositionName(disposition);
        if (blank(n) && url != null && url.startsWith("https://")) {
            String u = url.split("[?#]", 2)[0];
            n = u.substring(u.lastIndexOf('/') + 1);
            if (n.indexOf('.') < 0) n = "";                      // "/api/tai/file" is not a name
        }
        if (blank(n)) n = "Trivedi file";
        n = n.substring(Math.max(n.lastIndexOf('/'), n.lastIndexOf('\\')) + 1);
        n = n.replaceAll("[\\x00-\\x1f\\x7f:*?\"<>|]", "_").trim();
        while (n.startsWith(".")) n = n.substring(1);
        if (n.isEmpty()) n = "Trivedi file";
        String ext = extensionFor(mime);
        int dot = n.lastIndexOf('.');
        // up to 10 letters after the dot: Ledger Desk's ".ldbackup" is one
        boolean has = dot > 0 && n.length() - dot <= 11 && n.length() - dot >= 2 && n.substring(dot + 1).matches("[A-Za-z0-9]+");
        if (!has && !ext.isEmpty()) { n = n + ext; dot = n.lastIndexOf('.'); has = true; }
        if (n.length() > 100) {
            String e = has ? n.substring(dot) : "";
            n = n.substring(0, 100 - e.length()).trim() + e;
        }
        return n;
    }

    private static boolean blank(String s) { return s == null || s.trim().isEmpty(); }
}
