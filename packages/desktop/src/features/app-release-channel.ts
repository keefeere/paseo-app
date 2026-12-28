import type { AppReleaseChannel } from "./app-update-types.js";

// Fork: fork releases are X.Y.Z-beta.N (scripts/release-version-utils.mjs).
const BETA_VERSION = /^v?\d+\.\d+\.\d+-beta\.\d+$/;

export function isBetaVersion(version: string): boolean {
  return BETA_VERSION.test(version.trim());
}

/**
 * The channel an install follows until its user picks one. A fork beta build
 * follows Beta, so it keeps receiving fork betas, which Stable never offers.
 */
export function defaultReleaseChannelForVersion(appVersion: string | undefined): AppReleaseChannel {
  return appVersion !== undefined && isBetaVersion(appVersion) ? "beta" : "stable";
}
