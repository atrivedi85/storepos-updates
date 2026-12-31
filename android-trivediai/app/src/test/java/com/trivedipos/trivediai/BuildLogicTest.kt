package com.trivedipos.trivediai

import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

class BuildLogicTest {
    private lateinit var root: File

    @Before fun makeFolder() { root = Files.createTempDirectory("mycode-test").toFile() }
    @After fun removeFolder() { root.deleteRecursively() }

    private fun put(rel: String, text: String) { val f = File(root, rel); f.parentFile?.mkdirs(); f.writeText(text) }
    private fun text(rel: String) = File(root, rel).readText()

    @Test fun safeRelAcceptsOrdinaryProjectPaths() {
        assertEquals("index.html", BuildLogic.safeRel("index.html"))
        assertEquals("js/app.js", BuildLogic.safeRel("js/app.js"))
        assertEquals("css/main/style.css", BuildLogic.safeRel("css\\main\\style.css"))   // backslashes become /
        assertEquals("Notes.MD", BuildLogic.safeRel("Notes.MD"))
        assertEquals("a/b/c/d/e/f/g/h/page.htm", BuildLogic.safeRel("a/b/c/d/e/f/g/h/page.htm"))   // 8 folders deep is the most
        for (e in BuildLogic.ENDINGS) assertEquals("file.$e", BuildLogic.safeRel("file.$e"))
    }
    @Test fun safeRelRefusesAnythingOutsideOrOdd() {
        val bad = listOf("", "/index.html", "\\index.html", "C:/index.html", "c:\\web\\index.html", "../index.html", "js/../../index.html", "js\\..\\x.js",
            "./index.html", "js/./app.js", "js//app.js", "js/", ".hidden.js", "js/.secret/app.js", ".env", "a\u0000.js", "a\nb.js", "http://example.test/x.js",
            "a/b/c/d/e/f/g/h/i/page.html", "x".repeat(198) + ".js", "name?.js", "app.js ", "index")
        for (p in bad) assertNull("should refuse: $p", BuildLogic.safeRel(p))
    }
    @Test fun safeRelRefusesPicturesAndPrograms() {
        for (p in listOf("photo.png", "logo.jpg", "tool.exe", "run.sh", "lib.so", "page.php", "app.apk", "data.zip", "font.woff2", "script.py", "index.html.exe"))
            assertNull("should refuse: $p", BuildLogic.safeRel(p))
    }
    @Test fun resolveStaysInsideTheFolder() {
        val f = BuildLogic.resolve(root, "js/app.js")
        assertNotNull(f)
        assertTrue(f!!.path.startsWith(root.canonicalPath + File.separator))
        assertNull(BuildLogic.resolve(root, "../outside.js"))
        assertNull(BuildLogic.resolve(root, "/etc/hosts.txt"))
        assertNull(BuildLogic.resolve(root, "js/../../outside.js"))
        assertNull(BuildLogic.resolve(root, ""))
    }

    @Test fun writeMakesTheFileAndItsFolders() {
        val r = BuildLogic.write(root, "js/app.js", "let n = 1;")
        assertFalse(r.failed); assertFalse(r.end)
        assertEquals("did", r.kind); assertEquals("Wrote js/app.js", r.text); assertEquals("Wrote js/app.js (10 bytes)", r.reply)
        assertEquals("let n = 1;", text("js/app.js"))
        assertFalse(BuildLogic.write(root, "js/app.js", "let n = 2;").failed)   // writing again replaces the whole file
        assertEquals("let n = 2;", text("js/app.js"))
    }
    @Test fun writeRefusesBadPathsAndMissingText() {
        val out = File(root.parentFile, "mycode-test-outside.js")
        val r = BuildLogic.write(root, "../mycode-test-outside.js", "x")
        assertTrue(r.failed); assertTrue(r.reply.startsWith("That did not work: ")); assertFalse(out.exists())
        assertTrue(BuildLogic.write(root, "photo.png", "x").failed)
        assertTrue(BuildLogic.write(root, "index.html", null).failed)
        assertTrue(BuildLogic.listFiles(root).isEmpty())
    }
    @Test fun writeKeepsToTheCaps() {
        assertTrue(BuildLogic.write(root, "big.txt", "a".repeat(BuildLogic.MAX_FILE + 1)).failed)
        assertFalse(File(root, "big.txt").exists())
        assertFalse(BuildLogic.write(root, "ok.txt", "a".repeat(BuildLogic.MAX_FILE)).failed)
        File(root, "ok.txt").delete()
        for (i in 1..BuildLogic.MAX_FILES) put("f$i.txt", "x")
        val r = BuildLogic.write(root, "one-more.txt", "x")
        assertTrue(r.failed); assertFalse(File(root, "one-more.txt").exists())
        assertFalse(BuildLogic.write(root, "f1.txt", "changed").failed)   // a file that is already there can still be replaced
    }
    @Test fun writeRefusesWhenTheProjectWouldBeTooBig() {
        val chunk = "a".repeat(BuildLogic.MAX_FILE)
        val n = BuildLogic.MAX_PROJECT / BuildLogic.MAX_FILE
        for (i in 1..n) put("part$i.txt", chunk)
        put("rest.txt", "a".repeat(BuildLogic.MAX_PROJECT - n * BuildLogic.MAX_FILE))   // the project is now exactly full
        assertTrue(BuildLogic.write(root, "extra.txt", "x").failed)
        assertFalse(BuildLogic.write(root, "part1.txt", "small").failed)
        assertFalse(BuildLogic.write(root, "extra.txt", "x").failed)
    }

    // ---- 1.1.3: one size limit, the website's (cloud/site/ai/mycode/logic.js MAX_PROJECT), said early ----
    @Test fun theLimitIsTheWebsitesAndTheSameAsSaving() {
        assertEquals(1_500_000, BuildLogic.MAX_PROJECT); assertEquals(BuildLogic.MAX_INLINE, BuildLogic.MAX_PROJECT)
        val js = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "cloud/site/ai/mycode/logic.js") }.firstOrNull { it.isFile }
        assertNotNull("the website's rules are in the same repo", js); assertTrue(js!!.readText().contains("MAX_PROJECT = 1500000"))
    }
    @Test fun thePersonIsToldBeforeAndAtTheLimit() {
        assertNull(BuildLogic.sizeNote(0)); assertNull(BuildLogic.sizeNote(1_199_999))
        assertTrue(BuildLogic.sizeNote(1_240_000)!!.startsWith("This app is getting full: about 1,240,000 of the 1,500,000 letters"))
        assertTrue(BuildLogic.sizeNote(1_500_000)!!.startsWith("This app is full")); assertTrue(BuildLogic.sizeNote(2_600_000)!!.contains("2,600,000"))
        assertTrue(BuildLogic.sizeNote(2_600_000)!!.contains("nothing is lost"))
    }
    @Test fun lettersAreCountedAsTheWebsiteCountsThem() {
        for (i in 1..3) put("g$i.txt", "\u0a95".repeat(400_000))   // Gujarati: 3 bytes a letter, 3,600,000 bytes but 1,200,000 letters
        assertEquals(1_200_000L, BuildLogic.projectLetters(root)); assertEquals(800_000L, BuildLogic.projectLetters(root, "g1.txt", 1))
        assertFalse(BuildLogic.write(root, "more.txt", "a".repeat(300_000)).failed); assertTrue(BuildLogic.write(root, "extra.txt", "a").failed)
    }
    @Test fun aRefusedStepForSizeIsKnown() {
        for (i in 1..3) put("p$i.txt", "a".repeat(400_000)); put("p4.txt", "a".repeat(300_000))
        val w = BuildLogic.write(root, "x.txt", "a"); assertTrue(w.failed); assertTrue(BuildLogic.isTooBig(w.reply))
        val e = BuildLogic.edit(root, "p4.txt", "a".repeat(300_000), "b".repeat(300_001)); assertTrue(e.failed); assertTrue(BuildLogic.isTooBig(e.reply))
        assertTrue(BuildLogic.isTooBig("That did not work: That would make the project too big."))   // the AI computer's words for an edit
        assertFalse(BuildLogic.isTooBig(BuildLogic.write(root, "y.txt", "a".repeat(400_001)).reply))
        assertEquals(300_000, text("p4.txt").length)
    }
    @Test fun aProjectAlreadyOverTheLimitOpensAndCanShrinkButNotGrow() {
        put("index.html", "<h1>Big</h1>"); for (i in 1..5) put("p$i.txt", "a".repeat(400_000))
        assertEquals("index.html", BuildLogic.entry(root, null)); assertEquals(6, BuildLogic.listFiles(root).size); assertNotNull(BuildLogic.inline(root, "index.html"))
        assertTrue(BuildLogic.write(root, "new.txt", "a").failed); assertTrue(BuildLogic.edit(root, "index.html", "Big", "Bigger").failed)
        assertFalse(BuildLogic.edit(root, "index.html", "Big", "Sml").failed)   // the same size: a small repair is still possible
        assertFalse(BuildLogic.write(root, "p1.txt", "small").failed); assertFalse(BuildLogic.delete(root, BuildLogic.State(), "p2.txt").failed)
        assertEquals(400_000, text("p3.txt").length)
    }

    @Test fun editChangesTextThatIsThereExactlyOnce() {
        put("style.css", "body { color: red; }\np { color: blue; }\n")
        val r = BuildLogic.edit(root, "style.css", "color: red", "color: green")
        assertFalse(r.failed); assertEquals("Changed style.css", r.text); assertEquals("Edited style.css", r.reply)
        assertEquals("body { color: green; }\np { color: blue; }\n", text("style.css"))
    }
    @Test fun editRefusesMissingRepeatedOrEmptyText() {
        put("style.css", "p { color: blue; }\na { color: blue; }\n")
        assertTrue(BuildLogic.edit(root, "style.css", "color: pink", "x").reply.contains("was not found"))
        assertTrue(BuildLogic.edit(root, "style.css", "color: blue", "x").reply.contains("more than once"))
        assertTrue(BuildLogic.edit(root, "style.css", "", "x").failed)
        assertTrue(BuildLogic.edit(root, "none.css", "a", "b").reply.contains("Use write to create it"))
        assertEquals("p { color: blue; }\na { color: blue; }\n", text("style.css"))   // nothing changed
        put("note.txt", "start")
        assertTrue(BuildLogic.edit(root, "note.txt", "start", "a".repeat(BuildLogic.MAX_FILE + 1)).failed)
        assertEquals("start", text("note.txt"))
    }

    @Test fun readOpensTheFileForTheNextStep() {
        put("index.html", "<h1>Hello</h1>"); put("data/list.json", "[1,2]")
        val st = BuildLogic.State()
        val r = BuildLogic.read(root, st, "data/list.json")
        assertFalse(r.failed); assertEquals("Will be shown in project.open next step", r.reply)
        assertTrue(st.reads.contains("data/list.json"))
        assertTrue(BuildLogic.read(root, st, "missing.js").failed)
        assertTrue(BuildLogic.read(root, st, "../index.html").failed)
        val open = BuildLogic.openFiles(root, st, BuildLogic.listFiles(root))
        assertEquals(listOf("data/list.json", "index.html"), open.keys.toList())   // the file asked for, then the main page
        assertEquals("[1,2]", open["data/list.json"])
        assertTrue(st.reads.isEmpty())
    }
    @Test fun openFilesStayUnderTheServerLimit() {
        put("index.html", "a".repeat(200_000)); put("one.txt", "b".repeat(200_000)); put("two.txt", "c".repeat(50_000))
        val st = BuildLogic.State()
        BuildLogic.read(root, st, "one.txt"); BuildLogic.read(root, st, "two.txt")
        val open = BuildLogic.openFiles(root, st, BuildLogic.listFiles(root))
        assertEquals(listOf("one.txt", "two.txt"), open.keys.toList())
        assertTrue(open.values.sumOf { it.length } <= BuildLogic.OPEN_TOTAL)
    }

    @Test fun deleteRemovesOneProjectFileOnly() {
        put("index.html", "<p>hi</p>"); put("js/app.js", "1")
        val st = BuildLogic.State(); st.preview = "index.html"
        assertTrue(BuildLogic.delete(root, st, "js").failed)            // a folder
        assertTrue(BuildLogic.delete(root, st, "../x.js").failed)
        assertTrue(BuildLogic.delete(root, st, "gone.js").failed)
        assertTrue(File(root, "js/app.js").exists())
        val r = BuildLogic.delete(root, st, "index.html")
        assertFalse(r.failed); assertEquals("Deleted index.html", r.text)
        assertFalse(File(root, "index.html").exists()); assertNull(st.preview)
    }

    @Test fun runNeverRunsAnything() {
        val st = BuildLogic.State()
        val r = BuildLogic.apply(root, st, BuildLogic.Action(kind = "run", cmd = "npm install"))
        assertTrue(r.failed); assertFalse(r.end)
        assertEquals(BuildLogic.PHONE_RUN, r.reply)
        assertTrue(r.reply.contains("phone")); assertTrue(r.reply.contains("no npm")); assertTrue(r.reply.contains("nothing can be run or installed"))
        assertTrue(r.reply.length <= 300)   // fits in the history the server keeps
        assertTrue(BuildLogic.listFiles(root).isEmpty()); assertEquals(0, root.listFiles()?.size ?: 0)
    }

    @Test fun applyDoesEachKindOfAction() {
        val st = BuildLogic.State()
        assertFalse(BuildLogic.apply(root, st, BuildLogic.Action(kind = "write", path = "index.html", content = "<h1>Ball game</h1>")).failed)
        assertFalse(BuildLogic.apply(root, st, BuildLogic.Action(kind = "edit", path = "index.html", find = "Ball", replace = "Card")).failed)
        assertEquals("<h1>Card game</h1>", text("index.html"))
        val pv = BuildLogic.apply(root, st, BuildLogic.Action(kind = "preview", path = "index.html"))
        assertFalse(pv.failed); assertEquals("index.html", st.preview)
        assertTrue(BuildLogic.apply(root, st, BuildLogic.Action(kind = "preview", url = "http://localhost:3000")).failed)
        assertTrue(BuildLogic.apply(root, st, BuildLogic.Action(kind = "preview", path = "missing.html")).failed)
        val ask = BuildLogic.apply(root, st, BuildLogic.Action(kind = "ask_user", say = "A question", answer = "Which colours do you want?"))
        assertEquals("ask", ask.kind); assertEquals("Which colours do you want?", ask.text); assertTrue(ask.end); assertFalse(ask.failed)
        val done = BuildLogic.apply(root, st, BuildLogic.Action(kind = "done", say = "Finished", answer = "Your card game is ready."))
        assertEquals("ai", done.kind); assertEquals("Your card game is ready.", done.text); assertTrue(done.end)
        val odd = BuildLogic.apply(root, st, BuildLogic.Action(kind = "format_disk"))
        assertTrue(odd.failed); assertEquals("Unknown action", odd.reply); assertFalse(odd.end)
    }

    @Test fun listIsSortedWithSizes() {
        put("index.html", "12345"); put("css/style.css", "abc"); put("app.js", "x"); put("photo.png", "not listed")
        assertEquals(listOf(Pair("app.js", 1L), Pair("css/style.css", 3L), Pair("index.html", 5L)), BuildLogic.listFiles(root))
    }

    @Test fun entryPicksThePageToOpen() {
        assertNull(BuildLogic.entry(root, null))
        put("about.html", "a"); put("zebra.html", "z"); put("app.js", "x")
        assertEquals("about.html", BuildLogic.entry(root, null))            // no index.html: the first page
        put("index.html", "i")
        assertEquals("index.html", BuildLogic.entry(root, null))
        assertEquals("zebra.html", BuildLogic.entry(root, "zebra.html"))    // the one the AI showed last
        assertEquals("index.html", BuildLogic.entry(root, "gone.html"))
        assertEquals("index.html", BuildLogic.entry(root, "app.js"))        // not a page
        assertEquals("index.html", BuildLogic.entry(root, "../zebra.html"))
    }

    @Test fun inlinePutsTheStyleAndScriptIntoThePage() {
        put("index.html", "<html><head><link rel=\"stylesheet\" href=\"css/style.css\">" +
            "<link rel=\"stylesheet\" href=\"https://example.test/font.css\"><link rel=\"icon\" href=\"icon.svg\"></head>" +
            "<body><h1>Score</h1><script src=\"app.js\"></script><script src=\"https://example.test/lib.js\"></script><script>var inPage = 1;</script></body></html>")
        put("css/style.css", "h1 { color: teal; }")
        put("app.js", "var s = '</script>'; console.log(s);")
        val h = BuildLogic.inline(root, "index.html")
        assertNotNull(h)
        val page = h!!
        assertTrue(page.contains("<style>\nh1 { color: teal; }\n</style>"))
        assertFalse(page.contains("href=\"css/style.css\""))
        assertTrue(page.contains("<script>\nvar s = '<\\/script>'; console.log(s);\n</script>"))
        assertFalse(page.contains("src=\"app.js\""))
        assertTrue(page.contains("<link rel=\"stylesheet\" href=\"https://example.test/font.css\">"))   // web addresses stay as they are
        assertTrue(page.contains("<script src=\"https://example.test/lib.js\"></script>"))
        assertTrue(page.contains("<link rel=\"icon\" href=\"icon.svg\">"))
        assertTrue(page.contains("<script>var inPage = 1;</script>"))
    }
    @Test fun inlineFollowsFoldersAndLeavesMissingOrOutsideFilesAlone() {
        put("pages/game.html", "<link href='../style.css' rel='stylesheet'><script type=\"module\" src=\"./game.js\"></script><script src=\"../../outside.js\"></script><script src=\"nothere.js\"></script>")
        put("style.css", "p{}"); put("pages/game.js", "let a = 1;")
        val page = BuildLogic.inline(root, "pages/game.html")!!
        assertTrue(page.contains("<style>\np{}\n</style>"))
        assertTrue(page.contains("<script type=\"module\">\nlet a = 1;\n</script>"))
        assertTrue(page.contains("<script src=\"../../outside.js\"></script>"))
        assertTrue(page.contains("<script src=\"nothere.js\"></script>"))
    }
    // The same pages and the same checks as the website's test 'one page: a deferred script goes to the end of the body...' (cloud/test/ai-mycode.test.mjs).
    @Test fun inlineMovesADeferredScriptToTheEndOfTheBody() {
        put("index.html", "<html><head><script src=\"a.js\" defer></script><script src=\"now.js\"></script><script src=\"b.js\" defer=\"defer\"></script></head><body><h1 id=\"t\">x</h1></body></html>")
        put("a.js", "A()"); put("now.js", "NOW()"); put("b.js", "B()")
        val h = BuildLogic.inline(root, "index.html")!!
        val body = h.indexOf("<h1"); val end = h.indexOf("</body>")
        assertTrue("a plain script stays where it was", h.indexOf("NOW()") in 0 until body)
        assertTrue("deferred scripts: after the page, in order, inside the body", h.indexOf("A()") > body && h.indexOf("B()") > h.indexOf("A()") && h.indexOf("B()") < end)
        assertEquals("<html><head><script>\nNOW()\n</script></head><body><h1 id=\"t\">x</h1><script>\nA()\n</script>\n<script>\nB()\n</script>\n</body></html>", h)
    }
    @Test fun inlinePutsADeferredScriptAtTheVeryEndWhenThereIsNoBodyTag() {
        put("index.html", "<script src=\"a.js\" defer></script><p id=\"t\"></p>"); put("a.js", "A()")
        val h = BuildLogic.inline(root, "index.html")!!
        assertTrue(h.contains("<p id=\"t\"></p>\n<script>\nA()"))
        assertEquals("<p id=\"t\"></p>\n<script>\nA()\n</script>", h)
    }
    @Test fun inlineLeavesModulesAndOutsideDeferredScriptsWhereTheyAre() {
        put("index.html", "<head><script type=\"module\" src=\"m.js\" defer></script><script defer src=\"https://example.test/lib.js\"></script><script DEFER id=\"k\" src='late.js'></script></head><body><p>x</p></BODY><!-- end -->")
        put("m.js", "M()"); put("late.js", "LATE()")
        val h = BuildLogic.inline(root, "index.html")!!
        assertTrue("a module waits for the page by itself, so it is not moved", h.indexOf("M()") in 0 until h.indexOf("<p>"))
        assertTrue("a script from the internet is left as it is", h.contains("<script defer src=\"https://example.test/lib.js\"></script>"))
        assertTrue("the moved script keeps its other settings and sits just before the end of the body", h.contains("<p>x</p><script id=\"k\">\nLATE()\n</script>\n</BODY><!-- end -->"))
    }
    // 1.1.2: a link that starts with "/" means the project's top folder, as in the viewer and on the website's My code.
    @Test fun inlineTakesALinkFromTheTopOfTheProject() {
        put("pages/game.html", "<link rel=\"stylesheet\" href=\"/css/style.css\"><script src=\"/app.js?v=2\"></script><script src=\"//example.test/x.js\"></script><script src=\"/../up.js\"></script>")
        put("css/style.css", "p{}"); put("app.js", "APP()")
        val h = BuildLogic.inline(root, "pages/game.html")!!
        assertTrue(h.contains("<style>\np{}\n</style>"))
        assertTrue(h.contains("<script>\nAPP()\n</script>"))
        assertTrue("another website stays as it is", h.contains("<script src=\"//example.test/x.js\"></script>"))
        assertTrue("nothing above the project", h.contains("<script src=\"/../up.js\"></script>"))
    }
    @Test fun inlineGivesNothingForAMissingOrHugePage() {
        assertNull(BuildLogic.inline(root, "index.html"))
        assertNull(BuildLogic.inline(root, "../index.html"))
        put("index.html", "<link rel=\"stylesheet\" href=\"a.css\"><link rel=\"stylesheet\" href=\"b.css\"><link rel=\"stylesheet\" href=\"c.css\"><link rel=\"stylesheet\" href=\"d.css\">")
        for (n in listOf("a", "b", "c", "d")) put("$n.css", "x".repeat(BuildLogic.MAX_FILE))
        assertNull(BuildLogic.inline(root, "index.html"))   // 4 x 400,000 letters is over the 1,500,000 limit
    }

    @Test fun mimeForEachKindOfFile() {
        assertEquals("text/html", BuildLogic.mime("index.html")); assertEquals("text/html", BuildLogic.mime("a/b.HTM"))
        assertEquals("text/css", BuildLogic.mime("style.css")); assertEquals("text/javascript", BuildLogic.mime("app.js")); assertEquals("text/javascript", BuildLogic.mime("mod.mjs"))
        assertEquals("application/json", BuildLogic.mime("data.json")); assertEquals("image/svg+xml", BuildLogic.mime("icon.svg"))
        assertEquals("application/manifest+json", BuildLogic.mime("app.webmanifest")); assertEquals("text/plain", BuildLogic.mime("notes.txt"))
        assertEquals("text/csv", BuildLogic.mime("list.csv")); assertEquals("application/xml", BuildLogic.mime("feed.xml")); assertEquals("text/markdown", BuildLogic.mime("README.md"))
    }
}
