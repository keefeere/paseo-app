import { describe, expect, it } from "vitest";
import { useChatOutlineRail as useNativeChatOutlineRail } from "@/chat-rail/index.native";
import type { StreamItem } from "@/types/stream";
import { resolveNativeMessageJumpRow, scrollNativeMessageIntoView } from "../native-message-jump";
import {
  createActivePromptPublisher,
  deliverChatMessageJump,
  shouldAcceptPromptIndexEpoch,
  promptTickMagnification,
  resolveActivePromptSeq,
  selectChatMessageJump,
  OUTLINE_MAGNIFY_RADIUS,
  type ChatOutlinePrompt,
} from "./model";

describe("chat outline prompt index epoch", () => {
  it("accepts only the authoritative timeline epoch", () => {
    expect(shouldAcceptPromptIndexEpoch("epoch-2", "epoch-2")).toBe(true);
    expect(shouldAcceptPromptIndexEpoch("epoch-2", "epoch-1")).toBe(false);
  });
});

describe("Command Center message jumps", () => {
  const request = {
    serverId: "host-a",
    agentId: "agent-a",
    epoch: "epoch-a",
    seq: 17,
    requestId: 1,
  };
  const nativeChat = {
    ...useNativeChatOutlineRail(),
    serverId: "host-a",
    agentId: "agent-a",
    isActive: true,
  };

  it("delivers to the active chat even without an outline rail", () => {
    expect(selectChatMessageJump(request, nativeChat)).toEqual(request);
  });

  it("leaves the request for the active chat on the matching host", () => {
    expect(selectChatMessageJump(request, { ...nativeChat, isActive: false })).toBeNull();
    expect(selectChatMessageJump(request, { ...nativeChat, serverId: "host-b" })).toBeNull();
    expect(selectChatMessageJump(request, { ...nativeChat, agentId: "agent-b" })).toBeNull();
  });
});

describe("message jump scroll handoff", () => {
  it("does not acknowledge a missing viewport or a viewport that cannot accept the row yet", () => {
    expect(deliverChatMessageJump(null, "message-a")).toBe(false);
    expect(deliverChatMessageJump({}, "message-a")).toBe(false);
    expect(deliverChatMessageJump({ scrollToMessage: () => false }, "message-a")).toBe(false);

    const received: string[] = [];
    const viewport = {
      scrollToMessage: (id: string) => {
        received.push(id);
        return true;
      },
    };
    expect(deliverChatMessageJump(viewport, "message-a")).toBe(true);
    expect(received).toEqual(["message-a"]);
  });

  it("waits to move the native viewport until it is active, placed, unpinned and contains the rehydrated row", () => {
    const rows: StreamItem[] = [
      {
        kind: "user_message",
        id: "message-a",
        text: "Older message",
        timestamp: new Date(0),
      },
    ];
    const ready = {
      rows,
      messageId: "message-a",
      isActive: true,
      isListPlaced: true,
      isEndPinned: false,
    };
    expect(resolveNativeMessageJumpRow({ ...ready, isActive: false })).toBeUndefined();
    expect(resolveNativeMessageJumpRow({ ...ready, isListPlaced: false })).toBeUndefined();
    expect(resolveNativeMessageJumpRow({ ...ready, isEndPinned: true })).toBeUndefined();
    expect(resolveNativeMessageJumpRow({ ...ready, rows: [] })).toBeUndefined();
    expect(resolveNativeMessageJumpRow(ready)).toBe("message-a");
  });

  it("scrolls to the native row key at the top inset", async () => {
    const requests: unknown[] = [];
    const errors: unknown[] = [];
    await scrollNativeMessageIntoView(
      {
        scrollToKey: async (request) => {
          requests.push(request);
        },
      },
      "row-a",
      24,
      (error) => errors.push(error),
    );
    expect(requests).toEqual([{ key: "row-a", animated: false, viewPosition: 0, viewOffset: 24 }]);
    expect(errors).toEqual([]);
  });

  it("reports a rejected native scroll without rejecting its completion", async () => {
    const error = new Error("native scroll failed");
    const errors: unknown[] = [];
    await expect(
      scrollNativeMessageIntoView(
        { scrollToKey: () => Promise.reject(error) },
        "row-a",
        24,
        (rejection) => errors.push(rejection),
      ),
    ).resolves.toBeUndefined();
    expect(errors).toEqual([error]);
  });
});

function prompt(seq: number): ChatOutlinePrompt {
  return { seq, timestamp: new Date(seq).toISOString(), preview: `prompt ${seq}` };
}

describe("promptTickMagnification", () => {
  it("peaks under the pointer and decays to nothing at the radius", () => {
    expect(promptTickMagnification(0)).toBe(1);
    expect(promptTickMagnification(OUTLINE_MAGNIFY_RADIUS)).toBe(0);
    expect(promptTickMagnification(OUTLINE_MAGNIFY_RADIUS + 10)).toBe(0);
  });

  it("falls off monotonically and symmetrically around the pointer", () => {
    const above = [0, 1, 2, 3].map((distance) => promptTickMagnification(distance));
    const below = [0, -1, -2, -3].map((distance) => promptTickMagnification(distance));

    expect(above).toEqual(below);
    expect(above).toEqual([...above].sort((left, right) => right - left));
  });
});

describe("resolveActivePromptSeq", () => {
  const prompts = [prompt(2), prompt(9), prompt(20)];

  it("marks the prompt whose turn the reading position sits in", () => {
    expect(resolveActivePromptSeq(prompts, 9)).toBe(9);
    expect(resolveActivePromptSeq(prompts, 14)).toBe(9);
    expect(resolveActivePromptSeq(prompts, 20)).toBe(20);
    expect(resolveActivePromptSeq(prompts, 99)).toBe(20);
  });

  it("marks nothing above the first prompt or without a reading position", () => {
    expect(resolveActivePromptSeq(prompts, 1)).toBeNull();
    expect(resolveActivePromptSeq(prompts, null)).toBeNull();
    expect(resolveActivePromptSeq([], 42)).toBeNull();
  });
});

describe("createActivePromptPublisher", () => {
  it("notifies subscribers only when the active prompt changes", () => {
    const publisher = createActivePromptPublisher();
    let notifications = 0;
    const unsubscribe = publisher.subscribe(() => {
      notifications += 1;
    });

    publisher.publish(9);
    publisher.publish(9);
    publisher.publish(20);
    unsubscribe();
    publisher.publish(null);

    expect(notifications).toBe(2);
    expect(publisher.getActiveSeq()).toBeNull();
  });
});
