package com.trivedipos.trivediai

import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.nio.file.Files

/**
 * My code builds that keep going on the Mac with the app closed (1.1.3), the phone's side, with a pretend website + Mac (made-up people and apps).
 * The same cases as cloud/test/ai-mycode-job.test.mjs and ai-mycode-page.test.mjs, and the phone's own: another login, files changed here, no room.
 */
class BuildJobTest {
    private lateinit var root: File
    private lateinit var web: Web
    @Before fun begin() { root = Files.createTempDirectory("mycode-job").toFile(); web = Web(); BuildJobs.oldMacUntil = 0L }
    @After fun end() { root.deleteRecursively() }
    private fun put(rel: String, text: String) { val f = File(root, rel); f.parentFile?.mkdirs(); f.writeText(text) }
    private fun text(rel: String) = File(root, rel).readText()

    private class MacJob(val who: String, val files: LinkedHashMap<String, String>, val task: String) {
        var state = "working"; val steps = ArrayList<Pair<String, String>>(); val ver = LinkedHashMap<String, Int>(); var seq = 0; val history = ArrayList<JSONObject>(); var preview: String? = null
        fun write(rel: String, t: String) { files[rel] = t; ver[rel] = ++seq; steps.add("did" to "Wrote $rel"); history.add(line("write", rel, "Wrote $rel")) }
        fun delete(rel: String) { files.remove(rel); ver[rel] = ++seq; steps.add("did" to "Deleted $rel"); history.add(line("delete", rel, "Deleted $rel")) }
        fun finish(st: String, kind: String, t: String) { state = st; steps.add(kind to t); if (st == "done") history.add(line("done", "", "Finished")) }
    }
    /** The website and the Mac, as cloud/src/ai.js and trivedi_home.py answer. */
    private class Web : BuildJobs.Net {
        var user: String? = "sam"; var offline = false; var macOff = false; var oldMac = false; var loseAnswer = false; var refuse = ""; var tooBig = false; var chunk = 100
        val jobs = HashMap<String, MacJob>(); val asked = ArrayList<String>(); var plan: (MacJob) -> Unit = {}
        private fun door(path: String): String { asked.add(path.substringBefore('?')); if (offline) throw ApiError(0, "No connection"); return user ?: throw ApiError(401, "Please sign in again.") }
        override suspend fun post(path: String, body: JSONObject): JSONObject {
            val u = door(path); val id = body.getString("id"); val key = "$u|$id"
            if (macOff) throw ApiError(503, "Your Mac is not connected right now.")
            if (path == "build/job") {
                if (tooBig) throw ApiError(413, "Too big")
                if (oldMac) return JSONObject().put("available", false)
                if (refuse.isNotEmpty()) throw ApiError(400, refuse)
                if (!jobs.containsKey(key)) {
                    val fo = body.getJSONObject("project").getJSONObject("files"); val m = LinkedHashMap<String, String>(); for (k in fo.keys()) m[k] = fo.getString(k)
                    val j = MacJob(u, m, body.getString("task")); val h = body.getJSONArray("history"); for (i in 0 until h.length()) j.history.add(h.getJSONObject(i))
                    jobs[key] = j; plan(j)
                }
                if (loseAnswer) { loseAnswer = false; throw ApiError(0, "No connection") }
                return JSONObject().put("id", id)
            }
            val j = jobs[key]
            if (path == "build/job/have") { if (j != null && j.state !in BuildJobs.LIVE) jobs.remove(key); return JSONObject().put("ok", true) }
            if (j == null) throw ApiError(404, "This build is no longer on the AI computer.")
            if (j.state in BuildJobs.LIVE) j.finish("stopped", "ai", "Stopped, as you asked.")
            return JSONObject().put("state", j.state)
        }
        override suspend fun get(path: String): JSONObject {
            val u = door(path)
            if (path == "apps") return JSONObject().put("apps", JSONArray()).put("books", JSONObject().put("on", false).put("user", u))
            if (macOff) throw ApiError(503, "Your Mac is not connected right now.")
            val g = Regex("""id=([a-f0-9]{32})&from=(\d+)\.(\d+)""").find(path)!!.groupValues
            val j = jobs[u + "|" + g[1]] ?: throw ApiError(404, "This build is no longer on the AI computer.")
            val n = g[2].toInt(); val f = g[3].toInt(); val steps = JSONArray(); for (s in j.steps.drop(n)) steps.put(JSONObject().put("kind", s.first).put("text", s.second))
            val files = JSONObject(); val gone = JSONArray(); var upto = f; val new = j.ver.entries.filter { it.value > f }.sortedBy { it.value }
            for (e in new.take(chunk)) { val t = j.files[e.key]; if (t != null) files.put(e.key, t) else gone.put(e.key); upto = e.value }
            return JSONObject().put("state", j.state).put("step", j.steps.size).put("status", if (j.state == "working") "Step 1: thinking" else "").put("steps", steps).put("n", j.steps.size).put("files", files).put("gone", gone).put("f", upto)
                .put("more", new.size > chunk).put("history", JSONArray(j.history.takeLast(30))).put("st", JSONObject().put("reads", JSONArray()).put("preview", j.preview ?: JSONObject.NULL))
        }
        fun only() = jobs.values.single()
    }
    private class Closed : RuntimeException()   // the app was closed at this moment

    /** The project on the phone. disk: what is written down; again(): the app opened again, only from what was written down. */
    private inner class Phone(var disk: String = "") : BuildJobs.Desk {
        override val root = this@BuildJobTest.root
        override val name = "Sample app"; override var task = "A tip helper"; override val history = ArrayList<JSONObject>(); override val state = BuildLogic.State(); override var asking = false
        override var job: BuildJobs.Job? = null; override var stopping = false; var full = false; var who = ""; var ticks = 0; var clock = 1000L; var writes = 0
        val said = ArrayList<Pair<String, String>>(); val shown = ArrayList<String>(); var onPause: (Int) -> Unit = {}
        init { if (disk.isNotEmpty()) { val o = JSONObject(disk); task = o.getString("task"); job = BuildJobs.fromJson(o.optJSONObject("job")); val a = o.getJSONArray("said"); for (i in 0 until a.length()) said.add(a.getJSONArray(i).getString(0) to a.getJSONArray(i).getString(1)); val h = o.getJSONArray("history"); for (i in 0 until h.length()) history.add(h.getJSONObject(i)) } }
        override fun login(who: String) { this.who = who }
        override fun say(kind: String, text: String) { said.add(kind to text) }
        override fun show(status: String, onMac: Boolean, away: Boolean) { if (shown.lastOrNull() != status) shown.add(status) }
        override fun keep(): Boolean {
            if (full) return false
            writes++; disk = JSONObject().put("task", task).put("job", job?.toJson() ?: JSONObject.NULL).put("said", JSONArray(said.map { JSONArray(listOf(it.first, it.second)) })).put("history", JSONArray(history.toList())).toString(); return true
        }
        override suspend fun pause(ms: Long) { clock += ms; ticks++; if (ticks > 500) fail("it never ends"); onPause(ticks) }
        override fun now() = clock
        fun again() = Phone(disk)
        fun words() = said.map { it.second }
    }
    private fun build(p: Phone, back: Boolean = false): Boolean = runBlocking { if (p.job?.on == true || BuildJobs.start(web, p)) { BuildJobs.follow(web, p, back); true } else false }
    private inline fun <reified T : Throwable> expect(run: () -> Unit): T { try { run() } catch (e: Throwable) { if (e is T) return e; throw e }; throw AssertionError("nothing was thrown") }

    @Test fun aBuildRunsOnTheMacAndTheFilesComeHere() {
        put("notes.txt", "kept")
        val p = Phone(); p.onPause = { t -> val j = web.only(); when (t) { 1 -> j.write("index.html", "<h1>Tip</h1>"); 2 -> { j.write("css/style.css", "h1{}"); j.preview = "index.html" }; 3 -> j.finish("done", "ai", "Your tip helper is ready.") } }
        assertTrue(build(p))
        assertEquals("<h1>Tip</h1>", text("index.html")); assertEquals("h1{}", text("css/style.css")); assertEquals("kept", text("notes.txt"))
        assertEquals(listOf("Wrote index.html", "Wrote css/style.css", "Your tip helper is ready."), p.words())
        assertEquals("index.html", p.state.preview); assertEquals(3, p.history.size); assertFalse(p.asking)
        assertNull(p.job); assertTrue("the Mac's copy went", web.jobs.isEmpty()); assertEquals("build/job/have", web.asked.last()); assertEquals("sam", p.who)
    }
    @Test fun theAppIsClosedInTheMiddleAndOpenedAgain() {
        val p = Phone(); p.onPause = { t -> if (t == 1) web.only().write("index.html", "one") else throw Closed() }
        expect<Closed> { build(p) }
        web.only().write("app.js", "two")                       // the Mac goes on by itself
        val q = p.again(); assertNotNull(q.job); q.onPause = { web.only().finish("done", "ai", "Ready.") }
        assertTrue(build(q, true))
        assertEquals(listOf("Wrote index.html", BuildJobs.BACK_LIVE, "Wrote app.js", "Ready."), q.words())
        assertEquals("two", text("app.js")); assertNull(q.job);
    }
    @Test fun theBuildFinishedWhileTheAppWasClosed() {
        val p = Phone(); p.onPause = { throw Closed() }; expect<Closed> { build(p) }
        web.only().write("index.html", "x"); web.only().finish("done", "ai", "Ready.")
        val q = p.again(); build(q, true)
        assertEquals(listOf(BuildJobs.BACK_DONE, "Wrote index.html", "Ready."), q.words()); assertEquals("x", text("index.html")); assertNull(q.again().job)
    }
    @Test fun closedRightAfterSendingTheSameBuildIsAskedForOnce() {
        web.loseAnswer = true
        val p = Phone(); p.onPause = { throw Closed() }; expect<Closed> { build(p) }   // the Mac has it, but the phone never heard so
        val q = p.again(); assertFalse(q.job!!.on); web.only().finish("done", "ai", "Ready.")
        build(q, true); assertEquals(0, web.jobs.size); assertEquals("Ready.", q.words().last())
    }
    @Test fun aQuestionWaitsForAnAnswer() { web.plan = { it.finish("asking", "ask", "Which colors?") }; val p = Phone(); build(p); assertTrue(p.asking); assertEquals(listOf("ask" to "Which colors?"), p.said) }
    @Test fun manyFilesComeBitByBit() {
        web.chunk = 1; web.plan = { it.write("a.js", "1"); it.write("b.js", "2"); it.delete("a.js"); it.finish("done", "ai", "Ready.") }
        val p = Phone(); build(p); assertFalse(File(root, "a.js").exists()); assertEquals("2", text("b.js")); assertEquals(4, p.said.size)
    }
    @Test fun nothingNewIsNotWrittenDownAgainAndAgain() {
        val p = Phone(); var before = 0; p.onPause = { t -> if (t == 1) before = p.writes; if (t == 50) { assertEquals(before, p.writes); web.only().finish("done", "ai", "Ready.") } }; build(p)
    }

    @Test fun anOlderMacProgramMeansTheStepByStepWay() {
        web.oldMac = true; val p = Phone(); assertFalse(build(p)); assertNull(p.job); assertNull(p.again().job); assertTrue(p.said.isEmpty())
        val n = web.asked.size; assertFalse(build(p)); assertEquals("not asked again for ten minutes", n, web.asked.size)
        p.clock += BuildJobs.OLD_MAC_MS; web.oldMac = false; web.plan = { it.finish("done", "ai", "Ready.") }; assertTrue(build(p))
    }
    @Test fun tooBigToHandOverMeansTheStepByStepWay() {
        web.tooBig = true; assertFalse(build(Phone())); web.tooBig = false
        for (i in 1..4) put("part$i.txt", "a".repeat(BuildLogic.MAX_FILE))
        val p = Phone(); assertFalse(build(p)); assertNull(p.job); assertTrue(web.jobs.isEmpty()); assertEquals(4, BuildLogic.listFiles(root).size)
    }
    @Test fun theServersOwnNoIsShownAndNothingIsLeftBehind() {
        web.refuse = "You already have an app being built. Wait for it to finish, or open it and press Stop."
        val p = Phone(); assertEquals(web.refuse, expect<ApiError> { build(p) }.message); assertNull(p.job); assertNull(p.again().job)
    }

    @Test fun noInternetForAWhileOnlyWaits() {
        val p = Phone(); p.onPause = { t -> when (t) { 1 -> web.offline = true; 100 -> { web.offline = false; web.macOff = true }; 150 -> { web.macOff = false; web.only().write("index.html", "x"); web.only().finish("done", "ai", "Ready.") } } }
        build(p); assertEquals(listOf("Wrote index.html", "Ready."), p.words())
        assertTrue(p.shown.contains("Waiting for the internet")); assertTrue(p.shown.contains("Waiting for the AI computer"))
    }
    @Test fun noInternetAtTheStartWaitsAndStartsOnce() {
        web.offline = true; web.plan = { it.finish("done", "ai", "Ready.") }; val p = Phone(); p.onPause = { t -> if (t == 5) web.offline = false }; build(p); assertEquals(listOf("Ready."), p.words())
    }

    @Test fun stopReallyStopsTheMac() {
        val p = Phone(); p.onPause = { p.stopping = true }; build(p)
        assertEquals(listOf("Stopped, as you asked."), p.words()); assertNull(p.job); assertTrue(web.asked.contains("build/job/stop"))
    }
    @Test fun stopWithNoInternetIsToldAsSoonAsItIsBackEvenAfterClosing() {
        val p = Phone(); p.onPause = { t -> if (t == 1) { web.offline = true; p.stopping = true }; if (t == 5) throw Closed() }; expect<Closed> { build(p) }
        assertEquals("working", web.only().state); assertTrue(p.shown.contains("Stopping. Waiting for the internet"))
        web.offline = false; val job = web.only(); val q = p.again(); assertTrue(q.job!!.stop); build(q, true)
        assertEquals("stopped", job.state); assertEquals("Stopped, as you asked.", q.words().last()); assertNull(q.job)
    }
    @Test fun stopWhenTheStartWasLostOnTheWayStillStopsTheMac() {
        web.loseAnswer = true; val p = Phone(); p.onPause = { p.stopping = true }; build(p); assertTrue(web.jobs.isEmpty()); assertEquals(listOf("Stopped, as you asked."), p.words())
    }
    @Test fun stopBeforeAnythingWasSent() {
        web.offline = true; val p = Phone(); p.onPause = { p.stopping = true }; expect<BuildJobs.Stopped> { build(p) }; assertTrue(web.jobs.isEmpty()); assertNull(p.job)
    }

    @Test fun aLostBuildIsSaidPlainlyAndTheFilesStay() {
        val p = Phone(); p.onPause = { t -> if (t == 1) web.only().write("index.html", "x") else web.jobs.clear() }
        assertEquals(BuildJobs.LOST, expect<BuildJobs.Trouble> { build(p) }.message); assertEquals("x", text("index.html")); assertNull(p.again().job)
    }
    @Test fun theMacRestarted() {
        web.plan = { it.write("index.html", "x"); it.finish("failed", "error", "The AI computer restarted. Ask again and it carries on with what was already written.") }
        val p = Phone(); build(p); assertEquals("error", p.said.last().first); assertEquals("x", text("index.html")); assertNull(p.job)
    }

    @Test fun signedOutKeepsTheBuildForLater() {
        val p = Phone(); p.onPause = { web.user = null }; expect<BuildJobs.SignedOut> { build(p) }; assertNotNull(p.again().job)
        web.user = "sam"; web.only().finish("done", "ai", "Ready."); val q = p.again(); build(q, true); assertEquals("Ready.", q.words().last())
    }
    @Test fun somebodyElseSignedInSeesNothingAndRemovesNothing() {
        val p = Phone(); p.onPause = { web.user = "alex" }; web.plan = { it.write("index.html", "sams") }
        val before = expect<BuildJobs.NotYours> { build(p) }; assertNotNull(before); assertEquals("alex", p.who); assertEquals(listOf("Wrote index.html"), p.words())
        web.only().write("secret.js", "sams"); web.only().finish("done", "ai", "Ready.")
        val q = p.again(); expect<BuildJobs.NotYours> { build(q, true) }; assertFalse(File(root, "secret.js").exists()); assertNotNull(q.again().job); assertEquals(1, web.jobs.size)
        web.user = "sam"; val r = p.again(); build(r, true); assertEquals("sams", text("secret.js")); assertTrue(web.jobs.isEmpty())
    }
    @Test fun aBuildNotYetSentIsNeverStartedUnderAnotherLogin() {
        val p = Phone(); web.macOff = true; p.onPause = { web.user = "alex"; web.macOff = false }; expect<BuildJobs.NotYours> { build(p) }; assertTrue(web.jobs.isEmpty()); assertNotNull(p.job)
    }

    @Test fun aFileChangedOnThePhoneIsNeverOverwrittenSilently() {
        put("index.html", "old"); put("notes.txt", "old notes"); put("same.txt", "same")
        val p = Phone(); p.onPause = { t -> val j = web.only(); if (t == 1) { put("index.html", "MINE"); put("notes.txt", "MY NOTES"); j.write("index.html", "THEIRS"); j.delete("notes.txt"); j.delete("same.txt") } else { j.write("index.html", "THEIRS 2"); j.finish("done", "ai", "Ready.") } }
        build(p)
        assertEquals("THEIRS 2", text("index.html")); assertEquals("MINE", text("index-phone-copy.html")); assertEquals("MY NOTES", text("notes.txt")); assertFalse(File(root, "same.txt").exists())
        assertTrue(p.words().contains(BuildJobs.bothKept("index.html", "index-phone-copy.html"))); assertTrue(p.words().contains(BuildJobs.notDeleted("notes.txt")))
        assertFalse("only one copy", File(root, "index-phone-copy-2.html").exists())
    }
    @Test fun aSecondCopyGetsAnotherName() { put("js/a.js", "x"); put("js/a-phone-copy.js", "y"); assertEquals("js/a-phone-copy-2.js", BuildJobs.spare(root, "js/a.js")) }
    @Test fun closedWhileTheFilesWereBeingWrittenIsNotAChangeByThePerson() {
        val j = BuildJobs.Job(BuildJobs.newId(), "sam", 0); put("a.js", "v1"); j.base["a.js"] = BuildJobs.mark("v0"); j.next["a.js"] = BuildJobs.mark("v1")
        val back = BuildJobs.fromJson(JSONObject(j.toJson().toString()))!!
        assertTrue(BuildJobs.take(root, back, mapOf("a.js" to "v2"), emptyList()).isEmpty()); assertEquals("v2", text("a.js")); assertEquals(1, BuildLogic.listFiles(root).size)
    }
    @Test fun oddNamesFromTheMacStayOut() {
        val j = BuildJobs.Job(BuildJobs.newId(), "sam", 0); val out = File(root.parentFile, "mycode-job-out.js")
        val notes = BuildJobs.take(root, j, mapOf("../mycode-job-out.js" to "x", "run.sh" to "x"), listOf("../nothing.js")); assertEquals(2, notes.size); assertFalse(out.exists()); assertTrue(BuildLogic.listFiles(root).isEmpty())
    }
    @Test fun noRoomOnThePhoneLosesNothing() {
        val p = Phone(); p.full = true; assertEquals(BuildJobs.NO_ROOM, expect<BuildJobs.Trouble> { build(p) }.message); assertTrue(web.jobs.isEmpty())
        val q = Phone(); q.onPause = { q.full = true; web.only().write("index.html", "x"); web.only().finish("done", "ai", "Ready.") }
        assertEquals(BuildJobs.NO_ROOM_JOB, expect<BuildJobs.Trouble> { build(q) }.message); assertEquals("the Mac still has it", 1, web.jobs.size)
        val r = q.again(); build(r, true); assertEquals("x", text("index.html")); assertTrue(web.jobs.isEmpty())
    }

    @Test fun aStepRefusedForItsSizeIsSaidOnce() {
        web.plan = { it.history.add(line("write", "big.js", "That did not work: The project would be too big (over 1,500,000 letters). Make the files smaller.")) }
        val p = Phone(); p.onPause = { t -> if (t == 5) web.only().finish("done", "ai", "Ready.") }; build(p)
        assertEquals(1, p.words().count { it == BuildLogic.NOT_ADDED })
        web.plan = { it.finish("done", "ai", "Ready.") }; build(p); assertEquals("an old line is not said again", 1, p.words().count { it == BuildLogic.NOT_ADDED })
    }
    @Test fun onlyNewHistoryLinesCount() {
        val a = (1..30).map { line("write", "f$it.js", "ok") }; val b = a.drop(2) + line("edit", "x.js", "ok") + line("edit", "y.js", "ok")
        assertEquals(2, BuildJobs.added(a, b).size); assertEquals(0, BuildJobs.added(a, a).size); assertEquals(30, BuildJobs.added(emptyList(), a).size)
    }
    @Test fun whatIsKeptAboutABuildIsReadBackOrIgnored() {
        assertNull(BuildJobs.fromJson(null)); assertNull(BuildJobs.fromJson(JSONObject().put("id", "nope").put("who", "sam"))); assertNull(BuildJobs.fromJson(JSONObject().put("id", BuildJobs.newId())))
        assertTrue(Regex("[a-f0-9]{32}").matches(BuildJobs.newId())); assertNotEquals(BuildJobs.newId(), BuildJobs.newId())
        for (s in listOf(0, 502, 503, 504)) assertTrue(BuildJobs.away(s)); for (s in listOf(400, 401, 404, 413, 500)) assertFalse(BuildJobs.away(s))
    }
}
private fun line(kind: String, path: String, result: String) = JSONObject().put("do", kind).put("say", "").put("path", path).put("result", result)
