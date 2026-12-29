import type { SessionOutboundMessage } from "@getpaseo/protocol/messages";
import {
  shouldDeliverNotification,
  type NotificationPreferences,
} from "@getpaseo/protocol/notification-preferences";
import type { ToastApi } from "@/components/toast-host";
import type { SessionState } from "@/stores/session-store";
import { localizeNotificationBody } from "./session-notifications";

type Attention = Extract<
  SessionOutboundMessage,
  { type: "agent_attention_required" | "terminal_attention_required" }
>;
type EventKey = keyof NotificationPreferences["events"];
interface Notice {
  title: string;
  body?: string;
  data: Record<string, string>;
}
const variants = {
  error: "error",
  finished: "success",
  permission: "warning",
  needs_input: "warning",
} as const;
export interface LocalAttention {
  hasPermission(): Promise<boolean>;
  schedule(notice: Notice): Promise<void>;
}

interface ForegroundOptions {
  serverId: string;
  canPresent: () => boolean;
  getSession: () =>
    | Pick<SessionState, "focusedAgentId" | "focusedTerminalId" | "agents">
    | undefined;
  getPreferences: () => NotificationPreferences | undefined;
  getHostLabel: () => string | undefined;
  label: (key: EventKey) => string;
  show: ToastApi["show"];
  seen: Map<string, number>;
  local: LocalAttention;
}

const agentLabels = {
  permission: "agentPermission",
  finished: "agentFinished",
  error: "agentError",
} as const;
const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");

export function createForegroundAttention(options: ForegroundOptions) {
  const { serverId, local, seen } = options;
  let generation = 0;
  let dismiss: (() => void) | undefined;

  function agentNotice(
    payload: Extract<Attention, { type: "agent_attention_required" }>["payload"],
    prefs: NotificationPreferences,
  ): Notice | undefined {
    const session = options.getSession();
    const hide = prefs.hidePreviews;
    const { agentId, reason, notification } = payload;
    if (
      session?.focusedAgentId === agentId ||
      !shouldDeliverNotification(prefs, { kind: "agent", reason })
    )
      return;
    const agent = session?.agents.get(agentId);
    const workspaceId = notification?.data.workspaceId ?? agent?.workspaceId;
    const label = options.label(agentLabels[reason]);
    return {
      title: hide ? label : join(label, agent?.title),
      body: hide
        ? undefined
        : join(localizeNotificationBody(notification?.body), options.getHostLabel()) || undefined,
      data: { serverId, agentId, reason, ...(workspaceId ? { workspaceId } : {}) },
    };
  }

  function noticeFor(event: Attention): Notice | undefined {
    const prefs = options.getPreferences();
    if (!prefs || !options.canPresent()) return;
    if (event.type === "agent_attention_required") return agentNotice(event.payload, prefs);
    const session = options.getSession();
    const hide = prefs.hidePreviews;
    const { reason, terminalId, workspaceId, body, title } = event.payload;
    if (
      session?.focusedTerminalId === terminalId ||
      !shouldDeliverNotification(prefs, { kind: "terminal", reason })
    )
      return;
    const label = options.label(
      reason === "needs_input" ? "terminalNeedsInput" : "terminalFinished",
    );
    return {
      title: hide ? label : join(label, options.getHostLabel()),
      body: hide ? undefined : body.trim() || title.trim() || undefined,
      data: { serverId, terminalId, ...(workspaceId ? { workspaceId } : {}) },
    };
  }

  async function present(event: Attention) {
    if (!event.payload.shouldNotify) return;
    const source =
      event.type === "agent_attention_required"
        ? event.payload.notification?.data.serverId
        : event.payload.serverId;
    if (source !== undefined && source !== serverId) return;
    if (!noticeFor(event)) return;
    if (event.type === "agent_attention_required") {
      const { agentId, reason, timestamp } = event.payload;
      const key = JSON.stringify([serverId, agentId, reason]);
      const time = Date.parse(timestamp);
      if (!Number.isFinite(time) || time <= (seen.get(key) ?? -Infinity)) return;
      seen.set(key, time);
    }
    const current = generation;
    // Permission and OS delivery can outlive a session or a change to preview settings.
    const refresh = () => (current === generation ? noticeFor(event) : undefined);
    try {
      if (await local.hasPermission()) {
        const notice = refresh();
        if (!notice) return;
        await local.schedule(notice);
        return;
      }
    } catch {
      // A local notification is best effort; use the in-app surface below.
    }
    const fallback = refresh();
    if (!fallback) return;
    const reason = event.payload.reason;
    dismiss = options.show(join(fallback.title, fallback.body), {
      variant: variants[reason],
      durationMs: 5000,
      testID: "foreground-attention-toast",
    });
  }
  function dismissCurrent() {
    generation++;
    dismiss?.();
    dismiss = undefined;
  }
  return { present, dismissCurrent };
}
