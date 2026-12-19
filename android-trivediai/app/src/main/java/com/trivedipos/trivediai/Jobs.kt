package com.trivedipos.trivediai

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

/**
 * "Tell me when it is done": pictures, videos and ads are made on the Mac and can take many minutes. While the app is open it
 * checks every few seconds (S.watch); when the app is closed, this checks every 15 minutes (the shortest Android allows) and
 * shows a notification when one is finished.
 */
object Jobs {
    private const val CH = "done"
    fun channel(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH, "Finished pictures, videos, ads and documents", NotificationManager.IMPORTANCE_DEFAULT))
    }
    /** Keeps the list of unfinished jobs (job id + kind), so the checker knows what to ask about after the app is closed. */
    fun remember(ctx: Context, open: List<JSONObject>) {
        val a = JSONArray(); open.forEach { a.put(JSONObject().put("job", it.s("job")).put("mode", it.s("mode")).put("state", it.s("state"))) }
        ctx.getSharedPreferences("tai", 0).edit().putString("jobs", a.toString()).apply()
        val wm = WorkManager.getInstance(ctx)
        if (open.isEmpty()) wm.cancelUniqueWork("jobs")
        else wm.enqueueUniquePeriodicWork("jobs", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<Checker>(15, TimeUnit.MINUTES).setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build())
    }
    fun notifyDone(ctx: Context, md: JSONObject) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val what = when (md.s("mode")) { "video" -> "Your video"; "ad" -> "Your ad"; "doc" -> "Your document"; else -> "Your picture" }
        val text = when (md.s("state")) { "done" -> "$what is ready."; "review" -> "The plan for your ad is ready to check."; else -> "$what stopped: " + md.s("error").ifEmpty { "a problem on the Mac." } }
        val pi = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        channel(ctx)
        try {
            NotificationManagerCompat.from(ctx).notify(md.s("job").hashCode(), NotificationCompat.Builder(ctx, CH).setSmallIcon(R.drawable.ic_note)
                .setContentTitle("TrivediAI").setContentText(text).setContentIntent(pi).setAutoCancel(true).build())
        } catch (e: SecurityException) { /* notifications turned off */ }
    }

    class Checker(ctx: Context, p: WorkerParameters) : CoroutineWorker(ctx, p) {
        override suspend fun doWork(): Result {
            val prefs = applicationContext.getSharedPreferences("tai", 0)
            val a = try { JSONArray(prefs.getString("jobs", "[]")) } catch (e: Exception) { JSONArray() }
            if (a.length() == 0 || !Api.signedIn()) return Result.success()
            val left = JSONArray()
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                try {
                    val j = Api.get((if (o.s("mode") == "ad") "ad/job" else "media/job") + "?job=" + o.s("job")).getJSONObject("job")
                    val st = j.s("state")
                    if (st == "done" || st == "failed" || st == "review" || st == "cancelled") { if (st != "cancelled") notifyDone(applicationContext, JSONObject().put("job", o.s("job")).put("mode", o.s("mode")).put("state", st).put("error", j.s("error"))) }
                    else left.put(o)
                } catch (e: ApiError) { if (e.status != 400 && e.status != 404) left.put(o) } catch (e: Exception) { left.put(o) }
            }
            prefs.edit().putString("jobs", left.toString()).apply()
            if (left.length() == 0) WorkManager.getInstance(applicationContext).cancelUniqueWork("jobs")
            return Result.success()
        }
    }
}
