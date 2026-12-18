package com.trivedipos.trivediai

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.util.Base64
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipInputStream

/** A picture for a chat question: big = base64 JPEG (at most 1600 px) sent to the picture reader; thumb = small data URL kept in the chat. */
class Pic(val name: String, val big: String, val thumb: String) { var uri: android.net.Uri? = null }   // uri: the photo itself, when he moves it on to Picture / Video
/** A file read into a chat question (the same as the website: the words are sent with the question). */
class Doc(val name: String, var kind: String, var text: String = "", var reading: Boolean = true, var cut: Boolean = false)
class ReadResult(val kind: String, val text: String, val pages: List<Pic> = emptyList(), val more: Boolean = false, val bytes: ByteArray? = null)

object Readers {
    const val DOC_MAX = 240000
    private val TXT = Regex("\\.(txt|md|markdown|csv|tsv|json|xml|html?|js|mjs|cjs|ts|tsx|jsx|py|css|scss|sql|ya?ml|log|ini|toml|cfg|conf|java|kt|swift|c|cc|cpp|h|hpp|cs|php|rb|go|rs|sh|bat|ps1|vb|r|m|pl|lua|dart|svg|rtf)$", RegexOption.IGNORE_CASE)
    val PIC = Regex("\\.(jpe?g|jfif|png|webp|heic|heif|avif|gif|bmp|tiff?)$", RegexOption.IGNORE_CASE)
    val VID = Regex("\\.(mp4|mov|m4v|webm|mkv|avi|3gp)$", RegexOption.IGNORE_CASE)
    val AUD = Regex("\\.(mp3|m4a|wav|aac|ogg|amr)$", RegexOption.IGNORE_CASE)
    private var pdfReady = false
    fun pdfInit(ctx: Context) { if (!pdfReady) { PDFBoxResourceLoader.init(ctx.applicationContext); pdfReady = true } }

    fun name(ctx: Context, uri: Uri): String {
        try { ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0)?.let { n -> if (n.isNotBlank()) return n } } } catch (e: Exception) { /* use the path */ }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "file"
    }
    fun type(ctx: Context, uri: Uri): String = ctx.contentResolver.getType(uri) ?: ""
    fun size(ctx: Context, uri: Uri): Long = try { ctx.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1 } catch (e: Exception) { -1 }
    fun isPic(ctx: Context, uri: Uri, n: String) = PIC.containsMatchIn(n) || type(ctx, uri).startsWith("image/")
    fun isVid(ctx: Context, uri: Uri, n: String) = VID.containsMatchIn(n) || type(ctx, uri).startsWith("video/")
    fun isAud(ctx: Context, uri: Uri, n: String) = AUD.containsMatchIn(n) || type(ctx, uri).startsWith("audio/")
    fun bytes(ctx: Context, uri: Uri): ByteArray = ctx.contentResolver.openInputStream(uri)!!.use { it.readBytes() }

    // ---- pictures ----
    fun bitmap(ctx: Context, uri: Uri): Bitmap {
        return if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, uri)) { d, info, _ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width; val h = info.size.height; val k = 3200.0 / maxOf(w, h)
            if (k < 1) d.setTargetSize(maxOf(1, (w * k).toInt()), maxOf(1, (h * k).toInt()))
        } else {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            ctx.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, o) }
            var s = 1; while (maxOf(o.outWidth, o.outHeight) / (s * 2) >= 1600) s *= 2
            ctx.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = s }) } ?: throw Exception("bad picture")
        }
    }
    private fun cut(src: Bitmap, max: Int, q: Int): String {
        val k = minOf(1.0, max.toDouble() / maxOf(src.width, src.height))
        val w = maxOf(1, (src.width * k).toInt()); val h = maxOf(1, (src.height * k).toInt())
        val out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        Canvas(out).apply { drawColor(Color.WHITE); drawBitmap(Bitmap.createScaledBitmap(src, w, h, true), 0f, 0f, null) }
        val bo = ByteArrayOutputStream(); out.compress(Bitmap.CompressFormat.JPEG, q, bo)
        return Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP)
    }
    fun shrunk(src: Bitmap, name: String) = Pic(name, cut(src, 1600, 85), "data:image/jpeg;base64," + cut(src, 360, 70))
    fun pic(ctx: Context, uri: Uri, name: String) = shrunk(bitmap(ctx, uri), name)

    /** Shows a data: URL picture from a saved chat (the small copies the chat keeps). */
    private val decoded = object : android.util.LruCache<String, Bitmap>(40) {}
    fun dataBitmap(url: String): Bitmap? {
        decoded.get(url)?.let { return it }
        return try { val b = Base64.decode(url.substringAfter("base64,"), Base64.DEFAULT); BitmapFactory.decodeByteArray(b, 0, b.size)?.also { decoded.put(url, it) } } catch (e: Exception) { null }
    }

    // ---- files read into a question: PDF, Word, Excel, PowerPoint, text and code ----
    fun read(ctx: Context, uri: Uri, n0: String, eyes: Boolean): ReadResult {
        val n = n0.lowercase(); val t = type(ctx, uri)
        if (n.endsWith(".pdf") || t == "application/pdf") return readPdf(ctx, bytes(ctx, uri), n0, eyes)
        if (n.endsWith(".docx") || n.endsWith(".xlsx") || n.endsWith(".pptx")) {
            val z = unzip(bytes(ctx, uri))
            if (n.endsWith(".docx")) return ReadResult("Word", unxml((z["word/document.xml"] ?: "").replace("</w:p>", "\n").replace("<w:tab/>", "\t").replace(Regex("<[^>]+>"), "")))
            if (n.endsWith(".pptx")) {
                val sb = StringBuilder()
                z.keys.filter { Regex("^ppt/slides/slide\\d+\\.xml$").matches(it) }.sortedBy { Regex("\\d+").find(it)!!.value.toInt() }.forEach { k ->
                    sb.append("\n--- slide ").append(Regex("\\d+").find(k)!!.value).append(" ---\n").append(unxml(z[k]!!.replace("</a:p>", "\n").replace(Regex("<[^>]+>"), "")))
                }
                return ReadResult("PowerPoint", sb.toString())
            }
            val ss = Regex("<si>([\\s\\S]*?)</si>").findAll(z["xl/sharedStrings.xml"] ?: "").map { unxml(it.groupValues[1].replace(Regex("<[^>]+>"), "")) }.toList()
            val names = Regex("<sheet [^>]*name=\"([^\"]*)\"").findAll(z["xl/workbook.xml"] ?: "").map { unxml(it.groupValues[1]) }.toList()
            val sb = StringBuilder()
            z.keys.filter { Regex("^xl/worksheets/sheet\\d+\\.xml$").matches(it) }.sortedBy { Regex("\\d+").find(it)!!.value.toInt() }.forEachIndexed { i, k ->
                sb.append("\n--- sheet ").append(names.getOrNull(i) ?: (i + 1).toString()).append(" ---\n")
                for (row in Regex("<row[^>]*>([\\s\\S]*?)</row>").findAll(z[k]!!)) {
                    val cells = Regex("<c ([^>]*?)(?:/>|>([\\s\\S]*?)</c>)").findAll(row.groupValues[1]).map { c ->
                        val ty = Regex("t=\"(\\w+)\"").find(c.groupValues[1])?.groupValues?.get(1); val inner = c.groupValues[2]
                        val v = Regex("<v>([\\s\\S]*?)</v>").find(inner)?.groupValues?.get(1) ?: ""; val iss = Regex("<t[^>]*>([\\s\\S]*?)</t>").find(inner)?.groupValues?.get(1) ?: ""
                        when (ty) { "s" -> ss.getOrNull(v.toIntOrNull() ?: -1) ?: ""; "inlineStr" -> unxml(iss); else -> unxml(v) }
                    }.toList()
                    sb.append(cells.joinToString("\t")).append('\n'); if (sb.length > DOC_MAX) break
                }
            }
            return ReadResult("Excel", sb.toString())
        }
        if (TXT.containsMatchIn(n) || t.startsWith("text/") || t == "application/json") return ReadResult("Text", String(bytes(ctx, uri)))
        if (Regex("\\.(doc|xls|ppt|pages|numbers|key)$").containsMatchIn(n)) throw Exception("save it as a newer Word, Excel or PowerPoint file (.docx, .xlsx, .pptx) or as a PDF, then add it again")
        throw Exception("this kind of file cannot be read here")
    }

    fun readPdf(ctx: Context, b: ByteArray, name: String, eyes: Boolean): ReadResult {
        pdfInit(ctx)
        val sb = StringBuilder(); var pages = 0
        PDDocument.load(b).use { doc ->
            pages = doc.numberOfPages
            val st = PDFTextStripper()
            for (i in 1..pages) { if (sb.length >= DOC_MAX) break; st.startPage = i; st.endPage = i; sb.append("\n--- page ").append(i).append(" ---\n").append(st.getText(doc)) }
        }
        if (sb.toString().replace(Regex("--- page \\d+ ---|\\s"), "").isNotEmpty()) return ReadResult("PDF", sb.toString(), bytes = b)
        // a scanned PDF (only pictures of pages): its first 4 pages go to the picture reader, like the website
        if (!eyes) throw Exception("no text in it (it looks like a scanned PDF, and the picture reader is not on the Mac yet)")
        val f = File(ctx.cacheDir, "scan-" + System.nanoTime() + ".pdf"); f.writeBytes(b)
        val out = ArrayList<Pic>(); var total = 0
        ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
            PdfRenderer(fd).use { r ->
                total = r.pageCount
                for (i in 0 until minOf(4, total)) r.openPage(i).use { pg ->
                    val k = minOf(2.5, 1600.0 / maxOf(pg.width, pg.height))
                    val bm = Bitmap.createBitmap(maxOf(1, (pg.width * k).toInt()), maxOf(1, (pg.height * k).toInt()), Bitmap.Config.ARGB_8888)
                    bm.eraseColor(Color.WHITE); pg.render(bm, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    out.add(shrunk(bm, name + if (total > 1) " (page ${i + 1})" else ""))
                }
            }
        }
        f.delete()
        return ReadResult("PDF", "", out, total > 4, b)
    }

    fun unzip(b: ByteArray): Map<String, String> {
        val out = HashMap<String, String>()
        ZipInputStream(b.inputStream()).use { z -> while (true) { val e = z.nextEntry ?: break; if (!e.isDirectory && e.name.endsWith(".xml")) out[e.name] = String(z.readBytes()) } }
        return out
    }
    fun unxml(s: String) = s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")
        .replace(Regex("&#(\\d+);")) { it.groupValues[1].toIntOrNull()?.let { c -> String(Character.toChars(c)) } ?: "" }.replace("&amp;", "&")
}
