import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { z } from "zod";
import { readValidatedString } from "@/storage/validated-storage";
import type { ReportPushRegistrationStatus } from "../registration-status";

const STORAGE_PREFIX = "@paseo:expo-push-token:";
const APNS_PENDING_LOG_MS = 15_000;
const ExpoPushTokenSchema = z.string().trim().min(1);

function storageKey(serverId: string): string {
  return `${STORAGE_PREFIX}${serverId}`;
}

function getExpoProjectId(): string | null {
  const fromEas = ExpoPushTokenSchema.safeParse(Constants.easConfig?.projectId);
  if (fromEas.success) return fromEas.data;
  const fromExtra = ExpoPushTokenSchema.safeParse(Constants.expoConfig?.extra?.eas?.projectId);
  return fromExtra.success ? fromExtra.data : null;
}

async function ensurePushPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.status === Notifications.PermissionStatus.GRANTED) return true;
  if (!existing.canAskAgain) return false;
  const requested = await Notifications.requestPermissionsAsync();
  return requested.status === Notifications.PermissionStatus.GRANTED;
}

export async function readCachedExpoPushToken(serverId: string): Promise<string | null> {
  return readValidatedString(AsyncStorage, storageKey(serverId), ExpoPushTokenSchema);
}

export async function removeCachedExpoPushToken(serverId: string): Promise<void> {
  await AsyncStorage.removeItem(storageKey(serverId));
}

async function fetchApnsToken() {
  // iOS can leave the OS registration pending while APNs is unreachable. Report it
  // without cancelling or starting another native registration.
  const timeout = setTimeout(() => {
    console.warn("[PushNotifications] APNs device registration still pending");
  }, APNS_PENDING_LOG_MS);
  try {
    return await Notifications.getDevicePushTokenAsync();
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveExpoPushToken(
  serverId: string,
  report: ReportPushRegistrationStatus,
): Promise<string | null> {
  const key = storageKey(serverId);
  let stage: "iOS" | "APNs" | "Expo" | "Paseo" = "Paseo";
  try {
    const cached = await readValidatedString(AsyncStorage, key, ExpoPushTokenSchema);
    const isIos = Platform.OS === "ios";
    if (isIos) {
      stage = "iOS";
      report({ kind: "checking", stage });
    }
    if (!(await ensurePushPermission())) {
      report({ kind: "permissionsOff" });
      console.info("[PushNotifications] OS notification permission not granted");
      stage = "Paseo";
      await AsyncStorage.removeItem(key);
      return null;
    }

    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "default",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const projectId = getExpoProjectId();
    if (!projectId) {
      report({ kind: "failed", stage: "Expo" });
      console.warn("[PushNotifications] Missing EAS projectId; cannot fetch Expo push token");
      return cached;
    }

    const options: Notifications.ExpoPushTokenOptions = { projectId };
    if (isIos) {
      stage = "APNs";
      report({ kind: "checking", stage });
      options.devicePushToken = await fetchApnsToken();
    }
    stage = "Expo";
    report({ kind: "checking", stage });
    const result = await Notifications.getExpoPushTokenAsync(options);
    const token = result.data.trim();
    if (!token) {
      report({ kind: "failed", stage });
      console.warn("[PushNotifications] Expo returned an empty token");
      return cached;
    }
    stage = "Paseo";
    await AsyncStorage.setItem(key, token);
    return token;
  } catch (error) {
    // Expo errors can contain the HTTP response body. Log fixed labels only.
    if (stage === "APNs" && error instanceof Error && /aps-environment/i.test(error.message)) {
      report({ kind: "entitlementRejected" });
      console.warn("[PushNotifications] iOS rejected the app's aps-environment entitlement");
    } else {
      report({ kind: "failed", stage });
      console.warn("[PushNotifications] Token lookup failed at", stage);
    }
    return null;
  }
}
