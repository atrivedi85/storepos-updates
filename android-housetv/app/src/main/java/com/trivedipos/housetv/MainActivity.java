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
    @Override protected void onStart() { super.onStart(); house.web.onResume(); }
    @Override protected void onStop() { house.web.onPause(); super.onStop(); }
    @Override protected void onDestroy() { house.close(); super.onDestroy(); }
}
