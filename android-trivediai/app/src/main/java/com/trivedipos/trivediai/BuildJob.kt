package com.trivedipos.trivediai

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * My code keeps building on the Mac while the app is closed (1.1.3). The phone version of startJob / follow / take in cloud/site/ai/mycode/mycode.js,
 * with the same server routes (cloud/src/ai.js): POST build/job, GET build/job, POST build/job/stop, POST build/job/have.
 * The phone hands the whole small project to the Mac once; the Mac runs every step; the phone only asks what is new and brings its own files up to date.
 * What the phone remembers about it (Job) is kept with the project, so a build is picked up after the app was closed.
 * Pure Kotlin and files, no Android: every rule here is tested with a pretend Mac (BuildJobTest).
 */
object BuildJobs {
    const val BEAT_MS = 1500L              // between two looks while the app is on the screen
    const val AWAY_MS = 5000L              // between two tries while the internet or the Mac cannot be reached
    const val OLD_MAC_MS = 10L * 60L * 1000L   // an older Mac program is not asked again for this long
    const val KEPT_MS = 8L * 24L * 3600L * 1000L   // the Mac removes a finished build after 7 days
    val LIVE = setOf("working", "waiting")

    const val CLOSE_NOTE = "You can close this app. Your AI computer keeps building, and it will be here when you come back."
    const val BACK_LIVE = "Your AI computer kept building while the app was closed. It is still working."
    const val BACK_DONE = "Your AI computer kept building while the app was closed. Here is what it did."
    const val LOST = "This build is no longer on the AI computer. Ask again and it carries on with what is here."
    const val SIGNED_OUT = "You are signed out. Sign in again and this build is picked up."
    const val NO_ROOM = "This phone has no room left for your apps. Delete something you no longer need, then ask again."
    const val NO_ROOM_JOB = "This app could not be kept on this phone. It is still on your AI computer: make some room, then open My code again."
    const val STOPPED = "Stopped, as you asked."
    fun bothKept(rel: String, copy: String) = "$rel was changed on this phone while your AI computer was building. Both are kept: the new one is $rel, yours is $copy."
    fun notDeleted(rel: String) = "Your AI computer deleted $rel, but it was changed on this phone meanwhile, so it was kept."
    fun notKept(rel: String) = "$rel could not be kept on this phone because of its name."

    /** One build on the Mac, as the phone remembers it. id: this phone's secret for it. who: the login that started it; nobody else is shown it. */
    class Job(val id: String, val who: String, val made: Long) {
        var n = 0                 // steps this phone has
        var f = 0                 // file changes this phone has
        var on = false            // the Mac said it has the build
        var stop = false          // the person pressed Stop
        var told = false          // the Mac knows about Stop
        val base = LinkedHashMap<String, String>()   // path -> fingerprint of the file as the Mac has it; another one on the phone means it was changed here
        val next = LinkedHashMap<String, String>()   // what is being written at this moment (the app may be closed halfway)

        fun toJson(): JSONObject = JSONObject().put("id", id).put("who", who).put("made", made).put("n", n).put("f", f).put("on", on).put("stop", stop).put("told", told)
            .put("base", map(base)).put("next", map(next))
        private fun map(m: Map<String, String>): JSONObject { val o = JSONObject(); for (e in m) o.put(e.key, e.value); return o }
    }

    fun fromJson(o: JSONObject?): Job? {
        if (o == null || !Regex("[a-f0-9]{32}").matches(o.optString("id")) || o.optString("who").isEmpty()) return null
        val j = Job(o.optString("id"), o.optString("who"), o.optLong("made"))
        j.n = maxOf(0, o.optInt("n")); j.f = maxOf(0, o.optInt("f"))
        j.on = o.optBoolean("on"); j.stop = o.optBoolean("stop"); j.told = o.optBoolean("told")
        for ((name, into) in listOf("base" to j.base, "next" to j.next)) { val m = o.optJSONObject(name) ?: continue; for (k in m.keys()) into[k] = m.optString(k) }
        return j
    }

    fun newId(): String { val b = ByteArray(16); SecureRandom().nextBytes(b); return b.joinToString("") { "%02x".format(it.toInt() and 0xff) } }
    fun mark(b: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(b).joinToString("") { "%02x".format(it.toInt() and 0xff) }
    fun mark(text: String): String = mark(text.toByteArray())

    /** The internet or the Mac cannot be reached right now: wait, do not give up. */
    fun away(status: Int): Boolean = status == 0 || status == 502 || status == 503 || status == 504

    /** The whole project as path -> text, or null when it cannot be handed over at once (then the phone builds the step-by-step way). */
    fun whole(root: File): LinkedHashMap<String, String>? {
        val list = BuildLogic.listFiles(root)
        if (list.size > BuildLogic.MAX_FILES) return null
        val out = LinkedHashMap<String, String>(); var n = 0L
        for ((rel, _) in list) {
            val f = BuildLogic.resolve(root, rel) ?: return null
            val t = try { f.readText() } catch (e: Exception) { return null }
            n += t.length
            if (t.length > BuildLogic.MAX_FILE || n > BuildLogic.MAX_PROJECT) return null
            out[rel] = t
        }
        return out
    }

    /** Puts text in a file in one move: a phone that stops halfway leaves the old file, never half a file. */
    fun put(f: File, text: String) {
        val dir = f.parentFile
        if (dir != null && !dir.isDirectory && !dir.mkdirs()) throw java.io.IOException("no folder")
        val part = File(dir, "." + f.name + ".part")
        try { part.writeText(text); if (!part.renameTo(f)) throw java.io.IOException("not kept") } finally { if (part.exists()) part.delete() }
    }

    /** A free name for the phone's own copy: index.html -> index-phone-copy.html, index-phone-copy-2.html, ... */
    fun spare(root: File, rel: String): String {
        val dot = rel.lastIndexOf('.'); val end = rel.substring(dot); val stem = rel.substring(0, dot).take(BuildLogic.MAX_PATH - 30)
        var i = 1
        while (true) { val name = stem + "-phone-copy" + (if (i == 1) "" else "-$i") + end; if (BuildLogic.resolve(root, name)?.exists() == false) return name; i++ }
    }

    /** The files the Mac made go into the project. A file that was changed on the phone meanwhile is never lost: it is kept under another name. Returns what to tell the person. */
    fun take(root: File, job: Job, files: Map<String, String>, gone: List<String>): List<String> {
        val notes = ArrayList<String>()
        fun known(rel: String, now: String) = now == job.base[rel] || now == job.next[rel]
        for ((rel, text) in files) {
            val f = if (BuildLogic.safeRel(rel) == rel) BuildLogic.resolve(root, rel) else null
            if (f == null || f.isDirectory) { notes.add(notKept(rel)); continue }
            val want = mark(text)
            if (f.isFile) {
                val mine = f.readBytes(); val now = mark(mine)
                if (now == want) { job.base[rel] = want; continue }
                if (!known(rel, now)) { val copy = spare(root, rel); File(root, copy).writeBytes(mine); notes.add(bothKept(rel, copy)) }
            }
            put(f, text); job.base[rel] = want
        }
        for (rel in gone) {
            val f = (if (BuildLogic.safeRel(rel) == rel) BuildLogic.resolve(root, rel) else null) ?: continue
            if (f.isFile) { if (known(rel, mark(f.readBytes()))) f.delete() else notes.add(notDeleted(rel)) }
            job.base.remove(rel)
        }
        return notes
    }

    /** The history lines that are new: the end of the old list is the start of the new one (the list keeps the last 30). */
    fun added(old: List<JSONObject>, now: List<JSONObject>): List<JSONObject> {
        fun key(o: JSONObject) = o.optString("do") + "\n" + o.optString("path") + "\n" + o.optString("result")
        val a = old.map { key(it) }; val b = now.map { key(it) }
        for (k in minOf(a.size, b.size) downTo 1) if (a.subList(a.size - k, a.size) == b.subList(0, k)) return now.subList(k, now.size)
        return now
    }

    // ---------- the build ----------
    interface Net { suspend fun get(path: String): JSONObject; suspend fun post(path: String, body: JSONObject): JSONObject }   // both throw ApiError

    /** The project on this phone, as the build sees it. */
    interface Desk {
        val root: File
        val name: String
        val task: String
        val history: MutableList<JSONObject>
        val state: BuildLogic.State
        var asking: Boolean
        var job: Job?
        val stopping: Boolean                        // the person pressed Stop
        fun login(who: String)                       // who is signed in right now
        fun say(kind: String, text: String)
        fun show(status: String, onMac: Boolean, away: Boolean)
        fun keep(): Boolean                          // everything about the project is written down; false: no room
        suspend fun pause(ms: Long)
        fun now(): Long
    }

    class Stopped : Exception()
    class NotYours : Exception()                     // somebody else is signed in now: nothing is shown and nothing is thrown away
    class SignedOut : Exception()
    class Trouble(msg: String) : Exception(msg)

    @Volatile var oldMacUntil = 0L                   // an older Mac program answered: build the old way until then

    /** The name of the login that is signed in, or "" when the server does not say. */
    suspend fun whoami(net: Net): String =
        try { net.get("apps").optJSONObject("books")?.optString("user") ?: "" } catch (e: ApiError) { if (e.status == 403 || e.status == 404) "" else throw e }

    /** true: the Mac has the build, follow() it. false: build the step-by-step way (older Mac program, or the app is too big to hand over at once). */
    suspend fun start(net: Net, d: Desk): Boolean {
        fun oldWay(): Boolean { if (d.job != null) { d.job = null; d.keep() }; return false }
        while (true) {
            if (d.stopping || d.job?.stop == true) {
                val j = d.job ?: throw Stopped()
                j.stop = true; d.keep(); return true   // the Mac may have it already (the answer was lost on the way): follow() makes sure it stops
            }
            if (d.now() < oldMacUntil) return oldWay()
            try {
                val who = whoami(net)
                if (who.isEmpty()) return oldWay()
                d.login(who)
                if (d.job != null && d.job?.who != who) throw NotYours()
                if (d.stopping) continue
                val files = whole(d.root) ?: return oldWay()
                val j = d.job ?: Job(newId(), who, d.now()).also { for (e in files) it.base[e.key] = mark(e.value) }
                if (d.job == null) { d.job = j; if (!d.keep()) { d.job = null; throw Trouble(NO_ROOM) } }   // written down BEFORE it is sent: a build is never lost
                val fo = JSONObject(); for (e in files) fo.put(e.key, e.value)
                val st = JSONObject().put("reads", JSONArray(d.state.reads.toList())).put("preview", d.state.preview ?: JSONObject.NULL)
                val r = net.post("build/job", JSONObject().put("id", j.id).put("task", d.task).put("history", JSONArray(d.history.toList())).put("state", st)
                    .put("project", JSONObject().put("name", d.name).put("files", fo)))
                if (r.optString("id").isEmpty()) { oldMacUntil = d.now() + OLD_MAC_MS; return oldWay() }
                j.on = true; d.keep(); return true
            } catch (e: ApiError) {
                if (e.status == 401) throw SignedOut()
                if (e.status == 413 || e.status == 404) return oldWay()
                if (!away(e.status)) { d.job = null; d.keep(); throw e }
                d.show(if (e.status == 0) "Waiting for the internet" else "Waiting for the AI computer", false, true)
                d.pause(AWAY_MS)   // asking again with the same id starts it once, so waiting here is safe
            }
        }
    }

    /** Asks what is new until the build has ended. back: the app was closed meanwhile. */
    suspend fun follow(net: Net, d: Desk, back: Boolean) {
        var first = true
        while (true) {
            val j = d.job ?: return
            if (d.stopping && !j.stop) { j.stop = true; d.keep() }
            val r: JSONObject
            try {
                if (j.stop && !j.told) { d.show("Stopping", false, false); net.post("build/job/stop", JSONObject().put("id", j.id)); j.told = true; d.keep() }
                r = net.get("build/job?id=" + j.id + "&from=" + j.n + "." + j.f)
            } catch (e: ApiError) {
                if (e.status == 401) throw SignedOut()
                if (away(e.status)) { d.show((if (j.stop) "Stopping. " else "") + (if (e.status == 0) "Waiting for the internet" else "Waiting for the AI computer"), false, true); d.pause(AWAY_MS); continue }
                if (e.status != 404) throw e
                // Not there: lost, or somebody else is signed in now (the server gives a build only to the login that started it).
                val who = try { whoami(net) } catch (x: ApiError) { if (x.status == 401) throw SignedOut(); if (!away(x.status)) throw x; d.show("Waiting for the internet", false, true); d.pause(AWAY_MS); continue }
                if (who.isNotEmpty()) d.login(who)
                if (who != j.who) throw NotYours()
                d.job = null; d.keep()
                if (j.stop) throw Stopped()
                throw Trouble(LOST)
            }
            val state = r.optString("state"); val live = state in LIVE
            if (first) { first = false; if (back) d.say("ai", if (live && !j.stop) BACK_LIVE else BACK_DONE) }
            d.show(if (j.stop && live) "Stopping" else r.optString("status").ifEmpty { if (live) "Working" else "Finishing" }, live, false)
            if (!answer(d, j, r)) throw Trouble(NO_ROOM_JOB)
            if (r.optBoolean("more")) continue
            if (!live) {
                d.asking = state == "asking"; d.job = null
                if (!d.keep()) { d.job = j; throw Trouble(NO_ROOM_JOB) }
                try { net.post("build/job/have", JSONObject().put("id", j.id)) } catch (e: ApiError) { /* the Mac removes it by itself after a week */ }
                return
            }
            d.pause(BEAT_MS)
        }
    }

    /** What the Mac did since last time goes into this phone's copy. false: it could not be written down (nothing is lost: the Mac still has it). */
    private fun answer(d: Desk, j: Job, r: JSONObject): Boolean {
        val files = LinkedHashMap<String, String>()
        r.optJSONObject("files")?.let { o -> for (k in o.keys()) { val t = o.opt(k); if (t is String) files[k] = t } }
        val gone = r.optJSONArray("gone").let { a -> if (a == null) emptyList() else (0 until a.length()).map { a.optString(it) } }
        val notes: List<String>
        var fresh = files.isNotEmpty() || gone.isNotEmpty() || r.optInt("n") > j.n || r.optInt("f") > j.f   // nothing new: nothing is written to the phone's memory
        if (files.isNotEmpty()) { j.next.clear(); for (e in files) j.next[e.key] = mark(e.value); if (!d.keep()) return false }
        try { notes = take(d.root, j, files, gone) } catch (e: java.io.IOException) { return false }
        j.next.clear()
        r.optJSONArray("steps")?.let { a -> for (i in 0 until a.length()) { val s = a.optJSONObject(i) ?: continue; d.say(s.optString("kind").let { if (it in setOf("did", "ai", "ask", "error")) it else "ai" }, s.optString("text")) } }
        for (t in notes) d.say("error", t)
        r.optJSONArray("history")?.let { a ->
            val now = (0 until a.length()).mapNotNull { a.optJSONObject(it) }.takeLast(30)
            val more = added(d.history, now)
            if (more.isNotEmpty()) fresh = true
            if (more.any { BuildLogic.isTooBig(it.optString("result")) }) d.say("error", BuildLogic.NOT_ADDED)
            d.history.clear(); d.history.addAll(now)
        }
        r.optJSONObject("st")?.let { s ->
            d.state.reads.clear(); s.optJSONArray("reads")?.let { a -> for (i in 0 until a.length()) d.state.reads.add(a.optString(i)) }
            d.state.preview = if (s.isNull("preview")) null else s.optString("preview").ifEmpty { null }
        }
        j.n = maxOf(j.n, r.optInt("n")); j.f = maxOf(j.f, r.optInt("f"))
        return !fresh || d.keep()
    }
}
