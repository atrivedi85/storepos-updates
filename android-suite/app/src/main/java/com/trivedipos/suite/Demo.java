package com.trivedipos.suite;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.stream.Collectors;

/**
 * Screens with made-up data for the pictures and the self-test on a test phone. Only debug builds can start this
 * (adb ... --ez demo true --es screen home|grey|ledger|pdf|ai|aitabs|aitabs-apps|switch|quickask|quickscan|selftest|pdftest); the pages are in
 * src/debug/assets/demo. The three app pictures use the website's real stylesheets, copied in when the test build is made.
 */
final class Demo {
    private Demo() { }

    /** "next..." screens: still copies of the redesigned web pages (not live yet), with made-up data. */
    private static boolean next;

    static void start(MainActivity a, String screen) {
        String s = screen == null ? "home" : screen;
        boolean grey = s.equals("grey");
        a.demoSetUp("Sam Sample", SuiteLogic.enabled(true, !grey, true, false));
        next = s.startsWith("next");
        a.demoLast(s.equals("homeai") ? SuiteLogic.Tool.AI : SuiteLogic.Tool.LEDGER);
        switch (s) {
            case "next-ledger": case "next-apps": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, "next-ledger")); if (s.equals("next-apps")) a.demoApps(); break;
            case "next-ai": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); break;
            case "next-pdf": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); break;
            // TrivediAI's own tabs with "Apps" at the end (the website since Dec 30 2026): the app shows no row of its own
            case "aitabs": case "aitabs-apps": a.demoPage(SuiteLogic.Tool.AI, read(a, "aitabs")); if (s.equals("aitabs-apps")) a.demoPageApps(); break;
            case "ledger": case "selftest": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, s)); break;
            case "pdf": case "pdftest": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); break;
            case "ai": case "aitest": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); break;
            case "sharetest": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); a.demoShare(SuiteLogic.Tool.AI, "please check this", "suite shared.csv", "text/csv"); break;
            case "pdfshare": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); a.demoShare(SuiteLogic.Tool.PDF, "", "suite shared.pdf", "application/pdf"); break;
            case "offline": a.demoOffline(); break;
            case "signin": a.demoSignIn(); break;
            case "menu": a.showHome(); a.demoMenu(); break;
            case "saved": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, "ledger")); a.demoSaved(); break;
            case "switch": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, "ledger")); a.demoSwitch(SuiteLogic.Tool.AI); break;
            case "quickask": a.showHome(); a.demoQuick(SuiteLogic.Quick.ASK); break;
            case "quickscan": a.showHome(); a.demoQuick(SuiteLogic.Quick.SCAN); break;
            case "privacy": a.demoPrivacy(); break;
            default: a.showHome(); a.setGauge("Mac: Busy, 1 of 3");
        }
    }

    /** An app opened for the first time in a test run shows its made-up page, never the real one. */
    static void load(MainActivity a, SuiteLogic.Tool t) {
        a.demoWeb(t, read(a, (next ? "next-" : "") + (t == SuiteLogic.Tool.LEDGER ? "ledger" : t == SuiteLogic.Tool.PDF ? "pdf" : "ai")));
    }

    private static String file(MainActivity a, String path) {
        try (InputStream in = a.getAssets().open(path)) {
            return new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines().collect(Collectors.joining("\n"));
        } catch (Exception e) { return ""; }
    }

    private static String read(MainActivity a, String name) {
        String page = file(a, "demo/" + name + ".html");
        if (page.contains("/*CSS:")) page = page.replace("/*CSS:" + name + "*/", file(a, "demo/" + name + ".css"));
        return page.isEmpty() ? "<p>No demo page</p>" : page;
    }
}
