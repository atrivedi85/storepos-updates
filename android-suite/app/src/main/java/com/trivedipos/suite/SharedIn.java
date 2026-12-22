package com.trivedipos.suite;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Parcelable;
import android.provider.OpenableColumns;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * What another app sent us: "Share" to TrivediAI (photos, files, text), and "Share" or "Open with" to PdfStudio (PDFs, photos).
 * The two show up as two entries in Android's list (the activity aliases in the manifest).
 */
final class SharedIn {
    static final int MAX_BYTES = 25 * 1024 * 1024;

    final SuiteLogic.Tool tool;
    final String text;
    final List<Uri> uris;

    private SharedIn(SuiteLogic.Tool tool, String text, List<Uri> uris) {
        this.tool = tool;
        this.text = text;
        this.uris = uris;
    }

    /** For the self-test on a test phone only (see Demo). */
    static SharedIn demo(SuiteLogic.Tool tool, String text) { return new SharedIn(tool, text, new ArrayList<>()); }

    /** null when the intent is not a share or an "open with". */
    @SuppressWarnings("deprecation")
    static SharedIn from(Intent in) {
        if (in == null || in.getComponent() == null || (in.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        SuiteLogic.Tool tool = SuiteLogic.shareTarget(in.getComponent().getClassName());
        if (tool == null) return null;
        List<Uri> uris = new ArrayList<>();
        String action = in.getAction(), text = "";
        if (Intent.ACTION_VIEW.equals(action)) add(uris, in.getData());
        else if (Intent.ACTION_SEND.equals(action)) {
            add(uris, in.getParcelableExtra(Intent.EXTRA_STREAM));
            CharSequence t = in.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (t != null) text = t.toString();
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Parcelable> l = in.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) for (Parcelable p : l) add(uris, p);
        } else return null;
        return uris.isEmpty() && text.isEmpty() ? null : new SharedIn(tool, text, uris);
    }

    private static void add(List<Uri> out, Parcelable p) {
        // only other apps' content: never let a sender point us at our own private files
        if (p instanceof Uri && "content".equals(((Uri) p).getScheme()) && !String.valueOf(((Uri) p).getAuthority()).startsWith(BuildConfig.APPLICATION_ID) && out.size() < 8) out.add((Uri) p);
    }

    /** The files as [{name, mime, b64}]. Reads them, so not on the screen's thread. Throws with a plain message when too big. */
    JSONArray read(ContentResolver cr) throws Exception {
        JSONArray out = new JSONArray();
        long total = 0;
        for (Uri u : uris) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream in = cr.openInputStream(u)) {
                byte[] b = new byte[65536];
                int n;
                while ((n = in.read(b)) > 0) {
                    total += n;
                    if (total > MAX_BYTES) throw new Exception("That is too big to send here (25 MB at most). Add it with the + button inside the app instead.");
                    bytes.write(b, 0, n);
                }
            }
            String mime = cr.getType(u);
            String name = null;
            try (Cursor c = cr.query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) { }
            if (mime == null) mime = "application/octet-stream";
            out.put(new JSONObject().put("name", SuiteLogic.fileName(name, null, null, mime)).put("mime", mime).put("b64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)));
        }
        return out;
    }
}
