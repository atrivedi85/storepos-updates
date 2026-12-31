package com.trivedipos.trivediai

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import org.json.JSONArray
import org.json.JSONObject

/**
 * Test builds only (BuildConfig.DEBUG, started with the extra demo=true): made-up chats so the GitHub test phone can take
 * screenshots without signing in to a real account. Nothing here is sent anywhere. The real app never shows this.
 */
object Demo {
    var screen = "chat"   // home, chat, files, media, ad, drawer, signin, kit

    val jobs get() = screen == "mycodejob" || screen == "mycodeback"      // My code with the pretend Mac below, really kept on the test phone
    val letters get() = when (screen) { "mycodesize" -> 1_240_000L; "mycodefull" -> 1_500_000L; else -> 0L }

    private fun photo(): String {
        val b = Bitmap.createBitmap(480, 360, Bitmap.Config.ARGB_8888); val c = Canvas(b); c.drawColor(0xFFF7F3E8.toInt())
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1C2B6B.toInt(); textSize = 46f; typeface = Typeface.create(Typeface.SERIF, Typeface.ITALIC) }
        val l = Paint().apply { color = 0x553A7BD5 }; for (y in 60 until 360 step 56) c.drawRect(0f, y.toFloat(), 480f, y + 2f, l)
        c.drawText("1)  3x + 7 = 25", 30f, 105f, p); c.drawText("2)  12 × 15 = ?", 30f, 215f, p)
        return Readers.shrunk(b, "math.jpg").thumb
    }
    private fun u(t: String) = JSONObject().put("role", "user").put("content", t)
    private fun a(t: String, meta: String = "gpt-oss:120b · 6.2 s") = JSONObject().put("role", "assistant").put("content", t).put("meta", meta).put("spd", "118 tokens a second · 262 tokens").put("at", System.nanoTime())

    /** spell1 / spell2: types "Please set an alaram " into the chat box through the real spelling code (made-up checker answers). spell1 has "Fix spelling as I type" off, so the suggestions line shows; spell2 has it on, so it fixes the word. */
    fun typeSpell() {
        Spell.fake = mapOf("alaram" to listOf("alarm", "alarms"))
        Spell.autoOn = screen == "spell2"; Spell.noticeMs = 120000
        val old = androidx.compose.ui.text.input.TextFieldValue("Please set an alaram", androidx.compose.ui.text.TextRange(20))
        S.input = old.text; Spell.value = old
        val nv = androidx.compose.ui.text.input.TextFieldValue("Please set an alaram ", androidx.compose.ui.text.TextRange(21))
        val use = Spell.onChange(old, nv); Spell.value = use; S.input = use.text
    }

    fun fill() {
        if (screen == "signin") { S.needSignIn = true; return }
        S.st = JSONObject().put("can", true).put("name", "Arpit Trivedi").put("admin", true).put("online", true).put("ready", true)
            .put("models", JSONArray().put(JSONObject().put("name", "gpt-oss:120b")).put(JSONObject().put("name", "qwen3-coder-next:latest")).put(JSONObject().put("name", "qwen3-vl:30b")).put(JSONObject().put("name", "deepseek-v4-flash")))
            .put("media", JSONObject().put("ready", true).put("image", true).put("video", true)).put("ad", JSONObject().put("ready", true).put("voice", true)).put("doc", JSONObject().put("ready", true))
            .put("code", JSONObject().put("ready", true).put("model", "qwen3-coder-next:latest").put("vision", "qwen3-vl:30b")
                .put("projects", JSONArray().put(JSONObject().put("id", "web").put("name", "Website (trivedipos.com)")).put(JSONObject().put("id", "hotel").put("name", "Hotel Desk"))))
        S.model = "gpt-oss:120b"
        S.projects.clear(); S.chats.clear()
        S.projects.add(Proj("p1", "Evansville Inn", "Answer for a hotel front desk. Keep it short.")); S.projects.add(Proj("p2", "Kids math", ""))
        val math = Chat("c1", "Solve these", System.currentTimeMillis(), "p2", ArrayList(listOf(
            u("Solve these and show the steps").put("at", 1L).put("imgs", JSONArray().put(JSONObject().put("name", "math.jpg").put("thumb", photo()))),
            a("## 1) 3x + 7 = 25\n\n1. Take 7 away from both sides: **3x = 18**\n2. Divide both sides by 3: **x = 6**\n\nCheck: 3 × 6 + 7 = 25 ✓\n\n## 2) 12 × 15\n\n- 12 × 10 = 120\n- 12 × 5 = 60\n- 120 + 60 = **180**\n\n> Tip: split the bigger number into tens and ones, then add.", "qwen3-vl:30b · 9.4 s"))))
        val files = Chat("c2", "Cleaning schedule", System.currentTimeMillis(), "p1", ArrayList(listOf(
            u("Make a spreadsheet of a weekly cleaning schedule for rooms 101 to 105"),
            a("Here is the schedule. Tap **Save Excel** to keep it.\n\n```sheet Cleaning schedule.xlsx\nRoom,Monday,Tuesday,Wednesday,Thursday,Friday\n101,Full clean,Towels,Full clean,Towels,Full clean\n102,Towels,Full clean,Towels,Full clean,Towels\n103,Full clean,Towels,Full clean,Towels,Full clean\n104,Towels,Full clean,Towels,Full clean,Towels\n105,Full clean,Towels,Full clean,Towels,Full clean\n```"),
            u("Now a one-page notice for staff about it, as a PDF"),
            a("```document Cleaning notice.pdf\n<html><body style=\"font-family:Arial;padding:28px\"><h1 style=\"color:#0b1437\">New cleaning schedule</h1><p>Starting Monday, rooms 101 to 105 follow the weekly schedule on the board.</p><ul><li>Full clean: sheets, bathroom, floors</li><li>Towels: fresh towels and trash</li></ul><p><b>Questions?</b> Ask the front desk.</p></body></html>\n```"))))
        val media = Chat("c3", "Hotel lobby picture", System.currentTimeMillis(), "", ArrayList(listOf(
            u("Make a video of rain falling on a hotel parking lot at dusk").put("ask", "video"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "video").put("job", "demo").put("state", "working").put("progress", 42).put("started", System.currentTimeMillis() - 95000).put("eta", 240).put("ask", JSONObject().put("shape", "wide"))),
            u("Your Business: same-day courier from Surat to Mumbai. Book on yourbusiness.com or call 98250 00000.").put("ask", "ad"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "ad").put("job", "demo2").put("state", "review").put("ask", JSONObject().put("voice", "man").put("shape", "tall").put("length", 30))
                .put("plan", JSONArray().put(JSONObject().put("show", "A delivery van driving fast on a highway at sunrise").put("say", "Need it in Mumbai today?").put("caption", "Same-day courier").put("seconds", 4))
                    .put(JSONObject().put("show", "A smiling courier handing a parcel to a shop owner").put("say", "Your Business picks up in Surat and delivers the same day.").put("caption", "Surat → Mumbai").put("seconds", 6)))))))
        val docs = Chat("c5", "Cleaning checklist", System.currentTimeMillis(), "", ArrayList(listOf(
            u("A weekly cleaning checklist for my hotel housekeeping").put("ask", "doc"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "doc").put("job", "demo3").put("state", "done").put("kind", "docx").put("title", "Weekly housekeeping checklist").put("took", 71000).put("hasPdf", true)
                .put("ask", JSONObject().put("prompt", "x").put("kind", "word"))),
            u("A staff schedule spreadsheet for next week").put("ask", "doc"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "doc").put("job", "demo4").put("state", "working").put("progress", 35).put("started", System.currentTimeMillis() - 40000).put("note", "Writing the spreadsheet").put("ask", JSONObject().put("prompt", "x").put("kind", "excel"))),
            u("Make the video shorter").put("ask", "video"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "video").put("job", "demo5").put("state", "done").put("edit", true).put("took", 54000).put("ask", JSONObject().put("shape", "wide"))))))
        val chat = Chat("c4", "Night audit", System.currentTimeMillis(), "", ArrayList(listOf(
            u("Explain what a night audit does in a hotel, in simple words"),
            a("A **night audit** is the end-of-day check a hotel does, usually around 2 or 3 in the morning.\n\n### What it does\n\n1. **Closes the day**: everything that happened today is locked, and tomorrow starts.\n2. **Posts room charges**: each guest who stayed gets tonight's room and tax added to their bill.\n3. **Checks the money**: cash, cards and the bills should all match.\n4. **Finds problems**: no-shows, guests who should have left, rooms marked wrong.\n\n| Report | Why it matters |\n|---|---|\n| Occupancy | How many rooms were sold |\n| Revenue | Money made today |\n\nIn Hotel Desk this is one button: **Close the day**."))))
        S.chats.addAll(listOf(chat, math, files, media, docs))
        if (screen == "kit") {   // Dec 18 2026: the brand kit after "Sunrise Motel, Evansville IN" was looked up
            fun l(k: String, url: String, how: String, state: String, note: String, use: Boolean?) = JSONObject().put("kind", k).put("url", url).put("how", how).put("state", state).put("note", note).put("use", use ?: JSONObject.NULL)
            fun ph(id: String, src: String, own: Boolean, on: Boolean) = JSONObject().put("id", id).put("src", src).put("own", own).put("on", on).put("use", false)
            S.kit = JSONObject().put("site", JSONObject().put("state", "done").put("typed", "Sunrise Motel, Evansville IN").put("name", "Sunrise Motel").put("phone", "(812) 555-0100").put("address", "12 Main St, Evansville, IN 47708, USA")
                .put("links", JSONArray().put(l("maps", "https://maps.google.com/?cid=42", "google", "ok", "4.6 stars, 5 reviews kept, 10 photos — Sunrise Motel", null)).put(l("website", "https://sunrisemotel.com/", "google", "ok", "logo, name, phone, 8 photos", null))
                    .put(l("instagram", "https://www.instagram.com/sunrisemotel/", "website", "blocked", "Instagram needs a sign-in to show this page, so nothing could be read.", null)).put(l("facebook", "https://www.facebook.com/sunrisemotel.evv", "search", "ok", "Sunrise Motel — about text, 1 picture", null)))
                .put("photos", JSONArray().put(ph("g1", "maps", true, true)).put(ph("g2", "maps", false, false)).put(ph("p1", "website", true, true)).put(ph("f1", "facebook", true, true))))
        }
        // Dec 20 2026: made-up data for the gauge, Scheduled, Memory and chart screenshots
        Gauge.info = LoadLogic.parse(JSONObject("""{"can":true,"online":true,"state":"busy","busy":2,"max":3,"waiting":1,"place":1,"cpu":46,"gpu":71,"memUsedGB":58,"memTotalGB":96,"model":"gpt-oss:120b",
            "jobs":[{"kind":"chat","mine":true,"state":"running","left":null},{"kind":"video","mine":false,"state":"running","left":150},{"kind":"image","mine":true,"state":"waiting","left":null}]}"""))
        val now = System.currentTimeMillis()
        Sched.tasks.clear(); Sched.max = 10
        Sched.tasks.add(SchedTask("s1", "Give me the weather for Evansville and today's news", "every weekday at 7:00 AM", "America/Chicago", "c9", false, now + 20 * 3600000L, now - 4 * 3600000L, "", false, false))
        Sched.tasks.add(SchedTask("s2", "Make a list of rooms that are not cleaned yet and remind me to call housekeeping", "every day at 11:30 AM", "America/Chicago", "c9", true, 0, now - 30 * 3600000L, "", false, false))
        Sched.tasks.add(SchedTask("s3", "Write the monthly note to my staff about the schedule", "on the 1st of every month at 9:00 AM", "America/Chicago", "c9", false, now + 11 * 86400000L, 0, "", false, false))
        Mem.state = MemState(true, 100, listOf("Our hotel has 55 rooms", "I like short answers", "Evansville Inn is open all year", "Housekeeping starts at 9 am", "My brother helps with the front desk").mapIndexed { i, f -> MemFact("m$i", f) })
        val chart = Chat("c6", "Sales by month", System.currentTimeMillis(), "", ArrayList(listOf(
            u("Chart our room sales for the first half of the year. Also remember that our hotel has 55 rooms."),
            a("Here are the room sales by month.\n\n```chart\n{\"type\":\"bar\",\"title\":\"Room sales by month\",\"labels\":[\"Jan\",\"Feb\",\"Mar\",\"Apr\",\"May\",\"Jun\"],\"series\":[{\"name\":\"2026\",\"values\":[18200,16400,21300,24800,27100,30500]},{\"name\":\"2025\",\"values\":[15900,15100,19800,22000,24600,26900]}]}\n```\n\nJune is the best month, and every month beat last year.")
                .put("mem", JSONArray().put(JSONObject().put("op", "remember").put("fact", "Our hotel has 55 rooms"))),
            u("Show how the rooms were booked, as a pie chart"),
            a("```chart\n{\"type\":\"pie\",\"title\":\"Where bookings came from\",\"labels\":[\"Walk-in\",\"Booking.com\",\"Expedia\",\"Phone\"],\"series\":[{\"name\":\"Bookings\",\"values\":[120,340,180,60]}]}\n```\n\nBooking.com brings the most guests."))))
        S.chats.add(0, chart)
        // Dec 20 2026: made-up data for the "Your apps" screenshots (apps = an answer with the source chips, apps2 = the Your apps sheet)
        Apps.list = AppsLogic.parse(JSONObject("""{"apps":[{"id":"hotel","name":"Hotel Desk","places":["Evansville Inn & Suites","One Life Studio & Suites","Onelife North"]},{"id":"pos","name":"Store POS","places":["Vape & Smoke Studio"]},{"id":"office","name":"Back Office","places":["My hotels"]}]}"""))
        Apps.off = setOf("office"); Apps.loaded = true
        val appsChat = Chat("c7", "Last night at Evansville", System.currentTimeMillis(), "", ArrayList(listOf(
            u("How many rooms did Evansville Inn sell last night, and what were the sales at the vape shop yesterday?"),
            a("**Evansville Inn & Suites, last night**\n\n- Rooms sold: **41 of 55** (75% full)\n- Room revenue: **$3,128.40**\n\n**Vape & Smoke Studio, yesterday**\n\n- Sales: **$1,874.15** over 63 sales\n\nThe hotel was a little busier than the same night last week.", "gpt-oss:120b · 8.4 s")
                .put("src", JSONArray().put(JSONObject().put("app", "hotel").put("name", "Hotel Desk").put("place", "Evansville Inn & Suites").put("what", "last night"))
                    .put(JSONObject().put("app", "pos").put("name", "Store POS").put("place", "Vape & Smoke Studio").put("what", "sales yesterday")))
        )))
        S.chats.add(0, appsChat)
        // Dec 21 2026: made-up answers with long code, for the folded-code screenshots
        val site = "<!doctype html>\n<html>\n<head>\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<style>\nbody{margin:0;font-family:sans-serif;background:#fff8ee;color:#3a2a1a}\nheader{background:#8a4b22;color:#fff;padding:40px 24px}\nsection{padding:24px}\nbutton{padding:14px 22px;border:0;border-radius:10px;background:#8a4b22;color:#fff;font-size:17px}\n</style>\n</head>\n<body>\n<header><h1>Sample Corner Bakery</h1><p>Fresh bread every morning.</p></header>\n<section>\n<h2>Today</h2>\n<p id=\"n\">Tap the button.</p>\n<button onclick=\"document.getElementById('n').textContent='JavaScript works: 12 loaves left'\">How much bread?</button>\n</section>\n</body>\n</html>"
        val py = (1..12).joinToString("\n") { "total_$it = $it" }
        val codeAsk = u("Make me a one-page website for my bakery, and a small script")
        val codeChat = Chat("c8", "Bakery website", System.currentTimeMillis(), "", ArrayList(listOf(codeAsk,
            a("Here is your page.\n\n```html\n$site\n```\n\nAnd the script:\n\n```python\n$py\n```\n\nRun it with:\n\n```\npython3 main.py\n```"))))
        val writing = Chat("c9", "Bakery website", System.currentTimeMillis(), "", ArrayList(listOf(codeAsk,
            a("Sure.\n\n```python\n$py", "").put("wait", true),
            u("And the web page"), a("```webpage Bakery.html\n$site", "").put("wait", true))))
        if (screen == "fold" || screen == "writing" || screen == "unfold" || screen == "site") { S.chats.add(0, codeChat); CodeShow.on = screen == "unfold" }
        if (screen == "site") S.page = S.Page("website.html", site)
        S.cur = when (screen) {
            "fold", "unfold", "site" -> codeChat
            "writing" -> writing
            "chart" -> chart
            "apps", "apps2" -> appsChat
            "home", "drawer", "plus", "projects", "settings", "myapps" -> null; "files" -> files; "media", "ad" -> media; "docs" -> docs; "math" -> math; else -> chat }
        if (screen == "myapps") { MyApps.list.clear(); listOf("Tic Tac Toe", "Tip calculator", "Spelling quiz").forEachIndexed { i, n -> MyApps.list.add(MyApps.App("demo$i", n, "<html><body><h1>$n</h1></body></html>", 0L)) } }   // made-up apps for the screenshot
        if (screen == "home") S.input = ""
        if (screen == "drawer") S.cur = math
    }
}

/**
 * Test builds only: a pretend Mac for My code, so the test phone can really close the app in the middle of a build and open it again.
 * It answers like build/job in cloud/src/ai.js; what it "did" depends only on how long ago the build was started (kept in a small file).
 */
object DemoMac : BuildJobs.Net {
    private const val STEP_MS = 9000L
    private val file get() = java.io.File(S.app.filesDir, "demo-mac.json")
    private val page = "<!doctype html>\n<html><head><meta name=\"viewport\" content=\"width=device-width\"><link rel=\"stylesheet\" href=\"style.css\"></head>\n<body><h1>Tip helper</h1><p>Bill, tip and people.</p><script src=\"app.js\"></script></body></html>"
    private val plan = listOf("index.html" to page, "style.css" to "body{font-family:sans-serif;padding:24px}", "app.js" to "document.title='Tip helper'")
    fun clear(ctx: android.content.Context) { java.io.File(ctx.filesDir, "demo-mac.json").delete(); java.io.File(ctx.filesDir, "mycode-demo").deleteRecursively() }
    override suspend fun post(path: String, body: JSONObject): JSONObject {
        when (path) {
            "build/job" -> file.writeText(JSONObject().put("id", body.optString("id")).put("t", System.currentTimeMillis()).toString())
            "build/job/have" -> file.delete()
        }
        return JSONObject().put("id", body.optString("id")).put("ok", true)
    }
    override suspend fun get(path: String): JSONObject {
        if (path == "apps") return JSONObject().put("books", JSONObject().put("user", "demo"))
        val o = try { JSONObject(file.readText()) } catch (e: Exception) { throw ApiError(404, "This build is no longer on the AI computer.") }
        val from = Regex("from=(\\d+)\\.(\\d+)").find(path)!!.groupValues
        val n = from[1].toInt(); val f = from[2].toInt(); val did = ((System.currentTimeMillis() - o.optLong("t")) / STEP_MS).toInt().coerceAtMost(plan.size + 1)
        val steps = JSONArray(); val files = JSONObject()
        for (i in n until did) steps.put(if (i < plan.size) JSONObject().put("kind", "did").put("text", "Wrote " + plan[i].first) else JSONObject().put("kind", "ai").put("text", "Your tip helper is ready. Type the bill, pick the tip and say how many people pay."))
        for (i in f until minOf(did, plan.size)) files.put(plan[i].first, plan[i].second)
        val live = did <= plan.size
        return JSONObject().put("state", if (live) "working" else "done").put("step", did + 1).put("status", if (live) "Step " + (did + 1) + ": thinking" else "").put("steps", steps).put("n", maxOf(n, did))
            .put("files", files).put("gone", JSONArray()).put("f", maxOf(f, minOf(did, plan.size))).put("more", false).put("history", JSONArray()).put("st", JSONObject().put("reads", JSONArray()).put("preview", JSONObject.NULL))
    }
}
