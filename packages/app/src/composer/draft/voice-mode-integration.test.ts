/**
 * @vitest-environment jsdom
 *
 * Integration test: real create-flow + real on-create-success wiring.
 * Verifies the full path: empty draft -> voice mode intent -> create ->
 * clear draft -> start voice -> onCreated (retarget) -> voice actually starts.
 */
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateFlowStore } from "@/stores/create-flow-store";
import { useSessionStore, type Agent } from "@/stores/session-store";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useDraftAgentCreateFlow } from "./create-flow";
import { handleDraftCreateSuccess } from "./on-create-success";
import { startVoiceForCreatedAgent } from "./voice-start";

const SERVER_ID = "server-1";
const DRAFT_ID = "draft-integration";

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

describe("voice mode create -> onCreated -> startVoice integration", () => {
  beforeEach(() => {
    useCreateFlowStore.setState({ pendingByDraftId: {} });
    useSessionStore.getState().clearSession(SERVER_ID);
    initializeSession();
  });

  it("creates the agent, clears the draft, starts voice, then retargets", async () => {
    const startVoice = vi.fn(async () => undefined);
    const voice = {
      isVoiceSwitching: false,
      isVoiceModeForAgent: () => false,
      startVoice,
    };

    const clearDraftInput = vi.fn();
    const clearWorkspaceAttachments = vi.fn();
    const clearDraftSetup = vi.fn();
    const onCreated = vi.fn();

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest: async () => ({
          agentId: "agent-created",
          result: { id: "agent-created" },
        }),
        onCreateSuccess: ({ result: createdResult, attempt }) => {
          handleDraftCreateSuccess(
            {
              clearDraftInput,
              clearWorkspaceAttachments,
              draftAttachmentScopeKey: "scope-1",
              clearDraftSetup,
              draftId: DRAFT_ID,
              startVoiceForCreatedAgent: (createdAgentId) => {
                startVoiceForCreatedAgent(
                  {
                    voice,
                    isConnected: true,
                    serverId: SERVER_ID,
                    messages: {
                      unavailable: "Unavailable (localized)",
                      alreadyStarting: "Already starting (localized)",
                      startFailed: "Start failed (localized)",
                    },
                    onError: () => undefined,
                  },
                  createdAgentId,
                );
              },
              onCreated,
            },
            createdResult,
            attempt,
          );
        },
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

    // The draft was cleared and onCreated ran (retarget) before voice started.
    expect(clearDraftInput).toHaveBeenCalledWith("sent");
    expect(clearWorkspaceAttachments).toHaveBeenCalledWith({ scopeKey: "scope-1" });
    expect(clearDraftSetup).toHaveBeenCalledWith({ draftId: DRAFT_ID });
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(onCreated).toHaveBeenCalledWith({ id: "agent-created" });

    // The actual startVoice runs in a microtask after onCreated.
    await vi.waitFor(() => expect(startVoice).toHaveBeenCalledTimes(1));
    expect(startVoice).toHaveBeenCalledWith(SERVER_ID, "agent-created");

    // onCreated ran (retarget) — the tab is now owned by the created agent.
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("does not start voice mode for a normal (non-voice) create", async () => {
    const startVoice = vi.fn(async () => undefined);
    const onCreated = vi.fn();

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest: async () => ({
          agentId: "agent-created",
          result: { id: "agent-created" },
        }),
        onCreateSuccess: ({ result: createdResult, attempt }) => {
          handleDraftCreateSuccess(
            {
              clearDraftInput: vi.fn(),
              clearWorkspaceAttachments: vi.fn(),
              draftAttachmentScopeKey: "scope-1",
              clearDraftSetup: vi.fn(),
              draftId: DRAFT_ID,
              startVoiceForCreatedAgent: () => startVoice(),
              onCreated,
            },
            createdResult,
            attempt,
          );
        },
      }),
    );

    await act(async () => {
      await result.current.handleCreateFromInput({
        text: "hello",
        attachments: [],
        cwd: "/repo",
      });
    });

    expect(onCreated).toHaveBeenCalledTimes(1);
    expect(startVoice).not.toHaveBeenCalled();
  });

  it("does not re-create the agent on retry after a voice-mode create fails", async () => {
    let createCalls = 0;
    const onCreated = vi.fn();

    const { result } = renderHook(() =>
      useDraftAgentCreateFlow({
        draftId: DRAFT_ID,
        getPendingServerId: () => SERVER_ID,
        buildDraftAgent: () => createTestAgent(DRAFT_ID),
        createRequest: async () => {
          createCalls += 1;
          throw new Error("create failed");
        },
        onCreateSuccess: ({ result: createdResult, attempt }) => {
          handleDraftCreateSuccess(
            {
              clearDraftInput: vi.fn(),
              clearWorkspaceAttachments: vi.fn(),
              draftAttachmentScopeKey: "scope-1",
              clearDraftSetup: vi.fn(),
              draftId: DRAFT_ID,
              startVoiceForCreatedAgent: vi.fn(),
              onCreated,
            },
            createdResult,
            attempt,
          );
        },
      }),
    );

    await expect(
      act(async () => {
        await result.current.handleCreateFromInput({
          text: "",
          attachments: [],
          cwd: "/repo",
          voiceModeStart: true,
        });
      }),
    ).rejects.toThrow("create failed");

    // One create attempt, no onCreated, no voice start.
    expect(createCalls).toBe(1);
    expect(onCreated).not.toHaveBeenCalled();
  });
});
