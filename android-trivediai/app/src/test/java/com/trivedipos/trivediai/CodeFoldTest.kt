package com.trivedipos.trivediai

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CodeFoldTest {
    private fun lines(n: Int) = (1..n).joinToString("\n") { "total_$it = $it" }
    private fun codes(text: String) = Md.parse(text).filterIsInstance<Blk.Code>()

    @Test fun countsLines() {
        assertEquals(0, CodeFold.lineCount("")); assertEquals(1, CodeFold.lineCount("a")); assertEquals(3, CodeFold.lineCount("a\nb\nc"))
        assertEquals(3, CodeFold.lineCount("a\nb\nc\n"))   // the line break at the end is not a line
        assertEquals("1 line", CodeFold.linesWord(1)); assertEquals("48 lines", CodeFold.linesWord(48))
    }

    @Test fun namesTheLanguage() {
        fun t(head: String, code: String = "x") = CodeFold.info(head, code).let { it.title + CodeFold.detail(it, 48) }
        assertEquals("Website code · HTML · 48 lines", t("html"))
        assertEquals("CSS code · 48 lines", t("css"))
        assertEquals("JavaScript code · 48 lines", t("js")); assertEquals("JavaScript code · 48 lines", t("JSX"))
        assertEquals("Python code · 48 lines", t("py"))
        assertEquals("Text · 48 lines", t("text"))
        assertEquals("Code · kotlin · 48 lines", t("kotlin")); assertEquals("Code · 48 lines", t(""))
        assertEquals("Website code · HTML · 48 lines", t("", "<body>hi</body>"))
    }

    @Test fun fileEndingsAndOpenWebsite() {
        fun n(head: String, code: String = "x") = CodeFold.fileName(CodeFold.info(head, code))
        assertEquals("website.html", n("html")); assertEquals("code.css", n("css")); assertEquals("code.js", n("javascript"))
        assertEquals("code.py", n("python")); assertEquals("code.txt", n("")); assertEquals("code.txt", n("sql"))
        assertEquals("Download .html", CodeFold.downloadLabel(CodeFold.info("html", "x"))); assertEquals("Download", CodeFold.downloadLabel(CodeFold.info("py", "x")))
        assertTrue(CodeFold.info("html", "<div>\n<body class=\"a\">").page); assertTrue(CodeFold.info("webpage a.html", "x").page)
        assertFalse(CodeFold.info("html", "<p>a snippet</p>").page); assertFalse(CodeFold.info("python", "<body>").page)
    }

    @Test fun foldsFromEightLines() {
        assertTrue(CodeFold.view("python", lines(7), closed = true, live = false, showCode = false) is CodeView.Box)
        assertTrue(CodeFold.view("python", lines(8), closed = true, live = false, showCode = false) is CodeView.Card)
        assertTrue(CodeFold.view("python", lines(8), closed = false, live = false, showCode = false) is CodeView.Card)   // never closed, answer finished
    }

    @Test fun writingWhileItStreams() {
        val w = CodeFold.view("python", lines(12), closed = false, live = true, showCode = false) as CodeView.Writing
        assertEquals("Writing code… about 12 lines so far", CodeFold.writingTitle(12)); assertEquals("Python", w.info.lang)
        assertTrue(CodeFold.view("python", lines(3), closed = false, live = true, showCode = false) is CodeView.Box)
        // a block that is already finished is a card even while the rest of the answer is still coming
        assertTrue(CodeFold.view("python", lines(12), closed = true, live = true, showCode = false) is CodeView.Card)
        val page = CodeFold.view("webpage Bakery.html", lines(12), closed = false, live = true, showCode = false) as CodeView.Working
        assertEquals("Building your page", page.title); assertEquals("Bakery.html · Writing code… about 12 lines so far", page.hint)
        val sheet = CodeFold.view("sheet Rooms.xlsx", lines(2), closed = false, live = true, showCode = false) as CodeView.Working
        assertEquals("Writing your file", sheet.title); assertEquals("Rooms.xlsx · about 2 lines so far", sheet.hint)
    }

    @Test fun showCodeInAnswersOnAndOff() {
        assertFalse(CodeFold.isOpen(null, false)); assertTrue(CodeFold.isOpen(null, true))
        assertTrue(CodeFold.isOpen(true, false)); assertFalse(CodeFold.isOpen(false, true))   // tapped by hand
        // on: the code is visible while it is written (a page too); a file still shows its working card
        assertTrue(CodeFold.view("python", lines(12), closed = false, live = true, showCode = true) is CodeView.Card)
        assertTrue(CodeFold.view("html", lines(12), closed = false, live = true, showCode = true) is CodeView.Card)
        assertTrue(CodeFold.view("sheet a.xlsx", lines(12), closed = false, live = true, showCode = true) is CodeView.Working)
    }

    @Test fun blocksFromTheAnswer() {
        val c = codes("Here.\n```python\n" + lines(12) + "\n```\nRun:\n```\npython3 main.py\n```")
        assertEquals(2, c.size); assertEquals(12, CodeFold.lineCount(c[0].code)); assertTrue(c[0].closed); assertEquals("python", c[0].head)
        val open = codes("Sure.\n```webpage Bakery.html\n<html>\n<body>")
        assertFalse(open[0].closed); assertEquals("webpage Bakery.html", open[0].head)
    }

    @Test fun listenDoesNotReadCode() {
        for (tail in listOf("\n```\nEnjoy.", "")) {
            val said = CodeFold.speakable("Here is your **script**.\n```python\n" + lines(12) + tail)
            assertTrue(said.startsWith("Here is your script.")); assertFalse(said.contains("total"))
        }
        assertEquals("One. Two.", CodeFold.speakable("One.\n```\na\n```\nTwo."))
    }
}
