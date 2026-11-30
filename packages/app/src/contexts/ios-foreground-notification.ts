import type { OsNotificationSender } from "./session-notifications";

export const sendIosForegroundSystemNotification: OsNotificationSender = async () => false;
