package app.unasbackup

class CatStat(val count: Int, val bytes: Long)

/** How much of this phone's backup is on the NAS, counted from the NAS itself. */
object BackupStats {
    val order = listOf("Photos", "Videos", "Audio", "Folders", "Contacts", "Other")

    fun compute(remote: SmbRemote, root: String): Map<String, CatStat> {
        if (Demo.on) return Demo.stats
        if (!remote.exists(root)) return emptyMap()
        val counts = HashMap<String, Int>()
        val bytes = HashMap<String, Long>()
        for ((rel, entry) in remote.walk(root)) {
            val parts = rel.split('\\')
            val cat = when (parts[0]) {
                "media" -> {
                    val mime = guessMime(parts.last())
                    when {
                        mime.startsWith("image/") -> "Photos"
                        mime.startsWith("video/") -> "Videos"
                        mime.startsWith("audio/") -> "Audio"
                        else -> "Other"
                    }
                }
                "folders" -> "Folders"
                "contacts" -> "Contacts"
                else -> "Other"
            }
            counts[cat] = (counts[cat] ?: 0) + 1
            bytes[cat] = (bytes[cat] ?: 0L) + entry.size
        }
        return order.filter { counts.containsKey(it) }.associateWith { CatStat(counts[it]!!, bytes[it]!!) }
    }

    fun encode(m: Map<String, CatStat>): String = m.entries.joinToString("|") { "${it.key},${it.value.count},${it.value.bytes}" }

    fun decode(s: String): Map<String, CatStat> {
        if (s.isBlank()) return emptyMap()
        val out = LinkedHashMap<String, CatStat>()
        for (part in s.split('|')) {
            val f = part.split(',')
            if (f.size == 3) out[f[0]] = CatStat(f[1].toIntOrNull() ?: 0, f[2].toLongOrNull() ?: 0L)
        }
        return out
    }
}
