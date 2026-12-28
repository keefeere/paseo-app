import { create } from "zustand";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import type { MessageSearchHit } from "./source";

/**
 * A message search result the user opened. The chat it names reveals the message at its
 * timeline position and highlights the matched terms once it is on screen.
 */
export interface ChatSearchJump {
  serverId: string;
  agentId: string;
  epoch: string;
  seq: number;
  role: MessageSearchHit["role"];
  /** What the user typed. */
  query: string;
  /** The spellings the host matched in this message; the query itself for a literal search. */
  terms: readonly string[];
}

interface ChatSearchJumpState {
  /** At most one per chat: opening another result in the same chat replaces it. */
  pending: ReadonlyMap<string, ChatSearchJump>;
}

const useChatSearchJumpStore = create<ChatSearchJumpState>()(() => ({ pending: new Map() }));

function chatKey(serverId: string, agentId: string): string {
  return `${serverId}:${agentId}`;
}

export function openChatSearchHit(hit: MessageSearchHit, query: string): void {
  const jump: ChatSearchJump = {
    serverId: hit.serverId,
    agentId: hit.agentId,
    epoch: hit.epoch,
    seq: hit.seq,
    role: hit.role,
    query,
    terms: hit.terms.length > 0 ? hit.terms : [query],
  };
  useChatSearchJumpStore.setState((state) => ({
    pending: new Map(state.pending).set(chatKey(jump.serverId, jump.agentId), jump),
  }));
  navigateToAgent({ serverId: jump.serverId, agentId: jump.agentId });
}

/** The jump waiting for this chat, if any. */
export function useChatSearchJump(serverId: string, agentId: string): ChatSearchJump | null {
  return useChatSearchJumpStore((state) => state.pending.get(chatKey(serverId, agentId)) ?? null);
}

/** The chat took the jump. A newer jump to the same chat stays pending. */
export function consumeChatSearchJump(jump: ChatSearchJump): void {
  useChatSearchJumpStore.setState((state) => {
    const key = chatKey(jump.serverId, jump.agentId);
    if (state.pending.get(key) !== jump) return state;
    const pending = new Map(state.pending);
    pending.delete(key);
    return { pending };
  });
}
