package com.trivedipos.trivediai

import android.app.Activity
import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.font.PDFont
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * File skills, the same three as the website (the AI writes special code blocks, see SYSTEM in cloud/src/ai.js):
 *  ```document Name.pdf  -> an HTML page: preview, Print / Save as PDF, Word file
 *  ```sheet Name.xlsx    -> CSV: a table, Excel file, CSV file
 *  ```pdfedit Name.pdf   -> [{"find","replace"}]: the attached PDF with those words changed, keeping its look
 */
object FileSkills {
    fun fname(n: String, ext: String) = ((n.replace(Regex("[\\\\/:*?\"<>|]+"), " ").trim().ifEmpty { "TrivediAI" }).replace(Regex("\\.(pdf|docx?|xlsx|csv)$", RegexOption.IGNORE_CASE), "")) + ext

    fun htmlName(n: String) = fname(n, "").replace(Regex("\\.html?$", RegexOption.IGNORE_CASE), "").ifEmpty { "website" } + ".html"

    fun csv(t: String): List<List<String>> {
        val rows = ArrayList<List<String>>(); val d = if (t.contains('\t') && !t.substringBefore('\n').contains(',')) '\t' else ','
        var row = ArrayList<String>(); val cell = StringBuilder(); var q = false; var i = 0
        fun endRow() { row.add(cell.toString()); cell.clear(); if (row.any { it.isNotEmpty() }) rows.add(row); row = ArrayList() }
        while (i < t.length) {
            val c = t[i]
            if (q) { if (c == '"' && i + 1 < t.length && t[i + 1] == '"') { cell.append('"'); i++ } else if (c == '"') q = false else cell.append(c) }
            else if (c == '"') q = true
            else if (c == d) { row.add(cell.toString()); cell.clear() }
            else if (c == '\n' || c == '\r') { if (c == '\r' && i + 1 < t.length && t[i + 1] == '\n') i++; endRow() }
            else cell.append(c)
            i++
        }
        endRow(); return rows
    }

    private fun x(v: String) = v.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace(Regex("[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]"), "")
    private fun col(n0: Int): String { var n = n0 + 1; var s = ""; while (n > 0) { val m = (n - 1) % 26; s = ('A' + m) + s; n = (n - 1) / 26 }; return s }
    fun xlsx(rows: List<List<String>>, sheet: String): ByteArray {
        val num = Regex("^-?\\d+(\\.\\d+)?$")
        val data = rows.mapIndexed { i, r -> "<row r=\"${i + 1}\">" + r.mapIndexed { j, v ->
            val ref = col(j) + (i + 1); val t = v.trim()
            if (i > 0 && num.matches(t) && t.length < 16) "<c r=\"$ref\"><v>$t</v></c>" else "<c r=\"$ref\" t=\"inlineStr\"" + (if (i > 0) "" else " s=\"1\"") + "><is><t xml:space=\"preserve\">" + x(v) + "</t></is></c>"
        }.joinToString("") + "</row>" }.joinToString("")
        val sn = x(sheet.take(31).replace(Regex("[\\\\/?*\\[\\]:]"), " ").ifBlank { "Sheet1" })
        val files = listOf(
            "[Content_Types].xml" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/><Override PartName=\"/xl/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml\"/></Types>",
            "_rels/.rels" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>",
            "xl/workbook.xml" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"$sn\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>",
            "xl/_rels/workbook.xml.rels" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/><Relationship Id=\"rId2\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles\" Target=\"styles.xml\"/></Relationships>",
            "xl/styles.xml" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><styleSheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><fonts count=\"2\"><font><sz val=\"11\"/><name val=\"Calibri\"/></font><font><b/><sz val=\"11\"/><name val=\"Calibri\"/></font></fonts><fills count=\"1\"><fill><patternFill patternType=\"none\"/></fill></fills><borders count=\"1\"><border/></borders><cellStyleXfs count=\"1\"><xf/></cellStyleXfs><cellXfs count=\"2\"><xf/><xf fontId=\"1\" applyFont=\"1\"/></cellXfs></styleSheet>",
            "xl/worksheets/sheet1.xml" to "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>$data</sheetData></worksheet>")
        val bo = ByteArrayOutputStream()
        ZipOutputStream(bo).use { z ->
            for ((n, t) in files) { val b = t.toByteArray(); val e = ZipEntry(n); e.method = ZipEntry.STORED; e.size = b.size.toLong(); e.compressedSize = b.size.toLong(); e.crc = CRC32().apply { update(b) }.value; z.putNextEntry(e); z.write(b); z.closeEntry() }
        }
        return bo.toByteArray()
    }
    fun cleanHtml(body: String) = body.replace(Regex("<script[\\s\\S]*?</script>", RegexOption.IGNORE_CASE), "")
    fun word(body: String): ByteArray = ("<html xmlns:o=\"urn:schemas-microsoft-com:office:office\" xmlns:w=\"urn:schemas-microsoft-com:office:word\"><head><meta charset=\"utf-8\"></head><body>" +
        cleanHtml(body).replace(Regex("^[\\s\\S]*?<body[^>]*>|</body>[\\s\\S]*$", RegexOption.IGNORE_CASE), "") + "</body></html>").toByteArray()

    /** Saves a file into the phone's Downloads folder. Returns where. */
    fun saveDownload(ctx: Context, name: String, mime: String, bytes: ByteArray): String {
        val cv = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, mime); put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/TrivediAI") }
        val uri = if (android.os.Build.VERSION.SDK_INT >= 29) ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) else null
        if (uri != null) { ctx.contentResolver.openOutputStream(uri)!!.use { it.write(bytes) }; return "Saved in Downloads › TrivediAI: $name" }
        val f = File(ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), name); f.writeBytes(bytes); return "Saved: " + f.path
    }
    fun share(ctx: Context, name: String, mime: String, bytes: ByteArray) {
        val dir = File(ctx.cacheDir, "share").apply { mkdirs() }; val f = File(dir, name); f.writeBytes(bytes)
        val u = FileProvider.getUriForFile(ctx, "com.trivedipos.trivediai.files", f)
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share $name"))
    }
    /** Saves bytes in the app's own share folder and returns the Uri other apps may read (FileProvider). */
    fun cacheUri(ctx: Context, name: String, bytes: ByteArray): Uri {
        val dir = File(ctx.cacheDir, "share").apply { mkdirs() }; val f = File(dir, name); f.writeBytes(bytes)
        return FileProvider.getUriForFile(ctx, "com.trivedipos.trivediai.files", f)
    }
    /** Opens a file in the phone's own Word / Excel / PowerPoint / PDF app. Returns false when no app on the phone opens it. */
    fun view(ctx: Context, name: String, mime: String, bytes: ByteArray): Boolean {
        val u = cacheUri(ctx, name, bytes)
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (ctx !is Activity) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try { ctx.startActivity(i); true } catch (e: android.content.ActivityNotFoundException) { false }
    }
    fun shareText(ctx: Context, text: String) { ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Share")) }

    /** Downloads a file from trivedipos.com (a picture, video or ad made on the Mac) into Downloads, with the sign-in. */
    fun download(ctx: Context, url: String, name: String) {
        val r = DownloadManager.Request(Uri.parse(url)).addRequestHeader("Cookie", Api.cookie()).addRequestHeader("x-ld", "1")
            .setTitle(name).setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "TrivediAI/$name")
        (ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
    }

    /** Print / Save as PDF: Android's own print screen (it has "Save as PDF"). */
    private var printing: WebView? = null
    fun print(act: Activity, html: String, name: String) {
        val w = WebView(act); printing = w
        w.settings.javaScriptEnabled = false
        w.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                val pm = act.getSystemService(Context.PRINT_SERVICE) as PrintManager
                val n = fname(name, "")
                pm.print(n, view.createPrintDocumentAdapter(n), PrintAttributes.Builder().build())
                printing = null
            }
        }
        w.loadDataWithBaseURL(null, cleanHtml(html), "text/html", "utf-8", null)
    }

    // ---- change words in a PDF, keeping its look (the same way as the website's pdfReplace) ----
    class Edit(val find: String, val replace: String)
    class EditResult(val bytes: ByteArray, val notes: List<String>)

    fun pdfReplace(ctx: Context, src: ByteArray, edits: List<Edit>): EditResult {
        Readers.pdfInit(ctx)
        val count = IntArray(edits.size)
        val out = ByteArrayOutputStream()
        PDDocument.load(src).use { doc ->
            for (p in 1..doc.numberOfPages) {
                val lines = LinkedHashMap<Int, MutableList<TextPosition>>()
                val st = object : PDFTextStripper() {
                    override fun processTextPosition(t: TextPosition) { if (t.unicode.isNullOrEmpty()) return; lines.getOrPut(t.yDirAdj.roundToInt()) { ArrayList() }.add(t) }
                }
                st.startPage = p; st.endPage = p; st.sortByPosition = true
                st.getText(doc)
                val page = doc.getPage(p - 1); val ph = page.mediaBox.height
                var cs: PDPageContentStream? = null
                for (items in lines.values) {
                    items.sortBy { it.xDirAdj }
                    val chars = ArrayList<TextPosition>(); val text = StringBuilder()
                    for (it in items) for (ch in it.unicode) { chars.add(it); text.append(ch) }
                    var line = text.toString(); var first = -1
                    edits.forEachIndexed { k, ed ->
                        if (ed.find.isEmpty()) return@forEachIndexed
                        var ci = false; var at = line.indexOf(ed.find); if (at < 0) { at = line.lowercase().indexOf(ed.find.lowercase()); ci = at >= 0 }
                        while (at >= 0) {
                            count[k]++; if (first < 0 || at < first) first = at
                            line = line.substring(0, at) + ed.replace + line.substring(at + ed.find.length)
                            val nx = at + ed.replace.length
                            at = if (ci) line.lowercase().indexOf(ed.find.lowercase(), nx) else line.indexOf(ed.find, nx)
                        }
                    }
                    if (first < 0 || first >= chars.size) continue
                    val a = chars[first]; val last = items.last()
                    val size = (if (a.fontSizeInPt > 0) a.fontSizeInPt else a.heightDir * 1.4f).coerceIn(4f, 72f)
                    val fam = (a.font?.name ?: "").lowercase()
                    val font: PDFont = if ((fam.contains("times") || fam.contains("serif") || fam.contains("georgia") || fam.contains("garamond")) && !fam.contains("sans")) PDType1Font.TIMES_ROMAN else PDType1Font.HELVETICA
                    val x0 = a.xDirAdj; val x1 = last.xDirAdj + last.widthDirAdj; val y = ph - a.yDirAdj
                    val tail = safe(font, line.substring(first))
                    if (cs == null) cs = PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true)
                    cs.setNonStrokingColor(1f, 1f, 1f)
                    cs.addRect(x0 - 0.5f, y - size * 0.3f, x1 - x0 + 1.5f, size * 1.25f); cs.fill()
                    cs.setNonStrokingColor(0f, 0f, 0f)
                    cs.beginText(); cs.setFont(font, size); cs.newLineAtOffset(x0, y); cs.showText(tail); cs.endText()
                }
                cs?.close()
            }
            doc.save(out)
        }
        val notes = edits.mapIndexed { k, ed -> if (count[k] > 0) "\"${ed.find}\" changed ${count[k]} time" + (if (count[k] > 1) "s." else ".") else "\"${ed.find}\" was not found in the PDF." }
        return EditResult(out.toByteArray(), notes)
    }
    private fun safe(f: PDFont, s: String): String = buildString { for (c in s) { val ok = try { f.encode(c.toString()); true } catch (e: Exception) { false }; append(if (ok) c else if (abs(c.code - 0x2019) < 2) '\'' else '?') } }
}
