import React, { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Text } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nextProvider } from "react-i18next";
import { preloadMarkdownParser } from "react-native-enriched-markdown";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginCodeBlockActionsProps } from "@getpaseo/plugin/client";
import type { ToastApi } from "@/components/toast-host";
import { MarkdownRenderer } from "@/components/markdown/renderer";
import { ToastApiProvider } from "@/contexts/toast-api-context";
import { i18n } from "@/i18n/i18next";
import { createInstalledPlugin } from "@/test/installed-plugin";
import { pluginRegistry } from "../registry";
import type { InstalledPlugin } from "../types";
import {
  CodeBlockActionsScope,
  useCodeBlockActionsSource,
  type CodeBlockActionsPhase,
} from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const NOOP_TOAST = { show: vi.fn(), error: vi.fn() } as unknown as ToastApi;

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("React", React);
  await i18n.changeLanguage("en");
  await preloadMarkdownParser();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function BlockSummary({
  agentId,
  messageId,
  blockIndex,
  code,
  language,
  phase,
  host,
}: PluginCodeBlockActionsProps) {
  return (
    <Text testID="block-actions">
      {[host.id, agentId, messageId, blockIndex, language, code, phase].join("|")}
    </Text>
  );
}

function plugin(
  id: string,
  serverId: string,
  codeBlockActions: InstalledPlugin["codeBlockActions"],
): InstalledPlugin {
  return { ...createInstalledPlugin(serverId), id, codeBlockActions };
}

function setInstalledPlugins(plugins: InstalledPlugin[]) {
  vi.spyOn(pluginRegistry, "getSnapshot").mockReturnValue(plugins);
  vi.spyOn(pluginRegistry, "subscribe").mockImplementation(() => () => {});
}

function Message({
  text,
  phase,
  streaming = false,
}: {
  text: string;
  phase: CodeBlockActionsPhase;
  streaming?: boolean;
}) {
  const source = useCodeBlockActionsSource("host-a");
  return (
    <CodeBlockActionsScope source={source} agentId="agent-1" messageId="msg-1" phase={phase}>
      <MarkdownRenderer text={text} streaming={streaming} />
    </CodeBlockActionsScope>
  );
}

function render(node: ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <ToastApiProvider api={NOOP_TOAST}>{node}</ToastApiProvider>
        </I18nextProvider>
      </QueryClientProvider>,
    ),
  );
}

function renderedActions(): string[] {
  return Array.from(container.querySelectorAll('[data-testid="block-actions"]')).map(
    (element) => element.textContent ?? "",
  );
}

describe("plugin code-block actions", () => {
  it("mounts the host's actions below code blocks in their languages, numbered among every block", () => {
    setInstalledPlugins([
      plugin("runner", "host-a", [{ id: "run", languages: ["bash"], Component: BlockSummary }]),
      plugin("elsewhere", "host-b", [{ id: "run", languages: ["ts"], Component: BlockSummary }]),
    ]);
    render(
      <Message
        phase="complete"
        text={"Intro\n\n```ts\nconst a = 1;\n```\n\n```Bash title\nls -la\n\n```\n\nDone."}
      />,
    );

    expect(renderedActions()).toEqual(["host-a|agent-1|msg-1|1|bash|ls -la|complete"]);
    const slot = container.querySelector('[data-testid="block-actions"]')?.parentElement;
    expect(slot?.closest('[data-paseo-markdown-ignore="true"]')).not.toBeNull();
    expect(container.textContent).toContain("const a = 1;");
  });

  it("numbers blocks across streaming parts and reports them as streaming", () => {
    setInstalledPlugins([
      plugin("runner", "host-a", [{ id: "run", languages: ["bash"], Component: BlockSummary }]),
    ]);
    render(
      <Message
        phase="streaming"
        streaming
        text={
          "```ts\nconst a = 1;\n```\n\nA paragraph.\n\n```bash\nls\n```\n\nMore text still arri"
        }
      />,
    );

    expect(container.querySelectorAll(".enrm-text").length).toBeGreaterThan(1);
    expect(renderedActions()).toEqual(["host-a|agent-1|msg-1|1|bash|ls|streaming"]);
  });

  it("renders nothing for a throwing action and keeps the code", () => {
    function Broken(): ReactNode {
      throw new Error("broken plugin");
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    setInstalledPlugins([
      plugin("broken", "host-a", [{ id: "run", languages: ["bash"], Component: Broken }]),
      plugin("runner", "host-a", [{ id: "run", languages: ["bash"], Component: BlockSummary }]),
    ]);
    render(<Message phase="complete" text={"```bash\necho hi\n```"} />);

    expect(renderedActions()).toEqual(["host-a|agent-1|msg-1|0|bash|echo hi|complete"]);
    expect(container.textContent).toContain("echo hi");
  });

  it("leaves code blocks alone on a host without code-block actions", () => {
    setInstalledPlugins([plugin("runner", "host-a", [])]);
    render(<Message phase="complete" text={"```bash\nls\n```"} />);

    expect(renderedActions()).toEqual([]);
    expect(container.textContent).toContain("ls");
  });
});
