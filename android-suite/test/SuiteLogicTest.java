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
