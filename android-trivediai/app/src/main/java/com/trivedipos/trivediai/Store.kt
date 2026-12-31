package com.trivedipos.trivediai

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** A saved chat: msgs is null until it is opened (then fetched from the account). Messages are kept as JSON, the same shape as
 *  the website's (cloud/site/ai/app.js), so a chat started here carries on there and the other way round. */
class Chat(val id: String, var title: String, var upd: Long, var proj: String, var msgs: MutableList<JSONObject>?)
class Proj(val id: String, var name: String, var notes: String)
/** A picture/video/recording the person added for Picture, Video or Ad mode. */
class Att(val uri: Uri?, val name: String, val video: Boolean = false, val audio: Boolean = false, val from: String = "")
class Busy { var id = ""; var stopped = false }

fun JSONObject.s(k: String) = optString(k, "").let { if (it == "null") "" else it }
fun JSONObject.list(k: String): List<JSONObject> = optJSONArray(k)?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } } ?: emptyList()
fun JSONObject.strs(k: String): List<String> = optJSONArray(k)?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()
fun newId() = java.lang.Long.toString(System.currentTimeMillis(), 36) + java.lang.Long.toString((Math.random() * 1679616).toLong(), 36)
fun mmss(ms: Long): String { val t = maxOf(0, Math.round(ms / 1000.0)); return "${t / 60}:" + (t % 60).toString().padStart(2, '0') }

object S {
    lateinit var app: Context
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    var tick by mutableIntStateOf(0)
        private set
    fun bump() { tick++ }

    var st by mutableStateOf<JSONObject?>(null)          // /api/tai/status
    var bootErr by mutableStateOf("")
    var needSignIn by mutableStateOf(false)
    val chats = ArrayList<Chat>()
    val projects = ArrayList<Proj>()
    var cur: Chat? = null
    var newProj = ""
    var busy: Busy? = null
    var model = ""
    var mode = "chat"; var picked = false                 // chat, image, video, ad, doc
    val pics = ArrayList<Pic>(); val docs = ArrayList<Doc>()
    var attach: Att? = null; val more = ArrayList<Att>()
    var shape = "auto"; var secs = 5
    var adShape = "tall"; var adLen = 30; var adVoice = "woman"
    var input by mutableStateOf("")
    var alert by mutableStateOf<String?>(null)
    var note by mutableStateOf<String?>(null)              // a short message at the bottom ("Saved in Downloads")
    var saveErr = ""
    val BIG = HashMap<Long, List<String>>()               // message time -> full-size pictures of that question, while the app is open
    val PDFS = HashMap<String, ByteArray>()               // attached PDFs (for "change words in my PDF"), while the app is open
    var kit: JSONObject? = null                           // brand kit
    var foreground = true

    // ---- web pages the AI writes (Dec 19 2026): shown full screen in the app, changed by asking again in the chat ----
    class Page(val name: String, val html: String)
    var page by mutableStateOf<Page?>(null)               // the page open full screen, or null
    var backToPage = false                                // the person left the viewer with "Ask for a change": show the new version when it arrives
    var focusInput by mutableIntStateOf(0)                // goes up each time the message box should take the cursor
    fun openPage(f: Blk.File) { page = Page(f.name.ifEmpty { "website.html" }, f.body) }
    /** The newest web page in a chat (what the person is looking at), or null. */
    fun latestPage(c: Chat?): Blk.File? = c?.msgs?.asReversed()?.firstNotNullOfOrNull { m -> if (m.s("role") == "assistant") Md.pages(m.s("content")).lastOrNull() else null }
    private const val PAGE_MAX = 60_000                    // letters of page sent along with a question; a bigger page is sent as 'too big'

    fun say(m: String) { alert = m }
    fun toast(m: String) { note = m }
    val online get() = st?.optBoolean("online") == true
    val admin get() = st?.optBoolean("admin") == true
    val mediaOn get() = st?.optJSONObject("media") != null
    val adOn get() = mediaOn && st?.optJSONObject("ad") != null
    val docOn get() = online && st?.optJSONObject("doc")?.optBoolean("ready") == true   // Document mode (everyone with TrivediAI chat)
    val modesOn get() = mediaOn || docOn
    var docKind = "auto"                                  // auto, word, excel, powerpoint, pdf
    private var docCtx = ""                               // the words of files attached, for "Try again"
    val codeOn get() = admin && st?.optJSONObject("code") != null
    fun models(): List<JSONObject> = st?.list("models") ?: emptyList()
    fun eyesOn() = models().any { Regex("(^|[-:_])vl\\b|vision|llava", RegexOption.IGNORE_CASE).containsMatchIn(it.s("name")) }
    fun title(c: Chat): String = (c.msgs?.firstOrNull { it.s("role") == "user" }?.s("content") ?: c.title).ifBlank { "New chat" }
    fun project(id: String) = projects.firstOrNull { it.id == id }

    // ---------------- start ----------------
    fun boot() = scope.launch {
        if (Api.demo) { Demo.fill(); bump(); return@launch }
        MyCode.me = null   // who is signed in is asked again, so nobody is shown another person's build
        if (!Api.signedIn()) { needSignIn = true; return@launch }
        bootErr = ""
        try { st = Api.get("status"); needSignIn = false }
        catch (e: ApiError) { if (e.status == 401) { needSignIn = true; return@launch }; bootErr = e.message ?: "Could not reach trivedipos.com."; return@launch }
        pickModel()
        if (st?.optBoolean("can") == true) load()
        bump(); watch(); statusLoop()
        if (st?.optJSONObject("build")?.optBoolean("allowed") == true) MyCode.resume(app)   // a My code build that went on while the app was closed
    }
    private fun pickModel() {
        val ms = models().map { it.s("name") }
        if (model !in ms) model = app.getSharedPreferences("tai", 0).getString("model", "")!!.takeIf { it in ms } ?: ms.firstOrNull { !Regex("vl\\b|vision|llava|embed", RegexOption.IGNORE_CASE).containsMatchIn(it) } ?: ms.firstOrNull() ?: ""
    }
    fun chooseModel(m: String) { model = m; app.getSharedPreferences("tai", 0).edit().putString("model", m).apply(); bump() }
    private var statusJob: Job? = null
    private fun statusLoop() {
        if (statusJob != null) return
        statusJob = scope.launch { while (true) { delay(20000); if (busy != null || !foreground) continue
            try { val s = Api.get("status"); val ch = s.optBoolean("online") != online || s.optJSONArray("models")?.length() != st?.optJSONArray("models")?.length(); st = s; if (ch) { pickModel(); bump() } } catch (e: Exception) { /* next time */ } } }
    }
    suspend fun load() {
        try {
            val r = Api.get("chats"); chats.clear(); projects.clear()
            r.list("chats").forEach { chats.add(Chat(it.s("id"), it.s("title"), it.optLong("upd"), it.s("proj"), null)) }
            r.list("projects").forEach { projects.add(Proj(it.s("id"), it.s("name"), it.s("notes"))) }
        } catch (e: Exception) { saveErr = "Your saved chats could not be loaded (" + e.message + "). Pull down or reopen the app to try again." }
        bump()
    }
    fun refresh() = scope.launch { try { st = Api.get("status"); pickModel() } catch (e: Exception) { }; load() }

    // ---------------- chats and projects ----------------
    fun newChat(proj: String = "") { if (busy != null) return; page = null; backToPage = false; cur = null; newProj = proj; bump() }
    /** After Android closed the app for the camera: open the chat the person was in again, once the chat list is loaded. */
    fun reopen(id: String) = scope.launch { repeat(60) { val c = chats.firstOrNull { it.id == id }; if (c != null) { if (cur == null) openChat(c); return@launch }; delay(250) } }
    fun openChat(c: Chat) = scope.launch {
        if (c.msgs == null) {
            if (Api.demo) c.msgs = ArrayList() else try {
                val r = Api.get("chats/one?id=" + Uri.encode(c.id)); val a = r.optJSONArray("msgs") ?: JSONArray()
                c.msgs = (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { fixMsg(it) }.toMutableList()
                saved[c.id] = clean(c.msgs!!).toString()
            } catch (e: Exception) { say(e.message ?: "Could not open the chat."); return@launch }
        }
        page = null; backToPage = false; cur = c; bump(); watch()
    }
    private fun fixMsg(m: JSONObject): JSONObject {
        if (m.optBoolean("wait")) { m.put("wait", false); if (m.s("content").isEmpty() && m.s("error").isEmpty()) m.put("error", "The answer was cut off when the page closed. Ask again.") }
        m.optJSONObject("media")?.let { md -> if (md.s("state") == "uploading" || md.s("state") == "rewriting") { md.put("state", "failed"); md.put("error", "This was cut off when the page closed. Try again.") } }
        m.optJSONObject("src")?.let { if (it.s("local").startsWith("blob:") || it.s("local").startsWith("content:")) it.put("local", "") }
        return m
    }
    fun deleteChat(c: Chat) = scope.launch {
        try { if (!Api.demo) Api.post("chats/delete", JSONObject().put("id", c.id)); chats.remove(c); if (cur === c) cur = null; bump() } catch (e: Exception) { say(e.message ?: "") }
    }
    fun saveProject(id: String, name: String, notes: String, done: () -> Unit) = scope.launch {
        try {
            val r = Api.post("chats/project", JSONObject().put("name", name).put("notes", notes).apply { if (id.isNotEmpty()) put("id", id) }).getJSONObject("project")
            val p = project(r.s("id")); if (p == null) projects.add(Proj(r.s("id"), r.s("name"), r.s("notes"))) else { p.name = r.s("name"); p.notes = r.s("notes") }
            projects.sortBy { it.name.lowercase() }; bump(); done()
        } catch (e: Exception) { say(e.message ?: "") }
    }
    fun deleteProject(id: String) = scope.launch {
        try { Api.post("chats/project/delete", JSONObject().put("id", id)); projects.removeAll { it.id == id }; chats.forEach { if (it.proj == id) it.proj = "" }; if (newProj == id) newProj = ""; bump() } catch (e: Exception) { say(e.message ?: "") }
    }
    fun moveChat(to: String) = scope.launch {
        val c = cur ?: return@launch
        try { if (!c.msgs.isNullOrEmpty()) Api.post("chats/move", JSONObject().put("id", c.id).put("project", to)); c.proj = to; bump() } catch (e: Exception) { say(e.message ?: "") }
    }

    // ---------------- saving to the account ----------------
    private val saved = HashMap<String, String>()
    private var saveJob: Job? = null; private var saving = false
    private fun clean(msgs: List<JSONObject>): JSONArray {
        val a = JSONArray()
        for (m in msgs) { val c = JSONObject(m.toString()); c.remove("pct"); c.remove("diff"); c.remove("diffOpen"); c.optJSONObject("media")?.remove("pct"); a.put(c) }
        return a
    }
    fun save(now: Boolean = false) { if (Api.demo) return; saveJob?.cancel(); saveJob = scope.launch { delay(if (now) 0 else 700); flush() } }
    private suspend fun flush() {
        if (saving) { save(); return }
        saving = true
        try {
            for (c in chats.toList()) {
                val ms = c.msgs ?: continue; if (ms.isEmpty()) continue
                val body = clean(ms); val j = body.toString(); if (saved[c.id] == j) continue
                Api.post("chats/save", JSONObject().put("id", c.id).put("title", title(c).take(120)).put("msgs", body).put("project", c.proj))
                saved[c.id] = j
            }
            if (saveErr.isNotEmpty()) { saveErr = ""; bump() }
        } catch (e: Exception) { saveErr = "Not saved to your account yet (" + e.message + "). Trying again…"; bump(); scope.launch { delay(10000); save() } }
        saving = false
    }

    // ---------------- asking ----------------
    private fun ensureChat(): Chat {
        cur?.let { return it }
        val c = Chat(newId(), "", System.currentTimeMillis(), newProj, ArrayList()); chats.add(0, c); cur = c; newProj = ""; return c
    }
    private fun withDocs(m: JSONObject): String {
        val ds = m.list("docs"); if (ds.isEmpty()) return m.s("content")
        return (if (m.s("content").isNotEmpty()) m.s("content") + "\n\n" else "") + ds.joinToString("\n\n") { "[Attached file: ${it.s("name")}]\n${it.s("text")}\n[End of ${it.s("name")}]" }
    }
    fun send() {
        val text0 = input.trim()
        if (docOn && mode == "doc") { sendDoc(text0); return }
        if (text0.isNotEmpty() && editsNow()) {   // like the website: a message right after a finished video changes that video
            val e = editable()!!
            attach = Att(null, if (e.s("mode") == "ad") "the ad above" else "the video above", video = true, from = e.s("job")); mode = "video"; sendMedia(text0); return
        }
        if (mediaOn && mode == "ad") { sendAd(text0); return }
        if (mediaOn && (mode == "image" || mode == "video")) { sendMedia(text0); return }
        if (docs.any { it.reading }) { say("Still reading a file. Try again in a moment."); return }
        var text = text0
        if (text.isEmpty() && docs.isNotEmpty()) text = if (docs.size > 1) "Read these files." else "Read this file."
        if (text.isEmpty() && pics.isNotEmpty()) text = if (pics.size > 1) "What is in these pictures?" else "What is in this picture?"
        if (text.isEmpty() || busy != null) return
        if (!online) { say("The AI computer is not connected right now. Try again in a little while."); return }
        val c = ensureChat(); val ms = c.msgs!!
        val pgAll = latestPage(c)   // the page the person is looking at, taken before this question is added
        val pg = pgAll?.takeIf { it.body.length <= PAGE_MAX }
        val photos = pics.mapNotNull { p -> p.uri?.let { Att(it, p.name) } }   // if the AI decides to make a picture / video, these photos are its start
        val um = JSONObject().put("role", "user").put("content", text)
        if (docs.isNotEmpty()) { um.put("docs", JSONArray(docs.map { JSONObject().put("name", it.name).put("kind", it.kind).put("chars", it.text.length).put("text", it.text) })); docs.clear() }
        if (pics.isNotEmpty()) { val at = System.currentTimeMillis(); um.put("at", at); um.put("imgs", JSONArray(pics.map { JSONObject().put("name", it.name).put("thumb", it.thumb) })); BIG[at] = pics.map { it.big }; pics.clear() }
        ms.add(um)
        val a = JSONObject().put("role", "assistant").put("content", "").put("wait", true).put("at", System.currentTimeMillis()); ms.add(a)
        input = ""; val b = Busy(); busy = b; bump()
        val t0 = System.currentTimeMillis()
        scope.launch {
            var make: JSONObject? = null; var sch: JSONObject? = null
            try {
                var room = 4
                val src = ms.dropLast(1).filter { (it.optJSONObject("media") != null || it.s("ask").isEmpty()) && (it.optJSONObject("media") != null || it.s("content").isNotEmpty()) }
                val list = src.reversed().mapNotNull { m ->
                    val md = m.optJSONObject("media")
                    if (md != null) { val note = mediaNote(md) ?: return@mapNotNull null; return@mapNotNull JSONObject().put("role", "assistant").put("content", note) }
                    var body = withDocs(m)
                    if (pg != null && m.s("role") == "assistant") body = Md.withoutPages(body)   // the latest page goes once, with the new question
                    val x = JSONObject().put("role", m.s("role")).put("content", body)
                    val imgs = m.list("imgs")
                    if (imgs.isNotEmpty() && room > 0) { val all = BIG[m.optLong("at")] ?: imgs.map { it.s("thumb").substringAfter("base64,") }; val take = all.take(room); x.put("images", JSONArray(take)); room -= take.size }
                    x
                }.reversed()
                val ask = JSONObject().put("model", model).put("project", c.proj).put("auto", true).put("surface", "android").put("sched", true).put("apps", Apps.wanted()).put("tz", java.util.TimeZone.getDefault().id).put("messages", JSONArray(list))
                if (pgAll != null) { val pn = pgAll.name.ifEmpty { "website.html" }; ask.put("page", if (pg != null) JSONObject().put("name", pn).put("html", pg.body) else JSONObject().put("name", pn).put("tooBig", true)) }
                val r = Api.post("ask", ask)
                b.id = r.s("id"); var from = 0L; var miss = 0
                while (true) {
                    delay(450)
                    val p = try { Api.get("part?id=" + b.id + "&from=" + from).also { miss = 0 } } catch (e: ApiError) { if (e.status == 404 || ++miss > 6) throw e; continue }
                    if (p.s("text").isNotEmpty()) { a.put("content", a.s("content") + p.s("text")); from = p.optLong("next") }
                    a.put("thinking", p.optBoolean("thinking") && a.s("content").isEmpty())
                    if (p.s("error").isNotEmpty()) a.put("error", p.s("error"))
                    p.optJSONObject("schedule")?.let { sch = it }   // the AI chose to schedule a task: a card with Pause / Delete comes (below)
                    p.optJSONArray("mem")?.let { if (it.length() > 0) { val all = a.optJSONArray("mem") ?: JSONArray().also { n -> a.put("mem", n) }; for (i in 0 until it.length()) all.put(it.get(i)) } }   // saved / forgot something: a small chip under the answer
                    AppsLogic.addSrc(a, p)   // the AI looked something up in one of the person's apps (Your apps): a small source chip under the answer
                    p.optJSONObject("make")?.let { make = it }   // the AI decided this message asks for a picture or a video
                    if (p.optBoolean("done")) { a.put("meta", r.s("model").removeSuffix(":latest") + " · " + String.format("%.1f", (System.currentTimeMillis() - t0) / 1000.0) + " s" + if (b.stopped) " · stopped" else ""); SpeedLogic.text(p.optJSONObject("stats")).let { if (it.isNotEmpty()) a.put("spd", it) }; break }
                    bump()
                }
            } catch (e: Exception) { a.put("error", e.message ?: "Something went wrong.") }
            a.put("wait", false); a.remove("thinking")
            val mk = make
            if (mk != null && a.s("error").isEmpty() && mk.s("prompt").isNotBlank()) {   // Dec 19 2026: no Picture / Video buttons: the AI chose to make one. Start the same job Picture / Video mode would.
                if (a.s("content").isBlank()) ms.remove(a) else a.remove("meta")
                busy = null; c.upd = System.currentTimeMillis(); bump()
                sendMedia(mk.s("prompt"), mk, photos); return@launch
            }
            val sc = sch
            if (sc != null && a.s("error").isEmpty()) {   // a scheduled task: no answer now, a card
                if (a.s("content").isBlank()) ms.remove(a) else a.remove("meta")
                busy = null; c.upd = System.currentTimeMillis(); bump()
                Sched.addCard(c, sc, model); save(); bump(); return@launch
            }
            if (a.s("content").isEmpty() && a.s("error").isEmpty()) a.put("error", "No answer came back. Try again.")
            if (backToPage && cur === c) { backToPage = false; Md.pages(a.s("content")).lastOrNull()?.let { openPage(it) } }   // the viewer was open when they asked: show the new page
            busy = null; c.upd = System.currentTimeMillis(); save(); bump()
        }
    }
    fun stop() { val b = busy ?: return; if (b.id.isNotEmpty() && !b.stopped) { b.stopped = true; scope.launch { try { Api.post("stop", JSONObject().put("id", b.id)) } catch (e: Exception) { } } } }
    fun again(a: JSONObject) {   // ask the last question once more
        val ms = cur?.msgs ?: return; val i = ms.indexOf(a); if (i < 1 || busy != null) return
        val q = ms[i - 1]; if (q.s("role") != "user") return
        ms.removeAt(i); ms.removeAt(i - 1); input = q.s("content")
        q.list("docs").forEach { docs.add(Doc(it.s("name"), it.s("kind"), it.s("text"), false)) }
        val big = BIG[q.optLong("at")]; q.list("imgs").forEachIndexed { k, it -> pics.add(Pic(it.s("name"), big?.getOrNull(k) ?: it.s("thumb").substringAfter("base64,"), it.s("thumb"))) }
        send()
    }

    /** One question without a chat (used to rewrite a picture or video request). */
    private suspend fun askOnce(prompt: String): String {
        val pick = models().map { it.s("name") }.firstOrNull { !Regex("vl\\b|vision|llava", RegexOption.IGNORE_CASE).containsMatchIn(it) } ?: model
        val r = Api.post("ask", JSONObject().put("model", pick).put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", prompt))))
        val sb = StringBuilder(); var from = 0L
        repeat(900) { delay(500); val p = Api.get("part?id=" + r.s("id") + "&from=" + from); sb.append(p.s("text")); from = p.optLong("next"); if (p.s("error").isNotEmpty()) throw Exception(p.s("error")); if (p.optBoolean("done")) return sb.toString().trim().trim('"') }
        return sb.toString().trim()
    }

    // ---------------- adding pictures and files ----------------
    fun addUris(uris: List<Uri>) = scope.launch {
        for (u in uris) {
            val n = Readers.name(app, u)
            val pic = Readers.isPic(app, u, n); val vid = Readers.isVid(app, u, n); val aud = Readers.isAud(app, u, n)
            if (mode == "doc" && (pic || vid || aud)) { say("$n: in Document mode, add a Word, Excel, PDF or text file (photos are not read here yet)."); continue }
            if (mode == "ad" && mediaOn && (aud || vid)) { adVoice = "upload"; attach = Att(u, n, audio = true); continue }
            if (pic && (mode == "chat" || !mediaOn)) { addPic(u, n); continue }
            if (vid && (mode == "chat" || !mediaOn)) { say("$n: videos cannot be read in Chat. Add a photo, or choose Video to change it."); continue }
            if (pic || vid) {
                if (mode == "ad") { if (!pic) continue; if (more.size >= 8) { say("Up to 8 pictures for an ad."); break }; more.add(Att(u, n)); continue }
                val a = attach
                if (a == null || a.from.isNotEmpty()) { attach = Att(u, n, video = vid); if (!picked) mode = if (vid) "video" else "image"; continue }
                if (!pic || a.video) { say("$n: add one video, or several pictures."); continue }
                if (more.size >= 7) { say("Up to 8 pictures at a time."); break }
                more.add(Att(u, n)); continue
            }
            if (Readers.size(app, u) > 60L * 1024 * 1024) { say("$n is too big to read here (60 MB at most)."); continue }
            if (docs.size >= 10) { say("Up to 10 files in one question."); break }
            val d = Doc(n, "File"); docs.add(d); bump()
            try {
                val r = withContext(Dispatchers.IO) { Readers.read(app, u, n, eyesOn()) }
                r.bytes?.let { PDFS[n] = it }
                if (r.pages.isNotEmpty()) { docs.remove(d); for (pg in r.pages) if (pics.size < 4) pics.add(pg); if (r.more) say("$n has more than 4 pages; the picture reader reads the first 4."); bump(); continue }
                d.kind = r.kind; d.text = r.text.replace(Regex("[ \\t]+\\n"), "\n").replace(Regex("\\n{3,}"), "\n\n").trim(); d.reading = false
            } catch (e: Throwable) { docs.remove(d); say("Could not read $n: " + (e.message ?: e.toString())) }
            val total = docs.sumOf { it.text.length }
            if (total > Readers.DOC_MAX) { val cut = docs.last(); cut.text = cut.text.take(maxOf(0, cut.text.length - (total - Readers.DOC_MAX))); cut.cut = true; say("That is more text than the AI can read at once, so the end of ${cut.name} was left out.") }
            bump()
        }
        bump()
    }
    private suspend fun addPic(u: Uri, n: String) {
        if (!eyesOn()) { say("Reading pictures needs the picture reader on the Mac, and it is not there yet. Ask the owner."); return }
        if (pics.size >= 4) { say("Up to 4 pictures in one question."); return }
        try { pics.add(withContext(Dispatchers.IO) { Readers.pic(app, u, n) }.also { it.uri = u }) } catch (e: Throwable) { say("$n could not be opened. Try a JPG or PNG.") }
        bump()
    }
    fun addText(t: String) { input = if (input.isBlank()) t else input + "\n" + t; bump() }

    // ---------------- picture / video / ad mode ----------------
    private val VWORDS = Regex("\\b(video|videos|clip|animate|animation|animated|movie|film)\\b", RegexOption.IGNORE_CASE)
    private val PWORDS = Regex("\\b(picture|pictures|image|images|photo|photos|drawing|logo|poster|illustration|wallpaper|flyer|painting|artwork)\\b", RegexOption.IGNORE_CASE)
    private val MAKE = Regex("\\b(make|create|generate|draw|design|paint|render|produce|give me|show me|turn)\\b", RegexOption.IGNORE_CASE)
    private val FOLLOW = Regex("\\b(it|that|this|same|again|instead|shorter|longer|less than|more than|under \\d|above|previous|last one|the (video|picture|cartoon|clip|script|story))\\b", RegexOption.IGNORE_CASE)
    private val NEWONE = Regex("\\b(a|an|another|new)\\s+(video|picture|photo|image|clip|cartoon|movie|drawing)\\b", RegexOption.IGNORE_CASE)
    private var againing = false
    /** Like the website (owner, Dec 17 2026): the mode changes only when he taps it. Photos added in Chat go with him to Picture / Video. */
    fun pickMode(m: String) {
        mode = m; picked = true
        if ((m == "image" || m == "video") && attach == null && pics.any { it.uri != null }) {
            val ps = pics.filter { it.uri != null }; pics.removeAll(ps.toSet())
            attach = Att(ps[0].uri, ps[0].name); ps.drop(1).take(7).forEach { more.add(Att(it.uri, it.name)) }
        }
        bump()
    }
    fun guess() { }   // Dec 18 2026: never switches by itself any more (it went to Picture/Video while he was only asking how to describe one)
    @Suppress("unused") private fun oldGuess() {
        if (!mediaOn || picked || mode == "ad") return
        if (pics.isNotEmpty()) { if (mode != "chat") { mode = "chat"; bump() }; return }
        val t = input; val was = mode
        val last = if (attach == null && t.length < 400 && FOLLOW.containsMatchIn(t) && !NEWONE.containsMatchIn(t)) lastAsk() else null
        mode = when {
            last != null -> last.s("mode")
            attach != null -> if (VWORDS.containsMatchIn(t) || (attach!!.video && !PWORDS.containsMatchIn(t))) "video" else "image"
            MAKE.containsMatchIn(t) && VWORDS.containsMatchIn(t) -> "video"
            MAKE.containsMatchIn(t) && PWORDS.containsMatchIn(t) -> "image"
            else -> "chat"
        }
        if (mode != was) bump()
    }
    private fun lastAsk(): JSONObject? {
        val ms = cur?.msgs ?: return null
        for (i in ms.indices.reversed()) { val m = ms[i]; val md = m.optJSONObject("media"); if (md != null && (md.s("mode") == "image" || md.s("mode") == "video")) return md; if (m.s("role") == "user" && m.s("ask").isEmpty()) return null }
        return null
    }
    /** What the AI made earlier, in words, so "make it night" can be written as a full new description. */
    private fun mediaNote(md: JSONObject): String? {
        if ((md.s("mode") != "image" && md.s("mode") != "video") || md.s("prompt").isEmpty()) return null
        return "(I made a " + (if (md.s("mode") == "video") "video" else "picture") + " for the person. The description I used: " + md.s("prompt").take(600) + ")"
    }
    /** auto: the AI chose to make it from a Chat message {mode, prompt, shape, seconds}; the question is already in the chat, and files are the photos he added to it. */
    fun sendMedia(text: String, auto: JSONObject? = null, files0: List<Att> = emptyList()) {
        if (text.isEmpty()) return
        val c = ensureChat(); val ms = c.msgs!!
        val kind = auto?.s("mode") ?: mode
        val edit = auto == null && attach?.let { it.from.isNotEmpty() && it.video } == true   // changing a finished video: a quick edit of that video, not a new one
        val prev = if (auto == null && !againing && attach == null && more.isEmpty() && text.length < 400 && FOLLOW.containsMatchIn(text) && !NEWONE.containsMatchIn(text)) lastAsk() else null
        againing = false
        val a = if (auto != null) files0.firstOrNull() else attach
        val extra = if (kind != "video") emptyList() else if (auto != null) files0.drop(1).take(7) else more.toList()
        val ask = if (auto != null) JSONObject().put("prompt", text).put("shape", auto.s("shape").ifEmpty { "auto" }).put("seconds", if (auto.optInt("seconds") > 0) auto.optInt("seconds") else 5)
            else JSONObject().put("prompt", text).put("shape", shape).put("seconds", secs)
        val md = JSONObject().put("key", "k" + newId()).put("mode", kind).put("state", if (prev != null) "rewriting" else if (a?.uri != null) "uploading" else "waiting").put("prompt", text).put("ask", ask).apply { if (edit) put("edit", true) }
        val um = if (auto != null) (ms.lastOrNull { it.s("role") == "user" } ?: JSONObject()) else JSONObject().put("role", "user").put("content", text).put("ask", mode)
        if (auto == null && a != null) um.put("src", JSONObject().put("name", a.name).put("video", a.video).put("local", "").put("from", a.from))
        if (auto == null && extra.isNotEmpty()) um.put("pics", extra.size)
        if (auto == null) ms.add(um)
        ms.add(JSONObject().put("role", "assistant").put("content", "").put("media", md))
        if (auto == null) { attach = null; more.clear(); input = ""; picked = false; mode = "chat" }
        bump(); save()
        scope.launch {
            try {
                var prompt = text
                if (prev != null) {
                    val was = prev.optJSONObject("ask")?.s("prompt")?.ifEmpty { null } ?: prev.s("prompt")
                    prompt = try { askOnce("You rewrite a description for an AI " + (if (md.s("mode") == "video") "video" else "picture") + " maker.\n\nEARLIER DESCRIPTION:\n<<<\n" + was + "\n>>>\n" + (if (prev.s("error").isNotEmpty()) "Making it failed with: " + prev.s("error") + "\n" else "") +
                        "\nTHE PERSON NOW SAYS: \"" + text + "\"\n\nWrite the new, complete description that does what they now ask and keeps everything else from the earlier one. It must be under 5,500 letters. Reply with only the description: no notes, no title, no quotes.") } catch (e: Exception) { "" }
                    if (prompt.isEmpty()) prompt = (was + "\n\n" + text).take(6000)
                    prompt = prompt.take(6000); md.put("rewrote", prompt); md.put("prompt", prompt)
                    val na = JSONObject(ask.toString()).put("prompt", prompt); prev.optJSONObject("ask")?.let { pa -> if (pa.s("shape").isNotEmpty()) na.put("shape", pa.s("shape")); if (pa.optInt("seconds") > 0) na.put("seconds", pa.optInt("seconds")) }
                    md.put("ask", na); md.put("state", "waiting"); save(); bump()
                }
                val ak = md.getJSONObject("ask")
                val r = Api.post("media", JSONObject().put("mode", md.s("mode")).put("prompt", prompt).put("shape", ak.s("shape")).put("seconds", ak.optInt("seconds", 5)).put("source", a?.uri != null).put("from", a?.from ?: "").put("change", if (edit) text else ""))
                val job = r.getJSONObject("job"); md.put("job", job.s("id"))
                um.optJSONObject("src")?.put("job", if (!a?.from.isNullOrEmpty()) a!!.from else job.s("id")); save()
                if (a?.uri != null) {
                    val files = listOf(a) + extra
                    files.forEachIndexed { i, f -> Api.upload(app, "media/upload?job=" + md.s("job") + (if (i > 0) "&kind=source" + (i + 1) else ""), f.uri!!, f.name) { p -> md.put("pct", (i * 100 + p) / files.size); bump() } }
                    Api.post("media/start", JSONObject().put("job", md.s("job"))); md.put("state", "waiting")
                }
                applyJob(md, job, 0)
            } catch (e: Exception) { md.put("state", "failed"); md.put("error", e.message) }
            save(); bump(); watch()
        }
    }
    /** The finished video or ad that is the last thing in this chat (a plain message now changes it), or null. */
    fun editable(): JSONObject? {
        val md = cur?.msgs?.lastOrNull()?.optJSONObject("media") ?: return null
        return if (md.s("state") == "done" && md.s("job").isNotEmpty() && (md.s("mode") == "video" || md.s("mode") == "ad")) md else null
    }
    fun editsNow() = mediaOn && mode == "chat" && !picked && attach == null && docs.isEmpty() && pics.isEmpty() && editable() != null

    // ---------------- document mode: the Mac makes a Word, Excel, PowerPoint or PDF file ----------------
    fun sendDoc(text: String) {
        if (text.isEmpty()) return
        if (docs.any { it.reading }) { say("Still reading a file. Try again in a moment."); return }
        if (text.length > 6000) { say("That is too long. Keep it under 6,000 letters."); return }
        val c = ensureChat(); val ms = c.msgs!!
        val kind = docKind
        val context = (if (docs.isNotEmpty()) docs.joinToString("\n\n") { "[Attached file: ${it.name}]\n${it.text}\n[End of ${it.name}]" }.take(60000) else docCtx); docCtx = ""
        val ask = JSONObject().put("prompt", text).put("kind", kind).put("context", context.take(20000))
        val md = JSONObject().put("key", "k" + newId()).put("mode", "doc").put("state", "waiting").put("prompt", text).put("ask", ask)
        val um = JSONObject().put("role", "user").put("content", text).put("ask", "doc")
        if (docs.isNotEmpty()) um.put("docs", JSONArray(docs.map { JSONObject().put("name", it.name).put("kind", it.kind).put("chars", it.text.length).put("text", "") }))
        ms.add(um); ms.add(JSONObject().put("role", "assistant").put("content", "").put("media", md))
        docs.clear(); input = ""; picked = false; mode = "chat"; bump(); save()
        scope.launch {
            try { val r = Api.post("doc", JSONObject().put("prompt", text).put("kind", kind).put("context", context.take(60000))); val job = r.getJSONObject("job"); md.put("job", job.s("id")); applyJob(md, job, 0) }
            catch (e: Exception) { md.put("state", "failed"); md.put("error", e.message) }
            save(); bump(); watch()
        }
    }
    private val DOCMIME = mapOf("docx" to "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "xlsx" to "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "pptx" to "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pdf" to "application/pdf")
    fun docFileName(md: JSONObject, pdf: Boolean): String {
        val ext = if (pdf) "pdf" else md.s("kind").ifEmpty { "pdf" }
        return (md.s("title").replace(Regex("[\\\\/:*?\"<>|]+"), " ").trim().ifEmpty { "TrivediAI document" }).take(60) + "." + ext
    }
    /** Gets the made file and opens it in the phone's Word / Excel / PowerPoint / PDF app, or shares it with Android's share sheet. */
    fun docFile(ctx: Context, md: JSONObject, pdf: Boolean, share: Boolean) = scope.launch {
        toast("Getting the file…")
        try {
            val bytes = Api.fetch(Api.fileUrl(md.s("job"), if (pdf) "pdf" else ""))
            val name = docFileName(md, pdf); val mime = DOCMIME[if (pdf) "pdf" else md.s("kind")] ?: "application/octet-stream"
            if (share) FileSkills.share(ctx, name, mime, bytes)
            else if (!FileSkills.view(ctx, name, mime, bytes)) { say("No app on this phone opens this kind of file. Choose Share to send it to one, or Save to keep it."); }
        } catch (e: Exception) { say(e.message ?: "The file could not be downloaded.") }
    }
    fun docSave(ctx: Context, md: JSONObject, pdf: Boolean) {
        FileSkills.download(ctx, Api.fileUrl(md.s("job"), if (pdf) "pdf" else "", dl = true), docFileName(md, pdf)); toast("Downloading to Downloads › TrivediAI")
    }
    fun tryAgain(md: JSONObject) {
        val ask = md.optJSONObject("ask") ?: return
        if (md.s("mode") == "doc") { mode = "doc"; picked = true; docKind = ask.s("kind").ifEmpty { "auto" }; docCtx = ask.s("context"); sendDoc(ask.s("prompt").ifEmpty { md.s("prompt") }); return }
        if (md.s("mode") == "ad") { adShape = ask.s("shape").ifEmpty { "tall" }; adLen = ask.optInt("length", 30); adVoice = ask.s("voice").let { if (it == "upload") "woman" else it.ifEmpty { "woman" } }; mode = "ad"; picked = true; input = ask.s("prompt"); bump(); return }
        mode = md.s("mode"); picked = true; shape = ask.s("shape").ifEmpty { "auto" }; secs = ask.optInt("seconds", 5); againing = true
        sendMedia(ask.s("prompt").ifEmpty { md.s("prompt") })
    }
    fun changeThis(md: JSONObject) {   // "Change this": the finished picture/video becomes the starting point of the next one
        attach = Att(null, if (md.s("mode") == "video") "your video" else "your picture", video = md.s("mode") == "video", from = md.s("job"))
        mode = md.s("mode"); picked = true; bump()
    }
    fun cancel(md: JSONObject) = scope.launch {
        val p = when (md.s("mode")) { "ad" -> "ad/cancel"; else -> "media/cancel" }
        try { Api.post(p, JSONObject().put("job", md.s("job"))) } catch (e: Exception) { say(e.message ?: "") }
        poll(md)
    }
    fun sendAd(text: String) {
        if (text.length < 10) { say("Paste the script of the ad (what it should say or show)."); return }
        val voice = adVoice; val a = attach
        if (voice == "upload" && (a == null || !a.audio || a.uri == null)) { say("Add your voice recording with + first, or pick another voice."); return }
        val c = ensureChat(); val ms = c.msgs!!
        val ask = JSONObject().put("prompt", text).put("shape", adShape).put("length", adLen).put("voice", voice)
        val ps = more.toList()
        val md = JSONObject().put("key", "k" + newId()).put("mode", "ad").put("phase", "plan").put("state", if (voice == "upload" || ps.isNotEmpty()) "uploading" else "waiting").put("ask", ask).put("picNames", JSONArray(ps.map { it.name }))
        ms.add(JSONObject().put("role", "user").put("content", text).put("ask", "ad").apply { if (ps.isNotEmpty()) put("pics", ps.size) })
        ms.add(JSONObject().put("role", "assistant").put("content", "").put("media", md))
        attach = null; more.clear(); input = ""; bump(); save()
        scope.launch {
            try {
                val r = Api.post("ad", JSONObject().put("script", text).put("shape", adShape).put("length", adLen).put("voice", voice).put("pics", ps.size))
                val job = r.getJSONObject("job"); md.put("job", job.s("id")); save()
                if (voice == "upload") Api.upload(app, "ad/upload?job=" + md.s("job"), a!!.uri!!, a.name) { p -> md.put("pct", p); bump() }
                ps.forEachIndexed { i, f -> Api.upload(app, "ad/upload?job=" + md.s("job") + "&kind=pic" + (i + 1), f.uri!!, f.name) { p -> md.put("pct", p); bump() } }
                if (voice == "upload" || ps.isNotEmpty()) { Api.post("ad/start", JSONObject().put("job", md.s("job"))); md.put("state", "waiting") }
                applyJob(md, job, 0)
            } catch (e: Exception) { md.put("state", "failed"); md.put("error", e.message) }
            save(); bump(); watch()
        }
    }
    fun makeAd(md: JSONObject) = scope.launch {
        try {
            val r = Api.post("ad/go", JSONObject().put("job", md.s("job")).put("scenes", md.optJSONArray("plan") ?: JSONArray()))
            val j = r.getJSONObject("job"); md.put("plan", j.optJSONArray("scenes") ?: md.optJSONArray("plan")); md.put("state", "waiting"); md.put("phase", "make"); applyJob(md, j, 0)
        } catch (e: Exception) { say(e.message ?: ""); return@launch }
        save(); bump(); watch()
    }
    fun applyJob(md: JSONObject, j: JSONObject, now: Long) {
        val skew = if (now > 0) System.currentTimeMillis() - now else 0
        val was = md.s("state")
        if (j.s("state") != "new" && j.s("state").isNotEmpty()) md.put("state", j.s("state"))
        md.put("progress", j.optInt("progress")); if (j.optInt("eta") > 0) md.put("eta", j.optInt("eta")); md.put("ahead", j.optInt("ahead"))
        if (j.optLong("started") > 0) md.put("started", j.optLong("started") + skew)
        if (j.s("error").isNotEmpty()) md.put("error", j.s("error"))
        if (j.s("state") == "done" && j.optLong("started") > 0 && j.optLong("ended") > 0) md.put("took", j.optLong("ended") - j.optLong("started"))
        if (j.s("note").isNotEmpty()) md.put("note", j.s("note"))
        if (md.s("mode") == "doc") {
            if (j.s("docKind").isNotEmpty()) md.put("kind", j.s("docKind")); if (j.s("docTitle").isNotEmpty()) md.put("title", j.s("docTitle"))
            val fs = j.optJSONObject("files")
            fun has(k: String): Boolean { val v = fs?.opt(k); return v != null && v != JSONObject.NULL && v != false && v != "" && v != 0 }
            md.put("hasPdf", has("pdf")); md.put("hasPic", has("preview")); md.put("hasSheet", has("previewHtml"))
        }
        if (md.s("mode") == "ad") {
            if (j.s("phase").isNotEmpty()) md.put("phase", j.s("phase")); md.put("note", j.s("note")); if (j.optDouble("seconds", 0.0) > 0) md.put("seconds", j.optDouble("seconds"))
            if (j.s("state") == "review" && !md.has("plan")) { md.put("plan", JSONArray((j.optJSONArray("scenes") ?: JSONArray()).toString())); if (kit == null) loadKit() }
        }
        if (was != md.s("state") && (md.s("state") == "done" || md.s("state") == "review" || md.s("state") == "failed") && !foreground) Jobs.notifyDone(app, md)
    }
    suspend fun poll(md: JSONObject) {
        try {
            val r = Api.get((if (md.s("mode") == "ad") "ad/job" else "media/job") + "?job=" + Uri.encode(md.s("job")))
            applyJob(md, r.getJSONObject("job"), r.optLong("now")); md.put("miss", 0)
        } catch (e: ApiError) { val n = md.optInt("miss") + 1; md.put("miss", n); if (e.status == 400 || e.status == 404 || n > 40) { md.put("state", "failed"); md.put("error", e.message ?: "Lost track of it.") } }
        catch (e: Exception) { md.put("miss", md.optInt("miss") + 1) }
        save(); bump()
    }
    private var watching: Job? = null
    fun openJobs(): List<JSONObject> = chats.flatMap { c -> (c.msgs ?: emptyList()).mapNotNull { it.optJSONObject("media") } }
        .filter { it.s("job").isNotEmpty() && (it.s("state") == "waiting" || it.s("state") == "working") && it.s("mode") != "code" }
    fun watch() {
        if (watching?.isActive == true || Api.demo) return
        watching = scope.launch {
            while (true) {
                val open = openJobs(); Jobs.remember(app, open)
                if (open.isEmpty()) break
                delay(3000); for (md in open) poll(md)
            }
        }
    }

    // ---------------- brand kit (for ads) ----------------
    fun loadKit() = scope.launch { try { kit = Api.get("brand"); bump() } catch (e: Exception) { } }
}
