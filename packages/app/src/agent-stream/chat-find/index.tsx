import { createContext, useContext, useEffect, useState } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useRetainedPanelActive } from "@/components/retained-panel";
import { useStableEvent } from "@/hooks/use-stable-event";
import {
  consumeChatSearchJump,
  useChatSearchJump,
  type ChatSearchJump,
} from "@/message-search/jump";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { planTimelinePromptJump } from "@/timeline/timeline-sync-plan";
import { getStreamItemMessageId } from "@/types/stream";
import { findJumpTarget } from "./jump-target";
import type { ChatFindProps, ChatFindExpansionProps } from "./types";

/** How long the message a search result opened stays marked. */
const HIGHLIGHT_MS = 2500;
/** A jump whose message never loads gives up after this. */
const JUMP_TIMEOUT_MS = 5000;

interface PendingJump {
  jump: ChatSearchJump;
  /** The window around the position has loaded, or failed to. */
  loaded: boolean;
}

const HighlightedMessage = createContext<string | null>(null);

/**
 * Native has no find widget. It still takes a message search result: it loads the result's
 * window, scrolls to the message, and marks the whole message for a moment (word-level marks
 * need the native Markdown views).
 */
export function ChatFind({
  agentId,
  serverId,
  items,
  viewportRef,
  revealLoadedMessage,
  visibleMessageIds,
  children,
}: ChatFindProps) {
  const active = useRetainedPanelActive();
  const jump = useChatSearchJump(serverId, agentId);
  const [pending, setPending] = useState<PendingJump | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  const start = useStableEvent((next: ChatSearchJump) => {
    consumeChatSearchJump(next);
    const loaded = findJumpTarget(items, next) !== null;
    setPending({ jump: next, loaded });
    if (loaded) return;
    void getHostRuntimeStore()
      .fetchAgentTimeline(serverId, agentId, planTimelinePromptJump(next))
      .catch((error: unknown) => {
        console.warn("[ChatFind] Failed to load a message search result", error);
      })
      .finally(() => {
        setPending((current) => (current?.jump === next ? { ...current, loaded: true } : current));
      });
  });
  useEffect(() => {
    if (jump && active) start(jump);
  }, [active, jump, start]);

  const pendingJump = pending?.jump ?? null;
  useEffect(() => {
    if (!pendingJump) return;
    const timeout = setTimeout(() => setPending(null), JUMP_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, [pendingJump]);

  useEffect(() => {
    if (!pending) return;
    const target = findJumpTarget(items, pending.jump);
    if (!target) {
      if (pending.loaded) setPending(null);
      return;
    }
    const messageId = getStreamItemMessageId(target);
    if (!visibleMessageIds.has(messageId)) {
      revealLoadedMessage(messageId);
      return;
    }
    viewportRef.current?.scrollToMessage?.(messageId);
    setHighlighted(messageId);
    setPending(null);
  }, [items, pending, revealLoadedMessage, viewportRef, visibleMessageIds]);

  useEffect(() => {
    if (highlighted === null) return;
    const timeout = setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
    return () => clearTimeout(timeout);
  }, [highlighted]);

  return <HighlightedMessage.Provider value={highlighted}>{children}</HighlightedMessage.Provider>;
}

export function ChatFindExpansion({ messageId, children }: ChatFindExpansionProps) {
  const highlighted = useContext(HighlightedMessage) === messageId;
  return <View style={highlighted ? styles.highlighted : undefined}>{children(false)}</View>;
}

/** Native has no chat find, so no message is ever selected by one. */
export function useChatFindSelectedMessageId(): string | null {
  return null;
}

const styles = StyleSheet.create((theme) => ({
  highlighted: {
    backgroundColor: theme.colors.statusWarningTint,
    borderRadius: theme.borderRadius.lg,
  },
}));
