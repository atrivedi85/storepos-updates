import com.trivedipos.suite.SuiteLogic;
import com.trivedipos.suite.SuiteLogic.Kind;
import com.trivedipos.suite.SuiteLogic.Tool;

import java.util.Arrays;
import java.util.List;

/** Plain Java tests (no Android needed): sh android-suite/test/run-logic-test.sh */
public class SuiteLogicTest {
    static int passed = 0, failed = 0;

    static void eq(Object got, Object want, String what) {
        if (want == null ? got == null : want.equals(got)) passed++;
        else { failed++; System.out.println("FAILED: " + what + " - wanted " + want + " but got " + got); }
    }

    static void goes(String url, Kind kind, Tool tool) {
        SuiteLogic.Route r = SuiteLogic.route(url);
        eq(r.kind, kind, "kind of " + url);
        eq(r.tool, tool, "app of " + url);
    }

    public static void main(String[] args) {
        // which cards are on
        List<Tool> all = SuiteLogic.enabled(true, true, true, false);
        eq(all, Arrays.asList(Tool.LEDGER, Tool.PDF, Tool.AI), "all three");
        eq(SuiteLogic.enabled(false, true, true, true), Arrays.asList(Tool.PDF, Tool.AI), "no Ledger Desk");
        eq(SuiteLogic.enabled(true, false, false, false), Arrays.asList(Tool.LEDGER), "books only");
        eq(SuiteLogic.enabled(false, false, false, true), Arrays.asList(Tool.AI), "older pictures switch still counts as TrivediAI");
        eq(SuiteLogic.enabled(false, false, false, false).size(), 0, "nothing on");
        eq(Tool.values().length, 3, "exactly three apps");
        eq(SuiteLogic.cardLine(Tool.PDF, false), "Not turned on for your account", "greyed card words");
        eq(SuiteLogic.cardLine(Tool.PDF, true), Tool.PDF.line, "card words");

        // the neutral sign-in address, and where signing in lands
        eq(SuiteLogic.SIGNIN_URL, "https://trivedipos.com/signin?next=%2Faccount", "the one Trivedi account sign-in");
        eq(SuiteLogic.SIGNIN_URL.contains("/books"), false, "not the Ledger Desk address");
        eq(SuiteLogic.openAfterSignIn(true, all), null, "after sign-in: Home");
        eq(SuiteLogic.openAfterSignIn(true, SuiteLogic.enabled(true, false, false, false)), null, "after sign-in: Home, even with only Ledger Desk");
        eq(SuiteLogic.openAfterSignIn(false, SuiteLogic.enabled(true, false, false, false)), Tool.LEDGER, "starting up signed in with one app opens it");
        eq(SuiteLogic.openAfterSignIn(false, all), null, "starting up with three apps: Home");

        // the large card on Home
        // shortcuts: only for apps the login has; no receipt scanning (nothing in Ledger Desk can be pressed for it yet)
        eq(SuiteLogic.quickActions(all).toString(), "[ASK, SCAN]", "both shortcuts");
        eq(SuiteLogic.quickActions(SuiteLogic.enabled(true, false, true, false)).toString(), "[ASK]", "no PdfStudio, no scan");
        eq(SuiteLogic.quickActions(SuiteLogic.enabled(true, true, false, false)).toString(), "[SCAN]", "no TrivediAI, no ask");
        eq(SuiteLogic.quickActions(SuiteLogic.enabled(true, false, false, false)).size(), 0, "Ledger Desk only: no shortcuts");
        eq(SuiteLogic.Quick.SCAN.script.contains("data-nav=scan"), true, "scan presses PdfStudio's own button");

        eq(SuiteLogic.initials("Sam Sample"), "SS", "two initials");
        eq(SuiteLogic.initials("  sam  "), "S", "one name");
        eq(SuiteLogic.initials("Sam Q Sample"), "SS", "first and last");
        eq(SuiteLogic.initials("sam@example.com"), "S", "an e-mail");
        eq(SuiteLogic.initials(""), "", "no name: the person picture");
        eq(SuiteLogic.initials(null), "", "no name at all");

        eq(SuiteLogic.tabLabel(Tool.LEDGER, 82, 1f), "Ledger Desk", "room for the whole name");
        eq(SuiteLogic.tabLabel(Tool.LEDGER, 72, 1.3f), "Ledger", "large text on a small phone");
        eq(SuiteLogic.tabLabel(Tool.PDF, 60, 1f), "PDF", "narrow tabs");
        eq(SuiteLogic.tabLabel(Tool.AI, 90, 2f), "TrivediAI", "tab text stops growing at 1.15");

        eq(SuiteLogic.pageTitle(SuiteLogic.BASE + "/account"), "My account", "page title");
        eq(SuiteLogic.pageTitle(SuiteLogic.BASE + "/delete-account"), "Delete account", "page title");
        eq(SuiteLogic.pageTitle(SuiteLogic.BASE + "/ai/privacy"), "Privacy", "page title");
        eq(SuiteLogic.pageTitle(null), "My account", "page title");

        eq(SuiteLogic.parseColor("#ffffff"), 0xFFFFFFFF, "white");
        eq(SuiteLogic.parseColor("#17231f"), 0xFF17231F, "a header colour");
        eq(SuiteLogic.parseColor("red"), 0, "not a colour");
        eq(SuiteLogic.parseColor(null), 0, "nothing");
        eq(SuiteLogic.isLight(0xFFFFFFFF), true, "dark clock on white");
        eq(SuiteLogic.isLight(0xFF101217), false, "light clock on dark");

        // greeting
        eq(SuiteLogic.greeting(8, "Sam Sample"), "Good morning, Sam", "morning");
        eq(SuiteLogic.greeting(13, "Sam"), "Good afternoon, Sam", "afternoon");
        eq(SuiteLogic.greeting(22, ""), "Good evening", "no name");
        eq(SuiteLogic.greeting(2, null), "Good evening", "night");
        eq(SuiteLogic.greeting(9, "sam@example.com"), "Good morning", "an e-mail address is not a name");

        // the AI computer's line
        eq(SuiteLogic.gaugeLine(false, "free", 0, 3), "Mac: Off", "off");
        eq(SuiteLogic.gaugeLine(true, "free", 0, 3), "Mac: Ready", "ready");
        eq(SuiteLogic.gaugeLine(true, "busy", 2, 3), "Mac: Busy, 2 of 3", "busy");
        eq(SuiteLogic.gaugeLine(true, "full", 3, 3), "Mac: Full, you would wait in line", "full");

        // finished jobs
        eq(SuiteLogic.jobFinished("working"), false, "working");
        eq(SuiteLogic.jobFinished("waiting"), false, "waiting");
        eq(SuiteLogic.jobFinished("review"), true, "ad plan to check");
        eq(SuiteLogic.doneText("video", "done", ""), "Your video is ready.", "video done");
        eq(SuiteLogic.doneText("image", "done", ""), "Your picture is ready.", "picture done");
        eq(SuiteLogic.doneText("doc", "failed", ""), "Your document stopped: a problem on the Mac.", "failed with no reason");
        eq(SuiteLogic.doneText("ad", "review", ""), "The plan for your ad is ready to check.", "ad plan");
        eq(SuiteLogic.doneText("ad", "cancelled", ""), null, "cancelled: nothing to say");

        // share and "open with"
        eq(SuiteLogic.shareTarget("com.trivedipos.suite.ShareToAi"), Tool.AI, "share to TrivediAI");
        eq(SuiteLogic.shareTarget("com.trivedipos.suite.OpenInPdf"), Tool.PDF, "open with PdfStudio");
        eq(SuiteLogic.shareTarget("com.trivedipos.suite.MainActivity"), null, "ordinary start");

        // one-app shortcut
        eq(SuiteLogic.shortcut(SuiteLogic.enabled(false, true, false, false)), Tool.PDF, "only PdfStudio opens straight away");
        eq(SuiteLogic.shortcut(all), null, "three apps: Home");
        eq(SuiteLogic.shortcut(SuiteLogic.enabled(true, true, false, false)), null, "two apps: Home");
        eq(SuiteLogic.shortcut(SuiteLogic.enabled(false, false, false, false)), null, "no apps: Home");

        // what stays inside
        for (Tool t : Tool.values()) goes(t.url(), Kind.TOOL, t);
        goes("https://trivedipos.com/books", Kind.TOOL, Tool.LEDGER);
        goes("https://trivedipos.com/pdfstudio/app/?x=1#y", Kind.TOOL, Tool.PDF);
        goes("https://www.trivedipos.com/ai/code", Kind.TOOL, Tool.AI);
        goes("https://trivedipos.com:443/ai/", Kind.TOOL, Tool.AI);
        goes("https://trivedipos.com/signin?next=%2Faccount", Kind.SIGN_IN, null);
        goes("https://trivedipos.com/books/login?signup=1", Kind.SIGN_IN, null);
        goes("https://trivedipos.com/account#people", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/delete-account", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/pdfstudio-privacy", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/ai/privacy", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/", Kind.HOME, null);
        goes("https://trivedipos.com/api/tai/file?job=1", Kind.INSIDE, null);
        goes("blob:https://trivedipos.com/1234", Kind.INSIDE, null);

        // what goes to the phone's browser: not part of this app, or not our site
        goes("https://trivedipos.com/hotel/", Kind.BROWSER, null);
        goes("https://trivedipos.com/pos/", Kind.BROWSER, null);
        goes("https://trivedipos.com/office/", Kind.BROWSER, null);
        goes("https://trivedipos.com/download", Kind.BROWSER, null);
        goes("https://trivedipos.com/ai/android", Kind.BROWSER, null);
        goes("https://trivedipos.com/trivedi-privacy", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/delete-account", Kind.ACCOUNT, null);
        goes("https://trivedipos.com/booksx", Kind.BROWSER, null);
        goes("https://trivedipos.com/aix/", Kind.BROWSER, null);
        goes("https://google.com/books/", Kind.BROWSER, null);
        goes("https://trivedipos.com.evil.example/books/", Kind.BROWSER, null);
        goes("https://evil-trivedipos.com/ai/", Kind.BROWSER, null);
        goes("https://trivedipos.com@evil.example/ai/", Kind.BROWSER, null);
        goes("https://evil.example\\@trivedipos.com/ai/", Kind.BROWSER, null);
        goes("https://shop.trivedipos.com/ai/", Kind.BROWSER, null);
        goes("https://trivedipos.com:8443/ai/", Kind.BROWSER, null);
        goes("https://trivedipos.com/ai/../hotel/", Kind.BROWSER, null);
        goes("https://trivedipos.com/ai/%2e%2e/hotel/", Kind.BROWSER, null);
        goes("http://trivedipos.com/ai/", Kind.BROWSER, null);
        goes("mailto:someone@example.com", Kind.BROWSER, null);
        goes("file:///sdcard/x", Kind.BLOCK, null);
        goes("intent://scan/#Intent;end", Kind.BLOCK, null);
        goes("javascript:alert(1)", Kind.BLOCK, null);
        goes("", Kind.BLOCK, null);
        goes(null, Kind.BLOCK, null);

        // download names
        eq(SuiteLogic.fileName("Profit and Loss.xlsx", null, null, null), "Profit and Loss.xlsx", "page's own name kept");
        eq(SuiteLogic.fileName("chart", null, null, "image/png"), "chart.png", "ending added from the kind");
        eq(SuiteLogic.fileName("../../etc/passwd", null, null, "text/plain"), "passwd.txt", "no folders");
        eq(SuiteLogic.fileName(".hidden.pdf", null, null, null), "hidden.pdf", "not hidden");
        eq(SuiteLogic.fileName("a:b*c?.csv", null, null, "text/csv"), "a_b_c_.csv", "odd characters");
        eq(SuiteLogic.fileName(null, "attachment; filename=\"Report May.pdf\"", "https://trivedipos.com/api/x", "application/pdf"), "Report May.pdf", "server's name");
        eq(SuiteLogic.fileName("", "attachment; filename*=UTF-8''%E0%AA%97%20a.mp4", null, "video/mp4"), "\u0A97 a.mp4", "Gujarati name");
        eq(SuiteLogic.fileName(null, null, "https://trivedipos.com/files/ad.mp4?job=9", "video/mp4"), "ad.mp4", "name from the address");
        eq(SuiteLogic.fileName(null, null, "https://trivedipos.com/api/tai/file?job=9", "video/mp4"), "Trivedi file.mp4", "no name anywhere");
        eq(SuiteLogic.fileName(null, null, "blob:https://trivedipos.com/77", "application/pdf"), "Trivedi file.pdf", "blob");
        eq(SuiteLogic.fileName("Smith v. Jones papers", null, null, "application/pdf"), "Smith v. Jones papers.pdf", "a dot in the middle is not an ending");
        String longName = SuiteLogic.fileName(new String(new char[300]).replace('\0', 'a') + ".pdf", null, null, null);
        eq(longName.length(), 100, "long names are cut");
        eq(longName.endsWith(".pdf"), true, "and keep their ending");

        System.out.println(passed + " passed, " + failed + " failed");
        if (failed > 0) System.exit(1);
    }
}
