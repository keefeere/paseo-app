import type {
  SidebarProjectEntry,
  SidebarWorkspacePlacement,
} from "@/hooks/use-sidebar-workspaces-list";
import { createProjectIconTarget, type ProjectIconTarget } from "@/projects/icon-target";

export interface SidebarProjectHostTarget {
  serverId: string;
  projectId: string;
  iconWorkingDir: string;
  customIconRevision?: string | null;
  iconRevision?: string;
}

export type SidebarProjectTrailingAction =
  | { kind: "new_workspace"; target: SidebarProjectHostTarget }
  | { kind: "none" };

export interface SidebarProjectSectionRowModel {
  kind: "project_section";
  chevron: "expand" | "collapse";
  trailingAction: SidebarProjectTrailingAction;
}

export interface SidebarProjectWorkspaceRowModel {
  kind: "project_workspace";
  chevron: null;
  workspace: SidebarWorkspacePlacement;
  trailingAction: SidebarProjectTrailingAction;
}

export type SidebarProjectRowModel =
  | SidebarProjectSectionRowModel
  | SidebarProjectWorkspaceRowModel;

const EMPTY_MULTIPLICITY_MAP: ReadonlyMap<string, boolean> = new Map();
function hostTarget(input: {
  serverId: string;
  projectId: string;
  iconWorkingDir: string;
  customIconRevision?: string | null;
  iconRevision?: string;
}): SidebarProjectHostTarget | null {
  const iconWorkingDir = input.iconWorkingDir.trim();
  if (!input.serverId || !iconWorkingDir) {
    return null;
  }
  return {
    serverId: input.serverId,
    projectId: input.projectId,
    iconWorkingDir,
    customIconRevision: input.customIconRevision,
    iconRevision: input.iconRevision,
  };
}

export function shouldRenderProjectChildren(input: {
  rowModel: SidebarProjectRowModel;
  collapsed: boolean;
}): boolean {
  return !input.collapsed && input.rowModel.kind !== "project_workspace";
}

export function shouldFlattenSidebarProject(input: {
  flattenSingleWorkspaceProjects?: boolean;
  totalWorkspaceCount: number;
  visibleWorkspaceCount: number;
}): boolean {
  return (
    input.flattenSingleWorkspaceProjects === true &&
    input.totalWorkspaceCount === 1 &&
    input.visibleWorkspaceCount === 1
  );
}

export function resolveSidebarProjectIconTarget(
  project: SidebarProjectEntry,
): SidebarProjectHostTarget | null {
  for (const host of project.hosts) {
    const target = hostTarget(host);
    if (target) {
      return target;
    }
  }
  return null;
}

export type SidebarProjectIconTarget = ProjectIconTarget;

export function resolveSidebarProjectIconTargets(
  projects: readonly SidebarProjectEntry[],
): SidebarProjectIconTarget[] {
  return projects.flatMap((project) => {
    const target = resolveSidebarProjectIconTarget(project);
    const iconTarget = target
      ? createProjectIconTarget({ projectViewKey: project.viewKey, placement: target })
      : null;
    return iconTarget ? [iconTarget] : [];
  });
}

export function resolveSidebarProjectLocalPath(
  project: SidebarProjectEntry,
  localServerId: string | null,
): string {
  if (!localServerId) return "";
  return project.hosts.find((host) => host.serverId === localServerId)?.iconWorkingDir.trim() ?? "";
}

// A project can host a brand-new workspace on a host when that host can create a
// git worktree (git projects) OR the host supports running multiple independent
// workspaces per directory (`workspaceMultiplicity`), which is what lets non-git
// directories add a second workspace. Mirrors the gate used by the global "New
// workspace" affordances (use-global-new-workspace-action.ts and left-sidebar's
// SidebarNewWorkspaceHeaderRow): `canCreateWorktree || supportsMultiplicity`.
function resolveNewWorkspaceTarget(
  project: SidebarProjectEntry,
  supportsMultiplicityByServerId: ReadonlyMap<string, boolean>,
  preferredServerId: string | null | undefined,
): SidebarProjectHostTarget | null {
  let fallbackTarget: SidebarProjectHostTarget | null = null;
  for (const host of project.hosts) {
    if (
      host.worktreeSupport === "unsupported" &&
      !supportsMultiplicityByServerId.get(host.serverId)
    ) {
      continue;
    }
    const target = hostTarget(host);
    if (!target) continue;
    if (host.serverId === preferredServerId) return target;
    fallbackTarget ??= target;
  }
  return fallbackTarget;
}

function projectTrailingAction(
  project: SidebarProjectEntry,
  supportsMultiplicityByServerId: ReadonlyMap<string, boolean>,
  preferredServerId: string | null | undefined,
): SidebarProjectTrailingAction {
  const target = resolveNewWorkspaceTarget(
    project,
    supportsMultiplicityByServerId,
    preferredServerId,
  );
  return target ? { kind: "new_workspace", target } : { kind: "none" };
}

export function buildSidebarProjectRowModel(input: {
  project: SidebarProjectEntry;
  collapsed: boolean;
  preferredServerId?: string | null;
  flattenSingleWorkspaceProjects?: boolean;
  supportsMultiplicityByServerId?: ReadonlyMap<string, boolean>;
  /** Total workspaces across all hosts before pinned removal — the flatten gate counts these. */
  totalWorkspaceCount?: number;
}): SidebarProjectRowModel {
  const trailingAction = projectTrailingAction(
    input.project,
    input.supportsMultiplicityByServerId ?? EMPTY_MULTIPLICITY_MAP,
    input.preferredServerId,
  );
  const [workspace] = input.project.workspaces;
  const totalWorkspaceCount = input.totalWorkspaceCount ?? input.project.workspaces.length;
  if (
    shouldFlattenSidebarProject({
      flattenSingleWorkspaceProjects: input.flattenSingleWorkspaceProjects,
      totalWorkspaceCount,
      visibleWorkspaceCount: input.project.workspaces.length,
    }) &&
    workspace
  ) {
    return { kind: "project_workspace", chevron: null, workspace, trailingAction };
  }
  return {
    kind: "project_section",
    chevron: input.collapsed ? "expand" : "collapse",
    trailingAction,
  };
}
