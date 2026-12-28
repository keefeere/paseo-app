import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import type { NavigateToWorkspaceInput } from "@/stores/navigation-active-workspace-store";
import { parseServerIdFromPathname } from "@/utils/host-routes";
import { isHttpUrl } from "@/utils/http-url";

interface HostNavigationOwner {
  browserAvailable: boolean;
  isHostRegistered(serverId: string): boolean;
  openAgent(input: { serverId: string; agentId: string }): string;
  openWorkspace(input: NavigateToWorkspaceInput): string;
  openTerminal(input: { serverId: string; workspaceId: string; terminalId: string }): string;
  resolveWorkspace(input: { serverId: string; workspaceId: string }): string | null;
  createBrowser(input: { initialUrl: string }): { browserId: string };
  focusHost(serverId: string): void;
}

export function createPluginHostNavigation(
  serverId: string,
  owner: HostNavigationOwner,
): NonNullable<PluginSurfaceProps["navigation"]> {
  const focusRouteHost = (route: string) => {
    const destinationServerId = parseServerIdFromPathname(route);
    if (destinationServerId && owner.isHostRegistered(destinationServerId)) {
      owner.focusHost(destinationServerId);
    }
  };

  /** The workspace on the requested host, or a thrown error the plugin can show. */
  const requireWorkspace = (workspaceId: string, targetServerId: string | undefined) => {
    if (!workspaceId.trim()) throw new Error("workspaceId is required.");
    const destinationServerId = targetServerId ?? serverId;
    const destinationWorkspaceId = owner.resolveWorkspace({
      serverId: destinationServerId,
      workspaceId,
    });
    if (!destinationWorkspaceId) throw new Error("Workspace is unavailable on the requested host.");
    return { serverId: destinationServerId, workspaceId: destinationWorkspaceId };
  };

  return {
    supportsFocusHost: true,
    openTerminal: ({ workspaceId, terminalId, serverId: targetServerId }) => {
      if (!terminalId.trim()) throw new Error("terminalId is required.");
      owner.openTerminal({ ...requireWorkspace(workspaceId, targetServerId), terminalId });
    },
    openAgent: ({ agentId, serverId: targetServerId, focusHost }) => {
      const route = owner.openAgent({ serverId: targetServerId ?? serverId, agentId });
      if (focusHost) focusRouteHost(route);
    },
    openWorkspace: ({ workspaceId, serverId: targetServerId, focusHost }) => {
      const route = owner.openWorkspace({ serverId: targetServerId ?? serverId, workspaceId });
      if (focusHost) focusRouteHost(route);
    },
    openBrowser: owner.browserAvailable
      ? ({ url, workspaceId, serverId: targetServerId }) => {
          if (!isHttpUrl(url)) throw new Error("Only absolute HTTP(S) URLs are supported.");
          const destination = requireWorkspace(workspaceId, targetServerId);
          const { browserId } = owner.createBrowser({ initialUrl: url });
          owner.openWorkspace({ ...destination, target: { kind: "browser", browserId } });
        }
      : undefined,
  };
}
