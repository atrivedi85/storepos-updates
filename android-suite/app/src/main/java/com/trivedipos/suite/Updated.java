package com.trivedipos.suite;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** "This app was just updated" (only registered in the TrivediAI update build): see Upgrade. */
public class Updated extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(i.getAction())) Upgrade.run(c);
    }
}
