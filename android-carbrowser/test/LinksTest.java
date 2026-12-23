package com.trivedipos.carbrowser;

public class LinksTest {
    static void eq(String a, String b) { if (!a.equals(b)) throw new AssertionError("got " + a + " wanted " + b); }
    public static void main(String[] x) {
        String g = Links.ENGINES[0][1];
        eq(Links.fromTyped(" netflix.com ", g), "https://netflix.com");
        eq(Links.fromTyped("www.youtube.com/watch?v=1", g), "https://www.youtube.com/watch?v=1");
        eq(Links.fromTyped("http://a.com", g), "http://a.com");
        eq(Links.fromTyped("funny cats & dogs", g), g + "funny+cats+%26+dogs");
        eq(Links.fromTyped("netflix", g), g + "netflix");
        eq(Links.fromTyped("192.168.1.5:8080/x", g), "http://192.168.1.5:8080/x");
        eq(Links.fromTyped("javascript:alert(1)", g), g + "javascript%3Aalert%281%29");
        eq(Links.fromTyped("  ", g), "");
        if (Links.isWeb("intent://x") || !Links.isWeb("HTTPS://x.com")) throw new AssertionError("isWeb");
        eq(Links.desktopAgent("... Chrome/143.0.7.1 Mobile"), "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36");
        System.out.println("links ok");
    }
}
