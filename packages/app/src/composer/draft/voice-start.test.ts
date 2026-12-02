/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { startVoiceForCreatedAgent, type VoiceStartMessages } from "./voice-start";

const SERVER_ID = "server-1";
const MESSAGES: VoiceStartMessages = {
  unavailable: "Unavailable (localized)",
  alreadyStarting: "Already starting (localized)",
  startFailed: "Start failed (localized)",
};

function createVoice(
  overrides: Partial<Parameters<typeof startVoiceForCreatedAgent>[0]["voice"]> = {},
) {
  return {
    isVoiceSwitching: false,
    isVoiceModeForAgent: () => false,
    startVoice: vi.fn(async () => undefined),
    ...overrides,
  };
}

describe("startVoiceForCreatedAgent", () => {
  it("defers the voice start past the synchronous onCreated work", async () => {
    const voice = createVoice();
    const calls: string[] = [];
    const onCreated = () => {
      calls.push("onCreated");
    };

    startVoiceForCreatedAgent(
      {
        voice,
        isConnected: true,
        serverId: SERVER_ID,
        messages: MESSAGES,
        onError: () => undefined,
      },
      "agent-created",
    );
    onCreated();

    expect(calls).toEqual(["onCreated"]);
    // The start is deferred to a microtask, not synchronous.
    expect(voice.startVoice).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(voice.startVoice).toHaveBeenCalledTimes(1));
    expect(voice.startVoice).toHaveBeenCalledWith(SERVER_ID, "agent-created");
  });

  it("calls onError with the localized unavailable message when the runtime is missing", () => {
    const onError = vi.fn();
    startVoiceForCreatedAgent(
      { voice: null, isConnected: true, serverId: SERVER_ID, messages: MESSAGES, onError },
      "agent-created",
    );
    expect(onError).toHaveBeenCalledWith(MESSAGES.unavailable);
  });

  it("calls onError with the localized unavailable message when disconnected", () => {
    const onError = vi.fn();
    startVoiceForCreatedAgent(
      {
        voice: createVoice(),
        isConnected: false,
        serverId: SERVER_ID,
        messages: MESSAGES,
        onError,
      },
      "agent-created",
    );
    expect(onError).toHaveBeenCalledWith(MESSAGES.unavailable);
  });

  it("calls onError with the localized alreadyStarting message when voice mode is switching", () => {
    const onError = vi.fn();
    startVoiceForCreatedAgent(
      {
        voice: createVoice({ isVoiceSwitching: true }),
        isConnected: true,
        serverId: SERVER_ID,
        messages: MESSAGES,
        onError,
      },
      "agent-created",
    );
    expect(onError).toHaveBeenCalledWith(MESSAGES.alreadyStarting);
  });

  it("does not start voice mode when it is already active for the agent", async () => {
    const voice = createVoice({ isVoiceModeForAgent: () => true });
    startVoiceForCreatedAgent(
      {
        voice,
        isConnected: true,
        serverId: SERVER_ID,
        messages: MESSAGES,
        onError: () => undefined,
      },
      "agent-created",
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(voice.startVoice).not.toHaveBeenCalled();
  });

  it("re-checks live state in the microtask and skips a duplicate start", async () => {
    // The snapshot is stale at the call time, but the live runtime method
    // reports voice mode is already active — the start must not fire.
    const voice = createVoice({
      isVoiceSwitching: false,
      isVoiceModeForAgent: vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true),
    });
    startVoiceForCreatedAgent(
      {
        voice,
        isConnected: true,
        serverId: SERVER_ID,
        messages: MESSAGES,
        onError: () => undefined,
      },
      "agent-created",
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(voice.startVoice).not.toHaveBeenCalled();
  });

  it("surfaces a startVoice rejection through onError", async () => {
    const onError = vi.fn();
    const voice = createVoice({
      startVoice: vi.fn(async () => {
        throw new Error("voice mode unavailable");
      }),
    });
    startVoiceForCreatedAgent(
      { voice, isConnected: true, serverId: SERVER_ID, messages: MESSAGES, onError },
      "agent-created",
    );
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("voice mode unavailable"));
  });

  it("surfaces a synchronous startVoice throw through onError", async () => {
    const onError = vi.fn();
    const voice = createVoice({
      startVoice: vi.fn(() => {
        throw new Error("sync failure");
      }) as never,
    });
    startVoiceForCreatedAgent(
      { voice, isConnected: true, serverId: SERVER_ID, messages: MESSAGES, onError },
      "agent-created",
    );
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("sync failure"));
  });

  it("falls back to the localized startFailed message when the error has no text", async () => {
    const onError = vi.fn();
    const voice = createVoice({
      startVoice: vi.fn(async () => {
        throw new Error("");
      }),
    });
    startVoiceForCreatedAgent(
      { voice, isConnected: true, serverId: SERVER_ID, messages: MESSAGES, onError },
      "agent-created",
    );
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(MESSAGES.startFailed));
  });

  it("falls back to the localized startFailed message when the error is not an Error", async () => {
    const onError = vi.fn();
    const voice = createVoice({
      startVoice: vi.fn(async () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error
        throw "";
      }) as never,
    });
    startVoiceForCreatedAgent(
      { voice, isConnected: true, serverId: SERVER_ID, messages: MESSAGES, onError },
      "agent-created",
    );
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(MESSAGES.startFailed));
  });
});
