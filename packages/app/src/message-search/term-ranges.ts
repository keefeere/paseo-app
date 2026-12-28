import type { MatchRange } from "@getpaseo/protocol/search/text-match";

/**
 * Where the host's matched spellings occur in a snippet, in order and without overlaps. The
 * terms are the spellings the host found, so they are matched as written.
 */
export function termRanges(text: string, terms: readonly string[]): MatchRange[] {
  const spans: MatchRange[] = [];
  for (const term of terms) {
    if (!term) continue;
    for (let start = text.indexOf(term); start !== -1; start = text.indexOf(term, start + 1)) {
      spans.push({ start, length: term.length });
    }
  }
  spans.sort((left, right) => left.start - right.start || right.length - left.length);
  const merged: MatchRange[] = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start <= last.start + last.length) {
      const end = Math.max(last.start + last.length, span.start + span.length);
      last.length = end - last.start;
    } else {
      merged.push({ ...span });
    }
  }
  return merged;
}
