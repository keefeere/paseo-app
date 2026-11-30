package com.swmansion.enriched.markdown.utils.common

import android.text.BoringLayout
import android.text.Spannable
import android.text.SpannableString
import android.text.Spanned
import android.view.View
import android.widget.TextView
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType
import com.swmansion.enriched.markdown.EnrichedMarkdownInternalText
import com.swmansion.enriched.markdown.segments.CodeBlockContainerView
import com.swmansion.enriched.markdown.segments.ContainerNodeView
import com.swmansion.enriched.markdown.segments.TableContainerView
import com.swmansion.enriched.markdown.spans.SearchHighlightSpan
import com.swmansion.enriched.markdown.styles.StyleConfig

data class TextHighlightRange(
  val start: Int,
  val length: Int,
)

data class SearchHighlightConfig(
  val blockText: String,
  val occurrenceIndex: Int,
  val expectedMatchCount: Int,
  val ranges: List<TextHighlightRange>,
  val backgroundColor: Int?,
  val foregroundColor: Int?,
)

private fun parseOptionalColorInt(
  map: ReadableMap,
  key: String,
): Int? {
  if (!map.hasKey(key) || map.getType(key) != ReadableType.Number) return null
  return map.getDouble(key).toLong().toInt()
}

fun parseSearchHighlightConfig(map: ReadableMap?): SearchHighlightConfig? {
  if (map == null || !map.hasKey("ranges") || map.isNull("ranges")) return null
  val rawRanges = map.getArray("ranges") ?: return null
  if (rawRanges.size() == 0) return null

  val ranges = ArrayList<TextHighlightRange>(rawRanges.size())
  for (i in 0 until rawRanges.size()) {
    val entry = rawRanges.getMap(i) ?: continue
    if (!entry.hasKey("start") || !entry.hasKey("length")) continue
    val start = entry.getInt("start")
    val length = entry.getInt("length")
    if (start >= 0 && length > 0) {
      ranges.add(TextHighlightRange(start, length))
    }
  }
  if (ranges.isEmpty()) return null

  val blockText = if (map.hasKey("blockText") && !map.isNull("blockText")) map.getString("blockText") ?: "" else ""
  val occurrenceIndex = if (map.hasKey("occurrenceIndex") && !map.isNull("occurrenceIndex")) map.getInt("occurrenceIndex") else 0
  val expectedMatchCount =
    if (map.hasKey("expectedMatchCount") && !map.isNull("expectedMatchCount")) map.getInt("expectedMatchCount") else 0
  val backgroundColor = parseOptionalColorInt(map, "backgroundColor")
  val foregroundColor = parseOptionalColorInt(map, "color")

  return SearchHighlightConfig(
    blockText = blockText,
    occurrenceIndex = occurrenceIndex,
    expectedMatchCount = expectedMatchCount,
    ranges = ranges,
    backgroundColor = backgroundColor,
    foregroundColor = foregroundColor,
  )
}

private fun isWhitespaceCode(code: Int): Boolean =
  code == 0x20 ||
    code == 0x09 ||
    code == 0x0A ||
    code == 0x0B ||
    code == 0x0C ||
    code == 0x0D ||
    code == 0xA0 ||
    code == 0xFEFF ||
    code in 0x2000..0x200A ||
    code == 0x2028 ||
    code == 0x2029 ||
    code == 0x202F ||
    code == 0x205F ||
    code == 0x3000

private fun isIgnorablePlaceholder(code: Int): Boolean = code == 0xFFFC || code == 0x200B

/**
 * Aligns authoritative UTF-16 [ranges] from [sourceBlock] onto [renderedBlock].
 * Every non-whitespace character must match 1-to-1 in exact order; fails closed (`null`) on mismatch.
 */
fun alignSearchHighlightRanges(
  sourceBlock: String,
  renderedBlock: CharSequence,
  ranges: List<TextHighlightRange>,
): List<TextHighlightRange>? {
  val sLen = sourceBlock.length
  val rLen = renderedBlock.length
  if (sLen == 0 || rLen == 0 || ranges.isEmpty()) return null

  for (r in ranges) {
    if (r.start < 0 || r.length <= 0 || r.start > sLen || r.length > sLen - r.start) {
      return null
    }
  }

  val charStart = IntArray(sLen)
  val charEnd = IntArray(sLen)
  var si = 0
  var ri = 0

  while (si < sLen) {
    while (ri < rLen && isIgnorablePlaceholder(renderedBlock[ri].code)) {
      ri += 1
    }

    val sc = sourceBlock[si].code
    if (isWhitespaceCode(sc)) {
      val sRunStart = si
      while (si < sLen && isWhitespaceCode(sourceBlock[si].code)) {
        si += 1
      }
      val rRunStart = ri
      var rRunEnd = ri
      while (ri < rLen) {
        val rc = renderedBlock[ri].code
        if (isWhitespaceCode(rc)) {
          rRunEnd = ri + 1
          ri += 1
        } else if (isIgnorablePlaceholder(rc)) {
          ri += 1
        } else {
          break
        }
      }
      val isEdge = sRunStart == 0 || si == sLen
      if (!isEdge && rRunEnd == rRunStart) {
        return null
      }
      for (k in sRunStart until si) {
        charStart[k] = rRunStart
        charEnd[k] = rRunEnd
      }
      continue
    }

    if (ri >= rLen || sc != renderedBlock[ri].code) {
      return null
    }
    charStart[si] = ri
    charEnd[si] = ri + 1
    si += 1
    ri += 1
  }

  while (ri < rLen) {
    val rc = renderedBlock[ri].code
    if (!isWhitespaceCode(rc) && !isIgnorablePlaceholder(rc)) {
      return null
    }
    ri += 1
  }

  val mapped = ArrayList<TextHighlightRange>(ranges.size)
  for (r in ranges) {
    val start = charStart[r.start]
    val end = charEnd[r.start + r.length - 1]
    if (end <= start) return null
    mapped.add(TextHighlightRange(start, end - start))
  }
  return mapped
}

fun clearSearchHighlightsOnTextView(textView: TextView?) {
  val text = textView?.text as? Spannable ?: return
  val existing = text.getSpans(0, text.length, SearchHighlightSpan::class.java)
  if (existing.isEmpty()) return
  for (span in existing) {
    text.removeSpan(span)
  }
  textView.invalidate()
}

private fun applySpansToTextView(
  textView: TextView,
  ranges: List<TextHighlightRange>,
  backgroundColor: Int,
  foregroundColor: Int?,
) {
  clearSearchHighlightsOnTextView(textView)
  if (ranges.isEmpty()) return
  val current = textView.text ?: return
  if (current.isEmpty()) return

  val needsReplace = current !is Spannable
  val spannable = if (current is Spannable) current else SpannableString(current)

  val maxLen = spannable.length
  var appliedAny = false
  for (r in ranges) {
    val start = r.start.coerceIn(0, maxLen)
    val end = (r.start + r.length).coerceIn(start, maxLen)
    if (end <= start) continue
    spannable.setSpan(
      SearchHighlightSpan(backgroundColor, foregroundColor),
      start,
      end,
      Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
    )
    appliedAny = true
  }
  if (!appliedAny) return

  if (needsReplace || (textView.layout is BoringLayout && !textView.hasSelection())) {
    textView.setText(spannable, TextView.BufferType.SPANNABLE)
  } else {
    textView.invalidate()
  }
}

private fun clearSearchHighlightTree(segmentViews: List<View>) {
  for (view in segmentViews) {
    when (view) {
      is EnrichedMarkdownInternalText -> clearSearchHighlightsOnTextView(view)
      is CodeBlockContainerView -> view.clearSearchHighlight()
      is TableContainerView -> view.clearSearchHighlight()
      is ContainerNodeView -> clearSearchHighlightTree(view.currentSegmentViews())
    }
  }
}

private class RenderedBlockTarget(
  val textView: TextView,
  val baseOffset: Int,
  val renderedText: CharSequence,
)

private fun collectRenderedBlocks(
  segmentViews: List<View>,
  out: MutableList<RenderedBlockTarget>,
) {
  for (view in segmentViews) {
    when (view) {
      is EnrichedMarkdownInternalText -> {
        val text = view.text ?: continue
        if (text.isEmpty()) continue
        val blockRanges = view.textBlockRanges
        if (blockRanges.isNotEmpty()) {
          for (range in blockRanges) {
            val start = range.first.coerceIn(0, text.length)
            val end = (range.last + 1).coerceIn(start, text.length)
            if (end <= start) continue
            out.add(RenderedBlockTarget(view, start, text.subSequence(start, end)))
          }
        } else {
          out.add(RenderedBlockTarget(view, 0, text))
        }
      }

      is CodeBlockContainerView -> {
        val tv = view.codeTextView
        val text = tv.text ?: continue
        if (text.isNotEmpty()) {
          out.add(RenderedBlockTarget(tv, 0, text))
        }
      }

      is TableContainerView -> {
        for (cellTv in view.currentCellTextViews()) {
          val text = cellTv.text ?: continue
          if (text.isNotEmpty()) {
            out.add(RenderedBlockTarget(cellTv, 0, text))
          }
        }
      }

      is ContainerNodeView -> {
        collectRenderedBlocks(view.currentSegmentViews(), out)
      }
    }
  }
}

fun applySearchHighlightToSegmentViews(
  segmentViews: List<View>,
  config: SearchHighlightConfig?,
  styleConfig: StyleConfig?,
) {
  clearSearchHighlightTree(segmentViews)
  if (config == null || config.ranges.isEmpty()) return

  val bgColor = config.backgroundColor ?: styleConfig?.highlightStyle?.backgroundColor ?: return
  val fgColor = config.foregroundColor

  if (config.blockText.isEmpty()) {
    val firstText = segmentViews.filterIsInstance<EnrichedMarkdownInternalText>().firstOrNull() ?: return
    applySpansToTextView(firstText, config.ranges, bgColor, fgColor)
    return
  }

  val targets = ArrayList<RenderedBlockTarget>()
  collectRenderedBlocks(segmentViews, targets)
  if (targets.isEmpty()) return

  val matched = ArrayList<Pair<RenderedBlockTarget, List<TextHighlightRange>>>()
  for (target in targets) {
    val aligned = alignSearchHighlightRanges(config.blockText, target.renderedText, config.ranges)
    if (!aligned.isNullOrEmpty()) {
      matched.add(target to aligned)
    }
  }

  if (matched.isEmpty()) return
  if (config.expectedMatchCount > 0 && matched.size != config.expectedMatchCount) {
    return
  }
  if (config.occurrenceIndex !in matched.indices) return

  val (target, localRanges) = matched[config.occurrenceIndex]
  val shifted =
    if (target.baseOffset == 0) {
      localRanges
    } else {
      localRanges.map { TextHighlightRange(target.baseOffset + it.start, it.length) }
    }
  applySpansToTextView(target.textView, shifted, bgColor, fgColor)
}

fun applySearchHighlightToSingleTextView(
  textView: TextView,
  blockRanges: List<IntRange>,
  config: SearchHighlightConfig?,
  styleConfig: StyleConfig?,
) {
  clearSearchHighlightsOnTextView(textView)
  if (config == null || config.ranges.isEmpty()) return

  val bgColor = config.backgroundColor ?: styleConfig?.highlightStyle?.backgroundColor ?: return
  val fgColor = config.foregroundColor
  val text = textView.text ?: return
  if (text.isEmpty()) return

  if (config.blockText.isEmpty()) {
    applySpansToTextView(textView, config.ranges, bgColor, fgColor)
    return
  }

  val effectiveBlocks = if (blockRanges.isNotEmpty()) blockRanges else listOf(0 until text.length)
  val matched = ArrayList<List<TextHighlightRange>>()
  for (range in effectiveBlocks) {
    val start = range.first.coerceIn(0, text.length)
    val end = (range.last + 1).coerceIn(start, text.length)
    if (end <= start) continue
    val aligned = alignSearchHighlightRanges(config.blockText, text.subSequence(start, end), config.ranges)
    if (!aligned.isNullOrEmpty()) {
      matched.add(aligned.map { TextHighlightRange(start + it.start, it.length) })
    }
  }

  if (matched.isEmpty()) return
  if (config.expectedMatchCount > 0 && matched.size != config.expectedMatchCount) {
    return
  }
  if (config.occurrenceIndex !in matched.indices) return

  applySpansToTextView(textView, matched[config.occurrenceIndex], bgColor, fgColor)
}
