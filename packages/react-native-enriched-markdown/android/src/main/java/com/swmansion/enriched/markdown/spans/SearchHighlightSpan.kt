package com.swmansion.enriched.markdown.spans

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.text.Spanned
import android.text.TextPaint
import android.text.style.CharacterStyle
import android.text.style.LineBackgroundSpan
import kotlin.math.max
import kotlin.math.min

/**
 * Transient programmatic highlight span (e.g. search-result match highlight).
 *
 * Kept distinct from [HighlightSpan] so [MarkdownExtractor] and [HTMLGenerator] ignore it and
 * copy/selection/markdown export remain completely untouched. Uses [CharacterStyle] (not
 * `MetricAffectingSpan`) and [LineBackgroundSpan] so layout metrics and line heights never shift.
 */
class SearchHighlightSpan(
  private val backgroundColor: Int,
  private val foregroundColor: Int?,
) : CharacterStyle(),
  LineBackgroundSpan {
  private val backgroundPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
  private val rect = RectF()

  override fun updateDrawState(textPaint: TextPaint) {
    foregroundColor?.let { textPaint.color = it }
  }

  override fun drawBackground(
    canvas: Canvas,
    p: Paint,
    left: Int,
    right: Int,
    top: Int,
    baseline: Int,
    bottom: Int,
    text: CharSequence,
    start: Int,
    end: Int,
    lineNum: Int,
  ) {
    if (Color.alpha(backgroundColor) == 0) return
    if (text !is Spanned) return

    val spanStart = text.getSpanStart(this)
    val spanEnd = text.getSpanEnd(this)
    if (spanStart !in 0 until spanEnd) return
    if (spanEnd <= start || spanStart >= end) return

    val isFirst = spanStart >= start
    val isLast = spanEnd <= end

    val leadingMargin = InlineBackgroundGeometry.leadingMarginAt(text, start)
    val startX =
      if (isFirst) {
        InlineBackgroundGeometry.horizontalOffset(text, start, end, spanStart, p, leadingMargin) + left
      } else {
        left.toFloat() + leadingMargin
      }
    val endX =
      if (isLast) {
        InlineBackgroundGeometry.horizontalOffset(text, start, end, spanEnd, p, leadingMargin) + left
      } else {
        right.toFloat()
      }

    val metrics = p.fontMetricsInt
    val bandTop = max(top.toFloat(), (baseline + metrics.ascent).toFloat())
    val bandBottom = min(bottom.toFloat(), (baseline + metrics.descent).toFloat())
    val minX = min(startX, endX)
    val maxX = max(startX, endX)
    if (maxX <= minX || bandBottom <= bandTop) return

    backgroundPaint.color = backgroundColor
    rect.set(minX, bandTop, maxX, bandBottom)
    val cornerRadius = min(CORNER_RADIUS_PX, (bandBottom - bandTop) / 4f)
    canvas.drawRoundRect(rect, cornerRadius, cornerRadius, backgroundPaint)
  }

  companion object {
    private const val CORNER_RADIUS_PX = 6f
  }
}
