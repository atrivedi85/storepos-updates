package app.unasbackup

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ForegroundInfo
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.OutOfQuotaPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.Constraints
import androidx.work.workDataOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.TimeUnit

/** Runs a backup or a restore as foreground work so Android does not kill it mid-transfer. */
class TransferWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {

    private val notifications = applicationContext.getSystemService(NotificationManager::class.java)
    private var lastNotify = 0L

    override suspend fun getForegroundInfo(): ForegroundInfo = info("Preparing…", 0, 0)

    override suspend fun doWork(): Result {
        val settings = Settings(applicationContext)
        if (Demo.on || settings.demo) return Result.failure()
        if (!settings.isConfigured()) return Result.failure()
        val restore = inputData.getString(KEY_MODE) == MODE_RESTORE
        val kind = if (restore) "Restore" else "Backup"

        runCatching { setForeground(info("$kind starting…", 0, 0)) }

        val source = inputData.getString(KEY_SOURCE)
            ?: if (inputData.getBoolean(KEY_TRIGGER, false)) Trigger.PHOTOS else Trigger.DAILY
        val result = TransferStatus.lock.withLock {
            TransferStatus.state.value = TransferStatus.State(running = true, kind = kind)
            val startedAt = System.currentTimeMillis()
            var engine: BackupEngine? = null
            var logged: RunRecord? = null
            var done = false
            // writes the run to the phone log (and the NAS log when connected); never throws
            fun logRun(err: Throwable?, remote: SmbRemote?, root: String?) {
                if (restore || done) return
                done = true
                runCatching {
                    val t = engine?.tally ?: Tally()
                    val outcome = when {
                        err is CancellationException -> Outcome.CANCELLED
                        err != null -> Outcome.FAILED
                        t.failed > 0 -> Outcome.ERRORS
                        else -> Outcome.OK
                    }
                    val rec = RunRecord(
                        startedAt, System.currentTimeMillis(), source, outcome, t.cats(), t.skipped, t.failed,
                        if (err != null && err !is CancellationException) (err.message ?: err.javaClass.simpleName) else t.firstError
                    )
                    // a failed attempt that will be retried and copied nothing is not a run of its own
                    val willRetry = err != null && err !is CancellationException && runAttemptCount < 3
                    if (willRetry && rec.uploaded == 0 && rec.failed == 0) return
                    logged = rec
                    BackupHistory.add(applicationContext, rec)
                    if (remote != null && root != null) {
                        runCatching {
                            val line = BackupHistory.csvLine(rec, settings.device, appVersion()).toByteArray(Charsets.UTF_8)
                            remote.mkdirs(root)
                            remote.append("$root\\${BackupHistory.CSV_NAME}", line, BackupHistory.csvHeaderLine().toByteArray(Charsets.UTF_8))
                        }
                    }
                }
            }
            try {
                val onProgress: (Progress) -> Unit = { p ->
                    TransferStatus.state.value =
                        TransferStatus.State(true, kind, p.title, p.detail, p.done, p.total)
                    val now = System.currentTimeMillis()
                    if (now - lastNotify > 1000) {
                        lastNotify = now
                        notifications.notify(NOTIF_ID, info("$kind: ${p.title}", p.done, p.total).notification)
                    }
                }
                val summary = if (restore) {
                    val dest = inputData.getString(KEY_DEST)?.let { Uri.parse(it) }
                    RestoreEngine(
                        applicationContext, settings,
                        inputData.getString(KEY_DEVICE) ?: settings.device, dest, onProgress
                    ).run().toString()
                } else {
                    val e = BackupEngine(applicationContext, settings, onProgress) { remote, root, err -> logRun(err, remote, root) }
                    engine = e
                    e.run().toString()
                }
                if (!restore) {
                    settings.lastTime = System.currentTimeMillis()
                    settings.lastResult = summary
                }
                TransferStatus.state.value = TransferStatus.State(result = "$kind finished: $summary")
                logged?.let { notifyDone(it) }
                Result.success()
            } catch (e: CancellationException) {
                TransferStatus.state.value = TransferStatus.State(result = "$kind cancelled")
                logRun(e, null, null)
                throw e
            } catch (e: Exception) {
                val msg = "$kind failed: ${e.message ?: e.javaClass.simpleName}"
                if (!restore) settings.lastResult = msg
                logRun(e, null, null)
                TransferStatus.state.value = TransferStatus.State(result = msg)
                // the NAS may simply be unreachable (away from home Wi-Fi): try again later
                if (runAttemptCount < 3) Result.retry() else Result.failure()
            }
        }
        // the photo trigger fires once, so queue the next one when this run is finished for good
        if (inputData.getBoolean(KEY_TRIGGER, false) && result != Result.retry()) {
            scheduleTrigger(applicationContext, settings, append = true)
        }
        return result
    }

    private fun appVersion(): String = runCatching {
        applicationContext.packageManager.getPackageInfo(applicationContext.packageName, 0).versionName
    }.getOrNull() ?: ""

    /** A normal (not ongoing) notification that says what the finished backup copied. */
    private fun notifyDone(r: RunRecord) {
        runCatching {
            val nm = notifications
            if (nm.getNotificationChannel(DONE_CHANNEL) == null) {
                nm.createNotificationChannel(
                    NotificationChannel(DONE_CHANNEL, "Backup finished", NotificationManager.IMPORTANCE_LOW)
                )
            }
            val open = PendingIntent.getActivity(
                applicationContext, 0, Intent(applicationContext, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE
            )
            val n = NotificationCompat.Builder(applicationContext, DONE_CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_upload_done)
                .setContentTitle(if (r.result == Outcome.ERRORS) "Backup finished with errors" else "Backup finished")
                .setContentText(BackupHistory.notificationText(r))
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            nm.notify(DONE_NOTIF_ID, n)
        }
    }

    private fun info(title: String, done: Int, total: Int): ForegroundInfo {
        val nm = notifications
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL, "Backup progress", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val open = PendingIntent.getActivity(
            applicationContext, 0, Intent(applicationContext, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(applicationContext, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle(title)
            .setContentText(if (total > 0) "$done of $total files" else "")
            .setProgress(total, done, total == 0)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(open)
            .build()
        return ForegroundInfo(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    }

    companion object {
        const val KEY_MODE = "mode"
        const val KEY_DEVICE = "device"
        const val KEY_DEST = "dest"
        const val KEY_TRIGGER = "trigger"
        const val KEY_SOURCE = "source"
        private const val TRIGGER = "photo_trigger"
        const val MODE_BACKUP = "backup"
        const val MODE_RESTORE = "restore"
        private const val CHANNEL = "transfer"
        private const val NOTIF_ID = 42
        private const val DONE_NOTIF_ID = 43
        private const val DONE_CHANNEL = "done"
        private const val UNIQUE = "transfer"
        private const val PERIODIC = "auto_backup"

        private fun start(ctx: Context, data: Data) {
            if (Demo.on) return
            val req = OneTimeWorkRequestBuilder<TransferWorker>()
                .setInputData(data)
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .build()
            WorkManager.getInstance(ctx).enqueueUniqueWork(UNIQUE, ExistingWorkPolicy.KEEP, req)
        }

        fun backupNow(ctx: Context) = start(ctx, workDataOf(KEY_MODE to MODE_BACKUP, KEY_SOURCE to Trigger.MANUAL))

        fun restore(ctx: Context, device: String, dest: String?) =
            start(ctx, workDataOf(KEY_MODE to MODE_RESTORE, KEY_DEVICE to device, KEY_DEST to dest))

        fun cancel(ctx: Context) {
            if (Demo.on) { Demo.cancel(); return }
            WorkManager.getInstance(ctx).cancelUniqueWork(UNIQUE)
        }

        /** Starts a backup a couple of minutes after new photos or videos appear on the phone. */
        private fun scheduleTrigger(ctx: Context, s: Settings, append: Boolean) {
            if (Demo.on) return
            if (!s.auto) return
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(if (s.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
                .setRequiresCharging(s.charging)
                .addContentUriTrigger(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true)
                .addContentUriTrigger(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, true)
                .setTriggerContentUpdateDelay(2, TimeUnit.MINUTES)
                .setTriggerContentMaxDelay(15, TimeUnit.MINUTES)
                .build()
            val req = OneTimeWorkRequestBuilder<TransferWorker>()
                .setConstraints(constraints)
                .setInputData(workDataOf(KEY_MODE to MODE_BACKUP, KEY_TRIGGER to true, KEY_SOURCE to Trigger.PHOTOS))
                .build()
            WorkManager.getInstance(ctx).enqueueUniqueWork(
                TRIGGER,
                if (append) ExistingWorkPolicy.APPEND_OR_REPLACE else ExistingWorkPolicy.KEEP,
                req
            )
        }

        /** Applies the automatic-backup switches from settings. */
        fun schedule(ctx: Context, s: Settings) {
            if (Demo.on) return
            val wm = WorkManager.getInstance(ctx)
            if (!s.auto) {
                wm.cancelUniqueWork(PERIODIC)
                wm.cancelUniqueWork(TRIGGER)
                return
            }
            scheduleTrigger(ctx, s, append = false)
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(if (s.wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
                .setRequiresCharging(s.charging)
                .build()
            val req = PeriodicWorkRequestBuilder<TransferWorker>(1, TimeUnit.DAYS)
                .setConstraints(constraints)
                .setInputData(workDataOf(KEY_MODE to MODE_BACKUP, KEY_SOURCE to Trigger.DAILY))
                .build()
            wm.enqueueUniquePeriodicWork(PERIODIC, ExistingPeriodicWorkPolicy.UPDATE, req)
        }
    }
}
