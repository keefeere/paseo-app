/**
 * Starts voice mode for a freshly created agent.
 *
 * The voice runtime and its adapter are app-level (session-context), not
 * tab-level, so they are still registered after the tab retargets to the
 * created agent. The actual start is deferred to a microtask so the caller can
 * finish its synchronous onCreated work first (retargeting the tab, clearing
 * draft state). The created agent already exists in the daemon — creation was
 * awaited — so the voice session adapter can enable it without a re-load.
 *
 * This function never throws: voice start is best-effort and errors surface
 * through the optional onError callback. The sync checks are fast-paths; the
 * microtask re-checks the live runtime state and the runtime itself throws
 * (e.g. host disconnected), which the catch surfaces with a fallback message.
 */
export interface VoiceStarter {
  isVoiceSwitching: boolean;
  isVoiceModeForAgent: (serverId: string, agentId: string) => boolean;
  startVoice: (serverId: string, agentId: string) => Promise<unknown>;
}

export interface VoiceStartMessages {
  /** Shown when the voice runtime is unavailable or the host is disconnected. */
  unavailable: string;
  /** Shown when voice mode is already starting. */
  alreadyStarting: string;
  /** Shown when startVoice throws with an empty or unrecognized message. */
  startFailed: string;
}

export interface VoiceStartDeps {
  voice: VoiceStarter | null;
  isConnected: boolean;
  serverId: string;
  messages: VoiceStartMessages;
  onError?: (message: string) => void;
}

export function startVoiceForCreatedAgent(deps: VoiceStartDeps, createdAgentId: string): void {
  const { voice, isConnected, serverId, messages, onError } = deps;
  if (!voice || !isConnected) {
    onError?.(messages.unavailable);
    return;
  }
  if (voice.isVoiceSwitching) {
    onError?.(messages.alreadyStarting);
    return;
  }
  if (voice.isVoiceModeForAgent(serverId, createdAgentId)) {
    return;
  }
  Promise.resolve()
    .then(() => {
      // Re-check the live runtime state in the microtask: the snapshot is
      // stale by now, but the runtime methods read the live state.
      if (voice.isVoiceModeForAgent(serverId, createdAgentId)) {
        return;
      }
      return voice.startVoice(serverId, createdAgentId);
    })
    .catch((error) => {
      const raw = error instanceof Error ? error.message : String(error);
      const message = raw && raw.trim().length > 0 ? raw : messages.startFailed;
      onError?.(message);
    });
}
