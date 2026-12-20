package com.trivedipos.trivediai

/**
 * The thinking part of TrivediAI's spelling help on Android (Dec 20 2026), the same rules as the website's cloud/site/ai/spell.js.
 * Nothing here touches Android, so it is tested on a plain computer (app/src/test/.../SpellLogicTest.kt).
 * Spell.kt does the Android part (the phone's own spell checker and the chat box).
 */
object SpellLogic {
    /** Words that are never flagged: the owner's own words, short chat words, a few Hindi / Gujarati words typed in English letters. */
    val OWN: Set<String> = ("trivediai trivedi trivedipos unifi ubiquiti protect ollama qwen pdfstudio draftstudio evansville onelife econolodge ledgerdesk ledger phonevault flyfast roku hindi gujarati " +
        "wifi ok okay lol pls plz thx thanx tho gonna wanna gotta yeah yep yup nope hmm hm umm btw fyi asap etc vs app apps email emails online website websites login logins signin signup username " +
        "config repo github nvidia deepseek chatgpt claude anthropic android iphone ipad macbook webhook api llm pms pos ota ssid vpn dns html css json javascript nodejs npm " +
        "kem cho chho majama chhe nathi hoon aap kaise kya hai nahi nahin theek thik bhai kaam karo bolo aaj kal abhi mujhe tum hum kuch bahut accha acha namaste dhanyavad shukriya " +
        "wi-fi desk").split(Regex("\\s+")).filter { it.isNotEmpty() }.toSet()

    /** Typos so common that we fix them even at 3 letters. */
    val SHORT: Map<String, String> = mapOf("teh" to "the", "adn" to "and", "waht" to "what", "hte" to "the", "taht" to "that", "thier" to "their", "jsut" to "just", "yuo" to "you", "nto" to "not", "fro" to "for")

    const val DELIMS = " .,!?;:"
    /** A change that adds more than this many letters at once is pasted text and is left alone. */
    const val PASTE_MIN = 4

    data class Tok(val start: Int, val end: Int)

    private val LEAD = Regex("^[(\"'\u201c\u2018\\[{<*_`\\-]+")
    private val TRAIL = Regex("[)\"'\u201d\u2019\\]}>.,!?;:*_`\u2026\\-]+$")

    /** How b differs from a by ONE change: "ins" "del" "sub" "swap", or "" when it is the same or more than one change. */
    fun oneEdit(a: String, b: String): String {
        if (a == b) return ""
        val la = a.length; val lb = b.length
        if (Math.abs(la - lb) > 1) return ""
        var i = 0
        while (i < la && i < lb && a[i] == b[i]) i++
        if (la == lb) {
            if (a.substring(i + 1) == b.substring(i + 1)) return "sub"
            if (i + 1 < la && a[i] == b[i + 1] && a[i + 1] == b[i] && a.substring(i + 2) == b.substring(i + 2)) return "swap"
            return ""
        }
        if (la < lb) return if (a.substring(i) == b.substring(i + 1)) "ins" else ""
        return if (a.substring(i + 1) == b.substring(i)) "del" else ""
    }

    /** How many single-letter changes it takes to turn a into b (a swap of two neighbours counts as one). */
    fun editDistance(a: String, b: String): Int {
        val d = Array(a.length + 1) { IntArray(b.length + 1) }
        for (i in 0..a.length) d[i][0] = i
        for (j in 0..b.length) d[0][j] = j
        for (i in 1..a.length) for (j in 1..b.length) {
            val c = if (a[i - 1] == b[j - 1]) 0 else 1
            d[i][j] = minOf(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
            if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1]) d[i][j] = minOf(d[i][j], d[i - 2][j - 2] + 1)
        }
        return d[a.length][b.length]
    }

    /** Every word (without the commas and quotes round it) with its place in the text. Web addresses, e-mails and paths are left out. */
    fun tokens(text: String): List<Tok> {
        val out = ArrayList<Tok>()
        for (m in Regex("\\S+").findAll(text)) {
            val t = m.value
            val a = LEAD.find(t)?.value?.length ?: 0
            val b = t.length - (TRAIL.find(t.substring(a))?.value?.length ?: 0)
            if (t.contains('/') || t.contains('@') || t.contains("://") || t.contains('\\')) continue
            if (b > a) out.add(Tok(m.range.first + a, m.range.first + b))
        }
        return out
    }

    fun sentenceStart(text: String, at: Int): Boolean =
        Regex("(^|[.!?]|\\n)\\s*$").containsMatchIn(text.substring(0, at).replace(Regex("[\"'\u201c\u2018(\\[*_`]+$"), ""))

    /** True when this word must never be checked or changed. [keep] holds the words the owner chose to keep (lower case). */
    fun skip(text: String, s: Int, e: Int, keep: Set<String>): Boolean {
        val w = text.substring(s, e).replace('\u2019', '\'')
        if (w.length < 3 || w.any { !(it in 'A'..'Z' || it in 'a'..'z' || it == '\'') }) return true   // numbers, addresses, file names, other alphabets
        if (w.startsWith("'") || w.endsWith("'")) return true
        if (w == w.uppercase()) return true                                   // ALL CAPS (short names, codes)
        if (w.substring(1).any { it in 'A'..'Z' }) return true                // iPhone, UniFi, camelCase
        if (w[0] in 'A'..'Z' && !sentenceStart(text, s)) return true          // a name
        if (text.substring(0, s).count { it == '`' } % 2 == 1) return true    // inside `code`
        val lw = w.lowercase()
        if (lw in OWN || lw in keep) return true
        return false
    }

    /** The last word that is finished (something comes after it) and is worth checking, or null. */
    fun lastFinished(text: String, keep: Set<String>): Tok? {
        val t = tokens(text).lastOrNull { it.end < text.length } ?: return null
        return if (skip(text, t.start, t.end, keep)) null else t
    }

    /** The word a typed space or . , ! ? ; : has just finished, when [new] is [old] plus exactly that one key at the cursor. Otherwise null. */
    fun justFinished(old: String, new: String, caret: Int, keep: Set<String>): Tok? {
        if (new.length != old.length + 1 || caret < 1 || caret > new.length) return null
        val delim = caret - 1
        if (new[delim] !in DELIMS || new.removeRange(delim, caret) != old) return null
        if (caret < new.length && (new[caret].isLetterOrDigit() || new[caret] == '\'' || new[caret] == '\u2019')) return null   // the cursor is in the middle of a word
        var ts = delim
        while (ts > 0 && !new[ts - 1].isWhitespace()) ts--
        val tk = tokens(new.substring(ts, delim)).lastOrNull() ?: return null
        val s = ts + tk.start; val e = ts + tk.end
        return if (skip(new, s, e, keep)) null else Tok(s, e)
    }

    fun matchCase(orig: String, w: String): String = if (orig.isNotEmpty() && orig[0] in 'A'..'Z') w.replaceFirstChar { it.uppercase() } else w

    /** The phone's suggestions made tidy: letters only, no copies, not the same word, our own very common typos first, at most [max]. */
    fun cleanSuggestions(orig: String, raw: List<String>, max: Int = 3): List<String> {
        val lw = orig.lowercase(); val seen = HashSet<String>(); val out = ArrayList<String>()
        val capital = orig.isNotEmpty() && orig[0] in 'A'..'Z'
        fun add(x: String) {
            val k = x.lowercase()
            if (x.isEmpty() || x.any { !(it in 'A'..'Z' || it in 'a'..'z' || it == '\'') } || k in seen || k == lw) return
            seen.add(k); out.add(matchCase(orig, if (capital) k else x))
        }
        SHORT[lw]?.let { add(it) }
        raw.forEach { x -> if (capital || x.none { it in 'A'..'Z' }) add(x) }
        return out.take(max)
    }

    /** The one fix we are sure about ("" when we are not): one letter added, removed or changed, or two letters swapped, same first and last letter. */
    fun sureFix(orig: String, raw: List<String>): String {
        val lw = orig.lowercase()
        SHORT[lw]?.let { return matchCase(orig, it) }
        if (lw.length < 4) return ""
        val s = cleanSuggestions(orig, raw); if (s.isEmpty()) return ""
        val best = s[0].lowercase(); val how = oneEdit(lw, best)
        if (how.isEmpty() || best[0] != lw[0] || best.last() != lw.last()) return ""
        val others = raw.filter { x -> val k = x.lowercase(); k != best && oneEdit(lw, k).isNotEmpty() }
        if (others.isNotEmpty() && how != "swap") return ""        // two possible fixes: ask, do not guess
        return s[0]
    }

    /** Text with [s,e) replaced. */
    fun replaceRange(text: String, s: Int, e: Int, repl: String) = text.substring(0, s) + repl + text.substring(e)
    /** Where the cursor goes after [s,e) became [newLen] letters long. */
    fun shiftCaret(caret: Int, s: Int, e: Int, newLen: Int): Int = if (caret >= e) caret + newLen - (e - s) else if (caret > s) s + newLen else caret

    /** What the last automatic fix did, so that one Backspace right after it can put the old word back. */
    data class Fix(val orig: String, val fixed: String, val start: Int, val caret: Int, val value: String)

    /**
     * True when going from [old] to [new] is a single Backspace pressed right after the fix (same text as the fix left,
     * the cursor right behind the key that finished the word, and that one key deleted).
     */
    fun isUndoBackspace(fix: Fix?, old: String, oldCaret: Int, new: String, newCaret: Int): Boolean =
        fix != null && old == fix.value && oldCaret == fix.caret && new == old.removeRange(fix.caret - 1, fix.caret) && newCaret == fix.caret - 1

    /** The text after the undo: the old word is back, and the key that finished the word stays. */
    fun undoneText(fix: Fix): String = replaceRange(fix.value, fix.start, fix.start + fix.fixed.length, fix.orig)
    fun undoneCaret(fix: Fix): Int = fix.caret + fix.orig.length - fix.fixed.length

    /** Remembers which part of the text was pasted, so it is never touched. */
    class PasteTracker {
        var s = -1; var e = -1
        fun overlaps(a: Int, b: Int) = s >= 0 && a < e && b > s
        /** Call for every edit: [at] is where it happened, [oldLen]/[newLen] the sizes of the text before and after. */
        fun edit(at: Int, oldLen: Int, newLen: Int) {
            val delta = newLen - oldLen
            if (newLen == 0) { s = -1; e = -1; return }
            if (delta >= PASTE_MIN) { s = at; e = at + delta; return }
            if (s < 0) return
            if (at <= s) { s += delta; e += delta } else if (at < e) e += delta
            if (s < 0) s = 0
            if (e <= s) { s = -1; e = -1 }
        }
    }
}
