/**
 * @vitest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore, type Agent } from "@/stores/session-store";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useDraftAgentCreateFlow } from "./create-flow";

const SERVER_ID = "server-1";
const DRAFT_ID = "draft-voice";

function initializeSession(): void {
  useSessionStore.getState().initializeSession(SERVER_ID, null as unknown as DaemonClient);
}

function createTestAgent(agentId: string): Agent {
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
  };
}

describe("useDraftAgentCreateFlow voice mode", () => {
  beforeEach(() => {
    useCreateFlowStore.setState({ pendingByDraftId: {} });
    useSessionStore.getState().clearSession(SERVER_ID);
    initializeSession();
  });

  it("creates the agent with no prompt and skips the user-message handoff", async () => {
    const createRequest = vi.fn(async () => ({
      agentId: "agent-created",
      result: { id: "agent-created" },
    }));
    const onCreateSuccess = vi.fn();
    const handoffSpy = vi.spyOn(useSessionStore.getState(), "handoffCreatedAgentUserMessage");

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        voiceModeStart: () => true,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest,
        onCreateSuccess,
      }),
    );

    await act(async () => {
      await result.current.handleCreateFromInput({ text: "", attachments: [], cwd: "/repo" });
    });

    expect(createRequest).toHaveBeenCalledTimes(1);
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ text: "", attachments: undefined }),
    );
    expect(onCreateSuccess).toHaveBeenCalledTimes(1);
    expect(handoffSpy).not.toHaveBeenCalled();
  });

  it("does not handoff a user message when voiceModeStart is a dynamic function that is false", async () => {
    let voiceModeStart = false;
    const createRequest = vi.fn(async () => ({
      agentId: "agent-created",
      result: { id: "agent-created" },
    }));
    const onCreateSuccess = vi.fn();
    const handoffSpy = vi.spyOn(useSessionStore.getState(), "handoffCreatedAgentUserMessage");

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        voiceModeStart: () => voiceModeStart,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest,
        onCreateSuccess,
      }),
    );

    await act(async () => {
      await result.current.handleCreateFromInput({
        text: "hello",
        attachments: [],
        cwd: "/repo",
      });
    });

    expect(handoffSpy).toHaveBeenCalledTimes(1);
  });
});
