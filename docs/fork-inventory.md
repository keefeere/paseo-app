# Fork inventory

This inventory tracks fork changes in `keefeere/paseo-app` against upstream `getpaseo/paseo`. For build and release rules, see [fork-builds.md](fork-builds.md).

## v0.22.4 reconciliation (2026-12-28)

The work branch `fork-v0.22.3` merges upstream `v0.22.4` (`da89e22a6`). The merge conflicts were all version metadata. The old fork line (`origin/main`) served as a reference only: each fork change below was re-implemented on the v0.22.4 subsystems. Early cherry-picks replaced whole upstream files with old snapshots, and `5589177da` repairs the syntax highlighting one. Check `git diff --stat v0.22.4` on the files of any further port.

### Fork changes on `fork-v0.22.3`

| Area                                                    | Commits                                                         | Notes                                                                                                                                                                   |
| ------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ukrainian UI localization                               | `085c65965`, `d490b6aa4`, `e5fe6335d`, `471b7b6fb`              | `uk.ts` is synced with v0.22.4 plus the fork keys.                                                                                                                      |
| Ukrainian speech (VITS voices, Whisper Small STT)       | `8997154b6`, `04d189bb7`, `1780f689a`, `abafd39ca`              | Character-based VITS voices without `espeak-ng-data`.                                                                                                                   |
| Spoken replies kept in chat history                     | `0f3b58748`                                                     |                                                                                                                                                                         |
| Pi default thinking level from `modelThinkingLevels`    | `82bb01736`                                                     |                                                                                                                                                                         |
| User-message images for plugin timeline transformers    | `38ed88aa3`                                                     |                                                                                                                                                                         |
| Shell and console syntax highlighting                   | `f29575840`, `5589177da`                                        | The `console` grammar and the `shell` alias, on upstream's lazy grammars.                                                                                               |
| Appearance spacing and density sliders                  | `53df20af8`, `87b9ece11`, `a81344854`, `8bcb11de2`              | Web surfaces repaint when a slider changes.                                                                                                                             |
| Cross-chat message search                               | `514c6dd39`, `b4853501d`, `92bf040ba`, `8f68f7db3`, `41439da7a` | SQLite FTS5 index, `agent.history.search.*` RPCs, `search_messages` MCP tool, Command Center **Messages** tab with jump to match. Gated on `agentHistoryMessageSearch`. |
| Plugin code-block actions                               | `fa8d782e6`, `e7a273462`, `c86dea9d0`                           | `addCodeBlockActions` contract. Native renders actions on top-level fences only.                                                                                        |
| Single-workspace project flattening                     | `e0b1380ae`                                                     | The project header opens the workspace. The setting is per device, in `sidebar-view-store`.                                                                             |
| iOS foreground notifications                            | `41668b4c7`, `00e183a9b`                                        | Protocol change: a phone opts in to attention.                                                                                                                          |
| Provider diagnostic sheet capped at 780 px              | `964222035`                                                     |                                                                                                                                                                         |
| Terminals at the preferred location                     | `e87bce4b1`                                                     | Also adds plugin `navigation.openTerminal`.                                                                                                                             |
| Desktop downloads with Open / Open folder               | `0987def86`                                                     |                                                                                                                                                                         |
| Chat link behavior setting                              | `d1e8cbce5`                                                     | `ask`, `in-app`, `in-app-side`, `external` (default).                                                                                                                   |
| iOS Quote of selected assistant text                    | `978be790b`                                                     |                                                                                                                                                                         |
| Orphan `agent.messages.search.*` permission ops removed | `7f04a264b`                                                     |                                                                                                                                                                         |
| Fork build, CI and update feed                          | `4d04082a2`, `515837230`, `c91d83de1`, `cd3e1cda7`, `411edea02` | See [What runs on the fork](fork-builds.md#what-runs-on-the-fork).                                                                                                      |

### Covered by upstream, not ported

- Opener link schemes: upstream `classifyLink` and the external-protocol policy cover them.
- Basic chat URL opening: upstream's link menu plus `open-external-url` and `open-url-in-workspace`.
- Claude Fable 5.2 and Mythos 5.2 in the model catalog: `packages/server/src/server/agent/providers/claude/model-manifest.ts`.
- iOS 26 chat readability with the keyboard open: identical to upstream `4281372be` (#8918).

### Old fork CI changes not ported

- `KEYCHAIN_FIX` signing backport: upstream upgraded `electron-builder` to 26.18.0 and removed it (#8450).
- `nix-update-hash.yml` guard: upstream deleted the workflow.
- The `.github/ci-paths.yml` comment about routing `main` pushes: v0.22.4 runs every contract outside pull requests, so the comment would be false.
- The SideStore workflow's `feat/ios-sidestore` push trigger: the branch is history.
- Buildx cache pruning in the Docker `build` job: that job no longer writes the cache.
- `E2E_METRO_WARMUP_TIMEOUT_MS` in the Metro E2E warmup and the AppImage smoke per-launch `TMPDIR`: both still to review.

### Open

- Dialog fade-in and the startup loading-screen hold: upstream has its own versions. Check whether they cover the old fork's first-run and redirect cases.
- Decisions recorded in [fork-builds.md](fork-builds.md): replacing `main`, the tag-push release path, and the updater channel for fork betas.
- Device QA has not been done for:
  - native search jump and highlight;
  - iOS Quote;
  - iOS foreground notifications;
  - desktop downloads;
  - native code-block actions;
  - the SideStore build on v0.22.4.

### Verification after an upstream merge

Rebuild declarations (`npm run build:server`), then run `npm run typecheck` and `npm run lint`. Run only the targeted tests:

```bash
(cd packages/highlight && npx vitest run src/__tests__/highlighter.test.ts src/__tests__/parsers.test.ts --bail=1)
(cd packages/server && npx vitest run src/server/agent/chat-search/index.test.ts src/server/agent/chat-search/history-match.test.ts src/server/speech/providers/local/models.test.ts --bail=1)
(cd packages/app && npx vitest run app.config.test.ts src/i18n/resources.test.ts src/utils/highlight-cache.test.ts src/components/markdown/code-blocks.test.ts src/stores/sidebar-view-store.test.ts src/message-search/source.test.ts src/agent-stream/chat-find/jump-target.test.ts src/assistant-file-links/chat-link-behavior.test.ts src/components/markdown/quote-selection.test.ts --bail=1)
(cd packages/desktop && npx vitest run src/features/app-update-feed.test.ts src/features/downloads.test.ts --bail=1)
node --test scripts/ci-workflow.test.mjs scripts/release-triggers.test.mjs
```

## Old fork line

The audit of the old fork line was taken against upstream v0.17.4 and updated through v0.18.2. It covers feature groups, findings, the branch ledger and live-device evidence. Read it at `git show f244d13d8:docs/fork-inventory.md`. It describes `origin/main`, not this branch. Its file paths and test names predate the v0.22.x rewrites.
