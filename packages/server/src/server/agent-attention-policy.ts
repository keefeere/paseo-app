import type { AgentAttentionReason } from "@getpaseo/protocol/agent-attention-notification";

export const PRESENCE_THRESHOLD_MS = 180_000;
// Allow three 15s heartbeats. Receipt time is liveness, never user activity.
const FOREGROUND_LEASE_MS = 45_000;

export interface ClientPresenceState {
  appVisible: boolean;
  lastActivityAtMs: number | null;
  focusedAgentId: string | null;
  focusedTerminalId: string | null;
  foregroundNotification?: { enabled: boolean; receivedAtMs: number };
}

export type AttentionFocusTarget = { kind: "agent"; id: string } | { kind: "terminal"; id: string };

export interface NotificationPlan {
  inAppRecipientIndex: number | null;
  shouldPush: boolean;
  // The user is looking at the target. Having nobody to notify is not suppression.
  suppressedByFocus: boolean;
}

interface ComputeNotificationPlanInput {
  allStates: ClientPresenceState[];
  // A present, app-visible client focused on the attention target suppresses the
  // notification entirely. Pass null when the target should not suppress notifications.
  focusTarget: AttentionFocusTarget | null;
  // Whether a push notification is allowed when no client is present.
  pushEligible: boolean;
  nowMs: number;
}

function isFocusedOnTarget(
  state: ClientPresenceState,
  target: AttentionFocusTarget | null,
): boolean {
  if (target === null) {
    return false;
  }
  if (target.kind === "agent") {
    return state.focusedAgentId === target.id;
  }
  return state.focusedTerminalId === target.id;
}

export function computeNotificationPlan({
  allStates,
  focusTarget,
  pushEligible,
  nowMs,
}: ComputeNotificationPlanInput): NotificationPlan {
  let mostRecentPresentIndex: number | null = null;
  let mostRecentPresentAtMs = Number.NEGATIVE_INFINITY;

  for (const [clientIndex, state] of allStates.entries()) {
    const clampedActivityAtMs =
      state.lastActivityAtMs === null ? null : Math.min(state.lastActivityAtMs, nowMs);
    const foreground = state.foregroundNotification;
    const isPresent = foreground
      ? foreground.enabled &&
        state.appVisible &&
        nowMs - foreground.receivedAtMs <= FOREGROUND_LEASE_MS
      : clampedActivityAtMs !== null && nowMs - clampedActivityAtMs <= PRESENCE_THRESHOLD_MS;

    if (!isPresent) {
      continue;
    }

    if (state.appVisible && isFocusedOnTarget(state, focusTarget)) {
      return { inAppRecipientIndex: null, shouldPush: false, suppressedByFocus: true };
    }

    const rank =
      clampedActivityAtMs !== null && Number.isFinite(clampedActivityAtMs)
        ? clampedActivityAtMs
        : Number.NEGATIVE_INFINITY;
    if (mostRecentPresentIndex === null || rank > mostRecentPresentAtMs) {
      mostRecentPresentIndex = clientIndex;
      mostRecentPresentAtMs = rank;
    }
  }

  if (mostRecentPresentIndex !== null) {
    return {
      inAppRecipientIndex: mostRecentPresentIndex,
      shouldPush: false,
      suppressedByFocus: false,
    };
  }

  return { inAppRecipientIndex: null, shouldPush: pushEligible, suppressedByFocus: false };
}

export function isPushEligibleAttentionReason(_reason: AgentAttentionReason): boolean {
  return true;
}
