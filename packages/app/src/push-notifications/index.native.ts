import { AppState, Platform } from "react-native";
import { trackPushRegistration } from "./registration-status";
import { revokeSubscription, startSubscription } from "./internal/subscriptions";
import type { RevokePushNotificationsInput, StartPushNotificationsInput } from "./internal/types";

export function startPushNotifications(input: StartPushNotificationsInput): () => void {
  const tracker = Platform.OS === "ios" ? trackPushRegistration(input.serverId) : undefined;
  const stop = startSubscription({
    ...input,
    onRegistrationStatus: tracker?.report,
    subscribeForeground(listener) {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") listener();
      });
      return () => subscription.remove();
    },
  });
  return () => {
    stop();
    tracker?.dispose();
  };
}

export function revokePushNotifications(input: RevokePushNotificationsInput): Promise<void> {
  return revokeSubscription(input).catch(() => {
    console.warn("[PushNotifications] Failed to remove local push subscription");
  });
}
