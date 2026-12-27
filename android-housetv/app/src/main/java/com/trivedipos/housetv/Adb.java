package com.trivedipos.housetv;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.math.BigInteger;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.interfaces.RSAKey;
import java.security.spec.PKCS8EncodedKeySpec;

/**
 * Talks to this same TV's own "ADB debugging" (127.0.0.1 only) to run one settings command.
 * Fire OS has no screen for choosing another screensaver, so this is the only way. The TV shows
 * "Allow USB debugging?" and nothing happens unless the owner allows it.
 */
final class Adb {
    private static final int CNXN = 0x4e584e43, AUTH = 0x48545541, OPEN = 0x4e45504f, OKAY = 0x59414b4f, WRTE = 0x45545257, CLSE = 0x45534c43;
    private static final byte[] SHA1 = {0x30, 0x21, 0x30, 0x09, 0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a, 0x05, 0x00, 0x04, 0x14};
    private final Context c;
    private OutputStream out;
    private DataInputStream in;
    private int arg0;
    private byte[] data;

    Adb(Context c) { this.c = c; }

    /** Where the talk with the TV had got to, for the message when it fails. */
    String stage = "start";
    String run(String cmd, Runnable asking) throws Exception {
        try (Socket s = new Socket()) {
            try { s.connect(new InetSocketAddress("127.0.0.1", 5555), 4000); } catch (IOException e) { throw new IOException("off"); }
            s.setSoTimeout(6000); stage = "hello";
            out = s.getOutputStream(); in = new DataInputStream(s.getInputStream());
            send(CNXN, 0x01000000, 4096, "host::\0".getBytes(StandardCharsets.UTF_8));
            PrivateKey key = key();
            boolean signed = false, shown = false;
            for (;;) {
                int m;
                try { m = read(); } catch (SocketTimeoutException e) { throw new IOException("noallow"); }
                if (m == CNXN) break;
                if (m != AUTH) throw new IOException("answer");
                if (!signed) {
                    Signature g = Signature.getInstance("NONEwithRSA"); g.initSign(key); g.update(SHA1); g.update(data);
                    send(AUTH, 2, 0, g.sign()); signed = true; stage = "signed";
                } else if (!shown) {
                    shown = true; asking.run(); s.setSoTimeout(90000); stage = "asked";
                    send(AUTH, 3, 0, (Base64.encodeToString(pub(key), Base64.NO_WRAP) + " my-house@tv\0").getBytes(StandardCharsets.UTF_8));
                } else throw new IOException("noallow");
            }
            s.setSoTimeout(8000); stage = "command";
            send(OPEN, 1, 0, ("shell:" + cmd + "\0").getBytes(StandardCharsets.UTF_8));
            StringBuilder b = new StringBuilder();
            for (;;) {
                int m = read();
                if (m == WRTE) { b.append(new String(data, StandardCharsets.UTF_8)); send(OKAY, 1, arg0, new byte[0]); }
                else if (m == CLSE) break;
            }
            stage = "done"; return b.toString();
        }
    }

    private void send(int cmd, int a, int b, byte[] d) throws IOException {
        int sum = 0; for (byte x : d) sum += x & 255;
        ByteBuffer h = ByteBuffer.allocate(24 + d.length).order(ByteOrder.LITTLE_ENDIAN);
        h.putInt(cmd).putInt(a).putInt(b).putInt(d.length).putInt(sum).putInt(~cmd).put(d);
        out.write(h.array()); out.flush();
    }

    private int read() throws IOException {
        byte[] h = new byte[24]; in.readFully(h);
        ByteBuffer b = ByteBuffer.wrap(h).order(ByteOrder.LITTLE_ENDIAN);
        int cmd = b.getInt(); arg0 = b.getInt(); b.getInt(); int n = b.getInt();
        if (n < 0 || n > 1 << 20) throw new IOException("size");
        data = new byte[n]; in.readFully(data); return cmd;
    }

    /** One key per TV, made here and kept only in this app. */
    private PrivateKey key() throws Exception {
        SharedPreferences p = c.getSharedPreferences("adb", Context.MODE_PRIVATE);
        String k = p.getString("k", "");
        PrivateKey r;
        if (k.isEmpty()) {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA"); g.initialize(2048); KeyPair q = g.generateKeyPair(); r = q.getPrivate();
            p.edit().putString("k", Base64.encodeToString(r.getEncoded(), Base64.NO_WRAP)).commit();
        } else r = KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(Base64.decode(k, Base64.NO_WRAP)));
        return r;   // not every TV hands back the same kind of key object (a Fire TV does not), so nothing here depends on the kind
    }

    /** The public key in the layout Android's adb uses. */
    static byte[] pub(PrivateKey k) {
        BigInteger n = ((RSAKey) k).getModulus(), w = BigInteger.ONE.shiftLeft(32), rr = BigInteger.ONE.shiftLeft(4096).mod(n);
        ByteBuffer b = ByteBuffer.allocate(4 + 4 + 256 + 256 + 4).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(64).putInt(w.subtract(n.mod(w).modInverse(w)).intValue());
        little(b, n); little(b, rr);
        b.putInt(65537);   // the public exponent Android always uses for a new RSA key
        return b.array();
    }
    private static void little(ByteBuffer b, BigInteger v) {
        byte[] x = v.toByteArray(); byte[] o = new byte[256];
        for (int i = 0; i < 256 && i < x.length; i++) o[i] = x[x.length - 1 - i];
        b.put(o);
    }
}
