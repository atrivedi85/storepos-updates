package app.unasbackup

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Error
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

private val Grey = Color(0xFF8A93A6)

@Composable
private fun resultColor(r: RunRecord): Color = when (r.result) {
    Outcome.OK -> Green
    Outcome.ERRORS -> Amber
    Outcome.FAILED -> MaterialTheme.colorScheme.error
    else -> Grey
}

private fun resultIcon(r: RunRecord) = when (r.result) {
    Outcome.OK -> Icons.Filled.CheckCircle
    Outcome.ERRORS -> Icons.Filled.Warning
    Outcome.FAILED -> Icons.Filled.Error
    else -> Icons.Filled.Cancel
}

@Composable
private fun RunRow(r: RunRecord, now: Long, onOpen: (RunRecord) -> Unit) {
    val ctx = LocalContext.current
    ListRow(
        resultIcon(r), resultColor(r), BackupHistory.whenLabel(ctx, r.start, now),
        BackupHistory.line(r), onClick = { onOpen(r) }
    ) {
        Text(
            if (r.bytes > 0) BackupHistory.size(r.bytes) else "",
            style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold
        )
    }
}

/** Card on the Backup tab: this month's totals and the last 3 runs. */
@Composable
internal fun HistoryCard(runs: List<RunRecord>, onSeeAll: () -> Unit, onOpen: (RunRecord) -> Unit) {
    SectionLabel("BACKUP HISTORY")
    GroupCard {
        if (runs.isEmpty()) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 18.dp)) {
                Text(
                    "No backups logged yet. Every backup will be listed here.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            val now = System.currentTimeMillis()
            val month = BackupHistory.thisMonth(runs, now)
            val count = month.count { it.result == Outcome.OK || it.result == Outcome.ERRORS }
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                Text(
                    "This month: $count ${if (count == 1) "backup" else "backups"}, ${BackupHistory.size(month.sumOf { it.bytes })}",
                    style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold
                )
            }
            runs.take(3).forEach { r ->
                RowDivider()
                RunRow(r, now, onOpen)
            }
            RowDivider()
            TextButton(onClick = onSeeAll, modifier = Modifier.padding(horizontal = 8.dp)) { Text("See all") }
        }
    }
}

@Composable
private fun TopBar(title: String, onBack: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 16.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
    }
}

/** Full-screen history (newest first, grouped by month); tapping a run shows its details. */
@Composable
internal fun HistoryScreen(runs: List<RunRecord>, detail: RunRecord?, onOpen: (RunRecord?) -> Unit, onClose: () -> Unit) {
    BackHandler { if (detail != null) onOpen(null) else onClose() }
    Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).systemBarsPadding()) {
        if (detail != null) {
            TopBar("Backup details") { onOpen(null) }
            RunDetail(detail)
        } else {
            TopBar("Backup history", onClose)
            HistoryList(runs) { onOpen(it) }
        }
    }
}

@Composable
private fun HistoryList(runs: List<RunRecord>, onOpen: (RunRecord) -> Unit) {
    val now = System.currentTimeMillis()
    val months = runs.groupBy { BackupHistory.monthKey(it.start) }.values.toList()
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        item {
            Column(Modifier.padding(start = 4.dp, top = 8.dp, bottom = 4.dp)) {
                Text(
                    if (runs.isEmpty()) "No backups logged yet." else
                        "${runs.size} ${if (runs.size == 1) "backup" else "backups"} logged, newest first",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        items(months, key = { BackupHistory.monthKey(it.first().start) }) { rs ->
            val ok = rs.count { it.result == Outcome.OK || it.result == Outcome.ERRORS }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            SectionLabel(
                (BackupHistory.monthTitle(rs.first().start) + "  ·  $ok ${if (ok == 1) "backup" else "backups"}  ·  " +
                    BackupHistory.size(rs.sumOf { it.bytes })).uppercase()
            )
            GroupCard {
                rs.forEachIndexed { i, r ->
                    if (i > 0) RowDivider()
                    RunRow(r, now, onOpen)
                }
            }
            }
        }
        item {
            Text(
                "A copy of this log is also saved on your NAS as ${BackupHistory.CSV_NAME} in your phone's backup folder. Nothing is ever deleted from it.",
                Modifier.padding(horizontal = 6.dp, vertical = 12.dp), style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

@Composable
private fun KeyValue(label: String, value: String, valueColor: Color = Color.Unspecified) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), verticalAlignment = Alignment.Top) {
        Text(label, Modifier.weight(0.38f), color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, Modifier.weight(0.62f), fontWeight = FontWeight.Medium, color = valueColor)
    }
}

@Composable
private fun RunDetail(r: RunRecord) {
    val ctx = LocalContext.current
    Column(
        Modifier.fillMaxSize().padding(horizontal = 16.dp).verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Box(Modifier.height(2.dp))
        GroupCard {
            KeyValue("Started", BackupHistory.fullDate(ctx, r.start))
            RowDivider0()
            KeyValue("Finished", BackupHistory.timeOf(ctx, r.end) + " (" + BackupHistory.duration(r.end - r.start) + ")")
            RowDivider0()
            KeyValue("How it started", Trigger.label(r.trigger))
            RowDivider0()
            KeyValue("Result", Outcome.label(r.result), resultColor(r))
        }
        SectionLabel("WHAT WAS COPIED")
        GroupCard {
            val shown = Cats.all.filter { r.files(it) > 0 }
            if (shown.isEmpty()) {
                Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp)) {
                    Text("Nothing new was copied.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                shown.forEachIndexed { i, cat ->
                    if (i > 0) RowDivider()
                    val c = r.cats[cat]!!
                    ListRow(
                        catIcon(cat), catColor(cat), cat,
                        if (cat == "Contacts") "New copy saved" else "${c.files} ${if (c.files == 1) "file" else "files"}"
                    ) {
                        Text(
                            BackupHistory.size(c.bytes),
                            style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold
                        )
                    }
                }
                RowDivider0()
                Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                    Text("Total", Modifier.weight(1f), fontWeight = FontWeight.Bold)
                    Text(
                        "${r.uploaded} ${if (r.uploaded == 1) "file" else "files"}  ·  ${BackupHistory.size(r.bytes)}",
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
        SectionLabel("OTHER")
        GroupCard {
            KeyValue("Already backed up", "${r.skipped} files (skipped)")
            RowDivider0()
            KeyValue(
                "Failed", if (r.failed == 0) "None" else "${r.failed} files",
                if (r.failed > 0) MaterialTheme.colorScheme.error else Color.Unspecified
            )
            if (r.firstError != null) {
                RowDivider0()
                KeyValue("First error", r.firstError, MaterialTheme.colorScheme.error)
            }
        }
        Box(Modifier.height(16.dp))
    }
}

@Composable
private fun RowDivider0() {
    HorizontalDivider(Modifier.padding(horizontal = 20.dp), color = MaterialTheme.colorScheme.outlineVariant)
}
