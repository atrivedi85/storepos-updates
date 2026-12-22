package com.trivedipos.suite;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import java.util.ArrayList;

/** Speak instead of typing: a web view has no speech recognition, so the phone's own does it (English, Gujarati, Hindi). */
final class Voice {
    interface Heard {
        void words(String text, boolean last);
        void error(String code);
        void end();
    }

    private SpeechRecognizer rec;

    static boolean available(Context c) { return SpeechRecognizer.isRecognitionAvailable(c); }

    void start(Context c, String lang, final Heard h) {
        cancel();
        final SpeechRecognizer r = SpeechRecognizer.createSpeechRecognizer(c);
        rec = r;
        r.setRecognitionListener(new RecognitionListener() {
            private String first(Bundle b) {
                ArrayList<String> l = b == null ? null : b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                return l == null || l.isEmpty() ? "" : l.get(0);
            }
            private void done() { r.destroy(); if (rec == r) { rec = null; h.end(); } }
            @Override public void onReadyForSpeech(Bundle p) { }
            @Override public void onBeginningOfSpeech() { }
            @Override public void onRmsChanged(float v) { }
            @Override public void onBufferReceived(byte[] b) { }
            @Override public void onEndOfSpeech() { }
            @Override public void onEvent(int t, Bundle p) { }
            @Override public void onPartialResults(Bundle b) { String s = first(b); if (rec == r && !s.isEmpty()) h.words(s, false); }
            @Override public void onResults(Bundle b) { if (rec != r) return; String s = first(b); if (!s.isEmpty()) h.words(s, true); done(); }
            @Override public void onError(int e) {
                if (rec != r) return;
                if (e == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) h.error("not-allowed");
                else if (e != SpeechRecognizer.ERROR_NO_MATCH && e != SpeechRecognizer.ERROR_SPEECH_TIMEOUT && e != SpeechRecognizer.ERROR_CLIENT) h.error("code " + e);
                done();
            }
        });
        r.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L));
    }

    /** The person pressed the mic again: finish with what was heard. */
    void stop() { if (rec != null) rec.stopListening(); }

    void cancel() {
        SpeechRecognizer r = rec;
        rec = null;
        if (r != null) r.destroy();
    }
}
