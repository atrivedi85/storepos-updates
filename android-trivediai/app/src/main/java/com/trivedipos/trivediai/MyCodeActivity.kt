package com.trivedipos.trivediai

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ArrowUpward
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Widgets
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream

/**
 * My code (Dec 30 2026, owner asked: "everybody gets the Code option so they can do their own coding").
 * Every member with TrivediAI builds their OWN small apps here: web page apps (HTML, CSS, JavaScript) kept on this device (MyCode.kt).
 * It uses the same helper the Windows program uses (/api/tai/build/...), which gives one next step at a time and touches nothing of the
 * owner's. It is NOT the owner's Code mode (CodeActivity, /api/tai/code...): that stays for the site owner only and is not changed.
 * Nothing is ever run on the phone or on the Mac: the app is shown in a locked page viewer, and can be saved to My apps with a home screen icon.
 */
class MyCodeActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); enableEdgeToEdge()
        S.app = applicationContext
        if (BuildConfig.DEBUG && intent.getBooleanExtra("demo", false)) { Api.demo = true; Demo.screen = intent.getStringExtra("screen") ?: Demo.screen; Demo.fill(); demoMyCode(this) }
        if (!Nav.buildOn && !Api.demo) { finish(); return }
        MyCode.load(this); Voice.load(this)
        MyCode.resume(this)
        setContent { TaiTheme { MyCodeScreen { finish(); @Suppress("DEPRECATION") overridePendingTransition(0, 0) } } }
    }
    private var paused = false
    override fun onResume() { super.onResume(); MyCode.front = true; if (paused) { paused = false; MyCode.resume(this) } }
    override fun onPause() { super.onPause(); paused = true; MyCode.front = false; if (Voice.listening) Voice.stopAll() }
}

private object MC {
    var open by mutableStateOf<MyCode.Project?>(null)      // the project on screen, or null for the list
    var viewing by mutableStateOf<MyCode.Project?>(null)   // the project shown full screen as an app
    var input by mutableStateOf("")
    var turn = 0                                           // goes up when a message is sent: words heard for the old one do not come back into the box
}

@Composable
private fun MyCodeScreen(back: () -> Unit) {
    val p = MC.open?.takeIf { MyCode.mine(it) }
    BackHandler(MC.viewing == null && p != null) { MC.open = null }
    Box(Modifier.fillMaxSize().background(T.bg)) {
        Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                if (p != null) IconButton(onClick = { MC.open = null }) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back to the list", tint = T.ink) } else Spacer(Modifier.width(18.dp))
                Column(Modifier.weight(1f)) {
                    Text(p?.name ?: "Code", color = T.ink, fontSize = if (p != null) 16.sp else 22.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(if (p != null) "Your own app" else "Build your own apps", color = T.mut, fontSize = 12.sp, maxLines = 1)
                }
            }
            Box(Modifier.weight(1f)) { if (p == null) MyCodeHome(back) else MyCodeThread(p) }
            MyCodeComposer(p)
            BottomTabs("code") { if (it != "code") { Nav.tab = it; back() } }
        }
        MC.viewing?.let { v -> key(v.id) { MyCodeViewer(v) { MC.viewing = null } } }
        // 1.1.3: messages were only drawn by the chat screen behind this one, so here nobody saw them
        S.alert?.let { m -> AlertDialog(onDismissRequest = { S.alert = null }, confirmButton = { TextButton(onClick = { S.alert = null }) { Text("OK") } }, text = { Text(m, color = T.ink) }, containerColor = T.panel) }
        S.note?.let { m ->
            LaunchedEffect(m) { delay(2600); if (S.note == m) S.note = null }
            Box(Modifier.fillMaxSize().navigationBarsPadding().imePadding().padding(bottom = 170.dp), contentAlignment = Alignment.BottomCenter) {
                Text(m, color = T.night, fontSize = 14.sp, modifier = Modifier.clip(RoundedCornerShape(20.dp)).background(T.ink).padding(horizontal = 16.dp, vertical = 10.dp))
            }
        }
    }
}

@Composable
private fun MyCodeHome(back: () -> Unit) {
    val ctx = LocalContext.current
    var del by remember { mutableStateOf<MyCode.Project?>(null) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 14.dp)) {
        if (S.codeOn) {   // the site owner also has his real projects (the old Code screen)
            Row(Modifier.fillMaxWidth().padding(top = 8.dp).clip(RoundedCornerShape(14.dp)).background(T.side).clickable { ctx.startActivity(Intent(ctx, CodeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)); back() }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Star(30.dp)
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text("My real projects", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                    Text("Change the website and your apps (owner only)", color = T.dim, fontSize = 12.5.sp)
                }
                Icon(Icons.Filled.ChevronRight, null, tint = T.mut)
            }
        }
        Text("My code", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(start = 8.dp, top = 16.dp, bottom = 4.dp))
        val shown = MyCode.list.filter { MyCode.mine(it) }
        if (shown.isEmpty()) Text("Nothing yet. Say below what you want to build, for example: a tic tac toe game for two players, or a tip calculator. The AI writes the app here on your device, and you can open it right away.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(8.dp))
        shown.forEach { p ->
            val busy = MyCode.busyId == p.id
            Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { MC.open = p }.padding(start = 8.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(42.dp).clip(RoundedCornerShape(12.dp)).background(T.night), contentAlignment = Alignment.Center) { Text(p.name.trim().take(1).uppercase().ifEmpty { "A" }, color = T.sun, fontSize = 19.sp, fontWeight = FontWeight.Bold) }
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(p.name, color = T.ink, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(if (busy) "The AI is working on it" else if (p.job != null) "Still on your AI computer" else "Tap to open", color = if (busy || p.job != null) T.sun else T.dim, fontSize = 12.5.sp)
                }
                if (!busy) IconButton(onClick = { del = p }) { Icon(Icons.Outlined.Delete, "Delete ${p.name}", tint = T.dim) }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
    del?.let { p ->
        AlertDialog(onDismissRequest = { del = null }, containerColor = T.panel, title = { Text("Delete this project?", color = T.ink) },
            text = { Text("\"" + p.name + "\" and its files are removed from this device. A copy saved to My apps stays.", color = T.mut) },
            confirmButton = { TextButton(onClick = { MyCode.delete(ctx, p); del = null }) { Text("Delete", color = T.bad) } }, dismissButton = { TextButton(onClick = { del = null }) { Text("Cancel") } })
    }
}

@Composable
private fun MyCodeThread(p: MyCode.Project) {
    val ctx = LocalContext.current
    val scroll = rememberScrollState()
    val busy = MyCode.busyId == p.id
    var saving by remember { mutableStateOf<S.Page?>(null) }
    LaunchedEffect(p.steps.size, busy) { scroll.scrollTo(scroll.maxValue) }
    Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 8.dp)) {
        p.steps.toList().forEach { s ->
            when (s.kind) {
                "you" -> Box(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 6.dp), contentAlignment = Alignment.CenterEnd) {
                    Text(s.text, color = T.ink, fontSize = 16.sp, lineHeight = 22.sp, modifier = Modifier.widthIn(max = 330.dp).clip(RoundedCornerShape(18.dp)).background(T.user).padding(horizontal = 14.dp, vertical = 10.dp)) }
                "did" -> Row(Modifier.padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Check, null, tint = T.ok, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(8.dp)); Text(s.text, color = T.mut, fontSize = 14.sp) }
                "error" -> Text(s.text, color = T.bad, fontSize = 15.sp, lineHeight = 21.sp, modifier = Modifier.padding(vertical = 6.dp))
                "ask" -> Text(s.text, color = T.ink, fontSize = 16.sp, lineHeight = 23.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(12.dp)).border(1.dp, T.sun, RoundedCornerShape(12.dp)).padding(12.dp))
                else -> Text(s.text, color = T.ink, fontSize = 16.sp, lineHeight = 23.sp, modifier = Modifier.padding(vertical = 6.dp))
            }
        }
        if (busy) Row(Modifier.padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) { Dots(MyCode.status.ifEmpty { "Working" }) }
        if (busy && MyCode.onMac) Text(BuildJobs.CLOSE_NOTE, color = T.dim, fontSize = 13.sp, lineHeight = 18.sp, modifier = Modifier.padding(bottom = 6.dp))
        val letters by produceState(0L, p.id, p.upd, busy) { value = if (Api.demo && !Demo.jobs) Demo.letters else withContext(Dispatchers.IO) { MyCode.letters(ctx, p) } }
        BuildLogic.sizeNote(letters)?.let { Text(it, color = T.ink, fontSize = 14.sp, lineHeight = 20.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp).clip(RoundedCornerShape(12.dp)).background(T.panel).border(1.dp, T.sun, RoundedCornerShape(12.dp)).padding(12.dp)) }
        val entry = if (Api.demo && !Demo.jobs) "index.html" else MyCode.entry(ctx, p)
        if ((!busy || MyCode.away) && entry != null) {   // with no internet for a while the app that is already here can still be opened
            Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Open the app", sun = true) { MC.viewing = p }
                if (!busy) Btn("Save to My apps") { val h = MyCode.inlineHtml(ctx, p); if (h != null) saving = S.Page(p.name, h) else S.say("This app is too big to save to My apps (1,500,000 letters is the most). Nothing is lost and you can still open it here. Ask the AI to make it smaller.") }
            }
            if (!busy) Text("Saved apps open from the menu under My apps and can get a home screen icon.", color = T.dim, fontSize = 12.5.sp, modifier = Modifier.padding(top = 8.dp))
        }
        Spacer(Modifier.height(16.dp))
    }
    saving?.let { pg -> SaveAppDialog(pg) { saving = null } }
}

@Composable
private fun MyCodeComposer(p: MyCode.Project?) {
    val ctx = LocalContext.current
    val busy = MyCode.busyId != null
    val mine = p != null && MyCode.busyId == p.id
    fun listen() {   // the same voice typing as in the chat: the words land in the box, the person checks them and sends
        val turn = MC.turn
        Voice.toggle(ctx, { MC.input }, { if (MC.turn == turn) MC.input = it.take(4000) }, { S.say(it) })
    }
    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) listen() else S.say(MIC_OFF) }
    fun send() {
        val t = MC.input.trim()
        if (mine) { MyCode.stop(); return }
        if (t.isEmpty()) return
        if (busy) { S.toast("The AI is still working on another app. Wait for it or stop it first."); return }
        MC.turn++; if (Voice.listening) Voice.stopAll()
        MyCode.waiting(p)?.let { first -> MC.open = first; MyCode.fetchFirst(ctx, first); return }   // the words stay in the box
        val proj = p ?: MyCode.create(ctx, t.lineSequence().first().take(40).trim().ifEmpty { "My app" })
        MC.input = ""; MC.open = proj; MyCode.send(ctx, proj, t)
    }
    Column(Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, bottom = 6.dp)) {
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(T.panel).border(1.dp, T.line, RoundedCornerShape(24.dp)).padding(top = 6.dp)) {
            BasicTextField(MC.input, { MC.input = it.take(4000) }, textStyle = TextStyle(color = T.ink, fontSize = 16.sp, lineHeight = 22.sp), cursorBrush = SolidColor(T.sun), maxLines = 6,
                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(horizontal = 16.dp, vertical = 10.dp),
                decorationBox = { inner -> Box { if (MC.input.isEmpty()) Text(if (Voice.listening) "Listening\u2026" else if (p == null) "What do you want to build?" else "Say what to change or add", color = T.dim, fontSize = 16.sp); inner() } })
            Row(Modifier.fillMaxWidth().padding(end = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Spacer(Modifier.weight(1f))
                IconButton(onClick = { if (Voice.listening || ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) listen() else micPerm.launch(Manifest.permission.RECORD_AUDIO) }) {
                    Icon(if (Voice.listening) Icons.Filled.MicOff else Icons.Outlined.Mic, if (Voice.listening) "Stop listening" else "Speak instead of typing", tint = if (Voice.listening) T.sun else T.ink) }
                val can = mine || MC.input.isNotBlank()
                Box(Modifier.size(40.dp).clip(CircleShape).background(if (can) T.sun else T.line).clickable(enabled = can) { send() }, contentAlignment = Alignment.Center) {
                    Icon(if (mine) Icons.Filled.Stop else Icons.Filled.ArrowUpward, if (mine) "Stop" else "Send", tint = if (can) T.night else T.dim, modifier = Modifier.size(22.dp))
                }
            }
        }
        Text("The AI can make mistakes. Your apps are kept on this device. Your AI computer holds a copy only while it builds.", color = T.dim, fontSize = 11.5.sp, modifier = Modifier.padding(top = 5.dp, start = 8.dp, end = 8.dp))
    }
}

private const val MIC_OFF = "The microphone is off for TrivediAI. To speak, allow it in the phone's Settings (Apps, TrivediAI, Permissions). You can still type."

/** The project shown as an app, full screen. Its files are handed to the page viewer one by one; nothing else on the device can be reached. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun MyCodeViewer(p: MyCode.Project, close: () -> Unit) {
    BackHandler { close() }
    val host = "p" + p.id.lowercase().filter { it in 'a'..'z' || it in '0'..'9' }.take(40) + ".code.trivedi.invalid"
    Column(Modifier.fillMaxSize().background(T.bg).systemBarsPadding()) {
        Row(Modifier.fillMaxWidth().height(52.dp).background(T.side).padding(start = 4.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = close) { Icon(Icons.Filled.Close, "Close the app", tint = T.ink) }
            Text(p.name, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        AndroidView({ c ->
            WebView(c).apply {
                settings.javaScriptEnabled = true; settings.domStorageEnabled = true
                settings.allowFileAccess = false; settings.allowContentAccess = false
                settings.setSupportMultipleWindows(false)
                setBackgroundColor(android.graphics.Color.WHITE)
                android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                val none = { code: Int, why: String -> WebResourceResponse("text/plain", "utf-8", code, why, emptyMap(), ByteArrayInputStream(ByteArray(0))) }
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                        val u = r.url
                        if (u.host == host) return false   // moving around inside the app itself
                        if (u.scheme == "http" || u.scheme == "https" || u.scheme == "mailto" || u.scheme == "tel") { try { c.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { } }
                        return true
                    }
                    override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                        val h = r.url.host ?: return null
                        if (h == host) {
                            val path = (r.url.path ?: "/").trimStart('/')
                            val bytes = MyCode.read(c, p, path) ?: return none(404, "Not found")
                            return WebResourceResponse(BuildLogic.mime(path), "utf-8", ByteArrayInputStream(bytes))
                        }
                        return if (h == "trivedipos.com" || h.endsWith(".trivedipos.com")) none(403, "Blocked") else null   // the app may not call our own site (the sign-in lives there)
                    }
                }
                loadUrl("https://" + host + "/" + (MyCode.entry(c, p) ?: "index.html"))
            }
        }, Modifier.fillMaxSize().weight(1f), onRelease = { it.destroy() })
    }
}

/** Test builds only: made-up projects for the screenshots. */
private fun demoMyCode(ctx: android.content.Context) {
    if (Demo.jobs) {   // mycodejob: a new build with the pretend Mac (DemoMac). mycodeback: the app was closed meanwhile and is opened again.
        if (Demo.screen == "mycodejob") {
            DemoMac.clear(ctx)
            val p = MyCode.create(ctx, "Tip helper"); MC.open = p
            MyCode.send(ctx, p, "Make a tip helper: the bill, the tip in percent, and what each person pays")
        } else { MyCode.load(ctx); MC.open = MyCode.list.firstOrNull() }
        return
    }
    MyCode.list.clear()
    val a = MyCode.Project("demo1", "Tic Tac Toe for two", 0L)
    a.steps.add(MyCode.Step("you", "Make a tic tac toe game for two players, with a score for each player and a New game button"))
    a.steps.add(MyCode.Step("did", "Wrote index.html")); a.steps.add(MyCode.Step("did", "Wrote style.css")); a.steps.add(MyCode.Step("did", "Wrote game.js"))
    a.steps.add(MyCode.Step("ai", "Your game is ready. Two players take turns as X and O, the score for each player is kept at the top, and New game clears the board."))
    MyCode.list.add(a); MyCode.list.add(MyCode.Project("demo2", "Tip calculator", 0L)); MyCode.list.add(MyCode.Project("demo3", "Spelling quiz", 0L))
    MC.open = if (Demo.screen in setOf("mycodechat", "mycodesize", "mycodefull")) a else null
}
