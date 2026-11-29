import { beforeEach, describe, expect, it, vi } from "vitest";
import { SPACING, type Theme } from "@/styles/theme";
import { applyAppearance, type AppearanceInput } from "@/appearance/apply";
import { bySizing, resolveControlSizing } from "@/components/ui/control-geometry";

// Same hoisted-spy pattern as appearance/apply.test.ts: capture the updater the
// appearance updater passes to UnistylesRuntime.updateTheme, then run it against a fake theme.
const { runtime, updateTheme } = vi.hoisted(() => {
  const updateThemeSpy = vi.fn();
  return {
    runtime: { themeName: undefined as string | undefined, updateTheme: updateThemeSpy },
    updateTheme: updateThemeSpy,
  };
});
vi.mock("react-native-unistyles", () => ({ UnistylesRuntime: runtime }));

interface FakeTheme {
  colorScheme: "light" | "dark";
  fontFamily: { ui: string; mono: string };
  fontSize: {
    code: number;
    content: number;
    sm: number;
    base: number;
    lg: number;
    xl: number;
    "2xl": number;
    "3xl": number;
    "4xl": number;
  };
  lineHeight: { diff: number };
  spacing: Record<keyof typeof SPACING, number>;
  textSpacing: Record<keyof typeof SPACING, number>;
  textLineHeight: number;
  sidebarSpacing: Record<keyof typeof SPACING, number>;
  sidebarRow: {
    minHeight: number;
    controlHeight: number;
    lineHeight: number;
    tightHeight: number;
    touchMinHeight: number;
    touchTightHeight: number;
    titleLineHeight: number;
    metaLineHeight: number;
    navMinHeight: number;
  };
  uiRow: { tightHeight: number; controlSm: number; controlMd: number };
  contentMaxWidth: Theme["contentMaxWidth"];
  colors: { foreground: string; syntax: Record<string, string> };
}

function makeFakeTheme(): FakeTheme {
  return {
    colorScheme: "dark",
    fontFamily: { ui: "seed-ui-stack", mono: "seed-mono-stack" },
    fontSize: {
      code: 12,
      content: 15,
      sm: 12,
      base: 14,
      lg: 16,
      xl: 18,
      "2xl": 20,
      "3xl": 22,
      "4xl": 26,
    },
    lineHeight: { diff: 22 },
    spacing: { ...SPACING },
    textSpacing: { ...SPACING },
    textLineHeight: 1.4,
    sidebarSpacing: { ...SPACING },
    sidebarRow: {
      minHeight: 24,
      controlHeight: 24,
      lineHeight: 20,
      tightHeight: 28,
      touchMinHeight: 44,
      touchTightHeight: 44,
      titleLineHeight: 20,
      metaLineHeight: 16,
      navMinHeight: 52,
    },
    uiRow: { tightHeight: 28, controlSm: 28, controlMd: 32 },
    contentMaxWidth: 820,
    colors: { foreground: "#fff", syntax: {} },
  };
}

function makeInput(overrides: Partial<AppearanceInput> = {}): AppearanceInput {
  return {
    uiFontFamily: "",
    monoFontFamily: "",
    uiBaseFontSize: 14,
    contentFontSize: 15,
    uiSpacingPercent: 100,
    textSpacingPercent: 100,
    textLineHeightPercent: 140,
    sidebarSpacingPercent: 100,
    codeFontSize: 12,
    contentMaxWidth: 820,
    syntaxTheme: "one",
    ...overrides,
  };
}

type ThemeUpdater = (theme: FakeTheme) => FakeTheme;

function applyAt(percent: number): FakeTheme {
  updateTheme.mockClear();
  applyAppearance(makeInput({ sidebarSpacingPercent: percent }));
  const updater = updateTheme.mock.calls[0]?.[1] as unknown as ThemeUpdater;
  return updater(makeFakeTheme());
}

const PERCENTS = [0, 50, 100, 125] as const;

describe("sidebar row geometry at 0/50/100/125%", () => {
  beforeEach(() => {
    updateTheme.mockClear();
    runtime.themeName = undefined;
  });

  it("resolves the row minHeight the same way the stylesheet does, per layout", () => {
    for (const percent of PERCENTS) {
      const theme = applyAt(percent);
      const rowMinHeight = bySizing(
        { touch: theme.sidebarRow.touchMinHeight, pointer: theme.sidebarRow.minHeight },
        true, // iPad wide with touch primary
      );
      const rowMinHeightPointer = bySizing(
        { touch: theme.sidebarRow.touchMinHeight, pointer: theme.sidebarRow.minHeight },
        false, // desktop / wide pointer
      );

      // Compact layout is always touch-sized, regardless of the device's primary input.
      expect(rowMinHeight.xs).toBe(theme.sidebarRow.touchMinHeight);
      // iPad wide with touch primary: still touch-sized.
      expect(rowMinHeight.md).toBe(theme.sidebarRow.touchMinHeight);
      // Wide pointer: pointer-sized.
      expect(rowMinHeightPointer.md).toBe(theme.sidebarRow.minHeight);

      // The compact/wide gate itself.
      expect(resolveControlSizing({ compactLayout: true, touchPrimaryPointer: false })).toBe(
        "touch",
      );
      expect(resolveControlSizing({ compactLayout: false, touchPrimaryPointer: true })).toBe(
        "touch",
      );
      expect(resolveControlSizing({ compactLayout: false, touchPrimaryPointer: false })).toBe(
        "pointer",
      );
    }
  });

  it("keeps 100% at the current 44pt footprint and tightens below it", () => {
    const [zero, fifty, hundred, hundredTwentyFive] = PERCENTS.map(applyAt);

    // iPhone row height: 28pt at 0%, 36pt at 50%, 44pt at 100% (the current default),
    // 55pt at 125%. The 44pt HIG recommendation is deliberately exceeded in the 0-100%
    // range — denser settings deliberately use touch targets below that recommendation.
    expect(zero.sidebarRow.touchMinHeight).toBe(28);
    expect(fifty.sidebarRow.touchMinHeight).toBe(36);
    expect(hundred.sidebarRow.touchMinHeight).toBe(44);
    expect(hundredTwentyFive.sidebarRow.touchMinHeight).toBe(55);

    // Tight rows (header rows) take the same touch curve.
    expect(zero.sidebarRow.touchTightHeight).toBe(28);
    expect(fifty.sidebarRow.touchTightHeight).toBe(36);
    expect(hundred.sidebarRow.touchTightHeight).toBe(44);
    expect(hundredTwentyFive.sidebarRow.touchTightHeight).toBe(55);

    // Workspace row content line heights scale with the slider: 18/14pt at 0%, 19/15pt at 50%,
    // 20/16pt at 100% (the current fixed values).
    expect(zero.sidebarRow.titleLineHeight).toBe(18);
    expect(zero.sidebarRow.metaLineHeight).toBe(15);
    expect(fifty.sidebarRow.titleLineHeight).toBe(19);
    expect(fifty.sidebarRow.metaLineHeight).toBe(15);
    expect(hundred.sidebarRow.titleLineHeight).toBe(20);
    expect(hundred.sidebarRow.metaLineHeight).toBe(16);

    // Settings category rows keep their 52pt 100% default and tighten below it.
    expect(zero.sidebarRow.navMinHeight).toBe(36);
    expect(fifty.sidebarRow.navMinHeight).toBe(44);
    expect(hundred.sidebarRow.navMinHeight).toBe(52);
    expect(hundredTwentyFive.sidebarRow.navMinHeight).toBe(60);

    // The floor never clips the title line (18pt at 0%) or the `sm` control height, and the
    // 100% default never exceeds the current 44pt footprint.
    for (const theme of [zero, fifty, hundred, hundredTwentyFive]) {
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(28);
      expect(theme.sidebarRow.touchTightHeight).toBeGreaterThanOrEqual(28);
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(
        theme.sidebarRow.titleLineHeight,
      );
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(
        theme.sidebarRow.metaLineHeight,
      );
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(theme.sidebarRow.lineHeight);
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(
        theme.sidebarRow.controlHeight,
      );
      // 100% keeps the current 44pt footprint — never above it.
      if (theme === hundred) {
        expect(theme.sidebarRow.touchMinHeight).toBeLessThanOrEqual(44);
      }
    }

    // Pointer rows shrink in the 0-100% range.
    expect(zero.sidebarRow.minHeight).toBeLessThan(hundred.sidebarRow.minHeight);
    expect(fifty.sidebarRow.minHeight).toBeLessThan(hundred.sidebarRow.minHeight);
  });

  it("scales the visible spacing that remains in the 0-100% range", () => {
    for (const percent of PERCENTS) {
      const theme = applyAt(percent);
      const ratio = percent / 100;

      // Row vertical padding (inside the 44pt floor on iPhone, but the gap and
      // list padding are visible there).
      expect(theme.sidebarSpacing[2]).toBeCloseTo(SPACING[2] * ratio);
      expect(theme.sidebarSpacing[1]).toBeCloseTo(SPACING[1] * ratio);
      // Group block and list trailing padding.
      expect(theme.sidebarSpacing[3]).toBeCloseTo(SPACING[3] * ratio);
      expect(theme.sidebarSpacing[4]).toBeCloseTo(SPACING[4] * ratio);
    }
  });

  it("scales the pointer tight-row height down to its 16pt floor at 0%", () => {
    const [zero, fifty, hundred] = PERCENTS.slice(0, 3).map(applyAt);
    expect(zero.sidebarRow.tightHeight).toBe(16);
    // 28 * 0.5 = 14, below the 16pt floor.
    expect(fifty.sidebarRow.tightHeight).toBe(16);
    expect(hundred.sidebarRow.tightHeight).toBe(28);
  });

  it("keeps the touch row above its pointer floor at every percent", () => {
    for (const percent of PERCENTS) {
      const theme = applyAt(percent);
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(theme.sidebarRow.minHeight);
      expect(theme.sidebarRow.touchTightHeight).toBeGreaterThanOrEqual(
        theme.sidebarRow.tightHeight,
      );
    }
  });
});

describe("sidebar row geometry at larger font sizes", () => {
  beforeEach(() => {
    updateTheme.mockClear();
    runtime.themeName = undefined;
  });

  function applyAtFont(percent: number, uiBaseFontSize: number): FakeTheme {
    updateTheme.mockClear();
    applyAppearance(makeInput({ sidebarSpacingPercent: percent, uiBaseFontSize }));
    const updater = updateTheme.mock.calls[0]?.[1] as unknown as ThemeUpdater;
    return updater(makeFakeTheme());
  }

  it("floors the line heights on the font size so large text never clips the rows", () => {
    for (const percent of PERCENTS) {
      const theme = applyAtFont(percent, 20);
      // 20pt base: 1.3x = 26pt title line height floor.
      expect(theme.sidebarRow.titleLineHeight).toBeGreaterThanOrEqual(26);
      // sm scales proportionally: round(12 * 20/14) = 17pt, 1.25x = 21pt floor.
      expect(theme.sidebarRow.metaLineHeight).toBeGreaterThanOrEqual(21);
      // The touch floor never drops below the title line height, so the title never clips.
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(
        theme.sidebarRow.titleLineHeight,
      );
      // The row renders at max(floor, title + meta); the floor never clips the content.
      expect(theme.sidebarRow.touchMinHeight).toBeGreaterThanOrEqual(28);
    }
  });

  it("keeps 100% at its 44pt/52pt defaults at default font size", () => {
    const theme = applyAtFont(100, 14);
    expect(theme.sidebarRow.touchMinHeight).toBe(44);
    expect(theme.sidebarRow.navMinHeight).toBe(52);
    expect(theme.sidebarRow.titleLineHeight).toBe(20);
    expect(theme.sidebarRow.metaLineHeight).toBe(16);
  });

  it("grows the row floors with the font without changing the 100% shape", () => {
    const defaultTheme = applyAtFont(100, 14);
    const largeTheme = applyAtFont(100, 20);
    // At 100% the floors keep their default shape; only the line-height floors grow.
    expect(largeTheme.sidebarRow.touchMinHeight).toBe(defaultTheme.sidebarRow.touchMinHeight);
    expect(largeTheme.sidebarRow.navMinHeight).toBe(defaultTheme.sidebarRow.navMinHeight);
    expect(largeTheme.sidebarRow.titleLineHeight).toBeGreaterThan(
      defaultTheme.sidebarRow.titleLineHeight,
    );
    expect(largeTheme.sidebarRow.metaLineHeight).toBeGreaterThan(
      defaultTheme.sidebarRow.metaLineHeight,
    );
  });
});

describe("sidebar nav block geometry (service rows)", () => {
  beforeEach(() => {
    updateTheme.mockClear();
    runtime.themeName = undefined;
  });

  it("tightens the nav block gap and paddings with the slider, 100% unchanged", () => {
    for (const percent of PERCENTS) {
      const theme = applyAt(percent);
      const ratio = percent / 100;

      // Nav row gap: sidebarSpacing[0.5] — 2pt at 100%, 0 at 0%.
      expect(theme.sidebarSpacing[0.5]).toBeCloseTo(SPACING[0.5] * ratio);
      // Nav group bottom padding: sidebarSpacing[1.5] — 6pt at 100%, 0 at 0%.
      expect(theme.sidebarSpacing[1.5]).toBeCloseTo(SPACING[1.5] * ratio);
      // Mobile nav top padding: sidebarSpacing[2] — 8pt at 100%, 0 at 0%.
      expect(theme.sidebarSpacing[2]).toBeCloseTo(SPACING[2] * ratio);
    }

    // 100% keeps the current footprint: gap 2, paddingBottom 6, paddingTop 8.
    const hundred = applyAt(100);
    expect(hundred.sidebarSpacing[0.5]).toBe(2);
    expect(hundred.sidebarSpacing[1.5]).toBe(6);
    expect(hundred.sidebarSpacing[2]).toBe(8);

    // 0% is visibly tighter than 100% — the service rows are the point of the change.
    const zero = applyAt(0);
    expect(zero.sidebarSpacing[0.5]).toBe(0);
    expect(zero.sidebarSpacing[1.5]).toBe(0);
    expect(zero.sidebarSpacing[2]).toBe(0);
    expect(zero.sidebarRow.touchMinHeight).toBe(28);
  });

  it("keeps the nav row minHeight tied to the touch curve, not a literal", () => {
    for (const percent of PERCENTS) {
      const theme = applyAt(percent);
      const navRowHeight = bySizing(
        { touch: theme.sidebarRow.touchTightHeight, pointer: theme.sidebarRow.tightHeight },
        true, // iPad wide with touch primary
      );
      expect(navRowHeight.xs).toBe(theme.sidebarRow.touchTightHeight);
      expect(navRowHeight.md).toBe(theme.sidebarRow.touchTightHeight);
    }
  });
});
