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

function submit(result: { current: ReturnType<typeof useDraftAgentCreateFlow> }): Promise<unknown> {
  return result.current
    .handleCreateFromInput({
      text: "",
      attachments: [],
      cwd: "/repo",
      voiceModeStart: true,
    })
    .catch(() => undefined);
}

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
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest,
        onCreateSuccess,
      }),
    );

    await act(async () => {
      await result.current.handleCreateFromInput({
        text: "",
        attachments: [],
        cwd: "/repo",
        voiceModeStart: true,
      });
    });

    expect(createRequest).toHaveBeenCalledTimes(1);
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ text: "", attachments: undefined }),
    );
    expect(onCreateSuccess).toHaveBeenCalledTimes(1);
    // The attempt carries the immutable voice mode intent for the caller.
    expect(onCreateSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        attempt: expect.objectContaining({ voiceModeStart: true }),
      }),
    );
    expect(handoffSpy).not.toHaveBeenCalled();
  });

  it("does not handoff a user message when voice mode intent is absent", async () => {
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
    const call = onCreateSuccess.mock.calls[0]?.[0] as { attempt: { voiceModeStart?: boolean } };
    expect(call.attempt.voiceModeStart).toBeUndefined();
  });

  it("keeps the intent immutable across the async boundary", async () => {
    // A voice mode attempt must not leak its intent into a later normal send.
    let resolveRequest!: () => void;
    const request = new Promise<{ agentId: string; result: { id: string } }>((resolve) => {
      resolveRequest = () => resolve({ agentId: "agent-created", result: { id: "agent-created" } });
    });
    const createRequest = vi.fn(() => request);
    const onCreateSuccess = vi.fn();

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest,
        onCreateSuccess,
      }),
    );

    let submission!: Promise<unknown>;
    await act(async () => {
      submission = submit(result);
      // Resolve the in-flight request after the submission starts.
      resolveRequest();
      await submission;
    });

    expect(createRequest).toHaveBeenCalledTimes(1);
    expect(onCreateSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        attempt: expect.objectContaining({ voiceModeStart: true }),
      }),
    );
  });
});
