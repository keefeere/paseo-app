import type { PluginTheme } from "@getpaseo/plugin";
import type {
  PluginCodeBlockActionsContribution,
  PluginCodeBlockActionsProps,
} from "@getpaseo/plugin/client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { withUnistyles } from "react-native-unistyles";
import {
  CodeBlockAccessoryContext,
  type CodeBlockAccessory,
  type MarkdownCodeBlock,
  type MarkdownCodeBlockAccessoryProps,
} from "@/components/markdown/code-block-accessory";
import { usePluginHostNavigation } from "../host-navigation";
import { pluginThemeMapping, renderNothing, usePluginItemHost } from "../item-host";
import { usePluginOpenScreen } from "../navigation";
import { PluginEnvironmentProvider } from "../popover";
import { useInstalledPlugins } from "../registry";
import { SurfaceErrorBoundary } from "../surface-error-boundary";
import type { InstalledPlugin } from "../types";

export type CodeBlockActionsPhase = PluginCodeBlockActionsProps["phase"];

interface CodeBlockActionsTarget {
  plugin: InstalledPlugin;
  contribution: PluginCodeBlockActionsContribution;
}

/** One host's code-block actions, read once per chat and shared by its assistant messages. */
export interface CodeBlockActionsSource {
  languages: ReadonlySet<string>;
  targets: readonly CodeBlockActionsTarget[];
}

interface CodeBlockActionsMessage {
  source: CodeBlockActionsSource;
  agentId: string;
  messageId: string;
  phase: CodeBlockActionsPhase;
}

const MessageContext = createContext<CodeBlockActionsMessage | null>(null);

/** The code-block actions installed on a host, or null when it has none. */
export function useCodeBlockActionsSource(serverId: string): CodeBlockActionsSource | null {
  const installed = useInstalledPlugins();
  return useMemo(() => {
    const targets = installed
      .filter((plugin) => plugin.serverId === serverId)
      .flatMap((plugin) =>
        plugin.codeBlockActions.map((contribution) => ({ plugin, contribution })),
      );
    if (targets.length === 0) return null;
    const languages = new Set(targets.flatMap((target) => target.contribution.languages));
    return { languages, targets };
  }, [installed, serverId]);
}

/**
 * Mounts the host's code-block actions below matching code blocks of one assistant message.
 * Always render it, with a null source when the host has none, so installing a plugin does not
 * remount the message.
 */
export function CodeBlockActionsScope({
  source,
  agentId,
  messageId,
  phase,
  children,
}: {
  source: CodeBlockActionsSource | null;
  agentId: string;
  messageId: string;
  phase: CodeBlockActionsPhase;
  children: ReactNode;
}) {
  const message = useMemo<CodeBlockActionsMessage | null>(
    () => (source ? { source, agentId, messageId, phase } : null),
    [source, agentId, messageId, phase],
  );
  const accessory = useMemo<CodeBlockAccessory | null>(
    () => (source ? { languages: source.languages, Component: CodeBlockActions } : null),
    [source],
  );
  return (
    <MessageContext.Provider value={message}>
      <CodeBlockAccessoryContext.Provider value={accessory}>
        {children}
      </CodeBlockAccessoryContext.Provider>
    </MessageContext.Provider>
  );
}

function CodeBlockActions({ block }: MarkdownCodeBlockAccessoryProps) {
  const message = useContext(MessageContext);
  if (!message) return null;
  return message.source.targets
    .filter(({ contribution }) => contribution.languages.includes(block.language))
    .map(({ plugin, contribution }) => (
      <ThemedCodeBlockActionsHost
        key={`${plugin.id}/${contribution.id}`}
        plugin={plugin}
        contribution={contribution}
        block={block}
        message={message}
        uniProps={pluginThemeMapping}
      />
    ));
}

function CodeBlockActionsHost({
  plugin,
  contribution,
  block,
  message,
  theme,
}: {
  plugin: InstalledPlugin;
  contribution: PluginCodeBlockActionsContribution;
  block: MarkdownCodeBlock;
  message: CodeBlockActionsMessage;
  theme: PluginTheme;
}) {
  const { environment, props: hostProps } = usePluginItemHost(plugin, theme);
  const navigation = usePluginHostNavigation(plugin.serverId);
  const openScreen = usePluginOpenScreen(plugin);
  const { agentId, messageId, phase } = message;
  const { index, code, language } = block;
  const props = useMemo<PluginCodeBlockActionsProps>(
    () => ({
      ...hostProps,
      navigation,
      openScreen,
      agentId,
      messageId,
      blockIndex: index,
      code,
      language,
      phase,
    }),
    [hostProps, navigation, openScreen, agentId, messageId, index, code, language, phase],
  );
  const Actions = contribution.Component;
  return (
    <SurfaceErrorBoundary
      installation={plugin}
      resetKey={`${messageId}:${index}`}
      Surface={Actions}
      renderError={renderNothing}
    >
      <PluginEnvironmentProvider environment={environment}>
        <Actions {...props} />
      </PluginEnvironmentProvider>
    </SurfaceErrorBoundary>
  );
}

const ThemedCodeBlockActionsHost = withUnistyles(CodeBlockActionsHost);
