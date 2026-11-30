import {
  SEARCH_HIGHLIGHT_DURATION_MS,
  SearchHighlightProvider,
  useActiveSearchHighlight,
  useClearSearchHighlight,
  useMessageSearchHighlight,
  useSearchHighlightSelectedMessageId,
} from "./context";
import type { SearchHighlightHookInput } from "./types";

export {
  SEARCH_HIGHLIGHT_DURATION_MS,
  SearchHighlightProvider,
  useActiveSearchHighlight,
  useClearSearchHighlight,
  useMessageSearchHighlight,
  useSearchHighlightSelectedMessageId,
};

/** Web-only CSS.highlights hook; native views consume `useMessageSearchHighlight` directly. */
export function useSearchHighlight(_input: SearchHighlightHookInput): void {}
