// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requestChatMessageJump, useChatMessageJumpStore } from "@/stores/chat-message-jump-store";
import { createUserMessage, type StreamItem } from "@/types/stream";
import { buildSearchSnippet } from "./provenance";
import {
  SEARCH_HIGHLIGHT_DURATION_MS,
  SearchHighlightProvider,
  useMessageSearchHighlight,
  useSearchHighlightSelectedMessageId,
} from "./index.web";

function userItem(id: string, epoch: string, seq: number, text = "hello world"): StreamItem {
  return createUserMessage({
    id,
    text,
    timestamp: new Date(),
    timelineCursor: { epoch, seq },
  });
}

function assistantItem(id: string, epoch: string, seq: number, text: string): StreamItem {
  return {
    kind: "assistant_message",
    id,
    text,
    timestamp: new Date(),
    timelineCursor: { epoch, seq },
  };
}

function SelectedProbe({ values }: { values: (string | null)[] }) {
  const messageId = useSearchHighlightSelectedMessageId();
  values.push(messageId);
  return null;
}

function MessageProbe({ messageId, values }: { messageId: string; values: boolean[] }) {
  const highlight = useMessageSearchHighlight(messageId);
  values.push(highlight !== null);
  return null;
}

describe("SearchHighlightProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    const { jump, clearJump } = useChatMessageJumpStore.getState();
    if (jump) clearJump(jump.requestId);
  });

  it("latches provenanced highlight across clearJump and auto-clears after durationMs", () => {
    const item = userItem("message-1", "epoch-1", 7, "hello world");
    const ranges = [{ start: 0, length: 5 }];
    requestChatMessageJump({
      serverId: "server-1",
      agentId: "agent-1",
      epoch: "epoch-1",
      seq: 7,
      blockIndex: 0,
      snippet: buildSearchSnippet("hello world", ranges),
      ranges,
    });
    const jumpId = useChatMessageJumpStore.getState().jump!.requestId;

    const values: (string | null)[] = [];
    render(
      <SearchHighlightProvider serverId="server-1" agentId="agent-1" items={[item]} isActive>
        <SelectedProbe values={values} />
      </SearchHighlightProvider>,
    );
    expect(values.at(-1)).toBe("message-1");

    // Chat outline clears the jump store once scrolling settles; highlight must remain visible.
    act(() => {
      useChatMessageJumpStore.getState().clearJump(jumpId);
    });
    expect(values.at(-1)).toBe("message-1");

    act(() => {
      vi.advanceTimersByTime(SEARCH_HIGHLIGHT_DURATION_MS - 100);
    });
    expect(values.at(-1)).toBe("message-1");

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(values.at(-1)).toBeNull();
  });

  it("waits to start the highlight timer until older history loads the target message", () => {
    const item = assistantItem("message-9", "epoch-1", 9, "First block\n\nSecond target block");
    const ranges = [{ start: 7, length: 6 }];
    requestChatMessageJump({
      serverId: "server-1",
      agentId: "agent-1",
      epoch: "epoch-1",
      seq: 9,
      blockIndex: 1,
      snippet: buildSearchSnippet("Second target block", ranges),
      ranges,
    });

    const values: (string | null)[] = [];
    const { rerender } = render(
      <SearchHighlightProvider serverId="server-1" agentId="agent-1" items={[]} isActive>
        <SelectedProbe values={values} />
      </SearchHighlightProvider>,
    );
    expect(values.at(-1)).toBeNull();

    // 2 seconds pass while history loads
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(values.at(-1)).toBeNull();

    // Message finishes hydrating; full duration starts now
    rerender(
      <SearchHighlightProvider serverId="server-1" agentId="agent-1" items={[item]} isActive>
        <SelectedProbe values={values} />
      </SearchHighlightProvider>,
    );
    expect(values.at(-1)).toBe("message-9");

    act(() => {
      vi.advanceTimersByTime(SEARCH_HIGHLIGHT_DURATION_MS - 500);
    });
    expect(values.at(-1)).toBe("message-9");

    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(values.at(-1)).toBeNull();
  });

  it("fails closed when blockIndex is omitted (old daemon) or jump targets another chat/epoch", () => {
    const item = userItem("message-1", "epoch-1", 7, "hello world");
    const ranges = [{ start: 0, length: 5 }];
    const snippet = buildSearchSnippet("hello world", ranges);

    requestChatMessageJump({
      serverId: "server-1",
      agentId: "agent-1",
      epoch: "epoch-1",
      seq: 7,
      snippet,
      ranges,
    });
    const values: (string | null)[] = [];
    const { rerender } = render(
      <SearchHighlightProvider serverId="server-1" agentId="agent-1" items={[item]} isActive>
        <SelectedProbe values={values} />
      </SearchHighlightProvider>,
    );
    expect(values.at(-1)).toBeNull();

    // Different agent
    act(() => {
      requestChatMessageJump({
        serverId: "server-1",
        agentId: "agent-2",
        epoch: "epoch-1",
        seq: 7,
        blockIndex: 0,
        snippet,
        ranges,
      });
    });
    expect(values.at(-1)).toBeNull();

    // Different epoch
    act(() => {
      requestChatMessageJump({
        serverId: "server-1",
        agentId: "agent-1",
        epoch: "epoch-2",
        seq: 7,
        blockIndex: 0,
        snippet,
        ranges,
      });
    });
    expect(values.at(-1)).toBeNull();

    // Clears immediately when panel becomes inactive
    act(() => {
      requestChatMessageJump({
        serverId: "server-1",
        agentId: "agent-1",
        epoch: "epoch-1",
        seq: 7,
        blockIndex: 0,
        snippet,
        ranges,
      });
    });
    expect(values.at(-1)).toBe("message-1");

    rerender(
      <SearchHighlightProvider
        serverId="server-1"
        agentId="agent-1"
        items={[item]}
        isActive={false}
      >
        <SelectedProbe values={values} />
      </SearchHighlightProvider>,
    );
    expect(values.at(-1)).toBeNull();
  });

  it("only delivers highlight state to the targeted message subscriber", () => {
    const item1 = userItem("message-1", "epoch-1", 1, "first message");
    const item2 = userItem("message-2", "epoch-1", 2, "second message");
    const ranges = [{ start: 0, length: 6 }];

    const msg1Values: boolean[] = [];
    const msg2Values: boolean[] = [];

    render(
      <SearchHighlightProvider
        serverId="server-1"
        agentId="agent-1"
        items={[item1, item2]}
        isActive
      >
        <MessageProbe messageId="message-1" values={msg1Values} />
        <MessageProbe messageId="message-2" values={msg2Values} />
      </SearchHighlightProvider>,
    );
    expect(msg1Values.at(-1)).toBe(false);
    expect(msg2Values.at(-1)).toBe(false);
    const msg1RenderCountBefore = msg1Values.length;

    act(() => {
      requestChatMessageJump({
        serverId: "server-1",
        agentId: "agent-1",
        epoch: "epoch-1",
        seq: 2,
        blockIndex: 0,
        snippet: buildSearchSnippet("second message", ranges),
        ranges,
      });
    });

    expect(msg2Values.at(-1)).toBe(true);
    expect(msg1Values.at(-1)).toBe(false);
    expect(msg1Values.length).toBe(msg1RenderCountBefore);
  });
});
