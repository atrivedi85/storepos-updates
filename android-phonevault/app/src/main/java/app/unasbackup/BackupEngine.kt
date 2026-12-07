package app.unasbackup

import android.content.Context
import android.net.Uri
import android.provider.ContactsContract
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.content.ContentUris
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.File
import java.io.InputStream

/** "IMG_1.jpg", "IMG_1 (2).jpg", "IMG_1 (3).jpg", ... */
internal fun versionNames(name: String): Sequence<String> {
    val dot = name.lastIndexOf('.')
    val base = if (dot > 0) name.substring(0, dot) else name
    val ext = if (dot > 0) name.substring(dot) else ""
    return sequenceOf(name) + generateSequence(2) { it + 1 }.map { "$base ($it)$ext" }
}

class BackupSummary(
    val uploaded: Int, val skipped: Int, val failed: Int, val firstError: String?,
    /** Files and bytes uploaded per category (Photos, Videos, Audio, Contacts, Folders). */
    val cats: Map<String, CatCount> = emptyMap(),
) {
    val bytes: Long get() = cats.values.sumOf { it.bytes }

    override fun toString(): String = buildString {
        append("$uploaded uploaded, $skipped already backed up")
        if (failed > 0) append(", $failed failed")
        if (firstError != null) append(" ($firstError)")
    }
}

/**
 * Copies photos, videos, audio, contacts and chosen folders to this user's drive.
 * Incremental and stateless: a file is skipped when the NAS already holds the same name and size,
 * so a freshly installed app on a new phone carries on where the old one stopped.
 */
class BackupEngine(
    private val ctx: Context,
    private val settings: Settings,
    private val report: (Progress) -> Unit,
    /** Called once inside the NAS session when the run ends (finished, failed or cancelled; error is null on success). */
    private val onFinish: ((SmbRemote, String, Throwable?) -> Unit)? = null,
) {
    /** What this run has copied so far; still readable after a failure or cancel. */
    val tally = Tally()

    private class CountingInput(i: InputStream) : java.io.FilterInputStream(i) {
        var count = 0L
        override fun read(): Int = super.read().also { if (it >= 0) count++ }
        override fun read(b: ByteArray, off: Int, len: Int): Int = super.read(b, off, len).also { if (it > 0) count += it }
    }

    private class Item(val cat: String, val remoteDir: String, val name: String, val size: Long, val open: () -> InputStream?)

    private val resolver = ctx.contentResolver
    private val root = rp(settings.base, settings.device)

    suspend fun run(): BackupSummary = withContext(Dispatchers.IO) {
        check(!Demo.on) { "Demo mode never backs up" }
        report(Progress("Connecting to NAS", settings.host, 0, 0))
        SmbRemote(settings.config()).use { remote ->
          var err: Throwable? = null
          try {
            report(Progress("Scanning phone", "", 0, 0))
            val items = collect()
            if (settings.contacts) backupContacts(remote)

            val dirCache = HashMap<String, MutableMap<String, Long>>()
            var streak = 0

            for ((i, item) in items.withIndex()) {
                currentCoroutineContext().ensureActive()
                report(Progress("Backing up", item.name, i, items.size))
                try {
                    val existing = dirCache.getOrPut(item.remoteDir) {
                        remote.mkdirs(item.remoteDir)
                        remote.list(item.remoteDir).filter { !it.isDir }
                            .associateTo(HashMap()) { it.name to it.size }
                    }
                    // Never overwrite or remove a file already on the NAS. Files deleted from the
                    // phone stay in the backup, and a different file that reuses an old name
                    // (e.g. camera numbering restarted, or an edited photo) is saved as "name (2).ext".
                    val names = versionNames(item.name)
                    if (item.size > 0 && names.takeWhile { existing.containsKey(it) }.any { existing[it] == item.size }) {
                        tally.skipped++
                        streak = 0
                        continue
                    }
                    val target = names.first { !existing.containsKey(it) }
                    val input = item.open() ?: throw IllegalStateException("cannot open ${item.name}")
                    val path = "${item.remoteDir}\\$target"
                    // upload under a temporary name first, so an interrupted upload never
                    // leaves a broken file under the real name
                    val temp = "$path.part"
                    try {
                        remote.delete(temp)
                        val counted = CountingInput(input)
                        counted.use { remote.upload(temp, it) }
                        remote.renameNoReplace(temp, path)
                        tally.add(item.cat, counted.count)
                    } catch (e: Exception) {
                        remote.delete(temp)
                        throw e
                    }
                    existing[target] = item.size
                    streak = 0
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    tally.failed++
                    streak++
                    if (tally.firstError == null) tally.firstError = e.message ?: e.javaClass.simpleName
                    if (streak >= 5) throw IllegalStateException("Too many errors in a row: ${tally.firstError}")
                }
            }
            report(Progress("Counting backup size", "", items.size, items.size))
            runCatching { settings.stats = BackupStats.encode(BackupStats.compute(remote, root)) }
            report(Progress("Done", "", items.size, items.size))
            BackupSummary(tally.itemsUploaded, tally.skipped, tally.failed, tally.firstError, tally.cats())
          } catch (t: Throwable) {
              err = t
              throw t
          } finally {
              // write the history line to the NAS in this same session; never let that fail the backup
              runCatching { onFinish?.invoke(remote, root, err) }
          }
        }
    }

    private fun collect(): List<Item> {
        val items = mutableListOf<Item>()
        if (settings.photos) items += media(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, "Photos")
        if (settings.videos) items += media(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, false, "Videos")
        if (settings.audio) items += media(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, false, "Audio")
        for (f in settings.folders) items += tree(Uri.parse(f))
        return items
    }

    private fun media(collection: Uri, isImage: Boolean, cat: String): List<Item> {
        val out = mutableListOf<Item>()
        val proj = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.DISPLAY_NAME,
            MediaStore.MediaColumns.RELATIVE_PATH,
            MediaStore.MediaColumns.SIZE,
        )
        try {
            resolver.query(collection, proj, null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val name = c.getString(1) ?: continue
                    val rel = c.getString(2) ?: ""
                    val uri = ContentUris.withAppendedId(collection, c.getLong(0))
                    out += Item(cat, rp(root, "media", rel), cleanName(name), c.getLong(3)) { openMedia(uri, isImage) }
                }
            }
        } catch (_: SecurityException) {
            // permission for this category was not granted: skip it
        }
        return out
    }

    private fun openMedia(uri: Uri, isImage: Boolean): InputStream? {
        if (isImage) {
            // asks for the original so GPS tags in the EXIF data are kept (needs ACCESS_MEDIA_LOCATION)
            try {
                return resolver.openInputStream(MediaStore.setRequireOriginal(uri))
            } catch (_: Exception) {
            }
        }
        return resolver.openInputStream(uri)
    }

    private fun tree(treeUri: Uri): List<Item> {
        val out = mutableListOf<Item>()
        val rootId = DocumentsContract.getTreeDocumentId(treeUri)
        val label = rootId.substringAfter(':').substringAfterLast('/').ifEmpty { "folder" }

        fun walk(docId: String, rel: String) {
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
            val cols = arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE,
                DocumentsContract.Document.COLUMN_SIZE,
            )
            class Child(val id: String, val name: String, val dir: Boolean, val size: Long)

            val list = mutableListOf<Child>()
            try {
                resolver.query(children, cols, null, null, null)?.use { c ->
                    while (c.moveToNext()) {
                        list += Child(
                            c.getString(0), c.getString(1) ?: continue,
                            c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR, c.getLong(3)
                        )
                    }
                }
            } catch (_: Exception) {
                return
            }
            for (ch in list) {
                if (ch.dir) {
                    walk(ch.id, "$rel/${ch.name}")
                } else {
                    val docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, ch.id)
                    out += Item("Folders", rp(root, "folders", label, rel), cleanName(ch.name), ch.size) {
                        resolver.openInputStream(docUri)
                    }
                }
            }
        }
        walk(rootId, "")
        return out
    }

    private fun backupContacts(remote: SmbRemote) {
        try {
            val keys = mutableListOf<String>()
            resolver.query(
                ContactsContract.Contacts.CONTENT_URI,
                arrayOf(ContactsContract.Contacts.LOOKUP_KEY), null, null, null
            )?.use { c -> while (c.moveToNext()) c.getString(0)?.let { keys += it } }
            if (keys.isEmpty()) return

            val tmp = File(ctx.cacheDir, "contacts.vcf")
            tmp.outputStream().use { out ->
                for (chunk in keys.chunked(100)) {
                    val uri = Uri.withAppendedPath(
                        ContactsContract.Contacts.CONTENT_MULTI_VCARD_URI,
                        Uri.encode(chunk.joinToString(":"))
                    )
                    resolver.openInputStream(uri)?.use { it.copyTo(out) }
                }
            }
            val dir = rp(root, "contacts")
            remote.mkdirs(dir)
            // contacts.vcf is always the latest copy (used by Restore). A dated copy is also kept
            // in contacts\history so contacts later deleted from the phone are never lost.
            tmp.inputStream().use { remote.upload("$dir\\contacts.vcf.part", it) }
            remote.rename("$dir\\contacts.vcf.part", "$dir\\contacts.vcf", replace = true)
            // History copies are NEVER overwritten or deleted: a new phone that starts with only a few
            // contacts (set up without a restore) must not replace the old phone's full list. A copy
            // is only skipped when the newest one already holds exactly the same contacts (same size).
            val history = "$dir\\history"
            remote.mkdirs(history)
            val old = remote.list(history).filter { !it.isDir && it.name.endsWith(".vcf") }
            val newest = old.maxByOrNull { it.name }
            val contactBytes = tmp.length()
            if (newest == null || newest.size != contactBytes) {
                val stamp = java.text.SimpleDateFormat("yyyy-MM-dd_HHmm", java.util.Locale.US).format(java.util.Date())
                val taken = old.map { it.name }.toSet()
                val name = versionNames("contacts-$stamp.vcf").first { it !in taken }
                tmp.inputStream().use { remote.upload("$history\\$name.part", it) }
                remote.renameNoReplace("$history\\$name.part", "$history\\$name")
                tally.add("Contacts", contactBytes)
            }
            tmp.delete()
        } catch (_: SecurityException) {
            // contacts permission not granted
        }
    }
}
