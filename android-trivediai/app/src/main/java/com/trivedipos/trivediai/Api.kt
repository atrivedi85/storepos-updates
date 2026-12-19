package com.trivedipos.trivediai

import android.content.Context
import android.net.Uri
import android.webkit.CookieManager
import coil.ImageLoader
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * The connection to trivedipos.com. The app uses the same server as the website (cloud/src/ai.js, /api/tai/...).
 * Sign-in: the website's own sign-in page runs once in a WebView (SignIn in MainActivity); its session cookie stays in Android's
 * CookieManager and is sent with every request here. No password is ever seen or kept by this app.
 */
class ApiError(val status: Int, msg: String) : Exception(msg)

object Api {
    const val BASE = "https://trivedipos.com"
    private const val PIECE = 4 * 1024 * 1024
    var demo = false   // test builds only: screenshots without an account (see Demo.kt)

    private val auth = Interceptor { chain ->
        val cm = CookieManager.getInstance()
        val b = chain.request().newBuilder().header("x-ld", "1").header("User-Agent", "TrivediAI-Android/" + BuildConfig.VERSION_NAME)
        cm.getCookie(BASE)?.let { b.header("Cookie", it) }
        val r = chain.proceed(b.build())
        r.headers("Set-Cookie").forEach { cm.setCookie(BASE, it) }   // a renewed session is kept
        r
    }
    val http: OkHttpClient = OkHttpClient.Builder().addInterceptor(auth)
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).writeTimeout(120, TimeUnit.SECONDS).build()

    @Volatile private var loader: ImageLoader? = null
    fun images(ctx: Context): ImageLoader = loader ?: synchronized(this) { loader ?: ImageLoader.Builder(ctx.applicationContext).okHttpClient(http).crossfade(true).build().also { loader = it } }

    fun signedIn(): Boolean = (CookieManager.getInstance().getCookie(BASE) ?: "").contains("ld_s=")
    fun signOut() { CookieManager.getInstance().removeAllCookies(null); CookieManager.getInstance().flush() }
    fun cookie(): String = CookieManager.getInstance().getCookie(BASE) ?: ""

    private val JSON = "application/json".toMediaType()

    suspend fun get(path: String): JSONObject = call(Request.Builder().url("$BASE/api/tai/$path").get().build())
    suspend fun post(path: String, body: JSONObject = JSONObject()): JSONObject =
        call(Request.Builder().url("$BASE/api/tai/$path").post(body.toString().toRequestBody(JSON)).build())

    private suspend fun call(req: Request): JSONObject = withContext(Dispatchers.IO) {
        val r = try { http.newCall(req).execute() } catch (e: Exception) { throw ApiError(0, "No connection to trivedipos.com. Check the internet and try again.") }
        r.use {
            val txt = it.body?.string() ?: ""
            val j = try { JSONObject(txt) } catch (e: Exception) { JSONObject() }
            if (!it.isSuccessful || j.optString("error").isNotEmpty()) throw ApiError(it.code, j.optString("error").ifEmpty { if (it.code == 401) "Please sign in again." else "Error " + it.code })
            j
        }
    }

    /** Sends a file to the Mac in 4 MB pieces. path already has ?job=...&kind=... */
    suspend fun upload(ctx: Context, path: String, uri: Uri, name: String, onPct: (Int) -> Unit = {}) = withContext(Dispatchers.IO) {
        val total = ctx.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length }?.takeIf { it > 0 }
            ?: ctx.contentResolver.openInputStream(uri)!!.use { s -> var n = 0L; val b = ByteArray(65536); while (true) { val k = s.read(b); if (k < 0) break; n += k }; n }
        ctx.contentResolver.openInputStream(uri)!!.use { s -> sendPieces(path, name, total, onPct) { buf -> var got = 0; while (got < buf.size) { val k = s.read(buf, got, buf.size - got); if (k < 0) break; got += k }; got } }
    }
    suspend fun uploadBytes(path: String, bytes: ByteArray, name: String) = withContext(Dispatchers.IO) {
        var off = 0
        sendPieces(path, name, bytes.size.toLong(), {}) { buf -> val n = minOf(buf.size, bytes.size - off); System.arraycopy(bytes, off, buf, 0, n); off += n; n }
    }
    private fun sendPieces(path: String, name: String, total: Long, onPct: (Int) -> Unit, read: (ByteArray) -> Int) {
        var off = 0L
        val sep = if (path.contains('?')) "&" else "?"
        while (off < total) {
            val buf = ByteArray(minOf(PIECE.toLong(), total - off).toInt())
            val n = read(buf); if (n <= 0) break
            val body = (if (n == buf.size) buf else buf.copyOf(n)).toRequestBody("application/octet-stream".toMediaType())
            val url = "$BASE/api/tai/$path${sep}offset=$off&total=$total&name=" + Uri.encode(name)
            http.newCall(Request.Builder().url(url).post(body).build()).execute().use {
                if (!it.isSuccessful) { val j = try { JSONObject(it.body?.string() ?: "") } catch (e: Exception) { JSONObject() }; throw ApiError(it.code, j.optString("error").ifEmpty { "The upload stopped (" + it.code + ")." }) }
            }
            off += n; onPct((off * 100 / total).toInt())
        }
    }

    fun fileUrl(job: String, kind: String = "", dl: Boolean = false) = "$BASE/api/tai/file?job=" + Uri.encode(job) + (if (kind in listOf("source", "pdf", "preview", "previewHtml")) "&kind=$kind" else "") + (if (dl) "&dl=1" else "")
    /** Gets a file from trivedipos.com (a made document) with the sign-in. */
    suspend fun fetch(url: String): ByteArray = withContext(Dispatchers.IO) {
        val r = try { http.newCall(Request.Builder().url(url).get().build()).execute() } catch (e: Exception) { throw ApiError(0, "No connection to trivedipos.com. Check the internet and try again.") }
        r.use { if (!it.isSuccessful) throw ApiError(it.code, "The file could not be downloaded (" + it.code + ")."); it.body?.bytes() ?: ByteArray(0) }
    }
    fun brandUrl(kind: String, t: Long = 0) = "$BASE/api/tai/brand/file?kind=" + Uri.encode(kind) + (if (t > 0) "&t=$t" else "")
    fun codeView(job: String, kind: String, v: Int = 0) = "$BASE/api/tai/code/view?job=" + Uri.encode(job) + "&kind=" + kind + "&v=" + v
}
