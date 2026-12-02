/**
 * The draft's create-success wiring: clears draft state, starts voice mode for
 * the created agent (when the attempt carried the voice mode intent), then
 * hands off to the caller's onCreated.
 *
 * Voice start is deferred to a microtask via startVoiceForCreatedAgent, so the
 * synchronous onCreated work (tab retarget, draft clearing) runs first. The
 * voice runtime and its adapter are app-level (session-context), not tab-level,
 * so they stay registered across the retarget.
 */
export interface OnCreateSuccessDeps<TResult extends { id: string } = { id: string }> {
  clearDraftInput: (lifecycle: "sent" | "abandoned") => void;
  clearWorkspaceAttachments: (input: { scopeKey: string }) => void;
  draftAttachmentScopeKey: string;
  clearDraftSetup: (input: { draftId: string }) => void;
  draftId: string;
  startVoiceForCreatedAgent: (createdAgentId: string) => void;
  onCreated: (result: TResult) => void;
}

export function handleDraftCreateSuccess<TResult extends { id: string }>(
  deps: OnCreateSuccessDeps<TResult>,
  result: TResult,
  attempt: { voiceModeStart?: boolean },
): void {
  const shouldStartVoice = attempt.voiceModeStart === true;
  deps.clearDraftInput("sent");
  deps.clearWorkspaceAttachments({ scopeKey: deps.draftAttachmentScopeKey });
  deps.clearDraftSetup({ draftId: deps.draftId });
  // Start voice mode before the tab retarget: the created agent's composer
  // may unmount the draft's context before the voice call can be made.
  if (shouldStartVoice) {
    deps.startVoiceForCreatedAgent(result.id);
  }
  deps.onCreated(result);
}
