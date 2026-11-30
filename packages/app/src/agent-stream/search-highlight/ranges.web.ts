import { findMessageRows } from "../chat-find/ranges.web";
import { selectRenderedBlockMatch, type ResolvedSearchHighlight } from "./provenance";

const BLOCKS = ["p", "pre", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6"]
  .flatMap((tag) => [tag, `[data-paseo-markdown-tag="${tag}"]`])
  .join(",");
const IGNORED =
  '[data-paseo-markdown-ignore="true"], [aria-hidden="true"], button, [role="button"], svg, script, style';

type DomBlockSegment =
  | { kind: "text"; node: Text; start: number; end: number }
  | { kind: "break"; start: number; end: number };

interface DomTextBlock {
  text: string;
  segments: DomBlockSegment[];
}

function collectRenderedDomBlocks(row: HTMLElement): DomTextBlock[] {
  const blocksOut: DomTextBlock[] = [];
  const pluginRow = row.dataset.pluginRow === "true";
  const blockSelector = pluginRow ? `${BLOCKS},div` : BLOCKS;
  const contents = pluginRow
    ? [row]
    : row.querySelectorAll<HTMLElement>('[data-message-text="true"]');

  for (const content of contents) {
    let current: { block: Element; segments: DomBlockSegment[]; text: string } | undefined;
    const ensureGroup = (block: Element) => {
      if (current?.block !== block) {
        current = { block, segments: [], text: "" };
        blocksOut.push(current);
      }
      return current;
    };

    const walker = document.createTreeWalker(
      content,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (node instanceof Element) {
        if (node.tagName === "BR" && !node.closest(IGNORED)) {
          const group = ensureGroup(node.closest(blockSelector) ?? content);
          const start = group.text.length;
          group.text += "\n";
          group.segments.push({ kind: "break", start, end: group.text.length });
        } else if (node.matches(blockSelector)) {
          // Even an empty nested block separates the text before and after it.
          current = undefined;
        }
        continue;
      }
      if (!(node instanceof Text) || node.parentElement?.closest(IGNORED)) continue;
      if (
        pluginRow &&
        !node.parentElement?.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      ) {
        continue;
      }
      const block = node.parentElement?.closest(blockSelector) ?? content;
      const group = ensureGroup(block);
      const start = group.text.length;
      group.text += node.data;
      group.segments.push({ kind: "text", node, start, end: group.text.length });
    }
  }

  return blocksOut;
}

/**
 * Maps authoritative server provenance (`resolved`) onto DOM `Range` objects inside the rendered
 * message row(s). Fails closed (`[]`) when the target block cannot be uniquely identified or
 * aligned in the rendered DOM.
 */
export function findMessageHighlightRanges(
  root: HTMLElement | null,
  messageId: string,
  resolved: ResolvedSearchHighlight | null,
): Range[] {
  if (!root || !resolved) return [];

  const domBlocks: DomTextBlock[] = [];
  for (const row of findMessageRows(root, messageId)) {
    domBlocks.push(...collectRenderedDomBlocks(row));
  }
  if (domBlocks.length === 0) return [];

  const matched = selectRenderedBlockMatch(
    domBlocks.map((block) => block.text),
    resolved,
  );
  if (!matched) return [];

  const targetBlock = domBlocks[matched.renderedBlockIndex];
  if (!targetBlock) return [];

  const ranges: Range[] = [];
  for (const mapped of matched.ranges) {
    const rangeStart = mapped.start;
    const rangeEnd = mapped.start + mapped.length;

    let startSeg: Extract<DomBlockSegment, { kind: "text" }> | null = null;
    let endSeg: Extract<DomBlockSegment, { kind: "text" }> | null = null;
    for (const seg of targetBlock.segments) {
      if (seg.kind !== "text") continue;
      if (seg.end <= rangeStart || seg.start >= rangeEnd) continue;
      if (!startSeg) startSeg = seg;
      endSeg = seg;
    }
    if (!startSeg || !endSeg) continue;

    const startOffset = Math.max(0, rangeStart - startSeg.start);
    const endOffset = Math.min(endSeg.node.data.length, rangeEnd - endSeg.start);
    if (startSeg === endSeg && endOffset <= startOffset) continue;

    const range = document.createRange();
    range.setStart(startSeg.node, startOffset);
    range.setEnd(endSeg.node, endOffset);
    ranges.push(range);
  }
  return ranges;
}
