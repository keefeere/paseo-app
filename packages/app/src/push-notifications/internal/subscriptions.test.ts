import { QueryClient } from "@tanstack/react-query";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import type { ServerInfoStatusPayload, SessionOutboundMessage } from "@getpaseo/protocol/messages";
import type { ConnectionState } from "@getpaseo/client/internal/daemon-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeDesktopBridge, createInMemoryKeyValueStorage } from "@/hooks/use-settings/fakes";
import {
  APP_SETTINGS_QUERY_KEY,
  DEFAULT_CLIENT_SETTINGS,
  saveAppSettings,
  type AppSettings,
  type SettingsDeps,
} from "@/hooks/use-settings/storage";
import {
  getPushRegistrationSnapshot,
  trackPushRegistration,
  type PushRegistrationStatus,
} from "../registration-status";
import { startSubscription } from "./subscriptions";
import type { PushNotificationClient } from "./types";

function createFakePushClient(options?: {
  isConnected?: boolean;
  pushNotificationPreferences?: boolean;
}) {
  let connected = options?.isConnected ?? true;
  let serverInfo: ServerInfoStatusPayload = {
    status: "server_info",
    serverId: "srv-test",
    hostname: "test-host",
    version: "0.18.0",
    ...(options?.pushNotificationPreferences !== undefined
      ? {
          features: {
            pushNotificationPreferences: options.pushNotificationPreferences,
          },
        }
      : {}),
  };

  const connectionListeners = new Set<(state: ConnectionState) => void>();
  const statusListeners = new Set<(message: SessionOutboundMessage) => void>();
  const registrations: Array<{
    token: string;
    preferencesProvided: boolean;
    preferences: NotificationPreferences | undefined;
  }> = [];

  const client: PushNotificationClient = {
    get isConnected() {
      return connected;
    },
    registerPushToken(token: string, preferences?: NotificationPreferences) {
      registrations.push({
        token,
        preferencesProvided: arguments.length >= 2 && preferences !== undefined,
        preferences,
      });
    },
    async unregisterPushToken() {},
    getLastServerInfoMessage() {
      return serverInfo;
    },
    subscribeConnectionStatus(listener: (state: ConnectionState) => void) {
      connectionListeners.add(listener);
      return () => {
        connectionListeners.delete(listener);
      };
    },
    on(type: "status", handler: (message: SessionOutboundMessage) => void) {
      if (type === "status") {
        statusListeners.add(handler);
      }
      return () => {
        statusListeners.delete(handler);
      };
    },
  };

  return {
    client,
    registrations,
    setConnected(nextConnected: boolean) {
      connected = nextConnected;
      const state: ConnectionState = nextConnected
        ? { status: "connected" }
        : { status: "disconnected" };
      for (const listener of connectionListeners) {
        listener(state);
      }
    },
    emitServerInfo(nextFeatures?: ServerInfoStatusPayload["features"]) {
      serverInfo = {
        status: "server_info",
        serverId: "srv-test",
        hostname: "test-host",
        version: "0.18.0",
        ...(nextFeatures ? { features: nextFeatures } : {}),
      };
      const message: Extract<SessionOutboundMessage, { type: "status" }> = {
        type: "status",
        payload: serverInfo,
      };
      for (const listener of statusListeners) {
        listener(message);
      }
    },
  };
}

function makeSettingsEnv(initialNotifications?: NotificationPreferences): {
  queryClient: QueryClient;
  settingsDeps: SettingsDeps;
} {
  const queryClient = new QueryClient();
  const settings: AppSettings = {
    ...DEFAULT_CLIENT_SETTINGS,
    ...(initialNotifications ? { notifications: initialNotifications } : {}),
  };
  queryClient.setQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY, settings);
  const settingsDeps: SettingsDeps = {
    storage: createInMemoryKeyValueStorage(),
    desktop: createFakeDesktopBridge(),
  };
  return { queryClient, settingsDeps };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function mockExpoTokenEnvironment(
  os: "ios" | "android" = "ios",
  projectId: string | null = "test-project",
) {
  const storage = createInMemoryKeyValueStorage();
  const constants = { easConfig: { projectId } };
  const notifications = {
    PermissionStatus: { GRANTED: "granted" },
    AndroidImportance: { DEFAULT: 3 },
    getPermissionsAsync: vi.fn().mockResolvedValue({ status: "granted" }),
    setNotificationChannelAsync: vi.fn().mockResolvedValue(undefined),
    getDevicePushTokenAsync: vi.fn().mockResolvedValue({ type: "ios", data: "test-device-token" }),
    getExpoPushTokenAsync: vi.fn().mockResolvedValue({ data: "fresh-expo-token" }),
  };
  vi.doMock("@react-native-async-storage/async-storage", () => ({ default: storage }));
  vi.doMock("expo-constants", () => ({ default: constants }));
  vi.doMock("react-native", () => ({ Platform: { OS: os } }));
  vi.doMock("expo-notifications", () => notifications);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  return { storage, notifications, constants, report: vi.fn(), warn };
}

const TEST_TOKEN_STORAGE_KEY = "@paseo:expo-push-token:srv-test";

describe("Expo token lookup diagnostics", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.doUnmock("@react-native-async-storage/async-storage");
    vi.doUnmock("expo-constants");
    vi.doUnmock("react-native");
    vi.doUnmock("expo-notifications");
    vi.resetModules();
  });

  it("clears a cached token if iOS permission is denied, without calling either push SDK step", async () => {
    const { storage, notifications, report } = mockExpoTokenEnvironment();
    await storage.setItem(TEST_TOKEN_STORAGE_KEY, "cached-expo-token");
    const { resolveExpoPushToken } = await import("./expo-token");
    notifications.getPermissionsAsync.mockResolvedValueOnce({
      status: "denied",
      canAskAgain: false,
    });
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBeNull();
    await expect(storage.getItem(TEST_TOKEN_STORAGE_KEY)).resolves.toBeNull();
    expect(report).toHaveBeenLastCalledWith({ kind: "permissionsOff" });
    expect(notifications.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it("keeps APNs pending past the diagnostic threshold and reports signing only after an explicit rejection", async () => {
    const { notifications, report, warn } = mockExpoTokenEnvironment();
    const { resolveExpoPushToken } = await import("./expo-token");
    vi.useFakeTimers();
    const started = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<never>();
    notifications.getDevicePushTokenAsync.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    const result = resolveExpoPushToken("srv-test", report);
    await started.promise;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(report.mock.calls.flat()).toEqual([
      { kind: "checking", stage: "iOS" },
      { kind: "checking", stage: "APNs" },
    ]);
    expect(notifications.getDevicePushTokenAsync).toHaveBeenCalledTimes(1);
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[PushNotifications] APNs device registration still pending",
    );
    warn.mockClear();

    pending.reject(new Error("no valid aps-environment entitlement; private details"));
    await expect(result).resolves.toBeNull();
    expect(report).toHaveBeenLastCalledWith({ kind: "entitlementRejected" });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[PushNotifications] iOS rejected the app's aps-environment entitlement",
    );
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it("does not return a cached token after an SDK rejection or surface the raw error", async () => {
    const { storage, notifications, report, warn } = mockExpoTokenEnvironment();
    await storage.setItem(TEST_TOKEN_STORAGE_KEY, "cached-expo-token");
    const { resolveExpoPushToken } = await import("./expo-token");
    notifications.getDevicePushTokenAsync.mockRejectedValueOnce(new Error("private native error"));
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBeNull();
    expect(report).toHaveBeenLastCalledWith({ kind: "failed", stage: "APNs" });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[PushNotifications] Token lookup failed at",
      "APNs",
    );
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    warn.mockClear();
    report.mockClear();

    notifications.getExpoPushTokenAsync.mockRejectedValueOnce(new Error("private response body"));
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBeNull();
    expect(report.mock.calls.flat()).toEqual([
      { kind: "checking", stage: "iOS" },
      { kind: "checking", stage: "APNs" },
      { kind: "checking", stage: "Expo" },
      { kind: "failed", stage: "Expo" },
    ]);
    expect(notifications.getExpoPushTokenAsync).toHaveBeenCalledExactlyOnceWith({
      projectId: "test-project",
      devicePushToken: { type: "ios", data: "test-device-token" },
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      "[PushNotifications] Token lookup failed at",
      "Expo",
    );
    await expect(storage.getItem(TEST_TOKEN_STORAGE_KEY)).resolves.toBe("cached-expo-token");
  });

  it("uses the cached token only for the existing missing-project and empty-response fallbacks", async () => {
    const { storage, notifications, constants, report } = mockExpoTokenEnvironment("ios", null);
    await storage.setItem(TEST_TOKEN_STORAGE_KEY, "cached-expo-token");
    const { resolveExpoPushToken } = await import("./expo-token");
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBe("cached-expo-token");
    expect(notifications.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(report).toHaveBeenLastCalledWith({ kind: "failed", stage: "Expo" });

    constants.easConfig.projectId = "test-project";
    notifications.getExpoPushTokenAsync.mockResolvedValueOnce({ data: " " });
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBe("cached-expo-token");
    expect(report).toHaveBeenLastCalledWith({ kind: "failed", stage: "Expo" });
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBe("fresh-expo-token");
    await expect(storage.getItem(TEST_TOKEN_STORAGE_KEY)).resolves.toBe("fresh-expo-token");
  });

  it("keeps Android channel setup and Expo's original SDK options without a separate native token lookup", async () => {
    const { storage, notifications, report } = mockExpoTokenEnvironment("android");
    const { resolveExpoPushToken } = await import("./expo-token");
    await expect(resolveExpoPushToken("srv-test", report)).resolves.toBe("fresh-expo-token");
    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledExactlyOnceWith("default", {
      name: "default",
      importance: 3,
    });
    expect(notifications.setNotificationChannelAsync).toHaveBeenCalledBefore(
      notifications.getExpoPushTokenAsync,
    );
    expect(notifications.getDevicePushTokenAsync).not.toHaveBeenCalled();
    expect(notifications.getExpoPushTokenAsync).toHaveBeenCalledExactlyOnceWith({
      projectId: "test-project",
    });
    await expect(storage.getItem(TEST_TOKEN_STORAGE_KEY)).resolves.toBe("fresh-expo-token");
  });
});

describe("push registration status", () => {
  it("keeps only allowlisted diagnostic fields and rejects unrecognized values", () => {
    const tracked = trackPushRegistration("privacy-test");
    const readStatus = () => getPushRegistrationSnapshot().get("privacy-test")?.status;
    try {
      const unsafe = {
        kind: "checking" as const,
        stage: "Expo" as const,
        token: "private-token",
        errorBody: "private-error-body",
        deviceToken: "private-device-token",
        projectId: "private-project-id",
      };
      tracked.report(unsafe);
      expect(readStatus()).toEqual({ kind: "checking", stage: "Expo" });
      tracked.report({
        kind: "failed",
        stage: unsafe.errorBody,
      } as unknown as PushRegistrationStatus);
      expect(readStatus()).toEqual({ kind: "failed", stage: "Paseo" });
      tracked.report({ kind: unsafe.token } as unknown as PushRegistrationStatus);
      expect(readStatus()).toEqual({ kind: "failed", stage: "Paseo" });
    } finally {
      tracked.dispose();
    }
  });

  it("distinguishes a host call from acknowledgement and keeps status only for the current session", async () => {
    const fake = createFakePushClient({ isConnected: false });
    const { queryClient, settingsDeps } = makeSettingsEnv();
    const first = trackPushRegistration("srv-test");
    const anotherHost = trackPushRegistration("other-host");
    const current = trackPushRegistration("srv-test");
    first.report({ kind: "failed", stage: "Paseo" });
    first.dispose();
    const readStatus = () => getPushRegistrationSnapshot().get("srv-test")?.status;
    expect(readStatus()).toEqual({ kind: "idle" });
    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "synthetic-token",
      onRegistrationStatus: current.report,
    });
    try {
      await flushMicrotasks();
      expect(readStatus()).toEqual({ kind: "waitingHost" });
      expect(fake.registrations).toHaveLength(0);
      fake.setConnected(true);
      expect(fake.registrations).toHaveLength(1);
      expect(readStatus()).toEqual({ kind: "hostRequested" });
      fake.setConnected(false);
      expect(readStatus()).toEqual({ kind: "waitingHost" });
      expect(getPushRegistrationSnapshot().get("other-host")?.status).toEqual({
        kind: "idle",
      });
    } finally {
      stop();
      current.dispose();
      anotherHost.dispose();
    }
    expect(readStatus()).toBeUndefined();
  });

  it("ignores a late native result and an already-queued foreground callback after unmount", async () => {
    const fake = createFakePushClient();
    const { queryClient, settingsDeps } = makeSettingsEnv();
    const old = trackPushRegistration("srv-test");
    const other = trackPushRegistration("other-host");
    const pending = Promise.withResolvers<string>();
    const resolveToken = vi.fn(
      async (_serverId: string, report: (value: PushRegistrationStatus) => void) => {
        report({ kind: "checking", stage: "APNs" });
        const result = await pending.promise;
        report({ kind: "checking", stage: "Expo" });
        return result;
      },
    );
    let queuedForeground = () => {};
    const unsubscribe = vi.fn();
    const stopOld = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken,
      onRegistrationStatus: old.report,
      subscribeForeground(listener) {
        queuedForeground = listener;
        return unsubscribe;
      },
    });
    stopOld();
    old.dispose();
    const next = trackPushRegistration("srv-test");
    try {
      next.report({ kind: "permissionsOff" });
      other.report({ kind: "checking", stage: "APNs" });
      queuedForeground();
      pending.resolve("late-synthetic-token");
      await flushMicrotasks();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      expect(resolveToken).toHaveBeenCalledTimes(1);
      expect(fake.registrations).toHaveLength(0);
      expect(getPushRegistrationSnapshot().get("srv-test")?.status).toEqual({
        kind: "permissionsOff",
      });
      expect(getPushRegistrationSnapshot().get("other-host")?.status).toEqual({
        kind: "checking",
        stage: "APNs",
      });
    } finally {
      next.dispose();
      other.dispose();
    }
  });

  it("reports a host call failure instead of a registration request", async () => {
    const fake = createFakePushClient();
    const { queryClient, settingsDeps } = makeSettingsEnv();
    const report = vi.fn();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const send = vi.spyOn(fake.client, "registerPushToken").mockImplementationOnce(() => {
      throw new Error("private request context");
    });
    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "synthetic-token",
      onRegistrationStatus: report,
    });
    try {
      await flushMicrotasks();
      expect(fake.registrations).toHaveLength(0);
      expect(report).toHaveBeenCalledExactlyOnceWith({ kind: "failed", stage: "Paseo" });
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        "[PushNotifications] Could not send registration to host",
      );
    } finally {
      stop();
      warn.mockRestore();
      send.mockRestore();
    }
  });
});

describe("startSubscription push notification preferences sync", () => {
  it("syncs the paused master setting instead of skipping registration", async () => {
    const fake = createFakePushClient({ pushNotificationPreferences: true });
    const paused = { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false };
    const { queryClient, settingsDeps } = makeSettingsEnv(paused);
    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "synthetic-token",
    });
    try {
      await flushMicrotasks();
      expect(fake.registrations).toEqual([
        { token: "synthetic-token", preferencesProvided: true, preferences: paused },
      ]);
    } finally {
      stop();
    }
  });
  it("sends current notification preferences on connect when pushNotificationPreferences is supported", async () => {
    const fake = createFakePushClient({
      isConnected: true,
      pushNotificationPreferences: true,
    });
    const { queryClient, settingsDeps } = makeSettingsEnv();

    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "ExponentPushToken[device-1]",
    });

    await flushMicrotasks();

    expect(fake.registrations).toEqual([
      {
        token: "ExponentPushToken[device-1]",
        preferencesProvided: true,
        preferences: DEFAULT_NOTIFICATION_PREFERENCES,
      },
    ]);

    stop();
  });

  it("re-syncs preferences immediately when AppSettings.notifications changes while connected", async () => {
    const fake = createFakePushClient({
      isConnected: true,
      pushNotificationPreferences: true,
    });
    const { queryClient, settingsDeps } = makeSettingsEnv();

    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "ExponentPushToken[device-1]",
    });

    await flushMicrotasks();
    expect(fake.registrations).toHaveLength(1);

    const updatedPreferences: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      events: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.events,
        agentFinished: true,
      },
      plugins: {
        enabled: true,
        muted: ["ci-watchdog"],
      },
    };

    await saveAppSettings({
      queryClient,
      deps: settingsDeps,
      updates: { notifications: updatedPreferences },
    });

    expect(fake.registrations).toHaveLength(2);
    expect(fake.registrations[1]).toEqual({
      token: "ExponentPushToken[device-1]",
      preferencesProvided: true,
      preferences: updatedPreferences,
    });

    stop();
  });

  it("omits preferences against older daemons without pushNotificationPreferences", async () => {
    const fake = createFakePushClient({
      isConnected: true,
      pushNotificationPreferences: undefined,
    });
    const { queryClient, settingsDeps } = makeSettingsEnv();

    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "ExponentPushToken[legacy-device]",
    });

    await flushMicrotasks();

    expect(fake.registrations).toEqual([
      {
        token: "ExponentPushToken[legacy-device]",
        preferencesProvided: false,
        preferences: undefined,
      },
    ]);

    await saveAppSettings({
      queryClient,
      deps: settingsDeps,
      updates: {
        notifications: {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          enabled: false,
        },
      },
    });

    for (const registration of fake.registrations) {
      expect(registration.preferencesProvided).toBe(false);
      expect(registration.preferences).toBeUndefined();
    }

    stop();
  });

  it("retries a failed token lookup on reconnect without logging the raw error", async () => {
    const fake = createFakePushClient({ isConnected: true });
    const { queryClient, settingsDeps } = makeSettingsEnv();
    const resolveToken = vi
      .fn()
      .mockRejectedValueOnce(new Error("private response body"))
      .mockResolvedValue("test-token");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken,
    });
    try {
      await flushMicrotasks();
      expect(fake.registrations).toHaveLength(0);
      expect(warn).toHaveBeenCalledExactlyOnceWith("[PushNotifications] Token lookup failed");

      fake.setConnected(false);
      fake.setConnected(true);
      await flushMicrotasks();
      expect(resolveToken).toHaveBeenCalledTimes(2);
      expect(fake.registrations).toHaveLength(1);
    } finally {
      stop();
      warn.mockRestore();
    }
  });

  it("retries a missing token on foreground without overlapping attempts", async () => {
    const fake = createFakePushClient({ isConnected: true });
    const { queryClient, settingsDeps } = makeSettingsEnv();
    const pending = Promise.withResolvers<string | null>();
    const resolveToken = vi
      .fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue("test-token");
    const foregroundListeners = new Set<() => void>();
    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken,
      subscribeForeground(listener) {
        foregroundListeners.add(listener);
        return () => {
          foregroundListeners.delete(listener);
        };
      },
    });
    const foreground = () => {
      for (const listener of foregroundListeners) listener();
    };
    foreground();
    fake.setConnected(false);
    fake.setConnected(true);
    expect(resolveToken).toHaveBeenCalledTimes(1);
    pending.resolve(null);
    await flushMicrotasks();
    expect(fake.registrations).toHaveLength(0);

    foreground();
    await flushMicrotasks();
    expect(resolveToken).toHaveBeenCalledTimes(2);
    expect(fake.registrations).toHaveLength(1);
    foreground();
    expect(resolveToken).toHaveBeenCalledTimes(2);
    stop();
    expect(foregroundListeners.size).toBe(0);
  });

  it("re-syncs preferences on reconnect and when server_info upgrades pushNotificationPreferences", async () => {
    const fake = createFakePushClient({
      isConnected: true,
      pushNotificationPreferences: false,
    });
    const { queryClient, settingsDeps } = makeSettingsEnv();

    const stop = startSubscription({
      client: fake.client,
      serverId: "srv-test",
      queryClient,
      settingsDeps,
      resolveToken: async () => "ExponentPushToken[upgrade-device]",
    });

    await flushMicrotasks();

    expect(fake.registrations).toEqual([
      {
        token: "ExponentPushToken[upgrade-device]",
        preferencesProvided: false,
        preferences: undefined,
      },
    ]);

    fake.emitServerInfo({ pushNotificationPreferences: true });

    expect(fake.registrations).toHaveLength(2);
    expect(fake.registrations[1]).toEqual({
      token: "ExponentPushToken[upgrade-device]",
      preferencesProvided: true,
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
    });

    fake.setConnected(false);
    fake.setConnected(true);

    expect(fake.registrations).toHaveLength(3);
    expect(fake.registrations[2]).toEqual({
      token: "ExponentPushToken[upgrade-device]",
      preferencesProvided: true,
      preferences: DEFAULT_NOTIFICATION_PREFERENCES,
    });

    stop();
  });
});
