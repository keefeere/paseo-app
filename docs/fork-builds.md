# Fork builds

This checkout is the keefeere/paseo-app fork of getpaseo/paseo. These rules cover fork builds and releases. Upstream release docs ([release.md](release.md)) do not apply here. The [fork inventory](fork-inventory.md) lists what the fork changes.

## Branches

- The fork's work branch is `fork-v0.22.3`. It merges upstream `v0.22.4` (`da89e22a6`), and the fork changes are re-implemented on top of it.
- `main` moves to the new line without rewriting history: the orchestrator makes a `git merge -s ours origin/main` commit on `fork-v0.22.3`, then fast-forwards `main` to it. Builds come from `main` again.
- Keep the unstamped upstream version on the release branch; put the stamp on a build branch only.

## Rules

- Start upstreamable features on focused branches from `upstream/main`, so you can open an upstream PR straight from the feature branch. Keep host-specific tooling out of this repository.
- Build only from `main`. Merge feature branches into `fork-v0.22.3` first. Never build from a feature branch or from a mix of branches.
- Before a build, merge the latest published upstream stable tag into the release branch and resolve conflicts there. Keep the fork changes. Do not merge unreleased `upstream/main` into the release track. Never reset or rewrite existing history.
- Port a fork change by adapting it to the current upstream files. A cherry-pick of an old fork commit can replace a whole file with an old snapshot and drop upstream work, as happened to syntax highlighting (`5589177da`). After every port, check `git diff --stat v<base>` for the files it touches.
- Desktop and Docker come from the same commit, so both report the same version.

## What runs on the fork

The workflows check `github.repository`, so a push to keefeere/paseo-app starts only fork-safe jobs. Add the same check to any new upstream deploy or publish job.

| Workflow                | On the fork                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop Release         | Builds Linux. macOS and Windows build only when dispatched with `platform=macos` or `platform=windows`. Finalize expects the Linux manifest, plus macOS or Windows manifests only if those jobs ran. A manifest already on the release whose platform this run skipped stays as published, so a Windows run never touches `beta-linux.yml`. A tag push uses a 0-hour rollout; a manual run defaults to 18 hours. Any publishing dispatch creates the draft on `checkout_ref`, whatever its platform. |
| Docker                  | Pushes to `main` run the check build. Tag pushes publish `ghcr.io/keefeere/paseo:<version>`. A manual run with `export_image=true` builds a downloadable archive. Publish prunes superseded buildx cache versions.                                                                                                                                                                                                                                                                                   |
| CI                      | `server-tests` (Windows, macOS) and `desktop-tests` (Windows) run only upstream.                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Upstream only           | `deploy-app`, `deploy-relay`, `deploy-website`, `android-apk-release`, `desktop-rollout`, `nix`, `release-notes-sync`.                                                                                                                                                                                                                                                                                                                                                                               |
| Nightly                 | Has no fork guard. A scheduled run needs `vars.NIGHTLY_PUBLISH`, which the fork leaves unset. Do not dispatch it.                                                                                                                                                                                                                                                                                                                                                                                    |
| Build SideStore iOS IPA | Fork only, manual dispatch, self-hosted Mac.                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Artifacts keep `retention-days: 3` or less, and `scripts/ci-workflow.test.mjs` enforces it for every workflow except Nightly. Run that test, and `scripts/release-triggers.test.mjs`, after changing a workflow. Both parse YAML with Ruby.

## Publishing and tags

A `v*` tag push starts Desktop Release, Docker and NPM Release. NPM Release skips prerelease tags.

The v0.22.4 Desktop Release checks provenance before it publishes: the run must be at the commit that `refs/tags/<tag>` points to. A dispatch from a build branch with `publish=true` therefore fails before upload, so publishing starts from the tag: a tag push, or a dispatch with `--ref v<version>`. A dispatch with `publish=false` still works from a build branch.

Publishing works "as before", via tag push: push only an annotated `v<X.Y.Z>-beta.N` tag on the stamped build-branch commit, then `git push origin v<version>`. The tag push starts Desktop Release (Linux only on the fork) and Docker. Never push tags on `main`, never other `v*` tags. The old "never push `v*` tags" rule is replaced.

## Version

`<official stable X.Y.Z>-beta.N`, for example `0.22.4-beta.901`.

- Find the latest published, non-draft, non-prerelease release in `getpaseo/paseo` and use its exact `X.Y.Z`. Do not increment the patch, and do not infer the base from fork tags, draft releases or `upstream/main`.
- Allocate 901, 902, … on that stable line, and restart at 901 only when the official stable version changes. A failed or canceled build still uses up its number. A retry of the same source reuses it.
- Reserve a number with the exact branch `build/v<version>` before dispatch. Check remote branches and tags for numbers already taken, then check again just before pushing. If you hit a collision, replan; never force-push.
- New builds use 901–997. The historical 998, 999 and 9001 stamps are legacy and don't count for allocation.
- Name the official upstream tag in the stamp commit message.
- The release scripts accept only `X.Y.Z` or `X.Y.Z-beta.N` (`scripts/release-version-utils.mjs`), so a `-fork.N` suffix fails.

If a higher legacy version is already installed, a build under this policy can look like a downgrade. Check the installed Desktop and host-updater versions before you deploy, and handle that transition explicitly.

## Update feed

Two settings must both name keefeere/paseo-app:

- `publish` in `packages/desktop/electron-builder.yml`.
- `REPOSITORY` in `packages/desktop/src/features/app-update-feed.ts`, because the updater sets the feed again at runtime.

If either points upstream, a newer upstream release replaces the fork build with vanilla Paseo.

The v0.22.4 updater has only two channels:

- `stable` reads the latest non-prerelease GitHub release (`latest-linux.yml`).
- `nightly` reads `v*-nightly.*` prereleases.

A fork `X.Y.Z-beta.N` tag publishes a prerelease with `beta-linux.yml`. Fork builds follow the Beta channel, and a `-beta.N` build defaults to it, switching a saved Stable to Beta once. Stable reads `latest*.yml`, which the fork never publishes. Builds installed from 0.22.3-beta.901 still follow getpaseo/paseo, so install the next fork beta on them by hand once.

## iOS SideStore

SideStore builds use the bundle ID `com.keefeere.paseo`, the URL scheme `paseo-fork` and the slug `paseo-fork`, so they can sit next to the official app. The `sidestore` variant in `packages/app/app.config.js` sets them. SideStore re-signs the unsigned IPA. Installing it does not update a daemon.

Keep the installed SideStore source URL stable, and keep earlier version entries and assets. A new `build_number` alone does not make SideStore offer an update while the version stays the same. For upstream `X.Y.Z`, release number `N` (1–999) sets the iOS version to `X.Y.(Z * 1000 + N)`. For example, `0.18.1001` is the first fork build of `0.18.1`. Expo's app version stays at the upstream base, so the app's help menu shows the base version.

Dispatch `ios-sidestore.yml` from the release branch with `release_number`. Before you replace the existing source asset, upload the IPA under a version-specific name and verify its checksum and plist. Afterwards, check the exact source URL without a cache-busting query, because a replaced GitHub release asset can briefly serve a cached redirect.

## Build

1. On a branch from `main`, set the build version, then commit `chore(build): stamp v<version> (upstream <base>)`:
   ```bash
   node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));p.version="<version>";fs.writeFileSync("package.json",JSON.stringify(p,null,2)+"\n")'
   npm run version:sync-internal
   npm install --workspaces --include-workspace-root
   ```
   `version:sync-internal` rewrites every workspace package and every internal `@getpaseo/*` dependency, and the install rewrites `package-lock.json`. Commit all of it together. CI uses `npm ci`, which fails if the lockfile still has the unstamped versions.
2. Push to `build/v<version>`. Pushes to branches other than `main` start no workflows.
3. Push the annotated tag: `git tag -a v<version> -m "<version> fork build (upstream v<base>)" <stamped-sha>` then `git push origin v<version>`. This starts Desktop Release and Docker.
4. Desktop artifact: `gh workflow run desktop-release.yml -R keefeere/paseo-app --ref build/v<version> -f tag=v<version> -f platform=linux -f checkout_ref=<sha> -f publish=false`. The AppImage is the `desktop-linux` artifact. Download it with `gh run download <run> -n desktop-linux -D ~/Downloads/paseo-<version>`; without `-D` it extracts 700 MB into the current directory. To publish, see [Publishing and tags](#publishing-and-tags).
5. Windows (optional): wait until the tag push has published the Linux prerelease, then add Windows to it:

   ```bash
   gh workflow run desktop-release.yml -R keefeere/paseo-app --ref v<version> -f tag=v<version> -f platform=windows -f checkout_ref=<stamped-sha> -f publish=true -f rollout_hours=0
   ```

   - The run reads the workflow from the tag, so the stamped commit must have the `kept_manifests` handling in `desktop-release.yml` finalize. Older tags re-stamp and re-upload `beta-linux.yml`.
   - It reuses the existing release, uploads the x64 and arm64 installers, zips and `beta.yml`, and leaves the release a published prerelease.
   - The installer is unsigned: the fork has no Windows certificate, and Windows SmartScreen warns on first install.
   - A Windows run on a release without `beta-linux.yml` fails and leaves the release in draft.

6. Docker export (optional): `gh workflow run docker.yml -R keefeere/paseo-app --ref build/v<version> -f export_image=true -f checkout_ref=<full-sha> -f paseo_version=<version> -f publish=false`.
   - Dispatch from a v0.22.4-based ref. The export job checks the daemon version under `/opt/paseo`, and the old line's `docker.yml` checks the old install path.
   - Add `-f with_agents=true` to also export the agent-CLI child image (`paseo-agents-<version>.tar.gz`, from `docker/Dockerfile.agents.example`).
   - Download `paseo-image`, verify `SHA256SUMS`, and load the archive with `docker load`.
   - Match the image ID and source commit against `image-metadata.txt`. That ID is the config blob digest from the archive manifest, which is the ID `docker load` assigns. Docker 28 on the runner reports a different digest from `image inspect .Id`, so never verify against a locally inspected ID.
7. Host-specific tools and deployment automation stay on the target host, outside this public repository. Build the local image from the verified CI base, deploy through the host's container manager, and keep the existing persistent data.
   - An update restarts the daemon and stops its agents. A manual update needs explicit restart approval. Enabling a scheduled updater authorizes later updates within that schedule.
   - Run the updater on the host, so that health checks and rollback survive the agent container's restart.

Check failures on the commit you built. Don't dismiss a failing CI job because of an older build.
