import { getDesktopHost, isElectronRuntime } from "@/desktop/host";
import {
  loadAppSettingsFromStorage,
  persistAppSettings,
  type ChatLinkBehavior,
} from "@/hooks/use-settings";
import { i18n } from "@/i18n/i18next";

export type ChatLinkDestination = Exclude<ChatLinkBehavior, "ask">;

interface AskResult {
  confirmed: boolean;
  dontAskAgain: boolean;
}

export interface ChatLinkBehaviorDeps {
  /** Only the desktop app has browser tabs; everywhere else a link opens externally. */
  hasBrowserTabs(): boolean;
  readBehavior(): Promise<ChatLinkBehavior>;
  /** Null where the desktop app has no dialog to ask with. */
  ask: ((url: string) => Promise<AskResult>) | null;
  remember(behavior: ChatLinkDestination): Promise<void>;
}

function defaultDeps(): ChatLinkBehaviorDeps {
  const askWithCheckbox = getDesktopHost()?.dialog?.askWithCheckbox;
  return {
    hasBrowserTabs: isElectronRuntime,
    readBehavior: async () => (await loadAppSettingsFromStorage()).chatLinkBehavior,
    ask: askWithCheckbox
      ? (url) =>
          askWithCheckbox(i18n.t("serviceUrl.message", { url }), {
            title: i18n.t("chatLink.title"),
            okLabel: i18n.t("serviceUrl.inPaseo"),
            cancelLabel: i18n.t("serviceUrl.externalBrowser"),
            checkboxLabel: i18n.t("serviceUrl.dontAskAgain"),
          })
      : null,
    remember: (chatLinkBehavior) => persistAppSettings({ chatLinkBehavior }),
  };
}

/**
 * Where a web link clicked in an agent chat opens: the user's choice in Settings → Layout → Open
 * location, asking first when that choice is Ask. A remembered answer becomes the choice.
 */
export async function resolveChatLinkDestination(
  url: string,
  deps: ChatLinkBehaviorDeps = defaultDeps(),
): Promise<ChatLinkDestination> {
  if (!deps.hasBrowserTabs()) return "external";
  const behavior = await deps.readBehavior();
  if (behavior !== "ask") return behavior;
  if (!deps.ask) return "external";
  const result = await deps.ask(url);
  const choice: ChatLinkDestination = result.confirmed ? "in-app" : "external";
  if (result.dontAskAgain) await deps.remember(choice);
  return choice;
}
