package com.trivedipos.restaurant.tablet;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;

/** Asks a PC "are you Restaurant Desk?" (GET /api/health, no sign-in, nothing is sent). Call from a background thread. */
final class PcCheck {
    private PcCheck() { }

    private static final class Answer { String part, version = ""; boolean silent; }

    /** One port. part is null when nothing, or something else, answered. silent: the PC did not answer at all, so its other ports need no try. */
    private static Answer ask(String host, int port) {
        Answer a = new Answer();
        if (port < 1 || port > 65535 || !TabletLogic.isLocalHost(host)) return a;
        HttpURLConnection c = null;
        try {
            for (InetAddress i : InetAddress.getAllByName(host)) if (i instanceof Inet4Address && !TabletLogic.isLocalIp(i.getHostAddress())) return a;   // a .local name must lead to a local number
            c = (HttpURLConnection) new URL("http://" + host + ":" + port + "/api/health").openConnection();
            c.setConnectTimeout(2500); c.setReadTimeout(4000); c.setUseCaches(false); c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Connection", "close");
            if (c.getResponseCode() != 200) return a;
            ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[2048];
            try (InputStream in = c.getInputStream()) { int r; while (o.size() < 16384 && (r = in.read(b)) > 0) o.write(b, 0, r); }
            String t = o.toString("UTF-8");
            a.part = TabletLogic.identify(t); a.version = TabletLogic.version(t);
        } catch (SocketTimeoutException | NoRouteToHostException | UnknownHostException e) { a.silent = true;
        } catch (Exception ignored) {
        } finally { if (c != null) c.disconnect(); }
        return a;
    }

    /** The PC with only the parts that really answered as Restaurant Desk, or null when none did. */
    static TabletLogic.Pc verify(TabletLogic.Pc pc) {
        int reg = 0, srv = 0, kit = 0; String v = "";
        Answer a = ask(pc.host, pc.server);
        if (a.silent) return null;
        if (TabletLogic.SERVER.equals(a.part)) { srv = pc.server; v = a.version; }
        a = ask(pc.host, pc.kitchen);
        if (TabletLogic.KITCHEN.equals(a.part)) { kit = pc.kitchen; v = a.version; }
        a = ask(pc.host, pc.register);
        if (TabletLogic.REGISTER.equals(a.part)) { reg = pc.register; v = a.version; }
        return reg + srv + kit == 0 ? null : new TabletLogic.Pc(pc.name, pc.host, reg, srv, kit, v);
    }

    /** A typed address, with or without a port. */
    static TabletLogic.Pc find(String host, int port) {
        TabletLogic.Pc pc = null;
        if (port > 0) { Answer a = ask(host, port); if (a.part != null) pc = verify(TabletLogic.guessPorts(host, port, a.part)); else if (a.silent) return null; }
        return pc != null ? pc : verify(TabletLogic.guessPorts(host, 0, null));
    }

    /** Is the part this tablet shows still there? Returns its version, or null when it is not. */
    static String alive(TabletLogic.Pc pc, String role) {
        Answer a = ask(pc.host, pc.port(role));
        return role.equals(a.part) ? a.version : null;
    }

    /**
     * Restaurant Wi-Fi often has no internet, and a tablet with a SIM card then sends everything over the phone network, where the PC is not.
     * In that case this app (only this app) is told to use the Wi-Fi or cable. Returns false when the tablet is on neither.
     */
    @SuppressWarnings("deprecation")
    static boolean useLocalNetwork(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network local = null;
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities c = cm.getNetworkCapabilities(n);
                if (c != null && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN) && (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) { local = n; break; }
            }
            Network def = cm.getActiveNetwork();
            NetworkCapabilities dc = def == null ? null : cm.getNetworkCapabilities(def);
            Network want = local != null && (dc == null || dc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) ? local : null;
            Network now = cm.getBoundNetworkForProcess();
            if (want == null ? now != null : !want.equals(now)) cm.bindProcessToNetwork(want);
            return local != null;
        } catch (Exception e) { return true; }
    }
}
