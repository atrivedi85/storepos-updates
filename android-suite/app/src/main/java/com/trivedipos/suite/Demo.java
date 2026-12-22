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
        switch (s) {
            case "ledger": case "selftest": a.demoPage(SuiteLogic.Tool.LEDGER, read(a, s)); break;
            case "pdf": case "pdftest": a.demoPage(SuiteLogic.Tool.PDF, read(a, s)); break;
            case "ai": case "aitest": a.demoPage(SuiteLogic.Tool.AI, read(a, s)); break;
            default: a.showHome();
        }
    }

    private static String read(MainActivity a, String name) {
        try (InputStream in = a.getAssets().open("demo/" + name + ".html")) {
            return new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8)).lines().collect(Collectors.joining("\n"));
        } catch (Exception e) { return "<p>No demo page</p>"; }
    }
}
