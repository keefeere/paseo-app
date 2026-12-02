import { afterEach, describe, expect, it } from "vitest";

import { buildAgentStateSelector } from "./agent-state-selector";
import { useSessionStore, type Agent } from "@/stores/session-store";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";

const SERVER_ID = "test-server";

function createTestAgent(agentId: string, overrides: Partial<Agent> = {}): Agent {
  return {
    serverId: SERVER_ID,
    id: agentId,
    provider: "codex",
    status: "idle",
    turn: { phase: "idle", cancellationRequestId: null },
    createdAt: new Date(0),
    updatedAt: new Date(0),
    lastUserMessageAt: null,
    lastActivityAt: new Date(0),
    capabilities: {
      supportsStreaming: true,
      supportsSessionPersistence: true,
      supportsDynamicModes: false,
      supportsMcpServers: false,
      supportsReasoningStream: false,
      supportsToolInvocations: false,
    },
    currentModeId: null,
    availableModes: [],
    pendingPermissions: [],
    persistence: null,
    title: null,
    cwd: "/repo",
    model: null,
    parentAgentId: null,
    labels: {},
    ...overrides,
  };
}

function initializeTestSession(): void {
  useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
}

afterEach(() => {
  useSessionStore.getState().clearSession(SERVER_ID);
});

describe("buildAgentStateSelector", () => {
  it("reads the agent from the active directory", () => {
    initializeTestSession();
    useSessionStore
      .getState()
      .setAgents(
        SERVER_ID,
        new Map([["agent-1", createTestAgent("agent-1", { status: "running" })]]),
      );

    const result = buildAgentStateSelector(SERVER_ID, "agent-1")(useSessionStore.getState());

    expect(result.status).toBe("running");
  });

  it("reads the agent from agentDetails when it is not in the active directory", () => {
    initializeTestSession();
    useSessionStore
      .getState()
      .setAgentDetails(
        SERVER_ID,
        new Map([["agent-2", createTestAgent("agent-2", { status: "idle" })]]),
      );

    const result = buildAgentStateSelector(SERVER_ID, "agent-2")(useSessionStore.getState());

    expect(result.status).toBe("idle");
  });

  it("prefers the active directory over agentDetails", () => {
    initializeTestSession();
    useSessionStore
      .getState()
      .setAgents(
        SERVER_ID,
        new Map([["agent-3", createTestAgent("agent-3", { status: "running" })]]),
      );
    useSessionStore
      .getState()
      .setAgentDetails(
        SERVER_ID,
        new Map([["agent-3", createTestAgent("agent-3", { status: "closed" })]]),
      );

    const result = buildAgentStateSelector(SERVER_ID, "agent-3")(useSessionStore.getState());

    expect(result.status).toBe("running");
  });

  it("returns null status for a draft agent that is in neither map", () => {
    initializeTestSession();
    const result = buildAgentStateSelector(SERVER_ID, "draft-agent")(useSessionStore.getState());

    expect(result.status).toBeNull();
    expect(result.model).toBeNull();
  });
});
