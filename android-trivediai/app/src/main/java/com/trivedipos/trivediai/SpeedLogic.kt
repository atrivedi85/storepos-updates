package com.trivedipos.trivediai

import org.json.JSONObject
import java.util.Locale

/** The speed of an answer, counted by the AI computer itself ("stats" in /api/tai/part). Same words as speedText in cloud/site/ai/app.js. Tested in SpeedLogicTest.kt. */
object SpeedLogic {
    fun text(st: JSONObject?): String {
        val n = Math.round(st?.optDouble("words", 0.0) ?: 0.0); val v = st?.optDouble("perSec", 0.0) ?: 0.0
        if (n < 1 || v.isNaN() || v <= 0) return ""
        val per = if (v < 10) String.format(Locale.US, "%.1f", v) else Math.round(v).toString()
        return per + " tokens a second \u00b7 " + String.format(Locale.US, "%,d", n) + if (n == 1L) " token" else " tokens"
    }
}
