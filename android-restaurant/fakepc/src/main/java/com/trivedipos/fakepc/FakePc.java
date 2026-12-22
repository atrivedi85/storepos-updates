package com.trivedipos.fakepc;

import android.app.Instrumentation;
import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Bundle;
import android.util.Log;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;

/**
 * TEST ONLY. The emulator's network carries no announcements from outside, so this stands in for the PC inside the emulator: it announces "Restaurant Desk" with
 * the same notes the PC sends (kds_port, server_app_port) and passes each port on to the real server on 10.0.2.2.
 * am instrument -w -e from 4001,4002,4003 -e to 3001,3002,3003 com.trivedipos.fakepc/.FakePc
 */
public class FakePc extends Instrumentation {
    private Bundle args;
    @Override public void onCreate(Bundle a) { super.onCreate(a); args = a; start(); }

    @Override public void onStart() {
        try {
            String[] from = args.getString("from", "4001,4002,4003").split(","), to = args.getString("to", "3001,3002,3003").split(",");
            for (int i = 0; i < from.length; i++) { final ServerSocket s = new ServerSocket(Integer.parseInt(from[i])); final int t = Integer.parseInt(to[i]); new Thread(() -> serve(s, t)).start(); }
            NsdServiceInfo n = new NsdServiceInfo();
            n.setServiceName("Restaurant Desk"); n.setServiceType("_http._tcp"); n.setPort(Integer.parseInt(from[0]));
            n.setAttribute("version", "test"); n.setAttribute("kds_port", from[1]); n.setAttribute("server_app_port", from[2]);
            ((NsdManager) getTargetContext().getSystemService(Context.NSD_SERVICE)).registerService(n, NsdManager.PROTOCOL_DNS_SD, new NsdManager.RegistrationListener() {
                @Override public void onServiceRegistered(NsdServiceInfo i) { Log.i("FakePc", "announced as " + i.getServiceName()); }
                @Override public void onRegistrationFailed(NsdServiceInfo i, int e) { Log.e("FakePc", "announce failed " + e); }
                @Override public void onServiceUnregistered(NsdServiceInfo i) { }
                @Override public void onUnregistrationFailed(NsdServiceInfo i, int e) { }
            });
            Thread.sleep(Long.MAX_VALUE);
        } catch (Exception e) { Log.e("FakePc", "failed", e); finish(1, null); }
    }

    private static void serve(ServerSocket s, int port) {
        while (true) try {
            final Socket a = s.accept();
            try { final Socket b = new Socket("10.0.2.2", port); new Thread(() -> pump(a, b)).start(); new Thread(() -> pump(b, a)).start(); } catch (Exception e) { a.close(); }
        } catch (Exception e) { Log.i("FakePc", "pass on failed: " + e); }
    }

    private static void pump(Socket a, Socket b) {
        try { InputStream i = a.getInputStream(); OutputStream o = b.getOutputStream(); byte[] d = new byte[16384]; int r; while ((r = i.read(d)) > 0) o.write(d, 0, r); } catch (Exception ignored) { }
        try { a.close(); } catch (Exception ignored) { }
        try { b.close(); } catch (Exception ignored) { }
    }
}
