import { describe, expect, it } from "vitest";
import { iconSizeFor, type ControlSizing } from "@/components/ui/control-geometry";

import { initialUiBaseFontSize } from "@/constants/presentation";
import { SPACING } from "@/styles/theme";
import {
  groupHeaderHitSlop,
  sidebarMetrics,
  sidebarSpacingRatio,
  leadingLineGap,
  sectionHeaderHitSlop,
  SIDEBAR_SECTION_RULE,
  type SidebarItemKind,
} from "./sidebar-metrics";

// The unit runtime has no touch primary pointer: `xs` holds the touch value, `md` the pointer one.
interface Layout {
  xs: number;
  md: number;
}
const BREAKPOINT = { touch: "xs", pointer: "md" } as const satisfies Record<ControlSizing, string>;
function at(value: unknown, sizing: ControlSizing): number {
  // Equal touch and pointer values collapse to one number.
  if (typeof value === "number") return value;
  return (value as Layout)[BREAKPOINT[sizing]];
}

const metrics = sidebarMetrics(initialUiBaseFontSize);
const KINDS: SidebarItemKind[] = ["row", "headerRow", "groupHeader", "link"];
const SIZINGS: ControlSizing[] = ["touch", "pointer"];
/** The two distances the sidebar spaces sections by. */
const TITLE_TO_CONTENT = { touch: 16, pointer: 21 };
const SECTION_TO_TITLE = { touch: 32, pointer: 29 };

/**
 * Where each kind draws, from its own layout: a one-line item centres its glyph or label, a
 * workspace row centres its avatar on its title line, and touch-sized ends on its meta line.
 */
function drawnContent(kind: SidebarItemKind, sizing: ControlSizing) {
  const height = at(
    {
      row: metrics.rowHeight,
      link: metrics.linkHeight,
      groupHeader: metrics.groupHeight,
      headerRow: metrics.compactHeight,
    }[kind],
    sizing,
  );
  const glyph = iconSizeFor("md")[sizing];
  if (kind === "link") {
    const inset = (height - metrics.textLine) / 2;
    return { top: inset, bottomInset: inset };
  }
  if (kind === "row") {
    const avatarInset = metrics.rowPadding + (metrics.titleLine - glyph) / 2;
    return {
      top: avatarInset,
      bottomInset: sizing === "touch" ? metrics.rowPadding : avatarInset,
    };
  }
  const inset = (height - glyph) / 2;
  return { top: inset, bottomInset: inset };
}

describe("sidebar section spacing", () => {
  for (const sizing of SIZINGS) {
    describe(sizing, () => {
      for (const kind of KINDS) {
        it(`puts the first ${kind}'s glyph the same distance under the title line`, () => {
          const titleToGlyph =
            at(metrics.sectionBottom, sizing) +
            at(metrics.lead(kind), sizing) +
            drawnContent(kind, sizing).top;
          expect(titleToGlyph).toBe(TITLE_TO_CONTENT[sizing]);
        });

        it(`puts the next title line the same distance under a last ${kind}`, () => {
          const contentToTitle =
            drawnContent(kind, sizing).bottomInset +
            metrics.itemGap +
            at(metrics.tail(kind), sizing) +
            at(SIDEBAR_SECTION_RULE, sizing) +
            at(metrics.sectionTop, sizing);
          expect(contentToTitle).toBe(SECTION_TO_TITLE[sizing]);
        });
      }
    });
  }

  it("ends a folded touch section as an open one ends, and stacks folded pointer bars", () => {
    const foldedTitleToNextTitle = (sizing: ControlSizing) =>
      at(metrics.sectionBottom, sizing) +
      at(metrics.foldedTail, sizing) +
      at(SIDEBAR_SECTION_RULE, sizing) +
      at(metrics.sectionTop, sizing);
    expect(foldedTitleToNextTitle("touch")).toBe(SECTION_TO_TITLE.touch);
    expect(at(metrics.foldedTail, "pointer")).toBe(0);
  });

  it("draws section rules only pointer-sized", () => {
    expect(at(SIDEBAR_SECTION_RULE, "touch")).toBe(0);
    expect(at(SIDEBAR_SECTION_RULE, "pointer")).toBe(1);
  });

  it("puts the first title under the phone's close-button line as under a section", () => {
    const LINE = 44;
    const glyph = iconSizeFor("sm");
    const gap = leadingLineGap(LINE, glyph);
    for (const sizing of SIZINGS) {
      const glyphToTitle =
        (LINE - glyph[sizing]) / 2 +
        at(gap, sizing) +
        at(SIDEBAR_SECTION_RULE, sizing) +
        at(metrics.sectionTop, sizing);
      expect(glyphToTitle).toBe(SECTION_TO_TITLE[sizing]);
    }
  });
});

describe("sidebar rows scale with the interface size", () => {
  it("uses the current platform default", () => {
    expect(sidebarMetrics(initialUiBaseFontSize).scale).toBe(1);
    expect(sidebarMetrics(21).scale).toBe(21 / initialUiBaseFontSize);
  });
  it.each([
    { baseline: 14, title: 30, group: 45, lead: 5.5, tail: 13.5 },
    { baseline: 15, title: 28, group: 42, lead: 5, tail: 13 },
  ])("scales geometry from $baseline", ({ baseline: base, title, group, lead, tail }) => {
    expect(sidebarMetrics(10, base).scale).toBe(1);
    expect(sidebarMetrics(base, base).scale).toBe(1);
    const enlarged = sidebarMetrics(21, base);
    expect(enlarged.itemGap).toBe(3);
    expect(enlarged.titleLine).toBe(title);
    expect(at(enlarged.groupHeight, "pointer")).toBe(group);
    expect(at(enlarged.lead("groupHeader"), "pointer")).toBe(lead);
    expect(at(enlarged.tail("groupHeader"), "pointer")).toBe(tail);
  });
});

it("adds a rule without shrinking the scaled desktop header", () => {
  const { sectionHeight, ruledHeight } = sidebarMetrics(16, 14);
  expect(at(ruledHeight, "pointer")).toBe(at(sectionHeight, "pointer") + 1);
});

// Fork: the Sidebar row spacing slider tightens rows, headers and section gaps on both sizings.
describe("sidebar rows follow the Sidebar row spacing slider", () => {
  const heightsOf = (m: ReturnType<typeof sidebarMetrics>) => ({
    row: m.rowHeight,
    group: m.groupHeight,
    link: m.linkHeight,
    compact: m.compactHeight,
    section: m.sectionHeight,
  });

  it("keeps every value at 100%", () => {
    const full = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 1);
    expect(heightsOf(full)).toEqual(heightsOf(metrics));
    expect(full).toEqual(
      expect.objectContaining({
        rowPadding: 8,
        itemGap: 2,
        titleLine: 20,
        metaLine: 16,
        compactPadding: 4,
        groupPadding: 14,
      }),
    );
  });

  it("reads the slider back from the theme's sidebar ramp", () => {
    const ramp = (ratio: number) =>
      Object.fromEntries(
        Object.entries(SPACING).map(([step, value]) => [step, value * ratio]),
      ) as typeof SPACING;
    expect(sidebarSpacingRatio({ sidebarSpacing: ramp(0.5) })).toBe(0.5);
    expect(sidebarSpacingRatio({ sidebarSpacing: ramp(0) })).toBe(0);
  });

  for (const sizing of SIZINGS) {
    it(`tightens ${sizing} rows, headers and section gaps below 100%`, () => {
      const half = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0.5);
      const zero = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0);
      for (const [name, value] of Object.entries(heightsOf(half))) {
        const full = at(heightsOf(metrics)[name as keyof ReturnType<typeof heightsOf>], sizing);
        const tightest = at(heightsOf(zero)[name as keyof ReturnType<typeof heightsOf>], sizing);
        expect(at(value, sizing), name).toBeLessThanOrEqual(full);
        expect(tightest, name).toBeLessThanOrEqual(at(value, sizing));
        // Touch boxes stop at the 28pt minimum hit region; pointer boxes keep tightening.
        if (sizing === "pointer") expect(tightest, name).toBeLessThan(at(value, sizing));
      }
      expect(at(half.lead("groupHeader"), sizing)).toBeLessThanOrEqual(
        at(metrics.lead("groupHeader"), sizing),
      );
      expect(at(half.tail("row"), sizing)).toBeLessThan(at(metrics.tail("row"), sizing));
    });

    it(`keeps the ${sizing} glyphs and text lines readable at 0%`, () => {
      const zero = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0);
      expect(zero.titleLine).toBe(metrics.titleLine - 2);
      expect(zero.metaLine).toBe(metrics.metaLine - 1);
      expect(zero.textLine).toBe(metrics.textLine);
      expect(at(zero.groupHeight, sizing)).toBeGreaterThan(iconSizeFor("md")[sizing]);
    });

    it(`spaces ${sizing} sections the same around every kind at 50%`, () => {
      const half = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0.5);
      const titleToGlyph = KINDS.map(
        (kind) =>
          at(half.sectionBottom, sizing) +
          at(half.lead(kind), sizing) +
          (kind === "row"
            ? half.rowPadding + (half.titleLine - iconSizeFor("md")[sizing]) / 2
            : (at(
                {
                  link: half.linkHeight,
                  groupHeader: half.groupHeight,
                  headerRow: half.compactHeight,
                }[kind],
                sizing,
              ) -
                (kind === "link" ? half.textLine : iconSizeFor("md")[sizing])) /
              2),
      );
      for (const distance of titleToGlyph) {
        expect(distance).toBeCloseTo(titleToGlyph[0]);
      }
    });
  }

  it("keeps 0.1875 of the default spacing at 0%", () => {
    const zero = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0);
    expect(zero.rowPadding).toBe(8 * 0.1875);
    expect(zero.itemGap).toBe(2 * 0.1875);
    expect(zero.groupPadding).toBe(14 * 0.1875);
    // A pointer row: an 18px title line plus 0.1875 of the other 16px.
    expect(at(zero.rowHeight, "pointer")).toBe(21);
    // From a pointer row's avatar to the next section title: 29px at 100%.
    const rowToTitle =
      zero.rowPadding +
      (zero.titleLine - iconSizeFor("md").pointer) / 2 +
      zero.itemGap +
      at(zero.tail("row"), "pointer") +
      at(SIDEBAR_SECTION_RULE, "pointer") +
      at(zero.sectionTop, "pointer");
    expect(rowToTitle).toBeCloseTo(29 * 0.1875);
  });

  // A folded project header is laid out as tall as its group height and its '+', which is as tall
  // as the header touch-sized and 24 pointer-sized. Its block ends with the group padding.
  const projectPitch = (m: ReturnType<typeof sidebarMetrics>, sizing: ControlSizing) =>
    Math.max(
      at(m.groupHeight, sizing),
      sizing === "touch" ? Math.min(44, m.groupHeights.touch) : 24,
    ) +
    m.itemGap +
    m.groupPadding;
  const pinnedPitch = (m: ReturnType<typeof sidebarMetrics>, sizing: ControlSizing) =>
    at(m.rowHeight, sizing) + m.itemGap;

  it("stacks folded touch project headers at the pinned rows' pitch at 0%", () => {
    const zero = sidebarMetrics(initialUiBaseFontSize, initialUiBaseFontSize, 0);
    expect(projectPitch(zero, "touch")).toBe(pinnedPitch(zero, "touch"));
    expect(projectPitch(zero, "touch")).toBeCloseTo(28.375);
    expect(projectPitch(zero, "pointer")).toBe(27);
  });

  it("keeps the project header pitch at 100%", () => {
    expect(projectPitch(metrics, "touch")).toBe(60);
    expect(projectPitch(metrics, "pointer")).toBe(46);
    expect(groupHeaderHitSlop("pointer")).toEqual({ top: 0, bottom: 0 });
  });

  it("keeps every touch press area at the 28pt minimum or larger at 0%", () => {
    for (const font of [initialUiBaseFontSize, 21, 28]) {
      const zero = sidebarMetrics(font, initialUiBaseFontSize, 0);
      for (const value of [zero.rowHeight, zero.linkHeight, zero.compactHeight]) {
        expect(at(value, "touch")).toBeGreaterThanOrEqual(28);
      }
      const groupReach = groupHeaderHitSlop("touch");
      expect(groupReach.top).toBeLessThanOrEqual(zero.groupPadding);
      expect(
        at(zero.groupHeight, "touch") + groupReach.top + groupReach.bottom,
      ).toBeGreaterThanOrEqual(28);
      const reach = sectionHeaderHitSlop("touch");
      expect(at(zero.sectionHeight, "touch") + reach.top + reach.bottom).toBeGreaterThanOrEqual(28);
    }
  });

  it("never asks for negative section padding at any slider and font size", () => {
    for (const ratio of [0, 0.1, 0.25, 0.5, 1, 1.25]) {
      for (const font of [initialUiBaseFontSize, 16, 18, 21, 24, 28, 32]) {
        const m = sidebarMetrics(font, initialUiBaseFontSize, ratio);
        for (const sizing of SIZINGS) {
          for (const kind of KINDS) {
            expect(at(m.lead(kind), sizing)).toBeGreaterThanOrEqual(0);
            expect(at(m.tail(kind), sizing)).toBeGreaterThanOrEqual(0);
          }
          expect(at(leadingLineGap(44, iconSizeFor("md"), ratio), sizing)).toBeGreaterThanOrEqual(
            0,
          );
        }
      }
    }
  });
});
