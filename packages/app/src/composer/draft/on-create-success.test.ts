/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { handleDraftCreateSuccess } from "./on-create-success";

function createDeps(overrides: Partial<Parameters<typeof handleDraftCreateSuccess>[0]> = {}) {
  return {
    clearDraftInput: vi.fn(),
    clearWorkspaceAttachments: vi.fn(),
    draftAttachmentScopeKey: "scope-1",
    clearDraftSetup: vi.fn(),
    draftId: "draft-1",
    startVoiceForCreatedAgent: vi.fn(),
    onCreated: vi.fn(),
    ...overrides,
  };
}

describe("handleDraftCreateSuccess", () => {
  it("clears draft state, starts voice mode, then retargets", () => {
    const deps = createDeps();
    const calls: string[] = [];
    deps.startVoiceForCreatedAgent = vi.fn(() => {
      calls.push("voice");
    });
    deps.onCreated = vi.fn(() => {
      calls.push("onCreated");
    });

    handleDraftCreateSuccess(deps, { id: "agent-1" }, { voiceModeStart: true });

    expect(deps.clearDraftInput).toHaveBeenCalledWith("sent");
    expect(deps.clearWorkspaceAttachments).toHaveBeenCalledWith({ scopeKey: "scope-1" });
    expect(deps.clearDraftSetup).toHaveBeenCalledWith({ draftId: "draft-1" });
    // Voice start is kicked off synchronously (deferred inside) before onCreated.
    expect(calls).toEqual(["voice", "onCreated"]);
    expect(deps.startVoiceForCreatedAgent).toHaveBeenCalledWith("agent-1");
    expect(deps.onCreated).toHaveBeenCalledWith({ id: "agent-1" });
  });

  it("does not start voice mode for a normal create", () => {
    const deps = createDeps();
    handleDraftCreateSuccess(deps, { id: "agent-1" }, { voiceModeStart: undefined });

    expect(deps.startVoiceForCreatedAgent).not.toHaveBeenCalled();
    expect(deps.onCreated).toHaveBeenCalledWith({ id: "agent-1" });
    expect(deps.clearDraftInput).toHaveBeenCalledWith("sent");
  });

  it("still calls onCreated when voice mode is not started", () => {
    const deps = createDeps();
    handleDraftCreateSuccess(deps, { id: "agent-1" }, {});
    expect(deps.onCreated).toHaveBeenCalledTimes(1);
  });

  it("does not lose the draft: clearDraftInput runs before onCreated", () => {
    const deps = createDeps();
    const order: string[] = [];
    deps.clearDraftInput = vi.fn(() => order.push("clear"));
    deps.onCreated = vi.fn(() => order.push("onCreated"));

    handleDraftCreateSuccess(deps, { id: "agent-1" }, { voiceModeStart: false });

    expect(order).toEqual(["clear", "onCreated"]);
  });

  it("does not create the agent twice: onCreated is called exactly once", () => {
    const deps = createDeps();
    handleDraftCreateSuccess(deps, { id: "agent-1" }, { voiceModeStart: true });
    expect(deps.onCreated).toHaveBeenCalledTimes(1);
  });
});
