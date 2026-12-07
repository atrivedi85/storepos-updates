package app.unasbackup

import com.hierynomus.msdtyp.AccessMask
import com.hierynomus.msfscc.FileAttributes
import com.hierynomus.mssmb2.SMB2CreateDisposition
import com.hierynomus.mssmb2.SMB2CreateOptions
import com.hierynomus.mssmb2.SMB2ShareAccess
import com.hierynomus.smbj.SMBClient
import com.hierynomus.smbj.SmbConfig
import com.hierynomus.smbj.auth.AuthenticationContext
import com.hierynomus.smbj.connection.Connection
import com.hierynomus.smbj.session.Session
import com.hierynomus.smbj.share.DiskShare
import java.io.Closeable
import java.io.InputStream
import java.io.OutputStream
import java.util.EnumSet
import java.util.concurrent.TimeUnit

data class RemoteEntry(val name: String, val size: Long, val isDir: Boolean)

/** Thin wrapper over smbj for one user's share. Paths are backslash separated and relative to the share. */
class SmbRemote(cfg: ServerConfig) : Closeable {
    init { check(!Demo.on) { "Demo mode never connects to a NAS" } }

    private val client = SMBClient(
        SmbConfig.builder()
            .withTimeout(60, TimeUnit.SECONDS)
            .withSoTimeout(120, TimeUnit.SECONDS)
            .build()
    )
    private val connection: Connection
    private val session: Session
    private val share: DiskShare

    init {
        // home address first, then the "away" address (VPN / DDNS name) when not on the home network
        val problems = mutableListOf<String>()
        var conn: Connection? = null
        for (h in listOf(cfg.host, cfg.altHost).filter { it.isNotBlank() }) {
            // a name (UNAS-Pro, nas.local) is turned into an IP address first; an IP is used as typed
            val target = HostResolver.resolve(h)
            if (target == null) {
                problems += "$h: no device with this name was found on your network (try its IP address)"
                continue
            }
            try {
                // fail fast when this address is not reachable from the current network
                java.net.Socket().use { it.connect(java.net.InetSocketAddress(target, 445), 5000) }
            } catch (e: Exception) {
                problems += "$h: SMB port 445 not reachable (${e.javaClass.simpleName}: ${e.message})"
                continue
            }
            try {
                conn = client.connect(target)
                break
            } catch (e: Exception) {
                problems += "$h: SMB connect failed (${e.javaClass.simpleName}: ${e.message})"
            }
        }
        if (conn == null) {
            runCatching { client.close() }
            throw IllegalStateException(problems.joinToString("; ").ifEmpty { "No NAS address set" })
        }
        connection = conn
        try {
            val auth = AuthenticationContext(cfg.user, cfg.password.toCharArray(), cfg.domain.ifBlank { null })
            session = connection.authenticate(auth)
        } catch (e: Exception) {
            runCatching { client.close() }
            throw IllegalStateException("Reached the NAS but login failed (${e.javaClass.simpleName}: ${e.message})")
        }
        try {
            share = session.connectShare(cfg.share) as DiskShare
        } catch (e: Exception) {
            runCatching { client.close() }
            throw IllegalStateException("Logged in, but drive \"${cfg.share}\" could not be opened (${e.javaClass.simpleName}: ${e.message})")
        }
    }

    /** Total and free bytes of the drive, or null when the NAS does not report them. */
    fun space(): Pair<Long, Long>? = runCatching {
        val i = share.shareInformation
        i.totalSpace to i.freeSpace
    }.getOrNull()?.takeIf { it.first > 0 }

    fun exists(path: String): Boolean = share.folderExists(path)

    fun mkdirs(path: String) {
        var cur = ""
        for (seg in path.split('\\').filter { it.isNotEmpty() }) {
            cur = if (cur.isEmpty()) seg else "$cur\\$seg"
            if (!share.folderExists(cur)) share.mkdir(cur)
        }
    }

    fun list(path: String): List<RemoteEntry> =
        share.list(path)
            .filter { it.fileName != "." && it.fileName != ".." }
            .map {
                RemoteEntry(
                    it.fileName,
                    it.endOfFile,
                    (it.fileAttributes and FileAttributes.FILE_ATTRIBUTE_DIRECTORY.value) != 0L
                )
            }

    fun upload(path: String, input: InputStream) {
        share.openFile(
            path,
            EnumSet.of(AccessMask.GENERIC_WRITE),
            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
            EnumSet.of(SMB2ShareAccess.FILE_SHARE_READ),
            SMB2CreateDisposition.FILE_OVERWRITE_IF,
            EnumSet.noneOf(SMB2CreateOptions::class.java)
        ).use { f ->
            f.outputStream.use { out -> input.copyTo(out, 256 * 1024) }
        }
    }

    /**
     * Adds [bytes] to the end of a file (creating it when missing). Nothing already in the file is
     * touched. When the file is new or empty, [headerIfNew] is written first.
     */
    fun append(path: String, bytes: ByteArray, headerIfNew: ByteArray? = null) {
        share.openFile(
            path,
            EnumSet.of(AccessMask.GENERIC_READ, AccessMask.GENERIC_WRITE),
            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
            EnumSet.of(SMB2ShareAccess.FILE_SHARE_READ),
            SMB2CreateDisposition.FILE_OPEN_IF,
            EnumSet.noneOf(SMB2CreateOptions::class.java)
        ).use { f ->
            val end = f.fileInformation.standardInformation.endOfFile
            val data = if (end == 0L && headerIfNew != null) headerIfNew + bytes else bytes
            f.write(data, end, 0, data.size)
        }
    }

    fun download(path: String, out: OutputStream) {
        share.openFile(
            path,
            EnumSet.of(AccessMask.GENERIC_READ),
            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
            SMB2ShareAccess.ALL,
            SMB2CreateDisposition.FILE_OPEN,
            EnumSet.noneOf(SMB2CreateOptions::class.java)
        ).use { f ->
            f.inputStream.use { it.copyTo(out, 256 * 1024) }
        }
    }

    fun delete(path: String) {
        runCatching { share.rm(path) }
    }

    /** Renames a file on the share. With replace = false it fails if [to] already exists. */
    fun rename(from: String, to: String, replace: Boolean) {
        share.openFile(
            from,
            EnumSet.of(AccessMask.DELETE, AccessMask.GENERIC_WRITE),
            EnumSet.of(FileAttributes.FILE_ATTRIBUTE_NORMAL),
            SMB2ShareAccess.ALL,
            SMB2CreateDisposition.FILE_OPEN,
            EnumSet.noneOf(SMB2CreateOptions::class.java)
        ).use { it.rename(to, replace) }
    }

    fun renameNoReplace(from: String, to: String) = rename(from, to, replace = false)

    /** Every file below [path], with its path relative to [path]. */
    fun walk(path: String, rel: String = ""): List<Pair<String, RemoteEntry>> {
        val out = mutableListOf<Pair<String, RemoteEntry>>()
        for (e in list(path)) {
            val childRel = if (rel.isEmpty()) e.name else "$rel\\${e.name}"
            if (e.isDir) out += walk("$path\\${e.name}", childRel) else out += childRel to e
        }
        return out
    }

    override fun close() {
        runCatching { session.close() }
        runCatching { client.close() }
    }
}
