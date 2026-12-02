import path from "node:path";
import { test, expect } from "../support/fixtures";
import {
  composerLocator,
  expectComposerVisible,
  fillComposerDraft,
} from "../support/helpers/composer";
import {
  expectTrailingActionSwap,
  readTrailingActionFrames,
  recordTrailingActionFrames,
} from "../support/helpers/composer-control-density";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";

// Voice mode enabled on the daemon via local providers backed by committed
// fixture files. The fixture files are non-empty placeholders, not real
// models: the daemon only checks that the required files exist to report
// voice mode as available. These tests verify UI visibility only — they do
// not exercise real STT/TTS synthesis or a real voice session.
test.use({
  e2eDaemonEnvironment: {
    PASEO_VOICE_MODE_ENABLED: "1",
    PASEO_DICTATION_ENABLED: "0",
    PASEO_VOICE_TURN_DETECTION_PROVIDER: "local",
    PASEO_VOICE_STT_PROVIDER: "local",
    PASEO_VOICE_TTS_PROVIDER: "local",
    PASEO_LOCAL_MODELS_DIR: path.join(__dirname, "../support/fixtures/fake-local-speech-models"),
  },
});

const TRAILING_ACTION_SETTLE_MS = 500;
const VOICE_MODE = "Enable Voice mode";
const SEND = "Send message";

test.describe("Composer trailing action with voice mode enabled", () => {
  test.describe.configure({ timeout: 120_000 });

  for (const viewport of [
    { name: "wide", width: 1280, height: 800 },
    { name: "compact", width: 390, height: 844 },
  ]) {
    test(`swaps in place between voice mode and Send at ${viewport.name} width`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const agent = await seedMockAgentWorkspace({
        repoPrefix: "composer-trailing-action-",
        title: "Trailing action",
      });
      try {
        await openAgentRoute(page, agent);
        await expectComposerVisible(page);
        await expect(page.getByRole("button", { name: VOICE_MODE, exact: true })).toBeVisible({
          timeout: 30_000,
        });
        const composer = composerLocator(page);
        await composer.focus();

        await recordTrailingActionFrames(page);
        await composer.press("x");
        await expect(composer).toHaveValue("x");
        await page.waitForTimeout(TRAILING_ACTION_SETTLE_MS);
        expectTrailingActionSwap(await readTrailingActionFrames(page), {
          from: VOICE_MODE,
          to: SEND,
        });

        await recordTrailingActionFrames(page);
        await composer.press("Backspace");
        await expect(composer).toHaveValue("");
        await page.waitForTimeout(TRAILING_ACTION_SETTLE_MS);
        expectTrailingActionSwap(await readTrailingActionFrames(page), {
          from: SEND,
          to: VOICE_MODE,
        });
      } finally {
        await agent.cleanup();
      }
    });
  }
});

test.describe("Composer trailing disc on a new chat with voice mode enabled", () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 1024, height: 1366 } });

  test("an empty draft with voice mode enabled shows the voice mode button", async ({ page }) => {
    const workspace = await seedWorkspace({ repoPrefix: "composer-voice-enabled-" });
    try {
      await gotoWorkspace(page, workspace.workspaceId);
      await clickNewChat(page);
      await expect(page.getByRole("button", { name: VOICE_MODE, exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await expect(
        page
          .getByTestId("message-input-root")
          .filter({ visible: true })
          .getByRole("button", { name: SEND, exact: true }),
      ).toHaveCount(0);
      // Once there is something to send, the Send disc comes back.
      await fillComposerDraft(page, "Refactor the composer toolbar");
      await expect(
        page
          .getByTestId("message-input-root")
          .filter({ visible: true })
          .getByRole("button", { name: SEND, exact: true }),
      ).toBeEnabled();
    } finally {
      await workspace.cleanup();
    }
  });
});
