package com.trivedipos.housetv;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;

public class MainActivity extends Activity {
    private House house;
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        house = new House(this, "app");
        setContentView(house.web);
        house.web.requestFocus();
    }
    @Override public void onBackPressed() {
        // Back closes the menu if it is open, otherwise the app
        house.web.evaluateJavascript("window.onBack?onBack():false", v -> { if (!"true".equals(v)) finish(); });
    }
    private boolean first = true;
    @Override protected void onStart() {
        super.onStart(); house.web.onResume();
        if (!first) house.open(false);       // left home, or came back
        if (!first) house.updater.check();   // and look for a newer app each time he comes back
        first = false;
    }
    @Override public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f) getWindow().getDecorView().setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
    }
    @Override protected void onStop() { house.web.onPause(); house.updater.install(true); super.onStop(); }   // nobody is looking now: a good time to update
    @Override protected void onDestroy() { house.close(); super.onDestroy(); }
}
