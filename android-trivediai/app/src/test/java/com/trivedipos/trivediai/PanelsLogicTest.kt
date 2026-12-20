package com.trivedipos.trivediai

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class PanelsLogicTest {
    // ---- busy gauge
    private val busyJson = """{"can":true,"online":true,"state":"busy","busy":2,"max":3,"waiting":1,"place":1,"cpu":46.4,"gpu":71,"memUsedGB":58,"memTotalGB":96,"model":"gpt-oss:120b",
        "jobs":[{"kind":"chat","mine":true,"state":"running","left":null},{"kind":"video","mine":false,"state":"running","left":150},{"kind":"image","mine":true,"state":"waiting"},{"kind":"bogus","state":"running"}]}"""
    @Test fun loadParsesBusy() {
        val d = LoadLogic.parse(JSONObject(busyJson))
        assertTrue(d.online); assertEquals("busy", d.state); assertEquals(2, d.busy); assertEquals(3, d.max); assertEquals(1, d.place)
        assertEquals(46.4, d.cpu!!, 0.001); assertEquals("gpt-oss:120b", d.model)
        assertEquals(3, d.jobs.size)   // the unknown kind is left out
        assertNull(d.jobs[0].left); assertEquals(150, d.jobs[1].left); assertEquals("waiting", d.jobs[2].state)
        assertEquals(67, LoadLogic.pct(d)); assertEquals("Mac: Busy \u00b7 2 of 3", LoadLogic.chipText(d)); assertEquals("Mac: Busy", LoadLogic.shortText(d))
        assertEquals(60, LoadLogic.memPct(d)); assertEquals("about 3 min left", LoadLogic.timeLeft(d.jobs[1])); assertEquals("writing now", LoadLogic.timeLeft(d.jobs[0])); assertEquals("waiting", LoadLogic.timeLeft(d.jobs[2]))
    }
    @Test fun loadFreeUsesTheBusierOfProcessorAndGraphics() {
        val d = LoadLogic.parse(JSONObject("""{"online":true,"state":"free","busy":0,"max":3,"cpu":12,"gpu":33}"""))
        assertEquals(33, LoadLogic.pct(d)); assertEquals("Mac: Free", LoadLogic.chipText(d)); assertTrue(LoadLogic.sentence(d).startsWith("Nothing is running"))
    }
    @Test fun loadFullSaysYouWait() {
        val d = LoadLogic.parse(JSONObject("""{"online":true,"state":"full","busy":3,"max":3,"waiting":2,"place":2}"""))
        assertEquals(100, LoadLogic.pct(d)); assertEquals("Mac: Full \u00b7 you wait in line", LoadLogic.chipText(d)); assertTrue(LoadLogic.sentence(d).startsWith("You are number 2 in line."))
    }
    @Test fun loadOffAndMissingNumbers() {
        val off = LoadLogic.parse(JSONObject("""{"can":true,"online":false}""")); assertEquals("off", off.state); assertEquals("Mac: Off", LoadLogic.chipText(off)); assertEquals(0, LoadLogic.pct(off))
        assertEquals("off", LoadLogic.parse(null).state)
        val u = LoadLogic.parse(JSONObject("""{"online":true,"state":"free","busy":0,"max":3,"cpu":null,"gpu":null,"unknown":true,"jobs":[]}"""))
        assertNull(u.cpu); assertNull(LoadLogic.memPct(u)); assertTrue(LoadLogic.sentence(u).contains("did not say")); assertEquals(0, LoadLogic.pct(u))
        assertEquals("free", LoadLogic.parse(JSONObject("""{"online":true,"state":"weird"}""")).state)
    }
    @Test fun barColors() { assertEquals(0, LoadLogic.level(59)); assertEquals(1, LoadLogic.level(60)); assertEquals(1, LoadLogic.level(84)); assertEquals(2, LoadLogic.level(85)) }

    // ---- scheduled tasks
    private val schedJson = """{"tasks":[{"id":"s1","title":"x","prompt":"Weather for Evansville","repeat":"weekdays","time":"07:00","tz":"America/Chicago","when":"every weekday at 7:00 AM","chat":"c1","proj":"","paused":false,"next":1798030800000,"last":0,"note":"","running":false,"finished":false},
        {"id":"s2","prompt":"Old one","when":"once on Dec 1, 2026 at 9:00 AM","tz":"UTC","paused":false,"next":0,"last":1796115600000,"running":false,"finished":true},
        {"id":"s3","prompt":"Paused one","when":"every day at 1:00 PM","tz":"UTC","paused":true,"next":0,"last":0,"note":"Missed. The Mac was off.","running":false,"finished":false}],"unread":["c1","c7"],"max":10}"""
    @Test fun scheduleParses() {
        val j = JSONObject(schedJson); val l = SchedLogic.tasks(j)
        assertEquals(3, l.size); assertEquals("Weather for Evansville", l[0].prompt); assertEquals("every weekday at 7:00 AM", l[0].whenText)
        assertEquals(setOf("c1", "c7"), SchedLogic.unread(j)); assertEquals(1, SchedLogic.active(l))
    }
    @Test fun scheduleStatusWords() {
        val l = SchedLogic.tasks(JSONObject(schedJson))
        assertEquals("Next: Wed, Dec 23, 7:00 AM", SchedLogic.status(l[0]))   // 1798030800000 = Dec 23 2026 13:00 UTC = 7:00 AM in Chicago
        assertEquals("Done \u00b7 Tue, Dec 1, 9:00 AM", SchedLogic.status(l[1]))
        assertEquals("Paused", SchedLogic.status(l[2])); assertEquals("Paused \u00b7 Missed. The Mac was off.", SchedLogic.statusLine(l[2]))
        assertEquals("Running now\u2026", SchedLogic.status(SchedTask("a", "p", "w", "UTC", "", false, 5, 0, "", true, false)))
    }
    @Test fun aiScheduleBecomesAPost() {
        val b = SchedLogic.fromAi(JSONObject("""{"prompt":"Weather","repeat":"weekly","time":"07:00","day":"monday"}"""), "America/Chicago", "c1", "p1", "gpt-oss:120b")!!
        assertEquals("weekly", b.getString("repeat")); assertEquals("monday", b.getString("day")); assertEquals("c1", b.getString("chat")); assertEquals("America/Chicago", b.getString("tz"))
        assertNull(SchedLogic.fromAi(JSONObject("""{"prompt":"x"}"""), "UTC", "c", "", "m")); assertNull(SchedLogic.fromAi(null, "UTC", "c", "", "m"))
    }

    // ---- memory
    @Test fun memoryParsesAndChips() {
        val s = MemLogic.parse(JSONObject("""{"on":false,"max":100,"facts":[{"id":"a","fact":"Our hotel has 55 rooms"},{"id":"b","fact":"Short answers"}]}"""))
        assertFalse(s.on); assertEquals(2, s.facts.size); assertEquals("a", s.facts[0].id); assertEquals(100, s.max)
        val c = MemLogic.chips(JSONObject("""{"mem":[{"op":"remember","fact":"Hotel has 55 rooms"},{"op":"forget","fact":"Old"},{"op":"refused","fact":"x","why":"Passwords are never kept."},{"op":"refused"}]}"""))
        assertEquals(listOf("Remembered: Hotel has 55 rooms", "Forgot: Old", "Not saved: Passwords are never kept.", "Not saved: I could not keep that."), c.map { it.text })
        assertEquals(listOf(true, true, false, false), c.map { it.ok }); assertTrue(MemLogic.chips(JSONObject("{}")).isEmpty())
    }

    // ---- charts
    private val bar = """{"type":"bar","title":"Sales","labels":["Jan","Feb"],"series":[{"name":"Sales","values":[1200,"1,500"]}]}"""
    @Test fun chartParses() {
        val c = ChartLogic.parse("  $bar ")!!
        assertEquals("bar", c.type); assertEquals(listOf("Jan", "Feb"), c.labels); assertEquals(listOf(1200.0, 1500.0), c.series[0].values)
        assertEquals("\$2,50%".let { 250.0 }, ChartLogic.parse(bar.replace("\"1,500\"", "\"\$2,50%\""))!!.series[0].values[1], 0.0)
    }
    @Test fun chartRefusesBadBlocks() {
        assertNull(ChartLogic.parse("not json")); assertNull(ChartLogic.parse("[1,2]"))
        assertNull(ChartLogic.parse(bar.replace("bar", "radar")))
        assertNull(ChartLogic.parse(bar.replace("[1200,\"1,500\"]", "[1200]")))           // not as many values as labels
        assertNull(ChartLogic.parse(bar.replace("\"1,500\"", "\"lots\"")))
        assertNull(ChartLogic.parse("""{"type":"bar","labels":[],"series":[{"values":[]}]}"""))
        assertNull(ChartLogic.parse("""{"type":"pie","labels":["a","b"],"series":[{"values":[1,-2]}]}"""))
        assertNull(ChartLogic.parse("""{"type":"pie","labels":["a"],"series":[{"values":[0]}]}"""))
        val many = (1..31).joinToString(",") { "\"l$it\"" }; val vals = (1..31).joinToString(",")
        assertNull(ChartLogic.parse("""{"type":"bar","labels":[$many],"series":[{"values":[$vals]}]}"""))
    }
    @Test fun chartNamesAndPieKeepsOneSeries() {
        val c = ChartLogic.parse("""{"type":"pie","labels":["a","b"],"series":[{"values":[1,3]},{"name":"two","values":[1,1]}]}""")!!
        assertEquals(1, c.series.size); assertEquals("Series 1", c.series[0].name); assertEquals(listOf(0.25, 0.75), ChartLogic.shares(c.series[0].values))
    }
    @Test fun axisScale() {
        val s = ChartLogic.scale(0.0, 30500.0); assertEquals(0.0, s.lo, 0.0); assertEquals(40000.0, s.hi, 0.0); assertEquals(listOf(0.0, 10000.0, 20000.0, 30000.0, 40000.0), s.ticks)
        val t = ChartLogic.scale(-3.0, 8.0); assertEquals(-5.0, t.lo, 0.0); assertEquals(10.0, t.hi, 0.0); assertTrue(t.ticks.contains(0.0))
        val z = ChartLogic.scale(0.0, 0.0); assertEquals(0.0, z.lo, 0.0); assertTrue(z.hi >= 1.0)
        val sm = ChartLogic.scale(0.1, 0.9); assertEquals(0.0, sm.lo, 0.0); assertEquals(1.0, sm.hi, 1e-9); assertEquals(6, sm.ticks.size)
    }
    @Test fun numberShapes() {
        assertEquals("1.23M", ChartLogic.fmt(1234567.0)); assertEquals("2.5B", ChartLogic.fmt(2.5e9)); assertEquals("12,346", ChartLogic.fmt(12345.6))
        assertEquals("3.5", ChartLogic.fmt(3.5)); assertEquals("0", ChartLogic.fmt(0.0)); assertEquals("1200", ChartLogic.fmt(1200.0)); assertEquals("-5", ChartLogic.fmt(-5.0))
        assertEquals("1,200", ChartLogic.full(1200.0)); assertEquals("1,200.57", ChartLogic.full(1200.567)); assertEquals("1200", ChartLogic.plain(1200.0)); assertEquals("1.5", ChartLogic.plain(1.5))
    }
    @Test fun csvText() {
        val c = ChartLogic.parse("""{"type":"line","labels":["Jan, early","Feb \"x\""],"series":[{"name":"A","values":[1,2.5]},{"name":"B","values":[3,4]}]}""")!!
        assertEquals("Label,A,B\r\n\"Jan, early\",1,3\r\n\"Feb \"\"x\"\"\",2.5,4\r\n", ChartLogic.csv(c))
        assertEquals("Item,Bookings\r\n", ChartLogic.csv(ChartLogic.parse("""{"type":"pie","labels":["a"],"series":[{"name":"Bookings","values":[1]}]}""")!!).lines()[0] + "\r\n")
        assertEquals("Room-sales-by-month", ChartLogic.fileSlug("Room sales by month")); assertEquals("chart", ChartLogic.fileSlug("")); assertEquals("chart", ChartLogic.fileSlug("???"))
    }
}
