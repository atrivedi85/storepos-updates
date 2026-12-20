package com.trivedipos.trivediai

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/**
 * Draws a chart block (bar / line / pie) the way the website does (cloud/site/ai/charts.js svgOf): dark background, same colors,
 * same 640 x 360 layout. One drawing is used for the picture on the screen and for "Share as PNG" (made 2x as big).
 */
object ChartRender {
    private val COLORS = intArrayOf(0xFF5AB4F5.toInt(), 0xFFF5A623.toInt(), 0xFF3ECF8E.toInt(), 0xFFE86AA6.toInt(), 0xFFB39DDB.toInt(), 0xFFF2D649.toInt())
    private const val BG = 0xFF1F1E1D.toInt(); private const val INK = 0xFFE8E6E1.toInt(); private const val DIM = 0xFFA8A49C.toInt(); private const val GRID = 0xFF3A3835.toInt(); private const val ZERO = 0xFF6B6760.toInt()
    private const val W = ChartLogic.W.toFloat(); private const val H = ChartLogic.H.toFloat()

    private fun clip(s: String, n: Int) = if (s.length > n) s.take(n - 1) + "\u2026" else s
    private fun paint(color: Int, size: Float, align: Paint.Align = Paint.Align.LEFT, bold: Boolean = false) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color; textSize = size; textAlign = align; typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT }
    private fun fill(c: Int) = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = c; style = Paint.Style.FILL }

    fun draw(spec: ChartSpec, scale: Float = 2f): Bitmap {
        val bmp = Bitmap.createBitmap((W * scale).toInt(), (H * scale).toInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp); c.scale(scale, scale); c.drawColor(BG)
        val title = spec.title
        if (title.isNotEmpty()) c.drawText(clip(title, 70), W / 2, 24f + 2, paint(INK, 16f, Paint.Align.CENTER, true))
        val top = if (title.isNotEmpty()) 40f else 14f
        val labels = spec.labels; val series = spec.series
        if (spec.type == "pie") {
            val vals = series[0].values; val sh = ChartLogic.shares(vals)
            val cx = 190f; val cy = top + (H - top - 10) / 2; val r = min(140f, (H - top - 20) / 2)
            var a0 = -90f
            vals.forEachIndexed { i, _ ->
                if (sh[i] <= 0) return@forEachIndexed
                val sweep = (sh[i] * 360).toFloat()
                c.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), a0, sweep, true, fill(COLORS[i % COLORS.size]))
                c.drawArc(RectF(cx - r, cy - r, cx + r, cy + r), a0, sweep, true, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = BG; style = Paint.Style.STROKE; strokeWidth = 2f })
                a0 += sweep
            }
            val rows = min(labels.size, 15); val lh = min(22f, (H - top - 20) / rows)
            for (i in 0 until rows) {
                val y = top + 14 + i * lh; val pc = if (vals[i] > 0) String.format("%.1f", sh[i] * 100) + "%" else "0%"
                c.drawRoundRect(RectF(360f, y - 10, 372f, y + 2), 2f, 2f, fill(COLORS[i % COLORS.size]))
                c.drawText(clip(labels[i], 22) + "  " + pc, 380f, y, paint(INK, 13f))
            }
            if (labels.size > rows) c.drawText("+ ${labels.size - rows} more", 380f, top + 14 + rows * lh, paint(DIM, 12f))
            return bmp
        }
        val all = series.flatMap { it.values }; val sc = ChartLogic.scale(all.minOrNull() ?: 0.0, all.maxOrNull() ?: 1.0); val n = labels.size
        val long = labels.any { it.length > 6 } && n > 6
        val bot = if (long) 70f else 34f; val left = 58f; val right = 14f; val legend = if (series.size > 1) 24f else 0f
        val y0 = top + legend; val ph = H - bot - y0; val pw = W - left - right
        fun yOf(v: Double) = (y0 + ph - (v - sc.lo) / (sc.hi - sc.lo) * ph).toFloat()
        fun xOf(i: Int) = (left + pw * (i + 0.5f) / n)
        if (legend > 0) { var lx = left; series.forEachIndexed { k, s -> c.drawRoundRect(RectF(lx, top + 2, lx + 12, top + 14), 2f, 2f, fill(COLORS[k])); c.drawText(clip(s.name, 18), lx + 17, top + 13, paint(INK, 12f)); lx += 28 + min(18, s.name.length) * 7 } }
        for (t in sc.ticks) {
            c.drawLine(left, yOf(t), W - right, yOf(t), Paint().apply { color = if (t == 0.0) ZERO else GRID; strokeWidth = 1f })
            c.drawText(ChartLogic.fmt(t), left - 8, yOf(t) + 4, paint(DIM, 12f, Paint.Align.RIGHT))
        }
        val every = ceil(n / 12.0).toInt()
        labels.forEachIndexed { i, l ->
            if (i % every != 0) return@forEachIndexed
            if (long) { c.save(); c.rotate(-35f, xOf(i), y0 + ph + 14); c.drawText(clip(l, 12), xOf(i), y0 + ph + 14, paint(DIM, 12f, Paint.Align.RIGHT)); c.restore() }
            else c.drawText(clip(l, 12), xOf(i), y0 + ph + 20, paint(DIM, 12f, Paint.Align.CENTER))
        }
        if (spec.type == "bar") {
            val gw = pw / n * 0.78f; val bw = gw / series.size
            series.forEachIndexed { k, s -> s.values.forEachIndexed { i, v ->
                val x = xOf(i) - gw / 2 + k * bw; val hh = max(1f, abs(yOf(v) - yOf(0.0)))
                val yy = if (v >= 0) yOf(v) else yOf(0.0)
                c.drawRoundRect(RectF(x + 0.5f, yy, x + 0.5f + max(1f, bw - 1.5f), yy + hh), 2f, 2f, fill(COLORS[k]))
            } }
        } else {
            series.forEachIndexed { k, s ->
                val p = Path(); s.values.forEachIndexed { i, v -> if (i == 0) p.moveTo(xOf(i), yOf(v)) else p.lineTo(xOf(i), yOf(v)) }
                c.drawPath(p, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = COLORS[k]; style = Paint.Style.STROKE; strokeWidth = 2.5f; strokeJoin = Paint.Join.ROUND; strokeCap = Paint.Cap.ROUND })
            }
            series.forEachIndexed { k, s -> s.values.forEachIndexed { i, v ->
                val rr = if (n > 20) 3f else 4.5f
                c.drawCircle(xOf(i), yOf(v), rr, fill(COLORS[k])); c.drawCircle(xOf(i), yOf(v), rr, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = BG; style = Paint.Style.STROKE; strokeWidth = 1.5f })
            } }
        }
        return bmp
    }
}
