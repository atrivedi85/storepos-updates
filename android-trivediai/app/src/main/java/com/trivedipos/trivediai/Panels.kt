package com.trivedipos.trivediai

import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Psychology
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

// ============================================================ state (the same answers the website keeps)

/** The busy gauge: GET /api/tai/load. The chip refreshes every 15 s and the open panel every 5 s, only while the app is in front. */
object Gauge {
    var info by mutableStateOf<LoadInfo?>(null)
    var gone by mutableStateOf(false)   // this login may not use TrivediAI (403/401): no chip
    suspend fun refresh() {
        if (Api.demo || gone) return
        try { info = LoadLogic.parse(Api.get("load")) }
        catch (e: ApiError) { if (e.status == 401 || e.status == 403) gone = true else info = LoadLogic.parse(null) }
        catch (e: Exception) { info = LoadLogic.parse(null) }
    }
}

/** Scheduled tasks: /api/tai/sched*. */
object Sched {
    val tasks = mutableStateListOf<SchedTask>()
    var unread by mutableStateOf(setOf<String>())
    var max by mutableStateOf(10)
    var err by mutableStateOf("")
    var loaded by mutableStateOf(false)
    fun byId(id: String) = tasks.firstOrNull { it.id == id }
    suspend fun load() {
        if (Api.demo) return
        try { val r = Api.get("sched"); tasks.clear(); tasks.addAll(SchedLogic.tasks(r)); unread = SchedLogic.unread(r); max = r.optInt("max", 10); err = ""; loaded = true }
        catch (e: Exception) { if (!loaded) err = e.message ?: "Could not load your scheduled tasks." }
    }
    private fun put(t: SchedTask) { val i = tasks.indexOfFirst { it.id == t.id }; if (i >= 0) tasks[i] = t else tasks.add(t) }
    fun pause(t: SchedTask, paused: Boolean) = S.scope.launch {
        try { put(SchedLogic.task(Api.post("sched/pause", JSONObject().put("id", t.id).put("paused", paused)).getJSONObject("task"))) } catch (e: Exception) { S.say(e.message ?: "") }
    }
    fun runNow(t: SchedTask) = S.scope.launch {
        try { put(SchedLogic.task(Api.post("sched/run", JSONObject().put("id", t.id)).getJSONObject("task"))); delay(8000); load() } catch (e: Exception) { S.say(e.message ?: "") }
    }
    fun delete(t: SchedTask) = S.scope.launch {
        try { Api.post("sched/delete", JSONObject().put("id", t.id)); tasks.removeAll { it.id == t.id } } catch (e: Exception) { S.say(e.message ?: "") }
    }
    /** The AI chose to schedule a task: make it on the server and put its card into the chat. */
    suspend fun addCard(c: Chat, s: JSONObject, model: String) {
        val ms = c.msgs ?: return
        val body = SchedLogic.fromAi(s, java.util.TimeZone.getDefault().id, c.id, c.proj, model)
        try {
            if (body == null) throw Exception("the AI did not say when.")
            val t = SchedLogic.task(Api.post("sched", body).getJSONObject("task")); put(t)
            ms.add(JSONObject().put("role", "assistant").put("content", "").put("schedCard", t.id))
        } catch (e: Exception) { ms.add(JSONObject().put("role", "assistant").put("content", "").put("error", "I could not schedule that: " + (e.message ?: "try again."))) }
    }
    /** Every 30 s while the app is in front: answers a scheduled task wrote into a chat show up, and new chats it made. */
    suspend fun poll() {
        if (Api.demo || S.busy != null) return
        load()
        val known = S.chats.map { it.id }.toSet()
        if (unread.any { it !in known }) try {
            val r = Api.get("chats"); r.list("chats").forEach { if (it.s("id") !in known) S.chats.add(0, Chat(it.s("id"), it.s("title"), it.optLong("upd"), it.s("proj"), null)) }
        } catch (e: Exception) { }
        val cur = S.cur
        if (cur != null && cur.msgs != null && cur.id in unread) try {
            val r = Api.get("chats/one?id=" + Uri.encode(cur.id)); val have = cur.msgs!!.map { it.s("srv") }.filter { it.isNotEmpty() }.toSet(); var n = 0
            r.list("msgs").forEach { if (it.s("srv").isNotEmpty() && it.s("srv") !in have) { cur.msgs!!.add(it); n++ } }
            unread = unread - cur.id; if (n > 0) { S.save(); S.watch() }
        } catch (e: Exception) { }
        S.bump()
    }
}

/** Memory: /api/tai/memory*. */
object Mem {
    var state by mutableStateOf<MemState?>(null)
    var err by mutableStateOf("")
    suspend fun load() {
        if (Api.demo) return
        try { state = MemLogic.parse(Api.get("memory")); err = "" } catch (e: Exception) { err = e.message ?: "Could not load Memory." }
    }
    private fun run(f: suspend () -> Unit) = S.scope.launch { try { err = ""; f() } catch (e: Exception) { err = e.message ?: "Something went wrong." } }
    fun switch(on: Boolean) = run { Api.post("memory/switch", JSONObject().put("on", on)); state = state?.let { MemState(on, it.max, it.facts) } }
    fun delete(f: MemFact) = run { Api.post("memory/delete", JSONObject().put("id", f.id)); state = state?.let { MemState(it.on, it.max, it.facts.filter { x -> x.id != f.id }) } }
    fun clear() = run { Api.post("memory/clear"); state = state?.let { MemState(it.on, it.max, emptyList()) } }
    fun add(text: String) = run { Api.post("memory/save", JSONObject().put("fact", text)); load() }
}

/** Your apps: GET /api/tai/apps (which apps and places this login may use) and one switch per app, kept on the phone (default on). */
object Apps {
    var list by mutableStateOf<List<AppInfo>>(emptyList())
    var off by mutableStateOf<Set<String>>(emptySet())
    var loaded by mutableStateOf(false)
    var err by mutableStateOf("")
    private fun prefs() = S.app.getSharedPreferences("tai", 0)
    fun restore() { off = AppsLogic.offFrom(prefs().getString("appsOff", "")) }
    fun isOn(id: String) = id !in off
    fun set(id: String, on: Boolean) { off = if (on) off - id else off + id; prefs().edit().putString("appsOff", AppsLogic.offToString(off)).apply() }
    fun wanted() = AppsLogic.wanted(list, off)
    suspend fun load() {
        if (Api.demo) return
        try { list = AppsLogic.parse(Api.get("apps")); err = ""; loaded = true }
        catch (e: ApiError) { if (e.status == 401 || e.status == 403) { list = emptyList(); loaded = true } else if (!loaded) err = e.message ?: "" }
        catch (e: Exception) { if (!loaded) err = e.message ?: "" }
    }
}

// ============================================================ the busy gauge

private fun gcolor(st: String) = when (st) { "free" -> T.ok; "busy" -> T.sun; "full" -> T.bad; else -> T.dim }
private fun lcolor(p: Int) = when (LoadLogic.level(p)) { 2 -> T.bad; 1 -> T.sun; else -> T.ok }

/** The little ring in the top bar: "Mac: Free". Tap it for the panel. */
@Composable fun GaugeChip(onClick: () -> Unit) {
    val d = Gauge.info ?: return
    if (Gauge.gone) return
    val col = gcolor(d.state); val pct = LoadLogic.pct(d)
    Row(Modifier.padding(end = 2.dp).clip(RoundedCornerShape(50)).border(1.dp, T.line, RoundedCornerShape(50)).clickable(onClick = onClick)
        .semantics { contentDescription = LoadLogic.describe(d) + ". Tap for details." }.padding(start = 7.dp, end = 10.dp, top = 5.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically) {
        Ring(pct, col, 16.dp, 2.5f)
        Text(LoadLogic.shortText(d), color = T.ink, fontSize = 12.sp, fontWeight = FontWeight.Medium, maxLines = 1, modifier = Modifier.padding(start = 6.dp))
    }
}
@Composable private fun Ring(pct: Int, col: Color, size: androidx.compose.ui.unit.Dp, w: Float) {
    Canvas(Modifier.size(size)) {
        val sw = w.dp.toPx(); val s = Size(this.size.width - sw, this.size.height - sw); val o = Offset(sw / 2, sw / 2)
        drawArc(T.line, 0f, 360f, false, o, s, style = Stroke(sw))
        if (pct > 0) drawArc(col, -90f, 360f * pct.coerceIn(0, 100) / 100f, false, o, s, style = Stroke(sw, cap = StrokeCap.Round))
    }
}

/** The panel: dial, Processor / Graphics / Memory bars, what is running, the line, the notes. Refreshes every 5 s while open. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun GaugeSheet(close: () -> Unit) {
    LaunchedEffect(Unit) { while (true) { if (S.foreground) Gauge.refresh(); delay(5000) } }
    val d = Gauge.info ?: LoadLogic.parse(null)
    val col = gcolor(d.state); val pct = LoadLogic.pct(d)
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 20.dp)) {
            Text("How busy is the AI computer?", color = T.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
            Text("The Mac Studio at home that runs TrivediAI \u00b7 updates every few seconds", color = T.dim, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp, bottom = 14.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(contentAlignment = Alignment.Center) { Ring(pct, col, 78.dp, 8f); Text(if (!d.online) "\u2014" else "$pct%", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
                Column(Modifier.padding(start = 16.dp)) {
                    Text(LoadLogic.WORD[d.state] ?: "", color = col, fontSize = 22.sp, fontWeight = FontWeight.SemiBold)
                    Text(LoadLogic.sentence(d), color = T.mut, fontSize = 14.sp, lineHeight = 20.sp)
                }
            }
            if (d.online) {
                Spacer(Modifier.height(14.dp))
                d.cpu?.let { GBar("Processor", it.toInt().coerceIn(0, 100), "${Math.round(it)}%") }
                d.gpu?.let { GBar("Graphics (AI)", it.toInt().coerceIn(0, 100), "${Math.round(it)}%") }
                LoadLogic.memPct(d)?.let { GBar("Memory", it, "${Math.round(d.memUsedGB!!)} of ${Math.round(d.memTotalGB!!)} GB") }
                HorizontalDivider(color = T.line, modifier = Modifier.padding(vertical = 12.dp))
                val running = d.jobs.filter { it.state != "waiting" }
                running.forEach { j -> JobRow((if (j.mine) T.sun else T.ok), (LoadLogic.KIND[j.kind] ?: "") + " (" + (if (j.mine) "yours" else "another person") + ")", LoadLogic.timeLeft(j)) }
                if (running.isEmpty()) JobRow(T.dim, "Nothing is running", "")
                JobRow(T.dim, "Waiting in line", if (d.waiting > 0) "${d.waiting} waiting" + (d.place?.let { " \u00b7 you are number $it" } ?: "") else "nobody")
                Text(LoadLogic.note(d), color = T.dim, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(top = 10.dp))
            }
            Spacer(Modifier.height(14.dp)); Btn("Close", onClick = close)
        }
    }
}
@Composable private fun GBar(label: String, p: Int, text: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp).semantics { contentDescription = "$label $text" }, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = T.mut, fontSize = 13.sp, modifier = Modifier.width(96.dp))
        Box(Modifier.weight(1f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(T.line)) { Box(Modifier.fillMaxHeight().fillMaxWidth(p.coerceIn(1, 100) / 100f).background(lcolor(p))) }
        Text(text, color = T.ink, fontSize = 12.sp, textAlign = androidx.compose.ui.text.style.TextAlign.End, modifier = Modifier.width(82.dp))
    }
}
@Composable private fun JobRow(dot: Color, left: String, right: String) {
    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(dot)); Text(left, color = T.ink, fontSize = 14.sp, modifier = Modifier.weight(1f).padding(start = 8.dp)); Text(right, color = T.mut, fontSize = 13.sp)
    }
}

// ============================================================ Scheduled

@Composable private fun SchedBody(t: SchedTask, inChat: Boolean) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.dp, T.line, RoundedCornerShape(14.dp)).background(if (inChat) T.side else T.bg).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Outlined.Schedule, null, tint = T.sun, modifier = Modifier.size(18.dp)); Text((if (inChat) "Scheduled: " else "") + t.whenText.replaceFirstChar { it.uppercase() }, color = T.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.padding(start = 8.dp)) }
        Text(t.prompt, color = T.ink, fontSize = 14.sp, lineHeight = 20.sp, maxLines = 6)
        Text((if (inChat) SchedLogic.status(t) + " \u00b7 the answer comes into this chat" else SchedLogic.statusLine(t)), color = T.dim, fontSize = 12.sp)
        var sure by remember(t.id) { mutableStateOf(false) }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!inChat) Btn("Run now", enabled = !t.running) { Sched.runNow(t) }
            Btn(if (t.paused) "Resume" else "Pause") { Sched.pause(t, !t.paused) }
            Btn(if (sure) "Tap again to delete" else "Delete") { if (sure) Sched.delete(t) else sure = true }
        }
    }
}
/** In a chat: the card shown when the AI made a scheduled task. */
@Composable fun SchedCard(id: String) {
    val t = Sched.byId(id)
    if (t == null) Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.dp, T.line, RoundedCornerShape(14.dp)).padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Schedule, null, tint = T.mut, modifier = Modifier.size(18.dp)); Text("This scheduled task was deleted.", color = T.mut, fontSize = 14.sp, modifier = Modifier.padding(start = 8.dp)) }
    else SchedBody(t, true)
}
/** The small "Scheduled" label over a message a scheduled task wrote. */
@Composable fun SchedLabel(m: JSONObject) {
    val s = m.optJSONObject("sched") ?: if (m.has("sched") && m.s("sched").isNotEmpty()) JSONObject().put("when", "") else return
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 4.dp)) {
        Icon(Icons.Outlined.Schedule, null, tint = T.sun, modifier = Modifier.size(14.dp))
        Text("  Scheduled" + (if (m.s("role") == "user" || s.s("when").isEmpty()) "" else " \u00b7 " + s.s("when")), color = T.sun, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun SchedSheet(close: () -> Unit) {
    LaunchedEffect(Unit) { Sched.load() }
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Scheduled", color = T.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
            Text("TrivediAI does these by itself at the time you choose and puts the answer in a chat. Times use your time zone (" + java.util.TimeZone.getDefault().id + ").", color = T.dim, fontSize = 13.sp, lineHeight = 18.sp)
            if (Sched.err.isNotEmpty()) Text(Sched.err, color = T.bad, fontSize = 14.sp)
            Sched.tasks.toList().forEach { SchedBody(it, false) }
            if (Sched.tasks.isEmpty() && Sched.err.isEmpty()) Text("Nothing is scheduled yet. Say it in a chat: \"every weekday at 7am give me the weather for Evansville\".", color = T.mut, fontSize = 14.sp, lineHeight = 20.sp)
            Row(verticalAlignment = Alignment.CenterVertically) { Btn("Close", onClick = close); Spacer(Modifier.weight(1f)); Text("${Sched.tasks.size} of ${Sched.max}", color = T.dim, fontSize = 12.sp) }
        }
    }
}

// ============================================================ Memory

@Composable fun MemChips(m: JSONObject) {
    val chips = remember(m.optJSONArray("mem")?.length()) { MemLogic.chips(m) }
    if (chips.isEmpty()) return
    Row(Modifier.padding(top = 6.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        chips.forEach { c -> Row(Modifier.clip(RoundedCornerShape(50)).border(1.dp, if (c.ok) T.ok.copy(alpha = 0.5f) else T.bad.copy(alpha = 0.5f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Psychology, null, tint = if (c.ok) T.ok else T.bad, modifier = Modifier.size(14.dp)); Text(" " + c.text, color = T.ink, fontSize = 12.sp, maxLines = 1) } }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun MemSheet(close: () -> Unit) {
    LaunchedEffect(Unit) { Mem.load() }
    var add by remember { mutableStateOf("") }
    var sureAll by remember { mutableStateOf(false) }
    val st = Mem.state
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().imePadding().padding(horizontal = 20.dp).padding(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Memory", color = T.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
            Text("What TrivediAI remembers about you and your business. No other account can see this; the site owner, who runs the server, is technically able to. Projects have their own notes: those are separate.", color = T.dim, fontSize = 13.sp, lineHeight = 18.sp)
            if (st != null) {
                Row(Modifier.fillMaxWidth().clickable { Mem.switch(!st.on) }, verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Use memory", color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                        Text(if (st.on) "On: TrivediAI uses these and can save new ones when you ask." else "Off: nothing below is used or added. It is kept until you delete it.", color = T.dim, fontSize = 12.sp)
                    }
                    Switch(st.on, { Mem.switch(it) }, colors = SwitchDefaults.colors(checkedTrackColor = T.sun, checkedThumbColor = T.night, uncheckedTrackColor = T.line, uncheckedThumbColor = T.mut, uncheckedBorderColor = T.line))
                }
                Row(Modifier.fillMaxWidth().border(1.dp, T.line, RoundedCornerShape(12.dp)).padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    BasicTextField(add, { add = it.take(200) }, singleLine = true, textStyle = TextStyle(color = T.ink, fontSize = 15.sp), cursorBrush = SolidColor(T.sun), modifier = Modifier.weight(1f).padding(vertical = 12.dp),
                        decorationBox = { inner -> Box { if (add.isEmpty()) Text("Add something, like: Our hotel has 55 rooms", color = T.dim, fontSize = 14.sp); inner() } })
                    TextBtn("Add", T.sun) { if (add.isNotBlank()) { Mem.add(add.trim()); add = "" } }
                }
            }
            if (Mem.err.isNotEmpty()) Text(Mem.err, color = T.bad, fontSize = 14.sp)
            if (st == null && Mem.err.isEmpty()) Dots("Loading")
            if (st != null) {
                if (st.facts.isEmpty()) Text("Nothing yet. Tell TrivediAI \"remember that ...\" in a chat, or add something above.", color = T.mut, fontSize = 14.sp, lineHeight = 20.sp)
                st.facts.forEach { f ->
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(T.bg).padding(start = 14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(f.fact, color = T.ink, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.weight(1f).padding(vertical = 10.dp))
                        IconButton(onClick = { Mem.delete(f) }) { Icon(Icons.Outlined.Delete, "Delete: " + f.fact, tint = T.dim, modifier = Modifier.size(19.dp)) }
                    }
                }
                Text("${st.facts.size} of ${st.max}. It never keeps passwords, card or ID numbers, or health details.", color = T.dim, fontSize = 12.sp)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Btn("Close", onClick = close); Spacer(Modifier.weight(1f))
                    Btn(if (sureAll) "Tap again: forget everything" else "Forget everything", enabled = st.facts.isNotEmpty()) { if (sureAll) { Mem.clear(); sureAll = false } else sureAll = true }
                }
            }
        }
    }
}

// ============================================================ charts

/** A ```chart block in an answer: drawn like the website's, with Share as PNG and Copy CSV. Not a usable chart: the plain code block. */
@Composable fun ChartOrCode(b: Blk.Code, live: Boolean) {
    val spec = remember(b.code) { if (b.lang.equals("chart", true)) ChartLogic.parse(b.code) else null }
    if (spec == null) CodeBlock(b, live) else ChartCard(spec)
}
@Composable fun ChartCard(spec: ChartSpec) {
    val ctx = LocalContext.current; val clip = LocalClipboardManager.current
    val bmp = remember(spec) { ChartRender.draw(spec) }
    val desc = spec.type + " chart: " + spec.title + ". " + spec.labels.mapIndexed { i, l -> l + " " + spec.series.joinToString(", ") { ChartLogic.full(it.values[i]) } }.joinToString("; ")
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.dp, T.line, RoundedCornerShape(14.dp)).background(Color(0xFF1F1E1D))) {
        Image(bmp.asImageBitmap(), desc, Modifier.fillMaxWidth().aspectRatio(ChartLogic.W / ChartLogic.H.toFloat()))
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("Share as PNG", sun = true) {
                val out = java.io.ByteArrayOutputStream(); bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
                FileSkills.share(ctx, ChartLogic.fileSlug(spec.title) + ".png", "image/png", out.toByteArray())
            }
            Btn("Copy CSV") { clip.setText(AnnotatedString(ChartLogic.csv(spec))); S.toast("CSV copied") }
        }
    }
}

// ============================================================ Your apps

/** The small chip under an answer that used one of the person's apps: "From Hotel Desk · Evansville Inn & Suites". */
@Composable fun SrcChips(m: JSONObject) {
    val chips = remember(m.optJSONArray("src")?.length()) { AppsLogic.chips(m) }
    if (chips.isEmpty()) return
    Row(Modifier.padding(top = 6.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        chips.forEach { c -> Row(Modifier.clip(RoundedCornerShape(50)).background(Color(0xFF242A30)).border(1.dp, Color(0xFF3A4A58), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp)
            .semantics { contentDescription = c.text + ". TrivediAI looked this up for you, read only." }, verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(6.dp).clip(CircleShape).background(Color(0xFF5AA9E6))); Text(" " + c.text, color = Color(0xFFB9D6EE), fontSize = 12.sp, maxLines = 1) } }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun AppsSheet(close: () -> Unit) {
    LaunchedEffect(Unit) { Apps.load() }
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 20.dp).padding(bottom = 20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Your apps", color = T.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold)
            Text("TrivediAI can look things up in your own apps to answer you, for example how many rooms a hotel sold last night. It only reads: it never changes anything, and it only sees what your login can already open.", color = T.dim, fontSize = 13.sp, lineHeight = 18.sp)
            if (Apps.err.isNotEmpty()) Text(Apps.err, color = T.bad, fontSize = 14.sp)
            if (!Apps.loaded && Apps.err.isEmpty()) Dots("Loading")
            if (Apps.loaded && Apps.list.isEmpty()) Text("No apps are connected to your login yet. Ask the owner to turn on Hotel Desk, Store POS or the Back Office for you.", color = T.mut, fontSize = 14.sp, lineHeight = 20.sp)
            Apps.list.forEach { a ->
                val on = Apps.isOn(a.id)
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(T.bg).clickable { Apps.set(a.id, !on) }.padding(start = 14.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(a.name, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                        if (a.places.isNotEmpty()) Text(a.places.joinToString(" \u00b7 "), color = T.dim, fontSize = 12.sp, lineHeight = 17.sp)
                    }
                    Switch(on, { Apps.set(a.id, it) }, colors = SwitchDefaults.colors(checkedTrackColor = T.sun, checkedThumbColor = T.night, uncheckedTrackColor = T.line, uncheckedThumbColor = T.mut, uncheckedBorderColor = T.line))
                }
            }
            Text("The switches are kept on this phone. Passwords, card numbers and ID numbers are never shown to TrivediAI.", color = T.dim, fontSize = 12.sp)
            Row { Btn("Close", onClick = close) }
        }
    }
}
