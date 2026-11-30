import {
  buildAgentAttentionNotificationPayload,
  type AgentAttentionNotificationPayload,
  type AgentAttentionReason,
  type NotificationPermissionRequest,
} from "@getpaseo/protocol/agent-attention-notification";
import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import {
  normalizeNotificationPreferences,
  shouldDeliverNotification,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import type { QueryClient } from "@tanstack/react-query";
import type { ToastApi, ToastVariant } from "@/components/toast-host";
import { APP_SETTINGS_QUERY_KEY, type AppSettings } from "@/hooks/use-settings/storage";
import type { SessionState } from "@/stores/session-store";
import type { StreamItem } from "@/types/stream";
import { getIsAppActivelyVisible } from "@/utils/app-visibility";

type AgentAttentionPayload = Extract<
  SessionOutboundMessage,
  { type: "agent_attention_required" }
>["payload"];

type TerminalAttentionPayload = Extract<
  SessionOutboundMessage,
  { type: "terminal_attention_required" }
>["payload"];

type PluginNotificationPayload = Extract<
  SessionOutboundMessage,
  { type: "plugin.notification" }
>["payload"];

export type OsNotificationSender = (payload: {
  title: string;
  body?: string;
  data?: Record<string, unknown>;
}) => Promise<boolean>;

export function getCurrentNotificationPreferences(
  queryClient: Pick<QueryClient, "getQueryData">,
): NotificationPreferences {
  return normalizeNotificationPreferences(
    queryClient.getQueryData<AppSettings>(APP_SETTINGS_QUERY_KEY)?.notifications,
  );
}

const findLatestAssistantMessageText = (items: StreamItem[]): string | null => {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item.kind === "assistant_message") {
      return item.text;
    }
  }
  return null;
};

const getLatestPermissionRequest = (
  session: SessionState | undefined,
  agentId: string,
): NotificationPermissionRequest | null => {
  if (!session) {
    return null;
  }

  let latest: NotificationPermissionRequest | null = null;
  for (const pending of session.pendingPermissions.values()) {
    if (pending.agentId === agentId) {
      latest = pending.request;
    }
  }
  if (latest) {
    return latest;
  }

  const agentPending = session.agents.get(agentId)?.pendingPermissions;
  if (agentPending && agentPending.length > 0) {
    return agentPending[agentPending.length - 1] as NotificationPermissionRequest;
  }

  return null;
};

interface AgentAttentionNotificationInput {
  notification?: AgentAttentionNotificationPayload;
  reason: AgentAttentionReason;
  serverId: string;
  workspaceId: string | undefined;
  agentId: string;
  assistantMessage: string | null;
  permissionRequest: NotificationPermissionRequest | null;
}

export function resolveAgentAttentionNotification(
  input: AgentAttentionNotificationInput,
): AgentAttentionNotificationPayload | null {
  if (input.notification) {
    return input.notification.data.workspaceId ? input.notification : null;
  }
  if (!input.workspaceId) {
    return null;
  }
  return buildAgentAttentionNotificationPayload({
    reason: input.reason,
    serverId: input.serverId,
    workspaceId: input.workspaceId,
    agentId: input.agentId,
    assistantMessage: input.reason === "finished" ? input.assistantMessage : null,
    permissionRequest: input.reason === "permission" ? input.permissionRequest : null,
  });
}

export type NotificationBodyFallbackKey =
  | "agentQuestion"
  | "permissionRequested"
  | "encounteredError"
  | "finishedWorking";

const KNOWN_NOTIFICATION_BODY_FALLBACKS: ReadonlyArray<{
  text: string;
  key: NotificationBodyFallbackKey;
}> = [
  { text: "The agent has a question.", key: "agentQuestion" },
  { text: "Permission requested.", key: "permissionRequested" },
  { text: "Encountered an error.", key: "encounteredError" },
  { text: "Finished working.", key: "finishedWorking" },
];

export function localizeNotificationBody(
  body: string | undefined,
  translate?: (key: NotificationBodyFallbackKey) => string,
): string | undefined {
  const trimmed = body?.trim();
  if (!trimmed || !translate) {
    return trimmed || undefined;
  }
  for (const entry of KNOWN_NOTIFICATION_BODY_FALLBACKS) {
    if (trimmed === entry.text) {
      return translate(entry.key);
    }
    const suffix = ` - ${entry.text}`;
    if (trimmed.endsWith(suffix)) {
      const prefix = trimmed.slice(0, -suffix.length).trimEnd();
      const translated = translate(entry.key);
      return prefix ? `${prefix} - ${translated}` : translated;
    }
  }
  return trimmed;
}

const AGENT_FOREGROUND_LABELS = {
  permission: "agentPermission",
  error: "agentError",
  finished: "agentFinished",
} as const;
const AGENT_FOREGROUND_VARIANTS = {
  permission: "warning",
  error: "error",
  finished: "success",
} as const;
const TERMINAL_FOREGROUND_LABELS = {
  needs_input: "terminalNeedsInput",
  finished: "terminalFinished",
} as const;

export function createForegroundAttentionPresenter(input: {
  serverId: string;
  canPresent: () => boolean;
  getSession: () =>
    | Pick<SessionState, "focusedAgentId" | "focusedTerminalId" | "agents">
    | undefined;
  getHostLabel: () => string | undefined;
  getPreferences: () => NotificationPreferences | undefined;
  getLabel: (key: keyof NotificationPreferences["events"]) => string;
  getFallbackBody?: (key: NotificationBodyFallbackKey) => string;
  seenAgentAttention: Map<string, number>;
  show: ToastApi["show"];
  sendSystemNotification?: OsNotificationSender;
}) {
  let disposed = false;
  let dismissCurrent: (() => void) | undefined;

  const dismiss = () => {
    dismissCurrent?.();
    dismissCurrent = undefined;
  };

  const showToast = (
    key: keyof NotificationPreferences["events"],
    variant: ToastVariant,
    name?: string,
  ) => {
    const label = [input.getLabel(key), name, input.getHostLabel()].filter(Boolean).join(" · ");
    dismissCurrent = input.show(label, {
      variant,
      durationMs: 5000,
      testID: "foreground-attention-toast",
    });
  };

  const present = (params: {
    key: keyof NotificationPreferences["events"];
    variant: ToastVariant;
    toastName?: string;
    title: string;
    body?: string;
    data: Record<string, unknown>;
  }) => {
    if (!input.sendSystemNotification) {
      showToast(params.key, params.variant, params.toastName);
      return;
    }
    void Promise.resolve(
      input.sendSystemNotification({
        title: params.title,
        body: params.body,
        data: params.data,
      }),
    )
      .then((delivered) => {
        if (!delivered && !disposed && input.canPresent()) {
          showToast(params.key, params.variant, params.toastName);
        }
        return undefined;
      })
      .catch(() => {
        if (!disposed && input.canPresent()) {
          showToast(params.key, params.variant, params.toastName);
        }
      });
  };

  const canDeliver = (event: Parameters<typeof shouldDeliverNotification>[1]) => {
    if (disposed || !input.canPresent()) return false;
    const preferences = input.getPreferences();
    return preferences !== undefined && shouldDeliverNotification(preferences, event);
  };

  return {
    agent(payload: AgentAttentionPayload) {
      if (!payload.shouldNotify || !canDeliver({ kind: "agent", reason: payload.reason })) return;
      const session = input.getSession();
      if (session?.focusedAgentId === payload.agentId) return;
      const timestamp = Date.parse(payload.timestamp);
      const key = JSON.stringify([input.serverId, payload.agentId, payload.reason]);
      if (
        !Number.isFinite(timestamp) ||
        timestamp <= (input.seenAgentAttention.get(key) ?? -Infinity)
      )
        return;
      input.seenAgentAttention.set(key, timestamp);
      const labelKey = AGENT_FOREGROUND_LABELS[payload.reason];
      const agent = session?.agents.get(payload.agentId);
      const agentTitle = agent?.title ?? undefined;
      const hostLabel = input.getHostLabel();
      const workspaceId = payload.notification?.data.workspaceId ?? agent?.workspaceId;
      const localizedBody = localizeNotificationBody(
        payload.notification?.body,
        input.getFallbackBody,
      );
      const body = [localizedBody, hostLabel].filter(Boolean).join(" · ") || undefined;
      present({
        key: labelKey,
        variant: AGENT_FOREGROUND_VARIANTS[payload.reason],
        toastName: agentTitle,
        title: [input.getLabel(labelKey), agentTitle].filter(Boolean).join(" · "),
        body,
        data: {
          serverId: input.serverId,
          agentId: payload.agentId,
          reason: payload.reason,
          ...(workspaceId ? { workspaceId } : {}),
        },
      });
    },
    terminal(payload: TerminalAttentionPayload) {
      if (
        !payload.shouldNotify ||
        (payload.serverId !== undefined && payload.serverId !== input.serverId) ||
        !canDeliver({ kind: "terminal", reason: payload.reason })
      )
        return;
      if (input.getSession()?.focusedTerminalId === payload.terminalId) return;
      const labelKey = TERMINAL_FOREGROUND_LABELS[payload.reason];
      const hostLabel = input.getHostLabel();
      present({
        key: labelKey,
        variant: payload.reason === "needs_input" ? "warning" : "success",
        toastName: payload.body,
        title: [input.getLabel(labelKey), hostLabel].filter(Boolean).join(" · "),
        body: payload.body?.trim() || payload.title?.trim() || undefined,
        data: {
          serverId: payload.serverId ?? input.serverId,
          terminalId: payload.terminalId,
          cwd: payload.cwd,
          ...(payload.workspaceId ? { workspaceId: payload.workspaceId } : {}),
        },
      });
    },
    dismiss,
    dispose() {
      disposed = true;
      dismiss();
    },
  };
}

export function deliverAgentAttentionOsNotification(input: {
  serverId: string;
  params: {
    agentId: string;
    reason: "finished" | "error" | "permission";
    timestamp: string;
    notification?: AgentAttentionNotificationPayload;
  };
  appState?: string;
  isActivelyVisible?: boolean;
  session: SessionState | undefined;
  attentionNotified: Map<string, number>;
  preferences: NotificationPreferences;
  getFallbackBody?: (key: NotificationBodyFallbackKey) => string;
  sendNotification: OsNotificationSender;
}): boolean {
  const attentionFocusedAgentId = input.session?.focusedAgentId ?? null;
  const isActivelyVisible =
    input.isActivelyVisible ?? getIsAppActivelyVisible(input.appState ?? "active");
  const isAwayFromAgent = !isActivelyVisible || attentionFocusedAgentId !== input.params.agentId;
  if (!isAwayFromAgent) {
    return false;
  }

  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "agent",
      reason: input.params.reason,
    })
  ) {
    return false;
  }

  const timestampMs = new Date(input.params.timestamp).getTime();
  const lastNotified = input.attentionNotified.get(input.params.agentId);
  if (lastNotified && lastNotified >= timestampMs) {
    return false;
  }
  input.attentionNotified.set(input.params.agentId, timestampMs);

  const head = input.session?.agentStreamHead.get(input.params.agentId) ?? [];
  const tail = input.session?.agentStreamTail.get(input.params.agentId) ?? [];
  const assistantMessage =
    findLatestAssistantMessageText(head) ?? findLatestAssistantMessageText(tail);
  const permissionRequest = getLatestPermissionRequest(input.session, input.params.agentId);
  const workspaceId = input.session?.agents?.get(input.params.agentId)?.workspaceId;

  const notification = resolveAgentAttentionNotification({
    notification: input.params.notification,
    reason: input.params.reason,
    serverId: input.serverId,
    workspaceId,
    agentId: input.params.agentId,
    assistantMessage,
    permissionRequest,
  });
  if (!notification) {
    return false;
  }

  void input.sendNotification({
    title: notification.title,
    body: localizeNotificationBody(notification.body, input.getFallbackBody) ?? notification.body,
    data: notification.data,
  });
  return true;
}

export function deliverTerminalAttentionOsNotification(input: {
  serverId: string;
  payload: TerminalAttentionPayload;
  preferences: NotificationPreferences;
  sendNotification: OsNotificationSender;
}): boolean {
  if (!input.payload.shouldNotify) {
    return false;
  }
  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "terminal",
      reason: input.payload.reason,
    })
  ) {
    return false;
  }
  void input.sendNotification({
    title: input.payload.title,
    body: input.payload.body,
    data: {
      serverId: input.payload.serverId ?? input.serverId,
      terminalId: input.payload.terminalId,
      cwd: input.payload.cwd,
      ...(input.payload.workspaceId ? { workspaceId: input.payload.workspaceId } : {}),
    },
  });
  return true;
}

export function deliverPluginOsNotification(input: {
  serverId: string;
  payload: PluginNotificationPayload;
  preferences: NotificationPreferences;
  sendNotification: OsNotificationSender;
}): boolean {
  if (!input.payload.shouldNotify) {
    return false;
  }
  if (
    !shouldDeliverNotification(input.preferences, {
      kind: "plugin",
      pluginId: input.payload.pluginId,
    })
  ) {
    return false;
  }
  void input.sendNotification({
    title: input.payload.title,
    body: input.payload.body,
    data: {
      kind: "plugin",
      serverId: input.payload.serverId ?? input.serverId,
      pluginId: input.payload.pluginId,
      notificationId: input.payload.notificationId,
      ...(input.payload.open ? { open: input.payload.open } : {}),
      ...(input.payload.data ? { data: input.payload.data } : {}),
    },
  });
  return true;
}
