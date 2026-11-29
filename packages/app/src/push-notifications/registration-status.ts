import { z } from "zod";
import { create } from "zustand";

// Keep diagnostics safe to relay verbatim, including if a caller adds SDK data at runtime.
const statusSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.enum(["checking", "failed"]),
    stage: z.enum(["iOS", "APNs", "Expo", "Paseo"]),
  }),
  z.object({
    kind: z.enum(["idle", "permissionsOff", "entitlementRejected", "waitingHost", "hostRequested"]),
  }),
]);

export type PushRegistrationStatus = Readonly<z.infer<typeof statusSchema>>;

export type ReportPushRegistrationStatus = (status: PushRegistrationStatus) => void;

interface RegistrationEntry {
  owner: symbol;
  status: PushRegistrationStatus;
}

const registrationStatus = create<ReadonlyMap<string, RegistrationEntry>>(() => new Map());

export function usePushRegistrationStatus() {
  return registrationStatus();
}

export const getPushRegistrationSnapshot = registrationStatus.getState;

export function trackPushRegistration(serverId: string): {
  report: ReportPushRegistrationStatus;
  dispose: () => void;
} {
  const owner = Symbol();
  registrationStatus.setState(
    (current) => new Map(current).set(serverId, { owner, status: Object.freeze({ kind: "idle" }) }),
    true,
  );
  return {
    report(status) {
      registrationStatus.setState((current) => {
        if (current.get(serverId)?.owner !== owner) return current;
        const parsed = statusSchema.safeParse(status);
        const safeStatus = Object.freeze(
          parsed.success ? parsed.data : { kind: "failed", stage: "Paseo" },
        );
        return new Map(current).set(serverId, { owner, status: safeStatus });
      }, true);
    },
    dispose() {
      registrationStatus.setState((current) => {
        if (current.get(serverId)?.owner !== owner) return current;
        const next = new Map(current);
        next.delete(serverId);
        return next;
      }, true);
    },
  };
}
