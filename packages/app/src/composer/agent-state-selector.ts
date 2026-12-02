import type { AgentMetric } from "@getpaseo/protocol/agent-types";
import type { useSessionStore } from "@/stores/session-store";

const EMPTY_METRICS: AgentMetric[] = [];

type SessionState = ReturnType<typeof useSessionStore.getState>;

function resolveAgent(session: SessionState["sessions"][string] | undefined, agentId: string) {
  return session?.agents?.get(agentId) ?? session?.agentDetails?.get(agentId) ?? null;
}

/**
 * Resolves the composer's agent state from the session store. An agent lives either in the
 * active directory (`agents`) or in `agentDetails` (archived or without a project placement),
 * so both maps are consulted — matching `selectAgentTurnPresentation` and the agent panel.
 */
export function buildAgentStateSelector(serverId: string, agentId: string) {
  return (state: SessionState) => {
    const agent = resolveAgent(state.sessions[serverId], agentId);
    return {
      status: agent?.status ?? null,
      contextWindowMaxTokens: agent?.lastUsage?.contextWindowMaxTokens ?? null,
      contextWindowUsedTokens: agent?.lastUsage?.contextWindowUsedTokens ?? null,
      totalCostUsd: agent?.lastUsage?.totalCostUsd ?? null,
      sessionMetrics: agent?.sessionMetrics ?? EMPTY_METRICS,
      model: agent?.model ?? null,
    };
  };
}
