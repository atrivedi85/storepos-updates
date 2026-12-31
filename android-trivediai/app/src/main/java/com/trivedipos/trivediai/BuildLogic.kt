package com.trivedipos.trivediai

import java.io.File

/**
 * My code (Dec 30 2026): the rules of the building loop on the phone, the same loop as the Windows app (desktop-trivediai/lib/builder.js).
 * The server answers ONE action per step (write, edit, read, run, preview, delete, ask_user, done); this file does that action inside the
 * project's own folder on this device and says what to tell the AI back. Nothing is ever run or installed on a phone: only plain web page
 * files (HTML, CSS, JavaScript and a few text kinds) are kept. Pure Kotlin + java.io so every rule is unit tested (BuildLogicTest).
 */
object BuildLogic {
    const val MAX_FILE = 400_000        // letters in one file
    const val MAX_PROJECT = 1_500_000   // letters in the whole project. 1.1.3: the website's limit (logic.js MAX_PROJECT); it was 3,000,000 and then "Save to My apps" said no
    const val NEAR_PROJECT = 1_200_000  // from here on the person is told that the app is getting full
    const val MAX_FILES = 200           // files in one project
    const val MAX_STEPS = 40            // steps for one request
    const val MAX_LIST = 400            // files listed to the server (its own limit)
    const val MAX_OPEN = 40             // open files sent with a step (the server's limit)
    const val OPEN_TOTAL = 300_000      // letters of open files sent with a step (the server's limit)
    const val MAX_INLINE = 1_500_000    // letters of the one-page preview
    const val MAX_PATH = 200
    const val MAX_DEPTH = 8             // folders deep

    val ENDINGS: Set<String> = setOf("html", "htm", "css", "js", "mjs", "json", "txt", "md", "svg", "csv", "xml", "webmanifest")
    private val KEY_FILES = listOf("index.html", "style.css", "styles.css", "app.js", "script.js", "main.js", "index.js", "README.md", "manifest.webmanifest")

    const val PHONE_RUN = "Nothing was run. This is a phone or tablet: nothing can be run or installed here. Build a plain web page app instead: " +
        "HTML, CSS and JavaScript in files, no npm, no build step, no server. Then use preview to show index.html."
    const val BAD_PATH = "That file path is not allowed. Use a short path inside the project, like \"index.html\" or \"js/app.js\". " +
        "Only these kinds of files can be kept on a phone: html, htm, css, js, mjs, json, txt, md, svg, csv, xml, webmanifest."

    /** One action from the server (the fields the Mac's build_clean lets through). */
    class Action(
        val kind: String,
        val path: String = "",
        val content: String? = null,
        val find: String = "",
        val replace: String = "",
        val cmd: String = "",
        val url: String = "",
        val say: String = "",
        val answer: String = ""
    )

    /** What one action did. kind: "did", "error", "ask" or "ai". text: plain words for the person. reply: what the AI is told. end: the loop stops here. */
    class Outcome(val kind: String, val text: String, val reply: String, val failed: Boolean, val end: Boolean)

    /** What the loop remembers for one project between steps. */
    class State {
        val reads = LinkedHashSet<String>()   // files the AI asked to read: their text goes with the next step
        var preview: String? = null           // the page to show
    }

    // ---------- paths ----------
    fun safeRel(path: String): String? {
        if (path.isEmpty() || path.length > MAX_PATH) return null
        for (ch in path) { if (ch.code < 32 || ch.code == 127) return null }
        val p = path.replace('\\', '/')
        if (p.startsWith("/")) return null
        if (p.indexOf(':') >= 0) return null   // drive letters and anything like "C:"
        val parts = p.split("/")
        if (parts.size - 1 > MAX_DEPTH) return null
        for (seg in parts) {
            if (seg.isEmpty() || seg == "." || seg == "..") return null
            if (seg.startsWith(".")) return null
            if (seg.endsWith(".") || seg.endsWith(" ") || seg.startsWith(" ")) return null
            for (ch in seg) { if ("<>\"|?*".indexOf(ch) >= 0) return null }
        }
        val name = parts[parts.size - 1]
        val dot = name.lastIndexOf('.')
        if (dot <= 0) return null
        if (!ENDINGS.contains(name.substring(dot + 1).lowercase())) return null
        return parts.joinToString("/")
    }

    fun resolve(root: File, path: String): File? {
        val rel = safeRel(path) ?: return null
        return try {
            val base = root.canonicalFile
            val f = File(base, rel).canonicalFile
            if (f.path.startsWith(base.path + File.separator)) f else null
        } catch (e: Exception) { null }
    }

    private fun walk(dir: File, rel: String, depth: Int, out: MutableList<Pair<String, File>>) {
        if (depth > MAX_DEPTH + 1 || out.size >= 2000) return
        val kids = (dir.listFiles() ?: return).sortedBy { it.name }
        for (k in kids) {
            if (out.size >= 2000) return
            val r = if (rel.isEmpty()) k.name else rel + "/" + k.name
            if (k.isDirectory) walk(k, r, depth + 1, out) else if (k.isFile) out.add(Pair(r, k))
        }
    }
    private fun all(root: File): List<Pair<String, File>> { val out = ArrayList<Pair<String, File>>(); walk(root, "", 0, out); return out }

    /** The project's files (path, size), sorted, at most 400. Only files this app could have made are listed. */
    fun listFiles(root: File): List<Pair<String, Long>> =
        all(root).filter { safeRel(it.first) == it.first && resolve(root, it.first) != null }
            .map { Pair(it.first, it.second.length()) }.sortedBy { it.first }.take(MAX_LIST)

    private fun readText(root: File, rel: String): String? {
        val f = resolve(root, rel) ?: return null
        return try {
            if (!f.isFile || f.length() > MAX_FILE.toLong() * 4L) null
            else { val t = f.readText(); if (t.length > MAX_FILE) null else t }
        } catch (e: Exception) { null }
    }

    /** The text of the files that go with the next step: the ones the AI asked to read, then the usual main files, within the server's limits. */
    fun openFiles(root: File, state: State, files: List<Pair<String, Long>>): LinkedHashMap<String, String> {
        val have = files.map { it.first }.toSet()
        val want = state.reads.filter { have.contains(it) }
        val key = KEY_FILES.filter { have.contains(it) && !want.contains(it) }
        val open = LinkedHashMap<String, String>()
        var total = 0
        for (rel in want + key) {
            if (open.size >= MAX_OPEN) break
            val t = readText(root, rel) ?: continue
            if (total + t.length > OPEN_TOTAL) { if (want.contains(rel)) continue else break }
            open[rel] = t
            total += t.length
        }
        state.reads.clear()
        return open
    }

    // ---------- how big a project may be (1.1.3: one limit, the website's, and said early) ----------
    const val TOO_BIG = "The project would be too big (over 1,500,000 letters). Make the files smaller."
    const val NOT_ADDED = "The last change was not made: it would take this app over 1,500,000 letters, the most one app can hold. What you had is kept. Ask the AI to make the app smaller first."

    private fun letters(f: File): Long = try { if (f.length() > MAX_FILE.toLong() * 16L) f.length() else f.readText().length.toLong() } catch (e: Exception) { f.length() }
    /** Letters in the whole project, counted as the website counts them (a Gujarati letter is 3 bytes but 1 letter). A small project is not read: its bytes are enough to know. */
    fun projectLetters(root: File, skip: String? = null, enough: Long = NEAR_PROJECT.toLong()): Long {
        val files = all(root).filter { it.first != skip }
        val bytes = files.sumOf { it.second.length() }
        return if (bytes < enough) bytes else files.sumOf { letters(it.second) }
    }
    /** May this text be put in rel? Not over the limit; a project that is already over it (made before 1.1.3) may still be changed as long as it does not grow. */
    private fun fits(root: File, rel: String, text: String): Boolean {
        val rest = projectLetters(root, rel, MAX_PROJECT.toLong() - text.length + 1)
        if (rest + text.length <= MAX_PROJECT) return true
        val old = resolve(root, rel)
        return old != null && old.isFile && text.length <= letters(old)
    }
    private fun commas(n: Long): String = String.format(java.util.Locale.US, "%,d", n)
    /** What to tell the person about the size of the app, or null while there is plenty of room. */
    fun sizeNote(letters: Long): String? = when {
        letters < NEAR_PROJECT -> null
        letters < MAX_PROJECT -> "This app is getting full: about " + commas(letters) + " of the 1,500,000 letters it can hold. Ask for small changes only, or start a new app for a new idea."
        letters == MAX_PROJECT.toLong() -> "This app is full: 1,500,000 letters is the most one app can hold. It still opens and nothing is lost. Ask the AI to make it smaller before you add more."
        else -> "This app is over the limit: it has " + commas(letters) + " letters and 1,500,000 is the most. It still opens and nothing is lost, but it cannot grow, and it may be too big to save to My apps. Ask the AI to make it smaller."
    }
    /** Was a step refused because of the size? The words of this phone and of the AI computer (mb_apply in trivedi_home.py). */
    fun isTooBig(result: String): Boolean = result.contains("The project would be too big") || result.contains("That would make the project too big")

    // ---------- the actions ----------
    private fun ok(text: String, reply: String) = Outcome("did", text, reply, false, false)
    private fun fail(msg: String) = Outcome("error", msg, "That did not work: $msg", true, false)

    fun apply(root: File, state: State, a: Action): Outcome = try {
        when (a.kind) {
            "write" -> write(root, a.path, a.content)
            "edit" -> edit(root, a.path, a.find, a.replace)
            "read" -> read(root, state, a.path)
            "delete" -> delete(root, state, a.path)
            "preview" -> preview(root, state, a.path, a.url)
            "run" -> run(a.cmd)
            "ask_user" -> askUser(a.say, a.answer)
            "done" -> done(a.say, a.answer)
            else -> Outcome("error", "The AI asked for something this app cannot do.", "Unknown action", true, false)
        }
    } catch (e: Exception) { fail("The file could not be read or saved on this device.") }

    fun write(root: File, path: String, content: String?): Outcome {
        val rel = safeRel(path) ?: return fail(BAD_PATH)
        val f = resolve(root, rel) ?: return fail(BAD_PATH)
        val text = content ?: return fail("No file text was given. Send the complete file in \"content\".")
        if (text.length > MAX_FILE) return fail("That file is too big for a phone (over 400,000 letters). Split it into smaller files.")
        if (f.isDirectory) return fail("$rel is a folder.")
        val others = all(root).filter { it.first != rel }
        if (!f.exists() && others.size >= MAX_FILES) return fail("This project already has $MAX_FILES files, the most a project on a phone can hold. Change or delete a file instead.")
        if (!fits(root, rel, text)) return fail(TOO_BIG)
        val dir = f.parentFile
        if (dir != null && !dir.isDirectory && !dir.mkdirs()) return fail("The folder for $rel could not be made.")
        f.writeText(text)
        return ok("Wrote $rel", "Wrote $rel (" + text.toByteArray().size + " bytes)")
    }

    fun edit(root: File, path: String, find: String, replace: String): Outcome {
        val rel = safeRel(path) ?: return fail(BAD_PATH)
        val f = resolve(root, rel) ?: return fail(BAD_PATH)
        if (!f.isFile) return fail("There is no file $rel to edit. Use write to create it.")
        val text = readText(root, rel) ?: return fail("$rel is too big to edit. Use write to replace it with a smaller file.")
        if (find.isEmpty()) return fail("\"find\" was empty.")
        val first = text.indexOf(find)
        if (first < 0) return fail("The text to replace was not found in $rel. Read the file and copy the text exactly.")
        if (text.indexOf(find, first + find.length) >= 0) return fail("That text appears more than once in $rel. Include more around it so it is unique.")
        val next = text.substring(0, first) + replace + text.substring(first + find.length)
        if (next.length > MAX_FILE) return fail("That would make $rel too big for a phone (over 400,000 letters).")
        if (!fits(root, rel, next)) return fail(TOO_BIG)
        f.writeText(next)
        return ok("Changed $rel", "Edited $rel")
    }

    fun read(root: File, state: State, path: String): Outcome {
        val rel = safeRel(path) ?: return fail(BAD_PATH)
        val f = resolve(root, rel) ?: return fail(BAD_PATH)
        if (!f.isFile) return fail("There is no file $rel.")
        if (readText(root, rel) == null) return fail("$rel is too big, so it cannot be read.")
        state.reads.add(rel)
        return ok("Looked at $rel", "Will be shown in project.open next step")
    }

    fun delete(root: File, state: State, path: String): Outcome {
        val rel = safeRel(path) ?: return fail(BAD_PATH)
        val f = resolve(root, rel) ?: return fail(BAD_PATH)
        if (f.isDirectory) return fail("$rel is a folder. Only single files can be deleted.")
        if (!f.isFile) return fail("There is no $rel.")
        if (!f.delete()) return fail("$rel could not be deleted.")
        state.reads.remove(rel)
        if (state.preview == rel) state.preview = null
        return ok("Deleted $rel", "Deleted $rel")
    }

    fun preview(root: File, state: State, path: String, url: String): Outcome {
        if (url.isNotBlank()) return fail("On a phone only a page inside the project can be shown, there is no server. Use preview with a path, like index.html.")
        val rel = safeRel(path) ?: return fail(BAD_PATH)
        val f = resolve(root, rel) ?: return fail(BAD_PATH)
        val low = rel.lowercase()
        if (!(low.endsWith(".html") || low.endsWith(".htm"))) return fail("Only .html files can be previewed.")
        if (!f.isFile) return fail("There is no file $rel.")
        state.preview = rel
        return ok("Showing $rel", "Showing $rel in the preview on the phone")
    }

    /** A phone never runs anything: the AI is told so and must make a plain web page instead. */
    @Suppress("UNUSED_PARAMETER")
    fun run(cmd: String): Outcome = Outcome("error", "The AI wanted to run a command. Nothing can be run on a phone, so it was told to make a plain web page instead.", PHONE_RUN, true, false)

    fun askUser(say: String, answer: String): Outcome =
        Outcome("ask", answer.ifBlank { say }.ifBlank { "I need your help with this step." }, "Asked the person and waiting for the answer", false, true)

    fun done(say: String, answer: String): Outcome =
        Outcome("ai", answer.ifBlank { say }.ifBlank { "Finished." }, "Finished", false, true)

    // ---------- showing the page ----------
    private fun isHtml(rel: String): Boolean { val l = rel.lowercase(); return l.endsWith(".html") || l.endsWith(".htm") }

    /** The page to open: the preferred one if it is there, else index.html, else the first .html file. */
    fun entry(root: File, preferred: String?): String? {
        if (preferred != null) {
            val rel = safeRel(preferred)
            if (rel != null && isHtml(rel)) { val f = resolve(root, rel); if (f != null && f.isFile) return rel }
        }
        val idx = resolve(root, "index.html")
        if (idx != null && idx.isFile) return "index.html"
        return listFiles(root).map { it.first }.firstOrNull { isHtml(it) }
    }

    private fun attrRegex(name: String) = Regex("""\s""" + name + """\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))""", RegexOption.IGNORE_CASE)
    private fun attr(tag: String, name: String): String? {
        val m = attrRegex(name).find(tag) ?: return null
        val g = m.groupValues
        return if (g[1].isNotEmpty()) g[1] else if (g[2].isNotEmpty()) g[2] else g[3]
    }

    /** A link inside the page to another project file, as a project path; null for web addresses and anything outside the project. */
    private fun localRef(entry: String, ref: String): String? {
        var r = ref.trim().replace('\\', '/')
        if (r.isEmpty() || r.startsWith("//") || r.indexOf(':') >= 0) return null   // http:, https:, data: and //host stay as they are
        val cut = r.indexOfFirst { it == '?' || it == '#' }
        if (cut >= 0) r = r.substring(0, cut)
        // 1.1.2: "/app.js" means the project's top folder (the viewer serves it from there), the same as the website's My code (near() in logic.js).
        // Before, such a link was left alone, so the saved one-page copy had no script or style.
        val parts = if (r.startsWith("/")) ArrayList<String>() else ArrayList<String>(entry.split("/").dropLast(1))
        for (seg in r.split("/")) {
            if (seg.isEmpty() || seg == ".") continue
            if (seg == "..") { if (parts.isEmpty()) return null; parts.removeAt(parts.size - 1); continue }
            parts.add(seg)
        }
        if (parts.isEmpty()) return null
        return safeRel(parts.joinToString("/"))
    }

    private val deferAttr = Regex("""\sdefer(\s|=|$)""", RegexOption.IGNORE_CASE)
    private val deferWhole = Regex("""\sdefer(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?(?=\s|$)""", RegexOption.IGNORE_CASE)
    private val endBody = Regex("""</body\s*>""", RegexOption.IGNORE_CASE)

    /**
     * One self-contained page: the project's own style sheets and scripts are put inside it. null if the page is missing or too big.
     * This is only the copy that "Save to My apps" keeps. The viewer in My code is handed the project's files one by one, so it never had the problem below.
     *
     * 1.1.2 (Dec 30 2026, the same fix as the website's cloud/site/ai/mycode/logic.js inline()): <script src defer> waits for the page; a script
     * written INTO the page does not, so it ran before the page's parts existed and the saved app opened and did nothing. A deferred script
     * (not type="module", which waits by itself) now goes to the end of the body, in the order the page names them; with no </body>, to the very end.
     */
    fun inline(root: File, entry: String): String? {
        val rel = safeRel(entry) ?: return null
        val html = readText(root, rel) ?: return null
        val linkTag = Regex("""<link\b[^>]*>""", RegexOption.IGNORE_CASE)
        val scriptTag = Regex("""<script\b([^>]*)>\s*</script\s*>""", RegexOption.IGNORE_CASE)
        val srcAttr = attrRegex("src")
        val endStyle = Regex("</style", RegexOption.IGNORE_CASE)
        val endScript = Regex("</script", RegexOption.IGNORE_CASE)
        var out = linkTag.replace(html) { m ->
            val tag = m.value
            val kind = (attr(tag, "rel") ?: "").lowercase().split(" ", "\t", "\n").filter { it.isNotEmpty() }
            val href = attr(tag, "href")
            val file = if (kind.contains("stylesheet") && href != null) localRef(rel, href) else null
            val css = if (file != null && file.lowercase().endsWith(".css")) readText(root, file) else null
            if (css == null) tag else "<style>\n" + endStyle.replace(css) { "<\\/style" } + "\n</style>"
        }
        val moved = ArrayList<String>()   // deferred scripts, put back at the end of the body
        out = scriptTag.replace(out) { m ->
            val attrs = m.groupValues[1]
            val src = attr(attrs, "src")
            val file = if (src != null) localRef(rel, src) else null
            val low = file?.lowercase() ?: ""
            val js = if (file != null && (low.endsWith(".js") || low.endsWith(".mjs"))) readText(root, file) else null
            if (js == null) m.value else {
                val late = deferAttr.containsMatchIn(attrs) && !(attr(attrs, "type") ?: "").trim().equals("module", ignoreCase = true)
                val keep = srcAttr.replace(attrs) { "" }.let { if (late) deferWhole.replace(it) { "" } else it }
                val code = "<script" + keep.trimEnd() + ">\n" + endScript.replace(js) { "<\\/script" } + "\n</script>"
                if (late) { moved.add(code); "" } else code
            }
        }
        if (moved.isNotEmpty()) {
            val all = moved.joinToString("\n")
            val at = endBody.findAll(out).lastOrNull()?.range?.first ?: -1
            out = if (at < 0) out + "\n" + all else out.substring(0, at) + all + "\n" + out.substring(at)
        }
        return if (out.length > MAX_INLINE) null else out
    }

    fun mime(path: String): String {
        val dot = path.lastIndexOf('.')
        val end = if (dot >= 0) path.substring(dot + 1).lowercase() else ""
        return when (end) {
            "html", "htm" -> "text/html"
            "css" -> "text/css"
            "js", "mjs" -> "text/javascript"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "svg" -> "image/svg+xml"
            "csv" -> "text/csv"
            "xml" -> "application/xml"
            "md" -> "text/markdown"
            else -> "text/plain"
        }
    }
}
