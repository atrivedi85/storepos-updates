package com.trivedipos.trivediai

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AppsLogicTest {
    private val json = """{"apps":[{"id":"hotel","name":"Hotel Desk","places":["Evansville Inn & Suites","One Life Studio & Suites"]},{"id":"pos","name":"Store POS","places":["Vape & Smoke Studio"]},{"name":"No id"},{"id":"office","places":[]}]}"""

    @Test fun parsesTheAppsAnswer() {
        val l = AppsLogic.parse(JSONObject(json))
        assertEquals(3, l.size)   // the row without an id is left out
        assertEquals("hotel", l[0].id); assertEquals("Hotel Desk", l[0].name); assertEquals(2, l[0].places.size)
        assertEquals("office", l[2].name); assertTrue(l[2].places.isEmpty())   // no name: the id is shown
    }
    @Test fun noAppsGivesAnEmptyList() {
        assertTrue(AppsLogic.parse(null).isEmpty()); assertTrue(AppsLogic.parse(JSONObject("""{"apps":[]}""")).isEmpty()); assertTrue(AppsLogic.parse(JSONObject()).isEmpty())
    }
    @Test fun wantedIsEveryAppNotSwitchedOff() {
        val l = AppsLogic.parse(JSONObject(json))
        assertEquals("""["hotel","pos","office"]""", AppsLogic.wanted(l, emptySet()).toString())
        assertEquals("""["hotel","office"]""", AppsLogic.wanted(l, setOf("pos")).toString())
        assertEquals("[]", AppsLogic.wanted(l, setOf("hotel", "pos", "office")).toString())
        assertEquals("[]", AppsLogic.wanted(emptyList(), emptySet()).toString())
    }
    @Test fun switchesAreSavedAsAList() {
        assertEquals(setOf("pos", "hotel"), AppsLogic.offFrom("pos, hotel,"))
        assertTrue(AppsLogic.offFrom(null).isEmpty()); assertTrue(AppsLogic.offFrom("").isEmpty())
        assertEquals("hotel,pos", AppsLogic.offToString(setOf("pos", "hotel")))
    }
    @Test fun sourceChipsAreCollectedFromParts() {
        val ans = JSONObject().put("role", "assistant").put("content", "")
        AppsLogic.addSrc(ans, JSONObject().put("text", "hi"))   // a part without src changes nothing
        assertNull(ans.optJSONArray("src"))
        AppsLogic.addSrc(ans, JSONObject().put("src", JSONObject().put("app", "hotel").put("name", "Hotel Desk").put("place", "Evansville Inn & Suites").put("what", "last night")))
        AppsLogic.addSrc(ans, JSONObject().put("src", JSONObject().put("app", "hotel").put("name", "Hotel Desk").put("place", "Evansville Inn & Suites")))
        AppsLogic.addSrc(ans, JSONObject().put("src", JSONObject().put("app", "pos").put("name", "Store POS")))
        assertEquals(3, ans.getJSONArray("src").length())
        val c = AppsLogic.chips(ans)
        assertEquals(2, c.size)   // the same chip twice shows once
        assertEquals("From Hotel Desk \u00b7 Evansville Inn & Suites", c[0].text); assertEquals("last night", c[0].what)
        assertEquals("From Store POS", c[1].text)
    }
    @Test fun noSourceNoChips() {
        assertTrue(AppsLogic.chips(JSONObject().put("content", "x")).isEmpty())
        assertTrue(AppsLogic.chips(JSONObject().put("src", JSONArray())).isEmpty())
    }
}
