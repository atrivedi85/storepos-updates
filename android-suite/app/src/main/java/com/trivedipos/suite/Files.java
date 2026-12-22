package com.trivedipos.suite;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/** Saving into the phone's Downloads (with a notification), sharing and printing. */
final class Files {
    static final String CHANNEL = "downloads";
    static final int REQ_NOTIF = 11, REQ_STORAGE = 12;
    private final Activity a;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<Runnable> waiting = new ArrayList<>();   // saves waiting for the storage permission (Android 9 and older)
    private boolean askedNotif;

    interface Saved { void show(String name, Uri uri, String mime); }
    /** The app's own "Saved to Downloads: Open / Share" bar (Android 10 and newer). */
    Saved onSaved;

    Files(Activity a) { this.a = a; }

    void toast(final String m) { ui.post(() -> Toast.makeText(a, m, Toast.LENGTH_LONG).show()); }

    private boolean needStorage() { return Build.VERSION.SDK_INT < 29 && a.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED; }

    void askNotif() {
        if (askedNotif || Build.VERSION.SDK_INT < 33) return;
        askedNotif = true;
        if (a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) a.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF);
    }

    void onPermission(int req, boolean ok) {
        if (req != REQ_STORAGE) return;
        List<Runnable> run = new ArrayList<>(waiting);
        waiting.clear();
        if (ok) for (Runnable r : run) r.run(); else if (!run.isEmpty()) toast("The file was not saved: storage access was not allowed.");
    }

    /** Writes the bytes into Downloads and says so. done (may be null) gets the final name, or null if it failed. */
    void save(final byte[] data, final String mime, final String name, final java.util.function.Consumer<String> done) {
        if (needStorage()) { waiting.add(() -> save(data, mime, name, done)); a.requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE); return; }
        askNotif();
        new Thread(() -> {
            try {
                String kind = mime == null || mime.isEmpty() ? "application/octet-stream" : mime;
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    cv.put(MediaStore.Downloads.MIME_TYPE, kind);
                    cv.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri u = a.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (u == null) throw new Exception("no file");
                    try (OutputStream o = a.getContentResolver().openOutputStream(u)) { o.write(data); }
                    notifySaved(name, u, kind);
                    if (onSaved != null) ui.post(() -> onSaved.show(name, u, kind)); else toast("Saved to Downloads: " + name);
                } else {
                    File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                    dir.mkdirs();
                    File f = new File(dir, name);
                    for (int i = 1; f.exists() && i < 100; i++) f = new File(dir, "(" + i + ") " + name);
                    try (FileOutputStream o = new FileOutputStream(f)) { o.write(data); }
                    MediaScannerConnection.scanFile(a, new String[]{f.getPath()}, null, null);
                    DownloadManager dm = (DownloadManager) a.getSystemService(Context.DOWNLOAD_SERVICE);
                    dm.addCompletedDownload(f.getName(), "Saved from Trivedi", true, kind, f.getPath(), data.length, true);   // shows the notification
                    toast("Saved to Downloads: " + f.getName());
                }
                if (done != null) ui.post(() -> done.accept(name));
            } catch (Throwable e) {
                toast("Could not save the file. Check the free space on the phone, then try again.");
                if (done != null) ui.post(() -> done.accept(null));
            }
        }).start();
    }

    private void notifySaved(String name, Uri u, String mime) {
        try {
            NotificationManager nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_DEFAULT));
            Intent view = new Intent(Intent.ACTION_VIEW).setDataAndType(u, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            int id = (int) (System.currentTimeMillis() & 0x7fffffff);
            PendingIntent open = PendingIntent.getActivity(a, id, view, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            nm.notify(id, new Notification.Builder(a, CHANNEL).setSmallIcon(R.drawable.ic_stat_download)
                    .setColor(Ui.AMBER).setContentTitle(name).setContentText("Saved to Downloads. Tap to open.").setContentIntent(open).setAutoCancel(true).build());
        } catch (Throwable ignored) { /* the file is saved either way */ }
    }

    /** A file at a web address: Android's own downloader, with the sign-in cookie for our own site only. */
    void download(final String url, final String userAgent, final String mime, final String name) {
        if (url == null || !url.startsWith("https://")) { toast("This download can't be saved here."); return; }
        if (needStorage()) { waiting.add(() -> download(url, userAgent, mime, name)); a.requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE); return; }
        askNotif();
        try {
            DownloadManager.Request r = new DownloadManager.Request(Uri.parse(url));
            if (mime != null && !mime.isEmpty()) r.setMimeType(mime);
            if (SuiteLogic.isOurHost(Uri.parse(url).getHost())) {
                String ck = CookieManager.getInstance().getCookie(url);
                if (ck != null) r.addRequestHeader("Cookie", ck);
            }
            if (userAgent != null) r.addRequestHeader("User-Agent", userAgent);
            r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            ((DownloadManager) a.getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(r);
            toast("Downloading " + name);
        } catch (Exception e) { toast("Download failed. Check your internet, then try again."); }
    }

    /** The guessed name Android would use when the page gives none. */
    static String guess(String url, String disposition, String mime) {
        String n = SuiteLogic.fileName(null, disposition, url, mime);
        return n.startsWith("Trivedi file") && url != null && url.startsWith("https://") ? SuiteLogic.fileName(URLUtil.guessFileName(url, disposition, mime), null, url, mime) : n;
    }

    void share(byte[] data, String mime, String name) {
        try {
            File dir = new File(a.getCacheDir(), "shared");
            dir.mkdirs();
            try (FileOutputStream o = new FileOutputStream(new File(dir, name))) { o.write(data); }
            Uri uri = new Uri.Builder().scheme("content").authority(ShareProvider.AUTHORITY).path("/shared/" + name).build();
            Intent send = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(name, uri));
            a.startActivity(Intent.createChooser(send, "Share"));
        } catch (Exception e) { toast("Could not share."); }
    }

    void printPdf(String name, byte[] bytes) {
        try {
            ((PrintManager) a.getSystemService(Context.PRINT_SERVICE)).print(name, new PrintDocumentAdapter() {
                @Override public void onLayout(PrintAttributes o, PrintAttributes n, CancellationSignal c, LayoutResultCallback cb, Bundle x) {
                    if (c.isCanceled()) { cb.onLayoutCancelled(); return; }
                    cb.onLayoutFinished(new PrintDocumentInfo.Builder(name).setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(), true);
                }
                @Override public void onWrite(PageRange[] pages, ParcelFileDescriptor dest, CancellationSignal c, WriteResultCallback cb) {
                    try (OutputStream out = new FileOutputStream(dest.getFileDescriptor())) { out.write(bytes); cb.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES}); }
                    catch (Exception e) { cb.onWriteFailed(e.getMessage()); }
                    finally { try { dest.close(); } catch (Exception ignored) { } }
                }
            }, new PrintAttributes.Builder().build());
        } catch (Exception e) { toast("Could not print."); }
    }
}
