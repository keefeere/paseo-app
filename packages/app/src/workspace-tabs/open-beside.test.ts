import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({
  default: {
    getItem: vi.fn(async () => null),
    setItem: vi.fn(async () => undefined),
    removeItem: vi.fn(async () => undefined),
  },
}));

import { DEFAULT_APP_SETTINGS } from "@/hooks/use-settings";
import { setPanelInstanceAttributes } from "@/panels/panel-instance-attributes";
import {
  collectAllPanes,
  collectAllTabs,
  findPaneById,
  useWorkspaceLayoutStore,
} from "@/stores/workspace-layout-store";
import {
  openPreferredWorkspacePreview,
  openPreferredWorkspaceTarget,
  openWorkspaceTargetBeside,
  resolveDiscoveredTerminalPlacement,
  resolvePreferredSidePlacement,
} from "@/workspace-tabs/open-beside";
import { workspaceRef } from "@/workspace/ref";

const WORKSPACE = workspaceRef("server-1", "workspace-1");
const WORKSPACE_KEY = WORKSPACE.key;

beforeEach(() => {
  useWorkspaceLayoutStore.setState({
    layoutMode: "split-panes",
    sheetsByWorkspace: {},
    layoutByWorkspace: {},
    explorerSidebarPaneIdByWorkspace: {},
    sidePaneIdByWorkspace: {},
  });
});

describe("openPreferredWorkspacePreview", () => {
  it("opens a compact file preview in the sheet instead of replacing the active file tab", () => {
    const store = useWorkspaceLayoutStore.getState();
    const fileTabId = store.openTab({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "file", path: "src/open.ts" },
      intent: "reveal",
    });
    store.setLayoutMode("compact");

    const tabId = openPreferredWorkspacePreview({
      workspaceKey: WORKSPACE_KEY,
      explorerSidebarPaneId: "explorer",
      lastMainPaneId: "main",
      target: { kind: "file", path: "src/preview.ts" },
      source: "explorerFiles",
      preferences: DEFAULT_APP_SETTINGS.openInSidePane,
    });

    const state = useWorkspaceLayoutStore.getState();
    expect(state.sheetsByWorkspace[WORKSPACE_KEY]?.at(-1)?.tab).toMatchObject({
      tabId,
      target: { kind: "file", path: "src/preview.ts" },
    });
    const root = state.layoutByWorkspace[WORKSPACE_KEY].root;
    expect(findPaneById(root, "main")?.tabIds).toEqual([fileTabId]);
    expect(collectAllTabs(root).find((tab) => tab.tabId === fileTabId)?.target).toEqual({
      kind: "file",
      path: "src/open.ts",
    });
  });
});

describe("previews under a sheet with unsaved work", () => {
  const sheetTarget = { kind: "file" as const, path: "src/draft.ts" };
  let sheetTabId: string | null = null;

  afterEach(() => {
    if (sheetTabId) {
      setPanelInstanceAttributes({ workspace: WORKSPACE, tabId: sheetTabId }, { modified: false });
    }
    sheetTabId = null;
  });

  function previewFile(path: string): string | null {
    return openPreferredWorkspacePreview({
      workspaceKey: WORKSPACE_KEY,
      explorerSidebarPaneId: "explorer",
      lastMainPaneId: "main",
      target: { kind: "file", path },
      source: "explorerFiles",
      preferences: DEFAULT_APP_SETTINGS.openInSidePane,
    });
  }

  it("stacks link previews over the sheet instead of dropping its unsaved work", () => {
    const store = useWorkspaceLayoutStore.getState();
    store.openTab({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "terminal", terminalId: "term-1" },
      intent: "reveal",
    });
    store.setLayoutMode("compact");
    sheetTabId = store.openTab({
      workspaceKey: WORKSPACE_KEY,
      target: sheetTarget,
      intent: "reveal",
    });
    setPanelInstanceAttributes(
      { workspace: WORKSPACE, tabId: sheetTabId ?? "" },
      { modified: true },
    );

    previewFile("src/first.ts");
    previewFile("src/second.ts");

    const state = useWorkspaceLayoutStore.getState();
    expect(state.sheetsByWorkspace[WORKSPACE_KEY]?.map((sheet) => sheet.tab.target)).toEqual([
      sheetTarget,
      { kind: "file", path: "src/first.ts" },
      { kind: "file", path: "src/second.ts" },
    ]);
    const root = state.layoutByWorkspace[WORKSPACE_KEY].root;
    expect(findPaneById(root, "main")?.tabIds).toHaveLength(1);
  });
});

describe("opening beside", () => {
  const sidePreference = { ...DEFAULT_APP_SETTINGS.openInSidePane, subagents: true };

  function openSubagentWithSidePreference(): string | null {
    useWorkspaceLayoutStore.getState().openTab({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "file", path: "src/open.ts" },
      intent: "reveal",
    });
    return openPreferredWorkspaceTarget({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "file", path: "src/subagent.ts" },
      source: "subagents",
      preferences: sidePreference,
    });
  }

  function paneIdHolding(tabId: string | null): string | undefined {
    const root = useWorkspaceLayoutStore.getState().layoutByWorkspace[WORKSPACE_KEY].root;
    return collectAllPanes(root).find((pane) => pane.tabIds.includes(tabId ?? ""))?.id;
  }

  it("follows the side preference where the workspace renders split panes", () => {
    useWorkspaceLayoutStore.getState().setLayoutMode("split-panes");

    const tabId = openSubagentWithSidePreference();

    const sidePaneId = useWorkspaceLayoutStore.getState().sidePaneIdByWorkspace[WORKSPACE_KEY];
    expect(sidePaneId).toEqual(expect.any(String));
    expect(paneIdHolding(tabId)).toBe(sidePaneId);
  });

  it("keeps a single-pane workspace in one pane despite the side preference", () => {
    useWorkspaceLayoutStore.getState().setLayoutMode("single-pane");

    const preferredTabId = openSubagentWithSidePreference();
    const besideTabId = openWorkspaceTargetBeside({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "file", path: "src/beside.ts" },
    });

    expect(useWorkspaceLayoutStore.getState().sidePaneIdByWorkspace[WORKSPACE_KEY]).toBeFalsy();
    expect(paneIdHolding(preferredTabId)).toBe("main");
    expect(paneIdHolding(besideTabId)).toBe("main");
  });
});

describe("terminal open location", () => {
  const onSide = { ...DEFAULT_APP_SETTINGS.openInSidePane, terminals: true };

  function openAgentTab() {
    return useWorkspaceLayoutStore.getState().openTab({
      workspaceKey: WORKSPACE_KEY,
      target: { kind: "agent", agentId: "agent-1" },
      intent: "reveal",
    });
  }

  function reconcileTerminals(terminalIds: string[], preferences = onSide) {
    const terminalPlacement = resolveDiscoveredTerminalPlacement({
      workspaceKey: WORKSPACE_KEY,
      terminalIds,
      preferences,
      hasPendingCreate: false,
    });
    useWorkspaceLayoutStore.getState().reconcileTabs(WORKSPACE_KEY, {
      agentsHydrated: true,
      terminalsHydrated: true,
      activeAgentIds: ["agent-1"],
      autoOpenAgentIds: [],
      standaloneTerminalIds: terminalIds,
      ...(terminalPlacement ? { terminalPlacement } : {}),
    });
  }

  it("opens a discovered terminal in the side pane without moving focus", () => {
    const agentTabId = openAgentTab();
    reconcileTerminals(["term-1"]);

    const layout = useWorkspaceLayoutStore.getState().layoutByWorkspace[WORKSPACE_KEY];
    const sidePaneId = useWorkspaceLayoutStore.getState().sidePaneIdByWorkspace[WORKSPACE_KEY];
    expect(sidePaneId).toBeTruthy();
    const sidePane = findPaneById(layout.root, sidePaneId!);
    const terminalTab = collectAllTabs(layout.root).find((tab) => tab.target.kind === "terminal");
    expect(sidePane?.tabIds).toEqual([terminalTab?.tabId]);
    expect(layout.focusedPaneId).toBe("main");
    expect(findPaneById(layout.root, "main")?.focusedTabId).toBe(agentTabId);
  });

  it("keeps discovered terminals in the ambient pane when the preference is off", () => {
    openAgentTab();
    reconcileTerminals(["term-1"], DEFAULT_APP_SETTINGS.openInSidePane);

    const layout = useWorkspaceLayoutStore.getState().layoutByWorkspace[WORKSPACE_KEY];
    expect(collectAllPanes(layout.root)).toHaveLength(1);
    expect(useWorkspaceLayoutStore.getState().sidePaneIdByWorkspace[WORKSPACE_KEY]).toBeUndefined();
  });

  it("splits nothing for terminals that already have tabs or a create still pending", () => {
    openAgentTab();
    reconcileTerminals(["term-1"], DEFAULT_APP_SETTINGS.openInSidePane);
    expect(
      resolveDiscoveredTerminalPlacement({
        workspaceKey: WORKSPACE_KEY,
        terminalIds: ["term-1"],
        preferences: onSide,
        hasPendingCreate: false,
      }),
    ).toBeUndefined();
    expect(
      resolveDiscoveredTerminalPlacement({
        workspaceKey: WORKSPACE_KEY,
        terminalIds: ["term-2"],
        preferences: onSide,
        hasPendingCreate: true,
      }),
    ).toBeUndefined();
    const layout = useWorkspaceLayoutStore.getState().layoutByWorkspace[WORKSPACE_KEY];
    expect(collectAllPanes(layout.root)).toHaveLength(1);
  });

  it("places a preferred terminal beside the work only where panes split", () => {
    openAgentTab();
    expect(
      resolvePreferredSidePlacement({
        workspaceKey: WORKSPACE_KEY,
        source: "terminals",
        preferences: onSide,
        focus: true,
      }),
    ).toMatchObject({ mode: "pane" });
    useWorkspaceLayoutStore.getState().setLayoutMode("compact");
    expect(
      resolvePreferredSidePlacement({
        workspaceKey: WORKSPACE_KEY,
        source: "terminals",
        preferences: onSide,
        focus: true,
      }),
    ).toBeUndefined();
  });
});
