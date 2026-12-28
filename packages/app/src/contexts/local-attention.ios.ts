import * as Notifications from "expo-notifications";
import { LOCAL_ATTENTION_KEY } from "@/notification-open";
import type { LocalAttention } from "./foreground-attention";

export const localAttention: LocalAttention = {
  async hasPermission() {
    // The existing push registration flow owns permission prompts, not incoming messages.
    const permission = await Notifications.getPermissionsAsync();
    return permission.status === Notifications.PermissionStatus.GRANTED;
  },
  async schedule({ title, body, data }) {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: true, data: { ...data, [LOCAL_ATTENTION_KEY]: true } },
      trigger: null,
    });
  },
};
