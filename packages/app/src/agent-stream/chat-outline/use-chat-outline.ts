import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { AgentTimelinePromptIndexPayload } from "@getpaseo/client/internal/daemon-client";
import { isWeb } from "@/constants/platform";
import { useStableEvent } from "@/hooks/use-stable-event";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelinePromptJump } from "@/timeline/timeline-sync-plan";
import { useChatMessageJumpStore } from "@/stores/chat-message-jump-store";
import type { StreamItem } from "@/types/stream";
import type { StreamViewportHandle } from "../strategy";
import {
  createActivePromptPublisher,
  deliverChatMessageJump,
  resolveActivePromptSeq,
  selectChatMessageJump,
  shouldAcceptPromptIndexEpoch,
  type ActivePromptSource,
  type ChatOutlinePrompt,
} from "./model";

const NO_PROMPTS: ChatOutlinePrompt[] = [];
const NO_STREAM_ITEMS: StreamItem[] = [];

interface PendingPromptJump {
  requestId: number;
  externalRequestId: number | undefined;
  seq: number;
  fetchSettled: boolean;
}

export interface UseChatOutlineInput {
  agentId: string;
  serverId: string;
  timelineEpoch: string | null;
  tail: StreamItem[];
  head: StreamItem[] | undefined;
  enabled: boolean;
  isActive?: boolean;
  viewportRef: RefObject<StreamViewportHandle | null>;
  onJumpError: () => void;
  // History and live-head messages represented in the viewport's current row data.
  visibleMessageIds?: Pick<ReadonlySet<string>, "has">;
  revealLoadedMessage?: (messageId: string) => boolean;
}

export interface ChatOutline {
  prompts: ChatOutlinePrompt[];
  activePrompt: ActivePromptSource;
  jumpToPrompt: (seq: number) => void;
  reportReadingPosition: (seq: number | null) => void;
}

function latestPromptSeqIn(items: StreamItem[], timelineEpoch: string | null): number {
  let latest = -1;
  for (const item of items) {
    if (item.kind === "user_message" && item.timelineCursor?.epoch === timelineEpoch) {
      latest = Math.max(latest, item.timelineCursor.seq);
    }
  }
  return latest;
}

function findLoadedItem(
  tail: StreamItem[],
  head: StreamItem[],
  predicate: (item: StreamItem) => boolean,
): StreamItem | undefined {
  return tail.find(predicate) ?? head.find(predicate);
}

export function useChatOutline({
  agentId,
  serverId,
  timelineEpoch,
  tail,
  head,
  enabled,
  isActive = true,
  viewportRef,
  onJumpError,
  visibleMessageIds,
  revealLoadedMessage,
}: UseChatOutlineInput): ChatOutline {
  const [index, setIndex] = useState<AgentTimelinePromptIndexPayload | null>(null);
  const [pendingJump, setPendingJump] = useState<PendingPromptJump | null>(null);
  const [activePrompt] = useState(createActivePromptPublisher);
  const readingSeqRef = useRef<number | null>(null);
  const nextJumpRequestIdRef = useRef(0);
  const startedExternalJumpRef = useRef<number | null>(null);
  const nextIndexRequestIdRef = useRef(0);
  const loadedHead = head ?? NO_STREAM_ITEMS;
  const prompts = enabled ? (index?.prompts ?? NO_PROMPTS) : NO_PROMPTS;

  // The viewed timeline already owns live delivery and reconnect catch-up. Its complete
  // loaded items (including rows outside the mounted window) invalidate the prompt index.
  // Only the head changes per streamed delta, so the tail's contribution is memoized.
  const tailPromptSeq = useMemo(
    () => (enabled ? latestPromptSeqIn(tail, timelineEpoch) : -1),
    [enabled, tail, timelineEpoch],
  );
  const latestPromptSeq = enabled
    ? Math.max(tailPromptSeq, latestPromptSeqIn(loadedHead, timelineEpoch))
    : -1;

  useEffect(() => setIndex(null), [agentId, enabled, serverId, timelineEpoch]);

  // Only a timeline the daemon has served can be indexed. A draft's optimistic stream has no
  // epoch, and its id names no agent the daemon knows.
  useEffect(() => {
    if (!isWeb || !enabled || timelineEpoch === null) {
      setIndex(null);
      return;
    }
    const client = getHostRuntimeStore().getClient(serverId);
    if (!client) return;
    let active = true;
    const refresh = () => {
      const requestId = ++nextIndexRequestIdRef.current;
      void client
        .listAgentTimelinePrompts(agentId)
        .then((payload) => {
          if (
            active &&
            requestId === nextIndexRequestIdRef.current &&
            shouldAcceptPromptIndexEpoch(timelineEpoch, payload.epoch)
          ) {
            setIndex(payload);
          }
          return undefined;
        })
        .catch(() => undefined);
    };
    refresh();
    return () => {
      active = false;
    };
  }, [agentId, enabled, serverId, timelineEpoch, latestPromptSeq]);

  // The transcript resolves display rows (including Markdown blocks and plugin cards) to
  // timeline positions. The outline uses the complete index, including unloaded prompts.
  const publishActivePrompt = useStableEvent(() => {
    activePrompt.publish(resolveActivePromptSeq(prompts, readingSeqRef.current));
  });

  const reportReadingPosition = useStableEvent((seq: number | null) => {
    readingSeqRef.current = seq;
    publishActivePrompt();
  });

  useEffect(() => {
    nextJumpRequestIdRef.current += 1;
    startedExternalJumpRef.current = null;
    setPendingJump(null);
    readingSeqRef.current = null;
    activePrompt.publish(null);
  }, [activePrompt, agentId, serverId, timelineEpoch]);

  // The transcript reports its reading position long before the index arrives, and a reader
  // who never scrolls would otherwise sit on an unmarked rail.
  useEffect(() => {
    publishActivePrompt();
  }, [prompts, publishActivePrompt]);

  useEffect(() => {
    if (!isActive || pendingJump?.requestId !== nextJumpRequestIdRef.current) return;
    const externalRequestId = pendingJump.externalRequestId;
    if (
      externalRequestId !== undefined &&
      useChatMessageJumpStore.getState().jump?.requestId !== externalRequestId
    ) {
      setPendingJump(null);
      return;
    }
    const settle = () => {
      if (externalRequestId !== undefined) {
        useChatMessageJumpStore.getState().clearJump(externalRequestId);
      }
      setPendingJump(null);
    };
    const target = findLoadedItem(
      tail,
      loadedHead,
      (item) => item.timelineCursor?.seq === pendingJump.seq,
    );
    if (target) {
      if (visibleMessageIds && !visibleMessageIds.has(target.id)) {
        revealLoadedMessage?.(target.id);
        return;
      }
      if (deliverChatMessageJump(viewportRef.current, target.id)) settle();
      return;
    }
    if (pendingJump.fetchSettled) settle();
  }, [
    isActive,
    loadedHead,
    tail,
    visibleMessageIds,
    pendingJump,
    revealLoadedMessage,
    viewportRef,
  ]);

  const jumpToSeq = useStableEvent(
    (seq: number, epochHint: string | null, externalRequestId?: number) => {
      const requestId = ++nextJumpRequestIdRef.current;
      const loaded = findLoadedItem(tail, loadedHead, (item) => item.timelineCursor?.seq === seq);
      if (loaded) {
        setPendingJump({ requestId, externalRequestId, seq, fetchSettled: true });
        return;
      }
      const epoch = epochHint ?? index?.epoch ?? timelineEpoch;
      if (!epoch) {
        setPendingJump(null);
        return;
      }
      setPendingJump({ requestId, externalRequestId, seq, fetchSettled: false });
      void getHostRuntimeStore()
        .fetchAgentTimeline(serverId, agentId, planTimelinePromptJump({ epoch, seq }))
        .catch((error: unknown) => {
          console.warn("Failed to load a Chat outline window", error);
          onJumpError();
        })
        .finally(() => {
          setPendingJump((current) => {
            if (current?.requestId !== requestId) return current;
            return { ...current, fetchSettled: true };
          });
        });
    },
  );

  const jumpToPrompt = useStableEvent((seq: number) => {
    if (pendingJump?.externalRequestId !== undefined) {
      useChatMessageJumpStore.getState().clearJump(pendingJump.externalRequestId);
    }
    jumpToSeq(seq, index?.epoch ?? timelineEpoch);
  });

  // A message search result from another surface opens this chat and asks for its position.
  const pendingJumpRequest = useChatMessageJumpStore((state) => state.jump);
  useEffect(() => {
    const request = selectChatMessageJump(pendingJumpRequest, { serverId, agentId, isActive });
    if (!request || startedExternalJumpRef.current === request.requestId) return;
    // Keep the store request addressable across a remount until a viewport accepts it.
    startedExternalJumpRef.current = request.requestId;
    jumpToSeq(request.seq, request.epoch, request.requestId);
  }, [agentId, isActive, jumpToSeq, pendingJumpRequest, serverId, timelineEpoch]);

  return { prompts, activePrompt, jumpToPrompt, reportReadingPosition };
}
