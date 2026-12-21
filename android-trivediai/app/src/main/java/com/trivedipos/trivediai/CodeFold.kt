package com.trivedipos.trivediai

/**
 * Folded code (Dec 21 2026, the same rules and words as the website: codeKind / md() in cloud/site/ai/app.js): a code block of
 * FOLD_LINES lines or more is one small dark card; the code shows only after "Show code", or with "Show code in answers" on.
 * Plain logic only, so it is tested without a phone (CodeFoldTest.kt). The cards themselves are in CodeCards.kt.
 */
class CodeInfo(val title: String, val lang: String, val ext: String, val page: Boolean)

sealed class CodeView {
    /** A short snippet: the code box, as before. */
    object Box : CodeView()
    /** A long block: the folded card. */
    class Card(val info: CodeInfo) : CodeView()
    /** Plain code still being written. */
    class Writing(val info: CodeInfo) : CodeView()
    /** A page or a file still being written. */
    class Working(val title: String, val hint: String) : CodeView()
}

object CodeFold {
    const val FOLD_LINES = 8
    private val pageTag = Regex("<(html|body)[\\s>]", RegexOption.IGNORE_CASE)
    private val fileHead = Regex("^(document|sheet|pdfedit|webpage|html?|csv|xlsx|doc)\\b\\s*(.*)$", RegexOption.IGNORE_CASE)
    private val htmlName = Regex("\\.html?\\s*$", RegexOption.IGNORE_CASE)

    /** The block without the one line break at its end. */
    fun trimmed(code: String) = code.removeSuffix("\n")
    fun lineCount(code: String): Int = trimmed(code).let { if (it.isEmpty()) 0 else it.count { c -> c == '\n' } + 1 }
    fun linesWord(n: Int) = "$n line" + (if (n == 1) "" else "s")

    /** The block's first line (after ```) and its text: what to call it, and the file ending for Download. */
    fun info(head: String, code: String): CodeInfo {
        val l = head.trim().split(Regex("\\s+")).first().lowercase()
        if (l == "html" || l == "htm" || l == "webpage" || (l.isEmpty() && pageTag.containsMatchIn(code)))
            return CodeInfo("Website code", "HTML", ".html", pageTag.containsMatchIn(code) || l == "webpage")
        val k = when (l) { "css" -> "CSS" to ".css"; "js", "javascript", "jsx" -> "JavaScript" to ".js"; "py", "python" -> "Python" to ".py"; else -> null }
        if (k != null) return CodeInfo(k.first + " code", k.first, k.second, false)
        if (l == "text" || l == "txt") return CodeInfo("Text", "", ".txt", false)
        return CodeInfo("Code", l.take(20), ".txt", false)
    }

    /** The grey words after the card's bold title, for example " · HTML · 48 lines". */
    fun detail(info: CodeInfo, lines: Int) = (if (info.lang.isNotEmpty() && !info.title.startsWith(info.lang)) " · " + info.lang else "") + " · " + linesWord(lines)
    fun writingTitle(lines: Int) = "Writing code… about " + linesWord(lines) + " so far"
    fun fileName(info: CodeInfo) = if (info.ext == ".html") "website.html" else "code" + info.ext
    fun downloadLabel(info: CodeInfo) = if (info.ext == ".html") "Download .html" else "Download"
    fun shareLabel(info: CodeInfo) = if (info.ext == ".html") "Share .html" else "Share"

    /** How one code block is shown. closed: its ending ``` has arrived. live: the answer is still being written. */
    fun view(head: String, code: String, closed: Boolean, live: Boolean, showCode: Boolean): CodeView {
        val n = lineCount(code)
        if (live && !closed) {
            val fm = fileHead.find(head.trim())
            if (fm != null) {
                val k = fm.groupValues[1].lowercase(); val name = fm.groupValues[2].trim()
                val file = k == "html" || k == "htm" || k == "webpage" || (k == "document" && htmlName.containsMatchIn(name))
                if (!(file && showCode)) return CodeView.Working(if (file) "Building your page" else "Writing your file",
                    (if (name.isNotEmpty()) "$name · " else "") + (if (file) "Writing code… " else "") + "about " + linesWord(n) + " so far")
            }
            if (!showCode && n >= FOLD_LINES && !head.trim().equals("chart", true)) return CodeView.Writing(info(head, code))
        }
        return if (n >= FOLD_LINES) CodeView.Card(info(head, code)) else CodeView.Box
    }

    /** Is the code of a card showing? What the person tapped by hand wins over the setting. */
    fun isOpen(byHand: Boolean?, showCode: Boolean) = byHand ?: showCode
    fun key(code: String) = code.length.toString() + ":" + code.hashCode()

    /** The words Listen reads: no code blocks (also one that was never closed) and no Markdown marks. */
    fun speakable(text: String) = text.replace(Regex("```[\\s\\S]*?(```|$)"), " ").replace(Regex("[*#`>_|]"), "").replace(Regex("\\s+"), " ").trim()
}
