package com.trivedipos.trivediai

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddToHomeScreen
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * My apps (Dec 30 2026, owner asked): an app or a game the AI built as a page can be saved, opened again without the chat, and put on the
 * home screen with its own icon. Kept on this device only (files/myapps). Each app gets its own address, so what it saves (a score, a list)
 * stays its own. Saving again under the same name puts the new version in the same place: its icon and its saved things stay.
 */
object MyApps {
    class App(val id: String, val name: String, val html: String, val at: Long)
    val list = mutableStateListOf<App>()
    var showing by mutableStateOf<App?>(null)   // the app open full screen, or null
    private var loaded = false
    private fun dir(ctx: Context) = File(ctx.filesDir, "myapps").apply { mkdirs() }
    fun base(a: App) = "https://" + a.id + ".page.trivedi.invalid/"

    fun load(ctx: Context) {
        if (loaded || Api.demo) return
        loaded = true
        try {
            val a = JSONArray(File(dir(ctx), "index.json").readText()); list.clear()
            for (i in 0 until a.length()) { val o = a.getJSONObject(i); val f = File(dir(ctx), o.getString("id") + ".html"); if (f.exists()) list.add(App(o.getString("id"), o.optString("name"), f.readText(), o.optLong("at"))) }
        } catch (e: Exception) { /* nothing saved yet */ }
    }
    private fun index(ctx: Context) {
        val a = JSONArray(); list.forEach { a.put(JSONObject().put("id", it.id).put("name", it.name).put("at", it.at)) }
        try { File(dir(ctx), "index.json").writeText(a.toString()) } catch (e: Exception) { }
    }
    /** The page's own title, to suggest a name. */
    fun title(html: String): String = Regex("<title[^>]*>([^<]{1,60})</title>", RegexOption.IGNORE_CASE).find(html)?.groupValues?.get(1)?.trim().orEmpty()

    fun save(ctx: Context, name: String, html: String): App {
        load(ctx)
        val old = list.firstOrNull { it.name.equals(name, ignoreCase = true) }
        val app = App(old?.id ?: ("a" + java.lang.Long.toString(System.currentTimeMillis(), 36)), name, html, System.currentTimeMillis())
        if (old != null) list.remove(old)
        list.add(0, app)
        try { File(dir(ctx), app.id + ".html").writeText(html) } catch (e: Exception) { }
        index(ctx); return app
    }
    fun delete(ctx: Context, app: App) {
        list.remove(app); File(dir(ctx), app.id + ".html").delete(); index(ctx)
        try { ShortcutManagerCompat.disableShortcuts(ctx, listOf(app.id), "This app was deleted in TrivediAI.") } catch (e: Exception) { }
    }
    fun open(ctx: Context, id: String) { load(ctx); val a = list.firstOrNull { it.id == id }; if (a != null) showing = a else S.toast("That app was deleted.") }

    /** Ask the home screen to add an icon for this app. The person confirms it there. */
    fun pin(ctx: Context, app: App) {
        try {
            if (!ShortcutManagerCompat.isRequestPinShortcutSupported(ctx)) { S.say("This home screen does not let apps add icons. Open it from My apps instead."); return }
            val i = Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_VIEW).putExtra("myapp", app.id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            val s = ShortcutInfoCompat.Builder(ctx, app.id).setShortLabel(app.name.take(24)).setLongLabel(app.name.take(40)).setIcon(IconCompat.createWithBitmap(letter(app.name))).setIntent(i).build()
            ShortcutManagerCompat.requestPinShortcut(ctx, s, null)
        } catch (e: Exception) { S.say("The icon could not be added: " + (e.message ?: "")) }
    }
    private fun letter(name: String): Bitmap {
        val b = Bitmap.createBitmap(192, 192, Bitmap.Config.ARGB_8888); val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFF111A44.toInt(); c.drawCircle(96f, 96f, 96f, p)
        p.color = 0xFFF5B921.toInt(); p.textSize = 104f; p.textAlign = Paint.Align.CENTER; p.isFakeBoldText = true
        c.drawText(name.trim().take(1).uppercase().ifEmpty { "A" }, 96f, 96f - (p.descent() + p.ascent()) / 2, p)
        return b
    }
}

/** The list: tap to open, the phone button to add a home screen icon, the bin to delete. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun MyAppsSheet(close: () -> Unit) {
    val ctx = LocalContext.current
    var del by remember { mutableStateOf<MyApps.App?>(null) }
    LaunchedEffect(Unit) { MyApps.load(ctx) }
    ModalBottomSheet(close, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = T.panel, contentColor = T.ink) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).navigationBarsPadding().padding(horizontal = 16.dp).padding(bottom = 18.dp)) {
            Text("My apps", color = T.ink, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
            Text("Apps and games TrivediAI built for you, kept on this device.", color = T.dim, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp, bottom = 10.dp))
            if (MyApps.list.isEmpty()) Text("Nothing here yet. Ask TrivediAI to build an app or a game, open it, then tap Save.", color = T.mut, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(vertical = 10.dp))
            MyApps.list.toList().forEach { a ->
                Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable { close(); MyApps.showing = a }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(T.night), contentAlignment = Alignment.Center) { Text(a.name.trim().take(1).uppercase().ifEmpty { "A" }, color = T.sun, fontSize = 20.sp, fontWeight = FontWeight.Bold) }
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        Text(a.name, color = T.ink, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("Tap to open", color = T.dim, fontSize = 12.5.sp)
                    }
                    IconButton(onClick = { MyApps.pin(ctx, a) }) { Icon(Icons.Outlined.AddToHomeScreen, "Add ${a.name} to the home screen", tint = T.sun) }
                    IconButton(onClick = { del = a }) { Icon(Icons.Outlined.Delete, "Delete ${a.name}", tint = T.dim) }
                }
            }
        }
    }
    del?.let { a ->
        AlertDialog(onDismissRequest = { del = null }, containerColor = T.panel, title = { Text("Delete this app?", color = T.ink) },
            text = { Text("\"" + a.name + "\" and what it saved are removed from this device. The chat it came from stays.", color = T.mut) },
            confirmButton = { TextButton(onClick = { MyApps.delete(ctx, a); del = null }) { Text("Delete", color = T.bad) } }, dismissButton = { TextButton(onClick = { del = null }) { Text("Cancel") } })
    }
}

/** "Save" on a page the AI built: give it a name. */
@Composable fun SaveAppDialog(pg: S.Page, done: () -> Unit) {
    val ctx = LocalContext.current
    var name by remember { mutableStateOf(MyApps.title(pg.html).ifEmpty { "My app" }) }
    var home by remember { mutableStateOf(true) }
    AlertDialog(onDismissRequest = done, containerColor = T.panel, title = { Text("Save to My apps", color = T.ink) }, text = {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedTextField(name, { name = it.take(40) }, label = { Text("Name") }, singleLine = true)
            Row(Modifier.clip(RoundedCornerShape(8.dp)).clickable { home = !home }, verticalAlignment = Alignment.CenterVertically) { Checkbox(home, { home = it }); Text("Also add an icon to the home screen", color = T.ink, fontSize = 15.sp) }
            Text("It opens from My apps without the chat. Saving again under the same name replaces it with the new version.", color = T.dim, fontSize = 12.5.sp, lineHeight = 17.sp)
        }
    }, confirmButton = { TextButton(onClick = { if (name.isNotBlank()) { val a = MyApps.save(ctx, name.trim(), pg.html); S.toast("Saved to My apps"); if (home) MyApps.pin(ctx, a); done() } }) { Text("Save") } },
        dismissButton = { TextButton(onClick = done) { Text("Cancel") } })
}
