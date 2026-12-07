package app.unasbackup

import android.webkit.MimeTypeMap
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex

private val badChars = Regex("[\\\\/:*?\"<>|]")

/** Makes a single file or folder name safe for SMB. */
fun cleanName(s: String): String = s.replace(badChars, "_").trim().trimEnd('.').ifEmpty { "_" }

/** Builds an SMB path (backslash separated) from parts that may themselves contain slashes. */
fun rp(vararg parts: String): String = parts
    .flatMap { it.split('/', '\\') }
    .filter { it.isNotBlank() && it != "." && it != ".." }
    .joinToString("\\") { cleanName(it) }

private val extraMime = mapOf(
    "heic" to "image/heic",
    "heif" to "image/heif",
    "dng" to "image/x-adobe-dng",
    "opus" to "audio/ogg",
)

fun guessMime(name: String): String {
    val ext = name.substringAfterLast('.', "").lowercase()
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
        ?: extraMime[ext]
        ?: "application/octet-stream"
}

class Progress(val title: String, val detail: String, val done: Int, val total: Int)

/** Process-wide progress shown by the UI while a worker runs. */
object TransferStatus {
    data class State(
        val running: Boolean = false,
        val kind: String = "",
        val title: String = "",
        val detail: String = "",
        val done: Int = 0,
        val total: Int = 0,
        val result: String = "",
    )

    val state = MutableStateFlow(State())

    /** Only one backup or restore runs at a time. */
    val lock = Mutex()
}
