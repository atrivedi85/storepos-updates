package com.trivedipos.trivediai

import android.content.Context
import androidx.compose.animation.core.EaseInOut
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** The "Show code in answers" switch (off until the person turns it on, kept on the phone), and the cards opened by hand. */
object CodeShow {
    var on by mutableStateOf(false)
    val opened = mutableStateMapOf<String, Boolean>()
    fun load(ctx: Context) { on = ctx.getSharedPreferences("tai", 0).getBoolean("showCode", false) }
    fun set(ctx: Context, v: Boolean) { on = v; opened.clear(); ctx.getSharedPreferences("tai", 0).edit().putBoolean("showCode", v).apply() }
}

/** One code block of an answer: a small box, the folded card, or a "still writing" card. */
@Composable fun CodeBlock(b: Blk.Code, live: Boolean) {
    when (val v = CodeFold.view(b.head, b.code, b.closed, live, CodeShow.on)) {
        is CodeView.Box -> CodeBox(b.lang, b.code)
        is CodeView.Card -> CodeCard(v.info, CodeFold.trimmed(b.code))
        is CodeView.Writing -> WritingCard(v.info, CodeFold.lineCount(b.code))
        is CodeView.Working -> WorkingCard(v.title, v.hint)
    }
}

/** The folded card: "Website code · HTML · 48 lines", Show code, Copy, Download, Share and, for a web page, Open website. */
@OptIn(ExperimentalLayoutApi::class)
@Composable fun CodeCard(info: CodeInfo, code: String, fileName: String = CodeFold.fileName(info), openLabel: String = "Open website") {
    val ctx = LocalContext.current
    val clip = LocalClipboardManager.current
    val key = CodeFold.key(code)
    val open = CodeFold.isOpen(CodeShow.opened[key], CodeShow.on)
    val mime = if (info.ext == ".html") "text/html" else "text/plain"
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFF1A1A19)).border(1.dp, T.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 10.dp)) {
        CardTitle(info.title, CodeFold.detail(info, CodeFold.lineCount(code)))
        FlowRow(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            CardBtn(if (open) "Hide code" else "Show code") { CodeShow.opened[key] = !open }
            CardBtn("Copy") { try { clip.setText(AnnotatedString(code)); S.toast("Copied") } catch (e: Exception) { S.toast("Could not copy") } }
            CardBtn(CodeFold.downloadLabel(info)) {
                val type = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(info.ext.drop(1)) ?: "application/octet-stream"   // a matching type keeps the file's ending
                try { S.toast(FileSkills.saveDownload(ctx, fileName, type, code.toByteArray())) } catch (e: Exception) { S.toast("Could not save the file") }
            }
            CardBtn(CodeFold.shareLabel(info)) { try { FileSkills.share(ctx, fileName, mime, code.toByteArray()) } catch (e: Exception) { S.toast("Could not share the file") } }
            if (info.page) CardBtn(openLabel, sun = true) { S.openPage(Blk.File("webpage", fileName, code)) }
        }
        if (open) CodePane(code, Modifier.padding(top = 8.dp))
    }
}

/** The code itself, under a card: scrolls both ways, never taller than 420. */
@Composable private fun CodePane(code: String, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().heightIn(max = 420.dp).clip(RoundedCornerShape(8.dp)).background(Color(0xFF0F0F0E)).border(1.dp, Color(0xFF33322F), RoundedCornerShape(8.dp))
        .verticalScroll(rememberScrollState()).horizontalScroll(rememberScrollState()).padding(12.dp)) {
        Text(code, color = Color(0xFFE9E7DF), fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 19.sp, softWrap = false)
    }
}

/** Show code / Hide code under a document or spreadsheet card (the website has the same). */
@Composable fun CodeToggle(code: String) {
    val key = CodeFold.key(code)
    val open = CodeFold.isOpen(CodeShow.opened[key], CodeShow.on)
    CardBtn(if (open) "Hide code" else "Show code") { CodeShow.opened[key] = !open }
    if (open) CodePane(code)
}

@Composable private fun CardTitle(title: String, detail: String) {
    Text(buildAnnotatedString {
        append("📄 ")
        withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(title) }
        withStyle(SpanStyle(color = Color(0xFFB4B1A8))) { append(detail) }
    }, color = T.ink, fontSize = 14.5.sp, lineHeight = 20.sp)
}

@Composable private fun CardBtn(label: String, sun: Boolean = false, onClick: () -> Unit) {
    Box(Modifier.heightIn(min = 36.dp).clip(RoundedCornerShape(9.dp)).background(if (sun) T.sun else Color(0xFF2B2A28)).border(1.dp, if (sun) T.sun else Color(0xFF4A4945), RoundedCornerShape(9.dp))
        .clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        Text(label, color = if (sun) T.night else T.ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** The small bar that moves while code is being written. */
@Composable private fun MovingBar(modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val still = remember { android.provider.Settings.Global.getFloat(ctx.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }   // animations off on the phone: a quiet full bar, like the website
    val at by rememberInfiniteTransition(label = "code").animateFloat(-1f, 2.9f, infiniteRepeatable(tween(1400, easing = EaseInOut)), label = "bar")
    Box(modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(2.dp)).background(Color(0xFF3A3936)).drawBehind {
        val w = size.width * (if (still) 1f else 0.35f)
        drawRoundRect(T.sun, topLeft = Offset(if (still) 0f else w * at, 0f), size = Size(w, size.height), cornerRadius = CornerRadius(size.height / 2), alpha = if (still) 0.5f else 1f)
    })
}

@Composable private fun WritingCard(info: CodeInfo, lines: Int) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Color(0xFF1A1A19)).border(1.dp, T.line, RoundedCornerShape(12.dp)).padding(horizontal = 12.dp, vertical = 10.dp)) {
        CardTitle(CodeFold.writingTitle(lines), if (info.lang.isNotEmpty()) " · " + info.lang else "")
        MovingBar(Modifier.padding(top = 10.dp))
    }
}

@Composable private fun WorkingCard(title: String, hint: String) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(T.side).border(1.dp, T.line, RoundedCornerShape(14.dp)).padding(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(title, color = T.ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            Dots()
        }
        Text(hint, color = T.mut, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
        MovingBar(Modifier.padding(top = 10.dp))
    }
}
