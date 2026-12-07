package app.unasbackup

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.ContextWrapper
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal

/** Fingerprint, face or the phone's own PIN/pattern, so nobody else can open the app or change its settings. */
object AppLock {
    /** False when the phone has no screen lock at all, in which case there is nothing to check against. */
    fun available(ctx: Context): Boolean =
        (ctx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceSecure

    /** Never locks in demo mode or before anyone has signed in (fresh install, Play reviewers). */
    fun shouldLock(ctx: Context, s: Settings): Boolean =
        !Demo.on && !s.demo && s.isConfigured() && s.lock && available(ctx)

    @Suppress("DEPRECATION")
    fun prompt(activity: Activity, title: String, onSuccess: () -> Unit) {
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = onSuccess()
        }
        try {
            val builder = BiometricPrompt.Builder(activity).setTitle(title)
            if (Build.VERSION.SDK_INT >= 30) {
                builder.setAllowedAuthenticators(
                    BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
                )
            } else {
                builder.setDeviceCredentialAllowed(true)
            }
            builder.build().authenticate(CancellationSignal(), activity.mainExecutor, callback)
        } catch (_: Exception) {
            // never crash the app because the prompt could not be shown; the Unlock button tries again
        }
    }
}

fun Context.findActivity(): Activity? {
    var c: Context? = this
    while (c is ContextWrapper) {
        if (c is Activity) return c
        c = c.baseContext
    }
    return null
}
