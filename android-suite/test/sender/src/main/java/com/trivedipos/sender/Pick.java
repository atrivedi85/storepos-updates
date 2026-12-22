package com.trivedipos.sender;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

/** Shows up in "Choose file" as "Sample picker" and hands back a made-up file of the kind that was asked for. */
public class Pick extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        try {
            String type = String.valueOf(getIntent().getType());
            String[] more = getIntent().getStringArrayExtra(Intent.EXTRA_MIME_TYPES);
            if (more != null && more.length > 0) type = more[0];
            String stamp = String.valueOf(System.currentTimeMillis() % 100000);
            Uri u = type.startsWith("image/") ? Made.file(this, "picked-" + stamp + ".jpg", "image/jpeg")
                    : type.equals("application/pdf") ? Made.file(this, "picked-" + stamp + ".pdf", "application/pdf")
                    : Made.file(this, "picked-" + stamp + ".csv", "text/csv");
            setResult(RESULT_OK, new Intent().setData(u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            Log.i("Sender", "picked for " + type);
        } catch (Exception e) { Log.e("Sender", "could not pick", e); setResult(RESULT_CANCELED); }
        finish();
    }
}
