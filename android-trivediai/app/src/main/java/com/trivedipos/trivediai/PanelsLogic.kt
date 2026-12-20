package com.trivedipos.trivediai

import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.math.MathContext
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/*
 * The plain-Kotlin part of the busy gauge, the Scheduled panel, the Memory panel and the charts (Dec 20 2026).
 * Nothing here touches the screen or the phone, so it is tested on the build machine (app/src/test/.../PanelsLogicTest.kt).
 * Same rules as the website: cloud/site/ai/gauge.js, app.js (Scheduled), memory.js and charts.js.
 */

private fun JSONObject.dbl(k: String): Double? = if (has(k) && !isNull(k)) optDouble(k).takeIf { it.isFinite() } else null
private fun JSONObject.str(k: String): String = if (has(k) && !isNull(k)) optString(k, "") else ""

// ---------------------------------------------------------------- the busy gauge (GET /api/tai/load)
class LoadJob(val kind: String, val mine: Boolean, val state: String, val left: Int?)
class LoadInfo(
    val online: Boolean, val state: String, val busy: Int, val max: Int, val waiting: Int, val place: Int?,
    val cpu: Double?, val gpu: Double?, val memUsedGB: Double?, val memTotalGB: Double?, val model: String?, val jobs: List<LoadJob>, val unknown: Boolean,
)

object LoadLogic {
    val WORD = mapOf("free" to "Free", "busy" to "Busy", "full" to "Full", "off" to "Off")
    val KIND = mapOf("chat" to "Chat answer", "image" to "Picture being made", "video" to "Video being made", "ad" to "Ad being made", "doc" to "Document being made",
        "build" to "Website build", "browser" to "Browser helper", "files" to "Files helper")

    /** The answer of /api/tai/load. null (no answer, or the Mac cannot be reached) counts as "Off", like the website. */
    fun parse(j: JSONObject?): LoadInfo {
        if (j == null || (j.has("online") && !j.optBoolean("online"))) return LoadInfo(false, "off", 0, 3, 0, null, null, null, null, null, null, emptyList(), false)
        val st = j.str("state").let { if (it in listOf("free", "busy", "full")) it else "free" }
        val jobs = ArrayList<LoadJob>()
        j.optJSONArray("jobs")?.let { a -> for (i in 0 until a.length()) { val o = a.optJSONObject(i) ?: continue; val k = o.str("kind"); if (k !in KIND) continue
            jobs.add(LoadJob(k, o.optBoolean("mine"), if (o.str("state") == "waiting") "waiting" else "running", o.dbl("left")?.roundToInt())) } }
        return LoadInfo(true, st, max(0, j.optInt("busy", 0)), max(1, j.optInt("max", 3)), max(0, j.optInt("waiting", 0)), if (j.has("place") && !j.isNull("place")) j.optInt("place").takeIf { it > 0 } else null,
            j.dbl("cpu"), j.dbl("gpu"), j.dbl("memUsedGB"), j.dbl("memTotalGB"), j.str("model").ifEmpty { null }, jobs, j.optBoolean("unknown"))
    }
    /** The number in the ring: jobs running out of the most the Mac does at once; when nothing runs, the busier of processor and graphics. */
    fun pct(d: LoadInfo): Int {
        if (!d.online) return 0
        return if (d.busy > 0 || d.state == "full") min(100, (d.busy * 100.0 / d.max).roundToInt()) else max(d.cpu ?: 0.0, d.gpu ?: 0.0).roundToInt().coerceIn(0, 100)
    }
    fun chipText(d: LoadInfo): String = when (d.state) {
        "off" -> "Mac: Off"; "free" -> "Mac: Free"
        else -> "Mac: " + WORD[d.state] + " \u00b7 " + (if (d.state == "full") "you wait in line" else "${d.busy} of ${d.max}")
    }
    /** The short word shown in the top bar of a phone (the full text is read out by TalkBack). */
    fun shortText(d: LoadInfo) = "Mac: " + WORD[d.state]
    fun describe(d: LoadInfo) = "How busy is the AI computer: " + WORD[d.state] + (if (d.state == "busy") ", ${d.busy} of ${d.max} jobs running" else if (d.state == "full") ", you wait in line" else "")
    fun sentence(d: LoadInfo): String = when {
        !d.online -> "The Mac is off or cannot be reached right now. TrivediAI comes back by itself when it is on."
        d.unknown -> "The Mac is on, but it did not say how busy it is."
        d.state == "free" -> "Nothing is running. Answers should come right away."
        d.state == "busy" -> "${d.busy} of ${d.max} jobs running. Answers may take a little longer."
        else -> (if (d.place != null) "You are number ${d.place} in line. " else "") + "The Mac is full, so new requests wait in line."
    }
    fun timeLeft(j: LoadJob): String {
        if (j.state == "waiting") return "waiting"
        val s = j.left ?: return if (j.kind == "chat") "writing now" else "working now"
        return if (s < 60) "less than a minute left" else "about " + (s / 60.0).roundToInt() + " min left"
    }
    /** 0 = green, 1 = yellow, 2 = red (the bar colors of the website). */
    fun level(p: Int) = if (p >= 85) 2 else if (p >= 60) 1 else 0
    fun memPct(d: LoadInfo): Int? { val u = d.memUsedGB; val t = d.memTotalGB; return if (u != null && t != null && t > 0) min(100, (u / t * 100).roundToInt()) else null }
    fun note(d: LoadInfo) = if (d.model != null) "Model loaded now: ${d.model}. Switching to another model takes about 20 seconds the first time." else "No chat model is loaded right now. The first answer takes a little longer while one loads."
}

// ---------------------------------------------------------------- scheduled tasks (/api/tai/sched*)
class SchedTask(
    val id: String, val prompt: String, val whenText: String, val tz: String, val chat: String, val paused: Boolean,
    val next: Long, val last: Long, val note: String, val running: Boolean, val finished: Boolean,
)

object SchedLogic {
    fun task(o: JSONObject) = SchedTask(o.str("id"), o.str("prompt"), o.str("when"), o.str("tz"), o.str("chat"), o.optBoolean("paused"), o.optLong("next"), o.optLong("last"),
        o.str("note"), o.optBoolean("running"), o.optBoolean("finished"))
    fun tasks(j: JSONObject): List<SchedTask> = j.optJSONArray("tasks")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(::task) } } ?: emptyList()
    fun unread(j: JSONObject): Set<String> = j.optJSONArray("unread")?.let { a -> (0 until a.length()).map { a.optString(it) }.toSet() } ?: emptySet()
    /** "Tue, Dec 22, 7:00 AM" in the task's own time zone. */
    fun whenTxt(ms: Long, tz: String): String {
        val f = SimpleDateFormat("EEE, MMM d, h:mm a", Locale.US)
        f.timeZone = if (tz.isNotEmpty()) TimeZone.getTimeZone(tz) else TimeZone.getDefault()
        return f.format(java.util.Date(ms))
    }
    fun status(t: SchedTask): String = when {
        t.running -> "Running now\u2026"
        t.paused -> "Paused"
        t.finished -> "Done" + if (t.last > 0) " \u00b7 " + whenTxt(t.last, t.tz) else ""
        t.next > 0 -> "Next: " + whenTxt(t.next, t.tz)
        else -> ""
    }
    /** The line under a task in the panel: status, and the server's note ("Missed ...") when it matters. */
    fun statusLine(t: SchedTask): String = status(t) + if (t.note.isNotEmpty() && !t.finished) (if (status(t).isEmpty()) "" else " \u00b7 ") + t.note else ""
    fun active(l: List<SchedTask>) = l.count { !it.paused && !it.finished }
    /** What the AI chose to schedule (the "schedule" part of an answer) as the body for POST /api/tai/sched, or null if it is unusable. */
    fun fromAi(s: JSONObject?, tz: String, chat: String, proj: String, model: String): JSONObject? {
        if (s == null || s.str("prompt").isBlank() || s.str("repeat").isBlank() || s.str("time").isBlank()) return null
        return JSONObject().put("prompt", s.str("prompt")).put("repeat", s.str("repeat")).put("time", s.str("time")).put("day", s.str("day")).put("date", s.str("date"))
            .put("tz", tz).put("chat", chat).put("proj", proj).put("model", model)
    }
}

// ---------------------------------------------------------------- memory (/api/tai/memory*)
class MemFact(val id: String, val fact: String)
class MemState(val on: Boolean, val max: Int, val facts: List<MemFact>)
class MemChip(val op: String, val text: String, val ok: Boolean)

object MemLogic {
    fun parse(j: JSONObject): MemState = MemState(j.optBoolean("on", true), j.optInt("max", 100), j.optJSONArray("facts")?.let { a ->
        (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let { o -> MemFact(o.str("id"), o.str("fact")) } } } ?: emptyList())
    /** The small chips under an answer: what the AI saved or forgot (the "mem" list of the answer), or why it did not. */
    fun chips(m: JSONObject): List<MemChip> = m.optJSONArray("mem")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { x ->
        when (x.str("op")) {
            "remember" -> MemChip("remember", "Remembered: " + x.str("fact"), true)
            "forget" -> MemChip("forget", "Forgot: " + x.str("fact"), true)
            else -> MemChip("refused", "Not saved: " + x.str("why").ifEmpty { "I could not keep that." }, false)
        } } } ?: emptyList()
}

// ---------------------------------------------------------------- charts (the ```chart block, same JSON as charts.js)
class Series(val name: String, val values: List<Double>)
class ChartSpec(val type: String, val title: String, val labels: List<String>, val series: List<Series>)
class Scale(val lo: Double, val hi: Double, val ticks: List<Double>)

object ChartLogic {
    const val MAX_LABELS = 30
    const val MAX_SERIES = 6
    /** 640 x 360 is the size the website draws; the picture is made twice as big. */
    const val W = 640; const val H = 360

    private fun num(v: Any?): Double? = when (v) {
        is Number -> v.toDouble().takeIf { it.isFinite() }
        is String -> if (v.isBlank()) null else v.replace(Regex("[$,%\\s]"), "").toDoubleOrNull()?.takeIf { it.isFinite() }
        else -> null
    }
    private fun text(v: Any?, n: Int): String = (if (v == null || v == JSONObject.NULL) "" else v.toString()).take(n)

    /** A clean chart, or null when the block is not a usable chart (the answer then shows the raw block). */
    fun parse(code: String): ChartSpec? {
        val j = try { JSONObject(code.trim()) } catch (e: Exception) { return null }
        val type = j.optString("type", "").lowercase(); if (type !in listOf("bar", "line", "pie")) return null
        val la = j.optJSONArray("labels") ?: return null; if (la.length() == 0 || la.length() > MAX_LABELS) return null
        val sa = j.optJSONArray("series") ?: return null; if (sa.length() == 0 || sa.length() > MAX_SERIES) return null
        val labels = (0 until la.length()).map { text(la.opt(it), 40) }
        val series = ArrayList<Series>()
        for (i in 0 until (if (type == "pie") 1 else sa.length())) {
            val s = sa.optJSONObject(i) ?: return null
            val va = s.optJSONArray("values") ?: return null; if (va.length() != labels.size) return null
            val values = (0 until va.length()).map { num(va.opt(it)) ?: return null }
            series.add(Series(text(s.opt("name"), 40).ifEmpty { "Series " + (series.size + 1) }, values))
        }
        if (type == "pie" && (series[0].values.any { it < 0 } || series[0].values.none { it > 0 })) return null
        return ChartSpec(type, text(j.opt("title"), 100), labels, series)
    }

    /** "Nice" axis steps that include zero (5 steps or so). */
    fun scale(min0: Double, max0: Double): Scale {
        val mn = min(0.0, min0); var mx = max(0.0, max0); if (mn == mx) mx = mn + 1
        val raw = (mx - mn) / 5; val p = 10.0.pow(floor(log10(raw))); val f = raw / p
        val step = (if (f <= 1) 1.0 else if (f <= 2) 2.0 else if (f <= 5) 5.0 else 10.0) * p
        val lo = floor(mn / step) * step; val hi = ceil(mx / step) * step
        val ticks = ArrayList<Double>(); var v = lo; var k = 0
        while (v <= hi + step / 2 && k < 50) { ticks.add(BigDecimal(v).round(MathContext(12)).toDouble()); k++; v = lo + k * step }
        return Scale(lo, hi, ticks)
    }
    private fun trim(d: Double) = BigDecimal(d).round(MathContext(3)).stripTrailingZeros().toPlainString()
    private val us = DecimalFormatSymbols(Locale.US)
    /** Short numbers for the axis: 1.2M, 12,345, 3.5. */
    fun fmt(n: Double): String {
        val a = abs(n)
        return when {
            a >= 1e9 -> trim(n / 1e9) + "B"
            a >= 1e6 -> trim(n / 1e6) + "M"
            a >= 1e4 -> DecimalFormat("#,##0", us).format(Math.round(n))
            else -> BigDecimal(n).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString().let { if (it == "-0") "0" else it }
        }
    }
    /** The whole number with thousands separators, up to 2 decimals (the tooltip of the website). */
    fun full(n: Double): String = DecimalFormat(if (n == Math.rint(n)) "#,##0" else "#,##0.##", us).format(n)
    /** A value as the plain number in a CSV file: 1200, not 1200.0. */
    fun plain(n: Double): String = if (n == Math.rint(n) && abs(n) < 1e15) n.toLong().toString() else n.toString()
    /** Shares of a pie (0 for zero or minus values). */
    fun shares(values: List<Double>): List<Double> { val t = values.sumOf { if (it > 0) it else 0.0 }; return values.map { if (it > 0 && t > 0) it / t else 0.0 } }
    fun csv(s: ChartSpec): String {
        fun q(v: String) = if (Regex("[\",\\n\\r]").containsMatchIn(v)) "\"" + v.replace("\"", "\"\"") + "\"" else v
        val rows = ArrayList<List<String>>()
        rows.add(listOf(if (s.type == "pie") "Item" else "Label") + s.series.map { it.name })
        s.labels.forEachIndexed { i, l -> rows.add(listOf(l) + s.series.map { plain(it.values[i]) }) }
        return rows.joinToString("\r\n") { r -> r.joinToString(",") { q(it) } } + "\r\n"
    }
    fun fileSlug(title: String): String = title.ifEmpty { "chart" }.replace(Regex("[^\\w\\- ]+"), " ").trim().replace(Regex("\\s+"), "-").take(50).ifEmpty { "chart" }
}
