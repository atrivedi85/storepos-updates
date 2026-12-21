package com.trivedipos.trivediai

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.ClickableText
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Answers are written in Markdown. This turns them into phone text: headings, lists, tables, quotes, code with Copy (long code
 *  folded, see CodeFold.kt), and the file cards (document, sheet, pdfedit) the same way the website does. */
sealed class Blk {
    class Para(val text: String) : Blk()
    class Head(val text: String, val level: Int) : Blk()
    class Items(val items: List<String>, val ordered: Boolean, val start: Int) : Blk()
    class Quote(val text: String) : Blk()
    /** head: the whole first line after ```; closed: the ending ``` has arrived. */
    class Code(val lang: String, val code: String, val head: String = lang, val closed: Boolean = true) : Blk()
    class Table(val rows: List<List<String>>) : Blk()
    class File(val kind: String, val name: String, val body: String) : Blk()
    object Rule : Blk()
}

object Md {
    private val fence = Regex("^\\s*```(.*)$")
    private val fileHead = Regex("^(document|sheet|pdfedit|webpage)\\b\\s*(.*)$", RegexOption.IGNORE_CASE)
    /** A whole page (not a snippet): the same test as the website's isPage. */
    fun isPage(c: String) = c.length > 300 && Regex("^\\s*(<!doctype\\s+html|<html[\\s>])", RegexOption.IGNORE_CASE).containsMatchIn(c) && Regex("</html>\\s*$", RegexOption.IGNORE_CASE).containsMatchIn(c)
    /** A closed code block that is a file card (document, sheet, pdfedit, web page), or null for plain code. A web page is
     *  ```webpage name, a ```document named *.html, or a whole page in a plain ```html block. */
    fun asFile(head: String, body: String, closed: Boolean): Blk.File? {
        if (!closed) return null
        val fm = fileHead.find(head)
        if (fm != null) {
            val kind = fm.groupValues[1].lowercase(); val name = fm.groupValues[2].trim()
            return if (kind == "webpage" || (kind == "document" && Regex("\\.html?\\s*$", RegexOption.IGNORE_CASE).containsMatchIn(name))) Blk.File("webpage", name, body) else Blk.File(kind, name, body)
        }
        if (Regex("^html?$", RegexOption.IGNORE_CASE).matches(head) && isPage(body)) return Blk.File("webpage", "website.html", body)
        return null
    }
    /** Every web page in an answer, in order. */
    fun pages(text: String): List<Blk.File> = parse(text).filterIsInstance<Blk.File>().filter { it.kind == "webpage" }
    /** The answer with each web page cut out and replaced by a short note (older versions need not be sent again). */
    fun withoutPages(text: String): String {
        val lines = text.split('\n'); val out = ArrayList<String>(); var i = 0
        while (i < lines.size) {
            val f = fence.find(lines[i])
            if (f == null) { out.add(lines[i]); i++; continue }
            val start = i; val head = f.groupValues[1].trim(); val body = ArrayList<String>(); i++; var closed = false
            while (i < lines.size) { if (lines[i].trim().startsWith("```")) { closed = true; i++; break }; body.add(lines[i]); i++ }
            val file = asFile(head, body.joinToString("\n"), closed)
            if (file != null && file.kind == "webpage") out.add("[A web page named " + file.name.ifEmpty { "website.html" } + " was shown here. The latest version of it is sent with the person's message.]")
            else for (k in start until i) out.add(lines[k])
        }
        return out.joinToString("\n")
    }
    fun parse(text: String): List<Blk> {
        val out = ArrayList<Blk>(); val lines = text.split('\n'); var i = 0
        val para = ArrayList<String>()
        fun endP() { if (para.isNotEmpty()) { out.add(Blk.Para(para.joinToString("\n"))); para.clear() } }
        while (i < lines.size) {
            val l = lines[i]
            val f = fence.find(l)
            if (f != null) {
                endP(); val head = f.groupValues[1].trim(); val body = ArrayList<String>(); i++; var closed = false
                while (i < lines.size) { if (lines[i].trim().startsWith("```")) { closed = true; i++; break }; body.add(lines[i]); i++ }
                val file = asFile(head, body.joinToString("\n"), closed)
                if (file != null) out.add(file) else out.add(Blk.Code(head.take(20), body.joinToString("\n"), head, closed))
                continue
            }
            val t = l.trim()
            when {
                t.isEmpty() -> endP()
                Regex("^#{1,6}\\s+").containsMatchIn(t) -> { endP(); val lv = t.takeWhile { it == '#' }.length; out.add(Blk.Head(t.drop(lv).trim(), lv)) }
                Regex("^(-{3,}|\\*{3,}|_{3,})$").matches(t) -> { endP(); out.add(Blk.Rule) }
                t.startsWith(">") -> { endP(); val q = ArrayList<String>(); while (i < lines.size && lines[i].trim().startsWith(">")) { q.add(lines[i].trim().removePrefix(">").trim()); i++ }; out.add(Blk.Quote(q.joinToString("\n"))); continue }
                t.startsWith("|") && i + 1 < lines.size && Regex("^\\|?\\s*:?-{2,}").containsMatchIn(lines[i + 1].trim()) -> {
                    endP(); val rows = ArrayList<List<String>>()
                    while (i < lines.size && lines[i].trim().startsWith("|")) {
                        val r = lines[i].trim().trim('|').split('|').map { it.trim() }
                        if (!r.all { Regex("^:?-{2,}:?$").matches(it) }) rows.add(r); i++
                    }
                    out.add(Blk.Table(rows)); continue
                }
                Regex("^[-*•+]\\s+").containsMatchIn(t) || Regex("^\\d+[.)]\\s+").containsMatchIn(t) -> {
                    endP(); val ord = Regex("^\\d+[.)]\\s+").containsMatchIn(t); val items = ArrayList<String>()
                    val start = if (ord) t.takeWhile { it.isDigit() }.toIntOrNull() ?: 1 else 1
                    while (i < lines.size) {
                        val x = lines[i]; val xt = x.trim()
                        val m = (if (ord) Regex("^\\d+[.)]\\s+(.*)$") else Regex("^[-*•+]\\s+(.*)$")).find(xt)
                        if (m != null && x.length - x.trimStart().length < 2) items.add(m.groupValues[1])
                        else if (xt.isNotEmpty() && items.isNotEmpty() && (x.startsWith("  ") || x.startsWith("\t"))) items[items.size - 1] = items.last() + "\n" + (Regex("^[-*•+]\\s+").replace(xt, "• "))
                        else break
                        i++
                    }
                    out.add(Blk.Items(items, ord, start)); continue
                }
                else -> para.add(t)
            }
            i++
        }
        endP(); return out
    }

    private val inlineRx = Regex("(`[^`\\n]+`)|(\\*\\*[^*\\n]+\\*\\*)|(__[^_\\n]+__)|(\\*[^*\\n]+\\*)|(\\[[^\\]\\n]+\\]\\((https?://[^)\\s]+)\\))|(https?://[^\\s<>()]+[^\\s<>().,;:!?'\"])")
    fun inline(s: String, codeBg: androidx.compose.ui.graphics.Color = T.panel): AnnotatedString = buildAnnotatedString {
        var at = 0
        for (m in inlineRx.findAll(s)) {
            append(s.substring(at, m.range.first)); val v = m.value
            when {
                m.groups[1] != null -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBg, fontSize = 14.sp)) { append(" " + v.trim('`') + " ") }
                m.groups[2] != null || m.groups[3] != null -> withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(v.drop(2).dropLast(2)) }
                m.groups[4] != null -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(v.drop(1).dropLast(1)) }
                m.groups[5] != null -> { val url = m.groups[6]!!.value; pushStringAnnotation("URL", url); withStyle(SpanStyle(color = T.go, textDecoration = TextDecoration.Underline)) { append(v.substringAfter('[').substringBefore("](")) }; pop() }
                else -> { pushStringAnnotation("URL", v); withStyle(SpanStyle(color = T.go, textDecoration = TextDecoration.Underline)) { append(v) }; pop() }
            }
            at = m.range.last + 1
        }
        append(s.substring(at))
    }
}

@Composable
fun RichText(s: String, style: TextStyle, modifier: Modifier = Modifier) {
    val uri = LocalUriHandler.current; val a = Md.inline(s)
    if (a.getStringAnnotations("URL", 0, a.length).isEmpty()) Text(a, style = style, modifier = modifier)
    else ClickableText(a, style = style, modifier = modifier) { o -> a.getStringAnnotations("URL", o, o).firstOrNull()?.let { try { uri.openUri(it.item) } catch (e: Exception) { } } }
}

@Composable
fun Markdown(text: String, live: Boolean = false, fileCard: @Composable (Blk.File) -> Unit) {
    val body = TextStyle(color = T.ink, fontSize = 16.sp, lineHeight = 24.sp)
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        for (b in Md.parse(text)) when (b) {
            is Blk.Para -> RichText(b.text, body)
            is Blk.Head -> RichText(b.text, body.copy(fontSize = if (b.level <= 1) 21.sp else if (b.level == 2) 19.sp else 17.sp, fontWeight = FontWeight.SemiBold, lineHeight = 26.sp), Modifier.padding(top = 4.dp))
            is Blk.Rule -> Box(Modifier.fillMaxWidth().padding(vertical = 4.dp).background(T.line).padding(top = 1.dp))
            is Blk.Quote -> Row(Modifier.height(IntrinsicSize.Min)) { Box(Modifier.width(3.dp).fillMaxHeight().background(T.dim)); RichText(b.text, body.copy(color = T.mut), Modifier.padding(start = 12.dp)) }
            is Blk.Items -> Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                b.items.forEachIndexed { k, it -> Row { Text(if (b.ordered) "${b.start + k}." else "•", style = body.copy(color = T.mut), modifier = Modifier.widthIn(min = 22.dp)); RichText(it, body) } }
            }
            is Blk.Code -> ChartOrCode(b, live)
            is Blk.Table -> TableBox(b.rows)
            is Blk.File -> fileCard(b)
        }
    }
}

@Composable
fun CodeBox(lang: String, code: String) {
    val clip = LocalClipboardManager.current
    Column(Modifier.fillMaxWidth().background(T.code, RoundedCornerShape(12.dp)).border(1.dp, T.line, RoundedCornerShape(12.dp))) {
        Row(Modifier.fillMaxWidth().padding(start = 14.dp, end = 4.dp, top = 2.dp)) {
            Text(lang.ifEmpty { "code" }, color = T.mut, fontSize = 13.sp, modifier = Modifier.weight(1f).padding(top = 12.dp))
            TextBtn("Copy") { clip.setText(AnnotatedString(code)); S.toast("Copied") }
        }
        Box(Modifier.horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, bottom = 14.dp)) {
            Text(code, color = T.ink, fontFamily = FontFamily.Monospace, fontSize = 13.5.sp, lineHeight = 20.sp, softWrap = false)
        }
    }
}

@Composable
fun TableBox(rows: List<List<String>>) {
    if (rows.isEmpty()) return
    val n = rows.maxOf { it.size }
    Box(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).border(1.dp, T.line, RoundedCornerShape(10.dp))) {
        Column {
            rows.forEachIndexed { r, row ->
                Row(Modifier.background(if (r == 0) T.panel else T.bg)) {
                    for (c in 0 until n) Box(Modifier.width(150.dp).padding(horizontal = 10.dp, vertical = 8.dp)) {
                        RichText(row.getOrElse(c) { "" }, TextStyle(color = T.ink, fontSize = 14.sp, lineHeight = 20.sp, fontWeight = if (r == 0) FontWeight.SemiBold else FontWeight.Normal))
                    }
                }
            }
        }
    }
}
