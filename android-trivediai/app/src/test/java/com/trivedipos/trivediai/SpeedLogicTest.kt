package com.trivedipos.trivediai

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

class SpeedLogicTest {
    private fun s(words: Number, per: Number) = SpeedLogic.text(JSONObject().put("words", words).put("perSec", per))
    @Test fun sameWordsAsTheWebsite() {
        assertEquals("78 tokens a second \u00b7 1,312 tokens", s(1312, 77.6)); assertEquals("118 tokens a second \u00b7 262 tokens", s(262, 117.7)); assertEquals("7.3 tokens a second \u00b7 1 token", s(1, 7.26))
    }
    @Test fun nothingWhenTheMacDidNotCount() { assertEquals("", SpeedLogic.text(null)); assertEquals("", SpeedLogic.text(JSONObject())); assertEquals("", s(5, 0)); assertEquals("", s(0, 50)) }
}
