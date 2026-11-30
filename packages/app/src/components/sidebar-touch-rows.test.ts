import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// Wiring contract: the sidebar's compact/touch rows must resolve minHeight through the
// bySizing gate with the theme-derived touch tokens, never from static density constants
// and never from an `{ xs, md }` literal (which is wrong for iPad wide/touch — the design
// gate resolves touch there). The 44pt touch floor itself is owned by the theme updater
// (appearance/apply.ts); this test proves the stylesheet consumes the tokens.
const SIDEBAR_STYLESHEETS = [
  "sidebar-workspace-list.tsx",
  "sidebar/sidebar-group-toggle-row.tsx",
  "sidebar/sidebar-status-list.tsx",
  "sidebar/sidebar-header-row.tsx",
  "sidebar/sidebar-section-header.tsx",
] as const;

function minHeightInitializers(file: string): ts.Node[] {
  const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: ts.Node[] = [];
  function visit(node: ts.Node) {
    if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "minHeight"
    ) {
      found.push(node.initializer);
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return found;
}

describe("sidebar touch rows", () => {
  it.each(SIDEBAR_STYLESHEETS)(
    "%s resolves minHeight through bySizing with the theme touch/pointer tokens",
    (file) => {
      const expectedTouch = file.endsWith("sidebar-header-row.tsx")
        ? "theme.sidebarRow.touchTightHeight"
        : "theme.sidebarRow.touchMinHeight";
      const expectedPointer = file.endsWith("sidebar-header-row.tsx")
        ? "theme.sidebarRow.tightHeight"
        : "theme.sidebarRow.minHeight";

      const initializers = minHeightInitializers(file);
      expect(initializers.length).toBeGreaterThan(0);

      for (const initializer of initializers) {
        // Not a static `{ xs, md }` literal — the gate resolves the sizing per device.
        expect(ts.isObjectLiteralExpression(initializer)).toBe(false);
        expect(ts.isCallExpression(initializer)).toBe(true);

        const call = initializer as ts.CallExpression;
        expect(ts.isIdentifier(call.expression) && call.expression.text === "bySizing").toBe(true);

        const arg = call.arguments[0];
        expect(ts.isObjectLiteralExpression(arg)).toBe(true);
        const objectArg = arg as ts.ObjectLiteralExpression;
        const props = new Map<string, string>();
        for (const prop of objectArg.properties) {
          if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
            props.set(prop.name.text, prop.initializer.getText(parsedFromSource(file)));
          }
        }
        expect(props.get("touch")).toBe(expectedTouch);
        expect(props.get("pointer")).toBe(expectedPointer);
      }
    },
  );

  it.each(SIDEBAR_STYLESHEETS)(
    "%s has no static density touch literal in a sidebar style",
    (file) => {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      expect(source).not.toContain("density.rowHeight.xs");
      expect(source).not.toContain("density.tightRowHeight.xs");
      expect(source).not.toContain("density.rowHeight.xs".toUpperCase());
    },
  );

  it("centers workspace rows vertically in both project and status lists", () => {
    for (const file of ["sidebar-workspace-list.tsx", "sidebar/sidebar-status-list.tsx"]) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      const block = source.match(/workspaceRow:\s*\{[\s\S]*?\n\s*\},/)?.[0] ?? "";
      expect(block).toContain('justifyContent: "center"');
      expect(block).not.toContain('justifyContent: "flex-start"');
    }
  });

  it("aligns project leading visual slots and kebab triggers to dense row height and titleLineHeight", () => {
    const leadingSource = readFileSync(
      new URL("./sidebar/project-leading-visual.tsx", import.meta.url),
      "utf8",
    );
    expect(leadingSource).toContain("height: theme.sidebarRow.titleLineHeight");
    expect(leadingSource).not.toContain("const LEADING_SLOT_HEIGHT = 20");

    const menuSource = readFileSync(
      new URL("./sidebar/sidebar-workspace-menu.tsx", import.meta.url),
      "utf8",
    );
    expect(menuSource).toContain("Math.min(32, theme.sidebarRow.touchMinHeight)");
    expect(menuSource).toContain("theme.sidebarRow.titleLineHeight");
    expect(menuSource).toContain("top: 0, bottom: 0, left: 8, right: 8");

    const listSource = readFileSync(
      new URL("./sidebar-workspace-list.tsx", import.meta.url),
      "utf8",
    );
    expect(listSource).toContain("Math.min(32, theme.sidebarRow.touchMinHeight)");
    expect(listSource).toContain("top: 0, bottom: 0, left: 8, right: 8");
  });
});

function parsedFromSource(file: string): ts.SourceFile {
  const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}
