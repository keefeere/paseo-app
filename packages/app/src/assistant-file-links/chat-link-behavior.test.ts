import { describe, expect, it } from "vitest";
import type { ChatLinkBehavior } from "@/hooks/use-settings";
import { resolveChatLinkDestination, type ChatLinkBehaviorDeps } from "./chat-link-behavior";

function deps(input: {
  desktop?: boolean;
  behavior: ChatLinkBehavior;
  answer?: { confirmed: boolean; dontAskAgain: boolean } | null;
}) {
  const remembered: string[] = [];
  const asked: string[] = [];
  const value: ChatLinkBehaviorDeps = {
    hasBrowserTabs: () => input.desktop ?? true,
    readBehavior: async () => input.behavior,
    ask:
      input.answer === null
        ? null
        : async (url) => {
            asked.push(url);
            return input.answer ?? { confirmed: false, dontAskAgain: false };
          },
    remember: async (behavior) => {
      remembered.push(behavior);
    },
  };
  return { value, remembered, asked };
}

describe("chat link destination", () => {
  it("follows the stored choice on the desktop app", async () => {
    for (const behavior of ["in-app", "in-app-side", "external"] as const) {
      expect(await resolveChatLinkDestination("https://a.test", deps({ behavior }).value)).toBe(
        behavior,
      );
    }
  });

  it("opens externally where there are no browser tabs, whatever the choice", async () => {
    const setup = deps({ desktop: false, behavior: "ask" });
    expect(await resolveChatLinkDestination("https://a.test", setup.value)).toBe("external");
    expect(setup.asked).toEqual([]);
  });

  it("asks, and remembers the answer only when the user ticks the box", async () => {
    const once = deps({ behavior: "ask", answer: { confirmed: true, dontAskAgain: false } });
    expect(await resolveChatLinkDestination("https://a.test", once.value)).toBe("in-app");
    expect(once.asked).toEqual(["https://a.test"]);
    expect(once.remembered).toEqual([]);

    const always = deps({ behavior: "ask", answer: { confirmed: false, dontAskAgain: true } });
    expect(await resolveChatLinkDestination("https://b.test", always.value)).toBe("external");
    expect(always.remembered).toEqual(["external"]);
  });

  it("opens externally when the desktop app cannot ask", async () => {
    const setup = deps({ behavior: "ask", answer: null });
    expect(await resolveChatLinkDestination("https://a.test", setup.value)).toBe("external");
  });
});
