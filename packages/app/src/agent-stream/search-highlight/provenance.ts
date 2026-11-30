import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false });
const SNIPPET_RADIUS = 140;

export interface HighlightRange {
  start: number;
  length: number;
}

export interface ResolvedSearchHighlight {
  /** Authoritative index of the matched block in the message's searchable blocks. */
  blockIndex: number;
  /** Full plain text of the matched searchable block. */
  blockText: string;
  /** 0-based occurrence of this block among blocks in the message that align identically with `blockText`. */
  occurrenceIndex: number;
  /** Total number of blocks in the message that align identically with `blockText`. */
  expectedMatchCount: number;
  /** Authoritative UTF-16 ranges inside `blockText`. */
  ranges: readonly HighlightRange[];
}

export interface RenderedBlockMatch {
  renderedBlockIndex: number;
  ranges: HighlightRange[];
}

/**
 * Extracts searchable blocks with the exact same rule as the host
 * (`packages/server/src/server/agent/chat-search/index.ts#searchableBlocks`).
 */
export function extractSearchableBlocks(text: string, role: "user" | "assistant"): string[] {
  const normalized = text.replace(/\r/g, "");
  if (role === "user") {
    return [normalized];
  }
  return markdown
    .parse(normalized, {})
    .map((token) => {
      if (token.type === "inline") {
        return (token.children ?? [])
          .map((child) => {
            if (child.type === "text" || child.type === "code_inline") return child.content;
            if (child.type === "softbreak" || child.type === "hardbreak") return "\n";
            return "";
          })
          .join("");
      }
      if (token.type === "fence" || token.type === "code_block") return token.content;
      return "";
    })
    .filter(Boolean);
}

/** Mirrors `buildSnippet` in `packages/server/src/server/agent/message-search/index.ts`. */
export function buildSearchSnippet(block: string, ranges: readonly HighlightRange[]): string {
  const first = ranges[0]?.start ?? 0;
  const start = Math.max(0, first - SNIPPET_RADIUS);
  const end = Math.min(block.length, first + SNIPPET_RADIUS);
  const text = block.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${text}${end < block.length ? "…" : ""}`;
}

function isWhitespaceCode(code: number): boolean {
  // ASCII space/tab/LF/VT/FF/CR, NBSP, and common Unicode spaces.
  return (
    code === 0x20 ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0b ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0xa0 ||
    code === 0xfeff ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

function isIgnorableRenderedPlaceholder(code: number): boolean {
  // Native inline images / pills use U+FFFC (Object Replacement Character); zero-width space U+200B.
  return code === 0xfffc || code === 0x200b;
}

function areRangesWithinLength(ranges: readonly HighlightRange[], length: number): boolean {
  if (ranges.length === 0) return false;
  return ranges.every(
    (range) =>
      Number.isInteger(range.start) &&
      Number.isInteger(range.length) &&
      range.start >= 0 &&
      range.length > 0 &&
      range.start + range.length <= length,
  );
}

function skipPlaceholders(text: string, index: number): number {
  let cursor = index;
  while (cursor < text.length && isIgnorableRenderedPlaceholder(text.charCodeAt(cursor))) {
    cursor += 1;
  }
  return cursor;
}

function consumeRenderedWhitespace(text: string, index: number): { next: number; runEnd: number } {
  let cursor = index;
  let runEnd = index;
  while (cursor < text.length) {
    const code = text.charCodeAt(cursor);
    if (isWhitespaceCode(code)) {
      runEnd = cursor + 1;
      cursor += 1;
    } else if (isIgnorableRenderedPlaceholder(code)) {
      cursor += 1;
    } else {
      break;
    }
  }
  return { next: cursor, runEnd };
}

function hasOnlyTrailingIgnorable(text: string, index: number): boolean {
  for (let cursor = index; cursor < text.length; cursor += 1) {
    const code = text.charCodeAt(cursor);
    if (!isWhitespaceCode(code) && !isIgnorableRenderedPlaceholder(code)) {
      return false;
    }
  }
  return true;
}

/**
 * Aligns authoritative UTF-16 `ranges` from `sourceBlock` onto `renderedBlock`.
 *
 * Every non-whitespace character must match 1-to-1 in exact order. Contiguous whitespace runs
 * align across formatting differences (e.g. `<br>` vs `\n`, collapsed spaces, stripped trailing
 * newlines on code fences), and native attachment placeholders (`\uFFFC`) in `renderedBlock` are
 * skipped without shifting surrounding text offsets. Fails closed (`null`) on any mismatch.
 */
export function alignBlockRanges(
  sourceBlock: string,
  renderedBlock: string,
  ranges: readonly HighlightRange[],
): HighlightRange[] | null {
  if (!sourceBlock || !renderedBlock || !areRangesWithinLength(ranges, sourceBlock.length)) {
    return null;
  }

  const sLen = sourceBlock.length;
  const rLen = renderedBlock.length;
  const charStart = new Int32Array(sLen);
  const charEnd = new Int32Array(sLen);
  let si = 0;
  let ri = 0;

  while (si < sLen) {
    ri = skipPlaceholders(renderedBlock, ri);

    if (isWhitespaceCode(sourceBlock.charCodeAt(si))) {
      const sRunStart = si;
      while (si < sLen && isWhitespaceCode(sourceBlock.charCodeAt(si))) {
        si += 1;
      }
      const rRunStart = ri;
      const consumed = consumeRenderedWhitespace(renderedBlock, ri);
      ri = consumed.next;
      const isEdge = sRunStart === 0 || si === sLen;
      if (!isEdge && consumed.runEnd === rRunStart) {
        return null;
      }
      for (let k = sRunStart; k < si; k += 1) {
        charStart[k] = rRunStart;
        charEnd[k] = consumed.runEnd;
      }
      continue;
    }

    if (ri >= rLen || sourceBlock.charCodeAt(si) !== renderedBlock.charCodeAt(ri)) {
      return null;
    }
    charStart[si] = ri;
    charEnd[si] = ri + 1;
    si += 1;
    ri += 1;
  }

  if (!hasOnlyTrailingIgnorable(renderedBlock, ri)) {
    return null;
  }

  const mapped: HighlightRange[] = [];
  for (const range of ranges) {
    const start = charStart[range.start]!;
    const end = charEnd[range.start + range.length - 1]!;
    if (end <= start) return null;
    mapped.push({ start, length: end - start });
  }
  return mapped;
}

function isValidBlockMatch(
  block: string | undefined,
  ranges: readonly HighlightRange[],
  snippet: string,
): block is string {
  if (!block || ranges.length === 0) return false;
  for (const range of ranges) {
    if (
      !Number.isInteger(range.start) ||
      !Number.isInteger(range.length) ||
      range.start < 0 ||
      range.length <= 0 ||
      range.start + range.length > block.length
    ) {
      return false;
    }
  }
  return buildSearchSnippet(block, ranges) === snippet;
}

/**
 * Resolves authoritative block provenance for one message from a search jump.
 *
 * Fails closed (`null`) when `blockIndex` is missing (old daemon), when ranges are out of bounds,
 * or when snippet verification fails or is ambiguous.
 */
export function resolveMessageSearchHighlight(input: {
  text: string;
  role: "user" | "assistant";
  blockIndex: number | undefined;
  snippet: string | undefined;
  ranges: readonly HighlightRange[] | undefined;
}): ResolvedSearchHighlight | null {
  const { text, role, blockIndex, snippet, ranges } = input;
  if (blockIndex === undefined || !Number.isInteger(blockIndex) || blockIndex < 0) return null;
  if (!snippet || !ranges || ranges.length === 0) return null;

  const blocks = extractSearchableBlocks(text, role);
  let resolvedIndex = -1;

  if (isValidBlockMatch(blocks[blockIndex], ranges, snippet)) {
    resolvedIndex = blockIndex;
  } else {
    // When a tool call splits an assistant turn between the server's raw search view and the
    // projected timeline item, `blocks` is a shorter slice. Accept only a unique verified match.
    const matchingIndices: number[] = [];
    for (let i = 0; i < blocks.length; i += 1) {
      if (isValidBlockMatch(blocks[i], ranges, snippet)) {
        matchingIndices.push(i);
      }
    }
    if (matchingIndices.length === 1) {
      resolvedIndex = matchingIndices[0]!;
    }
  }

  if (resolvedIndex < 0) return null;
  const blockText = blocks[resolvedIndex]!;

  let occurrenceIndex = 0;
  let expectedMatchCount = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    if (alignBlockRanges(blockText, blocks[i]!, ranges) !== null) {
      if (i < resolvedIndex) occurrenceIndex += 1;
      expectedMatchCount += 1;
    }
  }

  if (expectedMatchCount === 0) return null;
  return {
    blockIndex: resolvedIndex,
    blockText,
    occurrenceIndex,
    expectedMatchCount,
    ranges,
  };
}

/**
 * Selects the exact rendered block matching `resolved`, failing closed (`null`) when the
 * correspondence between source blocks and rendered blocks is ambiguous.
 */
export function selectRenderedBlockMatch(
  renderedBlocks: readonly string[],
  resolved: ResolvedSearchHighlight,
): RenderedBlockMatch | null {
  const matches: RenderedBlockMatch[] = [];
  for (let i = 0; i < renderedBlocks.length; i += 1) {
    const mapped = alignBlockRanges(resolved.blockText, renderedBlocks[i]!, resolved.ranges);
    if (mapped) {
      matches.push({ renderedBlockIndex: i, ranges: mapped });
    }
  }

  if (matches.length === 0) return null;

  if (matches.length === resolved.expectedMatchCount && resolved.occurrenceIndex < matches.length) {
    return matches[resolved.occurrenceIndex]!;
  }

  // Direct block-index fallback when another non-matching block was split/dropped elsewhere,
  // provided the target index itself aligns and has the exact expected number of prior duplicates.
  const direct = matches.find((entry) => entry.renderedBlockIndex === resolved.blockIndex);
  if (direct) {
    const priorMatches = matches.filter(
      (entry) => entry.renderedBlockIndex < resolved.blockIndex,
    ).length;
    if (priorMatches === resolved.occurrenceIndex) {
      return direct;
    }
  }

  return null;
}

/**
 * Resolves which markdown segment (from `splitMermaidFences`) owns a resolved search highlight on
 * native, adjusting `occurrenceIndex` and `expectedMatchCount` to be segment-local.
 * Returns `null` (fail closed) if the target block is absent or ambiguous across segments.
 */
export function resolveNativeSegmentHighlight(
  segmentSources: readonly string[],
  resolved: ResolvedSearchHighlight,
): {
  segmentIndex: number;
  blockText: string;
  occurrenceIndex: number;
  expectedMatchCount: number;
  ranges: readonly HighlightRange[];
} | null {
  if (segmentSources.length === 0) return null;
  if (segmentSources.length === 1) {
    return {
      segmentIndex: 0,
      blockText: resolved.blockText,
      occurrenceIndex: resolved.occurrenceIndex,
      expectedMatchCount: resolved.expectedMatchCount,
      ranges: resolved.ranges,
    };
  }

  let totalMatches = 0;
  let targetSegmentIndex = -1;
  let localOccurrenceIndex = 0;
  let localExpectedMatchCount = 0;

  for (let s = 0; s < segmentSources.length; s += 1) {
    const blocks = extractSearchableBlocks(segmentSources[s]!, "assistant");
    let segmentMatches = 0;
    for (const block of blocks) {
      if (alignBlockRanges(resolved.blockText, block, resolved.ranges) !== null) {
        if (totalMatches === resolved.occurrenceIndex) {
          targetSegmentIndex = s;
          localOccurrenceIndex = segmentMatches;
        }
        segmentMatches += 1;
        totalMatches += 1;
      }
    }
    if (targetSegmentIndex === s) {
      localExpectedMatchCount = segmentMatches;
    }
  }

  if (targetSegmentIndex < 0 || totalMatches !== resolved.expectedMatchCount) {
    return null;
  }

  return {
    segmentIndex: targetSegmentIndex,
    blockText: resolved.blockText,
    occurrenceIndex: localOccurrenceIndex,
    expectedMatchCount: localExpectedMatchCount,
    ranges: resolved.ranges,
  };
}

export interface HighlightTextSlice {
  key: string;
  text: string;
  highlighted: boolean;
}

/**
 * Splits plain text into non-overlapping highlighted and unhighlighted slices for native `<Text>`
 * rendering (e.g. `UserMessage`), merging overlapping/adjacent ranges and preserving every char.
 */
export function splitTextByHighlightRanges(
  text: string,
  ranges: readonly HighlightRange[],
): HighlightTextSlice[] {
  if (!text || ranges.length === 0) {
    return text ? [{ key: "0:plain", text, highlighted: false }] : [];
  }
  const normalized = ranges
    .map((range) => ({
      start: Math.max(0, Math.min(text.length, range.start)),
      end: Math.max(0, Math.min(text.length, range.start + range.length)),
    }))
    .filter((range) => range.end > range.start)
    .sort((left, right) => left.start - right.start || left.end - right.end);

  if (normalized.length === 0) {
    return [{ key: "0:plain", text, highlighted: false }];
  }

  const merged: { start: number; end: number }[] = [];
  for (const range of normalized) {
    const prev = merged.at(-1);
    if (prev && range.start <= prev.end) {
      prev.end = Math.max(prev.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }

  const slices: HighlightTextSlice[] = [];
  let cursor = 0;
  for (const range of merged) {
    if (range.start > cursor) {
      slices.push({
        key: `${cursor}:plain`,
        text: text.slice(cursor, range.start),
        highlighted: false,
      });
    }
    slices.push({
      key: `${range.start}:mark`,
      text: text.slice(range.start, range.end),
      highlighted: true,
    });
    cursor = range.end;
  }
  if (cursor < text.length) {
    slices.push({
      key: `${cursor}:plain`,
      text: text.slice(cursor),
      highlighted: false,
    });
  }
  return slices;
}
