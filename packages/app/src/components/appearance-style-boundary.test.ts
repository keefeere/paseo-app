import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { darkTheme } from "@/styles/theme";
import { appearanceStyleBoundaryKey, spacingStyleBoundaryKey } from "./appearance-style-boundary";

describe("appearanceStyleBoundaryKey", () => {
  it("changes when content size changes without any other appearance token changing", () => {
    const contentOnlyChange = {
      ...darkTheme,
      fontSize: { ...darkTheme.fontSize, content: darkTheme.fontSize.content + 1 },
    };

    expect(appearanceStyleBoundaryKey(contentOnlyChange)).not.toBe(
      appearanceStyleBoundaryKey(darkTheme),
    );
  });

  it.each(["spacing", "textSpacing", "sidebarSpacing"] as const)(
    "changes when the %s axis changes without any font or row changing",
    (axis) => {
      const scaled = Object.fromEntries(
        Object.entries(darkTheme[axis]).map(([step, value]) => [step, value * 0.75]),
      );
      expect(appearanceStyleBoundaryKey({ ...darkTheme, [axis]: scaled })).not.toBe(
        appearanceStyleBoundaryKey(darkTheme),
      );
    },
  );

  it("changes when the text line height changes", () => {
    expect(appearanceStyleBoundaryKey({ ...darkTheme, textLineHeight: 1.6 })).not.toBe(
      appearanceStyleBoundaryKey(darkTheme),
    );
  });
});

describe("spacingStyleBoundaryKey", () => {
  it("ignores font, color and theme changes so retained surfaces keep their nodes", () => {
    const changed = {
      ...darkTheme,
      fontSize: { ...darkTheme.fontSize, content: darkTheme.fontSize.content + 4 },
      colors: { ...darkTheme.colors, foreground: "#123456" },
    };
    expect(spacingStyleBoundaryKey(changed)).toBe(spacingStyleBoundaryKey(darkTheme));
  });

  it("changes when a spacing slider changes", () => {
    const spacing = Object.fromEntries(
      Object.entries(darkTheme.spacing).map(([step, value]) => [step, value * 0.75]),
    );
    expect(
      spacingStyleBoundaryKey({ ...darkTheme, spacing: spacing as typeof darkTheme.spacing }),
    ).not.toBe(spacingStyleBoundaryKey(darkTheme));
  });
});

// This is a placement contract against the production JSX, not a simulated native mount.
// Native Gesture Handler/Fabric lifetime behavior is verified on the release app.
describe("retained native gesture host appearance placement", () => {
  it.each([["../app/_layout.tsx", ["sidebarChrome", "themedSidebarChrome"], true]] as const)(
    "keeps native hosts outside appearance keys in %s",
    (path, hosts, hasWebKeys) => {
      const source = ts.createSourceFile(
        path,
        readFileSync(new URL(path, import.meta.url), "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      let hostsFound = 0;
      let webKeysFound = 0;
      function visit(node: ts.Node) {
        let name: string | undefined;
        if (ts.isIdentifier(node)) name = node.text;
        if (ts.isJsxSelfClosingElement(node)) name = node.tagName.getText(source);
        if (name && hosts.some((host) => host === name)) {
          hostsFound++;
          let webOnly = false;
          let keyed = false;
          for (
            let child = node, parent = node.parent;
            parent;
            child = parent, parent = parent.parent
          ) {
            if (
              ts.isIfStatement(parent) &&
              parent.expression.getText(source) === "isWeb" &&
              parent.thenStatement === child
            )
              webOnly = true;
            if (
              ts.isJsxElement(parent) &&
              parent.openingElement.tagName.getText(source) === "AppearanceStyleBoundary"
            )
              keyed = true;
          }
          if (keyed && webOnly) webKeysFound++;
          expect(keyed && !webOnly, `${name} is remounted on native appearance changes`).toBe(
            false,
          );
        }
        ts.forEachChild(node, visit);
      }
      visit(source);
      expect(hostsFound).toBeGreaterThan(0);
      if (hasWebKeys) expect(webKeysFound).toBeGreaterThan(0);
    },
  );
});
