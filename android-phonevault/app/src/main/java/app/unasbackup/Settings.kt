package app.unasbackup

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Encrypts the NAS password with a key that never leaves the Android Keystore. */
object Crypto {
    private const val ALIAS = "backup_key"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(
                ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        return gen.generateKey()
    }

    fun encrypt(plain: String): String {
        if (plain.isEmpty()) return ""
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        return Base64.encodeToString(c.iv + c.doFinal(plain.toByteArray()), Base64.NO_WRAP)
    }

    fun decrypt(stored: String): String {
        if (stored.isEmpty()) return ""
        return try {
            val raw = Base64.decode(stored, Base64.NO_WRAP)
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
            String(c.doFinal(raw, 12, raw.size - 12))
        } catch (e: Exception) {
            ""
        }
    }
}

data class ServerConfig(
    val host: String,
    val share: String,
    val user: String,
    val password: String,
    val domain: String,
    val base: String,
    val altHost: String = "",
)

class Settings(context: Context) {
    private val p = context.applicationContext.getSharedPreferences("settings", Context.MODE_PRIVATE)

    var host: String
        get() = p.getString("host", "") ?: ""
        set(v) = p.edit().putString("host", v.trim()).apply()

    /** Address used when away from home (VPN IP or DDNS name). Tried after [host]. */
    var altHost: String
        get() = p.getString("altHost", "") ?: ""
        set(v) = p.edit().putString("altHost", v.trim()).apply()

    /** UniFi Drive exposes every user's personal drive as the share "Personal-Drive" for that login. */
    var share: String
        get() = (p.getString("share", "") ?: "").ifBlank { "Personal-Drive" }
        set(v) = p.edit().putString("share", v.trim()).apply()

    var user: String
        get() = p.getString("user", "") ?: ""
        set(v) = p.edit().putString("user", v.trim()).apply()

    var password: String
        get() = Crypto.decrypt(p.getString("pw", "") ?: "")
        set(v) = p.edit().putString("pw", Crypto.encrypt(v)).apply()

    var domain: String
        get() = p.getString("domain", "") ?: ""
        set(v) = p.edit().putString("domain", v.trim()).apply()

    var base: String
        get() = p.getString("base", "PhoneBackup") ?: "PhoneBackup"
        set(v) = p.edit().putString("base", v.trim().ifEmpty { "PhoneBackup" }).apply()

    var device: String
        get() = p.getString("device", null) ?: cleanName(Build.MODEL ?: "Phone")
        set(v) = p.edit().putString("device", v.trim()).apply()

    /** Demo mode flag (sample data, no NAS). Never touches the saved login. */
    var demo: Boolean
        get() = p.getBoolean("demo", false)
        set(v) = p.edit().putBoolean("demo", v).apply()

    var photos: Boolean
        get() = p.getBoolean("photos", true)
        set(v) = p.edit().putBoolean("photos", v).apply()
    var videos: Boolean
        get() = p.getBoolean("videos", true)
        set(v) = p.edit().putBoolean("videos", v).apply()
    var audio: Boolean
        get() = p.getBoolean("audio", false)
        set(v) = p.edit().putBoolean("audio", v).apply()
    var contacts: Boolean
        get() = p.getBoolean("contacts", true)
        set(v) = p.edit().putBoolean("contacts", v).apply()

    /** Last count of what is on the NAS, see [BackupStats]. */
    var stats: String
        get() = p.getString("stats", "") ?: ""
        set(v) = p.edit().putString("stats", v).apply()

    /** "total,free" bytes of the NAS drive from the last count. */
    var space: String
        get() = p.getString("space", "") ?: ""
        set(v) = p.edit().putString("space", v).apply()

    var folders: Set<String>
        get() = p.getStringSet("folders", emptySet()) ?: emptySet()
        set(v) = p.edit().putStringSet("folders", v).apply()

    var auto: Boolean
        get() = p.getBoolean("auto", false)
        set(v) = p.edit().putBoolean("auto", v).apply()
    var wifiOnly: Boolean
        get() = p.getBoolean("wifiOnly", true)
        set(v) = p.edit().putBoolean("wifiOnly", v).apply()
    var charging: Boolean
        get() = p.getBoolean("charging", false)
        set(v) = p.edit().putBoolean("charging", v).apply()

    /** Ask for fingerprint, face or phone PIN when the app is opened. */
    var lock: Boolean
        get() = p.getBoolean("lock", true)
        set(v) = p.edit().putBoolean("lock", v).apply()

    var lastResult: String
        get() = p.getString("lastResult", "") ?: ""
        set(v) = p.edit().putString("lastResult", v).apply()
    var lastTime: Long
        get() = p.getLong("lastTime", 0L)
        set(v) = p.edit().putLong("lastTime", v).apply()

    fun isConfigured() = host.isNotBlank() && share.isNotBlank() && user.isNotBlank() && password.isNotBlank()

    fun config() = ServerConfig(host, share, user, password, domain, base, altHost)
}
