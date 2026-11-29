import { parseServerInfoStatusPayload } from "@getpaseo/protocol/messages";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeNotificationPreferences,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import type { QueryClient } from "@tanstack/react-query";
import { queryClient as appQueryClient } from "@/data/query-client";
import {
  APP_SETTINGS_QUERY_KEY,
  loadAppSettingsFromStorage as loadAppSettingsFromStoragePure,
  type AppSettings,
  type SettingsDeps,
} from "@/hooks/use-settings/storage";
import type { PushRegistrationStatus, ReportPushRegistrationStatus } from "../registration-status";
import type { RevokePushNotificationsInput, StartPushNotificationsInput } from "./types";

async function defaultResolveToken(
  serverId: string,
  report: ReportPushRegistrationStatus,
): Promise<string | null> {
  const { resolveExpoPushToken } = await import("./expo-token");
  return resolveExpoPushToken(serverId, report);
}

async function loadInitialAppSettings(settingsDeps?: SettingsDeps): Promise<AppSettings> {
  if (settingsDeps) {
    return loadAppSettingsFromStoragePure(settingsDeps);
  }
  const { loadAppSettingsFromStorage } = await import("@/hooks/use-settings");
  return loadAppSettingsFromStorage();
}

function readCachedPreferences(queryClient: QueryClient): NotificationPreferences | null {
  const cached = queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY);
  if (!cached) {
    return null;
  }
  return normalizeNotificationPreferences(cached.notifications);
}

export function startSubscription(input: StartPushNotificationsInput): () => void {
  let stopped = false;
  let token: string | null = null;
  let resolvingToken = false;
  let lastRegisteredSignature: string | null = null;
  const queryClient = input.queryClient ?? appQueryClient;
  const resolveToken = input.resolveToken ?? defaultResolveToken;

  const initialCached = readCachedPreferences(queryClient);
  let preferences: NotificationPreferences = initialCached ?? DEFAULT_NOTIFICATION_PREFERENCES;
  let preferencesReady = initialCached !== null;

  const report = (status: PushRegistrationStatus) => {
    if (!stopped) input.onRegistrationStatus?.(status);
  };

  const register = (force = false) => {
    if (stopped || !token) return;
    if (!preferencesReady || !input.client.isConnected) {
      report({ kind: "waitingHost" });
      return;
    }
    // COMPAT(pushNotificationPreferences): added in v0.18.0, remove gate after 2027-06-01.
    const supportsPreferences =
      input.client.getLastServerInfoMessage()?.features?.pushNotificationPreferences === true;
    const signature = supportsPreferences
      ? `${token}:${JSON.stringify(preferences)}`
      : `${token}:legacy`;
    if (!force && signature === lastRegisteredSignature) {
      return;
    }
    try {
      if (supportsPreferences) {
        input.client.registerPushToken(token, preferences);
      } else {
        input.client.registerPushToken(token);
      }
      lastRegisteredSignature = signature;
      // This client call can suppress transport errors and has no server acknowledgement.
      report({ kind: "hostRequested" });
    } catch {
      report({ kind: "failed", stage: "Paseo" });
      console.warn("[PushNotifications] Could not send registration to host");
    }
  };

  const ensureToken = () => {
    if (stopped || token || resolvingToken) {
      return;
    }
    resolvingToken = true;
    void resolveToken(input.serverId, report).then(
      (resolved) => {
        resolvingToken = false;
        if (stopped) return undefined;
        token = resolved;
        register();
        return undefined;
      },
      () => {
        resolvingToken = false;
        if (!stopped) {
          report({ kind: "failed", stage: "Paseo" });
          console.warn("[PushNotifications] Token lookup failed");
        }
      },
    );
  };

  if (!preferencesReady) {
    void loadInitialAppSettings(input.settingsDeps)
      .then((loaded) => {
        if (stopped) return undefined;
        const latestCached = readCachedPreferences(queryClient);
        preferences = latestCached ?? normalizeNotificationPreferences(loaded.notifications);
        preferencesReady = true;
        register();
        return undefined;
      })
      .catch(() => {
        if (stopped) return undefined;
        preferencesReady = true;
        register();
        return undefined;
      });
  }

  ensureToken();

  const unsubscribeConnection = input.client.subscribeConnectionStatus((state) => {
    lastRegisteredSignature = null;
    if (state.status === "connected") {
      ensureToken();
      register(true);
    } else if (token) {
      report({ kind: "waitingHost" });
    }
  });

  const unsubscribeForeground = input.subscribeForeground?.(() => {
    ensureToken();
    register();
  });

  const unsubscribeStatus =
    input.client.on?.("status", (message) => {
      if (message.type === "status" && parseServerInfoStatusPayload(message.payload)) {
        register();
      }
    }) ?? (() => undefined);

  const unsubscribeQueryCache = queryClient.getQueryCache().subscribe((event) => {
    if (event.query.queryKey[0] !== APP_SETTINGS_QUERY_KEY[0]) {
      return;
    }
    const nextPreferences = readCachedPreferences(queryClient);
    if (!nextPreferences) {
      return;
    }
    preferences = nextPreferences;
    preferencesReady = true;
    register();
  });

  return () => {
    stopped = true;
    unsubscribeConnection();
    unsubscribeForeground?.();
    unsubscribeStatus();
    unsubscribeQueryCache();
  };
}

export async function revokeSubscription(input: RevokePushNotificationsInput): Promise<void> {
  const { readCachedExpoPushToken, removeCachedExpoPushToken } = await import("./expo-token");
  const token = await readCachedExpoPushToken(input.serverId);
  if (
    token &&
    input.client?.isConnected &&
    input.client.getLastServerInfoMessage()?.features?.pushTokenRevocation === true
  ) {
    try {
      await input.client.unregisterPushToken(token);
    } catch {
      console.warn("[PushNotifications] Failed to revoke push token");
    }
  }
  await removeCachedExpoPushToken(input.serverId);
}
