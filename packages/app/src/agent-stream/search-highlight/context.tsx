import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  useChatMessageJumpStore,
  type ChatMessageJumpRange,
} from "@/stores/chat-message-jump-store";
import { getStreamItemMessageId } from "@/types/stream";
import { selectChatMessageJump } from "../chat-outline/model";
import { resolveMessageSearchHighlight } from "./provenance";
import type { ActiveMessageSearchHighlight, SearchHighlightProviderProps } from "./types";

/**
 * Default visible duration after the jumped message is mounted and active.
 * Clears early on a new jump, switching chats, or explicit dismissal.
 */
export const SEARCH_HIGHLIGHT_DURATION_MS = 4000;
/** Safety expiry if a jumped message never finishes loading into the timeline. */
const PENDING_JUMP_TIMEOUT_MS = 15000;

interface LatchedSearchJump {
  requestId: number;
  epoch: string;
  seq: number;
  blockIndex: number;
  snippet: string;
  ranges: readonly ChatMessageJumpRange[];
}

interface SearchHighlightStore {
  getSnapshot(): ActiveMessageSearchHighlight | null;
  subscribe(listener: () => void): () => void;
  clear(): void;
}

const SearchHighlightStoreContext = createContext<SearchHighlightStore | null>(null);

const NOOP_UNSUBSCRIBE = () => {};

/** Subscribes to the currently highlighted message across web and native. */
export function useActiveSearchHighlight(): ActiveMessageSearchHighlight | null {
  const store = useContext(SearchHighlightStoreContext);
  return useSyncExternalStore(
    useCallback((listener) => (store ? store.subscribe(listener) : NOOP_UNSUBSCRIBE), [store]),
    () => store?.getSnapshot() ?? null,
    () => null,
  );
}

/** The message a search jump landed on, for surfaces that must keep it addressable. */
export function useSearchHighlightSelectedMessageId(): string | null {
  const store = useContext(SearchHighlightStoreContext);
  return useSyncExternalStore(
    useCallback((listener) => (store ? store.subscribe(listener) : NOOP_UNSUBSCRIBE), [store]),
    () => store?.getSnapshot()?.messageId ?? null,
    () => null,
  );
}

/**
 * Returns the active highlight only for the targeted `messageId`.
 * Non-targeted messages stay subscribed to `null` and never re-render when another message
 * starts or clears its highlight.
 */
export function useMessageSearchHighlight(
  messageId: string | undefined,
): ActiveMessageSearchHighlight | null {
  const store = useContext(SearchHighlightStoreContext);
  return useSyncExternalStore(
    useCallback((listener) => (store ? store.subscribe(listener) : NOOP_UNSUBSCRIBE), [store]),
    () => {
      if (!messageId || !store) return null;
      const current = store.getSnapshot();
      return current?.messageId === messageId ? current : null;
    },
    () => null,
  );
}

/** Clears any active search highlight in the current chat. */
export function useClearSearchHighlight(): () => void {
  const store = useContext(SearchHighlightStoreContext);
  return useCallback(() => store?.clear(), [store]);
}

export function SearchHighlightProvider({
  serverId,
  agentId,
  items,
  isActive,
  durationMs = SEARCH_HIGHLIGHT_DURATION_MS,
  children,
}: SearchHighlightProviderProps) {
  const jump = useChatMessageJumpStore((state) => state.jump);
  const [latched, setLatched] = useState<LatchedSearchJump | null>(null);
  const lastSeenRequestIdRef = useRef<number | null>(null);

  // Clear latched highlight when switching chats or leaving the panel.
  useEffect(() => {
    if (!isActive) {
      setLatched(null);
    }
  }, [isActive]);

  useEffect(() => {
    setLatched(null);
    lastSeenRequestIdRef.current = null;
  }, [serverId, agentId]);

  // Latch a search jump targeting this active chat so it survives `clearJump` once scroll settles.
  useEffect(() => {
    const request = selectChatMessageJump(jump, { serverId, agentId, isActive });
    if (!request || request.requestId === lastSeenRequestIdRef.current) return;
    lastSeenRequestIdRef.current = request.requestId;
    if (
      request.blockIndex !== undefined &&
      request.snippet !== undefined &&
      request.ranges &&
      request.ranges.length > 0
    ) {
      setLatched({
        requestId: request.requestId,
        epoch: request.epoch,
        seq: request.seq,
        blockIndex: request.blockIndex,
        snippet: request.snippet,
        ranges: request.ranges,
      });
    } else {
      // Non-search jump or old daemon without blockIndex: fail closed and clear prior highlight.
      setLatched(null);
    }
  }, [agentId, isActive, jump, serverId]);

  const active = useMemo<ActiveMessageSearchHighlight | null>(() => {
    if (!isActive || !latched) return null;
    const item = items.find(
      (candidate) =>
        (candidate.kind === "user_message" || candidate.kind === "assistant_message") &&
        candidate.timelineCursor?.epoch === latched.epoch &&
        candidate.timelineCursor?.seq === latched.seq,
    );
    if (!item || (item.kind !== "user_message" && item.kind !== "assistant_message")) {
      return null;
    }
    const resolved = resolveMessageSearchHighlight({
      text: item.text,
      role: item.kind === "user_message" ? "user" : "assistant",
      blockIndex: latched.blockIndex,
      snippet: latched.snippet,
      ranges: latched.ranges,
    });
    if (!resolved) return null;
    return {
      requestId: latched.requestId,
      messageId: getStreamItemMessageId(item),
      resolved,
    };
  }, [isActive, items, latched]);

  // Start the visible auto-clear timer only after the target message is loaded and resolved.
  const activeRequestId = active?.requestId ?? null;
  useEffect(() => {
    if (activeRequestId === null) return;
    const timer = setTimeout(() => {
      setLatched((current) => (current?.requestId === activeRequestId ? null : current));
    }, durationMs);
    return () => clearTimeout(timer);
  }, [activeRequestId, durationMs]);

  // Safety timeout if a jumped message never appears in `items` (e.g. fetch failed).
  const pendingRequestId = latched && activeRequestId === null ? latched.requestId : null;
  useEffect(() => {
    if (pendingRequestId === null) return;
    const timer = setTimeout(() => {
      setLatched((current) => (current?.requestId === pendingRequestId ? null : current));
    }, PENDING_JUMP_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingRequestId]);

  const snapshotRef = useRef<ActiveMessageSearchHighlight | null>(active);
  const listenersRef = useRef<Set<() => void>>(new Set());

  // Publish synchronously before paint / effects read the latest snapshot, then notify subscribers.
  const prevActiveRef = useRef<ActiveMessageSearchHighlight | null>(active);
  snapshotRef.current = active;
  useEffect(() => {
    if (prevActiveRef.current === active) return;
    prevActiveRef.current = active;
    for (const listener of listenersRef.current) {
      listener();
    }
  }, [active]);

  const store = useMemo<SearchHighlightStore>(
    () => ({
      getSnapshot: () => snapshotRef.current,
      subscribe: (listener) => {
        listenersRef.current.add(listener);
        return () => {
          listenersRef.current.delete(listener);
        };
      },
      clear: () => setLatched(null),
    }),
    [],
  );

  return (
    <SearchHighlightStoreContext.Provider value={store}>
      {children}
    </SearchHighlightStoreContext.Provider>
  );
}
