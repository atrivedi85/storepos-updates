package com.trivedipos.trivediai

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.CreateNewFolder
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The new look (Dec 30 2026, owner asked): a calm chat screen, four tabs at the bottom (Chat, Projects, Code, Settings), and one sheet behind
 * the + button for everything that used to sit around the message box. Layout only: every feature is the one that was there before.
 */
object Nav {
    var tab by mutableStateOf("chat")        // chat, projects, settings (Code is its own screen: CodeActivity)
    var plusOpen by mutableStateOf(false)    // a quick start on the home screen can open the + sheet
    /** Every member with TrivediAI may build their own apps (My code). The owner's real projects stay behind S.codeOn. */
    val buildOn get() = S.st?.optJSONObject("build")?.optBoolean("allowed") == true
    fun go(ctx: Context, id: String) { if (id == "code") ctx.startActivity(Intent(ctx, if (buildOn || !S.codeOn) MyCodeActivity::class.java else CodeActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)) else tab = id }
}

/** The four tabs at the bottom. Hidden while the keyboard is open, so the message box keeps its room. */
@OptIn(ExperimentalLayoutApi::class)
@Composable fun BottomTabs(cur: String, pick: (String) -> Unit) {
    if (WindowInsets.isImeVisible) return
    Row(Modifier.fillMaxWidth().padding(start = 18.dp, end = 18.dp, top = 2.dp, bottom = 4.dp), horizontalArrangement = Arrangement.SpaceAround, verticalAlignment = Alignment.CenterVertically) {
        TabBtn("chat", "Chat", Icons.Outlined.ChatBubbleOutline, cur, pick)
        TabBtn("projects", "Projects", Icons.Outlined.Folder, cur, pick)
        if (S.codeOn || Nav.buildOn || Api.demo) TabBtn("code", "Code", Icons.Filled.Code, cur, pick)
        TabBtn("settings", "Settings", Icons.Outlined.Settings, cur, pick)
    }
}
@Composable private fun TabBtn(id: String, label: String, icon: ImageVector, cur: String, pick: (String) -> Unit) {
    val on = id == cur
    Box(Modifier.width(76.dp).height(44.dp).clip(RoundedCornerShape(22.dp)).background(if (on) T.panel else Color.Transparent).semantics { contentDescription = label }.clickable { pick(id) }, contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = if (on) T.sun else T.mut, modifier = Modifier.size(24.dp))
    }
}

/** A quick start on the home screen. */
@Composable fun IdeaChip(label: String, icon: ImageVector, click: () -> Unit) =
    Row(Modifier.clip(RoundedCornerShape(50)).border(1.dp, T.line, RoundedCornerShape(50)).clickable(onClick = click).padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = T.sun, modifier = Modifier.size(17.dp)); Spacer(Modifier.width(7.dp)); Text(label, color = T.ink, fontSize = 14.sp)
    }

@Composable private fun SheetRow(icon: ImageVector, title: String, sub: String = "", color: Color = T.ink, on: Boolean = false, end: @Composable () -> Unit = {}, click: () -> Unit) {
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(onClick = click).padding(horizontal = 8.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, tint = if (on) T.sun else if (color == T.ink) T.mut else color, modifier = Modifier.size(22.dp)); Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(title, color = color, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (sub.isNotEmpty()) Text(sub, color = T.dim, fontSize = 12.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (on) Icon(Icons.Filled.Check, null, tint = T.sun, modifier = Modifier.size(20.dp))
        end()
    }
}
@Composable private fun SheetSwitch(icon: ImageVector, title: String, on: Boolean, set: (Boolean) -> Unit) =
    SheetRow(icon, title, end = { Switch(on, set, modifier = Modifier.scale(0.8f).height(28.dp), colors = SwitchDefaults.colors(checkedTrackColor = T.sun, checkedThumbColor = T.night, uncheckedTrackColor = T.line, uncheckedThumbColor = T.mut, uncheckedBorderColor = T.line)) }) { set(!on) }

private fun langName() = when (Voice.lang) { "gu-IN" -> "Gujarati"; "hi-IN" -> "Hindi"; else -> "English" }
private fun nextLang() = when (Voice.lang) { "en-US" -> "gu-IN"; "gu-IN" -> "hi-IN"; else -> "en-US" }
private fun macWord(): String { val d = Gauge.info ?: return ""; return LoadLogic.WORD[d.state] ?: "" }

@Composable private fun Tile(label: String, icon: ImageVector, modifier: Modifier, click: () -> Unit) =
    Column(modifier.clip(RoundedCornerShape(16.dp)).background(T.user).clickable(onClick = click).padding(vertical = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(icon, null, tint = T.ink, modifier = Modifier.size(26.dp)); Spacer(Modifier.height(8.dp)); Text(label, color = T.ink, fontSize = 14.sp)
    }

/** Behind the + button: add a photo or a file, make an ad or a document, the two switches, the voice language and the model. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun PlusSheet(camera: () -> Unit, photos: () -> Unit, files: () -> Unit, recording: () -> Unit, gauge: () -> Unit, close: () -> Unit) {
    val ctx = LocalContext.current
    var models by remember { mutableStateOf(false) }
    val eyes = S.eyesOn() || S.mediaOn
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 14.dp).padding(bottom = 14.dp)) {
            Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (eyes) Tile("Camera", Icons.Outlined.PhotoCamera, Modifier.weight(1f)) { close(); camera() }
                if (eyes) Tile("Photos", Icons.Outlined.Image, Modifier.weight(1f)) { close(); photos() }
                Tile("Files", Icons.Outlined.AttachFile, Modifier.weight(1f)) { close(); files() }
            }
            if (S.adOn) SheetRow(Icons.Outlined.Movie, "Make an ad", "The AI plans the scenes; you check them first", on = S.mode == "ad") { S.pickMode("ad"); close() }
            if (S.docOn) SheetRow(Icons.Outlined.Description, "Make a document", "Word, Excel, PowerPoint or PDF", on = S.mode == "doc") { S.pickMode("doc"); close() }
            if (S.mode != "chat") SheetRow(Icons.Outlined.ChatBubbleOutline, "Back to chat") { S.pickMode("chat"); close() }
            if (S.mediaOn && S.mode == "ad") SheetRow(Icons.Outlined.Mic, "My voice recording", "Use your own voice in the ad") { close(); recording() }
            SheetSwitch(Icons.Outlined.Spellcheck, "Fix spelling as I type", Spell.autoOn) { Spell.setAuto(it) }
            SheetSwitch(Icons.Filled.Code, "Show code in answers", CodeShow.on) { CodeShow.set(ctx, it) }
            SheetRow(Icons.Outlined.Language, "Voice language", langName()) { Voice.setLang(ctx, nextLang()) }
            SheetRow(Icons.Outlined.AutoAwesome, "Model", S.model.removeSuffix(":latest").ifEmpty { "No model" } + (macWord().let { if (it.isEmpty()) "" else " \u00b7 Mac: $it" }),
                end = { Icon(if (models) Icons.Filled.ExpandMore else Icons.Filled.ChevronRight, null, tint = T.mut, modifier = Modifier.size(20.dp)) }) { models = !models }
            if (models) {
                S.models().forEach { m -> val n = m.s("name")
                    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { S.chooseModel(n); models = false }.padding(start = 44.dp, end = 8.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(n.removeSuffix(":latest"), color = T.ink, fontSize = 15.sp, modifier = Modifier.weight(1f)); if (n == S.model) Icon(Icons.Filled.Check, null, tint = T.sun, modifier = Modifier.size(18.dp))
                    }
                }
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { close(); gauge() }.padding(start = 44.dp, end = 8.dp, top = 10.dp, bottom = 10.dp)) { Text("How busy is the Mac?", color = T.go, fontSize = 15.sp) }
            }
        }
    }
}

/** The Projects tab: every project with its chats. */
@Composable fun ProjectsTab(tick: Int, editProj: (Proj) -> Unit) {
    val shut = remember { mutableStateMapOf<String, Boolean>() }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(start = 22.dp, end = 10.dp, top = 14.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Projects", color = T.ink, fontSize = 28.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
            IconButton(onClick = { editProj(Proj("", "", "")) }) { Icon(Icons.Filled.CreateNewFolder, "New project", tint = T.ink) }
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 12.dp)) {
            if (S.projects.isEmpty()) Text("A project keeps chats together, with notes the AI follows in every one of them. Tap the folder at the top to make one.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(10.dp))
            for (p in S.projects) {
                val rows = S.chats.filter { it.proj == p.id }
                val closed = shut[p.id] ?: false
                Column(Modifier.fillMaxWidth().padding(vertical = 5.dp).clip(RoundedCornerShape(16.dp)).background(T.side)) {
                    Row(Modifier.fillMaxWidth().clickable { shut[p.id] = !closed }.padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Outlined.Folder, null, tint = T.sun, modifier = Modifier.size(21.dp))
                        Column(Modifier.weight(1f).padding(start = 12.dp, top = 12.dp, bottom = 12.dp)) {
                            Text(p.name, color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(if (rows.isEmpty()) "No chats yet" else if (rows.size == 1) "1 chat" else "${rows.size} chats", color = T.dim, fontSize = 12.5.sp)
                        }
                        IconButton(onClick = { editProj(p) }, modifier = Modifier.size(40.dp)) { Icon(Icons.Outlined.Edit, "Edit ${p.name}", tint = T.mut, modifier = Modifier.size(18.dp)) }
                        IconButton(onClick = { S.newChat(p.id); Nav.tab = "chat" }, modifier = Modifier.size(40.dp)) { Icon(Icons.Filled.Add, "New chat in ${p.name}", tint = T.mut, modifier = Modifier.size(20.dp)) }
                    }
                    if (!closed) rows.forEach { c ->
                        Text(S.title(c), color = T.mut, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth().clickable { S.openChat(c); Nav.tab = "chat" }.padding(start = 47.dp, end = 14.dp, top = 10.dp, bottom = 10.dp))
                    }
                    if (!closed && rows.isNotEmpty()) Spacer(Modifier.height(6.dp))
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

/** The Settings tab: the account, the Mac, Scheduled, Memory, Your apps, the brand kit, the switches and Sign out. */
@Composable fun SettingsTab(tick: Int, panel: (String) -> Unit, kit: () -> Unit) {
    val ctx = LocalContext.current
    LaunchedEffect(Unit) { Apps.load() }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp)) {
        Text("Settings", color = T.ink, fontSize = 28.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 10.dp, top = 22.dp, bottom = 12.dp))
        Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(T.side).padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(42.dp).clip(CircleShape).background(T.sun), contentAlignment = Alignment.Center) { Text((S.st?.s("name") ?: "?").take(1).uppercase(), color = T.night, fontSize = 18.sp, fontWeight = FontWeight.Bold) }
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                Text(S.st?.s("name") ?: "", color = T.ink, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(7.dp).clip(CircleShape).background(if (S.online) T.ok else T.bad)); Text(if (S.online) "  Mac connected" else "  Mac not connected", color = T.dim, fontSize = 13.sp) }
            }
        }
        Spacer(Modifier.height(10.dp))
        SheetRow(Icons.Outlined.Speed, "How busy is the Mac", macWord()) { panel("gauge") }
        SheetRow(Icons.Outlined.Schedule, "Scheduled", SchedLogic.active(Sched.tasks).let { if (it > 0) "$it running" else "" }, end = { if (Sched.unread.isNotEmpty()) Box(Modifier.size(8.dp).clip(CircleShape).background(T.sun)) }) { panel("sched") }
        SheetRow(Icons.Outlined.Widgets, "My apps", "Apps and games the AI built for you") { panel("myapps") }
        SheetRow(Icons.Outlined.Psychology, "Memory", "What TrivediAI remembers about you") { panel("mem") }
        if (Apps.list.isNotEmpty()) SheetRow(Icons.Outlined.Apps, "Your apps", "Which of your apps the AI may look in") { panel("apps") }
        if (S.mediaOn) SheetRow(Icons.Outlined.Palette, "Brand kit", "Your logo, colors and ending card for ads") { kit() }
        HorizontalDivider(color = T.line, modifier = Modifier.padding(vertical = 6.dp))
        SheetSwitch(Icons.Outlined.Spellcheck, "Fix spelling as I type", Spell.autoOn) { Spell.setAuto(it) }
        SheetSwitch(Icons.Filled.Code, "Show code in answers", CodeShow.on) { CodeShow.set(ctx, it) }
        SheetRow(Icons.Outlined.Language, "Voice language", langName()) { Voice.setLang(ctx, nextLang()) }
        HorizontalDivider(color = T.line, modifier = Modifier.padding(vertical = 6.dp))
        SheetRow(Icons.Filled.Refresh, "Refresh") { S.refresh(); S.toast("Refreshed") }
        SheetRow(Icons.AutoMirrored.Filled.Logout, "Sign out", color = T.bad) { Api.signOut(); S.st = null; S.chats.clear(); S.projects.clear(); S.cur = null; Nav.tab = "chat"; S.needSignIn = true }
        Text("TrivediAI " + BuildConfig.VERSION_NAME + "\nTrivediAI can be wrong. Check anything important. Your chats are saved in your account.", color = T.dim, fontSize = 12.sp, lineHeight = 17.sp, modifier = Modifier.padding(10.dp))
        Spacer(Modifier.height(10.dp))
    }
}
