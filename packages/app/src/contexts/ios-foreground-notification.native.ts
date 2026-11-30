import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { LOCAL_FOREGROUND_BANNER_KEY } from "@/notification-open";
import type { OsNotificationSender } from "./session-notifications";

let permissionRequest: Promise<boolean> | null = null;

async function ensureLocalNotificationPermission(): Promise<boolean> {
  const existing = await Notifications.getPermissionsAsync();
  if (existing.status === Notifications.PermissionStatus.GRANTED) return true;
  if (!existing.canAskAgain) return false;
  if (!permissionRequest) {
    permissionRequest = Notifications.requestPermissionsAsync()
      .then((requested) => requested.status === Notifications.PermissionStatus.GRANTED)
      .catch(() => false)
      .finally(() => {
        permissionRequest = null;
      });
  }
  return await permissionRequest;
}

export const sendIosForegroundSystemNotification: OsNotificationSender = async (payload) => {
  if (Platform.OS !== "ios") return false;
  try {
    if (!(await ensureLocalNotificationPermission())) return false;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: payload.title,
        body: payload.body,
        sound: true,
        data: {
          ...payload.data,
          [LOCAL_FOREGROUND_BANNER_KEY]: true,
        },
      },
      trigger: null,
    });
    return true;
  } catch (error) {
    console.warn("[Session] Failed to present iOS foreground system notification", error);
    return false;
  }
};
