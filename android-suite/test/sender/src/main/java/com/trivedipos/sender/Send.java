package com.trivedipos.sender;

import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import java.util.ArrayList;

/** adb shell am start -n com.trivedipos.sender/.Send --es what text|link|photo|photos|pdf|view-pdf --es to ShareToAi|OpenInPdf */
public class Send extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            String what = getIntent().getStringExtra("what"), to = getIntent().getStringExtra("to");
            Intent i = new Intent(Intent.ACTION_SEND);
            ArrayList<Uri> uris = new ArrayList<>();
            String stamp = String.valueOf(System.currentTimeMillis() % 100000);
            switch (what) {
                case "text": i.setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Words shared from another app"); break;
                case "link": i.setType("text/plain").putExtra(Intent.EXTRA_TEXT, "https://example.com/a-shared-page"); break;
                case "photo": uris.add(Made.file(this, "shared-photo-" + stamp + ".jpg", "image/jpeg")); i.setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, uris.get(0)); break;
                case "photos":
                    for (int n = 1; n <= 3; n++) uris.add(Made.file(this, "shared-" + n + "-" + stamp + ".jpg", "image/jpeg"));
                    i.setAction(Intent.ACTION_SEND_MULTIPLE).setType("image/*").putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                    break;
                case "pdf": uris.add(Made.file(this, "shared-doc-" + stamp + ".pdf", "application/pdf")); i.setType("application/pdf").putExtra(Intent.EXTRA_STREAM, uris.get(0)); break;
                case "view-pdf": uris.add(Made.file(this, "opened-doc-" + stamp + ".pdf", "application/pdf")); i = new Intent(Intent.ACTION_VIEW).setDataAndType(uris.get(0), "application/pdf"); break;
                default: throw new IllegalArgumentException(what);
            }
            if (!uris.isEmpty()) {
                ClipData clip = ClipData.newRawUri("x", uris.get(0));
                for (int n = 1; n < uris.size(); n++) clip.addItem(new ClipData.Item(uris.get(n)));
                i.setClipData(clip);
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            }
            String pkg = getIntent().getStringExtra("pkg");   // the TrivediAI update has another id; the class names stay
            i.setComponent(new ComponentName(pkg != null ? pkg : "com.trivedipos.suite", "com.trivedipos.suite." + to));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(i);
            Log.i("Sender", "sent " + what);
        } catch (Exception e) { Log.e("Sender", "could not send", e); }
        finish();
    }
}
