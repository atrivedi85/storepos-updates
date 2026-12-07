package app.unasbackup

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.format.DateUtils
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDownload
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Contacts
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.Fingerprint
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.Image
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material.icons.filled.Sync
import androidx.compose.material.icons.filled.Videocam
import androidx.compose.material.icons.filled.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalAutofillManager
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.activity.ComponentActivity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Leaving the app for longer than this asks for the fingerprint / PIN again. */
private const val RELOCK_AFTER_MS = 60_000L

class MainActivity : ComponentActivity() {
    private val settings by lazy { Settings(this) }
    private var locked by mutableStateOf(false)
    private var stoppedAt = 0L

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        SetupLink.pending = intent.dataString
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        SetupLink.pending = intent?.dataString
        locked = AppLock.shouldLock(this, settings)
        setContent {
            val scheme = if (isSystemInDarkTheme()) DarkScheme else LightScheme
            MaterialTheme(colorScheme = scheme, shapes = AppShapes) {
                if (locked) {
                    LockScreen { AppLock.prompt(this, "Unlock PhoneVault Backup") { locked = false } }
                } else {
                    Root()
                }
            }
        }
    }

    override fun onStop() {
        super.onStop()
        stoppedAt = SystemClock.elapsedRealtime()
    }

    override fun onStart() {
        super.onStart()
        if (!locked && stoppedAt != 0L &&
            SystemClock.elapsedRealtime() - stoppedAt > RELOCK_AFTER_MS &&
            AppLock.shouldLock(this, settings)
        ) locked = true
    }
}

private val LightScheme = lightColorScheme(
    primary = Color(0xFF006FFF),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDCE8FF),
    onPrimaryContainer = Color(0xFF001B44),
    background = Color(0xFFF2F4F7),
    onBackground = Color(0xFF101318),
    surface = Color(0xFFF2F4F7),
    onSurface = Color(0xFF101318),
    surfaceVariant = Color.White,
    onSurfaceVariant = Color(0xFF626A7A),
    outlineVariant = Color(0xFFE3E7EE),
)

private val DarkScheme = darkColorScheme(
    primary = Color(0xFF4D93FF),
    onPrimary = Color.White,
    primaryContainer = Color(0xFF0F3A78),
    onPrimaryContainer = Color(0xFFD9E6FF),
    background = Color(0xFF111316),
    onBackground = Color(0xFFF1F3F7),
    surface = Color(0xFF111316),
    onSurface = Color(0xFFF1F3F7),
    surfaceVariant = Color(0xFF1E2025),
    onSurfaceVariant = Color(0xFF9AA1B0),
    outlineVariant = Color(0xFF2E3138),
)

private val AppShapes = Shapes(
    small = RoundedCornerShape(12.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(24.dp),
)

private fun catColor(cat: String) = when (cat) {
    "Photos" -> Color(0xFF3B82F6)
    "Videos" -> Color(0xFFA855F7)
    "Audio" -> Color(0xFFF59E0B)
    "Folders" -> Color(0xFF14B8A6)
    "Contacts" -> Color(0xFF22C55E)
    else -> Color(0xFF8A93A6)
}

private fun catIcon(cat: String) = when (cat) {
    "Photos" -> Icons.Filled.Image
    "Videos" -> Icons.Filled.Videocam
    "Audio" -> Icons.Filled.MusicNote
    "Folders" -> Icons.Filled.Folder
    "Contacts" -> Icons.Filled.Contacts
    else -> Icons.Filled.Description
}

private val Green = Color(0xFF22C55E)
private val Amber = Color(0xFFF59E0B)

private fun permissionsNeeded(): Array<String> = buildList {
    if (Build.VERSION.SDK_INT >= 33) {
        add(Manifest.permission.READ_MEDIA_IMAGES)
        add(Manifest.permission.READ_MEDIA_VIDEO)
        add(Manifest.permission.READ_MEDIA_AUDIO)
        add(Manifest.permission.POST_NOTIFICATIONS)
    } else {
        add(Manifest.permission.READ_EXTERNAL_STORAGE)
    }
    // newer Android versions block apps from reaching devices on the home network without this
    add("android.permission.ACCESS_LOCAL_NETWORK")
    add(Manifest.permission.ACCESS_MEDIA_LOCATION)
    add(Manifest.permission.READ_CONTACTS)
}.toTypedArray()

@Composable
private fun LockScreen(onUnlock: () -> Unit) {
    LaunchedEffect(Unit) { onUnlock() }
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background), contentAlignment = Alignment.Center) {
        Column(
            Modifier.padding(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            IconTile(Icons.Filled.Lock, MaterialTheme.colorScheme.primary, size = 84.dp)
            Text("PhoneVault Backup", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text(
                "Locked. Unlock with your fingerprint, face or phone PIN.",
                color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center
            )
            Button(onClick = onUnlock, shape = RoundedCornerShape(14.dp), modifier = Modifier.height(48.dp)) {
                Icon(Icons.Filled.Fingerprint, null)
                Text("  Unlock", fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun Root() {
    val ctx = LocalContext.current
    val settings = remember { Settings(ctx) }
    var tab by remember { mutableStateOf(if (settings.isConfigured() && SetupLink.pending == null) 0 else 2) }
    if (SetupLink.pending != null) tab = 2

    // runs [pending] once the permission dialog has been answered (partial grants are fine)
    var pending by remember { mutableStateOf<(() -> Unit)?>(null) }
    val permLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        pending?.invoke()
        pending = null
    }
    val withPermissions: (() -> Unit) -> Unit = { action ->
        pending = action
        permLauncher.launch(permissionsNeeded())
    }

    val crashFile = remember { java.io.File(ctx.filesDir, App.CRASH_FILE) }
    var crash by remember { mutableStateOf(if (crashFile.exists()) crashFile.readText() else null) }
    crash?.let { trace ->
        AlertDialog(
            onDismissRequest = {},
            title = { Text("The app crashed last time") },
            text = {
                Text(
                    trace.lines().take(14).joinToString("\n") { it.take(110) },
                    Modifier.verticalScroll(rememberScrollState()), style = MaterialTheme.typography.bodySmall
                )
            },
            confirmButton = { TextButton(onClick = { crashFile.delete(); crash = null }) { Text("Dismiss") } }
        )
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceVariant, tonalElevation = 0.dp) {
                NavigationBarItem(tab == 0, { tab = 0 }, { Icon(Icons.Filled.CloudUpload, null) }, label = { Text("Backup") })
                NavigationBarItem(tab == 1, { tab = 1 }, { Icon(Icons.Filled.CloudDownload, null) }, label = { Text("Restore") })
                NavigationBarItem(tab == 2, { tab = 2 }, { Icon(Icons.Filled.Settings, null) }, label = { Text("Account") })
            }
        }
    ) { pad ->
        Column(
            Modifier.padding(pad).padding(horizontal = 16.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            when (tab) {
                0 -> BackupTab(settings, withPermissions) { tab = 2 }
                1 -> RestoreTab(settings, withPermissions)
                else -> ServerTab(settings, withPermissions)
            }
            Box(Modifier.height(8.dp))
        }
    }
}

// ---- building blocks ----

@Composable
private fun ScreenTitle(text: String, subtitle: String? = null) {
    Column(Modifier.padding(top = 20.dp, start = 4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(text, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        if (subtitle != null) Text(subtitle, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text, Modifier.padding(start = 6.dp, top = 6.dp),
        style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
        fontWeight = FontWeight.SemiBold
    )
}

@Composable
private fun IconTile(icon: ImageVector, tint: Color, size: androidx.compose.ui.unit.Dp = 40.dp) {
    Box(
        Modifier.size(size).clip(RoundedCornerShape(size / 3.2f)).background(tint.copy(alpha = 0.16f)),
        contentAlignment = Alignment.Center
    ) { Icon(icon, null, Modifier.size(size / 2), tint = tint) }
}

@Composable
private fun GroupCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(content = content)
    }
}

@Composable
private fun RowDivider() {
    HorizontalDivider(Modifier.padding(start = 70.dp), color = MaterialTheme.colorScheme.outlineVariant)
}

@Composable
private fun ListRow(
    icon: ImageVector, tint: Color, title: String, subtitle: String? = null,
    onClick: (() -> Unit)? = null, trailing: @Composable () -> Unit = {}
) {
    Row(
        Modifier.fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        IconTile(icon, tint)
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
            if (subtitle != null) {
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        trailing()
    }
}

@Composable
private fun SwitchRow(label: String, checked: Boolean, icon: ImageVector, tint: Color, onChange: (Boolean) -> Unit) {
    ListRow(icon, tint, label, onClick = { onChange(!checked) }) { Switch(checked, onChange) }
}

@Composable
private fun SectionCard(title: String, content: @Composable () -> Unit) {
    GroupCard {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            content()
        }
    }
}

@Composable
private fun StorageBar(stats: Map<String, CatStat>) {
    val total = stats.values.sumOf { it.bytes }.coerceAtLeast(1L)
    Row(
        Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp))
            .background(MaterialTheme.colorScheme.outlineVariant),
        horizontalArrangement = Arrangement.spacedBy(2.dp)
    ) {
        BackupStats.order.forEach { cat ->
            val b = stats[cat]?.bytes ?: 0L
            if (b > 0) Box(Modifier.weight((b.toFloat() / total).coerceAtLeast(0.01f)).fillMaxHeight().background(catColor(cat)))
        }
    }
}

// ---- Backup tab ----

@Composable
private fun Hero(s: Settings, withPermissions: (() -> Unit) -> Unit, goAccount: () -> Unit) {
    val st by TransferStatus.state.collectAsState()
    val ctx = LocalContext.current
    val primary = MaterialTheme.colorScheme.primary
    GroupCard {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            when {
                !s.isConfigured() -> {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        IconTile(Icons.Filled.Storage, Amber, 48.dp)
                        Column {
                            Text("Connect your NAS", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                            Text("Sign in with your NAS username and password.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Button(onClick = goAccount, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth().height(50.dp)) {
                        Text("Sign in", fontWeight = FontWeight.SemiBold)
                    }
                }
                st.running -> {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        IconTile(Icons.Filled.Sync, primary, 48.dp)
                        Column {
                            Text("${st.kind} in progress", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (st.total > 0) "${st.done} of ${st.total} files" else st.title,
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    if (st.total > 0) {
                        LinearProgressIndicator(progress = { st.done.toFloat() / st.total }, modifier = Modifier.fillMaxWidth())
                    } else {
                        LinearProgressIndicator(Modifier.fillMaxWidth())
                    }
                    if (st.detail.isNotEmpty()) {
                        Text(st.detail, maxLines = 1, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    OutlinedButton(onClick = { TransferWorker.cancel(ctx) }, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth().height(50.dp)) {
                        Text("Cancel")
                    }
                }
                else -> {
                    val never = s.lastTime == 0L
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        IconTile(if (never) Icons.Filled.CloudUpload else Icons.Filled.CheckCircle, if (never) primary else Green, 48.dp)
                        Column {
                            Text(
                                if (never) "Not backed up yet" else "Backed up ${DateUtils.getRelativeTimeSpanString(s.lastTime)}",
                                style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold
                            )
                            Text(
                                "Signed in as ${s.user}", style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    val detail = st.result.ifEmpty { s.lastResult }
                    if (detail.isNotEmpty()) {
                        Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Button(
                        onClick = { withPermissions { TransferWorker.backupNow(ctx) } },
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) { Text("Back up now", fontWeight = FontWeight.SemiBold) }
                }
            }
        }
    }
}

@Composable
private fun StatusCard() {
    val st by TransferStatus.state.collectAsState()
    val ctx = LocalContext.current
    if (st.running) {
        SectionCard("${st.kind} in progress") {
            Text("${st.title}  ${st.detail}", maxLines = 2)
            if (st.total > 0) {
                LinearProgressIndicator(progress = { st.done.toFloat() / st.total }, modifier = Modifier.fillMaxWidth())
                Text("${st.done} of ${st.total} files")
            } else {
                LinearProgressIndicator(Modifier.fillMaxWidth())
            }
            OutlinedButton(onClick = { TransferWorker.cancel(ctx) }) { Text("Cancel") }
        }
    } else if (st.result.isNotEmpty()) {
        SectionCard("Last run") { Text(st.result) }
    }
}

@Composable
private fun BackupTab(s: Settings, withPermissions: (() -> Unit) -> Unit, goAccount: () -> Unit) {
    val ctx = LocalContext.current
    val st by TransferStatus.state.collectAsState()
    var photos by remember { mutableStateOf(s.photos) }
    var videos by remember { mutableStateOf(s.videos) }
    var audio by remember { mutableStateOf(s.audio) }
    var contacts by remember { mutableStateOf(s.contacts) }
    var folders by remember { mutableStateOf(s.folders) }
    var auto by remember { mutableStateOf(s.auto) }
    var wifi by remember { mutableStateOf(s.wifiOnly) }
    var charging by remember { mutableStateOf(s.charging) }

    val pickFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            ctx.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            folders = folders + uri.toString()
            s.folders = folders
        }
    }

    ScreenTitle("PhoneVault Backup", "Your phone, safe on your own NAS")
    Hero(s, withPermissions, goAccount)

    var stats by remember { mutableStateOf(BackupStats.decode(s.stats)) }
    var counting by remember { mutableStateOf(false) }
    var countError by remember { mutableStateOf("") }
    var space by remember { mutableStateOf(s.space) }
    val scope = rememberCoroutineScope()

    suspend fun recount() {
        counting = true
        countError = ""
        try {
            val fresh = withContext(Dispatchers.IO) {
                SmbRemote(s.config()).use { r ->
                    r.space()?.let { s.space = "${it.first},${it.second}" }
                    BackupStats.compute(r, rp(s.base, s.device))
                }
            }
            s.stats = BackupStats.encode(fresh)
            stats = fresh
            space = s.space
        } catch (e: Throwable) {
            countError = "Could not read the NAS: ${e.message ?: e.javaClass.simpleName}"
        }
        counting = false
    }

    // refresh the numbers as soon as a backup finishes, and count once on open so they always show
    LaunchedEffect(st.running) {
        if (!s.isConfigured()) return@LaunchedEffect
        if (!st.running) {
            stats = BackupStats.decode(s.stats)
            if (stats.isEmpty() || s.lastTime > 0L) recount()
        }
    }

    SectionLabel("STORAGE ON YOUR NAS")
    GroupCard {
        Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (stats.isEmpty()) {
                if (counting) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.5.dp)
                        Text("Counting what is on your NAS...")
                    }
                } else {
                    Text(
                        if (s.isConfigured()) "Nothing backed up yet." else "Sign in to see how much is backed up.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                val totalBytes = stats.values.sumOf { it.bytes }
                val totalFiles = stats.values.sumOf { it.count }
                Text(
                    Formatter.formatShortFileSize(ctx, totalBytes),
                    style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold
                )
                Text(
                    "$totalFiles files backed up in total", style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (s.lastTime > 0L) {
                    Text(
                        "Last backup: ${DateUtils.formatDateTime(ctx, s.lastTime, DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_MONTH)}",
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Box(Modifier.height(4.dp))
                StorageBar(stats)
            }
            if (countError.isNotEmpty()) Text(countError, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        if (stats.isNotEmpty()) {
            BackupStats.order.forEach { cat ->
                stats[cat]?.let { c ->
                    RowDivider()
                    ListRow(catIcon(cat), catColor(cat), cat, "${c.count} files") {
                        Text(
                            Formatter.formatShortFileSize(ctx, c.bytes),
                            style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold
                        )
                    }
                }
            }
        }
        val sp = space.split(',').mapNotNull { it.toLongOrNull() }
        if (sp.size == 2) {
            RowDivider()
            ListRow(
                Icons.Filled.Storage, MaterialTheme.colorScheme.primary, "NAS drive",
                "${Formatter.formatShortFileSize(ctx, sp[0] - sp[1])} of ${Formatter.formatShortFileSize(ctx, sp[0])} used"
            ) {
                Text(
                    "${Formatter.formatShortFileSize(ctx, sp[1])} free",
                    style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold
                )
            }
        }
        RowDivider()
        TextButton(
            enabled = s.isConfigured() && !counting && !st.running,
            onClick = { scope.launch { recount() } },
            modifier = Modifier.padding(horizontal = 8.dp)
        ) { Text(if (counting) "Counting..." else "Recount from NAS") }
    }

    SectionLabel("WHAT TO BACK UP")
    GroupCard {
        SwitchRow("Photos", photos, catIcon("Photos"), catColor("Photos")) { photos = it; s.photos = it }
        RowDivider()
        SwitchRow("Videos", videos, catIcon("Videos"), catColor("Videos")) { videos = it; s.videos = it }
        RowDivider()
        SwitchRow("Music and audio", audio, catIcon("Audio"), catColor("Audio")) { audio = it; s.audio = it }
        RowDivider()
        SwitchRow("Contacts", contacts, catIcon("Contacts"), catColor("Contacts")) { contacts = it; s.contacts = it }
        folders.forEach { f ->
            RowDivider()
            ListRow(catIcon("Folders"), catColor("Folders"), Uri.decode(f).substringAfterLast(':')) {
                TextButton(onClick = { folders = folders - f; s.folders = folders }) { Text("Remove") }
            }
        }
        RowDivider()
        ListRow(
            Icons.Filled.Folder, MaterialTheme.colorScheme.primary, "Add a folder",
            "Documents, downloads, WhatsApp...", onClick = { pickFolder.launch(null) }
        )
    }

    SectionLabel("AUTOMATIC BACKUP")
    GroupCard {
        SwitchRow("Back up daily", auto, Icons.Filled.Schedule, MaterialTheme.colorScheme.primary) { auto = it; s.auto = it; TransferWorker.schedule(ctx, s) }
        RowDivider()
        SwitchRow("Only on Wi-Fi", wifi, Icons.Filled.Wifi, Color(0xFF0EA5E9)) { wifi = it; s.wifiOnly = it; TransferWorker.schedule(ctx, s) }
        RowDivider()
        SwitchRow("Only while charging", charging, Icons.Filled.BatteryChargingFull, Green) { charging = it; s.charging = it; TransferWorker.schedule(ctx, s) }
    }
    Text(
        "Away from home, backups work while your VPN to the home network is connected (set the away address under Account). Without it they wait and retry.",
        Modifier.padding(horizontal = 6.dp), style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

// ---- Restore tab ----

@Composable
private fun RestoreTab(s: Settings, withPermissions: (() -> Unit) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val st by TransferStatus.state.collectAsState()
    var devices by remember { mutableStateOf<List<String>>(emptyList()) }
    var selected by remember { mutableStateOf(s.device) }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var dest by remember { mutableStateOf<String?>(null) }

    val pickDest = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            ctx.contentResolver.takePersistableUriPermission(
                uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
            dest = uri.toString()
        }
    }

    ScreenTitle("Restore", "Bring a backup back to this phone. Only your own drive is shown.")

    SectionCard("1. Find backups") {
        Button(
            enabled = s.isConfigured() && !busy, shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(50.dp), onClick = {
                busy = true
                message = ""
                scope.launch {
                    try {
                        val found = withContext(Dispatchers.IO) {
                            SmbRemote(s.config()).use { r ->
                                if (r.exists(rp(s.base))) r.list(rp(s.base)).filter { it.isDir }.map { it.name } else emptyList()
                            }
                        }
                        devices = found
                        if (found.isNotEmpty() && selected !in found) selected = found.first()
                        if (found.isEmpty()) message = "No backups found in \"${s.base}\" on your drive."
                    } catch (e: Exception) {
                        message = "Could not reach the NAS: ${e.message ?: e.javaClass.simpleName}"
                    }
                    busy = false
                }
            }
        ) { Text(if (busy) "Searching..." else "Find backups on NAS") }
        if (!s.isConfigured()) Text("Sign in under the Account tab first.", style = MaterialTheme.typography.bodySmall)
        devices.forEach { d ->
            Row(Modifier.fillMaxWidth().clickable { selected = d }, verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected == d, { selected = d })
                Text(d)
            }
        }
        if (message.isNotEmpty()) Text(message)
    }

    SectionCard("2. Folder for restored files (optional)") {
        Text(
            "Photos and videos go back into your gallery automatically. Backed-up folders such as documents need a destination.",
            color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium
        )
        OutlinedButton(onClick = { pickDest.launch(null) }, shape = RoundedCornerShape(14.dp)) { Text("Choose folder") }
        dest?.let { Text(Uri.decode(it).substringAfterLast(':')) }
    }

    SectionCard("3. Restore") {
        Button(
            enabled = s.isConfigured() && devices.isNotEmpty() && !st.running,
            shape = RoundedCornerShape(14.dp),
            modifier = Modifier.fillMaxWidth().height(50.dp),
            onClick = { withPermissions { TransferWorker.restore(ctx, selected, dest) } }
        ) { Text("Restore \"$selected\"", fontWeight = FontWeight.SemiBold) }
        Text(
            "Files already on the phone are skipped, so it is safe to run again.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    StatusCard()
}

// ---- Account tab ----

@Composable
private fun SecurityCard(s: Settings) {
    val ctx = LocalContext.current
    val activity = ctx.findActivity()
    val available = remember { AppLock.available(ctx) }
    var on by remember { mutableStateOf(s.lock) }

    SectionLabel("SECURITY")
    GroupCard {
        ListRow(
            Icons.Filled.Lock, MaterialTheme.colorScheme.primary, "App lock",
            if (available) "Fingerprint, face or phone PIN" else "Set a screen lock on this phone to use this"
        ) {
            Switch(on && available, enabled = available && activity != null, onCheckedChange = { want ->
                // changing the lock itself needs the same proof, so a borrowed phone cannot turn it off
                activity?.let { a ->
                    AppLock.prompt(a, if (want) "Turn on app lock" else "Turn off app lock") {
                        on = want
                        s.lock = want
                    }
                }
            })
        }
    }
    Text(
        "When on, the app asks to unlock when it opens and again after you have been away for a minute. Backups keep running in the background either way.",
        Modifier.padding(horizontal = 6.dp), style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

@Composable
private fun ServerTab(s: Settings, withPermissions: (() -> Unit) -> Unit) {
    val scope = rememberCoroutineScope()
    val autofill = LocalAutofillManager.current
    var host by remember { mutableStateOf(s.host) }
    var altHost by remember { mutableStateOf(s.altHost) }
    var user by remember { mutableStateOf(s.user) }
    // the saved password is never shown again; leave blank to keep it
    var password by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf(!s.isConfigured()) }
    var share by remember { mutableStateOf(s.share) }
    var domain by remember { mutableStateOf(s.domain) }
    var base by remember { mutableStateOf(s.base) }
    var device by remember { mutableStateOf(s.device) }
    var link by remember { mutableStateOf("") }
    var linkMsg by remember { mutableStateOf("") }
    var advanced by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    fun applyLink(text: String): Boolean {
        val setup = SetupLink.parse(text) ?: return false
        setup.host?.let { host = it }
        setup.user?.let { user = it }
        setup.share?.let { share = it }
        setup.alt?.let { altHost = it; advanced = true }
        return true
    }

    // a tapped setup link arrives through the activity
    val pending = SetupLink.pending
    LaunchedEffect(pending) {
        if (pending != null) {
            linkMsg = if (applyLink(pending)) "Setup link applied. Enter your password." else "That is not a valid setup link."
            SetupLink.pending = null
        }
    }

    ScreenTitle(
        "Account",
        "Each person signs in with their own NAS username and password and backs up to their own personal drive."
    )

    val field = Modifier.fillMaxWidth()
    if (!editing) {
        SectionLabel("SIGNED IN")
        GroupCard {
            ListRow(Icons.Filled.Person, MaterialTheme.colorScheme.primary, s.user, "${s.host}  -  password saved and hidden")
            RowDivider()
            Row(Modifier.padding(horizontal = 8.dp)) {
                TextButton(onClick = { password = ""; editing = true; result = "" }) { Text("Change login") }
                TextButton(onClick = {
                    password = ""
                    s.password = ""
                    editing = true
                    result = ""
                }) { Text("Sign out") }
            }
        }
        if (result.isNotEmpty()) Text(result, Modifier.padding(horizontal = 6.dp))
        SecurityCard(s)
        return
    }
    SectionLabel("YOUR NAS")
    OutlinedTextField(host, { host = it }, field, label = { Text("NAS address (e.g. 192.168.1.10)") }, singleLine = true, shape = RoundedCornerShape(14.dp))
    // content types let Google Password Manager offer to fill and to save the login
    OutlinedTextField(
        user, { user = it }, field.semantics { contentType = ContentType.Username },
        label = { Text("Your NAS username") }, singleLine = true, shape = RoundedCornerShape(14.dp)
    )
    OutlinedTextField(
        password, { password = it }, field.semantics { contentType = ContentType.Password },
        label = { Text("Your NAS password") }, singleLine = true,
        visualTransformation = PasswordVisualTransformation(), shape = RoundedCornerShape(14.dp)
    )

    TextButton(onClick = { advanced = !advanced }) { Text(if (advanced) "Hide advanced" else "Advanced") }
    if (advanced) {
        OutlinedTextField(share, { share = it }, field, label = { Text("Drive name (Personal-Drive = your own drive)") }, singleLine = true, shape = RoundedCornerShape(14.dp))
        OutlinedTextField(
            altHost, { altHost = it }, field, singleLine = true, shape = RoundedCornerShape(14.dp),
            label = { Text("Away address (VPN IP or name, optional)") },
            supportingText = { Text("Lets backups run from anywhere. Needs a VPN to your home network, e.g. WireGuard on your gateway. Do not expose SMB to the internet.") }
        )
        OutlinedTextField(base, { base = it }, field, label = { Text("Backup folder on your drive") }, singleLine = true, shape = RoundedCornerShape(14.dp))
        OutlinedTextField(device, { device = it }, field, label = { Text("This phone's name") }, singleLine = true, shape = RoundedCornerShape(14.dp))
        OutlinedTextField(domain, { domain = it }, field, label = { Text("Domain (leave empty)") }, singleLine = true, shape = RoundedCornerShape(14.dp))
    }

    fun test() {
        s.host = host; s.altHost = altHost; s.user = user; s.share = share
        if (password.isNotEmpty()) s.password = password
        s.domain = domain; s.base = base; s.device = cleanName(device)
        busy = true
        result = ""
        scope.launch {
            result = try {
                withContext(Dispatchers.IO) { SmbRemote(s.config()).use { it.mkdirs(rp(s.base)) } }
                // tells Google Password Manager the login worked, so it offers to save it
                autofill?.commit()
                editing = false
                "Connected. Saved."
            } catch (e: Throwable) {
                "Saved, but the connection failed: ${e.message ?: e.javaClass.simpleName}"
            }
            busy = false
        }
    }
    Button(
        enabled = !busy, shape = RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth().height(50.dp),
        onClick = { withPermissions { test() } }
    ) { Text(if (busy) "Testing..." else "Save and test connection", fontWeight = FontWeight.SemiBold) }
    if (result.isNotEmpty()) Text(result, Modifier.padding(horizontal = 6.dp))
    SecurityCard(s)
}

/** Setup links look like phonevault://setup?host=192.168.1.10&user=jane&share=jane&alt=vpn.example.com (never a password). */
object SetupLink {
    class Parsed(val host: String?, val user: String?, val share: String?, val alt: String?)

    var pending by mutableStateOf<String?>(null)

    fun parse(text: String): Parsed? {
        val uri = try { Uri.parse(text.trim()) } catch (_: Exception) { return null }
        if (uri.scheme != "phonevault" || uri.host != "setup") return null
        return Parsed(
            uri.getQueryParameter("host"), uri.getQueryParameter("user"),
            uri.getQueryParameter("share"), uri.getQueryParameter("alt")
        )
    }
}
