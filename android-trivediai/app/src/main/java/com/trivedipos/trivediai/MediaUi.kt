package com.trivedipos.trivediai

import android.app.Activity
import android.net.Uri
import android.webkit.WebView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.TableChart
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

// ---------------- pictures, videos and ads made on the Mac ----------------
@Composable
fun MediaBubble(m: JSONObject, tick: Int) {
    val ctx = LocalContext.current
    val mode = m.s("mode"); val st = m.s("state")
    // the clock on a job that is being made
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    if (st == "working") LaunchedEffect(m.s("job")) { while (true) { delay(1000); now = System.currentTimeMillis() } }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (mode == "code") { Text("A code change from TrivediAI Code. Open TrivediAI Code from the menu to see it.", color = T.mut, fontSize = 14.sp); return@Column }
        if (m.s("rewrote").isNotEmpty()) Text("Changed your earlier request as you asked.", color = T.mut, fontSize = 13.sp)
        if (st == "rewriting") { Dots("Changing your earlier request…"); return@Column }
        if (mode == "doc") { DocBubble(m, now); return@Column }
        if (mode == "ad" && st == "review" && m.has("plan")) { AdPlan(m); return@Column }
        when {
            st == "done" -> {
                val tall = (m.optJSONObject("ask")?.s("shape") ?: "") == "tall"
                if (mode == "video" || mode == "ad") VideoBox(Api.fileUrl(m.s("job")), tall) else NetImage(Api.fileUrl(m.s("job")), Modifier.fillMaxWidth().heightIn(max = 460.dp).clip(RoundedCornerShape(12.dp)), desc = m.s("prompt"))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Btn("Download") { FileSkills.download(ctx, Api.fileUrl(m.s("job"), dl = true), "TrivediAI-" + m.s("job") + if (mode == "image") ".png" else ".mp4"); S.toast("Downloading to Downloads › TrivediAI") }
                    if (mode != "ad") Btn("Change this") { S.changeThis(m) }
                }
                val took = m.optLong("took")
                if (took > 0) Text((when (mode) { "video" -> if (m.optBoolean("edit")) "Changed video" else "Video"; "ad" -> "Ad" + (if (m.optDouble("seconds", 0.0) > 0) " · " + Math.round(m.optDouble("seconds")) + " s long" else ""); else -> "Picture" }) + " · made on the Mac in " + mmss(took), color = T.dim, fontSize = 12.sp)
            }
            st == "failed" || st == "cancelled" || m.s("error").isNotEmpty() -> {
                Text(if (st == "cancelled") "Cancelled." else m.s("error").ifEmpty { "It stopped with a problem." }, color = T.bad, fontSize = 14.sp)
                if (m.has("ask")) Btn("Try again") { S.tryAgain(m) }
            }
            else -> {
                val what = when (mode) { "video" -> "video"; "ad" -> "ad"; else -> "picture" }
                val planning = mode == "ad" && m.s("phase") != "make"
                val t = when {
                    st == "uploading" -> "Sending your files to the Mac… " + m.optInt("pct") + "%"
                    st == "waiting" -> if (m.optInt("ahead") > 0) "Waiting for ${m.optInt("ahead")} job" + (if (m.optInt("ahead") > 1) "s" else "") + " ahead of it" else "Starting…"
                    planning -> "Planning the scenes…"
                    m.s("note").isNotEmpty() -> m.s("note") + "…"
                    else -> "Making your $what…"
                }
                Dots(t)
                val el = if (m.optLong("started") > 0) now - m.optLong("started") else 0
                val eta = m.optLong("eta") * 1000
                if (st == "working" && !planning) {
                    val pct = if (m.optInt("progress") > 0) m.optInt("progress") else if (eta > 0) minOf(95, (el * 100 / eta).toInt()) else 1
                    Bar(pct)
                }
                if (st == "working" && el > 0) Text(mmss(el) + if (eta > 0) " · usually about " + mmss(eta) else "", color = T.dim, fontSize = 12.sp)
                Text(if (planning) "The AI is splitting your script into scenes. You check them before anything is made." else if (mode == "image") "This takes about half a minute." else "You can close the app. It keeps being made on the Mac, and you get a notification when it is ready.", color = T.mut, fontSize = 13.sp)
                if (m.s("job").isNotEmpty() && (st == "waiting" || st == "working")) Btn("Cancel") { S.cancel(m) }
            }
        }
    }
}

/** Document mode: a Word, Excel, PowerPoint or PDF file made on the Mac: progress, a preview, and Open / Share / Save. */
@Composable
fun DocBubble(m: JSONObject, now: Long) {
    val ctx = LocalContext.current
    val st = m.s("state"); val job = m.s("job")
    val ext = m.s("kind").ifEmpty { "pdf" }
    val what = mapOf("docx" to "Word document", "xlsx" to "Excel spreadsheet", "pptx" to "PowerPoint slides", "pdf" to "PDF")[ext] ?: "Document"
    when {
        st == "done" -> {
            Text(m.s("title").ifEmpty { what } + " · " + what, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            if (m.optBoolean("hasPic")) NetImage(Api.fileUrl(job, "preview"), Modifier.fillMaxWidth().heightIn(max = 420.dp).clip(RoundedCornerShape(10.dp)).clickable { S.docFile(ctx, m, pdf = m.optBoolean("hasPdf") && ext != "pdf", share = false) }, desc = "First page of " + m.s("title"))
            if (m.optBoolean("hasSheet")) {
                var html by remember(job) { mutableStateOf("") }
                LaunchedEffect(job) { try { html = String(Api.fetch(Api.fileUrl(job, "previewHtml"))) } catch (e: Exception) { } }
                if (html.isNotEmpty()) AndroidView({ c -> WebView(c).apply { settings.javaScriptEnabled = false; setBackgroundColor(android.graphics.Color.WHITE); loadDataWithBaseURL(null, html, "text/html", "utf-8", null) } }, Modifier.fillMaxWidth().height(260.dp).clip(RoundedCornerShape(8.dp)))
            }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Open", sun = true) { S.docFile(ctx, m, pdf = false, share = false) }
                Btn("Share") { S.docFile(ctx, m, pdf = false, share = true) }
                Btn("Save ." + ext) { S.docSave(ctx, m, false) }
            }
            if (m.optBoolean("hasPdf") && ext != "pdf") Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Open PDF") { S.docFile(ctx, m, pdf = true, share = false) }
                Btn("Share PDF") { S.docFile(ctx, m, pdf = true, share = true) }
                Btn("Save PDF") { S.docSave(ctx, m, true) }
            }
            val took = m.optLong("took")
            Text(what + (if (took > 0) " · made on the Mac in " + mmss(took) else "") + " · check it before you use it", color = T.dim, fontSize = 12.sp)
        }
        st == "failed" || st == "cancelled" || m.s("error").isNotEmpty() -> {
            Text(if (st == "cancelled") "Cancelled." else m.s("error").ifEmpty { "It stopped with a problem." }, color = T.bad, fontSize = 14.sp)
            if (m.has("ask")) Btn("Try again") { S.tryAgain(m) }
        }
        else -> {
            Dots(if (st == "waiting") (if (m.optInt("ahead") > 0) "Waiting for ${m.optInt("ahead")} job" + (if (m.optInt("ahead") > 1) "s" else "") + " ahead of it" else "Starting…") else (m.s("note").ifEmpty { "Working" }) + "…")
            val el = if (m.optLong("started") > 0) now - m.optLong("started") else 0
            if (st == "working") Bar(maxOf(4, m.optInt("progress")))
            if (st == "working" && el > 0) Text(mmss(el), color = T.dim, fontSize = 12.sp)
            Text("This usually takes a minute or two. You can close the app; you get a notification when the file is ready.", color = T.mut, fontSize = 13.sp)
            if (job.isNotEmpty() && (st == "waiting" || st == "working")) Btn("Cancel") { S.cancel(m) }
        }
    }
}

/** The ad's plan: each scene can be changed before it is made (what we see, what is said, words on screen, which photo). */
@Composable
fun AdPlan(m: JSONObject) {
    val plan = m.optJSONArray("plan") ?: JSONArray()
    val voice = m.optJSONObject("ask")?.s("voice") ?: "woman"
    val mine = m.strs("picNames"); val site = S.kit?.optJSONObject("site")?.list("photos")?.filter { it.optBoolean("use", true) } ?: emptyList()
    var ver by remember { mutableIntStateOf(0) }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val n = plan.length()
        Text("Here is the plan: $n scene" + (if (n > 1) "s" else "") + ". Change anything you like, then tap Make the ad. It takes about ${maxOf(2, Math.round(n * 3.5))} minutes on the Mac.", color = T.ink, fontSize = 15.sp, lineHeight = 21.sp)
        key(ver) {
            for (i in 0 until n) {
                val sc = plan.getJSONObject(i)
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).border(1.dp, T.line, RoundedCornerShape(12.dp)).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("Scene ${i + 1}", color = T.sun, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        if (n > 1) TextBtn("Remove", T.bad) { val a = JSONArray(); for (k in 0 until plan.length()) if (k != i) a.put(plan.get(k)); m.put("plan", a); ver++; S.save(); S.bump() }
                    }
                    Field("What we see", sc.s("show")) { sc.put("show", it); S.save() }
                    if (voice != "none") Field("What is said", sc.s("say")) { sc.put("say", it); S.save() }
                    Field("Words on screen", sc.s("caption"), single = true) { sc.put("caption", it); S.save() }
                    if (mine.isNotEmpty() || site.isNotEmpty()) PhotoPick(sc, mine, site)
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { Btn("Make the ad", sun = true) { S.makeAd(m) }; Btn("Cancel") { S.cancel(m) } }
    }
}
@Composable private fun Field(label: String, v0: String, single: Boolean = false, put: (String) -> Unit) {
    var v by remember { mutableStateOf(v0) }
    OutlinedTextField(v, { v = it; put(it) }, label = { Text(label) }, singleLine = single, minLines = if (single) 1 else 2, modifier = Modifier.fillMaxWidth(), textStyle = TextStyle(fontSize = 15.sp))
}
private val LINKN = mapOf("website" to "Website", "maps" to "Google Maps", "facebook" to "Facebook", "instagram" to "Instagram")
private val PHN = mapOf("website" to "Website photo", "maps" to "Google Maps photo", "facebook" to "Facebook picture", "instagram" to "Instagram picture")
@Composable private fun PhotoPick(sc: JSONObject, mine: List<String>, site: List<JSONObject>) {
    var open by remember { mutableStateOf(false) }; var cur by remember { mutableStateOf(sc.s("photo")) }
    val label = when { cur.isEmpty() -> "The AI makes it"; cur.startsWith("u") -> "My picture " + cur.drop(1) + ": " + mine.getOrElse((cur.drop(1).toIntOrNull() ?: 1) - 1) { "" }.take(30); else -> (PHN[site.firstOrNull { it.s("id") == cur }?.s("src")] ?: "Website photo") + " " + cur.drop(1) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Picture: ", color = T.mut, fontSize = 14.sp)
        Box { Text(label, color = T.go, fontSize = 14.sp, textDecoration = TextDecoration.Underline, modifier = Modifier.clickable { open = true }.padding(vertical = 8.dp))
            DropdownMenu(open, { open = false }) {
                DropdownMenuItem(text = { Text("The AI makes it") }, onClick = { cur = ""; sc.put("photo", ""); open = false; S.save() })
                mine.forEachIndexed { k, nm -> DropdownMenuItem(text = { Text("My picture ${k + 1}: " + nm.take(36)) }, onClick = { cur = "u${k + 1}"; sc.put("photo", cur); open = false; S.save() }) }
                site.forEach { p -> DropdownMenuItem(text = { Text((PHN[p.s("src")] ?: "Website photo") + " " + p.s("id").drop(1)) }, leadingIcon = { NetImage(Api.brandUrl("photo:" + p.s("id")), Modifier.size(40.dp), crop = true) }, onClick = { cur = p.s("id"); sc.put("photo", cur); open = false; S.save() }) }
            }
        }
        if (cur.isNotEmpty() && cur[0] in "pgfi") NetImage(Api.brandUrl("photo:$cur"), Modifier.padding(start = 8.dp).size(44.dp).clip(RoundedCornerShape(6.dp)), crop = true)
    }
}

// ---------------- file cards: documents (PDF / Word), spreadsheets (Excel), changed PDFs ----------------
private val fileOut = HashMap<String, String>()
@Composable
fun FileCard(f: Blk.File) {
    val ctx = LocalContext.current
    val act = ctx as? Activity
    val scope = rememberCoroutineScope()
    var out by remember(f.body) { mutableStateOf(fileOut[f.body] ?: "") }
    var working by remember { mutableStateOf(false) }
    val pickPdf = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u: Uri? ->
        if (u != null) { val n = Readers.name(ctx, u); try { S.PDFS[n] = Readers.bytes(ctx, u); out = "Got $n. Tap Make the new PDF again." } catch (e: Exception) { out = "Could not open $n." } }
    }
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).border(1.dp, T.line, RoundedCornerShape(14.dp)).background(T.side).padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            androidx.compose.material3.Icon(when (f.kind) { "sheet" -> Icons.Outlined.TableChart; "pdfedit" -> Icons.Outlined.PictureAsPdf; "webpage" -> Icons.Outlined.Language; else -> Icons.Outlined.Description }, null, tint = T.sun)
            Text("  " + (if (f.kind == "pdfedit") "Change words in " + f.name.ifEmpty { "your PDF" } else f.name.ifEmpty { if (f.kind == "sheet") "Spreadsheet" else if (f.kind == "webpage") "website.html" else "Document" }), color = T.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, modifier = Modifier.weight(1f))
            Text(when (f.kind) { "sheet" -> "Excel"; "pdfedit" -> "PDF"; "webpage" -> "Web page"; else -> "PDF · Word" }, color = T.dim, fontSize = 12.sp)
        }
        when (f.kind) {
            "webpage" -> {
                CodeCard(CodeFold.info("webpage", f.body), f.body, FileSkills.htmlName(f.name), openLabel = "Open page")
            }
            "document" -> {
                val html = FileSkills.cleanHtml(f.body)
                AndroidView({ c -> WebView(c).apply { settings.javaScriptEnabled = false; setBackgroundColor(android.graphics.Color.WHITE); loadDataWithBaseURL(null, html, "text/html", "utf-8", null) } },
                    Modifier.fillMaxWidth().height(380.dp).clip(RoundedCornerShape(8.dp)), update = { })
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Btn("Print / Save as PDF", sun = true) { if (act != null) FileSkills.print(act, f.body, f.name) }
                    Btn("Save Word") { out = FileSkills.saveDownload(ctx, FileSkills.fname(f.name, ".doc"), "application/msword", FileSkills.word(f.body)) }
                    Btn("Share Word") { FileSkills.share(ctx, FileSkills.fname(f.name, ".doc"), "application/msword", FileSkills.word(f.body)) }
                }
                CodeToggle(f.body)
            }
            "sheet" -> {
                val rows = remember(f.body) { FileSkills.csv(f.body) }
                TableBox(rows.take(40))
                if (rows.size > 40) Text("Showing the first 40 of ${rows.size} rows.", color = T.dim, fontSize = 12.sp)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val x = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    Btn("Save Excel", sun = true) { out = FileSkills.saveDownload(ctx, FileSkills.fname(f.name, ".xlsx"), x, FileSkills.xlsx(rows, FileSkills.fname(f.name, ""))) }
                    Btn("Share Excel") { FileSkills.share(ctx, FileSkills.fname(f.name, ".xlsx"), x, FileSkills.xlsx(rows, FileSkills.fname(f.name, ""))) }
                    Btn("Save CSV") { out = FileSkills.saveDownload(ctx, FileSkills.fname(f.name, ".csv"), "text/csv", ("\uFEFF" + f.body).toByteArray()) }
                }
                CodeToggle(f.body)
            }
            else -> {
                val list = remember(f.body) { try { val a = JSONArray(f.body); (0 until a.length()).map { a.getJSONObject(it) }.map { FileSkills.Edit(it.s("find"), it.s("replace")) } } catch (e: Exception) { emptyList() } }
                if (list.isEmpty()) Text("The AI did not list the changes clearly. Ask again.", color = T.bad, fontSize = 14.sp)
                list.forEach { e -> Text(androidx.compose.ui.text.buildAnnotatedString {
                    pushStyle(androidx.compose.ui.text.SpanStyle(textDecoration = TextDecoration.LineThrough, color = T.mut)); append(e.find); pop(); append("  →  ")
                    pushStyle(androidx.compose.ui.text.SpanStyle(fontWeight = FontWeight.SemiBold)); append(e.replace); pop() }, color = T.ink, fontSize = 14.sp) }
                if (list.isNotEmpty()) Btn(if (working) "Making…" else "Make the new PDF", sun = true, enabled = !working) {
                    val bytes = S.PDFS[f.name] ?: S.PDFS.values.singleOrNull()
                    if (bytes == null) { out = "Pick the PDF to change."; pickPdf.launch(arrayOf("application/pdf")); return@Btn }
                    working = true
                    scope.launch {
                        try {
                            val r = withContext(Dispatchers.IO) { FileSkills.pdfReplace(ctx, bytes, list) }
                            val name = FileSkills.fname(f.name, "") + " - new.pdf"
                            out = FileSkills.saveDownload(ctx, name, "application/pdf", r.bytes) + "\n" + r.notes.joinToString(" ")
                            FileSkills.share(ctx, name, "application/pdf", r.bytes)
                        } catch (e: Throwable) { out = "Could not change the PDF: " + (e.message ?: e.toString()) }
                        working = false
                    }
                }
            }
        }
        if (out.isNotEmpty()) { fileOut[f.body] = out; Text(out, color = T.mut, fontSize = 13.sp) }
    }
}

// ---------------- brand kit: logo, ending card, music, website (used in every ad) ----------------
@Composable
fun BrandKit(close: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var info by remember { mutableStateOf(S.kit) }
    var busyK by remember { mutableStateOf("") }
    var site by remember { mutableStateOf(info?.optJSONObject("site")?.let { it.s("typed").ifEmpty { it.s("url") } } ?: "") }
    var err by remember { mutableStateOf("") }
    var t by remember { mutableLongStateOf(System.currentTimeMillis()) }
    suspend fun reload() { try { info = Api.get("brand"); S.kit = info; t = System.currentTimeMillis() } catch (e: Exception) { err = e.message ?: "" } }
    LaunchedEffect(Unit) { if (!Api.demo) reload() }
    LaunchedEffect(info?.optJSONObject("site")?.s("state")) { while (info?.optJSONObject("site")?.s("state") == "working") { delay(2500); reload() } }
    var kind by remember { mutableStateOf("") }
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { u: Uri? ->
        if (u != null && kind.isNotEmpty()) { val k = kind; busyK = k; scope.launch { try { Api.upload(ctx, "brand/upload?kind=$k", u, Readers.name(ctx, u)) { p -> busyK = "$k:$p" }; reload() } catch (e: Exception) { err = e.message ?: "" }; busyK = "" } }
    }
    val rows = listOf(Triple("logo", "Logo", "In the top corner of every scene. A PNG with a see-through background looks best."),
        Triple("end", "Ending card", "Shown at the end (4 seconds), like your address and phone. A picture or a short video."),
        Triple("music", "Music", "Plays quietly under the voice. Use music you have the right to use."))
    AlertDialog(onDismissRequest = close, containerColor = T.panel, title = { Text("Brand kit", color = T.ink) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Saved on the Mac and used in every ad you make.", color = T.mut, fontSize = 13.sp)
            // Dec 18 2026: one box for the business; the Mac finds Google Maps, the website, Facebook and Instagram (like the website)
            Text("Your business", color = T.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            Text("Type your website, or your business name and city. We find your Google Maps, Facebook and Instagram too. You can also paste links, one per line.", color = T.mut, fontSize = 12.sp)
            OutlinedTextField(site, { site = it }, minLines = 2, label = { Text("Website, or name and city") }, modifier = Modifier.fillMaxWidth())
            val si = info?.optJSONObject("site")
            suspend fun send(path: String, body: JSONObject) { try { info = Api.post(path, body); S.kit = info } catch (e: Exception) { err = e.message ?: "" } }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Get my business info", sun = true, enabled = site.isNotBlank() && si?.s("state") != "working") { err = ""; scope.launch { send("brand/site", JSONObject().put("url", site.trim())) } }
                if (si != null && si.list("links").isNotEmpty() || si?.s("url")?.isNotEmpty() == true) Btn("Forget all") { scope.launch { send("brand/delete", JSONObject().put("kind", "site")) } }
            }
            if (si?.s("state") == "working") Dots("Looking up your business… a minute or two.")
            if (si != null && si.s("error").isNotEmpty()) Text(si.s("error"), color = T.bad, fontSize = 13.sp)
            if (si != null && si.s("state") != "working") {
                val how = mapOf("website" to "found on your website", "google" to "found by Google", "search" to "found by a web search")
                si.list("links").forEach { l ->
                    val use = if (l.isNull("use")) null else l.optBoolean("use"); val ok = l.s("state") == "ok"
                    Row {
                        Text(if (use == false) "–" else if (ok) "✓" else "⚠", color = if (use == false) T.dim else if (ok) T.go else T.sun, fontWeight = FontWeight.Bold, modifier = Modifier.width(20.dp))
                        Column(Modifier.weight(1f)) {
                            Text(LINKN[l.s("kind")] + (how[l.s("how")]?.let { "  ·  $it" } ?: ""), color = T.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                            if (l.s("url").isNotEmpty()) Text(l.s("url").replace(Regex("^https?://(www\\.)?"), "").take(60), color = T.mut, fontSize = 12.sp)
                            if (l.s("note").isNotEmpty()) Text(l.s("note"), color = T.mut, fontSize = 12.sp)
                            if (use == null && ok) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Is this yours?", color = T.ink, fontSize = 13.sp)
                                Btn("Yes") { scope.launch { send("brand/answer", JSONObject().put("kind", l.s("kind")).put("use", true)) } }
                                Btn("No") { scope.launch { send("brand/answer", JSONObject().put("kind", l.s("kind")).put("use", false)) } }
                            }
                        }
                    }
                }
                listOf("Name" to si.s("name"), "Phone" to si.s("phone"), "E-mail" to si.s("email"), "Address" to si.s("address")).filter { it.second.isNotEmpty() }.forEach { (a, b) -> Text("$a: $b", color = T.ink, fontSize = 13.sp) }
                val ph = si.list("photos")
                if (ph.isNotEmpty()) {
                    Text("Photos: ticked ones can be used in ads. Photos by customers are not ticked; tick one only if you may use it.", color = T.mut, fontSize = 12.sp)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { ph.take(48).forEach { p ->
                        Box(Modifier.size(72.dp).clip(RoundedCornerShape(6.dp)).clickable { scope.launch { send("brand/answer", JSONObject().put("photo", p.s("id")).put("on", !p.optBoolean("on", true))) } }) {
                            NetImage(Api.brandUrl("photo:" + p.s("id")), Modifier.fillMaxSize(), crop = true)
                            if (!p.optBoolean("use", true)) Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color(0x88000000)))
                            Text(if (p.optBoolean("on", true)) "☑" else "☐", color = androidx.compose.ui.graphics.Color.White, fontSize = 18.sp, modifier = Modifier.align(Alignment.TopEnd).padding(2.dp))
                            Text(when (p.s("src")) { "maps" -> if (p.optBoolean("own", true)) "Maps" else "Customer"; "website" -> "Website"; else -> LINKN[p.s("src")] ?: "" }, color = androidx.compose.ui.graphics.Color.White, fontSize = 10.sp,
                                modifier = Modifier.align(Alignment.BottomStart).background(androidx.compose.ui.graphics.Color(0x99000000)).padding(horizontal = 3.dp))
                        }
                    } }
                }
            }
            HorizontalDivider(color = T.line)
            rows.forEach { (k, name, help) ->
                val f = info?.optJSONObject(k)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(52.dp).clip(RoundedCornerShape(8.dp)).background(T.bg), contentAlignment = Alignment.Center) {
                        if (f != null && k != "music" && !f.s("type").startsWith("video/")) NetImage(Api.brandUrl(k, t), Modifier.fillMaxSize()) else Text(if (f == null) "None" else if (k == "music") "♪" else "▶", color = T.dim, fontSize = 12.sp)
                    }
                    Column(Modifier.weight(1f).padding(horizontal = 10.dp)) {
                        Text(name, color = T.ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text(if (busyK.startsWith(k)) "Uploading… " + busyK.substringAfter(':', "") + "%" else f?.s("name") ?: help, color = T.mut, fontSize = 12.sp)
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        TextBtn(if (f != null) "Replace" else "Upload", T.go) { kind = k; pick.launch(arrayOf(if (k == "music") "audio/*" else if (k == "end") "*/*" else "image/*")) }
                        if (f != null) TextBtn("Remove", T.bad) { scope.launch { try { info = Api.post("brand/delete", JSONObject().put("kind", k)); S.kit = info } catch (e: Exception) { err = e.message ?: "" } } }
                    }
                }
            }
            if (err.isNotEmpty()) Text(err, color = T.bad, fontSize = 13.sp)
        }
    }, confirmButton = { TextButton(onClick = close) { Text("Done") } })
}

/** A web page the AI wrote, full screen inside the app. The page runs in its own sandbox: it cannot see the app's sign-in or the
 *  Trivedi site, and links to other sites open in the phone's browser. */
@android.annotation.SuppressLint("SetJavaScriptEnabled")
@Composable
fun PageViewer(pg: S.Page, mine: Boolean = false, base: String = "https://page.trivedi.invalid/", close: () -> Unit = { S.page = null }) {   // mine = opened from My apps
    val ctx = LocalContext.current
    androidx.activity.compose.BackHandler { close() }
    var saving by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }
    if (saving) SaveAppDialog(pg) { saving = false }
    Column(Modifier.fillMaxSize().background(T.bg).systemBarsPadding().pointerInput(Unit) { detectTapGestures { } }) {
        Row(Modifier.fillMaxWidth().height(52.dp).background(T.side).padding(start = 4.dp, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { close() }) { androidx.compose.material3.Icon(Icons.Outlined.Close, "Close the page", tint = T.ink) }
            Text(pg.name, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (!mine) { Btn("Save") { saving = true }; Spacer(Modifier.width(6.dp)); Btn("Ask for a change", sun = true) { S.page = null; S.backToPage = true; S.focusInput++ } }
        }
        AndroidView({ c ->
            WebView(c).apply {
                settings.javaScriptEnabled = true; settings.domStorageEnabled = true
                settings.allowFileAccess = false; settings.allowContentAccess = false
                settings.setSupportMultipleWindows(false)
                setBackgroundColor(android.graphics.Color.WHITE)
                android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
                webViewClient = object : android.webkit.WebViewClient() {
                    override fun shouldOverrideUrlLoading(v: WebView, r: android.webkit.WebResourceRequest): Boolean {
                        val u = r.url
                        if ((u.host ?: "").endsWith("page.trivedi.invalid")) return false   // jumps inside the page itself
                        if (u.scheme == "http" || u.scheme == "https" || u.scheme == "mailto" || u.scheme == "tel") { try { c.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, u).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { } }
                        return true
                    }
                    override fun shouldInterceptRequest(v: WebView, r: android.webkit.WebResourceRequest): android.webkit.WebResourceResponse? {
                        val h = r.url.host ?: return null   // the page may not call our own site (its sign-in lives there)
                        return if (h == "trivedipos.com" || h.endsWith(".trivedipos.com")) android.webkit.WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), java.io.ByteArrayInputStream(ByteArray(0))) else null
                    }
                }
                loadDataWithBaseURL(base, pg.html, "text/html", "utf-8", null)
            }
        }, Modifier.fillMaxSize().weight(1f), onRelease = { it.destroy() })
    }
}
