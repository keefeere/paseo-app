import type { AppReleaseChannel } from "./app-update-types.js";

// Fork: must match `publish` in electron-builder.yml. The upstream feed would
// replace a fork build with vanilla Paseo. See docs/fork-builds.md.
const REPOSITORY = { owner: "keefeere", repo: "paseo-app" } as const;

/**
 * Configures an electron-updater instance for `releaseChannel`.
 *
 * Stable reads the latest GitHub release (`allowPrerelease = false`), which
 * never includes prereleases. Beta reads `v*-beta.N` prereleases and Stable
 * releases, whichever is newest, from `beta*.yml` manifests. Nightly reads
 * per-Nightly `v*-nightly.*` prereleases (`channel = "nightly"`). None allows a
 * downgrade, so leaving Beta or Nightly for Stable keeps the installed build
 * until a newer Stable ships.
 *
 * Applies properties in the required order: setting `channel` enables
 * downgrades inside electron-updater, so `allowDowngrade = false` must follow.
 */
export function configureAppUpdateFeed(
  updater: {
    setFeedURL(options: { provider: "github"; owner: string; repo: string }): void;
    allowPrerelease: boolean;
    channel: string | null;
    allowDowngrade: boolean;
  },
  releaseChannel: AppReleaseChannel,
): void {
  updater.setFeedURL({ provider: "github", ...REPOSITORY });
  updater.allowPrerelease = releaseChannel !== "stable";
  // Setting the channel allows downgrades, so turn them off afterwards.
  updater.channel = releaseChannel === "stable" ? "latest" : releaseChannel;
  updater.allowDowngrade = false;
}
