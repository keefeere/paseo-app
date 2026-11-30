export const LOCAL_FOREGROUND_BANNER_KEY = "paseoLocalForegroundBanner";

export function isLocalForegroundBannerNotification(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    !Array.isArray(data) &&
    Reflect.get(data, LOCAL_FOREGROUND_BANNER_KEY) === true
  );
}
