package app.unasbackup

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import androidx.documentfile.provider.DocumentFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

class RestoreSummary(val restored: Int, val skipped: Int, val failed: Int, val note: String) {
    override fun toString(): String = buildString {
        append("$restored restored, $skipped already on phone")
        if (failed > 0) append(", $failed failed")
        if (note.isNotEmpty()) append(". $note")
    }
}

/** Puts a device's backup back onto the phone: media into the gallery, folders into a chosen folder. */
class RestoreEngine(
    private val ctx: Context,
    private val settings: Settings,
    private val device: String,
    private val folderDest: Uri?,
    private val report: (Progress) -> Unit,
) {
    private val resolver = ctx.contentResolver
    private val root = rp(settings.base, device)

    private class Job(val kind: Int, val rel: String, val remotePath: String, val size: Long)

    suspend fun run(): RestoreSummary = withContext(Dispatchers.IO) {
        check(!Demo.on) { "Demo mode never restores" }
        report(Progress("Connecting to NAS", settings.host, 0, 0))
        SmbRemote(settings.config()).use { remote ->
            val jobs = mutableListOf<Job>()
            val mediaDir = "$root\\media"
            val foldersDir = "$root\\folders"
            val contactsFile = "$root\\contacts\\contacts.vcf"
            if (remote.exists(mediaDir)) {
                remote.walk(mediaDir).forEach { (rel, e) -> jobs += Job(MEDIA, rel, "$mediaDir\\$rel", e.size) }
            }
            var note = ""
            if (remote.exists(foldersDir)) {
                if (folderDest != null) {
                    remote.walk(foldersDir).forEach { (rel, e) -> jobs += Job(FOLDER, rel, "$foldersDir\\$rel", e.size) }
                } else {
                    note = "Backed-up folders were not restored because no destination folder was chosen."
                }
            }
            val hasContacts = remote.exists("$root\\contacts")

            var restored = 0
            var skipped = 0
            var failed = 0
            for ((i, job) in jobs.withIndex()) {
                currentCoroutineContext().ensureActive()
                report(Progress("Restoring", job.rel.substringAfterLast('\\'), i, jobs.size))
                try {
                    val did = if (job.kind == MEDIA) restoreMedia(remote, job) else restoreFolderFile(remote, job)
                    if (did) restored++ else skipped++
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    failed++
                }
            }
            if (hasContacts) {
                try {
                    saveToDownloads(remote, contactsFile, "homevault-contacts.vcf", "text/x-vcard")
                    note = (note + " Contacts saved to Downloads/homevault-contacts.vcf: open it to import.").trim()
                } catch (_: Exception) {
                }
            }
            report(Progress("Done", "", jobs.size, jobs.size))
            RestoreSummary(restored, skipped, failed, note)
        }
    }

    private fun restoreMedia(remote: SmbRemote, job: Job): Boolean {
        val parts = job.rel.split('\\')
        val name = parts.last()
        val dir = parts.dropLast(1).joinToString("/")
        val mime = guessMime(name)
        val (collection, fallbackDir) = when {
            mime.startsWith("image/") -> MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_PICTURES
            mime.startsWith("video/") -> MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MOVIES
            mime.startsWith("audio/") -> MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_MUSIC
            else -> MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) to Environment.DIRECTORY_DOWNLOADS
        }
        val relPath = if (dir.isEmpty()) "$fallbackDir/" else "$dir/"
        if (existsInMediaStore(collection, name, relPath)) return false

        fun insert(path: String): Uri? {
            val v = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, path)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            return resolver.insert(collection, v)
        }

        val uri = try {
            insert(relPath)
        } catch (_: IllegalArgumentException) {
            // original folder not allowed for this media type: keep it under a "Restored" folder
            insert("$fallbackDir/Restored/$relPath")
        } ?: throw IllegalStateException("MediaStore insert failed")

        try {
            resolver.openOutputStream(uri)!!.use { remote.download(job.remotePath, it) }
            val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
        } catch (e: Exception) {
            resolver.delete(uri, null, null)
            throw e
        }
        return true
    }

    private fun existsInMediaStore(collection: Uri, name: String, relPath: String): Boolean {
        resolver.query(
            collection, arrayOf(MediaStore.MediaColumns._ID),
            "${MediaStore.MediaColumns.DISPLAY_NAME}=? AND ${MediaStore.MediaColumns.RELATIVE_PATH}=?",
            arrayOf(name, relPath), null
        )?.use { return it.moveToFirst() }
        return false
    }

    private fun restoreFolderFile(remote: SmbRemote, job: Job): Boolean {
        val parts = job.rel.split('\\')
        var dir = DocumentFile.fromTreeUri(ctx, folderDest!!) ?: throw IllegalStateException("bad destination")
        for (seg in parts.dropLast(1)) {
            dir = dir.findFile(seg)?.takeIf { it.isDirectory } ?: dir.createDirectory(seg)
                ?: throw IllegalStateException("cannot create $seg")
        }
        val name = parts.last()
        val existing = dir.findFile(name)
        if (existing != null && existing.length() == job.size) return false
        // Never delete or replace a file that is already on the phone: a different file with the
        // same name is kept, and the restored copy is saved next to it as "name (2).ext".
        var target = name
        if (existing != null) {
            for (n in versionNames(name).drop(1)) {
                val other = dir.findFile(n)
                if (other == null) { target = n; break }
                if (other.length() == job.size) return false
            }
        }
        val file = dir.createFile(guessMime(target), target) ?: throw IllegalStateException("cannot create $target")
        try {
            resolver.openOutputStream(file.uri)!!.use { remote.download(job.remotePath, it) }
        } catch (e: Exception) {
            file.delete()
            throw e
        }
        return true
    }

    private fun saveToDownloads(remote: SmbRemote, path: String, name: String, mime: String) {
        val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val v = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/")
        }
        val uri = resolver.insert(collection, v) ?: throw IllegalStateException("cannot save $name")
        resolver.openOutputStream(uri)!!.use { remote.download(path, it) }
    }

    private companion object {
        const val MEDIA = 0
        const val FOLDER = 1
    }
}
