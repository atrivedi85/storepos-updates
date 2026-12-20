package com.trivedipos.trivediai

import org.junit.Assert.*
import org.junit.Test

class SpellLogicTest {
    private val none = emptySet<String>()
    private fun skipped(text: String, word: String, keep: Set<String> = none): Boolean { val s = text.indexOf(word); return SpellLogic.skip(text, s, s + word.length, keep) }

    @Test fun oneEditKinds() {
        assertEquals("del", SpellLogic.oneEdit("alaram", "alarm"))
        assertEquals("ins", SpellLogic.oneEdit("alrm", "alarm"))
        assertEquals("sub", SpellLogic.oneEdit("alarn", "alarm"))
        assertEquals("swap", SpellLogic.oneEdit("recieve", "receive"))
        assertEquals("", SpellLogic.oneEdit("alarm", "alarm"))
        assertEquals("", SpellLogic.oneEdit("abcd", "badc"))
        assertEquals("", SpellLogic.oneEdit("cat", "catalog"))
    }
    @Test fun editDistance() {
        assertEquals(0, SpellLogic.editDistance("alarm", "alarm"))
        assertEquals(1, SpellLogic.editDistance("alaram", "alarm"))
        assertEquals(1, SpellLogic.editDistance("recieve", "receive"))
        assertEquals(3, SpellLogic.editDistance("kitten", "sitting"))
    }
    @Test fun neverChecked() {
        assertTrue(skipped("call 555 now", "555"))
        assertTrue(skipped("room12 is ready", "room12"))
        assertTrue(skipped("send to the NASA team", "NASA"))
        assertTrue(skipped("ask the iPhone guy", "iPhone"))
        assertTrue(skipped("I met Rhonda today", "Rhonda"))
        assertTrue(skipped("`alaram` is code", "alaram"))
        assertTrue(skipped("go to ab", "ab"))
        assertTrue(skipped("ask about UniFi now", "UniFi"))
        assertTrue(skipped("ask about unifi now", "unifi"))
        assertTrue(skipped("my Evansville hotel", "Evansville"))
        assertTrue(skipped("PdfStudio is great", "PdfStudio"))
        assertTrue(skipped("okay then", "okay"))
        assertTrue(skipped("a wrongg word", "wrongg", setOf("wrongg")))
    }
    @Test fun checkedWords() {
        assertFalse(skipped("set an alaram", "alaram"))
        assertFalse(skipped("Alaram is wrong", "Alaram"))          // first word of a sentence
        assertFalse(skipped("Hi. Alaram is wrong", "Alaram"))
        assertFalse(skipped("don't be silly", "don't"))
    }
    @Test fun tokensLeaveOutAddressesAndPunctuation() {
        val t = "see https://a.com/x, mail me@a.com or (hello), \"world\"."
        val words = SpellLogic.tokens(t).map { t.substring(it.start, it.end) }
        assertEquals(listOf("see", "mail", "or", "hello", "world"), words)
        assertTrue(SpellLogic.tokens("C:\\files\\a.txt").isEmpty())
    }
    @Test fun lastFinishedWordOnly() {
        assertNull(SpellLogic.lastFinished("set an alaram", none))             // still typing it
        val a = SpellLogic.lastFinished("set an alaram ", none)!!
        assertEquals("alaram", "set an alaram ".substring(a.start, a.end))
        val b = SpellLogic.lastFinished("set an alaram.", none)!!
        assertEquals("alaram", "set an alaram.".substring(b.start, b.end))
        assertNull(SpellLogic.lastFinished("set an alaram and 12 ", none))     // the last finished word is 12, which is never checked
        assertNull(SpellLogic.lastFinished("https://x.com/a ", none))
    }
    @Test fun justFinishedByOneKey() {
        val w = SpellLogic.justFinished("set an alaram", "set an alaram ", 14, none)!!
        assertEquals(7, w.start); assertEquals(13, w.end)
        assertNotNull(SpellLogic.justFinished("set an alaram", "set an alaram.", 14, none))
        assertNull(SpellLogic.justFinished("set an alaram", "set an alarams", 14, none))            // a letter, not a finishing key
        assertNull(SpellLogic.justFinished("set an alaram", "set an alaram  ", 15, none))           // two keys at once
        assertNull(SpellLogic.justFinished("set an alaramx", "set an alaram x", 14, none))          // cursor in the middle of a word
        assertNull(SpellLogic.justFinished("call 555", "call 555 ", 9, none))
    }
    @Test fun capsAndCase() {
        assertEquals("Alarm", SpellLogic.matchCase("Alaram", "alarm"))
        assertEquals(listOf("Alarm", "Alarms"), SpellLogic.cleanSuggestions("Alaram", listOf("alarm", "alarms", "Alaram")))
        assertEquals(listOf("alarm"), SpellLogic.cleanSuggestions("alaram", listOf("alarm", "Alarm", "al-arm", "alarm")))
        assertEquals(listOf("the"), SpellLogic.cleanSuggestions("teh", emptyList()))
    }
    @Test fun sureFixOnlyWhenObvious() {
        assertEquals("alarm", SpellLogic.sureFix("alaram", listOf("alarm", "alarms")))
        assertEquals("", SpellLogic.sureFix("alaram", listOf("alarm", "alarum")))              // two one-letter fixes: ask
        assertEquals("receive", SpellLogic.sureFix("recieve", listOf("receive", "relieve")))       // swap wins even with another one-letter fix
        assertEquals("world", SpellLogic.sureFix("wrold", listOf("world", "would")))
        assertEquals("", SpellLogic.sureFix("rade", listOf("race", "rate")))                         // two one-letter fixes: ask, do not guess
        assertEquals("", SpellLogic.sureFix("hello", emptyList()))
        assertEquals("", SpellLogic.sureFix("abcde", listOf("vwxyz")))                               // far away
        assertEquals("", SpellLogic.sureFix("tomato", listOf("potato")))                              // first letter changed
        assertEquals("", SpellLogic.sureFix("wen", listOf("when")))                                  // 3 letters, not in the short list
        assertEquals("the", SpellLogic.sureFix("teh", emptyList()))
        assertEquals("The", SpellLogic.sureFix("Teh", emptyList()))
    }
    @Test fun backspaceRightAfterAFixPutsTheWordBack() {
        val fix = SpellLogic.Fix("alaram", "alarm", 7, 13, "set an alarm ")
        assertTrue(SpellLogic.isUndoBackspace(fix, "set an alarm ", 13, "set an alarm", 12))
        assertEquals("set an alaram ", SpellLogic.undoneText(fix))
        assertEquals(14, SpellLogic.undoneCaret(fix))
        assertFalse(SpellLogic.isUndoBackspace(fix, "set an alarm ", 13, "set an alar", 11))        // a different edit
        assertFalse(SpellLogic.isUndoBackspace(fix, "set an alarm x", 14, "set an alarm ", 13))     // typed on first
        assertFalse(SpellLogic.isUndoBackspace(null, "a ", 2, "a", 1))
    }
    @Test fun pastedTextIsLeftAlone() {
        val p = SpellLogic.PasteTracker()
        p.edit(0, 0, 10)                               // pasted 10 letters at the start
        assertTrue(p.overlaps(2, 6))
        p.edit(10, 10, 11)                             // typing after it
        assertTrue(p.overlaps(2, 6)); assertFalse(p.overlaps(10, 12))
        p.edit(0, 11, 12)                              // typing before it moves it
        assertTrue(p.overlaps(5, 6)); assertFalse(p.overlaps(0, 1))
        p.edit(0, 12, 0)                               // box emptied
        assertFalse(p.overlaps(0, 5))
        val q = SpellLogic.PasteTracker(); q.edit(0, 0, 3)   // three letters is typing (a keyboard suggestion), not a paste
        assertFalse(q.overlaps(0, 3))
    }
    @Test fun replaceAndCaret() {
        assertEquals("set an alarm now", SpellLogic.replaceRange("set an alaram now", 7, 13, "alarm"))
        assertEquals(16, SpellLogic.shiftCaret(17, 7, 13, 5))
        assertEquals(12, SpellLogic.shiftCaret(10, 7, 13, 5))
        assertEquals(3, SpellLogic.shiftCaret(3, 7, 13, 5))
    }
}
