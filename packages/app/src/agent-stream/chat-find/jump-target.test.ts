import { expect, it } from "vitest";
import type { StreamItem } from "@/types/stream";
import { findJumpTarget } from "./jump-target";

function item(kind: "assistant_message" | "user_message", seq: number): StreamItem {
  const base = {
    id: `${kind}-${seq}`,
    text: "text",
    timestamp: new Date(0),
    timelineCursor: { epoch: "epoch", seq, anchorSeq: seq },
  };
  return kind === "assistant_message"
    ? { ...base, kind }
    : { ...base, kind, messageId: `m-${seq}` };
}

it("resolves a hit to the message that ends at or after its position", () => {
  const items = [item("user_message", 1), item("assistant_message", 4), item("user_message", 6)];
  expect(findJumpTarget(items, { seq: 3, role: "assistant" })?.id).toBe("assistant_message-4");
  expect(findJumpTarget(items, { seq: 1, role: "user" })?.id).toBe("user_message-1");
  expect(findJumpTarget(items.toReversed(), { seq: 4, role: "assistant" })?.id).toBe(
    "assistant_message-4",
  );
});

it("never resolves an assistant hit past the next prompt", () => {
  const items = [item("user_message", 5), item("assistant_message", 7)];
  expect(findJumpTarget(items, { seq: 3, role: "assistant" })).toBeNull();
  expect(findJumpTarget(items, { seq: 8, role: "assistant" })).toBeNull();
});
