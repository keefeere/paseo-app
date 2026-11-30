import { QueryClient } from "@tanstack/react-query";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import { describe, expect, it, vi } from "vitest";
import { APP_SETTINGS_QUERY_KEY, DEFAULT_CLIENT_SETTINGS } from "@/hooks/use-settings/storage";
import {
  createForegroundAttentionPresenter,
  deliverAgentAttentionOsNotification,
  deliverPluginOsNotification,
  deliverTerminalAttentionOsNotification,
  getCurrentNotificationPreferences,
  localizeNotificationBody,
  type NotificationBodyFallbackKey,
} from "./session-notifications";

function createNotificationRecorder() {
  const sent: Array<{ title: string; body?: string; data?: Record<string, unknown> }> = [];
  return {
    sent,
    sendNotification: async (payload: {
      title: string;
      body?: string;
      data?: Record<string, unknown>;
    }) => {
      sent.push(payload);
      return true;
    },
  };
}

function makeAgentAttentionParams(reason: "permission" | "error" | "finished", index = 1) {
  return {
    agentId: `agent-${reason}-${index}`,
    reason,
    timestamp: new Date(1_700_000_000_000 + index * 1000).toISOString(),
    notification: {
      title: `Agent ${reason}`,
      body: `Body for ${reason}`,
      data: {
        serverId: "srv-1",
        workspaceId: "ws-1",
        agentId: `agent-${reason}-${index}`,
        reason,
      },
    },
  };
}

function foregroundFixture(serverId = "srv-1", seenAgentAttention = new Map<string, number>()) {
  const state = {
    active: true,
    preferences: undefined as NotificationPreferences | undefined,
    session: {
      focusedAgentId: null as string | null,
      focusedTerminalId: null as string | null,
      agents: new Map<never, never>(),
    },
  };
  const dismiss = vi.fn();
  const show = vi.fn<Parameters<typeof createForegroundAttentionPresenter>[0]["show"]>(
    () => dismiss,
  );
  const presenter = createForegroundAttentionPresenter({
    serverId,
    canPresent: () => state.active,
    getSession: () => state.session,
    getHostLabel: () => (serverId === "srv-1" ? "KeeFNAS" : "Other host"),
    getPreferences: () => state.preferences,
    getLabel: (key) => key,
    seenAgentAttention,
    show,
  });
  return { presenter, show, dismiss, state };
}

const terminalAttention = {
  serverId: "srv-1",
  terminalId: "term-1",
  cwd: "/repo",
  reason: "needs_input" as const,
  title: "Daemon title",
  body: "zsh",
  shouldNotify: true,
};

describe("foreground attention toasts", () => {
  it("uses saved event switches and only the daemon-selected live events without a push dependency", () => {
    const { presenter, show, state } = foregroundFixture();
    const agent = (reason: "permission" | "error" | "finished", shouldNotify = true) => ({
      ...makeAgentAttentionParams(reason),
      shouldNotify,
    });
    presenter.agent(agent("permission"));
    state.preferences = DEFAULT_NOTIFICATION_PREFERENCES;
    presenter.agent(agent("permission", false));
    presenter.agent(agent("finished"));
    presenter.terminal({ ...terminalAttention, reason: "finished" });
    presenter.terminal({ ...terminalAttention, shouldNotify: false });
    expect(show).not.toHaveBeenCalled();

    presenter.agent(agent("permission"));
    presenter.agent(agent("error"));
    presenter.terminal(terminalAttention);
    state.preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false };
    presenter.agent({ ...agent("error"), agentId: "another-agent" });
    presenter.terminal(terminalAttention);
    state.preferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      events: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.events,
        agentFinished: true,
        terminalFinished: true,
      },
    };
    presenter.agent(agent("finished"));
    presenter.terminal({ ...terminalAttention, reason: "finished" });
    expect(show.mock.calls.map(([label, options]) => [label, options?.variant])).toEqual([
      ["agentPermission · KeeFNAS", "warning"],
      ["agentError · KeeFNAS", "error"],
      ["terminalNeedsInput · zsh · KeeFNAS", "warning"],
      ["agentFinished · KeeFNAS", "success"],
      ["terminalFinished · zsh · KeeFNAS", "success"],
    ]);
  });

  it("does not display on a focused target, inactive app, mismatched host, or disposed session", () => {
    const { presenter, show, dismiss, state } = foregroundFixture();
    state.preferences = DEFAULT_NOTIFICATION_PREFERENCES;
    const agent = { ...makeAgentAttentionParams("permission"), shouldNotify: true };
    state.session.focusedAgentId = agent.agentId;
    state.session.focusedTerminalId = terminalAttention.terminalId;
    presenter.agent(agent);
    presenter.terminal(terminalAttention);
    state.session.focusedAgentId = null;
    state.session.focusedTerminalId = null;
    state.active = false;
    presenter.agent(agent);
    presenter.terminal(terminalAttention);
    state.active = true;
    presenter.terminal({ ...terminalAttention, serverId: "different-host" });
    expect(show).not.toHaveBeenCalled();

    presenter.terminal(terminalAttention);
    presenter.dismiss();
    presenter.dispose();
    presenter.agent(agent);
    presenter.terminal(terminalAttention);
    expect(show).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it("deduplicates repeated agent attention for one host without dropping another host's event", () => {
    const seen = new Map<string, number>();
    const first = foregroundFixture("srv-1", seen);
    const second = foregroundFixture("srv-2", seen);
    first.state.preferences = DEFAULT_NOTIFICATION_PREFERENCES;
    second.state.preferences = DEFAULT_NOTIFICATION_PREFERENCES;
    const agent = { ...makeAgentAttentionParams("permission"), shouldNotify: true };
    first.presenter.agent(agent);
    first.presenter.agent(agent);
    first.presenter.agent({ ...agent, timestamp: "invalid" });
    second.presenter.agent(agent);
    expect(first.show).toHaveBeenCalledExactlyOnceWith(
      "agentPermission · KeeFNAS",
      expect.anything(),
    );
    expect(second.show).toHaveBeenCalledExactlyOnceWith(
      "agentPermission · Other host",
      expect.anything(),
    );
  });

  it("delivers local system notifications with tap target data and skips duplicate toast", async () => {
    const recorder = createNotificationRecorder();
    const dismiss = vi.fn();
    const show = vi.fn<Parameters<typeof createForegroundAttentionPresenter>[0]["show"]>(
      () => dismiss,
    );
    const presenter = createForegroundAttentionPresenter({
      serverId: "srv-1",
      canPresent: () => true,
      getSession: () => ({
        focusedAgentId: null,
        focusedTerminalId: null,
        agents: new Map([
          ["agent-permission-1", { title: "Fix build", workspaceId: "ws-1" } as unknown as never],
        ]),
      }),
      getHostLabel: () => "KeeFNAS",
      getPreferences: () => DEFAULT_NOTIFICATION_PREFERENCES,
      getLabel: (key) => key,
      seenAgentAttention: new Map(),
      show,
      sendSystemNotification: recorder.sendNotification,
    });

    presenter.agent({ ...makeAgentAttentionParams("permission"), shouldNotify: true });
    presenter.terminal({ ...terminalAttention, workspaceId: "ws-term" });
    await Promise.resolve();
    await Promise.resolve();

    expect(show).not.toHaveBeenCalled();
    expect(recorder.sent).toEqual([
      {
        title: "agentPermission · Fix build",
        body: "Body for permission · KeeFNAS",
        data: {
          serverId: "srv-1",
          agentId: "agent-permission-1",
          reason: "permission",
          workspaceId: "ws-1",
        },
      },
      {
        title: "terminalNeedsInput · KeeFNAS",
        body: "zsh",
        data: {
          serverId: "srv-1",
          terminalId: "term-1",
          cwd: "/repo",
          workspaceId: "ws-term",
        },
      },
    ]);
  });

  it("falls back to toast when system notification is unavailable, unless disposed or inactive", async () => {
    const state = { active: true };
    const show = vi.fn<Parameters<typeof createForegroundAttentionPresenter>[0]["show"]>(() =>
      vi.fn(),
    );
    let resolvePending!: (value: boolean) => void;
    const sendSystemNotification = vi
      .fn()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("denied"))
      .mockImplementationOnce(
        () =>
          new Promise<boolean>((resolve) => {
            resolvePending = resolve;
          }),
      );
    const presenter = createForegroundAttentionPresenter({
      serverId: "srv-1",
      canPresent: () => state.active,
      getSession: () => ({
        focusedAgentId: null,
        focusedTerminalId: null,
        agents: new Map(),
      }),
      getHostLabel: () => "KeeFNAS",
      getPreferences: () => DEFAULT_NOTIFICATION_PREFERENCES,
      getLabel: (key) => key,
      seenAgentAttention: new Map(),
      show,
      sendSystemNotification,
    });

    presenter.agent({ ...makeAgentAttentionParams("permission", 1), shouldNotify: true });
    presenter.agent({ ...makeAgentAttentionParams("error", 2), shouldNotify: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(show).toHaveBeenCalledTimes(2);

    presenter.terminal(terminalAttention);
    state.active = false;
    resolvePending(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("localizes known English fallback notification bodies and ACP question suffixes", async () => {
    const translations: Record<NotificationBodyFallbackKey, string> = {
      agentQuestion: "В агента є запитання.",
      permissionRequested: "Запит на дозвіл.",
      encounteredError: "Виникла помилка.",
      finishedWorking: "Роботу завершено.",
    };
    const translate = (key: NotificationBodyFallbackKey) => translations[key];

    expect(localizeNotificationBody("Що ти побачив? - The agent has a question.", translate)).toBe(
      "Що ти побачив? - В агента є запитання.",
    );
    expect(localizeNotificationBody("The agent has a question.", translate)).toBe(
      "В агента є запитання.",
    );
    expect(localizeNotificationBody("Permission requested.", translate)).toBe("Запит на дозвіл.");
    expect(localizeNotificationBody("Encountered an error.", translate)).toBe("Виникла помилка.");
    expect(localizeNotificationBody("Finished working.", translate)).toBe("Роботу завершено.");
    expect(localizeNotificationBody("Custom assistant summary", translate)).toBe(
      "Custom assistant summary",
    );

    const recorder = createNotificationRecorder();
    const presenter = createForegroundAttentionPresenter({
      serverId: "srv-1",
      canPresent: () => true,
      getSession: () => ({
        focusedAgentId: null,
        focusedTerminalId: null,
        agents: new Map(),
      }),
      getHostLabel: () => "KeeFNAS",
      getPreferences: () => DEFAULT_NOTIFICATION_PREFERENCES,
      getLabel: (key) => key,
      getFallbackBody: translate,
      seenAgentAttention: new Map(),
      show: vi.fn(() => vi.fn()),
      sendSystemNotification: recorder.sendNotification,
    });

    const permissionPayload = makeAgentAttentionParams("permission", 10);
    permissionPayload.notification.body = "Що ти побачив? - The agent has a question.";
    presenter.agent({ ...permissionPayload, shouldNotify: true });
    await Promise.resolve();

    expect(recorder.sent[0]?.body).toBe("Що ти побачив? - В агента є запитання. · KeeFNAS");
  });
});

describe("session OS notification filtering", () => {
  it("normalizes notification preferences from query cache or falls back to defaults", () => {
    const emptyClient = new QueryClient();
    expect(getCurrentNotificationPreferences(emptyClient)).toEqual(
      DEFAULT_NOTIFICATION_PREFERENCES,
    );

    const populatedClient = new QueryClient();
    const custom: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      events: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.events,
        agentFinished: true,
      },
    };
    populatedClient.setQueryData(APP_SETTINGS_QUERY_KEY, {
      ...DEFAULT_CLIENT_SETTINGS,
      notifications: custom,
    });
    expect(getCurrentNotificationPreferences(populatedClient)).toEqual(custom);
  });

  it("with default preferences, notifies on permission, error, and terminalNeedsInput, and skips finished and terminalFinished", () => {
    const recorder = createNotificationRecorder();
    const attentionNotified = new Map<string, number>();
    const preferences = DEFAULT_NOTIFICATION_PREFERENCES;

    expect(
      deliverAgentAttentionOsNotification({
        serverId: "srv-1",
        params: makeAgentAttentionParams("permission", 1),
        isActivelyVisible: false,
        session: undefined,
        attentionNotified,
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(
      deliverAgentAttentionOsNotification({
        serverId: "srv-1",
        params: makeAgentAttentionParams("error", 2),
        isActivelyVisible: false,
        session: undefined,
        attentionNotified,
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(
      deliverAgentAttentionOsNotification({
        serverId: "srv-1",
        params: makeAgentAttentionParams("finished", 3),
        isActivelyVisible: false,
        session: undefined,
        attentionNotified,
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);

    expect(
      deliverTerminalAttentionOsNotification({
        serverId: "srv-1",
        payload: {
          serverId: "srv-1",
          terminalId: "term-1",
          cwd: "/repo",
          workspaceId: "ws-1",
          reason: "needs_input",
          title: "Terminal waiting for input",
          body: "zsh",
          shouldNotify: true,
        },
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(
      deliverTerminalAttentionOsNotification({
        serverId: "srv-1",
        payload: {
          serverId: "srv-1",
          terminalId: "term-1",
          cwd: "/repo",
          workspaceId: "ws-1",
          reason: "finished",
          title: "Command finished",
          body: "zsh",
          shouldNotify: true,
        },
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);

    expect(recorder.sent.map((item) => item.title)).toEqual([
      "Agent permission",
      "Agent error",
      "Terminal waiting for input",
    ]);
  });

  it("delivers finished notifications when agentFinished and terminalFinished are enabled", () => {
    const recorder = createNotificationRecorder();
    const attentionNotified = new Map<string, number>();
    const preferences: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      events: {
        ...DEFAULT_NOTIFICATION_PREFERENCES.events,
        agentFinished: true,
        terminalFinished: true,
      },
    };

    expect(
      deliverAgentAttentionOsNotification({
        serverId: "srv-1",
        params: makeAgentAttentionParams("finished", 1),
        isActivelyVisible: false,
        session: undefined,
        attentionNotified,
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(
      deliverTerminalAttentionOsNotification({
        serverId: "srv-1",
        payload: {
          serverId: "srv-1",
          terminalId: "term-1",
          cwd: "/repo",
          workspaceId: "ws-1",
          reason: "finished",
          title: "Command finished",
          body: "zsh",
          shouldNotify: true,
        },
        preferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(recorder.sent.map((item) => item.title)).toEqual(["Agent finished", "Command finished"]);
  });

  it("blocks all agent and terminal notifications when master enabled is false", () => {
    const recorder = createNotificationRecorder();
    const attentionNotified = new Map<string, number>();
    const preferences: NotificationPreferences = {
      enabled: false,
      events: {
        agentPermission: true,
        agentError: true,
        agentFinished: true,
        terminalNeedsInput: true,
        terminalFinished: true,
      },
      plugins: {
        enabled: true,
        muted: [],
      },
    };

    for (const reason of ["permission", "error", "finished"] as const) {
      expect(
        deliverAgentAttentionOsNotification({
          serverId: "srv-1",
          params: makeAgentAttentionParams(reason),
          isActivelyVisible: false,
          session: undefined,
          attentionNotified,
          preferences,
          sendNotification: recorder.sendNotification,
        }),
      ).toBe(false);
    }

    for (const reason of ["needs_input", "finished"] as const) {
      expect(
        deliverTerminalAttentionOsNotification({
          serverId: "srv-1",
          payload: {
            serverId: "srv-1",
            terminalId: "term-1",
            cwd: "/repo",
            workspaceId: "ws-1",
            reason,
            title: `Terminal ${reason}`,
            body: "zsh",
            shouldNotify: true,
          },
          preferences,
          sendNotification: recorder.sendNotification,
        }),
      ).toBe(false);
    }

    expect(recorder.sent).toEqual([]);
  });

  it("filters plugin.notification OS notifications across master, plugin switch, per-plugin mute, and all-builtins-off combinations", () => {
    const recorder = createNotificationRecorder();
    const basePayload = {
      serverId: "srv-1",
      pluginId: "ci-alerts",
      notificationId: "notif-1",
      title: "Build failed",
      body: "Check logs",
      open: { type: "screen" as const, screenId: "report", params: { buildId: "42" } },
      data: { buildId: 42 },
      shouldNotify: true,
    };

    // shouldNotify: false -> not delivered
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: { ...basePayload, shouldNotify: false },
        preferences: DEFAULT_NOTIFICATION_PREFERENCES,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);

    // Master off -> blocks plugin notification
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: basePayload,
        preferences: { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false },
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);

    // Plugins switch off -> blocks plugin notification
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: basePayload,
        preferences: {
          ...DEFAULT_NOTIFICATION_PREFERENCES,
          plugins: { enabled: false, muted: [] },
        },
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);

    // Per-plugin mute -> blocks muted plugin while allowing unmuted plugin
    const mutedPreferences: NotificationPreferences = {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      plugins: {
        enabled: true,
        muted: ["ci-alerts"],
      },
    };
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: basePayload,
        preferences: mutedPreferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(false);
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: { ...basePayload, pluginId: "deploy-watch", notificationId: "notif-2" },
        preferences: mutedPreferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    // All built-in events off + plugins on -> delivers plugin notification
    const onlyPluginsPreferences: NotificationPreferences = {
      enabled: true,
      events: {
        agentPermission: false,
        agentError: false,
        agentFinished: false,
        terminalNeedsInput: false,
        terminalFinished: false,
      },
      plugins: {
        enabled: true,
        muted: [],
      },
    };
    expect(
      deliverPluginOsNotification({
        serverId: "srv-1",
        payload: basePayload,
        preferences: onlyPluginsPreferences,
        sendNotification: recorder.sendNotification,
      }),
    ).toBe(true);

    expect(recorder.sent).toEqual([
      {
        title: "Build failed",
        body: "Check logs",
        data: {
          kind: "plugin",
          serverId: "srv-1",
          pluginId: "deploy-watch",
          notificationId: "notif-2",
          open: { type: "screen", screenId: "report", params: { buildId: "42" } },
          data: { buildId: 42 },
        },
      },
      {
        title: "Build failed",
        body: "Check logs",
        data: {
          kind: "plugin",
          serverId: "srv-1",
          pluginId: "ci-alerts",
          notificationId: "notif-1",
          open: { type: "screen", screenId: "report", params: { buildId: "42" } },
          data: { buildId: 42 },
        },
      },
    ]);
  });
});
