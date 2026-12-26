package com.trivedipos.housetv;

import android.service.dreams.DreamService;

/** The screensaver. Any button on the remote closes it, like Amazon's own. */
public class HouseDream extends DreamService {
    private House house;
    @Override public void onAttachedToWindow() {
        super.onAttachedToWindow();
        setInteractive(false);
        setFullscreen(true);
        house = new House(this, "saver");
        setContentView(house.web);
    }
    @Override public void onDetachedFromWindow() {
        if (house != null) { house.close(); house = null; }
        super.onDetachedFromWindow();
    }
}
