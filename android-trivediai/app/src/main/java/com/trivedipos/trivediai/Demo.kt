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

    private fun photo(): String {
        val b = Bitmap.createBitmap(480, 360, Bitmap.Config.ARGB_8888); val c = Canvas(b); c.drawColor(0xFFF7F3E8.toInt())
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFF1C2B6B.toInt(); textSize = 46f; typeface = Typeface.create(Typeface.SERIF, Typeface.ITALIC) }
        val l = Paint().apply { color = 0x553A7BD5 }; for (y in 60 until 360 step 56) c.drawRect(0f, y.toFloat(), 480f, y + 2f, l)
        c.drawText("1)  3x + 7 = 25", 30f, 105f, p); c.drawText("2)  12 × 15 = ?", 30f, 215f, p)
        return Readers.shrunk(b, "math.jpg").thumb
    }
    private fun u(t: String) = JSONObject().put("role", "user").put("content", t)
    private fun a(t: String, meta: String = "gpt-oss:120b · 6.2 s") = JSONObject().put("role", "assistant").put("content", t).put("meta", meta).put("at", System.nanoTime())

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
            u("FlyFast: same-day courier from Surat to Mumbai. Book on flyfast.in or call 98250 00000.").put("ask", "ad"),
            JSONObject().put("role", "assistant").put("content", "").put("media", JSONObject().put("mode", "ad").put("job", "demo2").put("state", "review").put("ask", JSONObject().put("voice", "man").put("shape", "tall").put("length", 30))
                .put("plan", JSONArray().put(JSONObject().put("show", "A delivery van driving fast on a highway at sunrise").put("say", "Need it in Mumbai today?").put("caption", "Same-day courier").put("seconds", 4))
                    .put(JSONObject().put("show", "A smiling courier handing a parcel to a shop owner").put("say", "FlyFast picks up in Surat and delivers the same day.").put("caption", "Surat → Mumbai").put("seconds", 6)))))))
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
        S.cur = when (screen) { "home", "drawer" -> null; "files" -> files; "media", "ad" -> media; "docs" -> docs; "math" -> math; else -> chat }
        if (screen == "home") S.input = ""
        if (screen == "drawer") S.cur = math
    }
}
