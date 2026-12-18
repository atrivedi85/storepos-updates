package com.trivedipos.trivediai

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.Locale

/** Voice: speak instead of typing (Android's own speech recognition: English, Gujarati, Hindi), and Listen to an answer. */
object Voice {
    var listening by mutableStateOf(false)
    var lang by mutableStateOf("en-US")
    var speakingAt by mutableStateOf(-1L)
    private var rec: SpeechRecognizer? = null

    fun load(ctx: Context) { lang = ctx.getSharedPreferences("tai", 0).getString("micLang", "en-US")!! }
    fun setLang(ctx: Context, l: String) { lang = l; ctx.getSharedPreferences("tai", 0).edit().putString("micLang", l).apply() }

    /** get(): the text in the box now; put(): the new text with what was heard added. */
    fun toggle(ctx: Context, get: () -> String, put: (String) -> Unit, fail: (String) -> Unit) {
        if (listening) { rec?.stopListening(); return }
        if (!SpeechRecognizer.isRecognitionAvailable(ctx)) { fail("Speech typing is not available on this phone. Install or turn on the Google app's voice typing."); return }
        val base = get().let { if (it.isBlank()) "" else it.trimEnd() + " " }
        var done = ""
        val r = SpeechRecognizer.createSpeechRecognizer(ctx); rec = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(p: Bundle?) { listening = true }
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(v: Float) {}
            override fun onBufferReceived(b: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onError(e: Int) {
                listening = false; r.destroy(); if (rec === r) rec = null
                if (e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) fail("Allow the microphone for TrivediAI in the phone's Settings to speak.")
                else if (e != SpeechRecognizer.ERROR_NO_MATCH && e != SpeechRecognizer.ERROR_SPEECH_TIMEOUT && e != SpeechRecognizer.ERROR_CLIENT) fail("The microphone stopped (code $e). Try again.")
            }
            override fun onResults(b: Bundle?) {
                b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { done = it }
                put(base + done); listening = false; r.destroy(); if (rec === r) rec = null
            }
            override fun onPartialResults(b: Bundle?) { b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { put(base + it) } }
            override fun onEvent(t: Int, p: Bundle?) {}
        })
        r.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L))
        listening = true
    }

    private var tts: TextToSpeech? = null
    private var ready = false
    fun speak(ctx: Context, at: Long, text: String) {
        if (speakingAt == at) { tts?.stop(); speakingAt = -1; return }
        tts?.stop()
        val t = text.replace(Regex("```[\\s\\S]*?```"), " ").replace(Regex("[*#`>_|]"), "").replace(Regex("\\s+"), " ").trim()
        val loc = when { Regex("[\\u0A80-\\u0AFF]").containsMatchIn(t) -> Locale("gu", "IN"); Regex("[\\u0900-\\u097F]").containsMatchIn(t) -> Locale("hi", "IN"); else -> Locale.US }
        fun go() {
            val e = tts ?: return; e.language = loc; speakingAt = at
            // long answers are read in pieces (each piece must be under the engine's limit)
            val parts = Regex("(?<=[.!?])\\s+").split(t).fold(ArrayList<String>()) { acc, s -> if (acc.isNotEmpty() && acc.last().length + s.length < 3000) acc[acc.size - 1] = acc.last() + " " + s else acc.add(s); acc }
            parts.forEachIndexed { i, p -> e.speak(p, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, null, if (i == parts.size - 1) "end" else "p$i") }
        }
        if (tts != null && ready) { go(); return }
        tts = TextToSpeech(ctx.applicationContext) { s ->
            ready = s == TextToSpeech.SUCCESS
            tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) {}
                override fun onDone(id: String?) { if (id == "end") speakingAt = -1 }
                @Deprecated("old") override fun onError(id: String?) { speakingAt = -1 }
            })
            if (ready) go()
        }
    }
    fun stopAll() { tts?.stop(); speakingAt = -1; rec?.stopListening() }
}
