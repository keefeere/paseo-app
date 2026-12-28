import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSessionStore } from "@/stores/session-store";
import { resolveWorkspaceMapKeyByIdentity } from "@/utils/workspace-identity";
import { useMemo } from "react";
import { navigateToWorkspace } from "@/stores/navigation-active-workspace-store";
import { navigateToAgent } from "@/utils/navigate-to-agent";
import { getHostRuntimeStore } from "@/runtime/host-runtime";

import { getIsElectron } from "@/constants/platform";
import { createWorkspaceBrowser } from "@/desktop/browser/store";
import { queryClient } from "@/data/query-client";
import { APP_SETTINGS_QUERY_KEY, normalizeAppSettings } from "@/hooks/use-settings/storage";
import { buildWorkspaceTabPersistenceKey } from "@/workspace-tabs/model";
import { resolvePreferredSidePlacement } from "@/workspace-tabs/open-beside";
import { createPluginHostNavigation } from "./host-navigation-model";
import { useSidebarViewStore } from "@/stores/sidebar-view-store";

export function usePluginHostNavigation(
  serverId: string,
): NonNullable<PluginSurfaceProps["navigation"]> {
  return useMemo(
    () =>
      createPluginHostNavigation(serverId, {
        browserAvailable: getIsElectron(),
        isHostRegistered: (targetServerId) =>
          getHostRuntimeStore()
            .getHosts()
            .some((host) => host.serverId === targetServerId),
        openAgent: navigateToAgent,
        openWorkspace: navigateToWorkspace,
        openTerminal: ({ serverId: targetServerId, workspaceId, terminalId }) => {
          const workspaceKey = buildWorkspaceTabPersistenceKey({
            serverId: targetServerId,
            workspaceId,
          });
          const placement = workspaceKey
            ? resolvePreferredSidePlacement({
                workspaceKey,
                source: "terminals",
                // Read when the plugin asks, so the capability stays stable across settings edits.
                preferences: normalizeAppSettings(queryClient.getQueryData(APP_SETTINGS_QUERY_KEY))
                  .openInSidePane,
                focus: true,
              })
            : undefined;
          return navigateToWorkspace({
            serverId: targetServerId,
            workspaceId,
            target: { kind: "terminal", terminalId },
            placement,
          });
        },
        createBrowser: createWorkspaceBrowser,
        focusHost: (targetServerId) => useSidebarViewStore.getState().focusHost(targetServerId),
        resolveWorkspace: ({ serverId: targetServerId, workspaceId }) =>
          resolveWorkspaceMapKeyByIdentity({
            workspaces: useSessionStore.getState().sessions[targetServerId]?.workspaces,
            workspaceId,
          }),
      }),
    [serverId],
  );
}
