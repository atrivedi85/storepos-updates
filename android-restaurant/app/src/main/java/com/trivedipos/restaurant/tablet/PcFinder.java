package com.trivedipos.restaurant.tablet;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;

/**
 * Listens on the Wi-Fi for the restaurant PC, which announces itself (mDNS, "_http._tcp", name "Restaurant Desk"; see startMdns in restaurant/main/index.ts).
 * Every PC it hears is asked by PcCheck before it is reported. Use from the main thread; found() is called on the main thread too.
 */
@SuppressWarnings("deprecation")   // resolveService works on every Android version we support
final class PcFinder {
    interface Listener { void found(TabletLogic.Pc pc); }

    private static final String TYPE = "_http._tcp";
    private static final long RESOLVE_LIMIT_MS = 6000;

    private final Context ctx; private final Executor work; private final Listener out;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final ArrayDeque<NsdServiceInfo> queue = new ArrayDeque<>();   // old Android can only look up one service at a time
    private NsdManager nsd; private Discovery listening; private WifiManager.MulticastLock lock;
    private boolean on = false, busy = false; private int lookup = 0;

    PcFinder(Context ctx, Executor work, Listener out) { this.ctx = ctx.getApplicationContext(); this.work = work; this.out = out; }

    void start() {
        if (on) return;
        on = true;
        try {   // without this lock many tablets throw away the announcements to save battery
            WifiManager w = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
            if (w != null) { lock = w.createMulticastLock("restaurant-desk-search"); lock.setReferenceCounted(false); lock.acquire(); }
        } catch (Exception ignored) { }
        try {
            nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);
            listening = new Discovery();
            nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, listening);
        } catch (Exception e) { stop(); }
    }

    void stop() {
        if (!on) return;
        on = false; busy = false; lookup++; queue.clear();
        Discovery l = listening; listening = null;
        if (l != null) end(l);
        if (lock != null) { try { lock.release(); } catch (Exception ignored) { } lock = null; }
    }

    private void end(Discovery l) { try { nsd.stopServiceDiscovery(l); } catch (Exception ignored) { /* it had not started, or was stopped already */ } }

    private final class Discovery implements NsdManager.DiscoveryListener {
        @Override public void onDiscoveryStarted(String t) { ui.post(() -> { if (listening != this) end(this); }); }   // we were stopped before it had started
        @Override public void onDiscoveryStopped(String t) { }
        @Override public void onStartDiscoveryFailed(String t, int e) { ui.post(() -> { if (listening == this) { listening = null; stop(); } }); }
        @Override public void onStopDiscoveryFailed(String t, int e) { }
        @Override public void onServiceLost(NsdServiceInfo s) { }
        @Override public void onServiceFound(NsdServiceInfo s) { ui.post(() -> { if (listening == this && TabletLogic.isOurAnnouncement(s.getServiceName())) { queue.add(s); next(); } }); }
    }

    private void next() {
        if (!on || busy || queue.isEmpty()) return;
        busy = true;
        final int id = ++lookup; final NsdServiceInfo s = queue.poll();
        ui.postDelayed(() -> done(id), RESOLVE_LIMIT_MS);   // some old tablets never answer
        try {
            nsd.resolveService(s, new NsdManager.ResolveListener() {
                @Override public void onResolveFailed(NsdServiceInfo i, int err) { ui.postDelayed(() -> { if (id == lookup && err == NsdManager.FAILURE_ALREADY_ACTIVE) queue.add(s); done(id); }, 500); }
                @Override public void onServiceResolved(NsdServiceInfo i) { ui.post(() -> { if (on) resolved(i); done(id); }); }
            });
        } catch (Exception e) { done(id); }
    }

    private void done(int id) { if (id == lookup && busy) { busy = false; next(); } }

    private void resolved(NsdServiceInfo i) {
        final Map<String, String> txt = new HashMap<>();
        if (i.getAttributes() != null) for (Map.Entry<String, byte[]> e : i.getAttributes().entrySet()) if (e.getValue() != null) txt.put(e.getKey(), new String(e.getValue(), StandardCharsets.UTF_8));
        final List<InetAddress> at = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 34) at.addAll(i.getHostAddresses());
        else if (i.getHost() != null) at.add(i.getHost());
        work.execute(() -> {
            for (InetAddress a : at) {
                TabletLogic.Pc said = TabletLogic.fromAnnouncement(i.getServiceName(), a.getHostAddress(), i.getPort(), txt);
                final TabletLogic.Pc pc = said == null ? null : PcCheck.verify(said);
                if (pc != null) { ui.post(() -> { if (on) out.found(pc); }); return; }
            }
        });
    }
}
