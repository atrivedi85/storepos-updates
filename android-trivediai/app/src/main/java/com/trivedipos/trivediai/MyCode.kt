package com.trivedipos.trivediai

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * My code (Dec 30 2026, owner asked): every member can build their own small web apps on their own phone or tablet, the same loop as the
 * Windows app (desktop-trivediai/lib/builder.js) against /api/tai/build/step and /api/tai/build/read. The server answers ONE action per step;
 * this device owns the files (files/mycode/<id>/) and does the action (BuildLogic.kt). Nothing is ever run or installed here: plain web pages only.
 * 1.1.3: when the Mac can, it runs the whole build by itself and this device only follows it (BuildJob.kt), so a build goes on with the app closed and
 * is picked up by resume(). An older Mac program: the step-by-step loop() below, as before.
 * Kept on this device: files/mycode/index.json (the list), files/mycode/<id>.json (the steps shown and what the server needs to carry on).
 */
object MyCode {
    class Step(val kind: String, val text: String)   // kind: "you", "ai", "did", "error", "ask"
    class Project(val id: String, name: String, upd: Long) {
        var name by mutableStateOf(name)
        var upd by mutableStateOf(upd)
        val steps = mutableStateListOf<Step>()
        var preview: String? = null
        var job by mutableStateOf<BuildJobs.Job?>(null)   // the build the Mac has for this project, until this phone has all of it
    }

    val list = mutableStateListOf<Project>()          // newest first
    var busyId by mutableStateOf<String?>(null)       // the project the AI is working in, or null
    var status by mutableStateOf("")                  // short words while working
    var onMac by mutableStateOf(false)                // the Mac is running this build by itself: the app may be closed
    var away by mutableStateOf(false)                 // waiting for the internet or the Mac
    var me by mutableStateOf<String?>(null)           // the login that is signed in, as far as this app knows
    var front = false                                 // My code is on the screen
    /** A project with a build that somebody else started is not shown (its files stay on the phone for that person). */
    fun mine(p: Project): Boolean { val j = p.job; return j == null || j.who == me }
    private var resuming = false

    private const val KEEP_STEPS = 200
    private const val KEEP_HISTORY = 30
    private const val POLL_MS = 1000L
    private const val POLL_MAX_MS = 10L * 60L * 1000L
    private const val MAX_TASK = 4000
    private const val MAX_NAME = 60
    private const val MAX_FAILS = 6                   // the AI's own mistakes in a row before the loop gives up
    private val ID = Regex("[a-z0-9]{1,40}")

    private class Problem(msg: String) : Exception(msg)
    private class Stopped : Exception()
    /** What the server needs to carry on with a project (kept in <id>.json). */
    private class Mem {
        val history = ArrayList<JSONObject>()
        val state = BuildLogic.State()
        var task = ""
        var asking = false   // the AI asked a question: the next words are the answer
    }

    private val mems = HashMap<String, Mem>()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var loaded = false
    @Volatile private var stopFlag = false

    private val net: BuildJobs.Net get() = if (Api.demo) DemoMac else object : BuildJobs.Net {
        override suspend fun get(path: String) = Api.get(path)
        override suspend fun post(path: String, body: JSONObject) = Api.post(path, body)
    }
    private val noDisk get() = Api.demo && !Demo.jobs   // screenshots with made-up projects write nothing
    private fun home(ctx: Context): File { val d = File(ctx.filesDir, if (Api.demo) "mycode-demo" else "mycode"); d.mkdirs(); return d }
    private fun mem(p: Project): Mem { var m = mems[p.id]; if (m == null) { m = Mem(); mems[p.id] = m }; return m }
    private fun clip(s: String, n: Int): String = if (s.length > n) s.substring(0, n) else s
    private fun cleanName(name: String): String { val n = clip(name.replace(Regex("\\s+"), " ").trim(), MAX_NAME).trim(); return if (n.isEmpty()) "My project" else n }

    // ---------- the list ----------
    fun load(ctx: Context) {
        if (loaded || noDisk) return
        loaded = true
        try {
            val a = JSONArray(File(home(ctx), "index.json").readText())
            list.clear()
            for (i in 0 until a.length()) {
                val o = a.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (!ID.matches(id)) continue
                val p = Project(id, cleanName(o.optString("name")), o.optLong("upd"))
                readProject(ctx, p)
                list.add(p)
            }
        } catch (e: Exception) { /* nothing saved yet */ }
    }

    private fun index(ctx: Context) {
        if (noDisk) return
        try {
            val a = JSONArray()
            for (p in list) a.put(JSONObject().put("id", p.id).put("name", p.name).put("upd", p.upd))
            BuildJobs.put(File(home(ctx), "index.json"), a.toString())
        } catch (e: Exception) { /* the list is still in memory */ }
    }

    private fun readProject(ctx: Context, p: Project) {
        try {
            val o = JSONObject(File(home(ctx), p.id + ".json").readText())
            val m = mem(p)
            val st = o.optJSONArray("steps")
            if (st != null) for (i in 0 until st.length()) { val s = st.optJSONObject(i) ?: continue; p.steps.add(Step(s.optString("k"), s.optString("t"))) }
            val h = o.optJSONArray("history")
            if (h != null) for (i in 0 until h.length()) { val x = h.optJSONObject(i) ?: continue; m.history.add(x) }
            m.task = o.optString("task")
            m.asking = o.optBoolean("asking")
            val pv = o.optString("preview")
            p.preview = if (pv.isEmpty()) null else pv
            m.state.preview = p.preview
            p.job = BuildJobs.fromJson(o.optJSONObject("job"))
        } catch (e: Exception) { /* a new project */ }
    }

    /** Everything about one project as text. Call on the main thread; the writing can happen anywhere. */
    private fun snapshot(p: Project): String {
        val m = mem(p)
        val st = JSONArray()
        for (s in p.steps) st.put(JSONObject().put("k", s.kind).put("t", s.text))
        val h = JSONArray()
        for (x in m.history) h.put(x)
        return JSONObject().put("steps", st).put("history", h).put("task", m.task).put("asking", m.asking).put("preview", p.preview ?: "").put("job", p.job?.toJson() ?: JSONObject.NULL).toString()
    }
    private fun writeProject(ctx: Context, id: String, text: String): Boolean {
        if (noDisk) return true
        return try { BuildJobs.put(File(home(ctx), "$id.json"), text); true } catch (e: Exception) { false }
    }
    private fun save(ctx: Context, p: Project) { writeProject(ctx, p.id, snapshot(p)) }

    private fun add(p: Project, s: Step) {
        p.steps.add(s)
        while (p.steps.size > KEEP_STEPS) p.steps.removeAt(0)
    }

    fun create(ctx: Context, name: String): Project {
        load(ctx)
        val now = System.currentTimeMillis()
        val id = "p" + java.lang.Long.toString(now, 36) + java.lang.Long.toString((Math.random() * 1295.0).toLong() + 36L, 36)
        val p = Project(id, cleanName(name), now)
        list.add(0, p)
        dir(ctx, p)
        save(ctx, p)
        index(ctx)
        return p
    }

    fun rename(ctx: Context, p: Project, name: String) {
        p.name = cleanName(name)
        index(ctx)
    }

    fun delete(ctx: Context, p: Project) {
        if (busyId == p.id) { S.toast("The AI is still working in this project. Tap Stop first."); return }
        p.job?.let { j -> scope.launch { try { net.post("build/job/stop", JSONObject().put("id", j.id)); net.post("build/job/have", JSONObject().put("id", j.id)) } catch (e: Exception) { /* the Mac removes it by itself */ } } }
        list.remove(p)
        mems.remove(p.id)
        if (ID.matches(p.id)) {
            try { File(home(ctx), p.id).deleteRecursively() } catch (e: Exception) { /* tried */ }
            try { File(home(ctx), p.id + ".json").delete() } catch (e: Exception) { /* tried */ }
        }
        index(ctx)
    }

    // ---------- the project's files ----------
    fun dir(ctx: Context, p: Project): File { val d = File(home(ctx), p.id); d.mkdirs(); return d }
    fun files(ctx: Context, p: Project): List<Pair<String, Long>> = try { BuildLogic.listFiles(dir(ctx, p)) } catch (e: Exception) { emptyList() }
    fun entry(ctx: Context, p: Project): String? = try { BuildLogic.entry(dir(ctx, p), p.preview) } catch (e: Exception) { null }
    fun read(ctx: Context, p: Project, path: String): ByteArray? {
        var r = path
        val cut = r.indexOfFirst { it == '?' || it == '#' }
        if (cut >= 0) r = r.substring(0, cut)
        r = r.trimStart('/')
        return try {
            val f = BuildLogic.resolve(dir(ctx, p), r)
            if (f != null && f.isFile && f.length() <= BuildLogic.MAX_FILE.toLong() * 4L) f.readBytes() else null
        } catch (e: Exception) { null }
    }
    fun inlineHtml(ctx: Context, p: Project): String? = try {
        val root = dir(ctx, p)
        val e = BuildLogic.entry(root, p.preview)
        if (e == null) null else BuildLogic.inline(root, e)
    } catch (e: Exception) { null }

    fun letters(ctx: Context, p: Project): Long = try { BuildLogic.projectLetters(dir(ctx, p)) } catch (e: Exception) { 0L }

    // ---------- the loop ----------
    fun send(ctx: Context, p: Project, text: String) {
        val t = text.trim()
        if (t.isEmpty()) return
        if (busyId != null) { S.toast("The AI is still working. Wait for it or tap Stop."); return }
        begin(p)
        add(p, Step("you", t))
        p.upd = System.currentTimeMillis()
        val at = list.indexOf(p)
        if (at > 0) { list.removeAt(at); list.add(0, p) }
        val app = ctx.applicationContext
        save(app, p); index(app)
        scope.launch { work(app, p, t, false) }
    }

    /** Another project of this person whose build is still on the Mac (one build at a time: that one is fetched first), or null. */
    fun waiting(p: Project?): Project? = list.firstOrNull { it !== p && it.job != null && mine(it) }
    fun fetchFirst(ctx: Context, p: Project) {
        if (busyId != null) return
        begin(p)
        say(p, "ai", "This app was still being built on your AI computer. Here it is. Ask for the next one after it.")
        scope.launch { work(ctx.applicationContext, p, null, false) }
    }

    /** The app was opened again (or somebody signed in): pick up the build this person has on the Mac. */
    fun resume(ctx: Context) {
        if (noDisk || resuming) return
        val app = ctx.applicationContext
        load(app)
        if (list.none { it.job != null }) return
        resuming = true
        scope.launch {
            var go: Project? = null
            try {
                for (i in 1..60) {
                    try { me = BuildJobs.whoami(net); break }
                    catch (e: ApiError) { if (!BuildJobs.away(e.status)) break; delay(BuildJobs.AWAY_MS) }
                }
                val who = me
                if (!who.isNullOrEmpty() && busyId == null) {
                    for (p in list.toList()) {
                        val j = p.job ?: continue
                        if (j.who == who) { if (go == null) go = p; continue }
                        // Not this login by name. The server gives a build only to the person who started it: an answer means the same person under a new user name.
                        try { net.get("build/job?id=" + j.id + "&from=" + j.n + "." + j.f); p.job = renamed(j, who); if (go == null) go = p; continue } catch (e: ApiError) { /* somebody else's: not shown */ }
                        if (System.currentTimeMillis() - j.made > BuildJobs.KEPT_MS) { p.job = null; save(app, p) }   // long gone from the Mac: only the project is left
                    }
                }
            } finally { resuming = false }
            val p = go
            if (p != null && busyId == null) { begin(p); work(app, p, null, true) }
        }
    }
    private fun renamed(j: BuildJobs.Job, who: String): BuildJobs.Job? = BuildJobs.fromJson(j.toJson().put("who", who))

    private fun say(p: Project, kind: String, text: String) {
        val last = p.steps.lastOrNull()
        if ((kind == "ai" || kind == "error") && last != null && last.kind == kind && last.text == text) return   // the same words are not said twice in a row
        add(p, Step(kind, text))
    }
    private fun begin(p: Project) { busyId = p.id; stopFlag = false; status = "Starting"; onMac = false; away = false }

    private class Desk(val ctx: Context, val p: Project, val m: Mem) : BuildJobs.Desk {
        override val root: File = dir(ctx, p)
        override val name: String get() = clip(p.name, MAX_NAME)
        override val task: String get() = m.task
        override val history: MutableList<JSONObject> get() = m.history
        override val state: BuildLogic.State get() = m.state
        override var asking: Boolean get() = m.asking; set(v) { m.asking = v }
        override var job: BuildJobs.Job? get() = p.job; set(v) { p.job = v }
        override val stopping: Boolean get() = stopFlag
        override fun login(who: String) { me = who }
        override fun say(kind: String, text: String) = say(p, kind, text)
        override fun show(status: String, onMac: Boolean, away: Boolean) { MyCode.status = status; MyCode.onMac = onMac; MyCode.away = away }
        override fun keep(): Boolean { p.preview = m.state.preview; p.upd = System.currentTimeMillis(); return writeProject(ctx, p.id, snapshot(p)) }
        override suspend fun pause(ms: Long) {   // Stop is felt at once; with the app in the background the Mac is asked less often
            val until = System.currentTimeMillis() + (if (ms <= BuildJobs.BEAT_MS && !front && !S.foreground) 10_000L else ms)
            while (System.currentTimeMillis() < until && !(stopFlag && p.job?.stop != true)) { delay(250); if (front && ms <= BuildJobs.BEAT_MS && until - System.currentTimeMillis() > ms) break }
        }
        override fun now(): Long = System.currentTimeMillis()
    }

    private fun prepare(m: Mem, text: String) {
        if (m.asking && m.history.isNotEmpty() && m.task.isNotBlank()) {
            m.history[m.history.size - 1].put("result", clip("The person answered: $text", 300))   // the answer to the AI's question; the task stays
        } else {
            m.task = clip(text, MAX_TASK)
        }
        m.asking = false
    }

    /** text: what the person asked, or null to only pick up a build that is already on its way. */
    private suspend fun work(ctx: Context, p: Project, text: String?, back: Boolean) {
        var other = false
        try {
            val m = mem(p); val desk = Desk(ctx, p, m)
            var left = p.job != null
            if (left && (p.job?.on == true || BuildJobs.start(net, desk))) {   // first everything of the build the Mac already has
                BuildJobs.follow(net, desk, back)
                left = false
                if (text == null || stopFlag) return
            }
            if (text != null) prepare(m, text) else if (!left) return
            if (BuildJobs.start(net, desk)) BuildJobs.follow(net, desk, false)
            else { onMac = false; away = false; loop(ctx, p) }
        } catch (e: Stopped) {
            say(p, "ai", BuildJobs.STOPPED)
        } catch (e: BuildJobs.Stopped) {
            say(p, "ai", BuildJobs.STOPPED)
        } catch (e: BuildJobs.NotYours) {
            other = true
        } catch (e: BuildJobs.SignedOut) {
            say(p, "error", if (p.job != null) BuildJobs.SIGNED_OUT else "Please sign in again.")
        } catch (e: BuildJobs.Trouble) {
            say(p, "error", e.message ?: "Something went wrong. Try again.")
        } catch (e: ApiError) {
            say(p, "error", e.message ?: "TrivediAI answered with an error. Try again.")
        } catch (e: Problem) {
            say(p, "error", e.message ?: "Something went wrong. Try again.")
        } catch (e: Exception) {
            say(p, "error", "Something went wrong. Try again.")
        } finally {
            busyId = null
            status = ""
            stopFlag = false
            onMac = false
            away = false
            p.upd = System.currentTimeMillis()
            save(ctx, p)
            index(ctx)
        }
        if (other) resume(ctx)   // the person who is signed in now may have a build of their own
    }

    fun stop() {
        if (busyId == null) return
        stopFlag = true
        status = "Stopping"
    }

    private fun note(m: Mem, a: BuildLogic.Action, result: String) {
        val h = JSONObject().put("do", a.kind).put("say", clip(a.say, 200)).put("result", clip(result, 300))
        if (a.path.isNotEmpty()) h.put("path", clip(a.path, 300))
        if (a.cmd.isNotEmpty()) h.put("cmd", clip(a.cmd, 400))
        m.history.add(h)
        while (m.history.size > KEEP_HISTORY) m.history.removeAt(0)
    }

    private fun toAction(o: JSONObject): BuildLogic.Action = BuildLogic.Action(
        kind = o.s("do"),
        path = o.s("path"),
        content = if (o.has("content") && !o.isNull("content")) o.optString("content", "") else null,
        find = if (o.has("find") && !o.isNull("find")) o.optString("find", "") else "",
        replace = if (o.has("replace") && !o.isNull("replace")) o.optString("replace", "") else "",
        cmd = o.s("cmd"),
        url = o.s("url"),
        say = o.s("say"),
        answer = o.s("answer")
    )

    private suspend fun loop(ctx: Context, p: Project) {
        val m = mem(p)
        val root = dir(ctx, p)
        var lastRun: JSONObject? = null
        var fails = 0
        for (step in 1..BuildLogic.MAX_STEPS) {
            if (stopFlag) throw Stopped()
            status = "Step $step: thinking"
            val name = clip(p.name, MAX_NAME)
            val task = m.task
            val last = lastRun
            val body = withContext(Dispatchers.IO) {
                val files = BuildLogic.listFiles(root)
                val open = BuildLogic.openFiles(root, m.state, files)
                val fa = JSONArray()
                for (f in files) fa.put(JSONObject().put("path", f.first).put("size", f.second))
                val oo = JSONObject()
                for (e in open.entries) oo.put(e.key, e.value)
                val ha = JSONArray()
                for (h in m.history) ha.put(h)
                JSONObject().put("task", task).put("history", ha)
                    .put("project", JSONObject().put("name", name).put("files", fa).put("open", oo))
                    .put("lastRun", last ?: JSONObject.NULL)
                    .put("tools", JSONObject().put("node", false).put("npm", false).put("python", false).put("git", false))   // a phone: nothing is installed, nothing can be run
            }
            val id = Api.post("build/step", body).s("id")
            if (id.isEmpty()) throw Problem("The server did not accept the task.")
            val action = toAction(poll(id))
            if (stopFlag) throw Stopped()
            status = "Step $step: working"
            val out = withContext(Dispatchers.IO) { BuildLogic.apply(root, m.state, action) }
            if (action.kind == "run") lastRun = JSONObject().put("cmd", clip(action.cmd, 400)).put("exit", 1).put("out", BuildLogic.PHONE_RUN)
            if (action.kind == "done") note(m, action, clip("Finished. The request was: " + m.task, 300)) else note(m, action, out.reply)
            if (action.kind == "ask_user") m.asking = true
            p.preview = m.state.preview
            p.upd = System.currentTimeMillis()
            if (!out.failed) { add(p, Step(out.kind, out.text)); fails = 0 } else fails++
            if (out.failed && BuildLogic.isTooBig(out.reply)) say(p, "error", BuildLogic.NOT_ADDED)   // 1.1.3: said right away, not only when saving
            val snap = snapshot(p)
            withContext(Dispatchers.IO) { writeProject(ctx, p.id, snap) }
            if (out.end) return
            if (fails >= MAX_FAILS) throw Problem("The AI could not get this right after several tries. Ask again in different words.")
        }
        throw Problem("I stopped after " + BuildLogic.MAX_STEPS + " steps without finishing. You can ask me to carry on.")
    }

    /** Waits for the Mac's answer to one step: asks every second, for at most 10 minutes. */
    private suspend fun poll(id: String): JSONObject {
        val t0 = System.currentTimeMillis()
        var bad = 0
        while (System.currentTimeMillis() - t0 < POLL_MAX_MS) {
            if (stopFlag) throw Stopped()
            var r: JSONObject? = null
            try {
                r = Api.get("build/read?id=" + Uri.encode(id))
                bad = 0
            } catch (e: ApiError) {
                if (e.status != 0) throw e   // the server's own answer (for example its error for this step): show it and stop
                bad++
                if (bad >= 4) throw Problem("Lost the connection to TrivediAI. Check the internet and try again.")
            }
            if (r != null && r.optBoolean("done")) {
                return r.optJSONObject("action") ?: throw Problem("The AI sent an answer the app could not read.")
            }
            delay(POLL_MS)
        }
        throw Problem("The AI took too long to answer (over 10 minutes).")
    }
}
