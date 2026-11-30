import { create } from "zustand";

export interface ChatMessageJumpRange {
  start: number;
  length: number;
}

/**
 * A message the user asked to land on, from a surface outside the chat — today the Command
 * Center's message search. The chat consumes it once and clears it, so a stale request never
 * jumps the same chat twice.
 */
export interface ChatMessageJump {
  serverId: string;
  agentId: string;
  /** Timeline position of the hit, from the host that produced it. */
  epoch: string;
  seq: number;
  /** The matched block trimmed around the first hit, used to verify block provenance. */
  snippet?: string;
  /** Authoritative UTF-16 ranges inside the matched searchable block. */
  ranges?: readonly ChatMessageJumpRange[];
  /** Index of the matched block in the message's searchable blocks (omitted by older daemons). */
  blockIndex?: number;
  /** Monotonic token so the same message asked twice still jumps. */
  requestId: number;
}

interface ChatMessageJumpState {
  jump: ChatMessageJump | null;
  requestJump(input: {
    serverId: string;
    agentId: string;
    epoch: string;
    seq: number;
    snippet?: string;
    ranges?: readonly ChatMessageJumpRange[];
    blockIndex?: number;
  }): void;
  clearJump(requestId: number): void;
}

let nextJumpToken = 0;

export const useChatMessageJumpStore = create<ChatMessageJumpState>((set) => ({
  jump: null,
  requestJump: ({ serverId, agentId, epoch, seq, snippet, ranges, blockIndex }) =>
    set({
      jump: {
        serverId,
        agentId,
        epoch,
        seq,
        snippet,
        ranges,
        blockIndex,
        requestId: ++nextJumpToken,
      },
    }),
  clearJump: (requestId) =>
    set((state) => (state.jump?.requestId === requestId ? { jump: null } : state)),
}));

export function requestChatMessageJump(input: {
  serverId: string;
  agentId: string;
  epoch: string;
  seq: number;
  snippet?: string;
  ranges?: readonly ChatMessageJumpRange[];
  blockIndex?: number;
}): void {
  useChatMessageJumpStore.getState().requestJump(input);
}
