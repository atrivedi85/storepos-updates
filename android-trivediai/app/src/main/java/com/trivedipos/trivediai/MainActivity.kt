package com.trivedipos.trivediai

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.automirrored.outlined.VolumeUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.core.content.FileProvider
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File

class MainActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        enableEdgeToEdge()
        S.app = applicationContext
        Api.demo = BuildConfig.DEBUG && intent.getBooleanExtra("demo", false)
        if (Api.demo) Demo.screen = intent.getStringExtra("screen") ?: "chat"
        if (Api.demo && Demo.screen == "code") { startActivity(Intent(this, CodeActivity::class.java).putExtra("demo", true)); finish(); return }
        Voice.load(this); CodeShow.load(this); Jobs.channel(this)
        setContent { TaiTheme { Root() } }
        if (S.st == null || Api.demo) S.boot()
        shared(intent)
    }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); shared(i) }
    override fun onResume() { super.onResume(); S.foreground = true; if (S.st != null && !Api.demo) S.watch() }
    override fun onPause() { super.onPause(); S.foreground = false; S.save(true); CookieManager.getInstance().flush() }

    /** Something shared into TrivediAI from another app: a new chat with it attached. */
    private fun shared(i: Intent?) {
        if (i == null || (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE)) return
        val uris = ArrayList<Uri>()
        if (i.action == Intent.ACTION_SEND) (if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.add(it) }
        else (if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.addAll(it) }
        val text = i.getStringExtra(Intent.EXTRA_TEXT)
        S.cur = null; S.newProj = ""; S.mode = "chat"; S.picked = false
        if (uris.isNotEmpty()) S.addUris(uris)
        if (!text.isNullOrBlank()) S.addText(text)
        S.bump(); i.action = null
    }
}

@Composable
fun Root() {
    val tick = S.tick
    Box(Modifier.fillMaxSize().background(T.bg)) {
        when {
            S.needSignIn -> SignIn()
            S.st == null -> Boot()
            S.st?.optBoolean("can") != true -> NoAccess()
            else -> ChatScreen(tick)
        }
        S.page?.let { PageViewer(it) }
        S.alert?.let { m -> AlertDialog(onDismissRequest = { S.alert = null }, confirmButton = { TextButton(onClick = { S.alert = null }) { Text("OK") } }, text = { Text(m, color = T.ink) }, containerColor = T.panel) }
        S.note?.let { m ->
            LaunchedEffect(m) { delay(2600); if (S.note == m) S.note = null }
            Box(Modifier.fillMaxSize().navigationBarsPadding().imePadding().padding(bottom = 120.dp), contentAlignment = Alignment.BottomCenter) {
                Text(m, color = T.night, fontSize = 14.sp, modifier = Modifier.clip(RoundedCornerShape(20.dp)).background(T.ink).padding(horizontal = 16.dp, vertical = 10.dp))
            }
        }
    }
}

@Composable fun Boot() {
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Star(64.dp); Spacer(Modifier.height(20.dp))
        if (S.bootErr.isEmpty()) Dots("Loading") else { Text(S.bootErr, color = T.ink, fontSize = 16.sp); Spacer(Modifier.height(16.dp)); Btn("Try again", sun = true) { S.boot() } }
    }
}

@Composable fun NoAccess() {
    Column(Modifier.fillMaxSize().systemBarsPadding().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Star(64.dp); Spacer(Modifier.height(20.dp))
        Text("TrivediAI is not turned on for your login.", color = T.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp)); Text("Ask the owner to turn it on, then open the app again.", color = T.mut, fontSize = 15.sp)
        Spacer(Modifier.height(20.dp)); Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { Btn("Try again", sun = true) { S.boot() }; Btn("Sign out") { Api.signOut(); S.st = null; S.needSignIn = true } }
    }
}

/** Sign in with the Trivedi account: the website's own sign-in page (with its two-step check), shown once. */
@SuppressLint("SetJavaScriptEnabled")
@Composable fun SignIn() {
    var started by remember { mutableStateOf(false) }
    if (!started) {
        Column(Modifier.fillMaxSize().systemBarsPadding().padding(28.dp), verticalArrangement = Arrangement.Center) {
            Star(72.dp); Spacer(Modifier.height(24.dp))
            Text("TrivediAI", color = T.ink, fontSize = 30.sp, fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(8.dp))
            Text("A private AI assistant for Trivedi account members. It runs on Trivedi POS's own computer.", color = T.mut, fontSize = 16.sp, lineHeight = 23.sp)
            Spacer(Modifier.height(28.dp))
            Box(Modifier.fillMaxWidth().heightIn(min = 52.dp).clip(RoundedCornerShape(14.dp)).background(T.sun).clickable { started = true }, contentAlignment = Alignment.Center) {
                Text("Sign in with your Trivedi account", color = T.night, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
            Spacer(Modifier.height(14.dp))
            Text("No account? Ask the owner for one at trivedipos.com.", color = T.dim, fontSize = 14.sp)
        }
        return
    }
    Column(Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { started = false }) { Icon(Icons.Filled.Close, "Close", tint = T.ink) }
            Text("Sign in", color = T.ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        }
        AndroidView({ ctx ->
            WebView(ctx).apply {
                settings.javaScriptEnabled = true; settings.domStorageEnabled = true
                CookieManager.getInstance().setAcceptCookie(true)
                webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                        val u = r.url; if (u.host != "trivedipos.com" && u.host != "www.trivedipos.com") { try { ctx.startActivity(Intent(Intent.ACTION_VIEW, u)) } catch (e: Exception) { }; return true }
                        return false
                    }
                    override fun onPageFinished(v: WebView, url: String?) {
                        val p = Uri.parse(url ?: "").path ?: ""
                        if (Api.signedIn() && (p.startsWith("/ai") || p == "/" || p.startsWith("/account"))) { CookieManager.getInstance().flush(); S.needSignIn = false; S.st = null; S.boot() }
                    }
                }
                loadUrl(Api.BASE + "/signin?next=" + Uri.encode("/ai/"))
            }
        }, Modifier.fillMaxSize())
    }
}

private val iconPlus = Icons.Filled.Add
private val iconSend = Icons.Filled.ArrowUpward

@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun ChatScreen(tick: Int) {
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val ctx = LocalContext.current
    var editProj by remember { mutableStateOf<Proj?>(null) }
    var showKit by remember { mutableStateOf(Api.demo && Demo.screen == "kit") }
    var panel by remember { mutableStateOf(if (Api.demo) when (Demo.screen) { "gauge" -> "gauge"; "scheduled" -> "sched"; "memory" -> "mem"; "apps2" -> "apps"; else -> "" } else "") }
    LaunchedEffect(Unit) { while (true) { if (S.foreground) Gauge.refresh(); delay(15000) } }   // the chip: about every 15 s, only while the app is in front
    LaunchedEffect(Unit) { if (!Api.demo) Apps.restore(); while (true) { if (S.foreground) Sched.poll(); delay(30000) } }
    LaunchedEffect(drawer.isOpen) { if (drawer.isOpen) Apps.load() }   // on start and each time the drawer opens: which apps this login has
    BackHandler(drawer.isOpen) { scope.launch { drawer.close() } }
    if (Api.demo && Demo.screen == "drawer") LaunchedEffect(Unit) { drawer.open() }
    ModalNavigationDrawer(drawerState = drawer, drawerContent = {
        ModalDrawerSheet(drawerContainerColor = T.side, modifier = Modifier.width(310.dp)) {
            Drawer(tick, close = { scope.launch { drawer.close() } }, editProj = { editProj = it }, panel = { panel = it })
        }
    }) {
        Column(Modifier.fillMaxSize().background(T.bg).systemBarsPadding().imePadding()) {
            TopBar(tick, menu = { scope.launch { drawer.open() } }, kit = { showKit = true }, gauge = { panel = "gauge" })
            Box(Modifier.weight(1f)) { Thread(tick) }
            Composer(tick)
        }
    }
    editProj?.let { p -> ProjectDialog(p) { editProj = null } }
    if (showKit) BrandKit { showKit = false }
    when (panel) { "gauge" -> GaugeSheet { panel = "" }; "sched" -> SchedSheet { panel = "" }; "mem" -> MemSheet { panel = "" }; "apps" -> AppsSheet { panel = "" } }
}

@Composable
fun Drawer(tick: Int, close: () -> Unit, editProj: (Proj) -> Unit, panel: (String) -> Unit) {
    val ctx = LocalContext.current
    var q by remember { mutableStateOf("") }
    var delChat by remember { mutableStateOf<Chat?>(null) }
    val shut = remember { mutableStateMapOf<String, Boolean>() }
    Column(Modifier.fillMaxHeight().systemBarsPadding()) {
        Row(Modifier.padding(start = 18.dp, top = 16.dp, bottom = 10.dp, end = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Star(30.dp); Spacer(Modifier.width(10.dp)); Text("TrivediAI", color = T.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clip(RoundedCornerShape(12.dp)).background(T.panel).clickable { S.newChat(); close() }.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Edit, null, tint = T.ink, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(12.dp)); Text("New chat", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium)
        }
        BasicTextField(q, { q = it }, singleLine = true, textStyle = TextStyle(color = T.ink, fontSize = 15.sp), cursorBrush = SolidColor(T.sun),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).border(1.dp, T.line, RoundedCornerShape(12.dp)).padding(horizontal = 14.dp, vertical = 12.dp),
            decorationBox = { inner -> Row(verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Filled.Search, null, tint = T.dim, modifier = Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Box { if (q.isEmpty()) Text("Search chats", color = T.dim, fontSize = 15.sp); inner() } } })
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            val ql = q.trim().lowercase()
            val match: (Chat) -> Boolean = { ql.isEmpty() || S.title(it).lowercase().contains(ql) }
            Row(Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Projects", color = T.dim, fontSize = 13.sp, modifier = Modifier.weight(1f))
                IconButton(onClick = { editProj(Proj("", "", "")) }) { Icon(Icons.Filled.CreateNewFolder, "New project", tint = T.mut, modifier = Modifier.size(20.dp)) }
            }
            if (S.projects.isEmpty()) Text("Keep chats together, with notes the AI follows. Tap the folder to make one.", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
            for (p in S.projects) {
                val rows = S.chats.filter { it.proj == p.id && match(it) }
                val closed = shut[p.id] ?: (rows.isEmpty() || ql.isEmpty() && rows.none { it === S.cur })
                Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).clickable { shut[p.id] = !closed }.padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (closed) Icons.Filled.ChevronRight else Icons.Filled.ExpandMore, null, tint = T.dim, modifier = Modifier.size(18.dp))
                    Icon(Icons.Outlined.Folder, null, tint = T.mut, modifier = Modifier.padding(start = 4.dp).size(19.dp))
                    Text(p.name, color = T.ink, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(start = 10.dp, top = 12.dp, bottom = 12.dp))
                    if (rows.isNotEmpty()) Text(rows.size.toString(), color = T.dim, fontSize = 12.sp)
                    IconButton(onClick = { editProj(p) }, modifier = Modifier.size(36.dp)) { Icon(Icons.Outlined.Edit, "Edit ${p.name}", tint = T.dim, modifier = Modifier.size(17.dp)) }
                    IconButton(onClick = { S.newChat(p.id); close() }, modifier = Modifier.size(36.dp)) { Icon(Icons.Filled.Add, "New chat in ${p.name}", tint = T.dim, modifier = Modifier.size(19.dp)) }
                }
                if (!closed) rows.forEach { ChatRow(it, 30, close) { delChat = it } }
            }
            Text("Chats", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(start = 20.dp, top = 18.dp, bottom = 4.dp))
            val loose = S.chats.filter { (it.proj.isEmpty() || S.project(it.proj) == null) && match(it) }
            if (loose.isEmpty()) Text(if (ql.isEmpty()) "Your chats show here. They are saved in your account, so they are on the website too." else "No chats match.", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
            loose.forEach { ChatRow(it, 0, close) { delChat = it } }
            Spacer(Modifier.height(12.dp))
        }
        HorizontalDivider(color = T.line)
        Row(Modifier.fillMaxWidth().clickable { close(); panel("sched") }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Schedule, null, tint = T.mut, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(12.dp)); Text("Scheduled", color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            val n = SchedLogic.active(Sched.tasks); if (n > 0) Text(n.toString(), color = T.dim, fontSize = 13.sp)
            if (Sched.unread.isNotEmpty()) Box(Modifier.padding(start = 8.dp).size(8.dp).clip(CircleShape).background(T.sun))
        }
        Row(Modifier.fillMaxWidth().clickable { close(); panel("mem") }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Psychology, null, tint = T.mut, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(12.dp)); Text("Memory", color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        }
        if (Apps.list.isNotEmpty()) Row(Modifier.fillMaxWidth().clickable { close(); panel("apps") }.padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Apps, null, tint = T.mut, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(12.dp)); Text("Your apps", color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
        }
        if (S.codeOn) Row(Modifier.fillMaxWidth().clickable { close(); ctx.startActivity(Intent(ctx, CodeActivity::class.java)) }.padding(horizontal = 20.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Code, null, tint = T.sun, modifier = Modifier.size(20.dp)); Spacer(Modifier.width(12.dp))
            Column { Text("TrivediAI Code", color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium); Text("Change your projects (owner only)", color = T.dim, fontSize = 12.sp) }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(32.dp).clip(CircleShape).background(T.panel), contentAlignment = Alignment.Center) { Text((S.st?.s("name") ?: "?").take(1).uppercase(), color = T.ink, fontWeight = FontWeight.SemiBold) }
            Column(Modifier.weight(1f).padding(start = 10.dp)) {
                Text(S.st?.s("name") ?: "", color = T.ink, fontSize = 14.sp, maxLines = 1)
                Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(7.dp).clip(CircleShape).background(if (S.online) T.ok else T.bad)); Text(if (S.online) "  Mac connected" else "  Mac not connected", color = T.dim, fontSize = 12.sp) }
            }
            IconButton(onClick = { Api.signOut(); S.st = null; S.chats.clear(); S.projects.clear(); S.cur = null; S.needSignIn = true }) { Icon(Icons.AutoMirrored.Filled.Logout, "Sign out", tint = T.mut) }
        }
    }
    delChat?.let { c ->
        AlertDialog(onDismissRequest = { delChat = null }, containerColor = T.panel, title = { Text("Delete this chat?", color = T.ink) },
            text = { Text("\"" + S.title(c).take(100) + "\"\n\nIt is removed from your account, on every device.", color = T.mut) },
            confirmButton = { TextButton(onClick = { S.deleteChat(c); delChat = null }) { Text("Delete", color = T.bad) } }, dismissButton = { TextButton(onClick = { delChat = null }) { Text("Cancel") } })
    }
}

@Composable fun ChatRow(c: Chat, indent: Int, close: () -> Unit, del: () -> Unit) {
    val on = c === S.cur
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp).clip(RoundedCornerShape(10.dp)).background(if (on) T.panel else Color.Transparent).clickable { S.openChat(c); close() }.padding(start = (12 + indent).dp), verticalAlignment = Alignment.CenterVertically) {
        Text(S.title(c), color = if (on) T.ink else T.mut, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(vertical = 11.dp))
        IconButton(onClick = del, modifier = Modifier.size(38.dp)) { Icon(Icons.Outlined.Delete, "Delete chat", tint = T.dim, modifier = Modifier.size(18.dp)) }
    }
}

@Composable
fun TopBar(tick: Int, menu: () -> Unit, kit: () -> Unit, gauge: () -> Unit) {
    var more by remember { mutableStateOf(false) }
    var models by remember { mutableStateOf(false) }
    var move by remember { mutableStateOf(false) }
    var del by remember { mutableStateOf(false) }
    val c = S.cur
    val pj = S.project(c?.proj ?: S.newProj)
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = menu) { Icon(Icons.Filled.Menu, "Projects and chats", tint = T.ink) }
        Column(Modifier.weight(1f).clickable { models = true }.padding(horizontal = 4.dp)) {
            Text(if (c != null) S.title(c) else if (pj != null) pj.name else "TrivediAI", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text((if (pj != null && c != null) pj.name + " · " else "") + S.model.removeSuffix(":latest").ifEmpty { "No model" }, color = T.mut, fontSize = 12.sp, maxLines = 1)
                Icon(Icons.Filled.ExpandMore, null, tint = T.mut, modifier = Modifier.size(16.dp))
            }
            DropdownMenu(models, { models = false }) {
                Text("Model on your Mac", color = T.dim, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
                S.models().forEach { m -> val n = m.s("name")
                    DropdownMenuItem(text = { Text(n.removeSuffix(":latest") + (if (m.s("size").isNotEmpty()) "  ·  " + m.s("size") else ""), color = T.ink) }, onClick = { S.chooseModel(n); models = false },
                        trailingIcon = { if (n == S.model) Icon(Icons.Filled.Check, null, tint = T.sun) })
                }
                if (S.models().isEmpty()) DropdownMenuItem(text = { Text("No model is installed on the Mac yet.", color = T.mut) }, onClick = { models = false })
            }
        }
        GaugeChip(gauge)
        IconButton(onClick = { S.newChat() }) { Icon(Icons.Outlined.AddComment, "New chat", tint = T.ink) }
        Box {
            IconButton(onClick = { more = true }) { Icon(Icons.Filled.MoreVert, "More", tint = T.ink) }
            DropdownMenu(more, { more = false }) {
                if (c != null) {
                    DropdownMenuItem(text = { Text("Move to project", color = T.ink) }, leadingIcon = { Icon(Icons.Outlined.DriveFileMove, null, tint = T.mut) }, onClick = { more = false; move = true })
                    DropdownMenuItem(text = { Text("Delete chat", color = T.bad) }, leadingIcon = { Icon(Icons.Outlined.Delete, null, tint = T.bad) }, enabled = S.busy == null, onClick = { more = false; del = true })
                }
                if (S.mediaOn) DropdownMenuItem(text = { Text("Brand kit (for ads)", color = T.ink) }, leadingIcon = { Icon(Icons.Outlined.Palette, null, tint = T.mut) }, onClick = { more = false; kit() })
                DropdownMenuItem(text = { Text("Refresh", color = T.ink) }, leadingIcon = { Icon(Icons.Filled.Refresh, null, tint = T.mut) }, onClick = { more = false; S.refresh() })
            }
        }
    }
    if (move && c != null) AlertDialog(onDismissRequest = { move = false }, containerColor = T.panel, title = { Text("Move to project", color = T.ink) }, text = {
        Column {
            (listOf(Proj("", "No project", "")) + S.projects).forEach { p -> Row(Modifier.fillMaxWidth().clickable { S.moveChat(p.id); move = false }.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = c.proj == p.id, onClick = { S.moveChat(p.id); move = false }); Text(p.name, color = T.ink) } }
            if (S.projects.isEmpty()) Text("Make a project first: open the menu and tap the folder next to Projects.", color = T.mut, fontSize = 14.sp)
        }
    }, confirmButton = { TextButton(onClick = { move = false }) { Text("Close") } })
    if (del && c != null) AlertDialog(onDismissRequest = { del = false }, containerColor = T.panel, title = { Text("Delete this chat?", color = T.ink) },
        text = { Text("It is removed from your account, on every device.", color = T.mut) },
        confirmButton = { TextButton(onClick = { S.deleteChat(c); del = false }) { Text("Delete", color = T.bad) } }, dismissButton = { TextButton(onClick = { del = false }) { Text("Cancel") } })
}

@Composable
fun ProjectDialog(p: Proj, done: () -> Unit) {
    var name by remember { mutableStateOf(p.name) }
    var notes by remember { mutableStateOf(p.notes) }
    var sure by remember { mutableStateOf(false) }
    AlertDialog(onDismissRequest = done, containerColor = T.panel, title = { Text(if (p.id.isEmpty()) "New project" else "Edit project", color = T.ink) }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(name, { name = it }, label = { Text("Name") }, singleLine = true)
            OutlinedTextField(notes, { notes = it.take(8000) }, label = { Text("Notes for the AI (optional)") }, minLines = 4, maxLines = 8,
                supportingText = { Text("The AI follows these in every chat of this project, like \"Answer in Gujarati\" or facts about your business.", color = T.dim, fontSize = 12.sp) })
            if (p.id.isNotEmpty()) TextBtn(if (sure) "Tap again to delete the project (its chats are kept)" else "Delete project", T.bad) { if (sure) { S.deleteProject(p.id); done() } else sure = true }
        }
    }, confirmButton = { TextButton(onClick = { if (name.isNotBlank()) S.saveProject(p.id, name.trim(), notes) { done() } }) { Text("Save") } }, dismissButton = { TextButton(onClick = done) { Text("Cancel") } })
}

// ---------------- the conversation ----------------
private val ideas = listOf("Write a message" to "Write a friendly reminder to staff about clocking in on time.", "Explain something" to "Explain what a night audit does in a hotel, in simple words.",
    "Fix my writing" to "Fix the grammar and make this sound professional: ", "Make a spreadsheet" to "Make a spreadsheet of a weekly cleaning schedule for 10 hotel rooms.",
    "Make a PDF" to "Make a one-page PDF flyer for a weekend room special: 20% off, call 812-555-0100.")

@Composable
fun Thread(tick: Int) {
    val c = S.cur
    val st = S.st
    val banner = when { !S.online -> "The AI computer is not connected right now. " + if (S.admin) "Check that the Mac is on and that Trivedi Home is running." else "Try again in a little while."
        st != null && st.has("ready") && !st.optBoolean("ready") -> "The AI program is not running on the Mac."
        S.models().isEmpty() -> "No AI model is installed on the Mac yet."; else -> "" }
    if (c == null || c.msgs.isNullOrEmpty()) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp)) {
            if (banner.isNotEmpty()) Banner(banner)
            Spacer(Modifier.height(40.dp)); Star(52.dp); Spacer(Modifier.height(18.dp))
            val hi = (st?.s("name") ?: "").substringBefore(' ')
            Text(if (hi.isNotEmpty()) "Hi $hi, what can I help with?" else "What can I help with?", color = T.ink, fontSize = 26.sp, fontWeight = FontWeight.SemiBold, lineHeight = 32.sp)
            Spacer(Modifier.height(8.dp))
            Text(if (S.mediaOn) "Ask a question, add a photo to ask about it (a math problem, a letter, a bill), or make a picture, a video or an ad." else if (S.eyesOn()) "Ask a question, or add a photo with + and ask about it (a math problem, a letter, a bill)." else "Ask a question, paste something to fix, or try one of these.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp)
            Spacer(Modifier.height(22.dp))
            val list = (if (S.mediaOn) listOf("Make a picture" to "Make a picture of a cozy hotel lobby at night with warm lamps and a welcome sign.") else emptyList()) + ideas
            list.forEach { (a, b) ->
                Column(Modifier.fillMaxWidth().padding(vertical = 5.dp).clip(RoundedCornerShape(14.dp)).border(1.dp, T.line, RoundedCornerShape(14.dp)).clickable { S.input = b; S.guess() }.padding(14.dp)) {
                    Text(a, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.Medium); Text(b, color = T.mut, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
            Spacer(Modifier.height(24.dp))
        }
        return
    }
    val ms = c.msgs!!
    val ls = rememberLazyListState()
    var stick by remember(c.id) { mutableStateOf(true) }
    // stay at the newest message (also while pictures, tables and documents finish drawing) until the person scrolls up
    var scrolled by remember(c.id) { mutableStateOf(false) }
    LaunchedEffect(ls.isScrollInProgress) { if (ls.isScrollInProgress) scrolled = true else if (scrolled) { stick = !ls.canScrollForward; scrolled = false } }
    LaunchedEffect(c.id, tick, ms.size) { if (stick) ls.scrollToItem(ms.size + 1) }
    LaunchedEffect(c.id) { repeat(16) { delay(150); if (stick) ls.scrollToItem(ms.size + 1) } }
    LazyColumn(state = ls, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
        item { if (banner.isNotEmpty()) Banner(banner) }
        itemsIndexed(ms, key = { i, _ -> c.id + i }) { i, m -> Message(m, i == ms.size - 1, tick) }
        item { Spacer(Modifier.height(16.dp)) }
    }
}

@Composable fun Banner(t: String) = Text(t, color = T.ink, fontSize = 14.sp, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp).clip(RoundedCornerShape(12.dp)).background(Color(0x33FF8A7A)).padding(12.dp))

@OptIn(ExperimentalFoundationApi::class)
@Composable
fun Message(m: JSONObject, last: Boolean, tick: Int) {
    val ctx = LocalContext.current
    val clip = LocalClipboardManager.current
    if (m.s("role") == "user") {
        Column(Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp), horizontalAlignment = Alignment.End) {
            val imgs = m.list("imgs")
            if (imgs.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.padding(bottom = 6.dp)) { imgs.forEach { DataImage(it.s("thumb"), Modifier.size(84.dp).clip(RoundedCornerShape(10.dp))) } }
            m.optJSONObject("src")?.let { src -> Row(Modifier.padding(bottom = 6.dp).clip(RoundedCornerShape(10.dp)).background(T.panel).padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                val job = src.s("job")
                if (job.isNotEmpty() && !src.optBoolean("video")) NetImage(Api.fileUrl(job, if (src.s("from").isNotEmpty()) "" else "source"), Modifier.size(56.dp).clip(RoundedCornerShape(8.dp)), crop = true)
                else Icon(if (src.optBoolean("video")) Icons.Outlined.Movie else Icons.Outlined.Image, null, tint = T.mut)
                Text("  " + src.s("name"), color = T.mut, fontSize = 13.sp, maxLines = 1) } }
            val ds = m.list("docs")
            if (ds.isNotEmpty()) Column(horizontalAlignment = Alignment.End, modifier = Modifier.padding(bottom = 6.dp)) { ds.forEach { DocChip(it.s("kind"), it.s("name"), null) } }
            if (m.optInt("pics") > 0) Text("+ ${m.optInt("pics")} more picture" + (if (m.optInt("pics") > 1) "s" else ""), color = T.mut, fontSize = 13.sp, modifier = Modifier.padding(bottom = 6.dp))
            SchedLabel(m)
            Column(Modifier.widthIn(max = 330.dp).clip(RoundedCornerShape(18.dp)).background(T.user).combinedClickable(onClick = {}, onLongClick = { clip.setText(AnnotatedString(m.s("content"))); S.toast("Copied") }).padding(horizontal = 14.dp, vertical = 10.dp)) {
                if (m.s("ask").isNotEmpty()) Text(mapOf("video" to "Video", "ad" to "Ad", "doc" to "Document", "code" to "Code").getOrElse(m.s("ask")) { "Picture" }, color = T.sun, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Text(m.s("content"), color = T.ink, fontSize = 16.sp, lineHeight = 22.sp)
            }
        }
        return
    }
    Column(Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp)) {
        Star(26.dp)
        Spacer(Modifier.height(8.dp))
        if (m.s("schedCard").isNotEmpty()) { SchedCard(m.s("schedCard")); return@Column }
        SchedLabel(m)
        val md = m.optJSONObject("media")
        if (md != null) { MediaBubble(md, tick); return@Column }
        SelectionContainer { Column { if (m.s("content").isNotEmpty()) Markdown(m.s("content"), m.optBoolean("wait")) { FileCard(it) } } }
        if (m.optBoolean("wait")) Box(Modifier.padding(top = 8.dp)) { Dots(if (m.optBoolean("thinking")) "Thinking" else "") }
        if (m.s("error").isNotEmpty()) Text(m.s("error"), color = T.bad, fontSize = 14.sp, modifier = Modifier.padding(top = 6.dp))
        MemChips(m)
        SrcChips(m)
        if (!m.optBoolean("wait") && (m.s("content").isNotEmpty() || m.s("error").isNotEmpty())) Row(Modifier.padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            val at = m.optLong("at")
            if (m.s("content").isNotEmpty()) {
                IconButton(onClick = { clip.setText(AnnotatedString(m.s("content"))); S.toast("Copied") }, Modifier.size(38.dp)) { Icon(Icons.Outlined.ContentCopy, "Copy", tint = T.dim, modifier = Modifier.size(18.dp)) }
                IconButton(onClick = { Voice.speak(ctx, at, m.s("content")) }, Modifier.size(38.dp)) { Icon(if (Voice.speakingAt == at) Icons.Filled.Stop else Icons.AutoMirrored.Outlined.VolumeUp, if (Voice.speakingAt == at) "Stop reading" else "Listen", tint = T.dim, modifier = Modifier.size(19.dp)) }
                IconButton(onClick = { FileSkills.shareText(ctx, m.s("content")) }, Modifier.size(38.dp)) { Icon(Icons.Outlined.Share, "Share", tint = T.dim, modifier = Modifier.size(18.dp)) }
            }
            if (last && S.busy == null) IconButton(onClick = { S.again(m) }, Modifier.size(38.dp)) { Icon(Icons.Filled.Refresh, "Ask again", tint = T.dim, modifier = Modifier.size(19.dp)) }
            if (m.s("meta").isNotEmpty()) Text(m.s("meta"), color = T.dim, fontSize = 12.sp, modifier = Modifier.padding(start = 6.dp))
        }
        if (!m.optBoolean("wait") && m.s("content").isNotEmpty() && m.s("spd").isNotEmpty()) Row(Modifier.padding(top = 2.dp).clip(RoundedCornerShape(50)).background(T.panel).padding(start = 8.dp, end = 12.dp, top = 5.dp, bottom = 5.dp), verticalAlignment = Alignment.CenterVertically) {   // how fast the AI wrote it (Dec 25 2026)
            Icon(Icons.Filled.Bolt, null, tint = T.sun, modifier = Modifier.size(16.dp)); Spacer(Modifier.width(4.dp)); Text(m.s("spd"), color = T.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable fun DocChip(kind: String, name: String, remove: (() -> Unit)?) {
    Row(Modifier.padding(vertical = 2.dp).clip(RoundedCornerShape(10.dp)).border(1.dp, T.line, RoundedCornerShape(10.dp)).padding(start = 10.dp, end = if (remove != null) 0.dp else 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.Description, null, tint = T.sun, modifier = Modifier.size(18.dp))
        Column(Modifier.padding(start = 8.dp, top = 6.dp, bottom = 6.dp).widthIn(max = 200.dp)) { Text(name, color = T.ink, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis); Text(kind, color = T.dim, fontSize = 11.sp) }
        if (remove != null) IconButton(onClick = remove, Modifier.size(34.dp)) { Icon(Icons.Filled.Close, "Remove $name", tint = T.mut, modifier = Modifier.size(16.dp)) }
    }
}

// ---------------- the message box ----------------
@Composable
fun Composer(tick: Int) {
    val ctx = LocalContext.current
    var plus by remember { mutableStateOf(false) }
    var camUri by rememberSaveable { mutableStateOf<Uri?>(null) }   // kept if Android closes the app while the camera is open (Dec 19 2026)
    val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(8)) { if (it.isNotEmpty()) S.addUris(it) }
    val files = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { if (it.isNotEmpty()) S.addUris(it) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val p = ctx.getSharedPreferences("tai", 0)
        val u = camUri ?: p.getString("camUri", null)?.let { Uri.parse(it) }
        val chat = p.getString("camChat", "") ?: ""
        p.edit().remove("camUri").remove("camChat").apply()
        if (ok && u != null) { if (S.cur == null && chat.isNotEmpty()) S.reopen(chat); S.addUris(listOf(u)) }
    }
    val micPerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) Voice.toggle(ctx, { S.input }, { S.input = it }, { S.say(it) }) else S.say("Allow the microphone to speak to TrivediAI.") }
    val notePerm = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    val busy = S.busy != null
    LaunchedEffect(Unit) { Spell.init(ctx); if (Api.demo && Demo.screen.startsWith("spell")) Demo.typeSpell() }
    val focus = remember { androidx.compose.ui.focus.FocusRequester() }
    val kb = androidx.compose.ui.platform.LocalSoftwareKeyboardController.current
    LaunchedEffect(S.focusInput) { if (S.focusInput > 0) { delay(250); try { focus.requestFocus(); kb?.show() } catch (e: Exception) { } } }   // "Ask for a change" from a page
    fun takePhoto() { val f = File(ctx.cacheDir, "cam").apply { mkdirs() }.let { File(it, "photo-" + System.currentTimeMillis() + ".jpg") }; val u = FileProvider.getUriForFile(ctx, "com.trivedipos.trivediai.files", f); camUri = u; ctx.getSharedPreferences("tai", 0).edit().putString("camUri", u.toString()).putString("camChat", S.cur?.id ?: "").apply(); camera.launch(u) }
    fun send() {
        if (busy) { S.stop(); return }
        if (S.modesOn && Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) notePerm.launch(Manifest.permission.POST_NOTIFICATIONS)
        Voice.stopAll(); Spell.beforeSend { S.send() }
    }
    Column(Modifier.fillMaxWidth().padding(start = 10.dp, end = 10.dp, bottom = 6.dp)) {
        if (S.modesOn) Modes()
        SpellRow()
        Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(24.dp)).background(T.panel).border(1.dp, T.line, RoundedCornerShape(24.dp)).padding(top = 6.dp)) {
            Attachments()
            val tf = Spell.cur()
            BasicTextField(tf, { nv -> val use = Spell.onChange(tf, nv); Spell.value = use; S.input = use.text; S.guess() }, textStyle = TextStyle(color = T.ink, fontSize = 16.sp, lineHeight = 22.sp), cursorBrush = SolidColor(T.sun), maxLines = 8,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, autoCorrect = true, keyboardType = KeyboardType.Text),
                modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(horizontal = 16.dp, vertical = 10.dp).focusRequester(focus),
                decorationBox = { inner -> Box { if (S.input.isEmpty()) Text(placeholder(), color = T.dim, fontSize = 16.sp); inner() } })
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box {
                    IconButton(onClick = { plus = true }) { Icon(iconPlus, "Add a photo or a file", tint = T.ink) }
                    DropdownMenu(plus, { plus = false }) {
                        if (S.eyesOn() || S.mediaOn) DropdownMenuItem(text = { Text("Take a photo", color = T.ink) }, leadingIcon = { Icon(Icons.Outlined.PhotoCamera, null, tint = T.mut) }, onClick = { plus = false; takePhoto() })
                        if (S.eyesOn() || S.mediaOn) DropdownMenuItem(text = { Text("Photos", color = T.ink) }, leadingIcon = { Icon(Icons.Outlined.Image, null, tint = T.mut) }, onClick = { plus = false; photos.launch(PickVisualMediaRequest(if (S.mediaOn && S.mode != "chat") ActivityResultContracts.PickVisualMedia.ImageAndVideo else ActivityResultContracts.PickVisualMedia.ImageOnly)) })
                        DropdownMenuItem(text = { Column { Text("Files", color = T.ink); Text("PDF, Word, Excel, PowerPoint, text", color = T.dim, fontSize = 12.sp) } }, leadingIcon = { Icon(Icons.Outlined.AttachFile, null, tint = T.mut) }, onClick = { plus = false; files.launch(arrayOf("*/*")) })
                        if (S.mediaOn && S.mode == "ad") DropdownMenuItem(text = { Text("My voice recording", color = T.ink) }, leadingIcon = { Icon(Icons.Outlined.Mic, null, tint = T.mut) }, onClick = { plus = false; files.launch(arrayOf("audio/*", "video/*")) })
                    }
                }
                Spacer(Modifier.weight(1f))
                Text(when (Voice.lang) { "gu-IN" -> "ગુ"; "hi-IN" -> "हि"; else -> "EN" }, color = T.mut, fontSize = 13.sp, fontWeight = FontWeight.Medium,
                    modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable { Voice.setLang(ctx, when (Voice.lang) { "en-US" -> "gu-IN"; "gu-IN" -> "hi-IN"; else -> "en-US" }) }.padding(horizontal = 8.dp, vertical = 8.dp))
                IconButton(onClick = {
                    if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) Voice.toggle(ctx, { S.input }, { S.input = it }, { S.say(it) }) else micPerm.launch(Manifest.permission.RECORD_AUDIO)
                }) { Icon(if (Voice.listening) Icons.Filled.MicOff else Icons.Outlined.Mic, if (Voice.listening) "Stop listening" else "Speak instead of typing", tint = if (Voice.listening) T.sun else T.ink) }
                val can = busy || S.input.isNotBlank() || S.pics.isNotEmpty() || S.docs.isNotEmpty()
                Box(Modifier.size(40.dp).clip(CircleShape).background(if (can) T.sun else T.line).clickable(enabled = can) { send() }, contentAlignment = Alignment.Center) {
                    Icon(if (busy) Icons.Filled.Stop else iconSend, if (busy) "Stop" else "Send", tint = if (can) T.night else T.dim, modifier = Modifier.size(22.dp))
                }
            }
        }
        Text(fine(), color = T.dim, fontSize = 11.5.sp, modifier = Modifier.fillMaxWidth().padding(top = 5.dp, start = 8.dp, end = 8.dp))
        SwitchRow("Fix spelling as I type", Spell.autoOn) { Spell.setAuto(it) }
        SwitchRow("Show code in answers", CodeShow.on) { CodeShow.set(ctx, it) }
    }
}

/** One small switch under the message box. */
@Composable private fun SwitchRow(label: String, on: Boolean, set: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).clickable { set(!on) }.padding(start = 8.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = T.mut, fontSize = 12.sp, modifier = Modifier.weight(1f))
        Switch(on, set, modifier = Modifier.scale(0.7f).height(30.dp), colors = SwitchDefaults.colors(checkedTrackColor = T.sun, checkedThumbColor = T.night, uncheckedTrackColor = T.line, uncheckedThumbColor = T.mut, uncheckedBorderColor = T.line))
    }
}

/** The "Did you mean" line above the chat box: alaram -> alarm, up to 3 taps, and Keep. After an automatic fix: Changed "x" to "y" and Undo. */
@Composable private fun SpellRow() {
    val w = Spell.shown; val n = Spell.notice
    if (w == null && n == null) return
    Row(Modifier.fillMaxWidth().padding(bottom = 6.dp).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        if (w != null) {
            Text(w.word, color = T.bad, fontSize = 14.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(start = 6.dp))
            Text("\u2192", color = T.dim, fontSize = 14.sp)
            if (w.suggestions.isEmpty()) Text("no suggestion", color = T.dim, fontSize = 13.sp)
            w.suggestions.forEach { x -> SpellChip(x, T.ink, "Change ${w.word} to $x") { Spell.replace(w, x) } }
            SpellChip("\u00d7 Keep", T.mut, "Keep the spelling ${w.word} and stop asking") { Spell.keepWord(w) }
        } else if (n != null) {
            Text("Changed \u201c${n.orig}\u201d to \u201c${n.fixed}\u201d", color = T.mut, fontSize = 13.sp, modifier = Modifier.padding(start = 6.dp))
            if (Spell.canUndo()) { Text("\u00b7", color = T.dim, fontSize = 14.sp); SpellChip("Undo", T.go, "Undo: put ${n.orig} back") { Spell.undo() } }
        }
    }
}
@Composable private fun SpellChip(label: String, color: Color, desc: String, click: () -> Unit) =
    Text(label, color = color, fontSize = 14.sp, modifier = Modifier.clip(RoundedCornerShape(16.dp)).background(T.panel).border(1.dp, T.line, RoundedCornerShape(16.dp))
        .semantics { contentDescription = desc }.clickable(onClick = click).padding(horizontal = 12.dp, vertical = 6.dp))

private fun placeholder() = if (S.editsNow()) "Say what to change in the " + (if (S.editable()?.s("mode") == "ad") "ad" else "video") + " above" else when (S.mode) { "doc" -> "Say what to make, for example: a cleaning checklist for my hotel"; "image" -> if (S.attach != null) "Say what to change in the picture" else "Describe the picture to make"
    "video" -> if (S.attach != null) "Say what the video should show" else "Describe the video to make"; "ad" -> "Paste your ad script here"; else -> if (Voice.listening) "Listening…" else "Ask TrivediAI anything" }
private fun fine(): String {
    val m = S.st?.optJSONObject("media"); val a = S.st?.optJSONObject("ad")
    return when {
        S.editsNow() -> (if (S.editable()?.s("mode") == "ad") "Your message changes the ad above (shorter, cut a part, words on screen, music, a voice)." else "Your message changes the video above (shorter, words on screen, music, a voice, or what it shows).") + " To ask something else, tap Chat first."
        S.mode == "doc" && S.st?.optJSONObject("doc")?.optBoolean("ready") != true -> "Documents are not ready on the Mac yet. " + (S.st?.optJSONObject("doc")?.s("why") ?: "")
        S.mode == "doc" -> "The AI writes the file on our own Mac. You can attach a Word, Excel, PDF or text file for it to use. Check it before you use it."
        S.mode == "image" && m?.optBoolean("image") != true -> "The picture maker is not ready on the Mac yet. " + (m?.s("why") ?: "")
        S.mode == "video" && m?.optBoolean("video") != true -> "The video maker is not ready on the Mac yet. " + (m?.s("why") ?: "")
        S.mode == "ad" && a?.optBoolean("ready") != true -> "The Ad Maker is not ready on the Mac yet. " + (a?.s("why") ?: "")
        S.mode == "video" -> if (S.secs > 10) "Longer than 10 seconds: made in parts, about ${Math.round(S.secs / 10.0 * 4)} minutes." else "Videos take a few minutes. You can close the app; you get a notification when it is ready."
        S.mode == "image" -> "Pictures take about half a minute. Everything is made on the Mac."
        S.mode == "ad" -> "The AI plans the scenes first; you check them before it is made."
        S.pics.isNotEmpty() -> "Your picture" + (if (S.pics.size > 1) "s are" else " is") + " read by the picture reader on the Mac (it can read handwriting, math problems and documents)."
        S.saveErr.isNotEmpty() -> S.saveErr
        else -> "TrivediAI can be wrong. Check anything important. Your chats are saved in your account."
    }
}

@Composable fun Modes() {
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
        Pill("Chat", S.mode == "chat" && !S.editsNow()) { S.pickMode("chat") }
        if (S.adOn) Pill("Ad", S.mode == "ad") { S.pickMode("ad") }
        if (S.docOn) Pill("Document", S.mode == "doc") { S.pickMode("doc") }
        if (S.mode == "doc") { VBar(); listOf("auto" to "Let the AI pick", "word" to "Word", "excel" to "Excel", "powerpoint" to "PowerPoint", "pdf" to "PDF").forEach { (k, t) -> Pill(t, S.docKind == k) { S.docKind = k; S.bump() } } }
        if (S.mode == "image" || S.mode == "video") { VBar(); listOf("auto" to "Any shape", "wide" to "Wide", "square" to "Square", "tall" to "Tall").forEach { (k, t) -> Pill(t, S.shape == k) { S.shape = k; S.bump() } } }
        if (S.mode == "video") { VBar(); listOf(5, 10, 20, 30, 60).forEach { n -> Pill("$n s", S.secs == n) { S.secs = n; S.bump() } } }
        if (S.mode == "ad") {
            VBar(); listOf("tall" to "Tall", "wide" to "Wide", "square" to "Square").forEach { (k, t) -> Pill(t, S.adShape == k) { S.adShape = k; S.bump() } }
            VBar(); listOf(15, 30, 45, 60).forEach { n -> Pill("$n s", S.adLen == n) { S.adLen = n; S.bump() } }
            VBar(); listOf("woman" to "Woman's voice", "man" to "Man's voice", "upload" to "My recording", "none" to "No voice").forEach { (k, t) -> Pill(t, S.adVoice == k) { S.adVoice = k; S.bump() } }
        }
    }
}
@Composable private fun VBar() = Box(Modifier.width(1.dp).height(22.dp).background(T.line))

@Composable fun Attachments() {
    val any = S.pics.isNotEmpty() || S.docs.isNotEmpty() || S.attach != null || S.more.isNotEmpty()
    if (!any) return
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        S.pics.toList().forEach { p -> Thumb({ DataImage(p.thumb, Modifier.fillMaxSize()) }) { S.pics.remove(p); S.bump() } }
        S.attach?.let { a -> if (a.audio) DocChip("Your recording", a.name) { S.attach = null; S.bump() }
            else if (a.uri != null && !a.video) Thumb({ UriImage(a.uri, Modifier.fillMaxSize()) }) { S.attach = S.more.removeFirstOrNull(); S.bump() }
            else DocChip(if (a.from.isNotEmpty()) "Changing it" else "Video", a.name) { S.attach = S.more.removeFirstOrNull(); S.bump() } }
        S.more.toList().forEach { a -> Thumb({ UriImage(a.uri!!, Modifier.fillMaxSize()) }) { S.more.remove(a); S.bump() } }
        S.docs.toList().forEach { d -> DocChip(if (d.reading) "Reading…" else d.kind + " · " + (Math.round(d.text.length / 100.0) / 10.0) + "k letters", d.name) { S.docs.remove(d); S.bump() } }
    }
}
@Composable private fun Thumb(img: @Composable () -> Unit, remove: () -> Unit) {
    Box(Modifier.size(64.dp)) {
        Box(Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp))) { img() }
        Box(Modifier.align(Alignment.TopEnd).padding(3.dp).size(22.dp).clip(CircleShape).background(Color(0xCC000000)).clickable(onClick = remove), contentAlignment = Alignment.Center) { Icon(Icons.Filled.Close, "Remove", tint = Color.White, modifier = Modifier.size(14.dp)) }
    }
}
