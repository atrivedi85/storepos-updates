package com.trivedipos.trivediai

import android.net.Uri
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import coil.compose.AsyncImage
import androidx.compose.foundation.Canvas

/** The colors of trivedipos.com/ai in dark mode (cloud/site/ai/style.css, .dk). */
object T {
    // Dec 30 2026 (new look): a cooler, darker set of the app's own, with the same gold star and navy
    val bg = Color(0xFF17181C); val side = Color(0xFF1D1E23); val panel = Color(0xFF24262C); val line = Color(0xFF33353C)
    val ink = Color(0xFFECEAE4); val mut = Color(0xFFA9A69E); val dim = Color(0xFF7C7A73); val go = Color(0xFF8FB0FF); val bad = Color(0xFFFF8A7A)
    val sun = Color(0xFFF5B921); val night = Color(0xFF111A44); val code = Color(0xFF101114); val user = Color(0xFF2A2C33); val ok = Color(0xFF3ECF7A)
    val scheme: ColorScheme = darkColorScheme(primary = sun, onPrimary = night, background = bg, surface = panel, onSurface = ink, onBackground = ink, surfaceVariant = panel, onSurfaceVariant = mut, outline = line, secondary = go, error = bad)
}

@Composable fun TaiTheme(content: @Composable () -> Unit) = MaterialTheme(colorScheme = T.scheme, content = content)

/** The yellow star (TrivediAI's mark). */
@Composable fun Star(size: Dp = 28.dp, box: Boolean = true) {
    val p = remember { PathParser().parsePathString("M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z").toPath() }
    Box(Modifier.size(size).then(if (box) Modifier.clip(RoundedCornerShape(size * 0.28f)).background(T.night) else Modifier), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(size * if (box) 0.7f else 1f)) {
            val k = this.size.width / 24f
            withTransform({ scale(k, k, pivot = androidx.compose.ui.geometry.Offset.Zero) }) { drawPath(p, T.sun) }
        }
    }
}

@Composable fun TextBtn(text: String, color: Color = T.mut, onClick: () -> Unit) =
    Text(text, color = color, fontSize = 14.sp, fontWeight = FontWeight.Medium, modifier = Modifier.clip(RoundedCornerShape(8.dp)).clickable(onClick = onClick).padding(horizontal = 10.dp, vertical = 10.dp))

@Composable fun Btn(text: String, sun: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    Box(Modifier.heightIn(min = 40.dp).clip(RoundedCornerShape(10.dp)).then(if (sun) Modifier.background(T.sun) else Modifier.border(1.dp, T.line, RoundedCornerShape(10.dp)))
        .clickable(enabled = enabled, onClick = onClick).alpha(if (enabled) 1f else 0.45f).padding(horizontal = 14.dp, vertical = 10.dp), contentAlignment = Alignment.Center) {
        Text(text, color = if (sun) T.night else T.ink, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable fun Pill(text: String, on: Boolean, onClick: () -> Unit) =
    Text(text, color = if (on) T.night else T.ink, fontSize = 13.sp, fontWeight = FontWeight.Medium,
        modifier = Modifier.clip(RoundedCornerShape(50)).then(if (on) Modifier.background(T.sun) else Modifier.border(1.dp, T.line, RoundedCornerShape(50))).clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 7.dp))

/** Three dots that pulse while the AI works. */
@Composable fun Dots(label: String = "") {
    val tr = rememberInfiniteTransition(label = "dots")
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (i in 0..2) {
            val a by tr.animateFloat(0.25f, 1f, infiniteRepeatable(tween(600, delayMillis = i * 180), RepeatMode.Reverse), label = "d$i")
            Box(Modifier.size(7.dp).alpha(a).clip(CircleShape).background(T.mut))
        }
        if (label.isNotEmpty()) Text(label, color = T.mut, fontSize = 14.sp, modifier = Modifier.padding(start = 6.dp))
    }
}

@Composable fun Bar(pct: Int) = Box(Modifier.fillMaxWidth().padding(vertical = 6.dp).clip(RoundedCornerShape(4.dp)).background(T.line)) {
    Box(Modifier.fillMaxWidth(pct.coerceIn(1, 100) / 100f).padding(vertical = 3.dp).background(T.sun))
}

/** A picture from trivedipos.com (made on the Mac), loaded with the sign-in. */
@Composable fun NetImage(url: String, modifier: Modifier = Modifier, crop: Boolean = false, desc: String = "") {
    val ctx = LocalContext.current
    AsyncImage(model = url, contentDescription = desc, imageLoader = Api.images(ctx), modifier = modifier, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit)
}
@Composable fun DataImage(url: String, modifier: Modifier = Modifier, crop: Boolean = true) {
    val bm = remember(url) { Readers.dataBitmap(url) }
    if (bm != null) Image(bm.asImageBitmap(), null, modifier, contentScale = if (crop) ContentScale.Crop else ContentScale.Fit) else Box(modifier.background(T.panel))
}
@Composable fun UriImage(uri: Uri, modifier: Modifier = Modifier) { AsyncImage(model = uri, contentDescription = null, modifier = modifier, contentScale = ContentScale.Crop) }

/** A video from trivedipos.com. The player starts only when tapped (so a long chat doesn't load every video). */
@Composable fun VideoBox(url: String, tall: Boolean = false) {
    var play by remember(url) { mutableStateOf(false) }
    val shape = RoundedCornerShape(12.dp)
    val m = Modifier.fillMaxWidth().aspectRatio(if (tall) 9f / 16f else 16f / 9f).clip(shape).background(Color.Black)
    if (!play) Box(m.clickable { play = true }, contentAlignment = Alignment.Center) {
        Box(Modifier.size(64.dp).clip(CircleShape).background(Color(0x99000000)), contentAlignment = Alignment.Center) { Icon(Icons.Filled.PlayArrow, "Play", tint = Color.White, modifier = Modifier.size(40.dp)) }
    } else {
        val ctx = LocalContext.current
        val player = remember(url) {
            ExoPlayer.Builder(ctx).setMediaSourceFactory(DefaultMediaSourceFactory(OkHttpDataSource.Factory(Api.http))).build().apply { setMediaItem(MediaItem.fromUri(url)); prepare(); playWhenReady = true }
        }
        DisposableEffect(url) { onDispose { player.release() } }
        AndroidView({ PlayerView(it).apply { this.player = player } }, m)
    }
}

/** An icon drawn from an SVG path (24 x 24), for the few icons Material doesn't have. */
fun svgIcon(name: String, d: String): ImageVector = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
    .addPath(PathParser().parsePathString(d).toNodes(), fill = null, stroke = androidx.compose.ui.graphics.SolidColor(Color.White), strokeLineWidth = 1.8f,
        strokeLineCap = androidx.compose.ui.graphics.StrokeCap.Round, strokeLineJoin = androidx.compose.ui.graphics.StrokeJoin.Round).build()
