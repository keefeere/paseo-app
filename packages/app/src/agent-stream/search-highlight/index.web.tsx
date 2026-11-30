import { useEffect } from "react";
import {
  SEARCH_HIGHLIGHT_DURATION_MS,
  SearchHighlightProvider,
  useActiveSearchHighlight,
  useClearSearchHighlight,
  useMessageSearchHighlight,
  useSearchHighlightSelectedMessageId,
} from "./context";
import { findMessageHighlightRanges } from "./ranges.web";
import type { SearchHighlightHookInput } from "./types";

export {
  SEARCH_HIGHLIGHT_DURATION_MS,
  SearchHighlightProvider,
  useActiveSearchHighlight,
  useClearSearchHighlight,
  useMessageSearchHighlight,
  useSearchHighlightSelectedMessageId,
};

/**
 * Marks the server-matched ranges in the message a search jump landed on using `CSS.highlights`.
 *
 * No source text is mutated (copy, selection, and links are untouched). The highlight stays
 * synced while the target row mounts/renders and clears automatically when the provider expires
 * or resets the active highlight.
 */
export function useSearchHighlight({ rootRef, highlightName }: SearchHighlightHookInput): void {
  const active = useActiveSearchHighlight();

  useEffect(() => {
    if (!active || typeof CSS === "undefined" || !("highlights" in CSS)) {
      if (typeof CSS !== "undefined" && "highlights" in CSS) {
        CSS.highlights.delete(highlightName);
      }
      return;
    }
    let raf = 0;
    const apply = () => {
      const root = rootRef.current;
      if (root) {
        const ranges = findMessageHighlightRanges(root, active.messageId, active.resolved);
        if (ranges.length) {
          CSS.highlights.set(highlightName, new Highlight(...ranges));
        } else {
          CSS.highlights.delete(highlightName);
        }
      }
      raf = requestAnimationFrame(apply);
    };
    raf = requestAnimationFrame(apply);
    return () => {
      cancelAnimationFrame(raf);
      CSS.highlights.delete(highlightName);
    };
  }, [active, highlightName, rootRef]);
}
