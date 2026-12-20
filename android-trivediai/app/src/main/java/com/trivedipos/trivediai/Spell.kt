package com.trivedipos.trivediai

import android.content.Context
import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.view.textservice.SentenceSuggestionsInfo
import android.view.textservice.SpellCheckerSession
import android.view.textservice.SuggestionsInfo
import android.view.textservice.TextInfo
import android.view.textservice.TextServicesManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import java.util.Locale

/**
 * Spelling help in the chat box (Dec 20 2026), like the website's "Did you mean" line and "Fix spelling as I type".
 * It asks the phone's own spell checker (nothing is bundled, nothing leaves the phone). If the phone has none, it quietly does nothing.
 * The rules are in SpellLogic.kt. English only. The chat box asks [onChange] for every edit; the screen reads [shown] and [notice].
 */
object Spell {
    class Wrong(val word: String, val start: Int, val end: Int, val suggestions: List<String>)
    class Notice(val orig: String, val fixed: String)
    class Verdict(val wrong: Boolean, val raw: List<String>)

    /** The text in the chat box with its cursor. The text always follows S.input (the voice button and Send change that one too). */
    var value by mutableStateOf(TextFieldValue(""))
    var shown by mutableStateOf<Wrong?>(null)
    var notice by mutableStateOf<Notice?>(null)
    var autoOn by mutableStateOf(true)

    /** Test phone only (Demo.kt): made-up answers, so screenshots do not need a spell checker on the test phone. */
    var fake: Map<String, List<String>>? = null
    var autoForced: Boolean? = null
    var noticeMs = 3000L

    private val main = Handler(Looper.getMainLooper())
    private var prefs: SharedPreferences? = null
    private var keep = HashSet<String>()
    private val sessionKeep = HashSet<String>()
    private var session: SpellCheckerSession? = null
    private var triedSession = false
    private var fix: SpellLogic.Fix? = null
    private val paste = SpellLogic.PasteTracker()
    private var edits = 0
    private val cache = object : LinkedHashMap<String, Verdict>(64, 0.75f, true) { override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Verdict>?) = size > 200 }
    private class Pending(val id: Int, val word: String, val at: Long, val cb: (Verdict?) -> Unit)
    private val pending = ArrayList<Pending>()
    private var nextId = 1

    fun init(ctx: Context) {
        if (prefs != null) return
        val p = ctx.applicationContext.getSharedPreferences("tai", 0); prefs = p
        autoOn = autoForced ?: p.getBoolean("spellFix", true)
        keep = HashSet(p.getStringSet("spellKeep", emptySet()) ?: emptySet())
        appCtx = ctx.applicationContext
    }
    private var appCtx: Context? = null

    fun setAuto(on: Boolean) { autoOn = on; fix = null; prefs?.edit()?.putBoolean("spellFix", on)?.apply() }

    // ---- the phone's spell checker ----
    private val listener = object : SpellCheckerSession.SpellCheckerSessionListener {
        override fun onGetSuggestions(results: Array<out SuggestionsInfo>?) { main.post { results?.forEach { got(it) } } }
        override fun onGetSentenceSuggestions(results: Array<out SentenceSuggestionsInfo>?) {
            main.post { results?.forEach { r -> if (r.suggestionsCount > 0) got(r.getSuggestionsInfoAt(0)) } }
        }
    }
    private fun got(info: SuggestionsInfo?) {
        if (info == null || pending.isEmpty()) return
        val p = pending.firstOrNull { it.id == info.cookie } ?: pending[0]
        pending.remove(p)
        val list = (0 until info.suggestionsCount).map { info.getSuggestionAt(it) }
        val v = Verdict((info.suggestionsAttributes and SuggestionsInfo.RESULT_ATTR_LOOKS_LIKE_TYPO) != 0, list)
        cache[p.word] = v
        p.cb(v)
    }
    private fun session(): SpellCheckerSession? {
        if (session != null || triedSession) return session
        triedSession = true
        try {
            val tsm = appCtx?.getSystemService(Context.TEXT_SERVICES_MANAGER_SERVICE) as? TextServicesManager
            session = tsm?.newSpellCheckerSession(null, Locale.ENGLISH, listener, false)
        } catch (e: Throwable) { session = null }
        return session
    }
    private fun english() = Voice.lang.startsWith("en")
    private fun active() = english() && (fake != null || session() != null)

    /** Asks about one word. The answer comes later on the main thread; null means there is no spell checker. */
    private fun lookup(word: String, cb: (Verdict?) -> Unit) {
        fake?.let { f -> val v = Verdict(f.containsKey(word.lowercase()), f[word.lowercase()] ?: emptyList()); main.post { cb(v) }; return }
        cache[word]?.let { v -> main.post { cb(v) }; return }
        val s = session() ?: run { main.post { cb(null) }; return }
        val now = System.currentTimeMillis(); pending.removeAll { now - it.at > 3000 }
        val id = nextId++; pending.add(Pending(id, word, now, cb))
        try { @Suppress("DEPRECATION") s.getSentenceSuggestions(arrayOf(TextInfo(word, id, id)), 5) } catch (e: Throwable) { pending.removeAll { it.id == id }; main.post { cb(null) } }
    }

    // ---- the chat box ----
    private fun keepSet(): Set<String> = if (sessionKeep.isEmpty()) keep else keep + sessionKeep
    fun cur(): TextFieldValue = if (value.text == S.input) value else TextFieldValue(S.input, TextRange(S.input.length))
    private fun setValue(v: TextFieldValue) { value = v; S.input = v.text }
    private val refreshRun = Runnable { refresh() }
    private val noticeRun = Runnable { notice = null; refresh() }

    /** Every edit of the chat box comes through here. Returns the value the box should show (the same one, or the old word put back after Backspace). */
    fun onChange(old: TextFieldValue, nv: TextFieldValue): TextFieldValue {
        edits++
        val f = fix; fix = null
        if (f != null && SpellLogic.isUndoBackspace(f, old.text, old.selection.start, nv.text, nv.selection.start)) {
            sessionKeep.add(f.orig.lowercase()); main.removeCallbacks(noticeRun); notice = null
            val t = SpellLogic.undoneText(f); val back = TextFieldValue(t, TextRange(SpellLogic.undoneCaret(f)))
            paste.edit(f.start, old.text.length, t.length)
            main.post { refresh() }
            return back
        }
        val caret = nv.selection.start
        paste.edit(caret - (nv.text.length - old.text.length), old.text.length, nv.text.length)
        if (nv.text.isEmpty()) { notice = null; main.removeCallbacks(noticeRun) }
        if (autoOn && nv.composition == null && nv.selection.collapsed) {
            val t = SpellLogic.justFinished(old.text, nv.text, caret, keepSet())
            if (t != null && !paste.overlaps(t.start, t.end)) autoFix(nv.text, t, caret, edits)
        }
        main.removeCallbacks(refreshRun); main.postDelayed(refreshRun, 300)
        return nv
    }

    private fun autoFix(text: String, t: SpellLogic.Tok, caret: Int, ver: Int) {
        val word = text.substring(t.start, t.end)
        lookup(word) { v ->
            if (v == null || !v.wrong || ver != edits || cur().text != text) return@lookup      // typed on since: the line above the box shows it instead
            val fixed = SpellLogic.sureFix(word, v.raw); if (fixed.isEmpty()) return@lookup
            val nt = SpellLogic.replaceRange(text, t.start, t.end, fixed); val nc = caret + fixed.length - (t.end - t.start)
            fix = SpellLogic.Fix(word, fixed, t.start, nc, nt)
            setValue(TextFieldValue(nt, TextRange(nc)))
            shown = null; notice = Notice(word, fixed)
            main.removeCallbacks(noticeRun); main.postDelayed(noticeRun, noticeMs)
        }
    }

    /** Looks at the last finished word and fills [shown] (the "Did you mean" line). */
    fun refresh() {
        main.removeCallbacks(refreshRun)
        val text = cur().text
        val t = if (active()) SpellLogic.lastFinished(text, keepSet()) else null
        if (t == null || paste.overlaps(t.start, t.end)) { shown = null; return }
        val word = text.substring(t.start, t.end)
        lookup(word) { v ->
            if (cur().text != text) return@lookup
            if (v == null || !v.wrong) { shown = null; return@lookup }
            val sg = SpellLogic.cleanSuggestions(word, v.raw)
            shown = Wrong(word, t.start, t.end, sg)
            notice = null
        }
    }

    fun replace(w: Wrong, repl: String) {
        val text = cur().text
        if (w.end > text.length || text.substring(w.start, w.end) != w.word) return
        val c = SpellLogic.shiftCaret(cur().selection.start, w.start, w.end, repl.length)
        fix = null; shown = null
        setValue(TextFieldValue(SpellLogic.replaceRange(text, w.start, w.end, repl), TextRange(c)))
        refresh()
    }
    fun keepWord(w: Wrong) {
        keep.add(w.word.lowercase()); prefs?.edit()?.putStringSet("spellKeep", HashSet(keep.toList().takeLast(500)))?.apply()
        shown = null; refresh()
    }
    /** The Undo button of the "Changed ..." line. */
    fun undo() {
        val f = fix ?: return
        if (cur().text != f.value) return
        sessionKeep.add(f.orig.lowercase()); fix = null; main.removeCallbacks(noticeRun); notice = null
        setValue(TextFieldValue(SpellLogic.undoneText(f), TextRange(SpellLogic.undoneCaret(f))))
        refresh()
    }
    fun canUndo() = fix?.let { cur().text == it.value } == true

    /** Send was tapped: fix the last word first (same rules as while typing), then [go]. Waits at most a moment for the phone. */
    fun beforeSend(go: () -> Unit) {
        var done = false
        fun once() { if (!done) { done = true; main.removeCallbacks(refreshRun); shown = null; notice = null; fix = null; go() } }
        if (!autoOn || !active()) { once(); return }
        val text = cur().text; val end = text.trimEnd().length
        if (end == 0 || cur().selection.start < end) { once(); return }
        val t = SpellLogic.tokens(text.substring(0, end)).lastOrNull()
        if (t == null || end - t.end > 3 || SpellLogic.skip(text, t.start, t.end, keepSet()) || paste.overlaps(t.start, t.end)) { once(); return }
        val word = text.substring(t.start, t.end)
        lookup(word) { v ->
            if (!done && v != null && v.wrong && cur().text == text) {
                val fixed = SpellLogic.sureFix(word, v.raw)
                if (fixed.isNotEmpty()) setValue(TextFieldValue(SpellLogic.replaceRange(text, t.start, t.end, fixed), TextRange(text.length + fixed.length - word.length)))
            }
            once()
        }
        main.postDelayed({ once() }, 700)
    }
}
