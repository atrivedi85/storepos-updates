package com.trivedipos.trivediai

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

/**
 * TrivediAI Code (owner only): the same as trivedipos.com/ai/code. The site owner tells the Mac AI what to change in one of his
 * projects; it makes the change on its own branch with before/after pictures, and it goes live only when he taps Make it live.
 * Kept completely apart from the chats (owner, Dec 16 2026).
 */
class CodeActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); enableEdgeToEdge()
        S.app = applicationContext
        if (BuildConfig.DEBUG && intent.getBooleanExtra("demo", false)) { Api.demo = true; Demo.fill() }
        if (!S.codeOn && !Api.demo) { finish(); return }
        setContent { TaiTheme { CodeScreen { finish(); @Suppress("DEPRECATION") overridePendingTransition(0, 0) } } }
    }
}

private class Shot(val uri: Uri, val name: String)

private object C {
    var list by mutableStateOf<List<JSONObject>>(emptyList())
    var pick by mutableStateOf<String?>(null)
    var job by mutableStateOf<JSONObject?>(null)
    var newProject by mutableStateOf("")
    var ver by mutableIntStateOf(0)
    val shots = mutableStateListOf<Shot>(); val docs = mutableStateListOf<Doc>()
    fun busy(j: JSONObject?) = j != null && (j.s("state") in listOf("new", "waiting", "working") || j.s("live") == "working")
    fun locked(j: JSONObject?) = j != null && (j.s("state") in listOf("waiting", "working") || j.s("live") == "working")
    fun projects(): List<JSONObject> = S.st?.optJSONObject("code")?.list("projects") ?: emptyList()
    fun projName(id: String) = projects().firstOrNull { it.s("id") == id }?.s("name") ?: ""
    fun status(c: JSONObject): Pair<String, String> = when {
        c.s("state") == "waiting" -> "work" to "Waiting"; c.s("state") == "new" -> "work" to "Sending"; c.s("state") == "working" -> "work" to "Working"
        c.s("state") == "review" -> if (c.s("live") == "working") "work" to "Sending" else "wait" to "Check it"
        c.s("state") == "done" && c.s("live") == "pushed" -> "live" to "Live"
        c.s("state") == "cancelled" -> "gone" to (if (c.s("live") == "discarded") "Thrown away" else "Cancelled")
        else -> "bad" to "Stopped"
    }
    suspend fun refresh(withJob: Boolean) {
        try { list = Api.get("code/list").list("changes") } catch (e: Exception) { }
        if (withJob) loadJob()
    }
    suspend fun loadJob() {
        val id = pick ?: return
        val keep = job?.takeIf { it.s("id") == id }?.s("diff")
        job = try { Api.get("code/job?job=" + Uri.encode(id)).getJSONObject("job").also { if (keep != null && !it.has("diff")) it.put("diff", keep) } } catch (e: Exception) { JSONObject().put("id", id).put("state", "failed").put("error", e.message) }
        ver++
    }
}

@Composable
fun CodeScreen(back: () -> Unit) {
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    BackHandler(drawer.isOpen) { scope.launch { drawer.close() } }
    BackHandler(!drawer.isOpen && C.pick != null) { C.pick = null; C.job = null }   // back from one change to the list
    LaunchedEffect(Unit) {
        if (Api.demo) { demoCode(); return@LaunchedEffect }
        C.refresh(C.pick != null)
        while (true) { delay(if (C.list.any { C.busy(it) } || C.busy(C.job)) 3000 else 20000); C.refresh(false); val j = C.job; if (C.pick != null && j != null && (C.busy(j) || C.list.any { it.s("id") == C.pick && (it.s("state") != j.s("state") || it.s("live") != j.s("live")) })) C.loadJob() }
    }
    ModalNavigationDrawer(drawerState = drawer, drawerContent = { ModalDrawerSheet(drawerContainerColor = T.side, modifier = Modifier.width(310.dp)) { CodeList(back) { scope.launch { drawer.close() } } } }) {
        Column(Modifier.fillMaxSize().background(T.bg).systemBarsPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onClick = { scope.launch { drawer.open() } }) { Icon(Icons.Filled.Menu, "Projects and changes", tint = T.ink) }
                val j = C.job
                Column(Modifier.weight(1f)) {
                    Text(if (C.pick != null && j != null) (j.list("history").firstOrNull() ?: j).s("ask") else "Code", color = T.ink, fontSize = if (C.pick != null) 16.sp else 22.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(if (j != null && C.pick != null) j.s("projectName").ifEmpty { C.projName(j.s("project")) } else if (C.newProject.isNotEmpty()) C.projName(C.newProject) + " · new change" else "Owner only", color = T.mut, fontSize = 12.sp, maxLines = 1)
                }
                IconButton(onClick = { C.pick = null; C.job = null }) { Icon(Icons.Outlined.AddComment, "New change", tint = T.ink) }
            }
            Box(Modifier.weight(1f)) { if (C.pick == null) CodeHome() else CodeThread() }
            CodeComposer()
            BottomTabs("code") { if (it != "code") { Nav.tab = it; back() } }   // Dec 30 2026: the same four tabs as the chat screen
        }
    }
}

@Composable
private fun CodeList(back: () -> Unit, close: () -> Unit) {
    val shut = remember { mutableStateMapOf<String, Boolean>() }
    var del by remember { mutableStateOf<JSONObject?>(null) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxHeight().systemBarsPadding()) {
        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) { Star(30.dp); Spacer(Modifier.width(10.dp)); Text("TrivediAI Code", color = T.ink, fontSize = 19.sp, fontWeight = FontWeight.SemiBold) }
        val code = S.st?.optJSONObject("code")
        Row(Modifier.padding(horizontal = 18.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(8.dp).clip(CircleShape).background(if (code?.optBoolean("ready") == true) T.ok else T.bad))
            Text("  " + if (code != null && code.optBoolean("ready")) "Mac ready · " + code.s("model").removeSuffix(":latest") else (code?.s("why") ?: "Not ready"), color = T.dim, fontSize = 12.sp, maxLines = 2)
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(top = 10.dp)) {
            for (p in C.projects()) {
                val id = p.s("id"); val rows = C.list.filter { it.s("project") == id }
                val closed = shut[id] ?: rows.isEmpty()
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).clickable { shut[id] = !closed }.padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (closed) Icons.Filled.ChevronRight else Icons.Filled.ExpandMore, null, tint = T.dim, modifier = Modifier.size(18.dp))
                    Icon(Icons.Outlined.Folder, null, tint = T.mut, modifier = Modifier.padding(start = 4.dp).size(19.dp))
                    Text(p.s("name"), color = T.ink, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 10.dp, top = 12.dp, bottom = 12.dp))
                    if (rows.isNotEmpty()) Text(rows.size.toString(), color = T.dim, fontSize = 12.sp)
                    IconButton(onClick = { C.pick = null; C.job = null; C.newProject = id; close() }, Modifier.size(38.dp)) { Icon(Icons.Filled.Add, "New change in ${p.s("name")}", tint = T.dim, modifier = Modifier.size(19.dp)) }
                }
                if (!closed) rows.forEach { c ->
                    val (k, t) = C.status(c); val on = c.s("id") == C.pick
                    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).background(if (on) T.panel else Color.Transparent).clickable { C.pick = c.s("id"); C.job = null; C.shots.clear(); C.docs.clear(); scope.launch { C.loadJob() }; close() }.padding(start = 40.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(c.s("title").ifEmpty { c.s("ask") }, color = if (on) T.ink else T.mut, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(vertical = 11.dp))
                        if (k != "live" && k != "gone") Text(t, color = if (k == "bad") T.bad else if (k == "wait") T.sun else T.go, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 4.dp))
                        if (!C.locked(c)) IconButton(onClick = { del = c }, Modifier.size(36.dp)) { Icon(Icons.Outlined.Delete, "Delete chat", tint = T.dim, modifier = Modifier.size(17.dp)) }
                    }
                }
            }
        }
        HorizontalDivider(color = T.line)
        Row(Modifier.fillMaxWidth().clickable { back() }.padding(horizontal = 20.dp, vertical = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, null, tint = T.mut); Text("   Back to TrivediAI chats", color = T.ink, fontSize = 15.sp)
        }
    }
    del?.let { c -> AlertDialog(onDismissRequest = { del = null }, containerColor = T.panel, title = { Text("Delete this whole chat?", color = T.ink) },
        text = { Text("\"" + c.s("title").ifEmpty { c.s("ask") }.take(120) + "\"\n\nIts messages and pictures are removed. Changes that are already live stay live.", color = T.mut) },
        confirmButton = { TextButton(onClick = { val id = c.s("id"); del = null; scope.launch { try { Api.post("code/act", JSONObject().put("job", id).put("act", "delete")); if (C.pick == id) { C.pick = null; C.job = null }; C.refresh(false) } catch (e: Exception) { S.say(e.message ?: "") } } }) { Text("Delete", color = T.bad) } },
        dismissButton = { TextButton(onClick = { del = null }) { Text("Cancel") } }) }
}

/** The Code tab's first screen (Dec 30 2026): where it runs, and every change with where it stands. */
@Composable
private fun CodeHome() {
    val scope = rememberCoroutineScope()
    val code = S.st?.optJSONObject("code"); val ready = code?.optBoolean("ready") == true
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
        val ctx = LocalContext.current
        Row(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(14.dp)).background(T.side).clickable { ctx.startActivity(android.content.Intent(ctx, MyCodeActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NO_ANIMATION)); (ctx as? android.app.Activity)?.finish() }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {   // Dec 30 2026: the owner's own small apps live with everybody's "My code"
            Icon(Icons.Outlined.Widgets, null, tint = T.sun, modifier = Modifier.size(24.dp))
            Column(Modifier.weight(1f).padding(start = 12.dp)) { Text("My code", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium); Text("Build your own small apps (everyone has this)", color = T.dim, fontSize = 12.5.sp) }
            Icon(Icons.Filled.ChevronRight, null, tint = T.mut)
        }
        Text("Where it runs", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(start = 8.dp, top = 10.dp, bottom = 4.dp))
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(T.side).padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.DesktopMac, null, tint = T.mut, modifier = Modifier.size(24.dp))
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text("Mac Studio", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                Text(if (ready) "Connected \u00b7 " + (code?.s("model") ?: "").removeSuffix(":latest") else (code?.s("why") ?: "").ifEmpty { "Not ready" }, color = T.dim, fontSize = 12.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.size(9.dp).clip(CircleShape).background(if (ready) T.ok else T.bad))
        }
        Text("Your changes", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(start = 8.dp, top = 18.dp, bottom = 4.dp))
        if (C.list.isEmpty()) Text("Nothing yet. Pick a project below and say what should change. Nothing goes live until you tap Make it live.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(8.dp))
        C.list.forEach { c ->
            val (k, t) = C.status(c)
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { C.pick = c.s("id"); C.job = null; C.shots.clear(); C.docs.clear(); scope.launch { C.loadJob() } }.padding(horizontal = 8.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(9.dp).clip(CircleShape).background(when (k) { "wait" -> T.sun; "work" -> T.ok; "bad" -> T.bad; else -> T.dim }))
                Column(Modifier.weight(1f).padding(start = 12.dp, end = 8.dp)) {
                    Text(c.s("title").ifEmpty { c.s("ask") }, color = T.ink, fontSize = 15.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    val pn = C.projName(c.s("project")); if (pn.isNotEmpty()) Text(pn, color = T.dim, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(t, color = if (k == "wait") T.night else T.ink, fontSize = 12.sp, fontWeight = if (k == "wait") FontWeight.Bold else FontWeight.Normal,
                    modifier = Modifier.clip(RoundedCornerShape(10.dp)).background(if (k == "wait") T.sun else T.panel).padding(horizontal = 9.dp, vertical = 4.dp))
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun CodeThread() {
    val j = C.job; val ver = C.ver
    val scope = rememberCoroutineScope()
    var sure by remember { mutableStateOf("") }
    if (C.pick == null) {
        val code = S.st?.optJSONObject("code")
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp)) {
            Spacer(Modifier.height(30.dp)); Star(52.dp); Spacer(Modifier.height(18.dp))
            Text("What should change?", color = T.ink, fontSize = 26.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(10.dp))
            Text("Pick a project, then say it in plain words. Add a screenshot, a photo or a file with +, or tap the mic and speak. The AI on your Mac makes the change in its own copy of the code and shows you before and after pictures. Nothing goes live until you tap Make it live.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp)
            val n = C.list.count { C.busy(it) }
            if (n > 0) Text("\n$n change" + (if (n > 1) "s are" else " is") + " already in line; a new one waits its turn.", color = T.dim, fontSize = 14.sp)
            if (code?.optBoolean("ready") != true) Text("\n" + (code?.s("why") ?: "Code mode is not ready on the Mac yet."), color = T.bad, fontSize = 14.sp)
        }
        return
    }
    if (j == null) { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Dots("Loading") }; return }
    val ls = rememberLazyListState()
    LaunchedEffect(C.pick, ver) { ls.scrollToItem(Int.MAX_VALUE / 2) }
    LazyColumn(state = ls, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
        j.list("history").forEachIndexed { hi, h ->
            val pre = "r" + (hi + 1)
            talk(h, j.s("id"), pre)
            item { Ai { Text(roundStatus(h) + " " + h.s("summary").ifEmpty { h.s("error") }, color = T.ink, fontSize = 15.sp); Looks(h, j.s("id"), pre) } }
        }
        talk(j, j.s("id"), "")
        item {
            Ai {
                val seen = j.strs("seen")
                when {
                    j.s("state") == "review" -> {
                        Text(j.s("summary").ifEmpty { "The change is ready." }, color = T.ink, fontSize = 15.sp, lineHeight = 22.sp)
                        if (j.s("projectNote").isNotEmpty()) Text(j.s("projectNote"), color = T.mut, fontSize = 13.sp)
                        Seen(seen); Looks(j, j.s("id"), "")
                        val ch = j.strs("changes").dropLast(1)
                        if (ch.isNotEmpty()) Details("Files changed (${ch.size})") { ch.forEach { f -> Text(f.substringBefore('|').trim(), color = T.ink, fontFamily = FontFamily.Monospace, fontSize = 12.sp); Text(f.substringAfter('|', "").trim(), color = T.mut, fontSize = 12.sp, modifier = Modifier.padding(bottom = 6.dp)) } }
                        Details("Show the exact changes", onOpen = { if (!j.has("diff")) scope.launch { try { j.put("diff", Api.get("code/job?diff=1&job=" + Uri.encode(j.s("id"))).getJSONObject("job").s("diff").ifEmpty { "(no changes)" }) } catch (e: Exception) { j.put("diff", "Could not load the changes: " + e.message) }; C.ver++ } }) { Diff(j.s("diff")) }
                        Text(when (j.opt("testsOk")) { true -> "✓ Safety tests passed"; false -> "✗ Safety tests failed"; else -> "The safety tests run on GitHub before anything is published." }, color = when (j.opt("testsOk")) { true -> T.ok; false -> T.bad; else -> T.mut }, fontSize = 13.sp)
                        if (j.opt("testsOk") == false && j.s("tests").isNotEmpty()) Text(j.s("tests").takeLast(3000), color = T.mut, fontFamily = FontFamily.Monospace, fontSize = 11.sp, modifier = Modifier.horizontalScroll(rememberScrollState()))
                        if (j.s("error").isNotEmpty()) Text(j.s("error"), color = T.bad, fontSize = 14.sp)
                        if (j.s("live") == "working") Dots(j.s("note").ifEmpty { "Working" } + "…")
                        else Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Btn("Make it live", sun = true) { sure = "live" }; Btn("Throw it away") { sure = "discard" } }
                        if (j.s("live") != "working") Text("Or type below to ask for more changes to this.", color = T.dim, fontSize = 12.sp)
                    }
                    j.s("state") == "done" && j.s("live") == "pushed" -> {
                        Text(roundStatus(j) + " " + j.s("summary"), color = T.ink, fontSize = 15.sp); Seen(seen); Looks(j, j.s("id"), "")
                        Text("Sent to GitHub. It runs the safety tests and puts it live in about 2 minutes; if a test fails, the website stays as it was. Type below to keep going.", color = T.mut, fontSize = 13.sp)
                    }
                    j.s("state") == "cancelled" -> Text(roundStatus(j) + " " + (if (j.s("live") == "discarded") "Thrown away." else "Cancelled.") + " Nothing was changed on the website. Type below to ask for something else in this chat.", color = T.mut, fontSize = 14.sp)
                    j.s("state") == "failed" -> {
                        Text(j.s("error").ifEmpty { "It stopped with a problem." }, color = T.bad, fontSize = 14.sp)
                        j.strs("steps").takeLast(6).forEach { Text("• $it", color = T.mut, fontSize = 13.sp) }
                        Btn("Ask the same again") { CodeInput.text = j.s("ask") }
                    }
                    else -> {
                        val el = if (j.optLong("started") > 0) System.currentTimeMillis() - j.optLong("started") else 0
                        Dots(when (j.s("state")) { "new" -> "Sending your files…"; "waiting" -> if (j.optInt("ahead") > 0) "Waiting for ${j.optInt("ahead")} change" + (if (j.optInt("ahead") > 1) "s" else "") + " ahead of it" else "Starting…"; else -> "Working on " + j.s("projectName").ifEmpty { "your project" } + "…" })
                        if (j.s("state") == "working" && el > 0) Text(mmss(el) + " · usually 3 to 15 min", color = T.dim, fontSize = 12.sp)
                        Seen(seen); j.strs("steps").takeLast(6).forEach { Text("• $it", color = T.mut, fontSize = 13.sp) }
                        Btn("Cancel") { sure = "cancel" }
                        Text("You can close the app or start another change; this one keeps working on the Mac.", color = T.dim, fontSize = 12.sp)
                    }
                }
                if (j.s("model").isNotEmpty()) Text(j.s("model").removeSuffix(":latest") + " on your Mac", color = T.dim, fontSize = 12.sp)
            }
        }
    }
    if (sure.isNotEmpty()) AlertDialog(onDismissRequest = { sure = "" }, containerColor = T.panel,
        text = { Text(when (sure) { "live" -> if (j.opt("testsOk") == false) "The safety tests failed, so GitHub will not publish it. Send it anyway?" else "Put this change live on trivedipos.com?"; "discard" -> "Throw this change away? Nothing on the website changes."; else -> "Cancel this change?" }, color = T.ink) },
        confirmButton = { TextButton(onClick = { val act = sure; sure = ""; scope.launch {
            try { if (act == "cancel") Api.post("code/cancel", JSONObject().put("job", j.s("id"))) else C.job = Api.post("code/act", JSONObject().put("job", j.s("id")).put("act", act)).getJSONObject("job") } catch (e: Exception) { S.say(e.message ?: "") }
            C.refresh(true) } }) { Text(if (sure == "live") "Make it live" else "Yes") } },
        dismissButton = { TextButton(onClick = { sure = "" }) { Text("No") } })
}

private fun roundStatus(h: JSONObject) = when { h.s("live") == "pushed" -> "Live" + (if (h.s("sha").isNotEmpty()) " · " + h.s("sha") else "") + ":"; h.s("live") == "discarded" -> "Thrown away:"; h.s("state") == "cancelled" -> "Cancelled:"; h.s("state") == "done" || h.s("state") == "review" -> ""; else -> "Not finished:" }

/** His messages of one round, each followed by the AI's answer to it (earlier answers are kept in "replies"). */
private fun androidx.compose.foundation.lazy.LazyListScope.talk(o: JSONObject, id: String, pre: String) {
    val all = listOf(o.s("ask")) + o.strs("more"); val replies = o.list("replies")
    all.forEachIndexed { i, t ->
        item {
            Column(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 6.dp), horizontalAlignment = Alignment.End) {
                val atts = o.list("atts").filter { it.optInt("msg") == i }
                if (atts.isNotEmpty() && !(pre.isEmpty() && o.s("state") == "new")) Row(Modifier.padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    atts.forEach { a -> if (a.s("t") == "shot") NetImage(Api.codeView(id, pre + a.s("k")), Modifier.size(84.dp).clip(RoundedCornerShape(10.dp)), crop = true) else DocChip("file you attached", a.s("name").removeSuffix(".txt"), null) }
                }
                Text(t, color = T.ink, fontSize = 16.sp, lineHeight = 22.sp, modifier = Modifier.widthIn(max = 330.dp).clip(RoundedCornerShape(18.dp)).background(T.user).padding(horizontal = 14.dp, vertical = 10.dp))
            }
        }
        val r = replies.getOrNull(i)
        if (i < all.size - 1 && r != null) item { Ai { Text(r.s("summary"), color = T.ink, fontSize = 15.sp); Looks(r, id, r.s("pfx")) } }
    }
}
@Composable private fun Ai(content: @Composable ColumnScope.() -> Unit) = Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { Star(26.dp); content() }
@Composable private fun Seen(seen: List<String>) { if (seen.isNotEmpty()) Details("What the picture reader saw in your screenshot" + if (seen.size > 1) "s" else "") { seen.forEachIndexed { i, t -> Text("Screenshot ${i + 1}: $t", color = T.mut, fontSize = 13.sp) } } }
@Composable private fun Details(title: String, onOpen: () -> Unit = {}, body: @Composable () -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).border(1.dp, T.line, RoundedCornerShape(10.dp))) {
        Row(Modifier.fillMaxWidth().clickable { open = !open; if (open) onOpen() }.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(if (open) Icons.Filled.ExpandMore else Icons.Filled.ChevronRight, null, tint = T.mut, modifier = Modifier.size(18.dp)); Text("  $title", color = T.ink, fontSize = 14.sp)
        }
        if (open) Column(Modifier.padding(start = 12.dp, end = 12.dp, bottom = 12.dp)) { body() }
    }
}
@Composable private fun Diff(d: String) {
    if (d.isEmpty()) { Dots("Loading"); return }
    val t = buildAnnotatedString { d.take(120000).split('\n').forEach { l ->
        val c = when { l.startsWith("+") && !l.startsWith("+++") -> T.ok; l.startsWith("-") && !l.startsWith("---") -> T.bad; l.startsWith("@@") -> T.go; else -> T.mut }
        withStyle(SpanStyle(color = c)) { append(l) }; append('\n') } }
    Text(t, fontFamily = FontFamily.Monospace, fontSize = 11.sp, softWrap = false, modifier = Modifier.horizontalScroll(rememberScrollState()))
}
/** "How it looks": before and after pictures the Mac took of the pages the change touched (made-up sample data). */
@Composable private fun Looks(j: JSONObject, id: String, pre: String) {
    val v = j.list("views"); val n = j.strs("more").size
    if (v.none { it.optBoolean("after") }) { if (j.s("viewsWhy").isNotEmpty()) Text(j.s("viewsWhy"), color = T.dim, fontSize = 12.sp); return }
    var big by remember { mutableStateOf<String?>(null) }
    Text("How it looks", color = T.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    Text("Pictures taken on your Mac with made-up sample data. Tap one to see it bigger.", color = T.dim, fontSize = 12.sp)
    v.forEachIndexed { i, x -> if (x.optBoolean("after")) {
        Text(x.s("url"), color = T.mut, fontSize = 12.sp)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (x.optBoolean("before")) Column(Modifier.weight(1f)) { Text("Before", color = T.dim, fontSize = 11.sp); val u = Api.codeView(id, pre + "before" + (i + 1), n); NetImage(u, Modifier.fillMaxWidth().heightIn(max = 260.dp).clip(RoundedCornerShape(8.dp)).clickable { big = u }) }
            Column(Modifier.weight(1f)) { Text("After", color = T.dim, fontSize = 11.sp); val u = Api.codeView(id, pre + "after" + (i + 1), n); NetImage(u, Modifier.fillMaxWidth().heightIn(max = 260.dp).clip(RoundedCornerShape(8.dp)).clickable { big = u }) }
        }
        if (x.s("error").isNotEmpty()) Text("The page showed an error: " + x.s("error"), color = T.dim, fontSize = 12.sp)
    } }
    big?.let { u -> androidx.compose.ui.window.Dialog(onDismissRequest = { big = null }) { Box(Modifier.fillMaxWidth().clickable { big = null }) { NetImage(u, Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) } } }
}

private object CodeInput { var text by mutableStateOf("") }

@Composable
private fun CodeComposer() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var plus by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var camUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    val vision = S.st?.optJSONObject("code")?.s("vision")?.isNotEmpty() == true
    fun addFiles(us: List<Uri>) = scope.launch {
        for (u in us) {
            val n = Readers.name(ctx, u)
            if (Readers.isPic(ctx, u, n)) { if (!vision) { S.say("Screenshots work once the picture reader is installed on the Mac (file 20)."); continue }; if (C.shots.size >= 6) { S.say("Up to 6 screenshots with one request."); continue }; C.shots.add(Shot(u, n)); continue }
            if (C.docs.size >= 6) { S.say("Up to 6 files with one request."); continue }
            val d = Doc(n, "File"); C.docs.add(d)
            try { val r = withContext(Dispatchers.IO) { Readers.read(ctx, u, n, false) }; d.kind = r.kind; d.text = r.text.take(Readers.DOC_MAX) } catch (e: Throwable) { C.docs.remove(d); S.say("Could not read $n: " + e.message) }
            d.reading = false; val i = C.docs.indexOf(d); if (i >= 0) C.docs[i] = d
        }
    }
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(6)) { if (it.isNotEmpty()) addFiles(it) }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) addFiles(it) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok -> camUri?.let { if (ok) addFiles(listOf(it)) } }
    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) Voice.toggle(ctx, { CodeInput.text }, { CodeInput.text = it }, { S.say(it) }) }
    val j = C.job; val w = C.pick != null && C.busy(j)
    val projects = C.projects()
    var projOpen by remember { mutableStateOf(false) }
    fun send() {
        val text = CodeInput.text.trim()
        if (C.docs.any { it.reading }) { S.say("A file is still being read. Try again in a moment."); return }
        sending = true
        scope.launch {
            try {
                val counts = JSONObject().put("shots", C.shots.size).put("docs", C.docs.count { it.text.isNotEmpty() })
                val r: JSONObject
                if (C.pick == null) {
                    if (C.newProject.isEmpty()) { S.say("Pick which project to change (next to the + button)."); return@launch }
                    if (text.length < 8) { S.say("Say a bit more about what you want changed."); return@launch }
                    r = Api.post("code", JSONObject(counts.toString()).put("project", C.newProject).put("ask", text))
                } else {
                    if (j == null || C.busy(j) || text.length < 4) return@launch
                    r = Api.post("code/act", JSONObject(counts.toString()).put("job", j.s("id")).put("act", "more").put("ask", text))
                }
                CodeInput.text = ""
                val id = r.getJSONObject("job").s("id"); val up = r.strs("upload")
                if (up.isNotEmpty()) {
                    val sh = C.shots.toMutableList(); val dc = C.docs.filter { it.text.isNotEmpty() }.toMutableList()
                    for (k in up) {
                        if (k.startsWith("shot")) { val x = sh.removeFirstOrNull() ?: continue; Api.upload(ctx, "code/upload?job=" + Uri.encode(id) + "&kind=" + k, x.uri, x.name) }
                        else { val x = dc.removeFirstOrNull() ?: continue; Api.uploadBytes("code/upload?job=" + Uri.encode(id) + "&kind=" + k, x.text.toByteArray(), x.name + ".txt") }
                    }
                    Api.post("code/start", JSONObject().put("job", id))
                }
                C.shots.clear(); C.docs.clear(); C.newProject = ""; C.pick = id; C.refresh(true)
            } catch (e: Exception) { S.say(e.message ?: "") } finally { sending = false }
        }
    }
    Column(Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, bottom = 6.dp)) {
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(T.panel).border(1.dp, T.line, RoundedCornerShape(24.dp)).padding(top = 6.dp)) {
            if (C.shots.isNotEmpty() || C.docs.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                C.shots.toList().forEach { s -> Box(Modifier.size(64.dp)) { UriImage(s.uri, Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp))); Box(Modifier.align(Alignment.TopEnd).padding(3.dp).size(22.dp).clip(CircleShape).background(Color(0xCC000000)).clickable { C.shots.remove(s) }, contentAlignment = Alignment.Center) { Icon(Icons.Filled.Close, "Remove", tint = Color.White, modifier = Modifier.size(14.dp)) } } }
                C.docs.toList().forEach { d -> DocChip(if (d.reading) "Reading…" else d.kind + " · " + (Math.round(d.text.length / 100.0) / 10.0) + "k letters", d.name) { C.docs.remove(d) } }
            }
            BasicTextField(CodeInput.text, { CodeInput.text = it }, enabled = !w, textStyle = TextStyle(color = T.ink, fontSize = 16.sp, lineHeight = 22.sp), cursorBrush = SolidColor(T.sun), maxLines = 8,
                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(horizontal = 16.dp, vertical = 10.dp),
                decorationBox = { inner -> Box { if (CodeInput.text.isEmpty()) Text(if (C.pick == null) "Tell the Mac AI what to change" else if (w) "The AI is working on this. You can start another change meanwhile." else if (j?.s("state") == "review") "Ask for more changes, or tap Make it live above" else "Keep going: ask for the next change", color = T.dim, fontSize = 16.sp); inner() } })
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box {
                    IconButton(onClick = { plus = true }) { Icon(Icons.Filled.Add, "Add screenshots, a photo or a file", tint = T.ink) }
                    DropdownMenu(plus, { plus = false }) {
                        if (vision) DropdownMenuItem(text = { Text("Add screenshots") }, leadingIcon = { Icon(Icons.Outlined.Image, null) }, onClick = { plus = false; photos.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) })
                        if (vision) DropdownMenuItem(text = { Text("Take a photo") }, leadingIcon = { Icon(Icons.Outlined.PhotoCamera, null) }, onClick = { plus = false; val f = File(File(ctx.cacheDir, "cam").apply { mkdirs() }, "shot-" + System.currentTimeMillis() + ".jpg"); val u = FileProvider.getUriForFile(ctx, "com.trivedipos.trivediai.files", f); camUri = u; camera.launch(u) })
                        DropdownMenuItem(text = { Text("Attach a file") }, leadingIcon = { Icon(Icons.Outlined.AttachFile, null) }, onClick = { plus = false; files.launch(arrayOf("*/*")) })
                    }
                }
                if (C.pick == null) Box {
                    Text(C.projName(C.newProject).ifEmpty { "Pick a project" }, color = if (C.newProject.isEmpty()) T.sun else T.ink, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.widthIn(max = 150.dp).clip(RoundedCornerShape(10.dp)).border(1.dp, T.line, RoundedCornerShape(10.dp)).clickable { projOpen = true }.padding(horizontal = 10.dp, vertical = 8.dp))
                    DropdownMenu(projOpen, { projOpen = false }) { projects.forEach { p -> DropdownMenuItem(text = { Text(p.s("name")) }, onClick = { C.newProject = p.s("id"); projOpen = false }) } }
                }
                Spacer(Modifier.weight(1f))
                IconButton(onClick = { if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) Voice.toggle(ctx, { CodeInput.text }, { CodeInput.text = it }, { S.say(it) }) else micPerm.launch(Manifest.permission.RECORD_AUDIO) }) {
                    Icon(if (Voice.listening) Icons.Filled.MicOff else Icons.Outlined.Mic, "Speak instead of typing", tint = if (Voice.listening) T.sun else T.ink) }
                val ready = S.st?.optJSONObject("code")?.optBoolean("ready") == true || Api.demo
                val can = !w && !sending && ready && CodeInput.text.isNotBlank()
                Box(Modifier.size(40.dp).clip(CircleShape).background(if (can) T.sun else T.line).clickable(enabled = can) { send() }, contentAlignment = Alignment.Center) {
                    if (sending) CircularProgressIndicator(Modifier.size(20.dp), color = T.night, strokeWidth = 2.dp) else Icon(Icons.Filled.ArrowUpward, "Send", tint = if (can) T.night else T.dim, modifier = Modifier.size(22.dp))
                }
            }
        }
        Text("The AI on your Mac can make mistakes. Nothing goes live until you tap Make it live.", color = T.dim, fontSize = 11.5.sp, modifier = Modifier.padding(top = 5.dp, start = 8.dp))
    }
}

/** Test builds only: a made-up change waiting for "Make it live", for the screenshots. */
private fun demoCode() {
    C.list = listOf(JSONObject().put("id", "demo1").put("project", "web").put("title", "Make the Book now button bigger on the home page").put("state", "review"),
        JSONObject().put("id", "demo2").put("project", "hotel").put("title", "Add a Late checkout column to Departures").put("state", "done").put("live", "pushed"))
    C.list = C.list + listOf(JSONObject().put("id", "demo3").put("project", "hotel").put("title", "Add a late fee line to the folio").put("state", "working"),
        JSONObject().put("id", "demo4").put("project", "web").put("title", "Fix the tax name on receipts").put("state", "cancelled").put("live", "discarded"))
    C.pick = if (Demo.screen == "codehome") null else "demo1"
    C.job = JSONObject().put("id", "demo1").put("project", "web").put("projectName", "Website (trivedipos.com)").put("state", "review").put("model", "qwen3-coder-next:latest")
        .put("ask", "Make the Book now button bigger on the home page and make it yellow").put("summary", "The Book now button on the home page is now bigger (18 px text, more padding) and yellow, with dark text so it is easy to read.")
        .put("changes", org.json.JSONArray().put("cloud/site/index.html | the button's size and color").put("cloud/site/style.css | a new .book-big style").put("summary"))
        .put("testsOk", true).put("viewsWhy", "Before and after pictures show here on the real Mac.")
    C.ver++
}
