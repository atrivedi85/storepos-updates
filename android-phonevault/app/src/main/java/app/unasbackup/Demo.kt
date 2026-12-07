package app.unasbackup

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.Calendar

/**
 * Demo mode for Google Play reviewers and screenshots: made-up sample data, no NAS, no network,
 * no media read, no files written, no WorkManager jobs. While [on] is true nothing here (or any
 * UI that checks it) touches the real saved login or the real settings.
 */
object Demo {
    /** Compose state, so every screen reacts when demo is turned on or off. */
    var on by mutableStateOf(false)

    const val NAS = "Home NAS (demo)"
    const val USER = "demo"
    const val DRIVE = "Personal-Drive"
    const val PHONE = "Pixel (demo)"

    /** "total,free" bytes of the demo drive. */
    const val SPACE = "3600000000000,1700000000000"

    val stats: Map<String, CatStat> = linkedMapOf(
        "Photos" to CatStat(4812, 18_600_000_000L),
        "Videos" to CatStat(312, 41_200_000_000L),
        "Audio" to CatStat(980, 6_100_000_000L),
        "Folders" to CatStat(294, 2_220_000_000L),
        "Contacts" to CatStat(1, 1_200_000L),
    )

    /** Fake "folders to back up" (same shape as the real saved tree addresses). */
    val folderUris = setOf(
        "content://demo/tree/primary%3ADocuments",
        "content://demo/tree/primary%3ADownloads",
    )
    val folderInfo = mapOf("Documents" to "233 files  -  1.4 GB", "Downloads" to "61 files  -  820 MB")

    val devices = listOf(PHONE, "Old phone (demo)")
    val deviceInfo = mapOf(
        PHONE to "6,399 files  -  68.1 GB  -  last backup today",
        "Old phone (demo)" to "2,140 files  -  9.8 GB  -  last backup Mar 2025",
    )

    var lastLabel by mutableStateOf("today 2:14 AM")
    var lastResult by mutableStateOf("37 new files copied (212 MB). Everything else was already on your NAS.")
    const val NEXT_BACKUP = "Next backup: tomorrow around 2:00 AM (Wi-Fi only)"

    /** Sample backup history, kept in memory only (never written to the real log). */
    private var sample: List<RunRecord>? = null
    private var sampleVersion by mutableStateOf(0)

    fun history(): List<RunRecord> {
        sampleVersion // read so screens refresh when a sample run is added
        return sample ?: BackupHistory.sample(System.currentTimeMillis()).also { sample = it }
    }

    private fun addSampleRun(r: RunRecord) {
        sample = listOf(r) + history()
        sampleVersion++
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var job: Job? = null

    fun turnOn(s: Settings) {
        s.demo = true
        on = true
    }

    fun turnOff(s: Settings) {
        cancel()
        sample = null
        s.demo = false
        on = false
        TransferStatus.state.value = TransferStatus.State()
    }

    fun cancel() {
        val j = job
        job = null
        if (j != null && j.isActive) {
            j.cancel()
            TransferStatus.state.value = TransferStatus.State(result = "Cancelled (demo)")
        }
    }

    private fun running() = job?.isActive == true

    /** About 6 seconds of fake progress, counting files up. Touches nothing but in-memory state. */
    fun fakeBackup() {
        if (running()) return
        val total = 148
        val startedAt = System.currentTimeMillis()
        job = scope.launch {
            val names = listOf("IMG_20261207_", "VID_20261207_", "IMG_20261206_", "IMG_20261205_")
            for (i in 0..total) {
                val kind = if (i < 120) "Photos" else "Videos"
                TransferStatus.state.value = TransferStatus.State(
                    true, "Backup", kind, names[i % names.size].let { n -> n + (1000 + i * 7) + if (n.startsWith("VID")) ".mp4" else ".jpg" }, i, total
                )
                delay(6000L / total)
            }
            addSampleRun(
                RunRecord(
                    startedAt, System.currentTimeMillis() + 6000, Trigger.MANUAL, Outcome.OK,
                    linkedMapOf("Photos" to CatCount(120, 492_000_000L), "Videos" to CatCount(28, 608_000_000L)),
                    4807, 0, null
                )
            )
            lastLabel = "just now"
            lastResult = "148 new files copied (1.1 GB)."
            TransferStatus.state.value = TransferStatus.State(result = "Backup complete (demo)")
        }
    }

    /** A few seconds of fake restore progress. */
    fun fakeRestore(device: String) {
        if (running()) return
        val total = 60
        job = scope.launch {
            for (i in 0..total) {
                TransferStatus.state.value = TransferStatus.State(
                    true, "Restore", device, "IMG_2026${1000 + i * 3}.jpg", i, total
                )
                delay(3000L / total)
            }
            TransferStatus.state.value = TransferStatus.State(
                result = "Restored (demo) – nothing was changed on this phone"
            )
        }
    }

    @Suppress("unused")
    fun fakeLastTimeToday(): Long = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 2); set(Calendar.MINUTE, 14); set(Calendar.SECOND, 0)
    }.timeInMillis
}
