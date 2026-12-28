import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { shouldPresentLocalAttention } from "./model";
import type { NotificationOpenSource, NotificationTap } from "./source";

function toTap(response: Notifications.NotificationResponse): NotificationTap {
  return {
    id: response.notification.request.identifier,
    data: response.notification.request.content.data,
  };
}

export function createNotificationOpenSource(): NotificationOpenSource {
  Notifications.setNotificationHandler({
    handleNotification: async ({ request }) => {
      const banner =
        Platform.OS === "ios" && shouldPresentLocalAttention(request.trigger, request.content.data);
      return {
        shouldShowAlert: banner,
        shouldShowBanner: banner,
        shouldShowList: true,
        shouldPlaySound: banner,
        shouldSetBadge: false,
      };
    },
  });
  return {
    subscribe(onTap) {
      const subscription = Notifications.addNotificationResponseReceivedListener((response) =>
        onTap(toTap(response)),
      );
      return () => subscription.remove();
    },
    async takeLaunchTap() {
      const response = await Notifications.getLastNotificationResponseAsync();
      return response ? toTap(response) : null;
    },
    acknowledge() {
      Notifications.clearLastNotificationResponse();
    },
  };
}
