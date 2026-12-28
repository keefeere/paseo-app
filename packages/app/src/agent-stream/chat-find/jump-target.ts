import type { StreamItem } from "@/types/stream";

export interface JumpPosition {
  seq: number;
  role: "user" | "assistant";
}

function seqOf(item: StreamItem): number {
  return item.timelineCursor?.seq ?? -1;
}

/**
 * The loaded message a timeline position falls in: the first message of the hit's role at or
 * after it. Merged assistant chunks end at a later position than the hit, and a prompt is a hard
 * boundary, so an assistant hit never resolves into a later reply.
 */
export function findJumpTarget(
  items: readonly StreamItem[],
  position: JumpPosition,
): StreamItem | null {
  const kind = `${position.role}_message`;
  const following = items
    .filter((item) => seqOf(item) >= position.seq)
    .sort((left, right) => seqOf(left) - seqOf(right));
  for (const item of following) {
    if (item.kind === kind) return item;
    if (item.kind === "user_message") return null;
  }
  return null;
}
