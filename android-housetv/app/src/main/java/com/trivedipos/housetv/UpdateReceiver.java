package com.trivedipos.housetv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Android's answer to an update: installed, or "ask the owner first", or refused. */
public class UpdateReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        boolean quiet = i.getBooleanExtra("quiet", false);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = i.getParcelableExtra(Intent.EXTRA_INTENT);
            int id = i.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
            if (quiet || ask == null) {   // not allowed without asking, and nobody is looking: leave it for the button in the app
                try { if (id >= 0) c.getPackageManager().getPackageInstaller().abandonSession(id); } catch (Exception ignored) { }
                return;
            }
            try { c.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); } catch (Exception ignored) { }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            android.util.Log.i("HouseTv", "update: " + st + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            if (st == PackageInstaller.STATUS_FAILURE_INCOMPATIBLE || st == PackageInstaller.STATUS_FAILURE_INVALID || st == PackageInstaller.STATUS_FAILURE_CONFLICT) {
                // a file Android will never take: forget it, so the next check fetches a fresh one
                new java.io.File(c.getCacheDir(), "update.apk").delete();
                c.getSharedPreferences("house", Context.MODE_PRIVATE).edit().remove("upCode").remove("upName").apply();
            }
        }
    }
}
