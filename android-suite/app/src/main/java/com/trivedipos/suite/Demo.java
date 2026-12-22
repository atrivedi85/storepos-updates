package com.trivedipos.suite;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.stream.Collectors;

/**
 * Screens with made-up data for the pictures and the self-test on a test phone. Only debug builds can start this
 * (adb ... --ez demo true --es screen home|grey|ledger|pdf|ai|selftest|pdftest); the pages are in src/debug/assets/demo.
 */
final class Demo {
    private Demo() { }

    static void start(MainActivity a, String screen) {
        String s = screen == null ? "home" : screen;
        boolean grey = s.equals("grey");
        a.demoSetUp("Sam Sample", SuiteLogic.enabled(true, !grey, true, false));
        a.demoLast(s.equals("homeai") ? SuiteLogic.Tool.AI : SuiteLogic.Tool.LEDGER);
        switch (s) {
            case "ledger": case "selftest": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, s)); break;
            case "pdf": case "pdftest": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); break;
            case "ai": case "aitest": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); break;
            case "sharetest": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); a.demoShare(SuiteLogic.Tool.AI, "please check this", "suite shared.csv", "text/csv"); break;
            case "pdfshare": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); a.demoShare(SuiteLogic.Tool.PDF, "", "suite shared.pdf", "application/pdf"); break;
            case "offline": a.demoOffline(); break;
            case "signin": a.demoSignIn(); break;
            case "menu": a.showHome(); a.demoMenu(); break;
            case "saved": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, "ledger")); a.demoSaved(); break;
            default: a.showHome(); a.setGauge("Mac: Busy, 1 of 3");
        }
    }

    private static String read(MainActivity a, String name) {
        try (InputStream in = a.getAssets().open("demo/" + name + ".html")) {
            return new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines().collect(Collectors.joining("\n"));
        } catch (Exception e) { return "<p>No demo page</p>"; }
    }
}
