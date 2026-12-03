package com.trivedipos.hoteldesk;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * PAX POSLink over TCP (BroadPOS terminal such as the A35, port 10009). Plain Java: no Android classes, so it can be tested on a PC.
 * This is the Java twin of terminal/poslink.js (used by the Card Helper on the front-desk PC); keep the two in step.
 * The PAX spec is licensed and is not copied here: this is our own code.
 *
 * Safety rules (same as the PC helper):
 *  - A request that moves money is NEVER sent twice. The only repeat is when the terminal answers NAK (it did not start anything).
 *  - No ACK / no answer / dropped link: send Cancel (A14) on a new connection, then look the payment up by its ECR reference (R02) up to 3 times.
 *    Still nothing: the result is "unknown" and the desk must look at the terminal. Nothing is posted for "unknown".
 *  - Only the fields of Res leave this class: no card number, track data or PIN is ever kept.
 */
final class PaxLink {
    private PaxLink() { }

    static final Charset L1 = Charset.forName("ISO-8859-1");
    private static final int STX = 2, ETX = 3, ACK = 6, NAK = 0x15, EOT = 4;
    private static final String FS = "\u001c", US = "\u001f";

    /** One request. op: sale, refund, void, test, batch, lookup, cancel. */
    static final class Req {
        String op = "", ip = "", ecr = "", version = "1.28", tranNo = "";
        int port = 10009, timeoutSec = 300;
        long cents = 0;
        /** Pause between look-ups in milliseconds (tests make it short). */
        int lookupDelayMs = 3000;
        /** How long to wait for the terminal's ACK (tests make it short). */
        int ackMs = 3000;
    }

    /** The answer: only these fields leave the class. status: approved, partial, declined, cancelled, unknown, error (test, batch, cancel: ok, unknown, error). */
    static final class Res {
        String status = "error", message = "", ecr = "", op = "";
        long approvedCents = 0;
        String brand = "", last4 = "", entry = "", authCode = "", tranNo = "";
        boolean recovered, notFound, busy, unreachable;
        // test
        String model = "", serial = "", firmware = "", appName = "", appVersion = "";
        // batch
        String batchNo = "";
        long batchTotalCents = 0, batchCount = 0;
    }

    /** Internal parsed result before it is turned into a Res. */
    private static final class R {
        boolean ok, partial, unknown, unreachable, busy, cancelled, declined, recovered, notFound;
        long approved, count, total;
        String message = "", errorCode = "", authCode = "", tranNo = "", last4 = "", entry = "", brand = "", batchNo = "";
        String model = "", serial = "", firmware = "", appName = "", appVersion = "";
    }

    private static final class PaxEx extends Exception {
        final String kind; final boolean sent;
        PaxEx(String kind, String msg, boolean sent) { super(msg); this.kind = kind; this.sent = sent; }
    }

    private static final class Msg {
        String status = "0", cmd = "", ver = "", code = "", msg = "";
        List<String> rest = new ArrayList<String>();
        String text = "";
        String rest(int i) { return i >= 0 && i < rest.size() ? rest.get(i) : ""; }
    }

    /** Lets another thread send Cancel (A14) on the connection that is waiting, and shorten the wait afterwards. */
    private static final class Track {
        volatile Socket sock; volatile boolean sent; volatile boolean done; volatile long respDeadline;
        byte[] abortFrame;
        boolean abort() {
            Socket s = sock;
            if (s == null || done || !sent) return false;
            try { synchronized (this) { OutputStream o = s.getOutputStream(); o.write(abortFrame); o.flush(); } return true; } catch (IOException e) { return false; }
        }
        void shorten(long ms) { respDeadline = System.currentTimeMillis() + ms; }
    }

    /** One terminal (ip:port): one request at a time. */
    private static final class Slot { volatile boolean busy; volatile boolean cancelRequested; volatile Track track; }

    private static final Map<String, Slot> SLOTS = new HashMap<String, Slot>();
    private static final Map<String, Object[]> KNOWN = new HashMap<String, Object[]>();   // "op:ecr" -> { time, Res or lock }

    // ------------------------------------------------------------------ framing

    static int lrc(byte[] b, int from, int to) { int r = 0; for (int i = from; i < to; i++) r ^= (b[i] & 0xff); return r; }

    static byte[] frame(String[] fields) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < fields.length; i++) { if (i > 0) sb.append(FS); sb.append(fields[i]); }
        sb.append((char) ETX);
        byte[] body = sb.toString().getBytes(L1);
        byte[] out = new byte[body.length + 2];
        out[0] = (byte) STX;
        System.arraycopy(body, 0, out, 1, body.length);
        out[out.length - 1] = (byte) lrc(body, 0, body.length);
        return out;
    }

    /** ECR reference: letters, digits . _ - only, at most 16. */
    static String ref(String r) { String s = r == null ? "" : r.replaceAll("[^A-Za-z0-9._-]", ""); return s.length() > 16 ? s.substring(0, 16) : s; }

    private static final class Ev { String t; boolean ok; String data; }

    /** Splits the byte stream into ACK / NAK / EOT and checked frames. */
    private static final class Reader {
        private byte[] buf = new byte[0];
        List<Ev> push(byte[] chunk, int n) {
            byte[] nb = new byte[buf.length + n];
            System.arraycopy(buf, 0, nb, 0, buf.length); System.arraycopy(chunk, 0, nb, buf.length, n); buf = nb;
            List<Ev> ev = new ArrayList<Ev>();
            for (;;) {
                if (buf.length == 0) break;
                int b = buf[0] & 0xff;
                if (b == ACK || b == NAK || b == EOT) { Ev e = new Ev(); e.t = b == ACK ? "ack" : b == NAK ? "nak" : "eot"; ev.add(e); drop(1); continue; }
                if (b != STX) { drop(1); continue; }
                int e = -1;
                for (int i = 1; i < buf.length; i++) if ((buf[i] & 0xff) == ETX) { e = i; break; }
                if (e < 0 || buf.length < e + 2) break;
                Ev f = new Ev(); f.t = "frame"; f.ok = lrc(buf, 1, e + 1) == (buf[e + 1] & 0xff); f.data = new String(buf, 1, e - 1, L1);
                ev.add(f); drop(e + 2);
            }
            return ev;
        }
        private void drop(int k) { byte[] nb = new byte[buf.length - k]; System.arraycopy(buf, k, nb, 0, nb.length); buf = nb; }
    }

    private static Msg parse(String status, String text) {
        Msg m = new Msg(); m.status = status; m.text = text; reparse(m); return m;
    }
    private static void reparse(Msg m) {
        String[] f = m.text.split(FS, -1);
        m.cmd = f.length > 0 ? f[0] : ""; m.ver = f.length > 1 ? f[1] : ""; m.code = f.length > 2 ? f[2] : ""; m.msg = f.length > 3 ? f[3] : "";
        m.rest = new ArrayList<String>();
        for (int i = 4; i < f.length; i++) m.rest.add(f[i]);
    }

    // ------------------------------------------------------------------ one request on one connection

    private static List<Msg> exchange(String host, int port, String[] fields, long respMs, int ackMs, boolean safeResend, Track track, String[] abortFields) throws PaxEx {
        byte[] req = frame(fields);
        Socket s = new Socket();
        boolean sent = false;
        try {
            try { s.connect(new InetSocketAddress(host, port), 8000); }
            catch (IOException e) { throw new PaxEx("unreachable", "Could not connect to the terminal at " + host + ":" + port, false); }
            s.setTcpNoDelay(true); s.setSoTimeout(200);
            InputStream in = s.getInputStream(); OutputStream out = s.getOutputStream();
            if (track != null) { track.sock = s; track.abortFrame = frame(abortFields); }
            Reader rd = new Reader();
            List<Msg> msgs = new ArrayList<Msg>();
            Msg cur = null;
            String state = "ack"; int attempts = 0, badIn = 0;
            sent = true; if (track != null) track.sent = true;
            out.write(req); out.flush(); attempts++;
            long ackDeadline = System.currentTimeMillis() + ackMs, respDeadline = 0, collDeadline = 0;
            if (track != null) track.respDeadline = 0;
            byte[] chunk = new byte[2048];
            for (;;) {
                long t = System.currentTimeMillis();
                if (state.equals("ack") && t > ackDeadline) {
                    if (safeResend && attempts < 3) { out.write(req); out.flush(); attempts++; ackDeadline = t + ackMs; }
                    else throw new PaxEx("noack", "The terminal did not acknowledge the request", true);
                }
                if (state.equals("resp")) {
                    long dl = track != null && track.respDeadline > 0 ? track.respDeadline : respDeadline;
                    if (t > dl) throw new PaxEx("timeout", "The terminal did not answer in time", true);
                }
                if (state.equals("collect") && t > collDeadline) return finish(msgs, cur, sent);
                int n;
                try { n = in.read(chunk); }
                catch (SocketTimeoutException ste) { continue; }
                catch (IOException ioe) { if (state.equals("collect")) return finish(msgs, cur, sent); throw new PaxEx("dropped", "Lost the connection to the terminal", true); }
                if (n < 0) { if (state.equals("collect")) return finish(msgs, cur, sent); throw new PaxEx("dropped", "Lost the connection to the terminal", true); }
                for (Ev ev : rd.push(chunk, n)) {
                    if (ev.t.equals("nak")) {                                   // the terminal got a damaged request: it has not started anything, so sending again is safe
                        if (!state.equals("ack")) continue;
                        if (attempts < 3) { out.write(req); out.flush(); attempts++; ackDeadline = System.currentTimeMillis() + ackMs; }
                        else throw new PaxEx("unreachable", "The terminal did not accept the message (checksum errors)", false);
                    } else if (ev.t.equals("ack")) {
                        if (state.equals("ack")) { state = "resp"; respDeadline = System.currentTimeMillis() + respMs; }
                    } else if (ev.t.equals("eot")) {
                        if (state.equals("collect")) return finish(msgs, cur, sent);
                    } else {
                        if (state.equals("ack")) { state = "resp"; respDeadline = System.currentTimeMillis() + respMs; }   // an answer proves the request arrived
                        if (!ev.ok) {
                            if (++badIn >= 3) throw new PaxEx("badlrc", "The terminal answer was damaged three times", true);
                            synchronized (track == null ? out : track) { out.write(NAK); out.flush(); }
                            continue;
                        }
                        synchronized (track == null ? out : track) { out.write(ACK); out.flush(); }
                        int i = ev.data.indexOf(FS);
                        String status = i < 0 ? ev.data : ev.data.substring(0, i), body = i < 0 ? "" : ev.data.substring(i + 1);
                        if (cur != null && cur.status.equals("1") && !body.startsWith(cur.cmd + FS)) { cur.text += body; cur.status = status; reparse(cur); }
                        else { if (cur != null) msgs.add(cur); cur = parse(status, body); }
                        state = "collect"; collDeadline = System.currentTimeMillis() + (cur.status.equals("1") ? 3000 : 1500);
                    }
                }
            }
        } catch (PaxEx e) {
            throw new PaxEx(e.kind, e.getMessage(), e.sent || sent && !e.kind.equals("unreachable"));
        } catch (IOException e) {
            throw new PaxEx(sent ? "dropped" : "unreachable", sent ? "Lost the connection to the terminal" : "Could not connect to the terminal at " + host + ":" + port, sent);
        } finally {
            if (track != null) track.done = true;
            try { s.close(); } catch (IOException ignored) { }
        }
    }

    private static List<Msg> finish(List<Msg> msgs, Msg cur, boolean sent) throws PaxEx {
        if (cur != null) msgs.add(cur);
        if (msgs.isEmpty()) throw new PaxEx("dropped", "Lost the connection to the terminal", sent);
        return msgs;
    }

    // ------------------------------------------------------------------ reading answers

    private static String s(String v) { return v == null ? "" : v; }
    private static long cents(String v) { String t = s(v).trim(); if (!t.matches("-?\\d+") || t.length() > 12) return 0; return Long.parseLong(t); }
    private static String last4(String v) { String d = s(v).replaceAll("\\D", ""); return d.length() >= 4 ? d.substring(d.length() - 4) : ""; }
    private static String[] sp(String v) { return s(v).split(US, -1); }
    private static String at(String[] a, int i) { return i >= 0 && i < a.length ? a[i] : ""; }
    private static Map<String, String> additional(String v) {
        Map<String, String> o = new HashMap<String, String>();
        for (String part : s(v).split(US)) { int i = part.indexOf('='); if (i > 0) o.put(part.substring(0, i), part.substring(i + 1)); }
        return o;
    }
    private static String brandOf(String code) {
        if ("01".equals(code)) return "VISA"; if ("02".equals(code)) return "MASTERCARD"; if ("03".equals(code)) return "AMEX"; if ("04".equals(code)) return "DISCOVER";
        if ("05".equals(code)) return "DINERS"; if ("07".equals(code)) return "JCB"; if ("17".equals(code)) return "INTERAC"; if ("18".equals(code)) return "UNIONPAY"; if ("19".equals(code)) return "MAESTRO"; if ("32".equals(code)) return "DNA";
        return "";
    }
    private static String entryOf(String c) {
        if ("0".equals(c)) return "MANUAL"; if ("1".equals(c) || "5".equals(c)) return "SWIPE"; if ("2".equals(c)) return "TAP"; if ("3".equals(c)) return "SCAN"; if ("4".equals(c)) return "CHIP";
        return "";
    }
    private static String friendly(String code) {
        if ("100001".equals(code)) return "The customer did not finish on the terminal in time.";
        if ("100002".equals(code)) return "Cancelled on the terminal.";
        if ("100025".equals(code)) return "The terminal says to close the batch first (Hotel Desk, Setup, Card Terminal, Close batch).";
        if ("100011".equals(code)) return "The terminal says this looks like a duplicate of a card payment it already has.";
        if ("100021".equals(code)) return "That payment is already voided.";
        if ("100023".equals(code)) return "The terminal could not find that payment (already settled or voided?).";
        if ("100500".equals(code)) return "The customer did not accept the card surcharge.";
        return null;
    }

    /** kind: sale, refund, void. rest layout per answer type: T01 host 0, amount 2, account 3, trace 4, additional 8; T03/T05 additional 5; R03 host 2, amount 6, account 7, trace 8, additional 12. */
    private static R build(Msg m, String[] host, String[] amt, String[] acct, String[] tr, Map<String, String> add, boolean ok, boolean forcedDecline, long req, String kind) {
        R o = new R(); String code = m.code;
        boolean partialCode = "000002".equals(code);
        o.ok = ok; o.partial = ok && partialCode;
        String hostCode = at(host, 0), hostMsg = at(host, 1);
        o.errorCode = hostCode.length() > 0 ? hostCode : code;
        o.authCode = at(host, 2); o.tranNo = at(tr, 0);
        o.last4 = last4(at(acct, 0)).length() > 0 ? last4(at(acct, 0)) : last4(at(acct, 13));
        o.entry = entryOf(at(acct, 1));
        String b = brandOf(at(acct, 6));
        if (b.length() == 0) b = s(add.get("APPLAB")).replaceAll("(?i)\\s*(CREDIT|DEBIT)\\s*$", "").trim();
        o.brand = b;
        long approved = cents(at(amt, 0));
        long sur = cents(at(amt, 12)) != 0 ? cents(at(amt, 12)) : cents(at(amt, 4)), cb = cents(at(amt, 11)) != 0 ? cents(at(amt, 11)) : cents(at(amt, 3));
        if (req > 0 && sur > 0 && approved == req + sur) approved -= sur;
        if (req > 0 && cb > 0 && approved == req + cb) approved -= cb;
        if (ok && approved == 0 && req > 0 && !"void".equals(kind)) approved = req;   // "OK" with no amount shown: it took what we asked
        o.approved = ok ? approved : 0;
        if (ok && req > 0 && approved < req) o.partial = true;
        if (ok) o.message = "000003".equals(code) ? "Approved (the terminal did not add the surcharge)" : o.partial ? "Partially approved" : "Approved";
        else if (forcedDecline) o.message = hostMsg.length() > 0 ? hostMsg : s(m.msg).length() > 0 ? m.msg : "Declined";
        else { String fr = friendly(code); o.message = fr != null ? fr : s(m.msg).length() > 0 ? m.msg : hostMsg.length() > 0 ? hostMsg : "Terminal answered " + code; }
        return o;
    }

    private static R fromTxn(Msg m, long req, String kind) {
        int addIdx = "T01".equals(m.cmd) ? 8 : 5;
        String c = m.code; R o;
        boolean ok = "000000".equals(c) || "000001".equals(c) || "000003".equals(c) || "000002".equals(c);
        o = build(m, sp(m.rest(0)), sp(m.rest(2)), sp(m.rest(3)), sp(m.rest(4)), additional(m.rest(addIdx)), ok, "000100".equals(c), req, kind);
        if ("000100".equals(c)) o.declined = true;
        if ("100001".equals(c)) { /* the customer did not finish: nothing charged */ }
        if ("100002".equals(c)) o.cancelled = true;
        if ("100007".equals(c) || "100009".equals(c) || "100101".equals(c)) { o.unknown = true; o.message = "The terminal reported \"" + (s(m.msg).length() > 0 ? m.msg : c) + "\". The card may or may not have been charged. Look at the terminal screen or its receipt before trying again."; }
        if ("100503".equals(c) || "100511".equals(c) || "100516".equals(c) || "100519".equals(c) || "100520".equals(c) || "100521".equals(c)) { o.busy = true; o.message = "The terminal is busy (" + (s(m.msg).length() > 0 ? m.msg : c) + "). Wait a moment and try again."; }
        return o;
    }

    private static R fromRecord(Msg m, long req, String kind) {
        String[] host = sp(m.rest(2)), amt = sp(m.rest(6));
        String hc = at(host, 0);
        boolean ok = hc.matches("^0{1,6}$|^10$") && cents(at(amt, 0)) > 0;
        R o = build(m, host, amt, sp(m.rest(7)), sp(m.rest(8)), additional(m.rest(12)), ok, !ok, req, kind);
        if (!ok) o.declined = true;
        return o;
    }

    private static R failure(String message) { R o = new R(); o.message = message; return o; }
    private static R unreachable(String message) { R o = failure(message); o.unreachable = true; return o; }
    private static R unknownResult(String message) { R o = failure(message); o.unknown = true; return o; }

    // ------------------------------------------------------------------ the commands

    private static final class Cfg { String host, ver; int port, ackMs, lookupDelayMs; long timeoutMs; }

    private static String[] t00(Cfg c, String type, String amount, String trace) { return new String[] { "T00", c.ver, type, amount, "", trace, "", "", "", "", "" }; }

    private static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException e) { Thread.currentThread().interrupt(); } }

    private static void abortFresh(Cfg c) {
        Socket sk = new Socket();
        try {
            sk.connect(new InetSocketAddress(c.host, c.port), 1500); sk.setSoTimeout(1500);
            OutputStream o = sk.getOutputStream(); o.write(frame(new String[] { "A14", c.ver })); o.flush();
            try { sk.getInputStream().read(); } catch (IOException ignored) { }
        } catch (IOException ignored) {
        } finally { try { sk.close(); } catch (IOException ignored) { } }
    }

    /** Ask the terminal what it did with an ECR reference (Local Detail Report R02). */
    private static R lookup(Cfg c, String ecr, String tranNo, int tries, String kind, long req) {
        for (int i = 0; i < tries; i++) {
            if (i > 0) sleep(c.lookupDelayMs);
            List<Msg> msgs;
            try { msgs = exchange(c.host, c.port, new String[] { "R02", c.ver, "00", "", "", "", s(tranNo), "", ref(ecr), "", "2" }, 15000, c.ackMs, true, null, null); }
            catch (PaxEx e) { continue; }
            Msg found = null;
            for (Msg m : msgs) if ("R03".equals(m.cmd) && "000000".equals(m.code) && (ecr == null || ecr.length() == 0 || ref(ecr).equals(at(sp(m.rest(8)), 1)))) found = m;
            if (found != null) return fromRecord(found, req, kind);
        }
        R nf = failure("The terminal has no record of that request."); nf.notFound = true; return nf;
    }

    /** A command that moves money: a timeout or lost link means cancel, look it up, otherwise unknown. It is NEVER sent again. */
    private static R money(Cfg c, Slot slot, String[] fields, String label, String kind, long req, String ecr) {
        Track track = new Track(); slot.track = track;
        try {
            List<Msg> msgs = exchange(c.host, c.port, fields, c.timeoutMs, c.ackMs, false, track, new String[] { "A14", c.ver });
            Msg m = msgs.get(0);
            if (!("T01".equals(m.cmd) || "T03".equals(m.cmd) || "T05".equals(m.cmd))) { R f = failure(label + ": the terminal answered " + m.cmd + " " + m.code + " " + m.msg); f.errorCode = m.code; return f; }
            return fromTxn(m, req, kind);
        } catch (PaxEx e) {
            if ("unreachable".equals(e.kind)) return unreachable(e.getMessage());
            if (!slot.cancelRequested) abortFresh(c);
            R l = lookup(c, ecr, "", 3, kind, req);
            if (!l.notFound && (l.ok || l.errorCode.length() > 0)) { l.recovered = true; if (!l.ok && l.message.length() > 0) l.message += " (checked on the terminal)"; return l; }
            return unknownResult(label + ": unknown result. Look at the terminal screen or its receipt to see if the card was charged. Do not run it again until you know.");
        }
    }

    private static R doTest(Cfg c) {
        List<Msg> msgs;
        try { msgs = exchange(c.host, c.port, new String[] { "A00", c.ver }, 15000, c.ackMs, true, null, null); }
        catch (PaxEx e) { return "unreachable".equals(e.kind) ? unreachable(e.getMessage()) : failure(e.getMessage()); }
        Msg m = msgs.get(0);
        if (!"A01".equals(m.cmd)) return failure("The terminal answered " + (m.cmd.length() > 0 ? m.cmd : "something unexpected") + " (is this a PAX terminal on port " + c.port + "?)");
        R r = new R(); Map<String, String> a = additional(m.rest(6));
        r.ok = "000000".equals(m.code); r.errorCode = m.code; r.serial = m.rest(0); r.model = m.rest(1); r.firmware = m.rest(2); r.appName = s(a.get("APPNAME")); r.appVersion = s(a.get("APPVERSION"));
        String bits = "PAX " + r.model.replaceFirst("(?i)^PAX\\s*", "") + (r.serial.length() > 0 ? ", serial " + r.serial : "") + (r.firmware.length() > 0 ? ", firmware " + r.firmware : "");
        if (r.ok && "N".equals(m.rest(9))) { r.ok = false; r.message = "The terminal answered but its payment app is not activated. " + bits; }
        else r.message = r.ok ? "Terminal answered. " + bits : (s(m.msg).length() > 0 ? m.msg : "The terminal did not accept Initialize") + " (" + m.code + ")";
        return r;
    }

    private static R doBatch(Cfg c, Slot slot) {
        Track track = new Track(); slot.track = track; List<Msg> msgs;
        try { msgs = exchange(c.host, c.port, new String[] { "B00", c.ver, "" }, c.timeoutMs, c.ackMs, false, track, new String[] { "A14", c.ver }); }
        catch (PaxEx e) {
            if ("unreachable".equals(e.kind)) return unreachable(e.getMessage());
            return unknownResult("Close batch: unknown result. Look at the terminal screen or its batch report to see if it closed. Do not run it again until you know.");
        }
        Msg m = msgs.get(0); R o = new R();
        if (!"B01".equals(m.cmd)) return failure("Close batch: the terminal answered " + m.cmd + " " + m.code + " " + m.msg);
        String[] host = sp(m.rest(0)); Map<String, String> a = additional(m.rest(6));
        long count = 0, total = 0;
        for (String x : s(m.rest(1)).split("=")) count += cents(x);
        for (String x : s(m.rest(2)).split("=")) total += cents(x);
        o.ok = "000000".equals(m.code) || "000029".equals(m.code) || "000300".equals(m.code);
        o.errorCode = m.code; o.batchNo = at(host, 5); o.total = total; o.count = count;
        if (o.ok) o.message = "000029".equals(m.code) ? "Batch closed, but " + (a.containsKey("FAILEDCOUNT") ? a.get("FAILEDCOUNT") : "some") + " records failed to upload. Ask Kurv about the failed records." : "000300".equals(m.code) ? "Batch closed, but it is OUT OF BALANCE. Call Kurv to reconcile it." : "Batch closed";
        else { String fr = friendly(m.code); o.message = fr != null ? fr : s(m.msg).length() > 0 ? m.msg : "The terminal could not close the batch (" + m.code + ")"; }
        return o;
    }

    // ------------------------------------------------------------------ the entry point

    private static Slot slotOf(Req q) {
        String k = q.ip.trim() + ":" + q.port;
        synchronized (SLOTS) { Slot s = SLOTS.get(k); if (s == null) { s = new Slot(); SLOTS.put(k, s); } return s; }
    }

    private static Res toRes(R r, Req q, String ecr) {
        Res o = new Res(); o.op = q.op; o.ecr = ecr; o.message = r.message.length() > 300 ? r.message.substring(0, 300) : r.message;
        boolean moneyOp = q.op.equals("sale") || q.op.equals("refund") || q.op.equals("void") || q.op.equals("lookup");
        if (r.unknown) o.status = "unknown";
        else if (r.ok && !moneyOp) o.status = "ok";
        else if (r.ok && r.partial) o.status = "partial";
        else if (r.ok) o.status = "approved";
        else if (r.cancelled) o.status = "cancelled";
        else if (r.declined) o.status = "declined";
        else o.status = "error";
        if (o.status.equals("approved") || o.status.equals("partial")) {
            o.approvedCents = Math.max(0, r.approved); o.brand = r.brand.length() > 20 ? r.brand.substring(0, 20) : r.brand; o.last4 = last4(r.last4); o.entry = r.entry;
            o.authCode = r.authCode.replaceAll("[^A-Za-z0-9]", ""); if (o.authCode.length() > 12) o.authCode = o.authCode.substring(0, 12);
            o.tranNo = r.tranNo.replaceAll("\\D", ""); if (o.tranNo.length() > 12) o.tranNo = o.tranNo.substring(0, 12);
        }
        o.recovered = r.recovered; o.busy = r.busy; o.unreachable = r.unreachable; o.notFound = r.notFound && q.op.equals("lookup");
        if (q.op.equals("batch") && r.ok) { o.batchNo = r.batchNo.replaceAll("\\D", ""); o.batchTotalCents = r.total; o.batchCount = r.count; }
        if (q.op.equals("test")) { o.model = r.model; o.serial = r.serial.replaceAll("[^A-Za-z0-9]", ""); o.firmware = r.firmware; o.appName = r.appName; o.appVersion = r.appVersion; }
        return o;
    }

    /** Runs one request (blocking: call it from a background thread). Asking again with the same ECR reference for a money request gives the same answer and never reaches the terminal twice. */
    static Res run(Req q) {
        final String ecr = ref(q.ecr), op = q.op;
        boolean moneyOp = op.equals("sale") || op.equals("refund") || op.equals("void");
        if (moneyOp) {
            if (ecr.length() == 0) { Req z = q; return toRes(failure("A card request needs its ECR reference."), z, ecr); }
            Object[] had; boolean mine = false; String key = op + ":" + ecr;
            synchronized (KNOWN) {
                long t = System.currentTimeMillis();
                for (String k : new ArrayList<String>(KNOWN.keySet())) if (t - (Long) KNOWN.get(k)[0] > 15 * 60000L) KNOWN.remove(k);
                had = KNOWN.get(key);
                if (had == null) { had = new Object[] { t, null, new Object() }; KNOWN.put(key, had); mine = true; }
            }
            if (mine) { Res r = exec(q, ecr); synchronized (had[2]) { had[1] = r; had[2].notifyAll(); } return r; }
            synchronized (had[2]) { while (had[1] == null) { try { had[2].wait(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; } } }
            return had[1] == null ? toRes(failure("Still waiting for the terminal."), q, ecr) : (Res) had[1];
        }
        return exec(q, ecr);
    }

    private static Res exec(Req q, String ecr) {
        Cfg c = new Cfg(); c.host = q.ip.trim(); c.port = q.port; c.ver = q.version.trim().length() > 0 ? q.version.trim() : "1.28"; c.ackMs = q.ackMs; c.lookupDelayMs = q.lookupDelayMs; c.timeoutMs = Math.max(1, q.timeoutSec) * 1000L;
        if (c.host.length() == 0) return toRes(unreachable("No terminal IP address is set (Hotel Desk, Setup, Card Terminal)."), q, ecr);
        Slot slot = slotOf(q); String op = q.op;
        try {
            if (op.equals("cancel")) {
                slot.cancelRequested = true; Track t = slot.track; R r = new R();
                if (t != null && t.abort()) { r.ok = true; r.message = "Cancel sent to the terminal"; }
                else { abortFresh(c); r.ok = true; r.message = "Cancel sent to the terminal"; }
                if (slot.busy && t != null) t.shorten(20000);   // do not wait the full time after the cashier cancelled
                return toRes(r, q, ecr);
            }
            if (op.equals("lookup")) return toRes(lookup(c, ecr, q.tranNo, 1, "sale", q.cents), q, ecr);
            synchronized (slot) { if (slot.busy) { R r = failure("The terminal is busy with another request. Wait for it to finish."); r.busy = true; return toRes(r, q, ecr); } slot.busy = true; slot.cancelRequested = false; slot.track = null; }
            try {
                R r;
                if (op.equals("test")) r = doTest(c);
                else if (op.equals("batch")) r = doBatch(c, slot);
                else if (op.equals("sale") || op.equals("refund")) {
                    if (q.cents <= 0) r = failure("The amount must be more than zero.");
                    else r = money(c, slot, t00(c, op.equals("sale") ? "01" : "02", String.valueOf(q.cents), ecr + US + ecr), op.equals("sale") ? "Card payment" : "Card refund", op, q.cents, ecr);
                }
                else if (op.equals("void")) {
                    if (s(q.tranNo).length() == 0) r = failure("There is no terminal transaction number for this payment, so it cannot be voided here.");
                    else r = money(c, slot, t00(c, "16", "", ecr + US + ecr + US + US + q.tranNo), "Void", "void", 0, ecr);
                }
                else r = failure("Unknown card request.");
                return toRes(r, q, ecr);
            } finally { slot.busy = false; slot.track = null; }
        } catch (RuntimeException e) {
            return toRes(unreachable(String.valueOf(e.getMessage())), q, ecr);
        }
    }
}
