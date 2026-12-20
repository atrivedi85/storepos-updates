package com.trivedipos.trivediai

import org.json.JSONArray
import org.json.JSONObject

/*
 * "Your apps" (Dec 20 2026), plain Kotlin so it is tested on the build machine (app/src/test/.../AppsLogicTest.kt).
 * Same rules as the website: cloud/site/ai/apps.js. The Worker (cloud/src/ai-apps.js) does the lookups itself, read only,
 * as the signed-in person; the phone only sends the list of switched-on apps and shows the small source chips.
 */
class AppInfo(val id: String, val name: String, val places: List<String>)
class SrcChip(val text: String, val what: String)

object AppsLogic {
    /** The answer of GET /api/tai/apps: { apps: [ { id, name, places: [..] } ] }. Rows without an id are left out. */
    fun parse(j: JSONObject?): List<AppInfo> {
        val a = j?.optJSONArray("apps") ?: return emptyList()
        val out = ArrayList<AppInfo>()
        for (i in 0 until a.length()) {
            val o = a.optJSONObject(i) ?: continue
            val id = o.optString("id", ""); if (id.isEmpty()) continue
            val pl = o.optJSONArray("places")?.let { p -> (0 until p.length()).map { p.optString(it, "") }.filter { it.isNotEmpty() } } ?: emptyList()
            out.add(AppInfo(id, o.optString("name", "").ifEmpty { id }, pl))
        }
        return out
    }

    /** The ids sent in every question (the website's wanted()): every app of this login that is not switched off. */
    fun wanted(list: List<AppInfo>, off: Set<String>): JSONArray = JSONArray().also { a -> list.filter { it.id !in off }.forEach { a.put(it.id) } }

    /** The switched-off ids are kept as one comma list in SharedPreferences. */
    fun offFrom(saved: String?): Set<String> = (saved ?: "").split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
    fun offToString(off: Set<String>): String = off.sorted().joinToString(",")

    /** What one polled part gives the answer: its "src" (an object) is added to the answer's "src" list. */
    fun addSrc(answer: JSONObject, part: JSONObject) {
        val s = part.optJSONObject("src") ?: return
        val all = answer.optJSONArray("src") ?: JSONArray().also { answer.put("src", it) }
        all.put(s)
    }

    /** The small chips under an answer: "From Hotel Desk · Evansville Inn & Suites". The same text twice shows once. */
    fun chips(m: JSONObject): List<SrcChip> {
        val a = m.optJSONArray("src") ?: return emptyList()
        val seen = HashSet<String>(); val out = ArrayList<SrcChip>()
        for (i in 0 until a.length()) {
            val x = a.optJSONObject(i) ?: continue
            val name = x.optString("name", "").ifEmpty { "your app" }; val place = x.optString("place", "")
            val t = "From " + name + (if (place.isNotEmpty()) " \u00b7 $place" else "")
            if (seen.add(t)) out.add(SrcChip(t, x.optString("what", "")))
        }
        return out
    }
}
