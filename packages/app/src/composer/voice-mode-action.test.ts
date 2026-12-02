/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { offersVoiceMode } from "./index";
import { resolvePrimaryActionKind } from "./input/input";

describe("offersVoiceMode", () => {
  it("shows the button for an empty draft with a voice mode start handler", () => {
    expect(
      offersVoiceMode({
        isVoiceModeForAgent: false,
        hasAgent: false,
        isAgentRunning: false,
        showVoice: true,
        hasVoiceModeStartHandler: true,
        voiceModeAvailable: true,
      }),
    ).toBe(true);
  });

  it("still requires an existing agent when no voice mode handler is provided", () => {
    expect(
      offersVoiceMode({
        isVoiceModeForAgent: false,
        hasAgent: false,
        isAgentRunning: false,
        showVoice: true,
        hasVoiceModeStartHandler: false,
        voiceModeAvailable: true,
      }),
    ).toBe(false);
  });

  it("hides the button for a running agent", () => {
    expect(
      offersVoiceMode({
        isVoiceModeForAgent: false,
        hasAgent: true,
        isAgentRunning: true,
        showVoice: true,
        hasVoiceModeStartHandler: false,
        voiceModeAvailable: true,
      }),
    ).toBe(false);
  });

  it("hides the button when voice mode is not available on the host", () => {
    expect(
      offersVoiceMode({
        isVoiceModeForAgent: false,
        hasAgent: true,
        isAgentRunning: false,
        showVoice: true,
        hasVoiceModeStartHandler: false,
        voiceModeAvailable: false,
      }),
    ).toBe(false);
  });

  it("hides the button while voice mode is active for the agent", () => {
    expect(
      offersVoiceMode({
        isVoiceModeForAgent: true,
        hasAgent: true,
        isAgentRunning: false,
        showVoice: true,
        hasVoiceModeStartHandler: false,
        voiceModeAvailable: true,
      }),
    ).toBe(false);
  });
});

describe("resolvePrimaryActionKind", () => {
  it("sends when there is sendable content", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: true,
        allowEmptySubmit: false,
        isAgentRunning: false,
        isSubmitLoading: false,
        offersVoiceMode: true,
      }),
    ).toBe("send");
  });

  it("shows the active action while the agent is running", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: false,
        allowEmptySubmit: false,
        isAgentRunning: true,
        isSubmitLoading: false,
        offersVoiceMode: true,
      }),
    ).toBe("active");
  });

  it("shows the voice mode button for an empty draft with a voice handler", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: false,
        allowEmptySubmit: false,
        isAgentRunning: false,
        isSubmitLoading: false,
        offersVoiceMode: true,
      }),
    ).toBe("voiceMode");
  });

  it("shows the voice mode button even when empty submission is allowed", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: false,
        allowEmptySubmit: true,
        isAgentRunning: false,
        isSubmitLoading: false,
        offersVoiceMode: true,
      }),
    ).toBe("voiceMode");
  });

  it("falls back to send for an empty allowed submission without a voice handler", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: false,
        allowEmptySubmit: true,
        isAgentRunning: false,
        isSubmitLoading: false,
        offersVoiceMode: false,
      }),
    ).toBe("send");
  });

  it("shows no action when the draft is empty and nothing is offered", () => {
    expect(
      resolvePrimaryActionKind({
        hasSendableContent: false,
        allowEmptySubmit: false,
        isAgentRunning: false,
        isSubmitLoading: false,
        offersVoiceMode: false,
      }),
    ).toBe("none");
  });
});
