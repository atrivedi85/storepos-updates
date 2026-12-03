package com.trivedipos.hoteldesk;

/** Runs PaxLink against the pretend PAX terminal (terminal/test/mock-pax-terminal.js). Use run-paxlink-test.sh (starts the pretend terminal, compiles, runs). */
public class PaxLinkTest {
    static int pass = 0, fail = 0;
    static void check(String name, boolean ok, String detail) { if (ok) { pass++; System.out.println("ok   " + name); } else { fail++; System.out.println("FAIL " + name + "  " + detail); } }
    static String d(PaxLink.Res r) { return r.status + " " + r.message + " approved=" + r.approvedCents + " last4=" + r.last4; }
    static PaxLink.Req q(String op, int port, long cents, String ecr) { PaxLink.Req r = new PaxLink.Req(); r.op = op; r.ip = "127.0.0.1"; r.port = port; r.cents = cents; r.ecr = ecr; r.lookupDelayMs = 60; r.ackMs = 400; r.timeoutSec = 30; return r; }

    public static void main(String[] a) throws Exception {
        int port = Integer.parseInt(a[0]), slow = Integer.parseInt(a[1]);
        PaxLink.Res r = PaxLink.run(q("test", port, 0, ""));
        check("test connection", r.status.equals("ok") && r.model.equals("A35") && r.serial.equals("MOCKPAX0001"), d(r));
        r = PaxLink.run(q("sale", port, 1500, "J1"));
        check("sale approved with last 4, brand, auth, terminal number", r.status.equals("approved") && r.approvedCents == 1500 && r.last4.equals("5103") && r.brand.equals("VISA") && r.authCode.startsWith("TAS") && r.tranNo.length() > 0 && r.entry.equals("TAP"), d(r));
        String tran = r.tranNo;
        check("the same ECR reference again gives the same answer", PaxLink.run(q("sale", port, 1500, "J1")).tranNo.equals(tran), "");
        r = PaxLink.run(q("sale", port, 1013, "J2")); check("declined", r.status.equals("declined") && r.approvedCents == 0, d(r));
        r = PaxLink.run(q("sale", port, 1051, "J3")); check("partial", r.status.equals("partial") && r.approvedCents == 525, d(r));
        r = PaxLink.run(q("sale", port, 1066, "J4")); check("cancelled on the terminal", r.status.equals("cancelled"), d(r));
        r = PaxLink.run(q("sale", port, 1055, "J5")); check("host receive error is unknown", r.status.equals("unknown"), d(r));
        PaxLink.Req v = q("void", port, 0, "J1v"); v.tranNo = tran; r = PaxLink.run(v); check("void by terminal transaction number", r.status.equals("approved"), d(r));
        r = PaxLink.run(q("refund", port, 1000, "J6")); check("refund", r.status.equals("approved") && r.approvedCents == 1000, d(r));
        r = PaxLink.run(q("lookup", port, 0, "J6")); check("lookup by ECR reference", r.status.equals("approved") && r.approvedCents == 1000, d(r));
        r = PaxLink.run(q("lookup", port, 0, "NOPE")); check("lookup of nothing says not found", r.notFound && !r.status.equals("approved"), d(r));
        r = PaxLink.run(q("sale", port, 1077, "J7")); check("link drops after approval: found by look-up, sent once", r.status.equals("approved") && r.recovered && r.approvedCents == 1077, d(r));
        r = PaxLink.run(q("sale", port, 1078, "J8")); check("link drops, nothing stored: unknown", r.status.equals("unknown"), d(r));
        PaxLink.Req h = q("sale", port, 1088, "J9"); h.timeoutSec = 1; r = PaxLink.run(h); check("no answer: unknown", r.status.equals("unknown"), d(r));
        h = q("sale", port, 1089, "J10"); h.timeoutSec = 1; r = PaxLink.run(h); check("no answer but approved: recovered", r.status.equals("approved") && r.recovered, d(r));
        r = PaxLink.run(q("sale", port, 1098, "J11")); check("damaged request (NAK) is sent again and approved", r.status.equals("approved"), d(r));
        r = PaxLink.run(q("sale", port, 1097, "J12")); check("damaged answer (bad LRC) is asked for again", r.status.equals("approved"), d(r));
        r = PaxLink.run(q("sale", port, 0, "J13")); check("zero amount refused", r.status.equals("error"), d(r));
        r = PaxLink.run(q("batch", port, 0, "")); check("close batch", r.status.equals("ok") && r.batchCount >= 1, d(r));
        r = PaxLink.run(q("sale", 1, 500, "J14")); check("unreachable terminal is an error, not unknown", r.status.equals("error") && r.unreachable, d(r));
        // slow terminal: busy, then cancel
        final PaxLink.Res[] first = new PaxLink.Res[1];
        Thread t = new Thread(new Runnable() { public void run() { first[0] = PaxLink.run(q("sale", slow, 2000, "J15")); } }); t.start();
        Thread.sleep(500);
        r = PaxLink.run(q("sale", slow, 100, "J16")); check("second request on a busy terminal is refused", r.busy && r.status.equals("error"), d(r));
        long t0 = System.currentTimeMillis(); r = PaxLink.run(q("cancel", slow, 0, "J15")); check("cancel is accepted while busy", r.status.equals("ok"), d(r));
        t.join(); check("the waiting sale ends as cancelled quickly", first[0].status.equals("cancelled") && System.currentTimeMillis() - t0 < 3000, d(first[0]));
        System.out.println(pass + " passed, " + fail + " failed"); System.exit(fail == 0 ? 0 : 1);
    }
}
