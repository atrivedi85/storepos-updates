package app.unasbackup

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** The things a backup copies, in the order they are shown. */
object Cats {
    val all = listOf("Photos", "Videos", "Audio", "Contacts", "Folders")
}

class CatCount(val files: Int, val bytes: Long)

/** Live counters filled in by [BackupEngine] while it works. Safe to read after any failure or cancel. */
class Tally {
    private val files = LinkedHashMap<String, Int>()
    private val bytes = LinkedHashMap<String, Long>()
    @Volatile var skipped = 0
    @Volatile var failed = 0
    @Volatile var firstError: String? = null

    /** Files other than contacts (this is the "uploaded" number of [BackupSummary]). */
    @Volatile var itemsUploaded = 0

    @Synchronized fun add(cat: String, size: Long) {
        files[cat] = (files[cat] ?: 0) + 1
        bytes[cat] = (bytes[cat] ?: 0L) + size
        if (cat != "Contacts") itemsUploaded++
    }

    @Synchronized fun cats(): Map<String, CatCount> =
        Cats.all.filter { files.containsKey(it) }.associateWith { CatCount(files[it] ?: 0, bytes[it] ?: 0L) }

    fun totalBytes(): Long = cats().values.sumOf { it.bytes }
}

object Trigger {
    const val DAILY = "daily"
    const val PHOTOS = "photos"
    const val MANUAL = "manual"
    fun label(code: String) = when (code) {
        DAILY -> "Automatic daily"
        PHOTOS -> "After new photos"
        else -> "Manual"
    }
}

object Outcome {
    const val OK = "ok"
    const val ERRORS = "errors"
    const val FAILED = "failed"
    const val CANCELLED = "cancelled"
    fun label(code: String) = when (code) {
        OK -> "Completed"
        ERRORS -> "Completed with errors"
        FAILED -> "Failed"
        else -> "Cancelled"
    }
}

/** One backup run, whatever started it. */
class RunRecord(
    val start: Long,
    val end: Long,
    val trigger: String,
    val result: String,
    val cats: Map<String, CatCount>,
    val skipped: Int,
    val failed: Int,
    val firstError: String?,
) {
    val uploaded: Int get() = cats.values.sumOf { it.files }
    val bytes: Long get() = cats.values.sumOf { it.bytes }
    fun files(cat: String) = cats[cat]?.files ?: 0

    fun toJson(): JSONObject = JSONObject().apply {
        put("s", start); put("e", end); put("t", trigger); put("r", result)
        put("c", JSONObject().also { o -> cats.forEach { (k, v) -> o.put(k, JSONArray().put(v.files).put(v.bytes)) } })
        put("sk", skipped); put("f", failed)
        if (firstError != null) put("err", firstError)
    }

    companion object {
        fun fromJson(o: JSONObject): RunRecord {
            val c = LinkedHashMap<String, CatCount>()
            val co = o.optJSONObject("c")
            if (co != null) for (k in Cats.all) {
                val a = co.optJSONArray(k) ?: continue
                c[k] = CatCount(a.optInt(0), a.optLong(1))
            }
            return RunRecord(
                o.getLong("s"), o.optLong("e", o.getLong("s")), o.optString("t", Trigger.MANUAL),
                o.optString("r", Outcome.OK), c, o.optInt("sk"), o.optInt("f"),
                if (o.has("err")) o.optString("err") else null
            )
        }
    }
}

/** The log on the phone (last 500 runs) and helpers to show it. The NAS copy is `backup-log.csv`. */
object BackupHistory {
    const val MAX = 500
    const val CSV_NAME = "backup-log.csv"
    private const val FILE = "backup-history.json"
    private var cache: List<RunRecord>? = null

    /** Runs to show: sample data in demo mode, otherwise the real log. Newest first. */
    @Synchronized
    fun load(ctx: Context): List<RunRecord> {
        if (Demo.on) return Demo.history()
        cache?.let { return it }
        val list = readFile(File(ctx.applicationContext.filesDir, FILE))
        cache = list
        return list
    }

    /** Adds a run to the phone log. Never throws, and does nothing in demo mode. */
    @Synchronized
    fun add(ctx: Context, r: RunRecord) {
        if (Demo.on) return
        try {
            val file = File(ctx.applicationContext.filesDir, FILE)
            val list = (listOf(r) + (cache ?: readFile(file))).sortedByDescending { it.start }.take(MAX)
            val arr = JSONArray()
            list.forEach { arr.put(it.toJson()) }
            val tmp = File(file.parentFile, "$FILE.tmp")
            tmp.writeText(arr.toString())
            java.nio.file.Files.move(
                tmp.toPath(), file.toPath(),
                java.nio.file.StandardCopyOption.REPLACE_EXISTING
            )
            cache = list
        } catch (_: Exception) {
            // the log must never break a backup
        }
    }

    private fun readFile(file: File): List<RunRecord> {
        if (!file.exists()) return emptyList()
        return try {
            val arr = JSONArray(file.readText())
            val out = ArrayList<RunRecord>()
            for (i in 0 until arr.length()) {
                runCatching { out += RunRecord.fromJson(arr.getJSONObject(i)) }
            }
            out.sortedByDescending { it.start }
        } catch (_: Exception) {
            // unreadable file: keep it aside (never delete) and start a fresh log
            runCatching { file.copyTo(File(file.parentFile, "$FILE.corrupt"), overwrite = true) }
            emptyList()
        }
    }

    // ---- NAS copy ----

    val CSV_HEADER = listOf(
        "start_time", "end_time", "duration_seconds", "started_by", "result", "phone",
        "photos_files", "photos_bytes", "videos_files", "videos_bytes", "audio_files", "audio_bytes",
        "contacts_files", "contacts_bytes", "folders_files", "folders_bytes",
        "total_files_uploaded", "total_bytes_uploaded", "already_backed_up", "failed", "first_error", "app_version"
    )

    private fun csvCell(s: String): String =
        if (s.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + s.replace("\"", "\"\"") + "\"" else s

    fun csvHeaderLine(): String = CSV_HEADER.joinToString(",") + "\r\n"

    fun csvLine(r: RunRecord, phone: String, appVersion: String): String {
        val f = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US)
        val cells = mutableListOf(
            f.format(Date(r.start)), f.format(Date(r.end)), ((r.end - r.start) / 1000).toString(),
            Trigger.label(r.trigger), Outcome.label(r.result), phone
        )
        for (c in listOf("Photos", "Videos", "Audio", "Contacts", "Folders")) {
            cells += r.files(c).toString(); cells += (r.cats[c]?.bytes ?: 0L).toString()
        }
        cells += r.uploaded.toString(); cells += r.bytes.toString()
        cells += r.skipped.toString(); cells += r.failed.toString(); cells += (r.firstError ?: "")
        cells += appVersion
        return cells.joinToString(",") { csvCell(it) } + "\r\n"
    }

    // ---- text helpers ----

    /** "1.2 GB", "340.0 MB" (1 decimal, 1000-based like the rest of the app). */
    fun size(b: Long): String {
        if (b < 1000) return "$b B"
        val units = listOf("KB", "MB", "GB", "TB")
        var v = b / 1000.0
        var i = 0
        while (v >= 1000 && i < units.size - 1) { v /= 1000; i++ }
        return String.format(Locale.US, "%.1f %s", v, units[i])
    }

    private fun n(count: Int, one: String, many: String) = "$count " + if (count == 1) one else many

    /** "42 photos, 3 videos" or "" when nothing was copied. */
    fun what(r: RunRecord): String {
        val parts = mutableListOf<String>()
        if (r.files("Photos") > 0) parts += n(r.files("Photos"), "photo", "photos")
        if (r.files("Videos") > 0) parts += n(r.files("Videos"), "video", "videos")
        if (r.files("Audio") > 0) parts += n(r.files("Audio"), "audio file", "audio files")
        if (r.files("Folders") > 0) parts += n(r.files("Folders"), "folder file", "folder files")
        if (r.files("Contacts") > 0) parts += "contacts"
        return parts.joinToString(", ")
    }

    /** Short line for lists: what was copied, or how it ended. */
    fun line(r: RunRecord): String {
        val w = what(r)
        return when (r.result) {
            Outcome.FAILED -> if (w.isEmpty()) "Failed" else "$w, then failed"
            Outcome.CANCELLED -> if (w.isEmpty()) "Cancelled" else "$w, then cancelled"
            Outcome.ERRORS -> (if (w.isEmpty()) "Nothing new" else w) + ", ${r.failed} failed"
            else -> if (w.isEmpty()) "Nothing new" else w
        }
    }

    /** For the "finished" notification. */
    fun notificationText(r: RunRecord): String {
        val w = what(r)
        val base = if (w.isEmpty()) "Nothing new to back up" else "$w (${size(r.bytes)})"
        return if (r.failed > 0) "$base, ${r.failed} could not be copied" else base
    }

    private fun dayStart(t: Long): Long = Calendar.getInstance().apply {
        timeInMillis = t
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis

    private fun hourOf(t: Long) = Calendar.getInstance().apply { timeInMillis = t }.get(Calendar.HOUR_OF_DAY)

    /** Whole calendar days between [t] and [now] (0 = same day). */
    fun daysAgo(t: Long, now: Long): Int = Math.round((dayStart(now) - dayStart(t)) / 86_400_000.0).toInt()

    /** "Last night", "Today", "Yesterday", "Monday" or "Nov 28" (no time). */
    fun dayLabel(t: Long, now: Long): String {
        val d = daysAgo(t, now)
        val h = hourOf(t)
        return when {
            d == 0 && h < 6 -> "Last night"
            d == 1 && h >= 18 -> "Last night"
            d == 0 -> "Today"
            d == 1 -> "Yesterday"
            d in 2..6 -> SimpleDateFormat("EEEE", Locale.getDefault()).format(Date(t))
            else -> {
                val sameYear = Calendar.getInstance().apply { timeInMillis = t }.get(Calendar.YEAR) ==
                    Calendar.getInstance().apply { timeInMillis = now }.get(Calendar.YEAR)
                SimpleDateFormat(if (sameYear) "MMM d" else "MMM d, yyyy", Locale.getDefault()).format(Date(t))
            }
        }
    }

    fun timeOf(ctx: Context, t: Long): String = android.text.format.DateFormat.getTimeFormat(ctx).format(Date(t))

    /** "Last night 2:14 AM" */
    fun whenLabel(ctx: Context, t: Long, now: Long = System.currentTimeMillis()): String =
        dayLabel(t, now) + " " + timeOf(ctx, t)

    fun fullDate(ctx: Context, t: Long): String =
        SimpleDateFormat("EEE, MMM d, yyyy", Locale.getDefault()).format(Date(t)) + " · " + timeOf(ctx, t)

    fun duration(ms: Long): String {
        val s = (ms / 1000).coerceAtLeast(0)
        return when {
            s < 60 -> "$s s"
            s < 3600 -> "${s / 60} min ${s % 60} s"
            else -> "${s / 3600} h ${(s % 3600) / 60} min"
        }
    }

    fun monthKey(t: Long): String = SimpleDateFormat("yyyy-MM", Locale.US).format(Date(t))
    fun monthTitle(t: Long): String = SimpleDateFormat("MMMM yyyy", Locale.getDefault()).format(Date(t))

    /** Runs that started in the same calendar month as [now]. */
    fun thisMonth(runs: List<RunRecord>, now: Long): List<RunRecord> =
        runs.filter { monthKey(it.start) == monthKey(now) }

    /** Fake but realistic runs for demo mode: 30 nights, a few after-new-photos runs, one with errors. */
    fun sample(now: Long): List<RunRecord> {
        val rnd = java.util.Random(7)
        val out = ArrayList<RunRecord>()
        val cal = Calendar.getInstance()
        fun at(daysBack: Int, h: Int, m: Int): Long = cal.apply {
            timeInMillis = now
            add(Calendar.DAY_OF_YEAR, -daysBack)
            set(Calendar.HOUR_OF_DAY, h); set(Calendar.MINUTE, m); set(Calendar.SECOND, 20)
        }.timeInMillis
        val first = if (at(0, 2, 14) <= now) 0 else 1
        for (i in 0 until 30) {
            val day = first + i
            val start = at(day, 2, if (i == 0) 14 else 2 + rnd.nextInt(40))
            val busy = rnd.nextInt(10)
            val photos = if (i == 0) 42 else if (busy < 2) 0 else if (busy < 8) 3 + rnd.nextInt(40) else 60 + rnd.nextInt(90)
            val videos = if (i == 0) 3 else if (photos == 0) 0 else if (rnd.nextInt(3) == 0) 1 + rnd.nextInt(5) else 0
            val cats = LinkedHashMap<String, CatCount>()
            if (photos > 0) cats["Photos"] = CatCount(photos, photos * (3_200_000L + rnd.nextInt(1_800_000)))
            if (videos > 0) cats["Videos"] = CatCount(videos, videos * (60_000_000L + rnd.nextInt(90_000_000)))
            if (i == 0) cats["Videos"] = CatCount(3, 912_000_000L)
            if (i == 0) cats["Photos"] = CatCount(42, 168_000_000L)
            if (rnd.nextInt(7) == 0) cats["Contacts"] = CatCount(1, 190_000L + rnd.nextInt(9000))
            if (rnd.nextInt(9) == 0) cats["Folders"] = CatCount(1 + rnd.nextInt(6), 2_000_000L + rnd.nextInt(30_000_000))
            val errors = i == 5
            val rec = RunRecord(
                start, start + (20_000L + (cats.values.sumOf { it.bytes } / 9_000_000L) * 1000),
                Trigger.DAILY, if (errors) Outcome.ERRORS else Outcome.OK, cats,
                skipped = 4700 + rnd.nextInt(200) - i * 3, failed = if (errors) 2 else 0,
                firstError = if (errors) "cannot open IMG_20261201_0412.jpg" else null
            )
            out += rec
        }
        for ((back, h) in listOf(3 to 18, 9 to 12, 17 to 19)) {
            val day = first + back
            val start = at(day, h, 40 + rnd.nextInt(15))
            val p = 6 + rnd.nextInt(18)
            out += RunRecord(
                start, start + 45_000L, Trigger.PHOTOS, Outcome.OK,
                linkedMapOf("Photos" to CatCount(p, p * 3_900_000L)), 4700, 0, null
            )
        }
        return out.sortedByDescending { it.start }
    }
}
