import type { ReactNode, RefObject } from "react";
import type { StreamItem } from "@/types/stream";
import type { ResolvedSearchHighlight } from "./provenance";

export interface SearchHighlightProviderProps {
  serverId: string;
  agentId: string;
  items: readonly StreamItem[];
  isActive: boolean;
  /** Override auto-clear duration (ms); defaults to `SEARCH_HIGHLIGHT_DURATION_MS` (4000ms). */
  durationMs?: number;
  children: ReactNode;
}

export interface SearchHighlightHookInput {
  rootRef: RefObject<HTMLElement | null>;
  highlightName: string;
}

export interface ActiveMessageSearchHighlight {
  requestId: number;
  messageId: string;
  resolved: ResolvedSearchHighlight;
}
