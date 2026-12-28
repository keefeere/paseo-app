import type { Download } from "@/stores/download-store";

const COMPLETE_DISMISS_MS = 3000;

/**
 * How long a finished download's toast stays, or null to keep it until dismissed. A toast that
 * closes before it can be read, or before its buttons can be reached, is worse than one that
 * stays: failures and files the desktop app saved wait for the user; a plain completion with
 * nothing to act on closes itself.
 */
export function getAutoDismissDelayMs(
  download: Pick<Download, "status" | "savedPath">,
): number | null {
  if (download.status !== "complete") return null;
  return download.savedPath ? null : COMPLETE_DISMISS_MS;
}
