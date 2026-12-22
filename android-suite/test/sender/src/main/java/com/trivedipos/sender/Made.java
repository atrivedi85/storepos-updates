package com.trivedipos.sender;

import android.content.ContentValues;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.provider.MediaStore;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Made-up files in Downloads (our own, so no permission is needed). */
final class Made {
    static Uri file(Context c, String name, String mime) throws Exception {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
        v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
        Uri u = c.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        try (OutputStream o = c.getContentResolver().openOutputStream(u)) {
            if (mime.startsWith("image/")) {
                Bitmap b = Bitmap.createBitmap(600, 800, Bitmap.Config.ARGB_8888);
                Canvas g = new Canvas(b);
                g.drawColor(Color.WHITE);
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setTextSize(48);
                g.drawText(name, 40, 120, p);
                b.compress(Bitmap.CompressFormat.JPEG, 90, o);
            } else if (mime.equals("application/pdf")) {
                PdfDocument d = new PdfDocument();
                PdfDocument.Page page = d.startPage(new PdfDocument.PageInfo.Builder(612, 792, 1).create());
                Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
                p.setTextSize(28);
                page.getCanvas().drawText("Sample page: " + name, 60, 90, p);
                d.finishPage(page);
                d.writeTo(o);
                d.close();
            } else o.write("Date,Description,Amount\n2026-12-01,Sample Flour Mill,-12.50\n".getBytes(StandardCharsets.UTF_8));
        }
        return u;
    }
}
