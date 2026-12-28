import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import { createForegroundAttention } from "./foreground-attention";
import { localAttention } from "./local-attention.ios";
import {
  shouldPresentLocalAttention,
  parseNotificationOpenTarget,
} from "@/notification-open/model";
import * as Notifications from "expo-notifications";

vi.mock("expo-notifications", () => ({
  PermissionStatus: { GRANTED: "granted" },
  getPermissionsAsync: vi.fn(async () => ({ status: "granted" })),
  scheduleNotificationAsync: vi.fn(async () => "notification-1"),
}));

const agent = {
  type: "agent_attention_required",
  payload: {
    agentId: "a",
    reason: "permission",
    timestamp: "2026-01-01T00:00:00Z",
    shouldNotify: true,
    notification: {
      title: "Permission",
      body: "Allow shell?",
      data: { serverId: "host", workspaceId: "ws", agentId: "a", reason: "permission" },
    },
  },
} as const;
const terminal = {
  type: "terminal_attention_required",
  payload: {
    serverId: "host",
    terminalId: "t",
    workspaceId: "ws",
    cwd: "/private",
    title: "Input",
    body: "compile",
    shouldNotify: true,
    reason: "needs_input",
  },
} as const;
function setup() {
  const state = {
    active: true,
    preferences: DEFAULT_NOTIFICATION_PREFERENCES as NotificationPreferences | undefined,
    focusedAgentId: null as string | null,
    focusedTerminalId: null as string | null,
  };
  const dismiss = vi.fn();
  const show = vi.fn(() => dismiss);
  const schedule = vi.fn(async () => {});
  const hasPermission = vi.fn(async () => true);
  const seen = new Map<string, number>();
  const create = () =>
    createForegroundAttention({
      serverId: "host",
      canPresent: () => state.active,
      getSession: () => ({ ...state, agents: new Map() }),
      getPreferences: () => state.preferences,
      getHostLabel: () => "Laptop",
      label: (key) => key,
      show,
      seen,
      local: { hasPermission, schedule },
    });
  return { state, show, schedule, hasPermission, dismiss, create, ...create() };
}

describe("iOS foreground attention", () => {
  it("schedules immediate, audible, tappable iOS notifications without a push token", async () => {
    expect(await localAttention.hasPermission()).toBe(true);
    await localAttention.schedule({
      title: "Permission",
      body: "Allow shell?",
      data: { serverId: "host", agentId: "a" },
    });
    const [request] = vi.mocked(Notifications.scheduleNotificationAsync).mock.calls[0];
    expect(request.trigger).toBeNull();
    expect(request.content).toMatchObject({
      title: "Permission",
      body: "Allow shell?",
      sound: true,
    });
    expect(shouldPresentLocalAttention(request.trigger, request.content.data)).toBe(true);
    expect(parseNotificationOpenTarget(request.content.data)).toEqual({
      kind: "agent",
      serverId: "host",
      agentId: "a",
    });
  });
  it("rechecks privacy after waiting for permission", async () => {
    const h = setup();
    const pending = h.present(agent);
    h.state.preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, hidePreviews: true };
    await pending;
    expect(h.schedule).toHaveBeenCalledWith(expect.objectContaining({ body: undefined }));
  });
  it("routes selected agent and terminal events and ignores duplicate agent attention after reconnect", async () => {
    const h = setup();
    await h.present(agent);
    await h.create().present(agent);
    await h.present(terminal);
    expect(h.schedule.mock.calls).toEqual([
      [
        {
          title: "agentPermission",
          body: "Allow shell? · Laptop",
          data: { serverId: "host", agentId: "a", workspaceId: "ws", reason: "permission" },
        },
      ],
      [
        {
          title: "terminalNeedsInput · Laptop",
          body: "compile",
          data: { serverId: "host", terminalId: "t", workspaceId: "ws" },
        },
      ],
    ]);
    expect(h.show).not.toHaveBeenCalled();
  });
  it("suppresses focused, disabled, unselected, foreign and inactive events", async () => {
    const h = setup();
    await h.present({ ...agent, payload: { ...agent.payload, shouldNotify: false } });
    await h.present({ ...terminal, payload: { ...terminal.payload, serverId: "another" } });
    await h.present({ ...terminal, payload: { ...terminal.payload, reason: "finished" } });
    h.state.active = false;
    await h.present(agent);
    h.state.active = true;
    h.state.focusedAgentId = "a";
    h.state.focusedTerminalId = "t";
    await h.present(agent);
    await h.present(terminal);
    h.state.focusedAgentId = null;
    h.state.preferences = undefined;
    await h.present(agent);
    h.state.preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, enabled: false };
    await h.present(agent);
    expect(h.hasPermission).not.toHaveBeenCalled();
    expect(h.show).not.toHaveBeenCalled();
  });
  it("doesn't expose previews or paths when disabled", async () => {
    const h = setup();
    h.state.preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES, hidePreviews: true };
    await h.present(agent);
    await h.present(terminal);
    expect(h.schedule).toHaveBeenCalledWith({
      title: "agentPermission",
      data: { serverId: "host", agentId: "a", workspaceId: "ws", reason: "permission" },
    });
    expect(h.schedule).toHaveBeenCalledWith({
      title: "terminalNeedsInput",
      data: { serverId: "host", terminalId: "t", workspaceId: "ws" },
    });
  });
  it("falls back to a dismissible toast only on denied or failed system delivery", async () => {
    const h = setup();
    h.hasPermission.mockResolvedValueOnce(false);
    await h.present(agent);
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.show).toHaveBeenCalledOnce();
    h.dismissCurrent();
    expect(h.dismiss).toHaveBeenCalledOnce();
    h.schedule.mockRejectedValueOnce(new Error("not available"));
    await h.present(terminal);
    expect(h.show).toHaveBeenCalledTimes(2);
  });
  it("invalidates pending presentation on blur, disconnect or focus change", async () => {
    const h = setup();
    const pending = h.present(agent);
    h.dismissCurrent();
    await pending;
    const focused = h.present(terminal);
    h.state.focusedTerminalId = "t";
    await focused;
    expect(h.schedule).not.toHaveBeenCalled();
    expect(h.show).not.toHaveBeenCalled();
  });
});
